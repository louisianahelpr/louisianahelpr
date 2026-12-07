#!/usr/bin/env node
/**
 * PGlite proof for 20261207173929_job_status_rows_hired_not_on_the_way.sql (fix queue 12-03 Q3-22):
 *   FTU-1732: accepted -> in_progress (the Helpr's "I'm on my way") writes no "▶ Work started" row; a dispute settled
 *             back to in_progress still does.
 *   FTU-0451: the hire row says "✓ Hired"; a status row's bell is titled 'Job update', and it sends no
 *             "New message from ..." email.
 *   FTU-0469: a member's own message in a job thread names the job in the bell title and in the email.
 *
 *   node src/test/pglite/q322JobStatusRows.pglite.mjs                    # GREEN, the migration applied 3x
 *   NEW_MIGRATION=skip node src/test/pglite/q322JobStatusRows.pglite.mjs # RED: the definitions before it
 *
 * The real functions, read from the migrations (never retyped): insert_job_status_system_message and
 * notify_message_recipient (newest before the fix, then the fix), is_off_job (newest). Stubbed, and said so:
 * are_users_blocked (no blocks), member_display_name ("First L."), net.http_post (records each email body) and
 * vault.decrypted_secrets (two fake rows). Tables trimmed to the columns these read.
 */
import { readdirSync } from "node:fs";
import { PGlite, readMigration, newestFunctionSql, checker } from "./seriesWorld.mjs";

const FILE = readdirSync(new URL("../../../supabase/migrations/", import.meta.url).pathname).find((f) => f.endsWith("_job_status_rows_hired_not_on_the_way.sql"));
if (!FILE) throw new Error("migration *_job_status_rows_hired_not_on_the_way.sql not found");
const VERSION = FILE.slice(0, 14);
const FIX = readMigration(FILE);
const MODE = process.env.NEW_MIGRATION ?? "";
if (MODE) console.log(`NEW_MIGRATION=${MODE}: the definitions before the fix (expect FAILs)`);
const { check, failures } = checker();

const POSTER = "a0000000-0000-4000-8000-000000000001";
const HIRED = "a0000000-0000-4000-8000-000000000002";
const J = (n) => `b0000000-0000-4000-8000-00000000000${n}`;

const status = newestFunctionSql("insert_job_status_system_message", VERSION);
const notify = newestFunctionSql("notify_message_recipient", VERSION);
const offJob = newestFunctionSql("is_off_job");

const db = new PGlite();
const q = async (sql, args) => (await db.query(sql, args)).rows;
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
CREATE TABLE public.jobs (id uuid PRIMARY KEY, customer_id uuid, helper_id uuid, status text, title text,
  cancelled_by uuid, cancellation_reason text, offered_to_helper_id uuid, direct_offer_status text);
CREATE TABLE public.applications (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), job_id uuid, helper_id uuid, status text);
CREATE TABLE public.group_job_helpers (job_id uuid, helper_id uuid);
CREATE TABLE public.messages (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  job_id uuid, sender_id uuid NOT NULL, receiver_id uuid, content text NOT NULL, attachment_url text,
  read boolean NOT NULL DEFAULT false, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  is_system boolean NOT NULL DEFAULT false, flagged_hidden boolean DEFAULT false, team_thread_user_id uuid
);
CREATE TABLE public.thread_mutes (user_id uuid, job_id uuid, other_user_id uuid, mute_until timestamptz);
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
CREATE FUNCTION public.are_users_blocked(uuid, uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT false $$;
CREATE FUNCTION public.member_display_name(p_full text, p_fallback text) RETURNS text LANGUAGE sql AS $$
  SELECT COALESCE(NULLIF(split_part(btrim(p_full),' ',1),'') || COALESCE(' ' || NULLIF(left(split_part(btrim(p_full),' ',2),1),'') || '.', ''), p_fallback) $$;
INSERT INTO public.profiles VALUES ('${POSTER}', 'Jane Doe'), ('${HIRED}', 'Yusef Bell');
${offJob.sql}
${status.sql}
${notify.sql}
CREATE TRIGGER job_status_system_message AFTER UPDATE OF status ON public.jobs FOR EACH ROW EXECUTE FUNCTION public.insert_job_status_system_message();
CREATE TRIGGER notify AFTER INSERT ON public.messages FOR EACH ROW EXECUTE FUNCTION public.notify_message_recipient();
`);
console.log(`real chain: ${status.file}, ${notify.file}, is_off_job from ${offJob.file}`);
if (MODE !== "skip") for (let i = 0; i < 3; i++) await db.exec(FIX);

await db.exec(`
INSERT INTO public.jobs (id, customer_id, helper_id, status, title) VALUES
  ('${J(1)}', '${POSTER}', NULL, 'open', 'Mow the yard'),
  ('${J(2)}', '${POSTER}', NULL, 'open', 'Haul a very long list of old furniture and boxes out of the back shed');
INSERT INTO public.applications (job_id, helper_id, status) VALUES ('${J(1)}', '${HIRED}', 'accepted');
`);

async function move(job, set) {
  await db.exec("SET ROLE service_role");
  try { await db.exec(`UPDATE public.jobs SET ${set} WHERE id = '${job}'`); } finally { await db.exec("RESET ROLE"); }
}
const rows = async (job) => (await q(`SELECT content FROM public.messages WHERE job_id = $1 AND is_system AND receiver_id = $2 ORDER BY created_at`, [job, HIRED])).map((r) => r.content);
const bell = async (job) => (await q(`SELECT title, message FROM public.notifications WHERE user_id = $1 AND link LIKE $2 ORDER BY created_at DESC LIMIT 1`, [HIRED, `%jobId=${job}%`]))[0];

// FTU-0469: the poster's first message (email on, previews on: no preference row).
await q(`INSERT INTO public.messages (job_id, sender_id, receiver_id, content) VALUES ($1, $2, $3, 'Can you come Saturday?')`, [J(1), POSTER, HIRED]);
let b = await bell(J(1));
check("FTU-0469: a member's message names the job in the bell title", b?.title === 'Jane D. · "Mow the yard"', JSON.stringify(b));
check("FTU-0469: the member's words stay as written", b?.message === "Can you come Saturday?", JSON.stringify(b));
let mail = (await q(`SELECT body FROM public.emails ORDER BY 1::int`)).map((r) => r.body);
check("FTU-0469: the email says which job", mail.length === 1 && mail[0].message === 'Jane D. sent you a message about "Mow the yard" on Louisiana Helpr. Open the conversation to read it and reply.', JSON.stringify(mail));
check("FTU-0469: the email title is unchanged", mail[0]?.title === "New message from Jane D.", JSON.stringify(mail));

await q(`INSERT INTO public.messages (job_id, sender_id, receiver_id, content) VALUES ($1, $2, $3, 'Hi')`, [J(2), POSTER, HIRED]);
b = await bell(J(2));
check("FTU-0469: a long job name is cut to fit a lock screen (60 characters)", !!b && b.title.length <= 60 && b.title.startsWith('Jane D. · "Haul a very') && b.title.endsWith('…"'), JSON.stringify(b));

// FTU-0451: the hire.
await db.exec(`DELETE FROM public.notifications; DELETE FROM public.emails;`);
await move(J(1), `status = 'accepted', helper_id = '${HIRED}'`);
check("FTU-0451: the hire row says '✓ Hired'", (await rows(J(1))).includes("✓ Hired"), JSON.stringify(await rows(J(1))));
b = await bell(J(1));
check("FTU-0451: a status row's bell is titled 'Job update', not the poster's name", b?.title === "Job update", JSON.stringify(b));
check("FTU-0451: the bell still names the job (F443)", b?.message === '✓ Hired: "Mow the yard"', JSON.stringify(b));
mail = (await q(`SELECT body FROM public.emails`)).map((r) => r.body);
check("FTU-0451: a status row sends no 'New message from' email", mail.length === 0, JSON.stringify(mail));

// FTU-1732: "I'm on my way" moves accepted -> in_progress.
await move(J(1), `status = 'in_progress'`);
check("FTU-1732: on the way (accepted -> in_progress) writes no '▶ Work started'", !(await rows(J(1))).includes("▶ Work started"), JSON.stringify(await rows(J(1))));
await move(J(1), `status = 'disputed'`);
await move(J(1), `status = 'in_progress'`);
check("FTU-1732: a dispute settled back to in_progress still says '▶ Work started'", (await rows(J(1))).includes("▶ Work started"), JSON.stringify(await rows(J(1))));

for (const fn of ["insert_job_status_system_message", "notify_message_recipient"]) {
  const acl = (await q(`SELECT proacl::text AS a FROM pg_proc WHERE proname = $1`, [fn]))[0]?.a ?? "";
  check(`${fn}: no EXECUTE for PUBLIC, anon or authenticated`, !/(^|[{,])=X|anon=|authenticated=/.test(acl), acl);
}

console.log(failures() ? `\n${failures()} FAILED` : "\nALL PASS");
process.exit(failures() ? 1 : 0);
