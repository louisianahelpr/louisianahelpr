#!/usr/bin/env node
/**
 * PGlite proof for 20261209080010_activity_cores_guarantee_claims (fix queue 12-03 Q3-27, JOB-457).
 *
 *   npx tsx src/test/pglite/activityCoresGuaranteeClaims.pglite.mjs [--replay] [--before]
 *
 * get_my_activity_cores is loaded from its EFFECTIVE definition before this migration (20261207233500). --before
 * leaves the migration out: the RED checks must FAIL (count asserted). --replay applies it 3x. Every call runs AS
 * authenticated, under prod-shaped RLS: jobs (parties), job_guarantee_claims (the live policy: the two parties).
 *
 *   C1 posted part (whole and NULL parts): poster_guarantee_claims is exactly my open requests as the poster
 *      (awaiting_helpr, fix_scheduled, fixed), with their clocks; not a closed one, not another poster's      RED before
 *   C2 applied part: helpr_guarantee_claims is exactly my open requests as the Helpr                       RED before
 *   C3 posted_lean keeps the completed job whose request is 'fixed' (the poster's move) and carries it       RED before
 *   C4 every key the old function returned answers exactly as before ({posted}, {applied}, NULL), and on
 *      posted_lean only the 'fixed' job is added to its posted keys
 *   C5 each part carries only its own key
 *   C6 one overload, STABLE SECURITY INVOKER; execute authenticated + service_role only
 */
import { readFileSync } from "node:fs";
import os from "node:os";
import { effectiveDefs } from "../helpers/effectiveFunctionDefs.ts";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const THIS = "20261209080010_activity_cores_guarantee_claims.sql";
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
const ME = U(2), H1 = U(3), OTHER = U(5);
// As the poster: three open requests, one closed, one on another poster's job.
const P_AWAIT = U(101), P_FIX = U(102), P_FIXED = U(103), P_CLOSED = U(104), OTHERS = U(105);
// As the Helpr (another poster's jobs I worked): two open, one disputed.
const H_AWAIT = U(201), H_FIXED = U(202), H_DISPUTED = U(203);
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
-- The shape of 20261027200455 (the columns this read touches), with its read policy.
CREATE TABLE public.job_guarantee_claims (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), job_id uuid UNIQUE, poster_id uuid,
  helper_id uuid, status text NOT NULL, helpr_answer_by timestamptz NOT NULL, fix_date date, poster_answer_by timestamptz);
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
ALTER TABLE public.job_guarantee_claims ENABLE ROW LEVEL SECURITY;
CREATE POLICY "guarantee claims: the two parties and admins read" ON public.job_guarantee_claims FOR SELECT TO authenticated
  USING (poster_id = (SELECT auth.uid()) OR helper_id = (SELECT auth.uid()) OR public.has_role((SELECT auth.uid()), 'admin'));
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

INSERT INTO public.jobs (id, customer_id, helper_id, title, status, payment_status) VALUES
  ('${P_AWAIT}', '${ME}', '${H1}', 'Asked for a fix', 'completed', 'payout_pending'),
  ('${P_FIX}', '${ME}', '${H1}', 'Fix scheduled', 'completed', 'payout_pending'),
  ('${P_FIXED}', '${ME}', '${H1}', 'Helpr says fixed', 'completed', 'payout_pending'),
  ('${P_CLOSED}', '${ME}', '${H1}', 'Request closed', 'completed', 'released'),
  ('${OTHERS}', '${OTHER}', '${H1}', 'Someone else''s job', 'completed', 'payout_pending'),
  ('${H_AWAIT}', '${OTHER}', '${ME}', 'I am asked to fix', 'completed', 'payout_pending'),
  ('${H_FIXED}', '${OTHER}', '${ME}', 'I marked it fixed', 'completed', 'payout_pending'),
  ('${H_DISPUTED}', '${OTHER}', '${ME}', 'Went to a dispute', 'completed', 'payout_pending');
INSERT INTO public.applications (job_id, helper_id, status) VALUES
  ('${H_AWAIT}', '${ME}', 'accepted'), ('${H_FIXED}', '${ME}', 'accepted'), ('${H_DISPUTED}', '${ME}', 'accepted');
INSERT INTO public.job_guarantee_claims (job_id, poster_id, helper_id, status, helpr_answer_by, fix_date, poster_answer_by) VALUES
  ('${P_AWAIT}', '${ME}', '${H1}', 'awaiting_helpr', '2026-12-10T16:10:00Z', NULL, NULL),
  ('${P_FIX}', '${ME}', '${H1}', 'fix_scheduled', '2026-12-10T16:10:00Z', '2026-12-11', NULL),
  ('${P_FIXED}', '${ME}', '${H1}', 'fixed', '2026-12-10T16:10:00Z', '2026-12-11', '2026-12-12T15:00:00Z'),
  ('${P_CLOSED}', '${ME}', '${H1}', 'closed', '2026-12-10T16:10:00Z', NULL, NULL),
  ('${OTHERS}', '${OTHER}', '${H1}', 'fixed', '2026-12-10T16:10:00Z', '2026-12-11', '2026-12-12T15:00:00Z'),
  ('${H_AWAIT}', '${OTHER}', '${ME}', 'awaiting_helpr', '2026-12-10T16:10:00Z', NULL, NULL),
  ('${H_FIXED}', '${OTHER}', '${ME}', 'fixed', '2026-12-10T16:10:00Z', '2026-12-11', '2026-12-12T15:00:00Z'),
  ('${H_DISPUTED}', '${OTHER}', '${ME}', 'disputed', '2026-12-10T16:10:00Z', NULL, NULL);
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
const ids = (o, k) => (Array.isArray(o?.[k]) ? o[k].map((r) => r.job_id).sort() : null);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const wantPoster = [P_AWAIT, P_FIX, P_FIXED].sort();
const wantHelpr = [H_AWAIT, H_FIXED].sort();
const fixedRow = (now.posted?.poster_guarantee_claims ?? []).find((r) => r.job_id === P_FIXED);
check("C1 posted part: my open requests as the poster, with their clocks",
  same(ids(now.posted, "poster_guarantee_claims"), wantPoster) && same(ids(now.all, "poster_guarantee_claims"), wantPoster)
    && fixedRow?.status === "fixed" && !!fixedRow?.poster_answer_by && fixedRow?.fix_date === "2026-12-11" && !!fixedRow?.helpr_answer_by,
  JSON.stringify({ posted: ids(now.posted, "poster_guarantee_claims"), fixedRow }));
check("C2 applied part: my open requests as the Helpr",
  same(ids(now.applied, "helpr_guarantee_claims"), wantHelpr) && same(ids(now.all, "helpr_guarantee_claims"), wantHelpr),
  JSON.stringify(ids(now.applied, "helpr_guarantee_claims")));
const leanJobs = (o) => (o?.posted_jobs ?? []).map((j) => j.id).sort();
check("C3 posted_lean keeps the 'fixed' request's done job and carries its request",
  leanJobs(now.lean).includes(P_FIXED) && same(ids(now.lean, "poster_guarantee_claims"), [P_FIXED]),
  JSON.stringify({ jobs: leanJobs(now.lean), claims: ids(now.lean, "poster_guarantee_claims") }));
const strip = (o) => { const c = { ...(o ?? {}) }; delete c.poster_guarantee_claims; delete c.helpr_guarantee_claims; return c; };
const leanOld = { ...old.lean, posted_jobs: undefined };
const leanNow = { ...strip(now.lean), posted_jobs: undefined };
check("C4 every other key answers exactly as before (posted_lean: only the 'fixed' job added)",
  ["all", "posted", "applied"].every((k) => same(strip(now[k]), old[k]) && !old[k]?.error)
    && same(leanNow, leanOld) && same(leanJobs(now.lean).filter((id) => id !== P_FIXED), leanJobs(old.lean)),
  JSON.stringify(Object.fromEntries(["all", "posted", "applied"].map((k) => [k, same(strip(now[k]), old[k])]))));
check("C5 each part carries only its own key",
  now.applied && !("poster_guarantee_claims" in now.applied) && now.posted && !("helpr_guarantee_claims" in now.posted));
const procs = (await db.query(`SELECT oid::regprocedure::text sig, proacl::text acl, prosecdef, provolatile FROM pg_proc WHERE proname = 'get_my_activity_cores'`)).rows;
check("C6 one overload, STABLE SECURITY INVOKER; execute authenticated + service_role only",
  procs.length === 1 && procs[0].prosecdef === false && procs[0].provolatile === "s"
    && /authenticated=X/.test(procs[0].acl) && /service_role=X/.test(procs[0].acl) && !/anon=/.test(procs[0].acl),
  JSON.stringify(procs));

console.log(failures ? `\n${failures} FAILED` : "\nALL PASS");
if (BEFORE) {
  const expected = 3; // C1, C2, C3 are RED on the old function; C4-C6 hold on both.
  console.log(failures === expected ? `RED as expected (${failures}/${expected})` : `NOT RED: ${failures}/${expected} failed`);
  process.exit(failures === expected ? 0 : 1);
}
process.exit(failures ? 1 : 0);
