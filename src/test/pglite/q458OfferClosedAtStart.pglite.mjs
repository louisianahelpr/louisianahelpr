#!/usr/bin/env node
/**
 * PGlite proof for 20261209235900_q4_58_offer_closed_at_start (fix queue 1203 Q4-58, JOB-181): an offer whose
 * answer-by ran to the job's start tells the Helpr the offer closed, never that the job "went back to everyone".
 *
 *   node src/test/pglite/q458OfferClosedAtStart.pglite.mjs                    # AFTER: migration applied 3x
 *   NEW_MIGRATION=skip node src/test/pglite/q458OfferClosedAtStart.pglite.mjs # RED: the previous definition
 *
 * pglite is not a dependency (CLAUDE.md): loaded from ~/.lh-pglite (PGLITE_DIR). The "before" body is the newest
 * definition before this migration (20261209120006). Stubbed, said so: helper_accept_block_reason answers NULL,
 * member_display_name returns its fallback. Checks: the capped Helpr notice says the offer closed; a window that ended
 * before the start still says it went back to everyone; the poster's notices and the reopen are unchanged; grants stay
 * service_role only.
 */
import { readFileSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const read = (rel) => readFileSync(new URL(rel, import.meta.url).pathname, "utf8");
const MIGDIR = "../../../supabase/migrations/";
const NEW = read(`${MIGDIR}20261209235900_q4_58_offer_closed_at_start.sql`);
const MODE = process.env.NEW_MIGRATION ?? "";
if (MODE) console.log(`NEW_MIGRATION=${MODE}: running against the previous definition (expect FAILs)`);

function cut(file, name) {
  const sql = read(MIGDIR + file);
  const m = [...sql.matchAll(new RegExp(`CREATE\\s+(?:OR\\s+REPLACE\\s+)?FUNCTION\\s+public\\.${name}\\s*\\(`, "gi"))].at(-1);
  const open = /\bAS\s+(\$\w*\$)/i.exec(sql.slice(m.index));
  const bodyStart = m.index + open.index + open[0].length;
  const close = sql.indexOf(open[1], bodyStart);
  return sql.slice(m.index, sql.indexOf(";", close) + 1);
}

let failures = 0;
const check = (name, ok, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
  if (!ok) failures++;
};

const POSTER = "71c56dfb-b326-4010-b960-b18dd3966e7f";
const HELPER = "437de07d-1bd7-46c8-a451-6b46aa3bcad5";
const id = (n) => `10000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE TABLE public.jobs (
  id uuid PRIMARY KEY, customer_id uuid, helper_id uuid, status text, title text, payment_status text,
  date_needed date, start_time time, response_deadline timestamptz,
  helper_confirmed_at timestamptz, is_seed boolean DEFAULT true,
  is_group_job boolean DEFAULT false, helpers_needed int DEFAULT 1
);
CREATE TABLE public.applications (id uuid PRIMARY KEY, job_id uuid, helper_id uuid, status text, closed_reason text);
CREATE TABLE public.profiles (user_id uuid, full_name text, is_seed boolean DEFAULT true);
CREATE TABLE public.job_accept_pending (job_id uuid, helper_id uuid);
CREATE TABLE public.group_job_helpers (id uuid DEFAULT gen_random_uuid() PRIMARY KEY, job_id uuid, helper_id uuid, helper_confirmed_at timestamptz, response_deadline timestamptz);
CREATE TABLE public.notifications (user_id uuid, title text, message text, type text, link text, job_id uuid);
CREATE TABLE public.error_logs (severity text, message text, tags jsonb, context jsonb);
CREATE FUNCTION public.helper_accept_block_reason(u uuid) RETURNS text LANGUAGE sql AS $$ SELECT NULL::text $$;
CREATE FUNCTION public.member_display_name(n text, f text) RETURNS text LANGUAGE sql AS $$ SELECT f $$;
`);
await db.exec(cut("20261005184940_offer_deadline_before_start.sql", "job_offer_cutoff"));
await db.exec(cut("20261209120006_expired_offer_too_late_next_step.sql", "expire_unanswered_offers"));
if (!MODE) for (let i = 0; i < 3; i++) await db.exec(NEW);

const rows = async (sql) => (await db.query(sql)).rows;
const notice = async (job, user) => (await rows(`SELECT title, message FROM public.notifications WHERE job_id = '${job}' AND user_id = '${user}'`))[0] ?? {};
const CT = "(now() AT TIME ZONE 'America/Chicago')";

async function offer(n, payment, dateSql, startSql) {
  await db.exec(`
    INSERT INTO public.jobs (id, customer_id, helper_id, status, title, payment_status, date_needed, start_time, response_deadline)
    VALUES ('${id(n)}', '${POSTER}', '${HELPER}', 'accepted', 'Job ${n}', ${payment === null ? "NULL" : `'${payment}'`}, ${dateSql}, ${startSql}, now() - interval '1 minute');
    INSERT INTO public.applications (id, job_id, helper_id, status) VALUES ('${id(100 + n)}', '${id(n)}', '${HELPER}', 'accepted');`);
}
// Job 1: the answer-by (a minute ago) is at or after the start (yesterday): the window ran to the start.
await offer(1, "escrow", `${CT}::date - 1`, `'09:00'`);
// Job 2: three days out, so the window ended well before the start.
await offer(2, "escrow", `${CT}::date + 3`, `'09:00'`);
await db.exec(`SELECT public.expire_unanswered_offers();`);

const h1 = await notice(id(1), HELPER);
check("JOB-181: a window that ran to the start says the offer closed, no strike",
  h1.title === "You lost a job offer" && h1.message === `The deadline passed on "Job 1" when the job started, so the offer closed. No strike.`, JSON.stringify(h1));
check("JOB-181: it never says the job went back to everyone", !/went back to everyone/.test(h1.message ?? ""), JSON.stringify(h1));
const h2 = await notice(id(2), HELPER);
check("a window that ended before the start reads exactly as before",
  h2.message === `The deadline passed on "Job 2" and it went back to everyone. No strike.`, JSON.stringify(h2));
const p2 = await notice(id(2), POSTER);
check("the poster's notice is unchanged", p2.title === "Offer expired — job reopened"
  && p2.message === `Your Helpr didn't answer in time for "Job 2". It's open to everyone again, so you can pick somebody else.`, JSON.stringify(p2));
const j = await rows(`SELECT status, helper_id FROM public.jobs WHERE id IN ('${id(1)}','${id(2)}')`);
check("the jobs still reopen with nobody on them", j.length === 2 && j.every((r) => r.status === "open" && r.helper_id === null), JSON.stringify(j));
if (!MODE) {
  const acl = (await rows(`SELECT proacl::text a FROM pg_proc WHERE proname = 'expire_unanswered_offers'`))[0].a ?? "";
  check("grants: service_role only", /service_role=X/.test(acl) && !/(^|[{,])(=|anon=|authenticated=)/.test(acl), acl);
}
console.log(failures ? `\n${failures} FAILED` : "\nALL PASS");
process.exit(failures ? 1 : 0);
