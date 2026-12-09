#!/usr/bin/env node
/**
 * PGlite proof for 20261207233500_activity_cores_crew_poster_move_due (fix queue 12-03 Q3-27, JOB-502).
 *
 *   npx tsx src/test/pglite/activityCoresCrewPosterMoveDue.pglite.mjs [--replay] [--before]
 *
 * get_my_activity_cores is loaded from its EFFECTIVE definition before this migration (20261115173740). --before
 * leaves the migration out: the RED checks must FAIL (count asserted). --replay applies it 3x. Every call runs AS
 * authenticated, under prod-shaped RLS: jobs (parties), group_job_helpers (the live policy: admin, the job's poster,
 * or the member), applications, backout_notices, job_continue_days.
 *
 *   C1 whole posted part: crew_poster_move_due is exactly my in-progress crews with a member owed a tap: an arrival
 *      claimed and not confirmed (not GPS-verified, not finished), or finished work not confirmed          RED before
 *   C2 posted_lean carries the same ids                                                                    RED before
 *   C3 not owed: a confirmed arrival, a GPS-verified arrival, confirmed work, a removed member, an accepted
 *      (not started) crew, a single-Helpr job, another poster's crew, an unconfirmed arrival whose work is done and
 *      confirmed: none listed (checked inside C1)
 *   C4 every key the old function returned answers exactly as before ({posted}, {applied}, NULL, {posted_lean})
 *   C5 {applied} alone carries no crew_poster_move_due (the posted part's key only)
 *   C6 one overload, STABLE SECURITY INVOKER; execute authenticated + service_role only
 */
import { readFileSync } from "node:fs";
import os from "node:os";
import { effectiveDefs } from "../helpers/effectiveFunctionDefs.ts";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const THIS = "20261207233500_activity_cores_crew_poster_move_due.sql";
const MIGRATION = readFileSync(DIR + THIS, "utf8");
const BEFORE = process.argv.includes("--before") || process.env.NEW_MIGRATION === "skip";
const REPLAY = process.argv.includes("--replay");

const BEFORE_DEFS = effectiveDefs(DIR, { before: THIS });
function fnStmt(name) {
  const d = BEFORE_DEFS.get(name);
  if (!d) throw new Error(`no migration before ${THIS} defines ${name}`);
  const open = /\bAS\s+(\$\w*\$)/i.exec(d.stmt);
  const end = d.stmt.indexOf(open[1], open.index + open[0].length);
  return `${d.stmt.slice(0, end + open[1].length)};`;
}

let failures = 0;
const check = (name, ok, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
  if (!ok) failures++;
};

const U = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const ME = U(2), H1 = U(3), H2 = U(4), OTHER = U(5);
const ARRIVED = U(101), DONE_UNCONFIRMED = U(102), CONFIRMED_ARRIVAL = U(103), VERIFIED = U(104), WORK_CONFIRMED = U(105),
  REMOVED = U(106), NOT_STARTED = U(107), SINGLE = U(108), OTHERS_CREW = U(109), ARRIVED_THEN_DONE_CONFIRMED = U(110);

const SCHEMA = `
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN CREATE ROLE service_role; END IF;
END $$;
CREATE SCHEMA IF NOT EXISTS auth;
GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
CREATE FUNCTION public.has_role(uuid, text) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT false $$;
CREATE TABLE public.jobs (
  id uuid PRIMARY KEY, title text, budget numeric, status text DEFAULT 'open', payment_status text, is_group_job boolean DEFAULT false,
  customer_id uuid, helper_id uuid, offered_to_helper_id uuid, direct_offer_status text, created_at timestamptz DEFAULT now());
CREATE TABLE public.group_job_helpers (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), job_id uuid, helper_id uuid, status text,
  helper_arrived_at timestamptz, poster_confirmed_arrival_at timestamptz, helper_arrival_verified_at timestamptz,
  helper_completed_at timestamptz, poster_confirmed_completion_at timestamptz);
CREATE TABLE public.applications (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), job_id uuid, helper_id uuid, status text,
  closed_reason text, created_at timestamptz DEFAULT now());
CREATE TABLE public.user_violations (user_id uuid, job_id uuid, violation_type text);
CREATE TABLE public.reviews (reviewer_id uuid, job_id uuid);
CREATE TABLE public.backout_notices (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), job_id uuid, user_id uuid, acknowledged_at timestamptz);
CREATE TABLE public.job_continue_days (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), job_id uuid, proposed_by uuid,
  new_date date, new_start_time time, note text, status text, helper_confirmed_at timestamptz, closed_at timestamptz);
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
GRANT SELECT ON ALL TABLES IN SCHEMA public TO authenticated;
ALTER TABLE public.jobs ENABLE ROW LEVEL SECURITY;
CREATE POLICY parties ON public.jobs FOR SELECT TO authenticated USING (customer_id = auth.uid() OR helper_id = auth.uid());
ALTER TABLE public.group_job_helpers ENABLE ROW LEVEL SECURITY;
-- The live policy's shape (20261120205350): admins, the job's poster, or the member.
CREATE POLICY "Admins and job participants can view group helpers" ON public.group_job_helpers FOR SELECT TO authenticated
  USING (public.has_role((SELECT auth.uid()), 'admin')
    OR (SELECT auth.uid()) IN (SELECT jobs.customer_id FROM public.jobs WHERE jobs.id = group_job_helpers.job_id)
    OR (SELECT auth.uid()) = helper_id);
ALTER TABLE public.backout_notices ENABLE ROW LEVEL SECURITY;
CREATE POLICY own ON public.backout_notices FOR SELECT TO authenticated USING (user_id = (SELECT auth.uid()));
CREATE FUNCTION public.get_job_offer_targets() RETURNS TABLE (job_id uuid, offered_to_helper_id uuid) LANGUAGE sql STABLE
  AS $$ SELECT j.id, j.offered_to_helper_id FROM public.jobs j WHERE j.customer_id = auth.uid() AND j.offered_to_helper_id IS NOT NULL $$;
CREATE FUNCTION public.get_jobs_for_my_applications() RETURNS SETOF public.jobs LANGUAGE sql STABLE SECURITY DEFINER
  AS $$ SELECT j.* FROM public.jobs j WHERE j.id IN (SELECT a.job_id FROM public.applications a WHERE a.helper_id = auth.uid()) $$;
CREATE FUNCTION public.get_my_pending_direct_offers() RETURNS SETOF public.jobs LANGUAGE sql STABLE SECURITY DEFINER
  AS $$ SELECT j.* FROM public.jobs j WHERE j.offered_to_helper_id = auth.uid() AND j.direct_offer_status = 'pending' $$;
GRANT EXECUTE ON FUNCTION public.get_job_offer_targets(), public.get_jobs_for_my_applications(), public.get_my_pending_direct_offers() TO authenticated;

${fnStmt("get_my_activity_cores")}
REVOKE ALL ON FUNCTION public.get_my_activity_cores(text[], text[], text[], text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_activity_cores(text[], text[], text[], text[]) TO authenticated, service_role;

INSERT INTO public.jobs (id, customer_id, helper_id, title, status, payment_status, is_group_job) VALUES
  ('${ARRIVED}', '${ME}', NULL, 'Crew, arrival to confirm', 'in_progress', 'escrow', true),
  ('${DONE_UNCONFIRMED}', '${ME}', NULL, 'Crew, work to confirm', 'in_progress', 'escrow', true),
  ('${CONFIRMED_ARRIVAL}', '${ME}', NULL, 'Crew, arrival confirmed', 'in_progress', 'escrow', true),
  ('${VERIFIED}', '${ME}', NULL, 'Crew, GPS-verified arrival', 'in_progress', 'escrow', true),
  ('${WORK_CONFIRMED}', '${ME}', NULL, 'Crew, work confirmed', 'in_progress', 'escrow', true),
  ('${REMOVED}', '${ME}', NULL, 'Crew, removed member arrived', 'in_progress', 'escrow', true),
  ('${NOT_STARTED}', '${ME}', NULL, 'Crew, booked, not started', 'accepted', 'escrow', true),
  ('${SINGLE}', '${ME}', '${H1}', 'One Helpr, arrived', 'in_progress', 'escrow', false),
  ('${OTHERS_CREW}', '${OTHER}', NULL, 'Someone else''s crew', 'in_progress', 'escrow', true),
  ('${ARRIVED_THEN_DONE_CONFIRMED}', '${ME}', NULL, 'Crew, done and confirmed after an unconfirmed arrival', 'in_progress', 'escrow', true);
INSERT INTO public.group_job_helpers (job_id, helper_id, status, helper_arrived_at, poster_confirmed_arrival_at, helper_arrival_verified_at, helper_completed_at, poster_confirmed_completion_at) VALUES
  ('${ARRIVED}', '${H1}', 'accepted', now(), NULL, NULL, NULL, NULL),
  ('${ARRIVED}', '${H2}', 'accepted', NULL, NULL, NULL, NULL, NULL),
  ('${DONE_UNCONFIRMED}', '${H1}', 'accepted', now(), now(), NULL, now(), NULL),
  ('${CONFIRMED_ARRIVAL}', '${H1}', 'accepted', now(), now(), NULL, NULL, NULL),
  ('${VERIFIED}', '${H1}', 'accepted', now(), NULL, now(), NULL, NULL),
  ('${WORK_CONFIRMED}', '${H1}', 'accepted', now(), now(), NULL, now(), now()),
  ('${REMOVED}', '${H1}', 'removed', now(), NULL, NULL, NULL, NULL),
  ('${NOT_STARTED}', '${H1}', 'accepted', now(), NULL, NULL, NULL, NULL),
  ('${OTHERS_CREW}', '${H1}', 'accepted', now(), NULL, NULL, NULL, NULL),
  ('${ARRIVED_THEN_DONE_CONFIRMED}', '${H1}', 'accepted', now(), NULL, NULL, now(), now());
`;

const JOB_COLS = ["id", "title", "status", "customer_id", "created_at"];
const APP_COLS = ["id", "job_id", "helper_id", "status"];
const KEEP = ["id", "title", "status"];
const arr = (a) => `ARRAY[${a.map((c) => `'${c}'`).join(",")}]::text[]`;

const db = new PGlite();
await db.exec(SCHEMA);
const call = async (uid, parts) => {
  await db.exec(`RESET ROLE; SELECT set_config('request.jwt.claim.sub', '${uid}', false); SET ROLE authenticated;`);
  try {
    const sql = `SELECT public.get_my_activity_cores(${arr(JOB_COLS)}, ${arr(APP_COLS)}, ${arr(KEEP)}${parts === undefined ? "" : `, ${parts}`}) AS c`;
    return (await db.query(sql)).rows[0].c;
  } catch (e) {
    return { error: e.message, code: e.code };
  } finally {
    await db.exec("RESET ROLE;");
  }
};

const PARTS = { all: undefined, posted: arr(["posted"]), applied: arr(["applied"]), lean: arr(["posted_lean"]) };
const old = {};
for (const [k, p] of Object.entries(PARTS)) old[k] = await call(ME, p);

if (!BEFORE) {
  for (let i = 0; i < (REPLAY ? 3 : 1); i++) {
    try {
      await db.exec(MIGRATION);
      console.log(`applied ${THIS}${REPLAY ? ` (${i + 1}/3)` : ""}`);
    } catch (e) {
      check(`migration applies${REPLAY ? ` (${i + 1}/3)` : ""}`, false, e.message);
    }
  }
} else {
  console.log(`--before: ${THIS} NOT applied (the RED checks must FAIL)`);
}

const now = {};
for (const [k, p] of Object.entries(PARTS)) now[k] = await call(ME, p);
const want = [ARRIVED, DONE_UNCONFIRMED].sort();
const got = (o) => (Array.isArray(o?.crew_poster_move_due) ? [...o.crew_poster_move_due].sort() : null);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

check("C1+C3 whole posted part: exactly my in-progress crews with a member owed a tap", same(got(now.posted), want) && same(got(now.all), want),
  JSON.stringify({ posted: got(now.posted), all: got(now.all), want }));
check("C2 posted_lean carries the same ids", same(got(now.lean), want), JSON.stringify(got(now.lean)));
const strip = (o) => { const c = { ...(o ?? {}) }; delete c.crew_poster_move_due; return c; };
check("C4 every other key answers exactly as before", ["all", "posted", "applied", "lean"].every((k) => same(strip(now[k]), old[k]) && !old[k]?.error),
  JSON.stringify(Object.fromEntries(Object.keys(PARTS).map((k) => [k, same(strip(now[k]), old[k])]))));
check("C5 {applied} alone has no crew_poster_move_due", now.applied && !("crew_poster_move_due" in now.applied));
const procs = (await db.query(`SELECT oid::regprocedure::text sig, proacl::text acl, prosecdef, provolatile FROM pg_proc WHERE proname = 'get_my_activity_cores'`)).rows;
check("C6 one overload, STABLE SECURITY INVOKER; execute authenticated + service_role only",
  procs.length === 1 && procs[0].prosecdef === false && procs[0].provolatile === "s"
    && /authenticated=X/.test(procs[0].acl) && /service_role=X/.test(procs[0].acl) && !/anon=/.test(procs[0].acl),
  JSON.stringify(procs));

console.log(failures ? `\n${failures} FAILED` : "\nALL PASS");
if (BEFORE) {
  const expected = 2; // C1, C2 are RED on the old function; C4-C6 hold on both.
  console.log(failures === expected ? `RED as expected (${failures}/${expected})` : `NOT RED: ${failures}/${expected} failed`);
  process.exit(failures === expected ? 0 : 1);
}
process.exit(failures ? 1 : 0);
