#!/usr/bin/env node
/**
 * PGlite proof for *_one_tap_one_alert_and_night_cancels.sql (messages audit 12-27):
 *   MNO-12: "Running late" writes its chat line with the "this has its own notice" mark on, and leaves it off after.
 *   MNO-11: a cancellation text at 11 PM for the next morning goes at once, the first of the night only.
 *   MNO-09: the back-out reminder says how to stop it, and the bell still keeps one row.
 *
 *   node src/test/pglite/oneTapOneAlertAndNightCancels.pglite.mjs                    # GREEN, the migration applied 3x
 *   NEW_MIGRATION=skip node src/test/pglite/oneTapOneAlertAndNightCancels.pglite.mjs # RED: the functions before it
 *   MUTANT=<name> node src/test/pglite/oneTapOneAlertAndNightCancels.pglite.mjs      # each must FAIL
 *
 * Real, read from the migrations (never retyped): helper_running_late, sms_claim_due, sms_quiet_release and
 * sweep_backout_notice_reminders. Stubbed: the small helpers they call. Tables hold only the columns these read.
 */
import { readdirSync } from "node:fs";
import { PGlite, readMigration, newestFunctionSql, checker } from "./seriesWorld.mjs";

const FILE = readdirSync(new URL("../../../supabase/migrations/", import.meta.url).pathname).find((f) => f.endsWith("_one_tap_one_alert_and_night_cancels.sql"));
if (!FILE) throw new Error("migration *_one_tap_one_alert_and_night_cancels.sql not found");
const VERSION = FILE.slice(0, 14);
let FIX = readMigration(FILE);
const MUTANTS = {
  mark: ["  PERFORM set_config('app.message_has_own_notice', 'on', true);\n", ""],
  leftOn: ["  PERFORM set_config('app.message_has_own_notice', '', true);\n", ""],
  anyDay: ["v_now + interval '12 hours')\n", "v_now + interval '12 days')\n"],
  everyRepeat: ["AND m.status IN ('queued', 'sent') AND COALESCE(m.sent_at", "AND false AND COALESCE(m.sent_at"],
  perPerson: ["b.user_id = r.user_id), '-infinity'", "false), '-infinity'"],
  twoRows: ["AND o.message IN (v_text.message, v_text.message ||", "AND o.message IN (v_text.message, 'x' ||"],
};
const MODE = process.env.NEW_MIGRATION ?? "";
for (const m of (process.env.MUTANT ?? "").split(",").filter(Boolean)) {
  const [from, to] = MUTANTS[m] ?? [];
  if (!from || !FIX.includes(from)) throw new Error(`mutant ${m}: anchor not found`);
  FIX = FIX.replace(from, to);
  console.log(`MUTANT=${m} (expect FAILs)`);
}
if (MODE) console.log(`NEW_MIGRATION=${MODE}: before the fix (expect FAILs)`);
const { check, failures } = checker();

const P = "a0000000-0000-4000-8000-000000000001"; // poster
const H = "a0000000-0000-4000-8000-000000000002"; // hired Helpr
const J = (n) => `b0000000-0000-4000-8000-00000000000${n}`;

const db = new PGlite();
const q = async (sql, args) => (await db.query(sql, args)).rows;
await db.exec(`
SET check_function_bodies = off;
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT '${H}'::uuid $$;
CREATE TABLE public.jobs (id uuid PRIMARY KEY, customer_id uuid, helper_id uuid, status text, title text, date_needed date, start_time time, parent_job_id uuid);
CREATE TABLE public.group_job_helpers (job_id uuid, helper_id uuid);
CREATE TABLE public.messages (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), job_id uuid, sender_id uuid, receiver_id uuid, content text,
  read boolean, is_system boolean, mark text DEFAULT current_setting('app.message_has_own_notice', true));
CREATE TABLE public.notifications (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, title text, message text, type text, link text, job_id uuid,
  read boolean DEFAULT false, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE public.profiles (user_id uuid, full_name text, is_seed boolean DEFAULT false, ban_status text, auto_suspended_until timestamptz);
CREATE TABLE public.test_accounts (user_id uuid);
CREATE TABLE public.sms_consent (user_id uuid, sms_opt_in boolean, phone_e164 text, job_match_texts boolean, opted_in_at timestamptz);
CREATE TABLE public.sms_messages (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), notification_id uuid, user_id uuid, category text, kind text, status text,
  reason text, due_at timestamptz, sent_at timestamptz, created_at timestamptz DEFAULT now());
CREATE TABLE public.notification_preferences (user_id uuid, quiet_start time, quiet_end time);
CREATE TABLE public.notification_type_pref_map (type text, pref_column text);
CREATE TABLE public.declutter_cart_items (buyer_id uuid, status text, checkout_by timestamptz);
CREATE TABLE public.needs_you_reminder_sends (user_id uuid, step text, rung integer, sent_at timestamptz, deadline timestamptz, ref_id uuid);
CREATE TABLE public.backout_notices (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, job_id uuid, backout_kind text, actor_name text,
  created_at timestamptz, last_push_at timestamptz, acknowledged_at timestamptz);
CREATE FUNCTION public.member_display_name(p text, d text) RETURNS text LANGUAGE sql AS $$ SELECT COALESCE(p, d) $$;
CREATE FUNCTION public.feature_enabled_for_user(k text, u uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT true $$;
CREATE FUNCTION public.job_reminder_kind(t text, ti text, m text) RETURNS TABLE (kind text, always_on boolean, pref_column text) LANGUAGE sql AS $$ SELECT NULL::text, NULL::boolean, NULL::text $$;
CREATE FUNCTION public.close_moot_backout_notices(j uuid) RETURNS void LANGUAGE sql AS $$ SELECT $$;
CREATE FUNCTION public.backout_notice_applies(k text, s text) RETURNS boolean LANGUAGE sql AS $$ SELECT true $$;
CREATE FUNCTION public.job_reopen_state(j uuid) RETURNS text LANGUAGE sql AS $$ SELECT 'open'::text $$;
CREATE FUNCTION public.backout_notice_text_now(k text, a text, t text, d date, s text) RETURNS TABLE (title text, message text) LANGUAGE sql
  AS $$ SELECT 'Job cancelled'::text, a || ' cancelled "' || t || '". Don''t go.' $$;
-- The live sweep calls backout_notice_text_now (patched in by 20261226064431); its last full text here calls this one.
CREATE FUNCTION public.backout_notice_text(k text, a text, t text, d date) RETURNS TABLE (title text, message text) LANGUAGE sql
  AS $$ SELECT * FROM public.backout_notice_text_now(k, a, t, d, NULL) $$;
INSERT INTO public.profiles (user_id, full_name) VALUES ('${P}', 'Jane Doe'), ('${H}', 'Yusef Bell');
INSERT INTO public.sms_consent VALUES ('${H}', true, '+12255550100', true, '2026-01-01');
`);
for (const fn of ["helper_running_late", "sms_claim_due", "sms_quiet_release", "sweep_backout_notice_reminders"]) await db.exec(newestFunctionSql(fn, VERSION).sql);
if (MODE !== "skip") for (let i = 0; i < 3; i++) await db.exec(FIX);

// MNO-12
await q(`INSERT INTO public.jobs (id, customer_id, helper_id, status, title) VALUES ($1, $2, $3, 'accepted', 'Mow the yard')`, [J(1), P, H]);
await db.exec("BEGIN");
await q(`SELECT public.helper_running_late($1, 15)`, [J(1)]);
const after = (await q(`SELECT current_setting('app.message_has_own_notice', true) AS v`))[0].v;
await db.exec("COMMIT");
const line = (await q(`SELECT mark, content FROM public.messages`))[0];
const notes = await q(`SELECT title FROM public.notifications WHERE user_id = $1`, [P]);
check("MNO-12: the chat line is written with its mark on, beside the one notice", line?.mark === "on" && /15 minutes late/.test(line.content) && notes.length === 1, JSON.stringify({ line, notes }));
check("MNO-12: the mark is off again for whatever comes next in that transaction", after !== "on", String(after));

// MNO-11. 11 PM Monday 2026-11-02, Central = UTC-6. Each job is cancelled and its text is due now.
const NIGHT = "2026-11-02T23:00:00-06:00";
const cancelled = async (n, day, start) => {
  await q(`INSERT INTO public.jobs (id, customer_id, helper_id, status, title, date_needed, start_time) VALUES ($1, $2, $3, 'cancelled', 'x', $4, $5)`, [J(n), P, H, day, start]);
  return repeat(n, NIGHT);
};
const repeat = async (n, at) => {
  const note = (await q(`INSERT INTO public.notifications (user_id, title, message, type, job_id, created_at) VALUES ($1, 'Job cancelled', 'x', 'warning', $2, $3) RETURNING id`, [H, J(n), at]))[0].id;
  const sms = (await q(`INSERT INTO public.sms_messages (notification_id, user_id, kind, status, due_at, created_at) VALUES ($1, $2, 'job_cancelled', 'pending', $3, $3) RETURNING id`, [note, H, at]))[0].id;
  await q(`SELECT public.sms_claim_due(25, true, $1::timestamptz)`, [at]);
  return (await q(`SELECT status, reason, to_char(due_at AT TIME ZONE 'America/Chicago', 'Dy HH24:MI') AS due FROM public.sms_messages WHERE id = $1`, [sms]))[0];
};
const show = (r) => `${r.status} ${r.reason} ${r.due}`;
let r = await cancelled(3, "2026-11-05", "07:00");
check("MNO-11: a job days away still waits for 8 AM", r.status === "pending" && r.due === "Tue 08:00", show(r));
r = await cancelled(2, "2026-11-03", "07:00");
check("MNO-11: a 7 AM job cancelled at 11 PM is texted at once", r.status === "queued", show(r));
r = await repeat(2, "2026-11-03T01:00:00-06:00");
check("MNO-11: its 2-hourly repeat waits for the morning", r.status === "pending" && r.due === "Tue 08:00", show(r));
// F4: a text this afternoon about another job (Thursday's) must not make tomorrow's 7 AM cancellation wait.
await q("DELETE FROM public.sms_messages");
await q(`INSERT INTO public.sms_messages (user_id, kind, status, due_at, created_at, sent_at) VALUES ($1, 'job_cancelled', 'sent', $2, $2, $2)`, [H, "2026-11-02T15:00:00-06:00"]);
await q(`INSERT INTO public.backout_notices (user_id, job_id, backout_kind, actor_name, created_at) VALUES ($1, $2, 'poster_cancelled', 'Jane D.', $3)`, [H, J(2), NIGHT]);
r = await repeat(2, NIGHT);
check("MNO-11: an earlier text about another job does not hold it back", r.status === "queued", show(r));
r = await repeat(2, "2026-11-03T01:00:00-06:00");
check("MNO-11: and its own repeat still waits", r.status === "pending" && r.due === "Tue 08:00", show(r));
await q("DELETE FROM public.backout_notices");
await q("DELETE FROM public.sms_messages");
await q(`INSERT INTO public.notification_preferences VALUES ($1, '22:00', '06:00')`, [H]);
r = await repeat(2, NIGHT);
check("MNO-11: the member's own quiet hours still hold it", r.status === "pending" && r.due === "Tue 06:00", show(r));

// MNO-09
await db.exec("DELETE FROM public.notifications");
await q(`UPDATE public.jobs SET date_needed = ((now() + interval '6 hours') AT TIME ZONE 'America/Chicago')::date,
  start_time = ((now() + interval '6 hours') AT TIME ZONE 'America/Chicago')::time WHERE id = $1`, [J(2)]);
const FIRST_WORDS = 'Jane D. cancelled "x". Don\'t go.';
await q(`INSERT INTO public.backout_notices (user_id, job_id, backout_kind, actor_name, created_at) VALUES ($1, $2, 'poster_cancelled', 'Jane D.', now() - interval '1 hour')`, [H, J(2)]);
await q(`INSERT INTO public.notifications (user_id, title, message, type, link, created_at) VALUES ($1, 'Job cancelled', $2, 'warning', $3, now() - interval '1 hour')`, [H, FIRST_WORDS, `/jobs?job=${J(2)}`]);
const bell = () => q(`SELECT message FROM public.notifications`);
await q("SELECT public.sweep_backout_notice_reminders()");
const first = await bell();
await q("UPDATE public.backout_notices SET last_push_at = now() - interval '3 hours'");
await q("SELECT public.sweep_backout_notice_reminders()");
const second = await bell();
const WANT = `${FIRST_WORDS} Tap Got it on the job to stop these reminders.`;
check("MNO-09: the reminder says how to stop it", first[0]?.message === WANT || first[1]?.message === WANT, JSON.stringify(first));
check("MNO-09: the bell keeps one row, after the first notice and after each repeat", first.length === 1 && second.length === 1, JSON.stringify({ first, second }));

console.log(failures() ? `\n${failures()} FAILED` : "\nALL PASS");
process.exit(failures() ? 1 : 0);
