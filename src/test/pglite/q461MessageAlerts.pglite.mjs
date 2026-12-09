#!/usr/bin/env node
/**
 * PGlite proof for *_q4_61_message_alerts_follow_the_chat.sql (fix queue 12-03 Q4-61):
 *   JOB-541: a reply right after the member read the chat alerts at once (only an UNREAD alert holds the next back).
 *   JOB-542: a job chat's "New message" email waits for the 15-minute unread reminder; a team thread still emails at once.
 *   JOB-606: no "waiting on your reply" reminder for a cancelled job, a job finished 25 h ago, or an applicant who
 *            was not hired; a live hired chat is still reminded.
 *
 *   node src/test/pglite/q461MessageAlerts.pglite.mjs                    # GREEN, the migration applied 3x
 *   NEW_MIGRATION=skip node src/test/pglite/q461MessageAlerts.pglite.mjs # RED: the definitions before it
 *   MUTANT=<name> node src/test/pglite/q461MessageAlerts.pglite.mjs      # each must FAIL
 *
 * The real functions, read from the migrations (never retyped): notify_message_recipient and
 * sweep_unread_message_reminders (newest before the fix, then the fix), is_off_job, job_messaging_closes_at and
 * job_legacy_completed_at (newest), 20261101183017_unread_message_reminders verbatim (its table and quiet hours).
 * Stubbed, and said so: member_display_name ("First L."), net.http_post (records each email body),
 * vault.decrypted_secrets (two fake rows), job_guarantee_claims (empty). Tables trimmed to the columns these read.
 */
import { readdirSync } from "node:fs";
import { PGlite, readMigration, newestFunctionSql, checker } from "./seriesWorld.mjs";

const FILE = readdirSync(new URL("../../../supabase/migrations/", import.meta.url).pathname).find((f) => f.endsWith("_q4_61_message_alerts_follow_the_chat.sql"));
if (!FILE) throw new Error("migration *_q4_61_message_alerts_follow_the_chat.sql not found");
const VERSION = FILE.slice(0, 14);
let FIX = readMigration(FILE);
const MUTANTS = {
  readfilter: ["       AND n.read = false\n       AND n.created_at > now() - interval '15 minutes'", "       AND n.created_at > now() - interval '15 minutes'"],
  emailnow: ["    AND NEW.team_thread_user_id IS NOT NULL;", "    AND true;"],
  noteam: ["    AND NEW.team_thread_user_id IS NOT NULL;", "    AND false;"],
  sweepnoemail: ["    IF v_rung = 1 THEN\n      SELECT p.email_messages", "    IF false THEN\n      SELECT p.email_messages"],
  closed: ["       AND (public.job_messaging_closes_at(m.job_id) IS NULL OR public.job_messaging_closes_at(m.job_id) > p_now)\n", ""],
  offjob: ["       AND NOT public.is_off_job(m.job_id, m.receiver_id)\n", ""],
};
const MODE = process.env.NEW_MIGRATION ?? "";
for (const m of (process.env.MUTANT ?? "").split(",").filter(Boolean)) {
  const [from, to] = MUTANTS[m] ?? [];
  if (!from || !FIX.includes(from)) throw new Error(`mutant ${m}: anchor not found`);
  FIX = FIX.replace(from, to);
  console.log(`MUTANT=${m} (expect FAILs)`);
}
if (MODE) console.log(`NEW_MIGRATION=${MODE}: the definitions before the fix (expect FAILs)`);
const { check, failures } = checker();

const P = "a0000000-0000-4000-8000-000000000001"; // poster
const H = "a0000000-0000-4000-8000-000000000002"; // hired Helpr
const X = "a0000000-0000-4000-8000-000000000003"; // applicant, not hired
const T = "a0000000-0000-4000-8000-000000000004"; // a member in a support thread
const S = "a0000000-0000-4000-8000-000000000005"; // staff
const J = (n) => `b0000000-0000-4000-8000-00000000000${n}`;

const notify = newestFunctionSql("notify_message_recipient", VERSION);
const sweep = newestFunctionSql("sweep_unread_message_reminders", VERSION);
const offJob = newestFunctionSql("is_off_job");
const closes = newestFunctionSql("job_messaging_closes_at");
const legacy = newestFunctionSql("job_legacy_completed_at");

const db = new PGlite();
const q = async (sql, args) => (await db.query(sql, args)).rows;
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
CREATE SCHEMA auth; CREATE TABLE auth.users (id uuid PRIMARY KEY);
INSERT INTO auth.users VALUES ('${P}'), ('${H}'), ('${X}'), ('${T}'), ('${S}');
CREATE TABLE public.jobs (id uuid PRIMARY KEY, customer_id uuid, helper_id uuid, status text, title text,
  offered_to_helper_id uuid, direct_offer_status text, completed_at timestamptz, cancelled_at timestamptz,
  poster_completed_at timestamptz, helper_completed_at timestamptz, revision_completed_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(), created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE public.job_guarantee_claims (job_id uuid, status text, closed_at timestamptz);
CREATE TABLE public.applications (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), job_id uuid, helper_id uuid, status text);
CREATE TABLE public.group_job_helpers (job_id uuid, helper_id uuid);
CREATE TABLE public.messages (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  job_id uuid, sender_id uuid NOT NULL, receiver_id uuid, content text NOT NULL, attachment_url text,
  read boolean NOT NULL DEFAULT false, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  is_system boolean NOT NULL DEFAULT false, flagged_hidden boolean DEFAULT false, team_thread_user_id uuid
);
CREATE TABLE public.thread_mutes (user_id uuid, job_id uuid, other_user_id uuid, mute_until timestamptz);
CREATE TABLE public.user_blocks (blocker_id uuid, blocked_id uuid);
CREATE TABLE public.notifications (id uuid primary key default gen_random_uuid(), user_id uuid, title text not null, message text not null,
  type text, link text, job_id uuid, read boolean default false, created_at timestamptz NOT NULL DEFAULT clock_timestamp());
CREATE TABLE public.notification_preferences (user_id uuid, message_preview boolean, email_messages boolean);
CREATE TABLE public.profiles (user_id uuid, full_name text);
CREATE TABLE public.error_logs (severity text, message text, tags jsonb, context jsonb);
CREATE SCHEMA net; CREATE SCHEMA vault;
CREATE TABLE vault.decrypted_secrets (name text, decrypted_secret text);
INSERT INTO vault.decrypted_secrets VALUES ('supabase_url', 'https://x'), ('service_role_key', 'k');
CREATE TABLE public.emails (body jsonb);
CREATE FUNCTION net.http_post(url text, headers jsonb, body jsonb) RETURNS bigint LANGUAGE sql AS $$ INSERT INTO public.emails VALUES (body) RETURNING 1::bigint $$;
GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role;
CREATE FUNCTION public.member_display_name(p_full text, p_fallback text) RETURNS text LANGUAGE sql AS $$
  SELECT COALESCE(NULLIF(split_part(btrim(p_full),' ',1),'') || COALESCE(' ' || NULLIF(left(split_part(btrim(p_full),' ',2),1),'') || '.', ''), p_fallback) $$;
INSERT INTO public.profiles VALUES ('${P}', 'Jane Doe'), ('${H}', 'Yusef Bell'), ('${X}', 'Xavier Cole'), ('${T}', 'Tia Ray'), ('${S}', 'Sam Staff');
${legacy.sql}
${closes.sql}
${offJob.sql}
${notify.sql}
CREATE TRIGGER notify AFTER INSERT ON public.messages FOR EACH ROW EXECUTE FUNCTION public.notify_message_recipient();
`);
await db.exec(readMigration("20261101183017_unread_message_reminders.sql"));
await db.exec(sweep.sql);
console.log(`real chain: ${notify.file}, ${sweep.file}, ${offJob.file}, ${closes.file}, ${legacy.file}`);
if (MODE !== "skip") for (let i = 0; i < 3; i++) await db.exec(FIX);

const link = (job, sender) => `/messages?jobId=${job}&userId=${sender}`;
const bells = async (who, l) => q(`SELECT title, read FROM public.notifications WHERE user_id = $1 AND link = $2 AND type = 'message' ORDER BY created_at`, [who, l]);
const emails = async (who) => (await q(`SELECT body FROM public.emails`)).map((r) => r.body).filter((b) => b.user_id === who);

// ── JOB-541 + JOB-542 (live): J1 is accepted, H hired. ──
await db.exec(`
INSERT INTO public.jobs (id, customer_id, helper_id, status, title) VALUES ('${J(1)}', '${P}', '${H}', 'accepted', 'Mow the yard');
INSERT INTO public.applications (job_id, helper_id, status) VALUES ('${J(1)}', '${H}', 'accepted');
INSERT INTO public.messages (job_id, sender_id, receiver_id, content) VALUES ('${J(1)}', '${P}', '${H}', 'What is the gate code?');
`);
let toH = await bells(H, link(J(1), P));
check("first message alerts the Helpr", toH.length === 1, JSON.stringify(toH));
// H opens the chat (mark_message_notifications_read marks the alert read), replies.
await db.exec(`UPDATE public.notifications SET read = true WHERE user_id = '${H}'; UPDATE public.messages SET read = true WHERE receiver_id = '${H}';
INSERT INTO public.messages (job_id, sender_id, receiver_id, content) VALUES ('${J(1)}', '${H}', '${P}', 'What is it?');
INSERT INTO public.messages (job_id, sender_id, receiver_id, content) VALUES ('${J(1)}', '${P}', '${H}', '4512');`);
toH = await bells(H, link(J(1), P));
check("JOB-541: the answer 3 minutes after the Helpr read the chat alerts at once", toH.length === 2, JSON.stringify(toH));
await db.exec(`INSERT INTO public.messages (job_id, sender_id, receiver_id, content) VALUES ('${J(1)}', '${P}', '${H}', 'left side');`);
toH = await bells(H, link(J(1), P));
check("JOB-541: a third line while that alert is still unread is still batched", toH.length === 2, JSON.stringify(toH));
check("JOB-542: no 'New message' email while the two chat live", (await emails(H)).length === 0 && (await emails(P)).length === 0,
  JSON.stringify(await q(`SELECT body FROM public.emails`)));

// A support thread still emails at once (it never reaches the sweep).
await db.exec(`INSERT INTO public.messages (sender_id, receiver_id, content, team_thread_user_id) VALUES ('${S}', '${T}', 'We fixed your payout', '${T}');`);
const toT = await emails(T);
check("JOB-542: a support (team) thread is still emailed at once", toT.length === 1 && toT[0].title === "New message from Louisiana Helpr Team", JSON.stringify(toT));

// ── The sweep: 10:00 AM CST 2026-11-02 (16:00Z) ──
const NOW1 = "2026-11-02T16:20:00Z";
await db.exec(`
INSERT INTO public.jobs (id, customer_id, helper_id, status, title, cancelled_at) VALUES ('${J(2)}', '${P}', '${H}', 'cancelled', 'Fence repair', '2026-11-02T15:00:00Z');
INSERT INTO public.jobs (id, customer_id, helper_id, status, title, completed_at) VALUES ('${J(3)}', '${P}', '${H}', 'completed', 'Paint a door', '2026-11-01T15:00:00Z');
INSERT INTO public.jobs (id, customer_id, helper_id, status, title) VALUES ('${J(4)}', '${P}', '${H}', 'accepted', 'Haul a couch');
INSERT INTO public.applications (job_id, helper_id, status) VALUES ('${J(4)}', '${H}', 'accepted'), ('${J(4)}', '${X}', 'rejected');
INSERT INTO public.jobs (id, customer_id, helper_id, status, title) VALUES ('${J(5)}', '${P}', '${H}', 'accepted', 'Wash the truck');
DELETE FROM public.emails;
INSERT INTO public.messages (job_id, sender_id, receiver_id, content, created_at) VALUES
  ('${J(2)}', '${P}', '${H}', 'are you still coming', '2026-11-02T16:00:00Z'),
  ('${J(3)}', '${P}', '${H}', 'thanks again', '2026-11-02T16:00:00Z'),
  ('${J(4)}', '${P}', '${X}', 'can you come Tuesday', '2026-11-02T16:00:00Z'),
  ('${J(5)}', '${P}', '${H}', 'bring a hose', '2026-11-02T16:00:00Z');
`);
await q(`SELECT public.sweep_unread_message_reminders($1::timestamptz)`, [NOW1]);
const rem = async (who, job) => q(`SELECT message FROM public.notifications WHERE user_id = $1 AND title = 'Unread message' AND link = $2`, [who, link(job, P)]);
check("JOB-606: no reminder for a cancelled job's chat", (await rem(H, J(2))).length === 0, JSON.stringify(await rem(H, J(2))));
check("JOB-606: no reminder for a job finished 25 h ago", (await rem(H, J(3))).length === 0, JSON.stringify(await rem(H, J(3))));
check("JOB-606: no reminder to an applicant who was not hired", (await rem(X, J(4))).length === 0, JSON.stringify(await rem(X, J(4))));
check("JOB-606: a live hired chat is still reminded", (await rem(H, J(5))).length === 1, JSON.stringify(await rem(H, J(5))));
const swept = await emails(H);
check("JOB-542: the job chat's email goes out with the 15-minute reminder and names the job",
  swept.length === 1 && swept[0].title === "New message from Jane D." && swept[0].message.includes('about "Wash the truck"')
    && swept[0].link === link(J(5), P), JSON.stringify(swept));
await q(`SELECT public.sweep_unread_message_reminders($1::timestamptz)`, ["2026-11-02T18:30:00Z"]);
check("JOB-542: the 2-hour reminder sends no second email", (await emails(H)).length === 1, JSON.stringify(await emails(H)));
await db.exec(`UPDATE public.notification_preferences SET email_messages = false; INSERT INTO public.notification_preferences VALUES ('${P}', true, false);
INSERT INTO public.messages (job_id, sender_id, receiver_id, content, created_at) VALUES ('${J(5)}', '${H}', '${P}', 'ok', '2026-11-02T18:00:00Z');`);
await q(`SELECT public.sweep_unread_message_reminders($1::timestamptz)`, ["2026-11-02T18:20:00Z"]);
check("JOB-542: the swept email follows the member's message email switch", (await emails(P)).length === 0, JSON.stringify(await emails(P)));

const acl = await q(`SELECT proname, proacl::text a FROM pg_proc WHERE proname IN ('notify_message_recipient', 'sweep_unread_message_reminders')`);
check("no EXECUTE for PUBLIC, anon or authenticated", acl.every((r) => !/(^|[{,])=X|anon=X|authenticated=X/.test(r.a ?? "")), JSON.stringify(acl));

console.log(failures() ? `\n${failures()} FAILED` : "\nALL PASS");
process.exit(failures() ? 1 : 0);
