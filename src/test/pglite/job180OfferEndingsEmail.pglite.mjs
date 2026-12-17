#!/usr/bin/env node
/**
 * PGlite proof for 20261217110200_job180_offer_endings_email (Jobs deep audit 12-03, JOB-180).
 *
 *   node src/test/pglite/job180OfferEndingsEmail.pglite.mjs                    # GREEN (the migration 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/job180OfferEndingsEmail.pglite.mjs # RED (the 20261209235000 matcher)
 *
 * jobs_notice_email_type decides whether trg_email_jobs_notice emails a notifications row. The offer's endings
 * must now return 'job_updates'; Declutter's 'new_offers' "Offer withdrawn", an unrelated title and every title the
 * previous matcher already listed keep their old answer.
 */
import { readFileSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const THIS = "20261217110200_job180_offer_endings_email.sql";
const PREV = "20261209235000_job_visits.sql";
const skip = process.env.NEW_MIGRATION === "skip";

const cutMatcher = (file) => {
  const sql = readFileSync(DIR + file, "utf8");
  const at = sql.search(/CREATE OR REPLACE FUNCTION public\.jobs_notice_email_type\(/);
  const open = /\bAS\s+(\$\w*\$)/i.exec(sql.slice(at));
  const start = at + open.index + open[0].length;
  return sql.slice(at, sql.indexOf(open[1], start) + open[1].length) + ";";
};

const db = new PGlite();
await db.exec(`
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN CREATE ROLE service_role; END IF;
END $$;`);
await db.exec(cutMatcher(PREV));
const before = async (type, title) => (await db.query("SELECT public.jobs_notice_email_type($1, $2) AS t", [type, title])).rows[0].t;
const CASES = [
  ["job_updates", "Pat accepted your offer", "job_updates"],
  ["job_updates", "Offer withdrawn", "job_updates"],
  ["expired", "You lost a job offer", "job_updates"],
  ["job_updates", "Two jobs booked at the same time", "job_updates"],
  ["new_offers", "Offer withdrawn", null],
  ["job_updates", "Nobody sends this", null],
];
const prevAnswers = {};
for (const t of ["You're booked", "Running late", "Visit in 2 hours", "You got a direct job offer!", "Starting soon"]) {
  for (const ty of ["financial_alerts", "job_updates", "new_offers", "job_update"]) prevAnswers[`${ty}|${t}`] = await before(ty, t);
}
if (!skip) {
  const sql = readFileSync(DIR + THIS, "utf8");
  for (let i = 0; i < 3; i++) await db.exec(sql);
  console.log("migration applied 3x");
} else console.log("NEW_MIGRATION=skip: the 20261209235000 matcher");

let failed = 0;
const ok = (name, cond, extra = "") => {
  console.log(`${cond ? "PASS" : "FAIL"}  ${name}${cond ? "" : `  ${extra}`}`);
  if (!cond) failed++;
};
for (const [type, title, want] of CASES) {
  const got = await before(type, title);
  ok(`${type} "${title}" -> ${want}`, got === want, `got ${got}`);
}
for (const [k, want] of Object.entries(prevAnswers)) {
  const [ty, t] = k.split("|");
  ok(`unchanged: ${k}`, (await before(ty, t)) === want);
}
const acl = (await db.query("SELECT proacl::text AS a FROM pg_proc WHERE proname = 'jobs_notice_email_type'")).rows[0].a;
ok("grants: service_role only", !/authenticated|anon/.test(acl ?? "") , acl);
console.log(failed ? `${failed} FAILED` : "ALL PASS");
process.exit(failed ? 1 : 0);
