#!/usr/bin/env node
/**
 * PGlite proof for 20261203183925_review_nag_emails_by_trigger (JOB-371, Jobs deep audit 12-03).
 *
 *   node src/test/pglite/reviewNagEmailsByTrigger.pglite.mjs                    # GREEN (the migration 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/reviewNagEmailsByTrigger.pglite.mjs # RED (no reminder is emailed)
 *
 * send_notice_email is stubbed to record (user, title, email type). The live trigger (trg_email_jobs_notice and
 * email_jobs_notice, 20261108201000) is loaded verbatim from its migration; jobs_notice_email_type is the newest
 * definition before this change (20261110205345) and then this migration, applied three times.
 *   R1 both review-nag-cron reminder titles ('review' rows) are emailed under 'review'
 *   R2 a 'review' row with any other title, and a Declutter-linked reminder, are not emailed by this path
 *   R3 an existing listed notice still emails (the restatement kept the rest of the list)
 */
import { readFileSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const THIS = "20261203183925_review_nag_emails_by_trigger.sql";
const skip = process.env.NEW_MIGRATION === "skip";

const id = (n) => `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`;
const [POSTER, HELPR] = [1, 2].map(id);
const JOB = id(11);

const db = new PGlite();
await db.exec(`
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN CREATE ROLE service_role; END IF;
END $$;
CREATE TABLE public.notifications (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, title text NOT NULL, message text NOT NULL,
  type text, link text, job_id uuid, read boolean DEFAULT false);
CREATE TABLE public.emails (user_id uuid, title text, type text, job_id uuid);
CREATE FUNCTION public.send_notice_email(p_user_id uuid, p_title text, p_message text, p_type text, p_link text, p_job_id uuid)
  RETURNS void LANGUAGE sql AS $$ INSERT INTO public.emails VALUES (p_user_id, p_title, p_type, p_job_id) $$;
`);

const read = (f) => readFileSync(DIR + f, "utf8");
/** The newest `CREATE OR REPLACE FUNCTION public.<name>(` statement in a file, through its closing dollar tag. */
const cutFn = (file, name) => {
  const sql = read(file);
  const m = [...sql.matchAll(new RegExp(`CREATE OR REPLACE FUNCTION public\\.${name}\\(`, "g"))].at(-1);
  const open = /\bAS\s+(\$\w*\$)/i.exec(sql.slice(m.index));
  const start = m.index + open.index + open[0].length;
  return sql.slice(m.index, sql.indexOf(open[1], start) + open[1].length) + ";";
};
// The matcher as it was before this change.
await db.exec(cutFn("20261110205345_push_titles_fit_lock_screen.sql", "jobs_notice_email_type"));
if (!skip) for (let i = 0; i < 3; i++) await db.exec(read(THIS));
// The live trigger, verbatim.
const trig = read("20261108201000_jobs_notices_email.sql");
const from = trig.indexOf("CREATE OR REPLACE FUNCTION public.email_jobs_notice()");
const to = trig.indexOf("EXECUTE FUNCTION public.email_jobs_notice();") + "EXECUTE FUNCTION public.email_jobs_notice();".length;
if (from < 0 || to < from) throw new Error("could not read trg_email_jobs_notice from its migration");
await db.exec(trig.slice(from, to));

let pass = 0;
let fail = 0;
const check = (name, ok) => {
  if (ok) pass++;
  else fail++;
  console.log(`${ok ? "PASS" : "FAIL"} ${name}`);
};
const insert = (user, title, type, link) =>
  db.query(`INSERT INTO public.notifications (user_id, title, message, type, link, job_id) VALUES ($1, $2, 'm', $3, $4, $5)`,
    [user, title, type, link, JOB]);
const emailsFor = async (title) => (await db.query(`SELECT user_id, type FROM public.emails WHERE title = $1`, [title])).rows;

// R1
await insert(POSTER, "How was your experience?", "review", `/posts?job=${JOB}`);
await insert(HELPR, "Last reminder — how was your experience?", "review", `/jobs?job=${JOB}`);
const first = await emailsFor("How was your experience?");
const last = await emailsFor("Last reminder — how was your experience?");
check("R1 the 24h reminder is emailed once, under 'review'", first.length === 1 && first[0].type === "review" && first[0].user_id === POSTER);
check("R1 the 72h reminder is emailed once, under 'review'", last.length === 1 && last[0].type === "review" && last[0].user_id === HELPR);
// R2
await insert(POSTER, "Some other review notice", "review", `/posts?job=${JOB}`);
check("R2 an unlisted 'review' title is not emailed by this path", (await emailsFor("Some other review notice")).length === 0);
await db.exec(`DELETE FROM public.emails`);
await insert(POSTER, "How was your experience?", "review", "/declutter/orders");
check("R2 a Declutter-linked row is never emailed by the Jobs trigger", (await emailsFor("How was your experience?")).length === 0);
await insert(POSTER, "How was your experience?", "info", `/posts?job=${JOB}`);
check("R2 the title under another type is not matched", (await emailsFor("How was your experience?")).length === 0);
// R3
await insert(POSTER, "Job funded", "financial_alerts", `/posts?job=${JOB}`);
check("R3 an existing listed notice still emails", (await emailsFor("Job funded")).length === 1);

console.log(`\n${pass} PASS, ${fail} FAIL${skip ? " (NEW_MIGRATION=skip)" : ""}`);
process.exit(fail > 0 ? 1 : 0);
