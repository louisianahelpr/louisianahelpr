#!/usr/bin/env node
/**
 * PGlite proof for 20261228053333_notice_switches_agree (SET-06, SET-07, SET-08, SET-12, SET-14, SET-15) and
 * 20261228053334_my_signed_in_devices (SET-04), on every migration replayed in order. Real inserts into notifications
 * go through the real push, email and text code; what each would send is read from net.http_request_queue (the stub of
 * net.http_post keeps the call) and from sms_claim_due.
 *
 *   node src/test/pglite/set08NoticeSwitchesAgree.pglite.mjs                     # GREEN (both applied 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/set08NoticeSwitchesAgree.pglite.mjs  # RED: the switches as they were
 */
import { readFileSync } from "node:fs";
import { allMigrationsDb, MIGRATIONS_DIR } from "./lib/allMigrations.mjs";

const MIGS = ["20261228053333_notice_switches_agree.sql", "20261228053334_my_signed_in_devices.sql"];
const skip = process.env.NEW_MIGRATION === "skip";
const db = await allMigrationsDb({ before: "20261228053333" });
if (skip) console.log("NEW_MIGRATION=skip: running WITHOUT the new migrations (expect FAILs)");
else for (let i = 1; i <= 3; i++) for (const m of MIGS) await db.exec(readFileSync(MIGRATIONS_DIR + m, "utf8"));

let fails = 0, checks = 0;
const check = (name, ok, got) => { checks++; if (!ok) fails++; console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : `: got ${JSON.stringify(got)?.slice(0, 300)}`}`); };
const q = async (sql, params) => (await db.query(sql, params)).rows;
/** A value, or the error's words (a function that is not there yet is a FAIL, not a crash). */
const ask = async (sql, params) => { try { return (await q(sql, params))[0]?.v; } catch (e) { return `error: ${e.message}`; } };

const ME = "11111111-0000-4000-8000-000000000000", OTHER = "22222222-0000-4000-8000-000000000000";
const JOB = "aaaaaaaa-0000-4000-8000-000000000001";
await db.exec(`
  CREATE OR REPLACE FUNCTION public.get_supabase_url() RETURNS text LANGUAGE sql STABLE AS $f$ SELECT 'https://x.test' $f$;
  CREATE OR REPLACE FUNCTION public.get_service_role_key() RETURNS text LANGUAGE sql STABLE AS $f$ SELECT 'k' $f$;
  CREATE OR REPLACE FUNCTION public.feature_enabled_for_user(p_key text, p_user_id uuid) RETURNS boolean LANGUAGE sql STABLE AS $f$ SELECT true $f$;
  SET session_replication_role = replica;`);
for (const [id, i] of [[ME, 1], [OTHER, 2]]) {
  await q("INSERT INTO auth.users(id, email, email_confirmed_at) VALUES ($1, $2, now())", [id, `u${i}@example.test`]);
  await q("INSERT INTO public.profiles(user_id, full_name, email, email_verified) VALUES ($1, 'Test Member', $2, true) ON CONFLICT (user_id) DO NOTHING", [id, `u${i}@example.test`]);
}
await q("INSERT INTO public.jobs(id, title, description, category, budget, location, parish, customer_id, helper_id, status, payment_status, date_needed, start_time) VALUES ($1, 'Mow', 'x', 'pet_care', 50, 'x', 'Lafayette', $2, $3, 'in_progress', 'escrow', '2027-01-02', '09:00')", [JOB, ME, OTHER]);
await q("INSERT INTO public.notification_preferences(user_id) VALUES ($1) ON CONFLICT DO NOTHING", [ME]);
await db.exec("SET session_replication_role = origin");

const prefs = (set) => db.exec(`UPDATE public.notification_preferences SET push_enabled = true, email_enabled = true, work_status = true, email_work_status = true, system_alerts = true, job_updates = true, saved_helper_availability = true WHERE user_id = '${ME}'; UPDATE public.notification_preferences SET ${set} WHERE user_id = '${ME}';`);
let n = 0;
/** Write one notice; what goes out: push (bool), email (its type, or null). */
async function send(type, title, message = "words", job = JOB) {
  await db.exec("DELETE FROM net.http_request_queue");
  const [row] = await q("INSERT INTO public.notifications(user_id, type, title, message, link, job_id) VALUES ($1, $2, $3, $4, '/jobs/1', $5) RETURNING id", [ME, type, title, `${message} ${++n}`, job]);
  const calls = await q("SELECT url, body FROM net.http_request_queue");
  return { id: row?.id, push: calls.some((c) => c.url.endsWith("/send-push-notification")), email: calls.find((c) => c.url.endsWith("/send-notification-email"))?.body.type ?? null };
}
/** Would this notice be texted, or why not. */
async function text(type, title) {
  await q("INSERT INTO public.sms_consent(user_id, phone_e164, sms_opt_in, opted_in_at) VALUES ($1, '+12255550123', true, now()) ON CONFLICT (user_id) DO UPDATE SET sms_opt_in = true", [ME]);
  await q("DELETE FROM public.sms_messages");
  const { id } = await send(type, title);
  await q("UPDATE public.sms_messages SET due_at = '2026-01-01'");
  const out = await q("SELECT * FROM public.sms_claim_due(10, true, now())");
  const [m] = await q("SELECT status, reason FROM public.sms_messages WHERE notification_id = $1", [id]);
  return { sent: out.length > 0 || m?.reason === "quiet_hours", ...m };
}

// SET-08: "started work" and "Arrival confirmed" follow Helpr's progress, on every channel.
await prefs("work_status = false");
let r = await send("info", "Sam started work");
check("SET-08 Helpr's progress push off stops '<name> started work'", r.push === false, r);
check("SET-08 '<name> started work' emails under Helpr's progress", r.email === "work_status", r);
r = await send("success", "Arrival confirmed");
check("SET-08 Helpr's progress push off stops 'Arrival confirmed'", r.push === false, r);
check("SET-08 'Arrival confirmed' emails under Helpr's progress", r.email === "work_status", r);
r = await text("info", "Sam started work");
check("SET-06/08 the text follows the same switch", r.reason === "pref_off", r);
await prefs("system_alerts = false");
r = await send("info", "Sam started work");
check("SET-08 Account and safety alerts off no longer stops it", r.push === true, r);
r = await text("info", "Sam started work");
check("SET-08 nor its text", r.sent === true, r);
r = await send("info", "Some other note");
check("other 'info' notices still follow Account and safety alerts", r.push === false, r);

// SET-14: the saved Helpr nudge has one switch.
r = await send("info", "Sam updated availability", "Sam has new openings.", null);
check("SET-14 Saved Helpr openings on is enough", r.push === true, r);
await prefs("saved_helper_availability = false");
r = await send("info", "Sam updated availability", "Sam has new openings.", null);
check("SET-14 and off stops it", r.push === false, r);

// SET-15: how a dispute was decided follows Changes to my jobs, as its email does.
for (const type of ["info", "warning"]) {
  await prefs("job_updates = false");
  r = await send(type, "Dispute decided");
  check(`SET-15 (${type}) Changes to my jobs off stops 'Dispute decided'`, r.push === false, r);
  await prefs("system_alerts = false");
  r = await send(type, "Dispute resolved: refund sent");
  check(`SET-15 (${type}) Account and safety alerts off does not`, r.push === true, r);
}
// The chat titles the map already had still win.
check("a chat title in the map keeps its switch", (await ask("SELECT public.notification_pref_column('declutter_sales', 'Unread message') v")) === "messages");
check("a plain title keeps the type's switch", (await ask("SELECT public.notification_pref_column('declutter_sales', 'Buyer paid') v")) === "declutter_sales");

// SET-07: every always-on job reminder is emailed (the payout ones and "We've asked support to step in" by the functions that write them).
await prefs("job_updates = true");
const always = await q("SELECT kind, match_type, match_title, match_message_like FROM public.job_reminder_types WHERE always_on");
check("there are always-on reminders to check", always.length > 10, always.length);
for (const k of always) {
  const msg = (k.match_message_like ?? "").replace(/%/g, " ").trim();
  const known = await ask("SELECT public.always_on_job_reminder($1, $2) v", [k.match_title, k.match_message_like ? k.match_message_like.replace(/%/g, "") : "x"]);
  check(`SET-07 ${k.kind} is known as always on`, known === true, known);
  await db.exec("DELETE FROM public.notifications");
  await db.exec("DELETE FROM net.http_request_queue");
  await q("INSERT INTO public.notifications(user_id, type, title, message, link, job_id) VALUES ($1, $2, $3, $4, '/jobs/1', $5)", [ME, k.match_type, k.match_title, msg || "words", JOB]);
  const mail = (await q("SELECT body FROM net.http_request_queue WHERE url LIKE '%/send-notification-email'"))[0]?.body;
  // The trigger must stay quiet for a notice whose own function emails it, or the member gets it twice.
  if (k.match_type === "financial_alerts" || k.kind === "support_step_in") check(`SET-07 ${k.kind} is left to the function that writes it`, !mail, mail);
  else check(`SET-07 ${k.kind} is emailed`, !!mail, mail);
}
check("SET-07 a cancelled job the member posted is not an always-on reminder", (await ask("SELECT public.always_on_job_reminder('Job cancelled', 'You cancelled it.') v")) === false);
check("SET-07 a switchable reminder is not", (await ask("SELECT public.always_on_job_reminder('Starting soon', 'x') v")) === false);

const titles = await q("SELECT kind, match_title FROM public.job_reminder_types WHERE kind LIKE 'payout%' ORDER BY kind");
check("SET-07 the payout reminders are matched by the titles sent today", JSON.stringify(titles.map((t) => t.match_title)) === JSON.stringify(["Add your bank to get paid", "You're hired. Add your bank to get paid.", "Add your bank to get paid"]), titles);

// SET-12: the words on the rows are the page's.
const label = await ask("SELECT label v FROM public.job_reminder_types WHERE kind = 'payout_hired'");
check("SET-12 the row says what the page says", label === "You're hired: add your bank", label);

// SET-04: my own live log-ins, and nobody else's.
await q("INSERT INTO auth.sessions(id, user_id, user_agent, ip, created_at, refreshed_at, not_after) VALUES ('aaaaaaaa-1111-4000-8000-000000000000', $1, 'iPhone', '10.0.0.1', now() - interval '20 days', (now() - interval '1 hour') AT TIME ZONE 'UTC', NULL), ('bbbbbbbb-1111-4000-8000-000000000000', $1, 'Mac', '10.0.0.2', now() - interval '3 days', NULL, NULL), ('cccccccc-1111-4000-8000-000000000000', $1, 'Expired', '10.0.0.3', now() - interval '3 days', NULL, now() - interval '1 day'), ('dddddddd-1111-4000-8000-000000000000', $2, 'Theirs', '10.0.0.4', now(), NULL, NULL)", [ME, OTHER]);
async function as(role, sub, sql) {
  await db.exec("BEGIN");
  try {
    await q("SELECT set_config('request.jwt.claim.sub', $1, true), set_config('request.jwt.claims', $2, true)", [sub ?? "", JSON.stringify({ sub, role, session_id: "bbbbbbbb-1111-4000-8000-000000000000" })]);
    await db.exec(`SET LOCAL ROLE ${role}`);
    const rows = await q(sql);
    await db.exec("COMMIT");
    return rows;
  } catch (e) { await db.exec("ROLLBACK"); return `error: ${e.message}`; }
}
const mine = await as("authenticated", ME, "SELECT user_agent, ip_address, is_this_device, round(extract(epoch FROM now() - last_used_at) / 3600) AS h FROM public.my_signed_in_devices()");
check("SET-04 the live log-ins only, this one first, with the last use", JSON.stringify(Array.isArray(mine) && mine.map((m) => [m.user_agent, m.ip_address, m.is_this_device, Number(m.h)])) === JSON.stringify([["Mac", "10.0.0.2", true, 72], ["iPhone", "10.0.0.1", false, 1]]), mine);
check("SET-04 a guest is refused", String(await as("anon", null, "SELECT * FROM public.my_signed_in_devices()")).startsWith("error: permission denied"));
await q("DELETE FROM auth.sessions WHERE user_id = $1", [ME]);
check("SET-04 after Log out of all devices the list is empty", JSON.stringify(await as("authenticated", ME, "SELECT * FROM public.my_signed_in_devices()")) === "[]");
for (const f of ["notification_pref_column(text, text)", "always_on_job_reminder(text, text)"]) {
  check(`${f} is for the server only`, (await ask(`SELECT NOT has_function_privilege('authenticated', 'public.${f}', 'EXECUTE') AND NOT has_function_privilege('anon', 'public.${f}', 'EXECUTE') v`)) === true);
}

console.log(`${checks} checks. ${fails ? `${fails} FAILED` : "ALL PASS"}`);
process.exit(fails ? 1 : 0);
