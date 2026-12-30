#!/usr/bin/env node
/**
 * PGlite proof for 20261230144409 (FTU-0583): a phone alert held in quiet hours goes out once when they end, and one that
 * is no use by then does not. Every migration replayed; the real triggers, rules and tables.
 *
 *   node src/test/pglite/heldPushes.pglite.mjs         # GREEN
 *   OLD=1 node src/test/pglite/heldPushes.pglite.mjs   # RED: nothing holds or sends them
 */
import { readFileSync } from "node:fs";
import { allMigrationsDb, MIGRATIONS_DIR } from "./lib/allMigrations.mjs";

const STAMP = "20261230144409";
const old = process.env.OLD === "1";
const db = await allMigrationsDb(old ? { before: STAMP } : {});
let fails = 0, checks = 0;
const check = (name, ok, got) => { checks++; if (!ok) fails++; console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : `: got ${JSON.stringify(got)?.slice(0, 500)}`}`); };
const rows = async (sql, p) => (await db.query(sql, p)).rows;
const attempt = async (sql, p) => { try { return { rows: await rows(sql, p) }; } catch (e) { return { err: e.message }; } };
const quiet = async (sql, p) => { await db.exec("SET session_replication_role = replica"); try { return await db.query(sql, p); } finally { await db.exec("SET session_replication_role = origin"); } };
if (!old) {
  const sql = readFileSync(`${MIGRATIONS_DIR}${STAMP}_phone_alerts_held_in_quiet_hours_come_after.sql`, "utf8");
  for (let i = 0; i < 2; i++) await db.exec(sql); // applied three times in all
}
const id = (n) => `${String(n).padStart(8, "0")}-0000-4000-8000-000000000000`;
const ANA = id(1), BEN = id(2), CAM = id(3);
for (const [u, n] of [[ANA, "Ana P"], [BEN, "Ben Q"], [CAM, "Cam R"]]) {
  await quiet("INSERT INTO auth.users(id, email, email_confirmed_at) VALUES ($1, $2, now())", [u, `${n[0]}@pglite-proof.dev`]);
  await quiet("INSERT INTO public.profiles(user_id, full_name, email, email_verified) VALUES ($1, $2, $3, true) ON CONFLICT (user_id) DO NOTHING", [u, n, `${n[0]}@pglite-proof.dev`]);
}
await quiet("INSERT INTO vault.secrets(name, secret) VALUES ('supabase_url', 'https://x.supabase.co'), ('service_role_key', 'k')");
// The clock: "now" is inside the window, "morning" is 8 hours later and past it.
const [w] = await rows(`SELECT ((now() - interval '1 hour') AT TIME ZONE 'America/Chicago')::time::text AS s,
                               ((now() + interval '7 hours') AT TIME ZONE 'America/Chicago')::time::text AS e`);
for (const u of [ANA, BEN]) await quiet("INSERT INTO public.notification_preferences(user_id, quiet_start, quiet_end) VALUES ($1, $2, $3) ON CONFLICT (user_id) DO UPDATE SET quiet_start = $2, quiet_end = $3", [u, w.s, w.e]);

let n = 100;
const note = async (o) => {
  const nid = id(++n);
  await quiet("INSERT INTO public.notifications(id, user_id, title, message, type, link, job_id, created_at) VALUES ($1, $2, $3, 'words', $4, $5, $6, now() - make_interval(secs => $7))",
    [nid, o.user ?? ANA, o.title, o.type, o.link ?? null, o.job ?? null, 600 - (n - 100)]);
  return nid;
};
const hold = async (nid) => (await attempt("SELECT public.hold_push_for_quiet_hours($1) AS r", [nid])).rows?.[0]?.r ?? null;
const heldNote = async (o) => { const nid = await note(o); await hold(nid); return nid; };
const release = async (hours) => (await attempt("SELECT public.release_held_pushes(now() + make_interval(hours => $1)) AS r", [hours])).rows?.[0]?.r ?? null;
const state = async (nid) => (await attempt("SELECT status, reason FROM public.held_pushes WHERE notification_id = $1", [nid])).rows?.[0] ?? null;
const sent = async (nid) => (await rows("SELECT body FROM net.http_request_queue WHERE url LIKE '%/send-push-notification' AND body ->> 'notification_id' = $1", [nid])).map((r) => r.body);
const clear = async () => { await attempt("DELETE FROM public.held_pushes"); await quiet("DELETE FROM net.http_request_queue"); };
const outcome = async (name, o, want) => {
  const nid = await heldNote(o);
  await release(8);
  const s = await state(nid), k = (await sent(nid)).length;
  check(`${name}: ${want ?? "sent"}`, want ? s?.status === "left_out" && s.reason === want && k === 0 : s?.status === "released" && k === 1, { s, k });
  await clear();
};
const job = async (jid, set) => {
  const base = { id: jid, customer_id: CAM, title: "Mow the lawn", description: "x", category: "yard_work", location: "Houma, LA", date_needed: "2030-01-05", start_time: "09:00", budget: 80, status: "open", payment_status: "escrow", is_seed: false, ...set };
  const keys = Object.keys(base);
  await quiet(`INSERT INTO public.jobs(${keys.join(",")}) VALUES (${keys.map((_, i) => `$${i + 1}`).join(",")})`, Object.values(base));
};

// 1. Held, then once.
const a = await note({ title: "Payment received", type: "payment", link: "/money" });
const before = (await rows("SELECT * FROM public.notifications WHERE id = $1", [a]))[0];
check("held", (await hold(a)) === "held", await state(a));
check("holding it twice keeps one row", (await hold(a)) === "held" && (await rows("SELECT count(*)::int c FROM public.notifications WHERE id = $1", [a]))[0].c === 1);
await release(0);
check("nothing goes out inside quiet hours", (await sent(a)).length === 0 && (await state(a))?.status === "held", await state(a));
const run = await release(8);
const bodies = await sent(a);
check("sent when they end", bodies.length === 1 && run?.released === 1 && bodies[0].after_quiet_hours === true && bodies[0].user_id === ANA && bodies[0].title === "Payment received" && bodies[0].thread_id === "payment", { run, bodies });
await release(8); await release(9); await hold(a); await release(9);
check("never twice, even held again", (await sent(a)).length === 1, await sent(a));
check("the bell row is as it was", JSON.stringify((await rows("SELECT * FROM public.notifications WHERE id = $1", [a]))[0]) === JSON.stringify(before));
await clear();

// 2. Quiet hours switched off in the night: it comes at the next run.
const b = await heldNote({ title: "Payment received", type: "payment", user: BEN });
await quiet("UPDATE public.notification_preferences SET quiet_start = NULL, quiet_end = NULL WHERE user_id = $1", [BEN]);
await release(0);
check("quiet hours switched off: it comes at once", (await sent(b)).length === 1, await state(b));
await clear();

// 3. A test of the device, and a notice that is gone, are not held.
check("Send a test is not held", (await hold(await note({ title: "Test from Helpr", type: "info" }))) === "not_held");
check("an unknown notice is not held", (await hold(id(999))) === "not_held");

// 4. No use by then.
const seen = await heldNote({ title: "Payment received", type: "payment" });
await quiet("UPDATE public.notifications SET read = true WHERE id = $1", [seen]);
await release(8);
check("read in the app", (await state(seen))?.reason === "seen_in_app" && (await sent(seen)).length === 0, await state(seen));
await clear();
await outcome("somebody on the way at night", { title: "Ben Q. is on the way", type: "transit_updates" }, "time_over");
await outcome("two hours left to check out", { title: "2 hours left to check out", type: "payment" }, "time_over");
await job(id(20), { date_needed: "2026-01-02" });
await outcome("a reminder after the start", { title: "Starting soon", type: "job_updates", job: id(20) }, "time_over");
await job(id(21), {}); await job(id(22), { status: "accepted", helper_id: BEN }); await job(id(23), { status: "cancelled" });
await outcome("a new job still open", { title: "New job posted", type: "job_match", job: id(21), link: `/home?job=${id(21)}` });
await outcome("a new job somebody took", { title: "New job posted", type: "job_match", job: id(22), link: `/home?job=${id(22)}` }, "job_taken");
await outcome("a new job called off", { title: "New job posted", type: "job_match", job: id(23), link: `/home?job=${id(23)}` }, "job_taken");
await outcome("a quote request that is gone", { title: "New job posted", type: "job_match", link: `/quotes/send/${id(77)}` }, "job_taken");
await outcome("several new jobs in one notice", { title: "New jobs match your saved search", type: "job_match", link: "/jobs?tab=browse" });
await job(id(24), { is_group_job: true, helpers_needed: 3, status: "accepted" });
await outcome("a crew with a free spot", { title: "New job posted", type: "job_match", job: id(24), link: `/home?job=${id(24)}` });
await job(id(25), { offered_to_helper_id: ANA, direct_offer_status: "pending" }); await job(id(26), { offered_to_helper_id: ANA, direct_offer_status: "expired" });
await job(id(27), { status: "accepted", helper_id: ANA }); await job(id(28), { status: "accepted", helper_id: BEN });
await outcome("a direct offer still waiting", { title: "You got a direct job offer!", type: "new_offers", job: id(25) });
await outcome("a direct offer that ran out", { title: "You got a direct job offer!", type: "new_offers", job: id(26) }, "offer_over");
await outcome("a hire waiting for the Helpr's yes", { title: "New job offer", type: "new_offers", job: id(27) });
await outcome("a hire that went to somebody else", { title: "New job offer", type: "new_offers", job: id(28) }, "offer_over");
await quiet("INSERT INTO public.group_job_helpers(job_id, helper_id) VALUES ($1, $2)", [id(24), ANA]);
await outcome("a crew spot waiting for the Helpr's yes", { title: "New job offer", type: "new_offers", job: id(24) });
await outcome("a person applied, job open", { title: "New application", type: "application", job: id(21) });
await outcome("a person applied, job filled", { title: "New application", type: "application", job: id(22) }, "job_taken");
await outcome("an item that is gone", { title: "Price dropped", type: "declutter_price_drops", link: `/declutter/item/${id(78)}` }, "item_gone");
await outcome("an offer that is over", { title: "New counteroffer", type: "declutter_offers", link: `/declutter?tab=buying&offer=${id(79)}` }, "offer_over");
await outcome("bad news about a job is still news", { title: "Job cancelled", type: "job_updates", job: id(23) });

// 5. Switches turned off meanwhile.
await quiet("UPDATE public.notification_preferences SET payments = false WHERE user_id = $1", [ANA]);
await outcome("its switch turned off", { title: "Payment received", type: "payment" }, "switched_off");
await quiet("UPDATE public.notification_preferences SET payments = true, push_enabled = false WHERE user_id = $1", [ANA]);
await outcome("push turned off", { title: "Payment received", type: "payment" }, "push_off");
await quiet("UPDATE public.notification_preferences SET push_enabled = true WHERE user_id = $1", [ANA]);

// 6. One ring for one chat.
const chat = `/messages?jobId=${id(21)}&userId=${CAM}`;
const m1 = await heldNote({ title: "Cam R.", type: "message", link: chat }), m2 = await heldNote({ title: "Cam R.", type: "message", link: chat });
const rem = await heldNote({ title: "Unread message", type: "message", link: chat });
const other = await heldNote({ title: "Ben Q.", type: "message", link: `/messages?jobId=${id(21)}&userId=${BEN}` });
await release(8);
const counts = await Promise.all([m1, m2, rem, other].map(async (x) => (await sent(x)).length));
check("three lines about one chat ring once, another chat rings too", counts.join() === "0,1,0,1", counts);
await clear();

// 7. A check that breaks still sends, and the vault missing keeps them waiting.
if (!old) {
  await db.exec("BEGIN");
  await db.exec("DROP FUNCTION public.job_reminder_kind(text, text, text) CASCADE");
  const c = await heldNote({ title: "Payment received", type: "payment" });
  await release(8);
  check("a broken check still sends it", (await sent(c)).length === 1, await state(c));
  await db.exec("ROLLBACK");
  await clear();
  const d = await heldNote({ title: "Payment received", type: "payment" });
  await quiet("DELETE FROM vault.secrets");
  await release(8);
  check("no address to send to: it keeps waiting", (await state(d))?.status === "held", await state(d));
}
const open = await attempt(`SELECT bool_or(has_function_privilege(r, f, 'EXECUTE')) OR bool_or(has_table_privilege(r, 'public.held_pushes', 'SELECT')) AS y
  FROM unnest(ARRAY['anon','authenticated']) r, unnest(ARRAY['public.hold_push_for_quiet_hours(uuid)','public.held_push_left_out(uuid,timestamptz)','public.release_held_pushes(timestamptz)']) f`);
check("members can't read or call any of it", open.rows?.[0]?.y === false, open);
check("the cron is there", (await rows("SELECT schedule FROM cron.job WHERE jobname = 'release-held-pushes'"))[0]?.schedule === "1,5,18,26,36,48,55 * * * *");
console.log(`${checks - fails} pass, ${fails} fail`);
process.exit(fails ? 1 : 0);
