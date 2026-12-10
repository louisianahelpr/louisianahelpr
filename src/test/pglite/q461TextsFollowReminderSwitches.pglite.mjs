#!/usr/bin/env node
/**
 * PGlite proof for *_q4_61_texts_follow_job_reminder_switches.sql (fix queue 12-03 Q4-61, JOB-609): a text follows
 * the same switches as the push. An "Always on" job reminder is texted even with its category off; a switchable one
 * follows its own Job reminders switch; anything else follows its category, as before.
 *
 *   node src/test/pglite/q461TextsFollowReminderSwitches.pglite.mjs                    # GREEN, the migration applied 3x
 *   NEW_MIGRATION=skip node src/test/pglite/q461TextsFollowReminderSwitches.pglite.mjs # RED: sms_claim_due before it
 *   MUTANT=<name> node src/test/pglite/q461TextsFollowReminderSwitches.pglite.mjs      # each must FAIL
 *
 * The real functions, read from the migrations (never retyped): sms_claim_due (newest before the fix, then the fix),
 * sms_quiet_release and job_reminder_kind (newest), and the job_reminder_types rows of 20261030031059 verbatim.
 * Stubbed, and said so: feature_enabled_for_user (true). Tables trimmed to the columns sms_claim_due reads.
 */
import { readdirSync } from "node:fs";
import { PGlite, readMigration, newestFunctionSql, checker } from "./seriesWorld.mjs";

const FILE = readdirSync(new URL("../../../supabase/migrations/", import.meta.url).pathname).find((f) => f.endsWith("_q4_61_texts_follow_job_reminder_switches.sql"));
if (!FILE) throw new Error("migration *_q4_61_texts_follow_job_reminder_switches.sql not found");
const VERSION = FILE.slice(0, 14);
let FIX = readMigration(FILE);
const MUTANTS = {
  // an always-on reminder still checks its category
  alwayson: ["      IF v_rem_kind IS NOT NULL AND v_rem_always IS TRUE THEN\n        NULL;\n      ELSIF", "      IF false THEN\n        NULL;\n      ELSIF"],
  // a switchable reminder ignores its own switch
  ownswitch: ["          EXECUTE format('SELECT ($1).%I', v_rem_col) INTO v_pref USING prefs;", "          v_pref := true;"],
};
const MODE = process.env.NEW_MIGRATION ?? "";
for (const m of (process.env.MUTANT ?? "").split(",").filter(Boolean)) {
  const [from, to] = MUTANTS[m] ?? [];
  if (!from || !FIX.includes(from)) throw new Error(`mutant ${m}: anchor not found`);
  FIX = FIX.replace(from, to);
  console.log(`MUTANT=${m} (expect FAILs)`);
}
if (MODE) console.log(`NEW_MIGRATION=${MODE}: sms_claim_due before the fix (expect FAILs)`);
const { check, failures } = checker();

const U = "11111111-1111-4111-8111-111111111111";
const claim = newestFunctionSql("sms_claim_due", VERSION);
const quiet = newestFunctionSql("sms_quiet_release");
const kind = newestFunctionSql("job_reminder_kind");
const rem = readMigration("20261030031059_job_reminder_choices.sql");
const rows = rem.slice(rem.indexOf("CREATE TABLE IF NOT EXISTS public.job_reminder_types"), rem.indexOf("CREATE UNIQUE INDEX IF NOT EXISTS job_reminder_types_match_key"));
const seed = rem.slice(rem.indexOf("INSERT INTO public.job_reminder_types AS t"), rem.indexOf("-- Which reminder a notification is"));

const db = new PGlite();
const q = async (sql, args) => (await db.query(sql, args)).rows;
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
CREATE TABLE public.notifications (id uuid primary key default gen_random_uuid(), user_id uuid not null, title text not null,
  message text not null, type text not null, read boolean not null default false, link text, created_at timestamptz not null default now(), job_id uuid);
CREATE TABLE public.notification_preferences (user_id uuid unique, job_updates boolean default true, system_alerts boolean default true,
  work_status boolean default true, messages boolean default true, quiet_start time, quiet_end time,
  remind_starting_soon boolean NOT NULL DEFAULT true, remind_finish_job boolean NOT NULL DEFAULT true, remind_payout_followups boolean NOT NULL DEFAULT true);
CREATE TABLE public.notification_type_pref_map (type text primary key, pref_column text);
INSERT INTO public.notification_type_pref_map VALUES ('job_update','job_updates'),('job_updates','job_updates'),('warning','system_alerts'),('info','work_status'),('message','messages');
CREATE TABLE public.sms_messages (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), notification_id uuid UNIQUE, user_id uuid NOT NULL,
  category text, kind text, status text NOT NULL, reason text, due_at timestamptz, provider_sid text, phone_hash text,
  provider_error_code text, created_at timestamptz NOT NULL DEFAULT now(), sent_at timestamptz);
CREATE TABLE public.sms_consent (user_id uuid primary key, sms_opt_in boolean, phone_e164 text, job_match_texts boolean, opted_in_at timestamptz);
CREATE TABLE public.profiles (user_id uuid, is_seed boolean default false, ban_status text default 'active', auto_suspended_until timestamptz);
CREATE TABLE public.test_accounts (user_id uuid);
CREATE FUNCTION public.feature_enabled_for_user(text, uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT true $$;
INSERT INTO public.sms_consent VALUES ('${U}', true, '+12255550123', true, now() - interval '30 days');
INSERT INTO public.profiles (user_id) VALUES ('${U}');
-- Changes to my jobs OFF, Account and safety alerts OFF, Starting soon switch OFF; everything else on.
INSERT INTO public.notification_preferences (user_id, job_updates, system_alerts, remind_starting_soon) VALUES ('${U}', false, false, false);
${rows}
${seed}
${quiet.sql}
${kind.sql}
${claim.sql}
`);
console.log(`real chain: ${claim.file}, ${quiet.file}, ${kind.file}`);
if (MODE !== "skip") for (let i = 0; i < 3; i++) await db.exec(FIX);

// 2:00 PM Central on a weekday: outside every quiet window.
const DAY = "2026-11-04T20:00:00Z";
const texts = [
  ["Confirm you'll be there", "job_update", "Tap to confirm you're still coming.", "confirm"],
  ["Still on for tomorrow?", "job_update", "Your job is tomorrow.", "dayof"],
  ["Job reposted", "warning", "We reposted the job. Don't go.", "reposted"],
  ["Starting soon", "job_update", "Your job starts in 30 minutes.", "soon"],
  ["New date or time requested", "job_updates", "Jane asked for a new time.", "plain"],
];
for (const [title, type, message, tag] of texts) {
  await db.query(`WITH n AS (INSERT INTO public.notifications (user_id, title, message, type, created_at) VALUES ($1, $2, $3, $4, $5::timestamptz - interval '5 minutes') RETURNING id)
    INSERT INTO public.sms_messages (notification_id, user_id, category, kind, status, due_at) SELECT id, $1, $6, 'job_update', 'pending', $5::timestamptz - interval '1 minute' FROM n`,
    [U, title, message, type, DAY, tag]);
}
const out = await q(`SELECT r FROM public.sms_claim_due(25, true, $1::timestamptz) r`, [DAY]);
const state = Object.fromEntries((await q(`SELECT category, status, reason FROM public.sms_messages`)).map((r) => [r.category, `${r.status}${r.reason ? ":" + r.reason : ""}`]));
check("JOB-609: 'Confirm you'll be there' (always on) is texted with Changes to my jobs off", state.confirm === "queued", JSON.stringify(state));
check("JOB-609: 'Still on for tomorrow?' (always on) is texted with Changes to my jobs off", state.dayof === "queued", JSON.stringify(state));
check("JOB-609: 'Job reposted' (always on) is texted with Account and safety alerts off", state.reposted === "queued", JSON.stringify(state));
check("JOB-609: 'Starting soon' follows its own switch (off): skipped as pref_off", state.soon === "skipped:pref_off", JSON.stringify(state));
check("a notice that is not a job reminder still follows its category (off): skipped", state.plain === "skipped:pref_off", JSON.stringify(state));
check("each queued text is returned to the sender", out.length === Object.values(state).filter((s) => s === "queued").length, JSON.stringify(out));

// The other way round: category on, Starting soon switch on -> texted; Starting soon off with category on -> skipped.
await db.exec(`UPDATE public.notification_preferences SET job_updates = true, remind_starting_soon = false; DELETE FROM public.sms_messages; DELETE FROM public.notifications;`);
await db.query(`WITH n AS (INSERT INTO public.notifications (user_id, title, message, type, created_at) VALUES ($1, 'Starting soon', 'In 30 minutes.', 'job_update', $2::timestamptz - interval '5 minutes') RETURNING id)
  INSERT INTO public.sms_messages (notification_id, user_id, category, kind, status, due_at) SELECT id, $1, 'soon2', 'job_update', 'pending', $2::timestamptz - interval '1 minute' FROM n`, [U, DAY]);
await q(`SELECT r FROM public.sms_claim_due(25, true, $1::timestamptz) r`, [DAY]);
const soon2 = (await q(`SELECT status, reason FROM public.sms_messages`))[0];
check("JOB-609: 'Starting soon' switched off is not texted even with Changes to my jobs on", soon2.status === "skipped" && soon2.reason === "pref_off", JSON.stringify(soon2));

const acl = await q(`SELECT proacl::text a FROM pg_proc WHERE proname = 'sms_claim_due'`);
check("no EXECUTE for PUBLIC, anon or authenticated", MODE === "skip" || acl.every((r) => !/(^|[{,])=X|anon=X|authenticated=X/.test(r.a ?? "")), JSON.stringify(acl));

console.log(failures() ? `\n${failures()} FAILED` : "\nALL PASS");
process.exit(failures() ? 1 : 0);
