#!/usr/bin/env node
/**
 * PGlite proof for 20261221201003_activity_cores_refund_requests (JOB-468).
 *
 *   npx tsx src/test/pglite/activityCoresRefundRequests.pglite.mjs [--replay] [--before]
 *
 * get_my_activity_cores is loaded from its EFFECTIVE definition before this migration. --before leaves the migration
 * out: the RED checks must FAIL (count asserted). --replay applies it 3x. Every call runs AS authenticated, under
 * prod-shaped RLS.
 *
 *   C1 posted part (whole, NULL parts, posted_lean): poster_refund_requests is exactly my open requests       RED before
 *   C2 applied part: helpr_refund_requests is exactly the open ones waiting on me                             RED before
 *   C3 a request between two other people is in neither key
 *   C4 every key the old function returned answers exactly as before, on every part
 *   C5 each part carries only its own key
 *   C6 one overload, STABLE SECURITY INVOKER; execute authenticated + service_role only
 */
import { readFileSync } from "node:fs";
import os from "node:os";
import { effectiveDefs } from "../helpers/effectiveFunctionDefs.ts";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const THIS = "20261221201003_activity_cores_refund_requests.sql";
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
const P_OPEN = U(101), P_CLOSED = U(104), OTHERS = U(105), H_OPEN = U(201), H_AGREED = U(203);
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
CREATE TABLE public.refund_requests (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), job_id uuid, requester_id uuid, responder_id uuid,
  status text NOT NULL, amount_cents integer NOT NULL, refund_scope text NOT NULL, answer_by timestamptz NOT NULL);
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
ALTER TABLE public.refund_requests ENABLE ROW LEVEL SECURITY;
CREATE POLICY "refund requests parties read" ON public.refund_requests FOR SELECT TO authenticated
  USING (requester_id = (SELECT auth.uid()) OR responder_id = (SELECT auth.uid()) OR public.has_role((SELECT auth.uid()), 'admin'));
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
  ('${P_OPEN}', '${ME}', '${H1}', 'I asked for money back', 'in_progress', 'escrow'),
  ('${P_CLOSED}', '${ME}', '${H1}', 'I took it back', 'in_progress', 'escrow'),
  ('${OTHERS}', '${OTHER}', '${H1}', 'Someone else''s job', 'in_progress', 'escrow'),
  ('${H_OPEN}', '${OTHER}', '${ME}', 'They asked me', 'accepted', 'escrow'),
  ('${H_AGREED}', '${OTHER}', '${ME}', 'I agreed', 'in_progress', 'escrow');
INSERT INTO public.applications (job_id, helper_id, status) VALUES
  ('${H_OPEN}', '${ME}', 'accepted'), ('${H_AGREED}', '${ME}', 'accepted');
INSERT INTO public.refund_requests (job_id, requester_id, responder_id, status, amount_cents, refund_scope, answer_by) VALUES
  ('${P_OPEN}', '${ME}', '${H1}', 'open', 2000, 'part', '2026-12-24T16:10:00Z'),
  ('${P_CLOSED}', '${ME}', '${H1}', 'closed', 2000, 'part', '2026-12-24T16:10:00Z'),
  ('${OTHERS}', '${OTHER}', '${H1}', 'open', 1500, 'part', '2026-12-24T16:10:00Z'),
  ('${H_OPEN}', '${OTHER}', '${ME}', 'open', 9000, 'all', '2026-12-24T16:10:00Z'),
  ('${H_AGREED}', '${OTHER}', '${ME}', 'agreed', 1000, 'part', '2026-12-24T16:10:00Z');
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
const mine = (now.posted?.poster_refund_requests ?? [])[0];
check("C1 posted part: my open request as the poster, with its amount and clock",
  ["all", "posted", "lean"].every((k) => same(ids(now[k], "poster_refund_requests"), [P_OPEN]))
    && mine?.amount_cents === 2000 && mine?.refund_scope === "part" && mine?.status === "open" && !!mine?.answer_by,
  JSON.stringify(mine));
check("C2 applied part: the open request waiting on me as the Helpr",
  ["all", "applied"].every((k) => same(ids(now[k], "helpr_refund_requests"), [H_OPEN])),
  JSON.stringify(ids(now.applied, "helpr_refund_requests")));
check("C3 a request between two other people is in neither key", !JSON.stringify(now).includes(OTHERS));
const strip = (o) => { const c = { ...(o ?? {}) }; delete c.poster_refund_requests; delete c.helpr_refund_requests; return c; };
check("C4 every other key answers exactly as before, on every part",
  ["all", "posted", "applied", "lean"].every((k) => same(strip(now[k]), old[k]) && !old[k]?.error),
  JSON.stringify(old.all?.error ?? ""));
check("C5 each part carries only its own key",
  now.applied && !("poster_refund_requests" in now.applied) && now.posted && !("helpr_refund_requests" in now.posted));
const procs = (await db.query(`SELECT oid::regprocedure::text sig, proacl::text acl, prosecdef, provolatile FROM pg_proc WHERE proname = 'get_my_activity_cores'`)).rows;
check("C6 one overload, STABLE SECURITY INVOKER; execute authenticated + service_role only",
  procs.length === 1 && procs[0].prosecdef === false && procs[0].provolatile === "s"
    && /authenticated=X/.test(procs[0].acl) && /service_role=X/.test(procs[0].acl) && !/anon=/.test(procs[0].acl),
  JSON.stringify(procs));

console.log(failures ? `\n${failures} FAILED` : "\nALL PASS");
if (BEFORE) {
  const expected = 2; // C1 and C2 are RED on the old function; the rest hold on both.
  console.log(failures === expected ? `RED as expected (${failures}/${expected})` : `NOT RED: ${failures}/${expected} failed`);
  process.exit(failures === expected ? 0 : 1);
}
process.exit(failures ? 1 : 0);
