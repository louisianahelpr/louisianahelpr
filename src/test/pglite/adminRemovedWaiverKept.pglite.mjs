#!/usr/bin/env node
/**
 * PGlite proof for 20261207101551_admin_removed_waiver_kept_with_helpr_blocked (JOB-562, fix queue 12-03 Q1-01).
 *
 * Two files each re-add job_cancel_id_waivers_reason_check with their own new reason: 20261206133653 (admin_cancel_job,
 * 'admin_removed') and 20261206163412 (JOB-406, 'helpr_blocked'). Replayed in filename order 163412 runs last and
 * drops 'admin_removed', so admin_cancel_job's waiver insert fails. db push runs with --include-all, so the other
 * order happens too: 163412 reaches prod first, a 'helpr_blocked' row exists, then 133653 runs and must not fail.
 *
 *   node src/test/pglite/adminRemovedWaiverKept.pglite.mjs                     # GREEN (the new file 3x, both orders)
 *   NEW_MIGRATION=skip node src/test/pglite/adminRemovedWaiverKept.pglite.mjs  # RED (filename order drops admin_removed)
 *   MUTANT=<name> node src/test/pglite/adminRemovedWaiverKept.pglite.mjs       # a planted defect: must FAIL
 *
 * Every file runs verbatim. pglite is not a dependency (CLAUDE.md): loaded from ~/.lh-pglite (PGLITE_DIR).
 */
import { readFileSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const THIS = "20261207101551_admin_removed_waiver_kept_with_helpr_blocked.sql";
const ADMIN_CANCEL = "20261206133653_admin_cancel_job_settles_no_fee.sql";
const CREW_TOLD = "20261206143054_admin_cancel_tells_the_crew.sql";
const HELPR_BLOCKED = "20261206163412_helpr_block_waives_cancel_fee.sql";
const skip = process.env.NEW_MIGRATION === "skip";
const MUTANT = process.env.MUTANT ?? "";
const MUTANTS = {
  // The new file keeps only three reasons: admin_removed is still dropped.
  [`${THIS}:noAdminRemoved`]: [THIS, "'helpr_blocked', 'admin_removed'));", "'helpr_blocked'));"],
  // The new file drops helpr_blocked: a blocked Helpr's waiver row is refused (and an existing one fails the ADD).
  [`${THIS}:noHelprBlocked`]: [THIS, "'payee_frozen', 'helpr_blocked', 'admin_removed'));", "'payee_frozen', 'admin_removed'));"],
  // 133653 as it first was: three reasons without helpr_blocked, so it fails when 163412 reached prod first.
  [`${ADMIN_CANCEL}:oldThree`]: [ADMIN_CANCEL, "'payee_frozen', 'helpr_blocked', 'admin_removed'));", "'payee_frozen', 'admin_removed'));"],
};
const mutantKey = Object.keys(MUTANTS).find((k) => k.endsWith(`:${MUTANT}`));
if (MUTANT && !mutantKey) throw new Error(`unknown MUTANT ${MUTANT}`);
const read = (name) => {
  let sql = readFileSync(DIR + name, "utf8");
  if (mutantKey && MUTANTS[mutantKey][0] === name) {
    const [, find, repl] = MUTANTS[mutantKey];
    if (!sql.includes(find)) throw new Error(`MUTANT ${MUTANT}: text not found`);
    sql = sql.replace(find, repl);
  }
  return sql;
};

const id = (n) => `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`;
const SCHEMA = `
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN CREATE ROLE service_role; END IF;
END $$;
CREATE TABLE public.jobs (id uuid PRIMARY KEY, status text NOT NULL DEFAULT 'open');
-- As 20261031220849 + 20261102074317 left it: two reasons.
CREATE TABLE public.job_cancel_id_waivers (
  job_id uuid PRIMARY KEY REFERENCES public.jobs(id) ON DELETE CASCADE,
  reason text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT job_cancel_id_waivers_reason_check CHECK (reason IN ('id_check', 'payee_frozen'))
);
INSERT INTO public.jobs (id, status) SELECT ('00000000-0000-0000-0000-' || lpad(g::text, 12, '0'))::uuid, 'cancelled'
  FROM generate_series(1, 20) g;
`;

let failures = 0;
const check = (ok, label) => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${label}`);
  if (!ok) failures++;
};
const tryInsert = async (db, n, reason) => {
  try {
    await db.query(`INSERT INTO public.job_cancel_id_waivers (job_id, reason) VALUES ($1, $2)`, [id(n), reason]);
    return true;
  } catch {
    return false;
  }
};
const tryExec = async (db, sql) => {
  try {
    await db.exec(sql);
    return null;
  } catch (e) {
    return String(e?.message ?? e);
  }
};

// 1. Filename order (CI replay, a fresh database): 133653, 143054, 163412, then this file 3x.
{
  const db = new PGlite();
  await db.exec(SCHEMA);
  check((await tryExec(db, read(ADMIN_CANCEL))) === null, "filename order: 20261206133653 applies");
  check((await tryExec(db, read(CREW_TOLD))) === null, "filename order: 20261206143054 applies");
  check((await tryExec(db, read(HELPR_BLOCKED))) === null, "filename order: 20261206163412 applies");
  check(await tryInsert(db, 1, "helpr_blocked"), "filename order: a helpr_blocked waiver is accepted before this file");
  if (!skip) {
    for (let i = 1; i <= 3; i++) check((await tryExec(db, read(THIS))) === null, `filename order: this file applies (run ${i})`);
  }
  check(await tryInsert(db, 2, "admin_removed"), "filename order: admin_cancel_job's admin_removed waiver is accepted");
  check(await tryInsert(db, 3, "helpr_blocked"), "filename order: a helpr_blocked waiver is still accepted");
  check(await tryInsert(db, 4, "id_check") && (await tryInsert(db, 5, "payee_frozen")), "filename order: id_check and payee_frozen still accepted");
  check(!(await tryInsert(db, 6, "made_up")), "filename order: any other reason is still refused");
  await db.close();
}

// 2. Deploy order (--include-all): 163412 reached prod first and wrote a helpr_blocked row, then 133653 + 143054, then this file.
{
  const db = new PGlite();
  await db.exec(SCHEMA);
  check((await tryExec(db, read(HELPR_BLOCKED))) === null, "deploy order: 20261206163412 applies first");
  check(await tryInsert(db, 7, "helpr_blocked"), "deploy order: a helpr_blocked row exists on prod");
  const err = await tryExec(db, read(ADMIN_CANCEL));
  check(err === null, `deploy order: 20261206133653 still applies over the helpr_blocked row${err ? ` (${err})` : ""}`);
  check((await tryExec(db, read(CREW_TOLD))) === null, "deploy order: 20261206143054 applies");
  if (!skip) check((await tryExec(db, read(THIS))) === null, "deploy order: this file applies over both kinds of row");
  check(await tryInsert(db, 8, "admin_removed"), "deploy order: admin_removed accepted");
  check(await tryInsert(db, 9, "helpr_blocked"), "deploy order: helpr_blocked accepted");
  await db.close();
}

console.log(failures === 0 ? "\nGREEN" : `\nRED: ${failures} check(s) failed`);
process.exit(failures === 0 ? 0 : 1);
