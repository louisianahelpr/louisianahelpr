#!/usr/bin/env node
/**
 * PGlite proof for *_q4_61_running_late_reaches_the_poster.sql (fix queue 12-03 Q4-61, JOB-610): the Helpr's
 * "Running late" reaches the poster as its own always-on job notice with the new arrival time, besides the chat row.
 *
 *   node src/test/pglite/q461RunningLate.pglite.mjs                    # GREEN, the migration applied 3x
 *   NEW_MIGRATION=skip node src/test/pglite/q461RunningLate.pglite.mjs # RED: no RPC, no reminder row
 *   MUTANT=<name> node src/test/pglite/q461RunningLate.pglite.mjs      # each must FAIL
 *
 * The real objects, read from the migrations (never retyped): job_reminder_types and its rows (20261030031059),
 * job_reminder_kind (newest), sms_kind_for and jobs_notice_email_type (newest before the fix, then the fix).
 * Stubbed, and said so: auth.uid() (a setting), member_display_name ("First L."). Tables trimmed to what these read.
 */
import { readdirSync } from "node:fs";
import { PGlite, readMigration, newestFunctionSql, checker } from "./seriesWorld.mjs";

const FILE = readdirSync(new URL("../../../supabase/migrations/", import.meta.url).pathname).find((f) => f.endsWith("_q4_61_running_late_reaches_the_poster.sql"));
if (!FILE) throw new Error("migration *_q4_61_running_late_reaches_the_poster.sql not found");
const VERSION = FILE.slice(0, 14);
let FIX = readMigration(FILE);
const MUTANTS = {
  // anyone may say a job's Helpr is late
  anyone: ["     OR NOT (v_job.helper_id = v_uid\n             OR EXISTS", "     OR NOT (true\n             OR EXISTS"],
  // the notice is skipped (chat row only, as before)
  nonotice: ["  INSERT INTO public.notifications (user_id, title, message, type, link, job_id)\n  VALUES (v_job.customer_id, 'Running late',", "  PERFORM 1 WHERE false AND (v_job.customer_id, 'Running late',"],
  // the reminder row is switchable, so the category still mutes it
  switchable: ["true, NULL, 'job_updates', 'Running late', NULL, 15)", "false, 'remind_starting_soon', 'job_updates', 'Running late', NULL, 15)"],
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
const C = "a0000000-0000-4000-8000-000000000003"; // crew Helpr
const Z = "a0000000-0000-4000-8000-000000000004"; // stranger
const J1 = "b0000000-0000-4000-8000-000000000001";
const J2 = "b0000000-0000-4000-8000-000000000002";

const rem = readMigration("20261030031059_job_reminder_choices.sql");
const table = rem.slice(rem.indexOf("CREATE TABLE IF NOT EXISTS public.job_reminder_types"), rem.indexOf("CREATE UNIQUE INDEX IF NOT EXISTS job_reminder_types_match_key"));
const seed = rem.slice(rem.indexOf("INSERT INTO public.job_reminder_types AS t"), rem.indexOf("-- Which reminder a notification is"));
const kind = newestFunctionSql("job_reminder_kind");
const sms = newestFunctionSql("sms_kind_for", VERSION);
const email = newestFunctionSql("jobs_notice_email_type", VERSION);

const db = new PGlite();
const q = async (sql, args) => (await db.query(sql, args)).rows;
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.uid', true), '')::uuid $$;
CREATE TABLE public.jobs (id uuid PRIMARY KEY, customer_id uuid, helper_id uuid, status text, title text);
CREATE TABLE public.group_job_helpers (job_id uuid, helper_id uuid);
CREATE TABLE public.messages (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), job_id uuid, sender_id uuid NOT NULL, receiver_id uuid,
  content text NOT NULL, read boolean NOT NULL DEFAULT false, is_system boolean NOT NULL DEFAULT false);
CREATE TABLE public.notifications (id uuid primary key default gen_random_uuid(), user_id uuid, title text not null, message text not null,
  type text, link text, job_id uuid, read boolean default false);
CREATE TABLE public.notification_preferences (user_id uuid);
CREATE TABLE public.profiles (user_id uuid, full_name text);
CREATE FUNCTION public.member_display_name(p_full text, p_fallback text) RETURNS text LANGUAGE sql AS $$
  SELECT COALESCE(NULLIF(split_part(btrim(p_full),' ',1),'') || COALESCE(' ' || NULLIF(left(split_part(btrim(p_full),' ',2),1),'') || '.', ''), p_fallback) $$;
INSERT INTO public.profiles VALUES ('${P}', 'Jane Doe'), ('${H}', 'Yusef Bell'), ('${C}', 'Cora Lee');
INSERT INTO public.jobs VALUES ('${J1}', '${P}', '${H}', 'accepted', 'Mow the yard'), ('${J2}', '${P}', NULL, 'open', 'Rake leaves');
INSERT INTO public.group_job_helpers VALUES ('${J1}', '${C}');
${table}
${seed}
${kind.sql}
${sms.sql}
${email.sql}
`);
console.log(`real chain: ${kind.file}, ${sms.file}, ${email.file}`);
if (MODE !== "skip") for (let i = 0; i < 3; i++) await db.exec(FIX);

const as = async (uid, sql, args) => {
  await db.exec(`SET request.uid = '${uid}'`);
  try { await db.query(sql, args); return "ok"; } catch (e) { return e.message; } finally { await db.exec(`RESET request.uid`); }
};

const r1 = await as(H, `SELECT public.helper_running_late($1, 20)`, [J1]);
check("JOB-610: the hired Helpr can send Running late", r1 === "ok", r1);
const msgs = await q(`SELECT sender_id, receiver_id, content FROM public.messages WHERE job_id = $1`, [J1]);
check("JOB-610: the chat row is still sent (same words as the sheet)",
  msgs.length === 1 && msgs[0].sender_id === H && msgs[0].receiver_id === P && msgs[0].content === "Running about 20 minutes late. Sorry for the wait.", JSON.stringify(msgs));
const notes = await q(`SELECT title, message, type, link FROM public.notifications WHERE user_id = $1`, [P]);
check("JOB-610: the poster gets their own notice with the new arrival time",
  notes.length === 1 && notes[0].title === "Running late" && notes[0].type === "job_updates" && notes[0].link === `/posts?job=${J1}`
    && /^Yusef B\. is running about 20 min late on "Mow the yard"\. They expect to arrive around \d{1,2}:\d{2} [AP]M\.$/.test(notes[0].message),
  JSON.stringify(notes));
const k = notes[0] ? (await q(`SELECT * FROM public.job_reminder_kind($1, $2, $3)`, [notes[0].type, notes[0].title, notes[0].message]))[0] : null;
check("JOB-610: it is an always-on job reminder (push ignores mute and the category switch)", k?.kind === "running_late" && k?.always_on === true, JSON.stringify(k));
const smsKind = (await q(`SELECT public.sms_kind_for('job_updates', 'Running late', $1) k`, [J1]))[0].k;
check("JOB-610: texted as urgent (starting_soon), never held till 8 AM", smsKind === "starting_soon", String(smsKind));
const emailType = (await q(`SELECT public.jobs_notice_email_type('job_updates', 'Running late') t`))[0].t;
check("JOB-610: emailed under Changes to my jobs, with the words", emailType === "job_updates", String(emailType));
check("JOB-610: a crew Helpr can send it too", (await as(C, `SELECT public.helper_running_late($1, 10)`, [J1])) === "ok");
const r3 = await as(Z, `SELECT public.helper_running_late($1, 10)`, [J1]);
check("JOB-610: someone not on the job is refused", /not_your_job/.test(r3), r3);
await db.exec(`UPDATE public.jobs SET helper_id = '${H}' WHERE id = '${J2}'`);
const r4 = await as(H, `SELECT public.helper_running_late($1, 10)`, [J2]);
check("JOB-610: a job that is not booked or under way is refused", /job_not_active/.test(r4), r4);
const acl = (await q(`SELECT proacl::text a FROM pg_proc WHERE proname = 'helper_running_late'`))[0]?.a ?? "";
check("JOB-610: EXECUTE for signed-in members only, never anon or PUBLIC", /authenticated=X/.test(acl) && !/anon=X|(^|[{,])=X/.test(acl), acl);

console.log(failures() ? `\n${failures()} FAILED` : "\nALL PASS");
process.exit(failures() ? 1 : 0);
