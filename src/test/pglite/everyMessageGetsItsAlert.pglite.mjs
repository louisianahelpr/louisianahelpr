#!/usr/bin/env node
/**
 * PGlite proof for *_every_message_gets_its_alert.sql (messages audit 12-27):
 *   MNO-07: what a person writes right after a "Job update" line or an "Unread message" reminder alerts at once.
 *   MNO-08: a message written after a reminder gets its own email and reminder; still 2 a day for one chat, none at night.
 *   MNO-12: a chat line that comes with its own notice sends no second alert.
 *   MNO-20: a support answer is one email. MNO-24: voice notes, photos, PDFs and locations are named, never as numbers.
 *
 *   node src/test/pglite/everyMessageGetsItsAlert.pglite.mjs                    # GREEN, the migration applied 3x
 *   NEW_MIGRATION=skip node src/test/pglite/everyMessageGetsItsAlert.pglite.mjs # RED: the definitions before it
 *   MUTANT=<name> node src/test/pglite/everyMessageGetsItsAlert.pglite.mjs      # each must FAIL
 *
 * The real functions, read from the migrations (never retyped), in the same trimmed world as q461MessageAlerts:
 * member_display_name, net.http_post and vault.decrypted_secrets are stubs; tables hold only the columns these read.
 */
import { readdirSync } from "node:fs";
import { PGlite, readMigration, newestFunctionSql, checker } from "./seriesWorld.mjs";

const FILE = readdirSync(new URL("../../../supabase/migrations/", import.meta.url).pathname).find((f) => f.endsWith("_every_message_gets_its_alert.sql"));
if (!FILE) throw new Error("migration *_every_message_gets_its_alert.sql not found");
const VERSION = FILE.slice(0, 14);
let FIX = readMigration(FILE);
const MUTANTS = {
  hold: ["       AND (COALESCE(NEW.is_system, false) OR n.title NOT IN ('Job update', 'Unread message'))\n", ""],
  oldest: ["              (m.created_at > COALESCE(last_first.sent_at, '-infinity'::timestamptz)) DESC,\n", ""],
  second: ["              (m.id IS NOT DISTINCT FROM last_first.message_id) DESC,\n", ""],
  support: ["    AND NOT EXISTS (SELECT 1 FROM public.support_replies sr WHERE sr.id = NEW.client_id);", ";"],
  own: ["  IF COALESCE(current_setting('app.message_has_own_notice', true), '') = 'on' THEN", "  IF false THEN"],
  late: ["n.title = 'Running late' AND n.job_id", "false AND n.job_id"],
  spot: ["  ELSIF preview_full LIKE '📍 Location: %' THEN", "  ELSIF false THEN"],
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
INSERT INTO auth.users VALUES ('${P}'), ('${H}'), ('${T}'), ('${S}');
CREATE TABLE public.jobs (id uuid PRIMARY KEY, customer_id uuid, helper_id uuid, status text, title text,
  offered_to_helper_id uuid, direct_offer_status text, completed_at timestamptz, cancelled_at timestamptz,
  poster_completed_at timestamptz, helper_completed_at timestamptz, revision_completed_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(), created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE public.job_guarantee_claims (job_id uuid, status text, closed_at timestamptz);
CREATE TABLE public.applications (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), job_id uuid, helper_id uuid, status text);
CREATE TABLE public.group_job_helpers (job_id uuid, helper_id uuid);
CREATE TABLE public.messages (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  job_id uuid, sender_id uuid NOT NULL, receiver_id uuid, content text NOT NULL, attachment_url text, attachment_mime text,
  client_id uuid, read boolean NOT NULL DEFAULT false, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  is_system boolean NOT NULL DEFAULT false, flagged_hidden boolean DEFAULT false, team_thread_user_id uuid
);
CREATE TABLE public.support_replies (id uuid PRIMARY KEY);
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
INSERT INTO public.profiles VALUES ('${P}', 'Jane Doe'), ('${H}', 'Yusef Bell'), ('${T}', 'Tia Ray'), ('${S}', 'Sam Staff');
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
const bells = (who, l) => q(`SELECT title, message FROM public.notifications WHERE user_id = $1 AND link = $2 ORDER BY created_at`, [who, l]);
const emails = async (who) => (await q(`SELECT body FROM public.emails`)).map((r) => r.body).filter((b) => b.user_id === who);
const say = (job, from, to, content, extra = {}) => {
  const row = { job_id: job, sender_id: from, receiver_id: to, content, ...extra };
  const cols = Object.keys(row);
  return q(`INSERT INTO public.messages (${cols.join(", ")}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(", ")})`, Object.values(row));
};
await db.exec(`INSERT INTO public.jobs (id, customer_id, helper_id, status, title) VALUES
  ('${J(1)}', '${P}', '${H}', 'accepted', 'Mow the yard'), ('${J(2)}', '${P}', '${H}', 'accepted', 'Haul a couch'), ('${J(3)}', '${P}', '${H}', 'accepted', 'Wash the truck');`);

// MNO-07
await say(J(1), P, H, "✓ Hired", { is_system: true });
await say(J(1), P, H, "The gate code is 4512");
let got = await bells(H, link(J(1), P));
check("MNO-07: the poster's first words after 'Hired' alert at once", got.length === 2 && got[1].message === "The gate code is 4512", JSON.stringify(got));
await say(J(1), P, H, "Side gate");
got = await bells(H, link(J(1), P));
check("MNO-07: a second line while the first is unread is still the same alert", got.length === 2, JSON.stringify(got));
await q(`INSERT INTO public.notifications (user_id, title, message, type, link) VALUES ($1, 'Unread message', 'x', 'message', $2)`, [H, link(J(2), P)]);
await say(J(2), P, H, "Still coming?");
got = await bells(H, link(J(2), P));
check("MNO-07: a new message right after a reminder alerts at once", got.length === 2, JSON.stringify(got));

// MNO-24
const KINDS = [
  [{ attachment_url: "a", attachment_mime: "audio/mp4" }, "", "Voice note"],
  [{ attachment_url: "a", attachment_mime: "image/png" }, "", "Photo"],
  [{ attachment_url: "a", attachment_mime: "application/pdf" }, "", "PDF"],
  [{}, "📍 Location: 30.451468,-91.187149", "Shared a location"],
];
for (const [extra, content, want] of KINDS) {
  await db.exec("DELETE FROM public.notifications");
  await say(J(3), P, H, content, extra);
  got = await bells(H, link(J(3), P));
  check(`MNO-24: "${want}"`, got.length === 1 && got[0].message === want, JSON.stringify(got));
}

// MNO-12
await db.exec(`DELETE FROM public.notifications; BEGIN; SELECT set_config('app.message_has_own_notice', 'on', true);`);
await say(J(3), H, P, "Running about 15 minutes late. Sorry for the wait.");
await db.exec("COMMIT");
check("MNO-12: a line with its own notice sends no alert of its own", (await bells(P, link(J(3), H))).length === 0);
await say(J(3), H, P, "Almost there");
check("MNO-12: the next line alerts as always", (await bells(P, link(J(3), H))).length === 1);

// MNO-20
const REPLY = "c0000000-0000-4000-8000-000000000001";
await db.exec(`DELETE FROM public.emails; INSERT INTO public.support_replies VALUES ('${REPLY}');`);
await q(`INSERT INTO public.messages (sender_id, receiver_id, content, team_thread_user_id, client_id) VALUES ($1, $2, 'About "x": fixed', $2, $3)`, [S, T, REPLY]);
const toldT = await q(`SELECT 1 FROM public.notifications WHERE user_id = $1`, [T]);
check("MNO-20: a support answer keeps its alert and leaves the email to the answer itself", (await emails(T)).length === 0 && toldT.length === 1, JSON.stringify(await emails(T)));
await db.exec("DELETE FROM public.notifications");
await q(`INSERT INTO public.messages (sender_id, receiver_id, content, team_thread_user_id) VALUES ($1, $2, 'Hello', $2)`, [S, T]);
check("MNO-20: any other team message is still emailed", (await emails(T)).length === 1, JSON.stringify(await emails(T)));

// MNO-08. Monday 2026-11-02, Central = UTC-6.
await db.exec("DELETE FROM public.notifications; DELETE FROM public.emails; DELETE FROM public.messages;");
const at = (day, hm) => `2026-11-0${day}T${hm}:00-06:00`;
const sweepAt = (day, hm) => q(`SELECT public.sweep_unread_message_reminders($1::timestamptz)`, [at(day, hm)]);
const reminders = async () => (await q(`SELECT s.rung, m.content, to_char(s.sent_at AT TIME ZONE 'America/Chicago', 'Dy HH24:MI') AS sent
  FROM public.unread_message_reminder_sends s JOIN public.messages m ON m.id = s.message_id ORDER BY s.sent_at`)).map((r) => `${r.sent} ${r.content} ${r.rung}`);
await say(J(1), P, H, "one", { created_at: at(2, "09:00") });
await say(J(1), P, H, "one more", { created_at: at(2, "09:10") });
await sweepAt(2, "09:20");
await sweepAt(2, "09:40");
check("MNO-08: two lines close together are one reminder and one email", (await emails(H)).length === 1 && (await reminders()).length === 1, JSON.stringify(await reminders()));
await sweepAt(2, "11:30");
check("MNO-08: its second reminder still comes after 2 hours", (await reminders()).join() === "Mon 09:20 one 1,Mon 11:30 one 2", JSON.stringify(await reminders()));
await say(J(1), P, H, "are you still coming at 9?", { created_at: at(2, "15:00") });
for (const hm of ["15:20", "18:00", "20:45", "22:00"]) await sweepAt(2, hm);
check("MNO-08: never more than 2 in a day, and none at night", (await reminders()).length === 2, JSON.stringify(await reminders()));
await sweepAt(3, "08:00");
let last = (await reminders()).join();
check("MNO-08: the later message gets its own reminder and email the next morning", last.endsWith("Tue 08:00 are you still coming at 9? 1") && (await emails(H)).length === 2, last);
await sweepAt(3, "10:15");
await sweepAt(3, "12:00");
await sweepAt(4, "09:00");
last = (await reminders()).join();
check("MNO-08: after that message's own second reminder, nothing new means nothing more", last.endsWith("Tue 10:15 are you still coming at 9? 2") && (await emails(H)).length === 2, last);
await say(J(1), P, H, "hello?", { created_at: at(4, "10:00") });
await sweepAt(4, "10:20");
await sweepAt(4, "10:40");
last = (await reminders()).join();
check("MNO-08: a message on another day is reminded the same day", last.endsWith("Wed 10:20 hello? 1") && (await emails(H)).length === 3, last);

// MNO-12, the other half: the poster was told in the notice, so the chat line is not a "waiting on your reply" either.
await say(J(2), H, P, "Running about 15 minutes late. Sorry for the wait.", { created_at: at(4, "11:00") });
await q(`INSERT INTO public.notifications (user_id, title, message, type, link, job_id, created_at) VALUES ($1, 'Running late', 'x', 'job_updates', '/posts', $2, $3)`, [P, J(2), at(4, "11:00")]);
await sweepAt(4, "11:20");
check("MNO-12: no reminder or email 15 minutes after a Running late notice", (await emails(P)).length === 0, JSON.stringify(await emails(P)));
await say(J(2), H, P, "Can you open the gate?", { created_at: at(4, "11:05") });
await sweepAt(4, "11:25");
check("MNO-12: what the Helpr writes next is reminded", (await emails(P)).length === 1, JSON.stringify(await emails(P)));

const acl = await q(`SELECT proname, proacl::text a FROM pg_proc WHERE proname IN ('notify_message_recipient', 'sweep_unread_message_reminders')`);
check("no EXECUTE for PUBLIC, anon or authenticated", acl.length === 2 && acl.every((r) => !/(^|[{,])=X|anon=X|authenticated=X/.test(r.a ?? "")), JSON.stringify(acl));

console.log(failures() ? `\n${failures()} FAILED` : "\nALL PASS");
process.exit(failures() ? 1 : 0);
