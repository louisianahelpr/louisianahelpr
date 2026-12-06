#!/usr/bin/env node
/**
 * PGlite proof for *_job_status_notice_only_people_on_the_job (JOB-539, fix queue 12-03 Q1-22): the job-status
 * rows ("✓ Job awarded", "▶ Work started", "✓ Job completed", "✕ Job cancelled") reach only people on the job.
 *
 *   node src/test/pglite/jobStatusNoticeOnlyOnTheJob.pglite.mjs                    # GREEN, the migration applied 3x
 *   NEW_MIGRATION=skip node src/test/pglite/jobStatusNoticeOnlyOnTheJob.pglite.mjs # RED: the definition before it
 *   MUTANT=<name> node src/test/pglite/jobStatusNoticeOnlyOnTheJob.pglite.mjs      # each must FAIL
 *
 * The real functions, read from the migrations (never retyped): insert_job_status_system_message (newest before the
 * fix, then the fix itself) and is_off_job (newest). Stubbed, and said so: are_users_blocked (no blocks; not under
 * test). The tables are trimmed to the columns those two read.
 */
import { readdirSync } from "node:fs";
import { PGlite, readMigration, newestFunctionSql, checker } from "./seriesWorld.mjs";

const FILE = readdirSync(new URL("../../../supabase/migrations/", import.meta.url).pathname).find((f) => f.endsWith("_job_status_notice_only_people_on_the_job.sql"));
if (!FILE) throw new Error("migration *_job_status_notice_only_people_on_the_job.sql not found");
const VERSION = FILE.slice(0, 14);
let FIX = readMigration(FILE);
const MUTANTS = {
  // no off-the-job filter: a closed applicant still hears "✕ Job cancelled"
  nooff: ["    AND NOT public.is_off_job(NEW.id, p.participant)\n", ""],
  // no hired-only rule: a still-pending applicant hears "✓ Job awarded"
  nohired: ["      NEW.status::text NOT IN ('accepted', 'in_progress', 'completed', 'disputed')", "      true"],
  // the crew is left out of the hired-only rule
  nocrew: ["      OR EXISTS (SELECT 1 FROM public.group_job_helpers g WHERE g.job_id = NEW.id AND g.helper_id = p.participant)\n", ""],
};
const MODE = process.env.NEW_MIGRATION ?? "";
for (const m of (process.env.MUTANT ?? "").split(",").filter(Boolean)) {
  const [from, to] = MUTANTS[m] ?? [];
  if (from === undefined || !FIX.includes(from)) throw new Error(`mutant ${m}: anchor not found`);
  FIX = FIX.replace(from, to);
  console.log(`MUTANT=${m} (expect FAILs)`);
}
if (MODE) console.log(`NEW_MIGRATION=${MODE}: the definition before the fix (expect FAILs)`);
const { check, failures } = checker();

const POSTER = "a0000000-0000-4000-8000-000000000001";
const HIRED = "a0000000-0000-4000-8000-000000000002";
const PENDING = "a0000000-0000-4000-8000-000000000003"; // applied, poster wrote to them, not hired, still pending
const REJECTED = "a0000000-0000-4000-8000-000000000004"; // applied, poster wrote to them, application rejected
const CREW = "a0000000-0000-4000-8000-000000000005";
const J = (n) => `b0000000-0000-4000-8000-00000000000${n}`;

const before = newestFunctionSql("insert_job_status_system_message", VERSION);
const offJob = newestFunctionSql("is_off_job");

const db = new PGlite();
const q = async (sql) => (await db.query(sql)).rows;
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
CREATE TABLE public.jobs (id uuid PRIMARY KEY, customer_id uuid, helper_id uuid, status text,
  cancelled_by uuid, cancellation_reason text, offered_to_helper_id uuid, direct_offer_status text);
CREATE TABLE public.applications (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), job_id uuid, helper_id uuid, status text);
CREATE TABLE public.group_job_helpers (job_id uuid, helper_id uuid);
CREATE TABLE public.messages (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  job_id uuid NOT NULL, sender_id uuid NOT NULL, receiver_id uuid, content text NOT NULL,
  read boolean NOT NULL DEFAULT false, created_at timestamptz NOT NULL DEFAULT now(),
  is_system boolean NOT NULL DEFAULT false
);
GRANT ALL ON public.jobs, public.messages, public.applications, public.group_job_helpers TO service_role;
CREATE FUNCTION public.are_users_blocked(uuid, uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT false $$;
${offJob.sql}
${before.sql}
CREATE TRIGGER job_status_system_message AFTER UPDATE OF status ON public.jobs FOR EACH ROW EXECUTE FUNCTION public.insert_job_status_system_message();
`);
console.log(`real chain: insert_job_status_system_message from ${before.file}, is_off_job from ${offJob.file}`);
if (MODE !== "skip") for (let i = 0; i < 3; i++) await db.exec(FIX);

// J1: a normal job. The poster wrote to three applicants; one is hired, one still pending, one rejected.
// J2: a crew job (helper_id NULL, the crew in group_job_helpers) with one pending outsider.
// J3: an open job cancelled before anyone was hired: every applicant still on it hears it.
await db.exec(`
INSERT INTO public.jobs (id, customer_id, helper_id, status) VALUES
  ('${J(1)}', '${POSTER}', NULL, 'open'), ('${J(2)}', '${POSTER}', NULL, 'open'), ('${J(3)}', '${POSTER}', NULL, 'open');
INSERT INTO public.applications (job_id, helper_id, status) VALUES
  ('${J(1)}', '${HIRED}', 'accepted'), ('${J(1)}', '${PENDING}', 'pending'), ('${J(1)}', '${REJECTED}', 'rejected'),
  ('${J(2)}', '${CREW}', 'accepted'), ('${J(2)}', '${PENDING}', 'pending'),
  ('${J(3)}', '${PENDING}', 'pending'), ('${J(3)}', '${REJECTED}', 'rejected');
INSERT INTO public.group_job_helpers VALUES ('${J(2)}', '${CREW}');
INSERT INTO public.messages (job_id, sender_id, receiver_id, content)
SELECT j, '${POSTER}', u, 'Hi, a few questions' FROM unnest(ARRAY['${J(1)}','${J(1)}','${J(1)}','${J(2)}','${J(2)}','${J(3)}','${J(3)}']::uuid[],
  ARRAY['${HIRED}','${PENDING}','${REJECTED}','${CREW}','${PENDING}','${PENDING}','${REJECTED}']::uuid[]) AS t(j, u);
`);

async function move(job, set) {
  await db.exec("SET ROLE service_role");
  try { await db.exec(`UPDATE public.jobs SET ${set} WHERE id = '${job}'`); } finally { await db.exec("RESET ROLE"); }
}
const rowsFor = async (job, who) => (await q(`SELECT content FROM public.messages WHERE job_id = '${job}' AND is_system AND receiver_id = '${who}' ORDER BY created_at, content`)).map((r) => r.content);

await move(J(1), `status = 'accepted', helper_id = '${HIRED}'`);
check("JOB-539: the hired Helpr gets '✓ Job awarded'", (await rowsFor(J(1), HIRED)).includes("✓ Job awarded"), JSON.stringify(await rowsFor(J(1), HIRED)));
check("JOB-539: a still-pending applicant who was not hired gets no '✓ Job awarded'", (await rowsFor(J(1), PENDING)).length === 0, JSON.stringify(await rowsFor(J(1), PENDING)));
check("JOB-539: a rejected applicant gets no '✓ Job awarded'", (await rowsFor(J(1), REJECTED)).length === 0, JSON.stringify(await rowsFor(J(1), REJECTED)));

await move(J(1), `status = 'in_progress'`);
check("JOB-539: '▶ Work started' reaches the hired Helpr", (await rowsFor(J(1), HIRED)).includes("▶ Work started"));
check("JOB-539: '▶ Work started' never reaches an unhired applicant", (await rowsFor(J(1), PENDING)).length === 0 && (await rowsFor(J(1), REJECTED)).length === 0);

await move(J(1), `status = 'cancelled', cancelled_by = '${POSTER}', cancellation_reason = 'Plans changed'`);
check("JOB-539: '✕ Job cancelled' reaches the hired Helpr", (await rowsFor(J(1), HIRED)).includes("✕ Job cancelled"));
check("JOB-539: '✕ Job cancelled' never reaches a rejected applicant (off the job)", (await rowsFor(J(1), REJECTED)).length === 0, JSON.stringify(await rowsFor(J(1), REJECTED)));

await move(J(2), `status = 'accepted'`);
check("JOB-539: a crew job's crew gets '✓ Job awarded'", (await rowsFor(J(2), CREW)).includes("✓ Job awarded"), JSON.stringify(await rowsFor(J(2), CREW)));
check("JOB-539: an outsider on a crew job gets no '✓ Job awarded'", (await rowsFor(J(2), PENDING)).length === 0, JSON.stringify(await rowsFor(J(2), PENDING)));

await move(J(3), `status = 'cancelled', cancelled_by = '${POSTER}', cancellation_reason = 'Plans changed'`);
check("JOB-539: an open job cancelled before a hire still tells the applicant still on it", (await rowsFor(J(3), PENDING)).includes("✕ Job cancelled"), JSON.stringify(await rowsFor(J(3), PENDING)));
check("JOB-539: ...but not one whose application was already closed", (await rowsFor(J(3), REJECTED)).length === 0, JSON.stringify(await rowsFor(J(3), REJECTED)));

const acl = (await q(`SELECT proacl::text AS a FROM pg_proc WHERE proname = 'insert_job_status_system_message'`))[0].a ?? "";
check("no EXECUTE for PUBLIC, anon or authenticated", !/(^|[{,])=X|anon=|authenticated=/.test(acl), acl);

console.log(failures() ? `\n${failures()} FAILED` : "\nALL PASS");
process.exit(failures() ? 1 : 0);
