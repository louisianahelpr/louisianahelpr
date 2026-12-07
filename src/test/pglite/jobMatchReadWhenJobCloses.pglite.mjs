#!/usr/bin/env node
/**
 * PGlite proof for 20261207153302_job_match_notices_read_when_job_closes (FTU-0486, fix queue Q3-16):
 *   - a job going open -> accepted marks its unread job_match notices read;
 *   - the poster's own notice about that job (type application) stays unread;
 *   - another open job's job_match notices stay unread;
 *   - a job that was not open (accepted -> in_progress) changes nothing.
 *
 *   node src/test/pglite/jobMatchReadWhenJobCloses.pglite.mjs                    # GREEN (the migration 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/jobMatchReadWhenJobCloses.pglite.mjs # RED (no trigger)
 *   MUTANT=<name> node src/test/pglite/jobMatchReadWhenJobCloses.pglite.mjs      # a planted defect: must FAIL
 *
 * pglite is not a dependency (CLAUDE.md): loaded from ~/.lh-pglite (PGLITE_DIR).
 */
import { readFileSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const THIS = "20261207153302_job_match_notices_read_when_job_closes.sql";
const skip = process.env.NEW_MIGRATION === "skip";
const MUTANT = process.env.MUTANT ?? "";
const MUTANTS = {
  // Every notice about the job is marked read, the poster's own too.
  allTypes: ["     AND n.type = 'job_match'\n", ""],
  // The trigger fires on any status change, not only leaving open.
  anyChange: ["WHEN (OLD.status::text = 'open' AND NEW.status::text IS DISTINCT FROM 'open')", "WHEN (OLD.status IS DISTINCT FROM NEW.status)"],
};
if (MUTANT && !MUTANTS[MUTANT]) throw new Error(`unknown MUTANT ${MUTANT}`);
let sql = readFileSync(DIR + THIS, "utf8");
if (MUTANT) {
  const [find, repl] = MUTANTS[MUTANT];
  if (!sql.includes(find)) throw new Error(`MUTANT ${MUTANT}: text not found`);
  sql = sql.split(find).join(repl);
}

const id = (n) => `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`;
const [JOB_A, JOB_B, JOB_C] = [11, 12, 13].map(id);

const db = new PGlite();
await db.exec(`
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated; END IF;
END $$;
CREATE TABLE public.jobs (id uuid PRIMARY KEY, status text NOT NULL);
CREATE TABLE public.notifications (
  id serial PRIMARY KEY, user_id uuid, job_id uuid REFERENCES public.jobs(id) ON DELETE SET NULL,
  type text NOT NULL, read boolean NOT NULL DEFAULT false
);
INSERT INTO public.jobs VALUES ('${JOB_A}', 'open'), ('${JOB_B}', 'open'), ('${JOB_C}', 'accepted');
INSERT INTO public.notifications (user_id, job_id, type) VALUES
  ('${id(1)}', '${JOB_A}', 'job_match'), ('${id(2)}', '${JOB_A}', 'job_match'),
  ('${id(3)}', '${JOB_A}', 'application'),
  ('${id(1)}', '${JOB_B}', 'job_match'),
  ('${id(1)}', '${JOB_C}', 'job_match');
`);
if (!skip) for (let i = 0; i < 3; i++) await db.exec(sql);

await db.exec(`UPDATE public.jobs SET status = 'accepted' WHERE id = '${JOB_A}';`);
await db.exec(`UPDATE public.jobs SET status = 'in_progress' WHERE id = '${JOB_C}';`);
const unread = async (job, type) =>
  (await db.query(`SELECT count(*)::int AS c FROM public.notifications WHERE job_id = $1 AND type = $2 AND read = false`, [job, type])).rows[0].c;

const checks = [
  ["closed job's job_match notices are read", (await unread(JOB_A, "job_match")) === 0],
  ["the poster's own notice on the closed job stays unread", (await unread(JOB_A, "application")) === 1],
  ["another open job's job_match stays unread", (await unread(JOB_B, "job_match")) === 1],
  ["a job that was not open changes nothing", (await unread(JOB_C, "job_match")) === 1],
];
let failed = 0;
for (const [name, ok] of checks) {
  console.log(`${ok ? "PASS" : "FAIL"} ${name}`);
  if (!ok) failed++;
}
if (failed) {
  console.error(`${failed} check(s) failed`);
  process.exit(1);
}
console.log("all checks passed");
