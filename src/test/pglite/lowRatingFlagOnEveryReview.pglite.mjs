#!/usr/bin/env node
/**
 * PGlite proof for 20261203184309_low_rating_flag_on_every_review (JOB-374 / FTU-0424, audits 12-03).
 *
 *   node src/test/pglite/lowRatingFlagOnEveryReview.pglite.mjs                    # GREEN (the migration 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/lowRatingFlagOnEveryReview.pglite.mjs # RED (plain INSERTs never flag)
 *
 * apply_low_rating_flag is loaded from its newest definition (20260927060952) and runs unchanged on a minimal schema
 * (reviews, user_violations, notifications, user_roles, profiles). auth.uid() reads request.jwt.claim.sub, as on
 * Supabase. Reviews are written by PLAIN INSERT, the way ReviewForm writes them, never through the RPC.
 *   L1 three reviews of 2 stars or less, by plain INSERT from three reviewers, flag the reviewee once and tell the admin
 *   L2 a fourth low review inside 30 days adds no second flag (the function's own dedupe)
 *   L3 a 3, 4 or 5 star review never runs the flag
 *   L4 an insert with no member session (service role) still saves and is skipped, never raising not_authenticated
 */
import { readFileSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const THIS = "20261203184309_low_rating_flag_on_every_review.sql";
const skip = process.env.NEW_MIGRATION === "skip";

const id = (n) => `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`;
const [TARGET, R1, R2, R3, R4, ADMIN, OTHER] = [1, 2, 3, 4, 5, 6, 7].map(id);

const db = new PGlite();
await db.exec(`
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN CREATE ROLE service_role; END IF;
END $$;
CREATE SCHEMA IF NOT EXISTS auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
  SELECT NULLIF(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
CREATE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS $$
  SELECT NULLIF(current_setting('request.jwt.claim.role', true), '') $$;
-- public.is_server_context() as defined in 20260915101102_null_uid_is_not_server.sql.
CREATE FUNCTION public.is_server_context() RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT auth.uid() IS NULL
     AND coalesce(auth.role(), '') NOT IN ('anon', 'authenticated')
     AND coalesce(current_setting('role', true), 'none') NOT IN ('anon', 'authenticated') $$;
CREATE TABLE public.reviews (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), job_id uuid, reviewer_id uuid, reviewee_id uuid,
  rating int NOT NULL, created_at timestamptz DEFAULT now());
CREATE TABLE public.user_violations (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, violation_type text,
  description text, reported_by uuid, action_taken text, created_at timestamptz DEFAULT now());
CREATE TABLE public.notifications (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, type text, title text,
  message text, link text, read boolean DEFAULT false);
CREATE TABLE public.user_roles (user_id uuid, role text);
CREATE TABLE public.profiles (user_id uuid PRIMARY KEY, full_name text, email text);
INSERT INTO public.user_roles VALUES ('${ADMIN}', 'admin');
INSERT INTO public.profiles VALUES ('${TARGET}', 'Tess Target', 't@example.com');
`);

const read = (f) => readFileSync(DIR + f, "utf8");
const cutFn = (file, name) => {
  const sql = read(file);
  const m = [...sql.matchAll(new RegExp(`CREATE OR REPLACE FUNCTION public\\.${name}\\(`, "g"))].at(-1);
  const open = /\bAS\s+(\$\w*\$)/i.exec(sql.slice(m.index));
  const start = m.index + open.index + open[0].length;
  return sql.slice(m.index, sql.indexOf(open[1], start) + open[1].length) + ";";
};
await db.exec(cutFn("20260927060952_low_rating_alert_links_person.sql", "apply_low_rating_flag"));
if (!skip) for (let i = 0; i < 3; i++) await db.exec(read(THIS));

let pass = 0;
let fail = 0;
const check = (name, ok) => {
  if (ok) pass++;
  else fail++;
  console.log(`${ok ? "PASS" : "FAIL"} ${name}`);
};
/** A plain INSERT in the reviewer's own session (null = no member session, the service role). */
const review = async (reviewer, reviewee, rating, session = reviewer) => {
  await db.query(`SELECT set_config('request.jwt.claim.sub', $1, false)`, [session ?? ""]);
  await db.query(`INSERT INTO public.reviews (job_id, reviewer_id, reviewee_id, rating) VALUES (gen_random_uuid(), $1, $2, $3)`,
    [reviewer, reviewee, rating]);
};
const flags = async (who) =>
  Number((await db.query(`SELECT count(*)::int AS n FROM public.user_violations WHERE user_id = $1 AND violation_type = 'low_ratings'`, [who])).rows[0].n);
const alerts = async () =>
  Number((await db.query(`SELECT count(*)::int AS n FROM public.notifications WHERE user_id = '${ADMIN}' AND title = 'Low rating alert'`)).rows[0].n);

await review(R1, TARGET, 1);
await review(R2, TARGET, 2);
check("L1 two low reviews do not flag yet", (await flags(TARGET)) === 0);
await review(R3, TARGET, 1);
check("L1 the third low review (plain INSERT) flags the reviewee once", (await flags(TARGET)) === 1);
check("L1 the admin is told once", (await alerts()) === 1);
await review(R4, TARGET, 2);
check("L2 a fourth low review adds no second flag", (await flags(TARGET)) === 1 && (await alerts()) === 1);

for (const [i, stars] of [3, 4, 5].entries()) await review(id(20 + i), OTHER, stars);
await review(id(30), OTHER, 1);
await review(id(31), OTHER, 2);
check("L3 3/4/5 star reviews never count toward the flag", (await flags(OTHER)) === 0);

let saved = true;
try {
  await review(id(40), OTHER, 1, null);
} catch (e) {
  saved = false;
  console.log(String(e));
}
const n = Number((await db.query(`SELECT count(*)::int AS n FROM public.reviews WHERE reviewer_id = '${id(40)}'`)).rows[0].n);
check("L4 a service-role low review still saves (no not_authenticated)", saved && n === 1);
check("L4 and is skipped by the flag (no member session)", (await flags(OTHER)) === 0);

console.log(`\n${pass} PASS, ${fail} FAIL${skip ? " (NEW_MIGRATION=skip)" : ""}`);
process.exit(fail > 0 ? 1 : 0);
