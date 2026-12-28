#!/usr/bin/env node
/**
 * PGlite proof for 20261228115053_email_queue_waits_out_an_outage (BDQ-05) and
 * 20261228165901_homes_emergency_email_goes_first (HOM-03, section 10).
 *
 *   node src/test/pglite/emailQueueOutage.pglite.mjs
 *   RULE=skip node src/test/pglite/emailQueueOutage.pglite.mjs    # RED without the file
 *
 * The queue tables carry pgmq 1.5.1's own columns (read on prod 2026-12-28). The worker's steps are played in SQL terms
 * against a clock that is moved by ageing the rows: the sender is down 10 minutes, 2 hours and 2 days. The worker's own
 * code (when it defers, stops, wakes, and one idempotency key per email) is proven in
 * src/test/edge/processEmailQueueOutage.test.ts.
 */
import { readFileSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG = readFileSync(new URL("../../../supabase/migrations/20261228115053_email_queue_waits_out_an_outage.sql", import.meta.url).pathname, "utf8");
// HOM-03: a rental emergency goes first. HOMES=skip: RED for section 10 only.
const HOMES = readFileSync(new URL("../../../supabase/migrations/20261228165901_homes_emergency_email_goes_first.sql", import.meta.url).pathname, "utf8");

const JOB = "10000000-0000-0000-0000-000000000001";
const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO anon, authenticated, service_role;
CREATE SCHEMA pgmq;
CREATE TABLE pgmq.q_auth_emails (msg_id bigserial PRIMARY KEY, read_ct int NOT NULL DEFAULT 0, enqueued_at timestamptz NOT NULL DEFAULT now(), vt timestamptz NOT NULL DEFAULT now(), message jsonb, headers jsonb);
CREATE TABLE pgmq.q_transactional_emails (LIKE pgmq.q_auth_emails INCLUDING ALL);
CREATE TABLE public.email_send_state (id int PRIMARY KEY DEFAULT 1, auth_email_ttl_minutes int NOT NULL DEFAULT 15, transactional_email_ttl_minutes int NOT NULL DEFAULT 60);
INSERT INTO public.email_send_state DEFAULT VALUES;
CREATE TYPE public.job_status AS ENUM ('open', 'accepted', 'in_progress', 'completed', 'cancelled');
CREATE TABLE public.jobs (id uuid PRIMARY KEY, date_needed date, start_time time, status public.job_status);
CREATE TABLE public.error_logs (id uuid DEFAULT gen_random_uuid(), severity text, message text, tags jsonb, context jsonb, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE public.ops_alert_ledger (source text, status text, closed_at timestamptz, closed_evidence text, updated_at timestamptz);
CREATE FUNCTION public.is_seed_email(p text) RETURNS boolean LANGUAGE sql AS $$ SELECT p LIKE '%@seed.test' $$;
CREATE FUNCTION public.read_email_batch(queue_name text, batch_size integer, vt integer) RETURNS TABLE(msg_id bigint, read_ct integer, message jsonb)
  LANGUAGE sql AS $$ SELECT NULL::bigint, 0, NULL::jsonb WHERE false $$;
`);
if (process.env.RULE !== "skip") for (let i = 0; i < 3; i++) await db.exec(`BEGIN;\n${MIG}\nCOMMIT;`);
if (process.env.RULE !== "skip" && process.env.HOMES !== "skip") for (let i = 0; i < 3; i++) await db.exec(`BEGIN;\n${HOMES}\nCOMMIT;`);

let failed = 0, passed = 0;
const check = (name, ok, extra = "") => {
  if (ok) passed++; else failed++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok ? "" : ` ${extra}`}`);
};
const q = async (sql, args = []) => (await db.query(sql, args)).rows;
const add = async (label, extra = {}, queue = "transactional_emails") =>
  (await q(`INSERT INTO pgmq.q_${queue}(message) VALUES ($1) RETURNING msg_id`,
    [JSON.stringify({ to: "a@member.org", message_id: label, ...(label.startsWith("notification_") ? { template_name: label } : { label }), ...extra })]))[0].msg_id;
const read = async (queue = "transactional_emails", n = 50) => q(`SELECT * FROM public.read_email_batch($1, $2, 204)`, [queue, n]);
const stale = (m) => m.good_until && new Date(m.good_until) < new Date();
const age = (minutes) => db.exec(`UPDATE pgmq.q_transactional_emails SET enqueued_at = enqueued_at - interval '${minutes} minutes', vt = vt - interval '${minutes} minutes';
  UPDATE pgmq.q_auth_emails SET enqueued_at = enqueued_at - interval '${minutes} minutes', vt = vt - interval '${minutes} minutes';`);
const clear = () => db.exec(`TRUNCATE pgmq.q_transactional_emails, pgmq.q_auth_emails, public.error_logs, public.ops_alert_ledger`);
const label = (m) => m.message.label ?? m.message.template_name;

// 1. Order of importance, not order of arrival.
await add("welcome_day_1"); await add("notification_job_matches"); await add("notification_job_updates", { notice: { title: "Job cancelled" } });
await add("declutter_receipt"); await add("notification_declutter_pickups", { notice: { title: "Pickup in 1 hour" } });
const order = (await read()).map(label);
check("most important first: today's reminder, receipt, job news, job match, welcome",
  JSON.stringify(order) === JSON.stringify(["notification_declutter_pickups", "declutter_receipt", "notification_job_updates", "notification_job_matches", "welcome_day_1"]), JSON.stringify(order));
check("a batch that was handed out is hidden from the next worker", (await read()).length === 0);

// 2. The sender is down for 10 minutes, 2 hours, 2 days. Money mail outlives all of it.
for (const [name, minutes, keeps, drops] of [
  ["10 minutes", 10, ["gift-card", "declutter_receipt", "notification_payments", "notification_job_updates", "notification_job_matches", "owner_daily_summary", "some_new_template"], []],
  ["2 hours", 120, ["gift-card", "declutter_receipt", "notification_payments", "notification_job_updates", "notification_job_matches", "owner_daily_summary", "some_new_template"], ["notification_declutter_pickups"]],
  ["2 days", 2880, ["gift-card", "declutter_receipt", "notification_payments", "notification_job_updates", "some_new_template"], ["notification_declutter_pickups", "notification_job_matches", "owner_daily_summary"]],
]) {
  await clear();
  for (const l of ["gift-card", "declutter_receipt", "notification_payments", "notification_job_updates", "notification_job_matches", "owner_daily_summary", "some_new_template"]) await add(l);
  await add("notification_declutter_pickups", { notice: { title: "Pickup in 1 hour" } });
  // Every run while it is down: the worker tries two, both fail.
  for (let t = 0; t < Math.min(minutes, 240); t += 5) {
    for (const m of (await read("transactional_emails", 2))) await q(`SELECT public.defer_email('transactional_emails', $1, false)`, [m.msg_id]);
    await age(5);
  }
  if (minutes > 240) await age(minutes - 240);
  await q(`SELECT public.wake_waiting_emails()`);
  const back = await read();
  const sent = back.filter((m) => !stale(m)).map(label).sort();
  const old = back.filter(stale);
  check(`down ${name}: every email is still there`, back.length === 8, String(back.length));
  check(`down ${name}: these still go out`, JSON.stringify(sent.filter((l) => keeps.includes(l))) === JSON.stringify([...keeps].sort()), JSON.stringify(sent));
  check(`down ${name}: old news is marked old_news, never dead`, JSON.stringify(old.map(label).sort()) === JSON.stringify([...drops].sort()) && old.every((m) => m.lapse === "old_news"),
    JSON.stringify(old.map((m) => [label(m), m.lapse])));
}

// 3. After 7 days money mail is dead (alerts), never quietly old news.
await clear(); await add("declutter_receipt"); await age(8 * 1440);
const [week] = await read();
check("a receipt older than 7 days goes to the dead pile, which alerts", stale(week) && week.lapse === "dead");

// 4. Sign-in mail keeps 15 minutes.
await clear(); await add("recovery", {}, "auth_emails"); await age(14);
check("a sign-in email 14 minutes old still goes", !stale((await read("auth_emails"))[0]));
await age(6);
const [auth] = await read("auth_emails");
check("a sign-in email 20 minutes old is dead", stale(auth) && auth.lapse === "dead");

// 5. A start reminder ends when the job starts, or when the job is off.
const jobAt = (offset, status = "accepted") => db.exec(`DELETE FROM public.jobs; INSERT INTO public.jobs
  SELECT '${JOB}', (t)::date, (t)::time, '${status}' FROM (SELECT (now() + interval '${offset}') AT TIME ZONE 'America/Chicago' AS t) x`);
const reminder = { notice: { title: "Still on for tomorrow?", job_id: JOB } };
await clear(); await jobAt("90 minutes"); await add("notification_job_updates", reminder);
check("a reminder before the start still goes", !stale((await read())[0]));
await clear(); await jobAt("-1 minute"); await add("notification_job_updates", reminder);
const [past] = await read();
check("a reminder for a start that has passed is old news", stale(past) && past.lapse === "old_news");
await clear(); await jobAt("90 minutes", "cancelled"); await add("notification_job_updates", reminder); await age(1);
check("a reminder for a cancelled job is old news", stale((await read())[0]));
await clear(); await add("notification_job_updates", { notice: { title: "Still on for tomorrow?", job_id: "not-a-uuid" } });
check("a reminder with no readable job never breaks the batch", (await read()).length === 1);

// 5b. A deadline filed under a money type ends with its deadline, not with the receipts' 7 days.
for (const [title, type, hours] of [
  ["Pay soon to keep your item", "declutter_sales", 1], ["2 hours left to choose a pickup", "declutter_sales", 2],
  ["Reserved for you: check out in 24 hours", "declutter_sales", 24], ["It's on the porch: pick it up today", "declutter_pickups", 12],
  ["Pickup coming up", "declutter_pickups", 12], ["Confirm you'll be back today", "job_updates", 12],
]) {
  await clear(); await add(`notification_${type}`, { notice: { title } }); await age(hours * 60 - 5);
  check(`${title}: still goes just before ${hours} h`, !stale((await read())[0]));
  await clear(); await add(`notification_${type}`, { notice: { title } }); await age(hours * 60 + 5);
  const [late] = await read();
  check(`${title}: old news after ${hours} h`, stale(late) && late.lapse === "old_news");
}
await clear(); await add("notification_declutter_sales", { notice: { title: "Buyer paid" } }); await age(6 * 1440);
check("a sale's own news still waits 7 days", !stale((await read())[0]));

// 5c. The second review's rows, one each: [title, type, still goes after (h), over after (h)].
for (const [title, type, goes, over] of [
  ["Your Helpr can't get to you", "job_updates", 23, 25],
  ["Your item is on its way", "declutter_pickups", 11, 13],
  ["The seller says you didn't come", "declutter_pickups", 23, 25],
  ["The shop says you didn't come", "shops_orders", 23, 25],
  ["No pickup time was open", "declutter_sales", 6 * 24, 8 * 24], // a paid order was cancelled: money news
  ["Refund on its way", "declutter_refunds", 6 * 24, 8 * 24],
  ["Starting soon", "job_updates", 23, 25], // no job named
]) {
  const after = async (h) => { await clear(); await add(`notification_${type}`, { notice: { title } }); await age(h * 60); return (await read())[0]; };
  const early = await after(goes), late = await after(over);
  check(`${title} (${type}): goes at ${goes} h, over at ${over} h`, !stale(early) && stale(late), JSON.stringify([early.good_until, late.good_until]));
}
await clear(); await db.exec(`DELETE FROM public.jobs; INSERT INTO public.jobs VALUES ('${JOB}', NULL, NULL, 'accepted')`);
await add("notification_job_updates", reminder); await age(25 * 60);
check("a reminder for a job without a date ends after a day, not three", stale((await read())[0]));
for (const status of ["cancelled", "open"]) {
  await clear(); await jobAt("90 minutes", status); await add("notification_job_updates", { notice: { title: "Job reposted", job_id: JOB } }); await age(5);
  check(`"Job reposted" (don't go) still goes before the start, job now ${status}`, !stale((await read())[0]));
}
await clear(); await jobAt("-1 minute", "cancelled"); await add("notification_job_updates", { notice: { title: "Job reposted", job_id: JOB } });
check('"Job reposted" ends at the start', stale((await read())[0]));

// 6. Refusals count; the sender's trouble does not.
await clear(); const bad = await add("declutter_receipt");
const n = async (refused) => (await q(`SELECT public.defer_email('transactional_emails', $1, $2) n`, [bad, refused]))[0].n;
await n(false); await n(false); await n(false); await n(false);
check("four tries of trouble at the sender are no refusal", (await n(true)) === 1);
check("a second refusal counts to two", (await n(true)) === 2);
check("a message that is gone answers 0", (await q(`SELECT public.defer_email('transactional_emails', 999999, true) n`))[0].n === 0);

// 7. The wait grows (4, 9, 19, 29, 29) and a working sender ends it at once; a message another run holds stays hidden.
await clear(); const w = await add("declutter_receipt");
const waits = [];
for (let i = 0; i < 5; i++) {
  await q(`SELECT public.defer_email('transactional_emails', $1, false)`, [w]);
  waits.push(Math.round((await q(`SELECT extract(epoch FROM vt - clock_timestamp())/60 AS m FROM pgmq.q_transactional_emails WHERE msg_id = $1`, [w]))[0].m));
}
check("the wait grows and stops at 29 minutes", JSON.stringify(waits) === "[4,9,19,29,29]", JSON.stringify(waits));
check("nothing is due while it waits", (await read()).length === 0);
await q(`SELECT public.wake_waiting_emails()`);
check("a working sender wakes it", (await read()).length === 1);
await q(`SELECT public.wake_waiting_emails()`);
check("a message a run is holding is never woken (that would be a second send)", (await read()).length === 0);

// 7b. Two receipts that fail every time while the sender takes the rest: called back three times, then last in line.
await clear(); const stuck = [await add("declutter_receipt"), await add("declutter_receipt")];
const failBoth = async () => { for (const id of stuck) await q(`SELECT public.defer_email('transactional_emails', $1, false)`, [id]); };
const callBack = async () => (await q(`SELECT public.wake_waiting_emails() n`))[0].n;
for (let i = 0; i < 40; i++) await failBoth(); // a long outage: many tries, and no working sender yet
const called = [];
for (let i = 0; i < 5; i++) { called.push(await callBack()); await read(); await failBoth(); }
check("a long outage never counts against mail; three calls back that failed do", JSON.stringify(called) === "[2,2,2,0,0]", JSON.stringify(called));
await age(30); await add("welcome_day_1");
check("the two that always fail are read last, after the least important mail", (await read()).map(label).join() === "welcome_day_1,declutter_receipt,declutter_receipt");

// 8. The owner is told once, and the alert closes by itself.
await clear(); const real = await add("declutter_receipt"); const seed = await add("declutter_receipt", { to: "x@seed.test" });
for (const id of [real, seed]) await q(`SELECT public.defer_email('transactional_emails', $1, false)`, [id]);
const note = async () => (await q(`SELECT public.note_email_queue_waiting() r`))[0].r;
check("ten minutes of trouble tells nobody", (await note()).reported === false);
await age(40);
const first = await note();
check("40 minutes: one alert, test mail not counted", first.reported === true && first.waiting === 1, JSON.stringify(first));
check("the next run does not repeat it", (await note()).reported === false && (await q(`SELECT count(*)::int c FROM public.error_logs`))[0].c === 1);
await db.exec(`INSERT INTO public.ops_alert_ledger(source, status) VALUES ('email-sender-waiting', 'open'), ('other', 'open'); DELETE FROM pgmq.q_transactional_emails WHERE msg_id = ${real}`);
await note();
check("sent: the alert closes itself, and only that one",
  JSON.stringify(await q(`SELECT source, status FROM public.ops_alert_ledger ORDER BY source`)) === JSON.stringify([{ source: "email-sender-waiting", status: "closed" }, { source: "other", status: "open" }]));

// 10. HOM-03: a rental emergency goes ahead of everything, is tried every run, and is never dropped without an alert.
const emergency = () => add("notification_job_updates", { notice: { title: "Emergency at your rental" } });
const urgent = async (n = 10) => { try { return await q(`SELECT * FROM public.read_emergency_emails($1, 204)`, [n]); } catch { return []; } };
await clear();
await add("recovery", {}, "auth_emails"); await add("declutter_receipt"); await add("notification_declutter_pickups", { notice: { title: "Pickup in 1 hour" } });
const alarm = await emergency();
// Down for 2 hours: each run reads the emergencies first, then sign-in, then the rest, two tries a run.
for (let t = 0; t < 120; t += 5) {
  let tries = 0;
  for (const m of await urgent()) { await q(`SELECT public.defer_email('transactional_emails', $1, false)`, [m.msg_id]); tries++; }
  for (const name of ["auth_emails", "transactional_emails"]) {
    if (tries >= 2) break;
    for (const m of await read(name, 2 - tries)) { await q(`SELECT public.defer_email($1, $2, false)`, [name, m.msg_id]); tries++; }
  }
  await age(5);
}
const firstBack = await urgent();
check("the first run after 2 hours down reads the emergency before anything else, still good",
  firstBack.length === 1 && firstBack[0].msg_id === alarm && !stale(firstBack[0]), JSON.stringify(firstBack));
check("and only the emergency: sign-in and money mail wait their turn", (await urgent()).length === 0);
await clear(); await add("notification_declutter_pickups", { notice: { title: "Pickup in 1 hour" } }); await add("declutter_receipt"); const second = await emergency();
check("the worker that is live while this deploys reads it first in its queue too", (await read())[0].msg_id === second);
await clear(); await emergency(); await age(6 * 1440);
check("6 days later it still goes", (await read()).filter((m) => !stale(m)).length === 1);
await age(2 * 1440);
const [gone] = await read();
check("past 7 days it goes to the dead pile, which alerts, never quietly", stale(gone) && gone.lapse === "dead", JSON.stringify(gone));
// Two that fail every time while the sender takes the rest: after three calls back they stop going first.
await clear(); const broken = [await emergency(), await emergency()];
for (let i = 0; i < 4; i++) { for (const id of broken) await q(`SELECT public.defer_email('transactional_emails', $1, false)`, [id]); await q(`SELECT public.wake_waiting_emails()`); }
await age(5); await add("welcome_day_1");
check("two broken ones never hold everybody else up", (await urgent()).length === 0 && label((await read())[0]) === "welcome_day_1");
// The least tried first: two that keep failing never stand in front of a new, real one (review, 12-28).
await clear(); for (const id of [await emergency(), await emergency()]) await q(`SELECT public.defer_email('transactional_emails', $1::bigint, false)`, [id]);
await q(`UPDATE pgmq.q_transactional_emails SET vt = clock_timestamp()`); const fresh = await emergency();
check("a new emergency goes before two that keep failing", String((await urgent(1))[0]?.msg_id) === String(fresh));
await clear(); await add("notification_job_updates", { notice: { title: "Emergency details added" } });
await add("notification_new_messages", { notice: { title: "Emergency at your rental" } }); // the title alone is not enough
check("other Homes news is not an emergency, nor is that title on another kind of email", (await urgent()).length === 0
  && (await q(`SELECT min(r.importance) AS i FROM pgmq.q_transactional_emails m CROSS JOIN LATERAL public.email_queue_rule('transactional_emails', m.message, m.enqueued_at) r`))[0].i === 3);
for (const [title, hours, type = "job_updates"] of [["Last day for your listing", 12], ["The tenant can't do that time", 24],
  // Shops: filed beside receipts, which wait 7 days.
  ["Order due today", 12, "shops_orders"], ["Orders due today", 12, "shops_orders"], ["Your order is for today", 12, "shops_orders"],
  ["Last day for the ready photo", 12, "shops_orders"], ["Order due tomorrow", 24, "shops_orders"], ["Orders due tomorrow", 24, "shops_orders"],
  ["Your order is for tomorrow", 24, "shops_orders"], ["Your order isn't ready yet", 24, "shops_orders"], ["This order isn't marked ready", 24, "shops_orders"]]) {
  await clear(); await add(`notification_${type}`, { notice: { title } }); await age(hours * 60 - 5);
  const before = stale((await read())[0]);
  await clear(); await add(`notification_${type}`, { notice: { title } }); await age(hours * 60 + 5);
  const [late] = await read();
  check(`${title}: ends after ${hours} h`, !before && stale(late) && late.lapse === "old_news");
}
for (const title of ["Order refunded", "Order cancelled", "Payment sent"]) {
  await clear(); await add("notification_shops_orders", { notice: { title } }); await age(6 * 1440);
  check(`${title}: money news still waits 7 days`, !stale((await read())[0]));
}

// 9. Nobody but the server may call any of them.
const open = await q(`SELECT p.proname FROM pg_proc p WHERE pronamespace = 'public'::regnamespace
  AND proname IN ('email_queue_rule','read_email_batch','read_emergency_emails','defer_email','wake_waiting_emails','note_email_queue_waiting')
  AND (has_function_privilege('anon', oid, 'execute') OR has_function_privilege('authenticated', oid, 'execute') OR NOT has_function_privilege('service_role', oid, 'execute'))`);
check("server only", open.length === 0, JSON.stringify(open));

console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
