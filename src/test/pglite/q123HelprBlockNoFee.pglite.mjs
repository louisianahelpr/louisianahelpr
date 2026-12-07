#!/usr/bin/env node
/**
 * PGlite proof for 20261206163412_helpr_block_waives_cancel_fee.sql (JOB-406, Jobs deep audit 12-03, money).
 *
 *   npx tsx src/test/pglite/q123HelprBlockNoFee.pglite.mjs            # GREEN: applied 3x
 *   npx tsx src/test/pglite/q123HelprBlockNoFee.pglite.mjs --before   # RED: today's body (the Helpr is paid)
 *
 * The block runs as the hired Helpr 90 minutes before a $100 job, then the SWEEP'S fee decision runs on the row it
 * left: void-cancelled-payments Part A, `noFeeRecorded = idWaivedJobs.has(job.id)` (a job_cancel_id_waivers row),
 * else computeCancellationFee(job) from supabase/functions/_shared/cancellationFee.ts (the real module, imported).
 * It must come to $0 for the Helpr. Controls: the poster blocking the Helpr 90 minutes out still keeps the 50% fee
 * (no waiver), and a repeat block writes one waiver.
 *
 * Every function is loaded from its effective definition before this migration (effectiveFunctionDefs); the
 * consequence functions are stubs. pglite from ~/.lh-pglite.
 */
import { readFileSync } from "node:fs";
import os from "node:os";
import { effectiveDefs } from "../helpers/effectiveFunctionDefs.ts";
import { computeCancellationFee } from "../../../supabase/functions/_shared/cancellationFee.ts";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const THIS = "20261206163412_helpr_block_waives_cancel_fee.sql";
const BEFORE = process.argv.includes("--before");
const MIGRATION = readFileSync(DIR + THIS, "utf8");

const BEFORE_DEFS = effectiveDefs(DIR, { before: THIS });
function fnStmt(name) {
  const d = BEFORE_DEFS.get(name);
  if (!d) throw new Error(`no migration before ${THIS} defines ${name}`);
  const open = /\bAS\s+(\$\w*\$)/i.exec(d.stmt);
  const end = d.stmt.indexOf(open[1], open.index + open[0].length);
  return `${d.stmt.slice(0, end + open[1].length)};`;
}
const FNS = ["job_hours_until_start", "cancellation_fee_percent", "is_late_cancellation", "crew_fee_pays_unconfirmed",
  "crew_slot_share_cents", "job_work_started", "block_user_and_settle"];

let failures = 0;
const check = (name, ok, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
  if (!ok) failures++;
};

const U = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const POSTER = U(2), HELPR = U(3), JOB = U(101);
const CREW_DDL = (() => {
  const t = readFileSync(DIR + "20261007073145_crew_block_fee_ledger.sql", "utf8");
  const i = t.indexOf("CREATE TABLE IF NOT EXISTS public.crew_block_fees");
  return t.slice(i, t.indexOf("\n);", i) + 3);
})();

const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA IF NOT EXISTS auth;
CREATE TABLE auth.users (id uuid PRIMARY KEY);
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
CREATE TYPE public.app_role AS ENUM ('admin', 'customer', 'helper');
CREATE TABLE public.user_roles (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, role public.app_role);
CREATE TYPE public.job_status AS ENUM ('open','pending_approval','accepted','in_progress','revision_requested','completed','cancelled','disputed');
CREATE TABLE public.jobs (
  id uuid PRIMARY KEY, customer_id uuid, helper_id uuid, title text, budget numeric,
  status public.job_status NOT NULL DEFAULT 'open', is_group_job boolean DEFAULT false, helpers_needed integer DEFAULT 1,
  date_needed date, start_time time, helper_confirmed_at timestamptz, helper_completed_at timestamptz,
  helper_arrived_at timestamptz, helper_arrival_verified_at timestamptz, poster_confirmed_arrival_at timestamptz,
  cancelled_by uuid, cancelled_at timestamptz, cancellation_reason text, late_cancellation boolean,
  cancellation_fee numeric, cancellation_fee_status text, payment_status text DEFAULT 'escrow', is_seed boolean DEFAULT false,
  response_deadline timestamptz, direct_offer_status text, direct_offer_expires_at timestamptz, offered_to_helper_id uuid, parent_job_id uuid);
CREATE TABLE public.profiles (user_id uuid PRIMARY KEY, is_seed boolean DEFAULT false);
CREATE TABLE public.error_logs (severity text, message text, tags jsonb, context jsonb);
CREATE TABLE public.job_tracking (job_id uuid, helper_id uuid, status text);
CREATE TABLE public.job_continue_days (job_id uuid, status text);
CREATE TABLE public.group_job_helpers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), job_id uuid NOT NULL REFERENCES public.jobs(id) ON DELETE CASCADE,
  helper_id uuid, status text NOT NULL DEFAULT 'accepted', joined_at timestamptz DEFAULT now(), slot_no integer, share_cents integer,
  helper_confirmed_at timestamptz, helper_on_the_way_at timestamptz, helper_arrived_at timestamptz, helper_completed_at timestamptz,
  response_deadline timestamptz, UNIQUE (job_id, helper_id));
CREATE TABLE public.applications (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), job_id uuid, helper_id uuid, status text, closed_reason text, offer_message text);
CREATE TABLE public.notifications (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, type text, title text, message text, link text, job_id uuid);
CREATE TABLE public.user_blocks (blocker_id uuid, blocked_id uuid, reason text, PRIMARY KEY (blocker_id, blocked_id));
CREATE TABLE public.user_violations (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, violation_type text, job_id uuid, description text);
-- job_cancel_id_waivers as 20261031220849 + 20261102074317 left it.
CREATE TABLE public.job_cancel_id_waivers (job_id uuid PRIMARY KEY REFERENCES public.jobs(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(), reason text NOT NULL DEFAULT 'id_check'
  CONSTRAINT job_cancel_id_waivers_reason_check CHECK (reason IN ('id_check', 'payee_frozen')));
${CREW_DDL}
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
GRANT ALL ON ALL TABLES IN SCHEMA public TO authenticated;
CREATE FUNCTION public.is_caller_banned() RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
CREATE FUNCTION public.apply_job_denial_consequence(p_user uuid, p_job uuid, p_desc text) RETURNS jsonb LANGUAGE sql AS
  $$ INSERT INTO public.user_violations (user_id, violation_type, job_id, description) VALUES (p_user, 'job_denial', p_job, p_desc) RETURNING jsonb_build_object('action', 'strike') $$;
CREATE FUNCTION public.apply_cancellation_violation_consequence(p_job uuid) RETURNS jsonb LANGUAGE sql AS
  $$ INSERT INTO public.user_violations (user_id, violation_type, job_id) VALUES (auth.uid(), 'cancel_with_helper', p_job) RETURNING jsonb_build_object('action', 'strike') $$;
${FNS.map(fnStmt).join("\n\n")}
`);
if (!BEFORE) {
  for (let i = 1; i <= 3; i++) {
    try { await db.exec(MIGRATION); console.log(`applied ${THIS} (run ${i})`); }
    catch (e) { check(`migration applies (run ${i})`, false, e.message); }
  }
} else {
  console.log(`--before: ${THIS} NOT applied (the JOB-406 checks must FAIL)`);
}

const one = async (sql) => (await db.query(sql)).rows[0];
async function seed() {
  await db.exec(`
    RESET ROLE;
    DELETE FROM public.notifications; DELETE FROM public.user_violations; DELETE FROM public.user_blocks;
    DELETE FROM public.job_cancel_id_waivers; DELETE FROM public.applications; DELETE FROM public.jobs;
    INSERT INTO public.jobs (id, customer_id, helper_id, title, budget, status, date_needed, start_time, helper_confirmed_at)
      VALUES ('${JOB}', '${POSTER}', '${HELPR}', 'Move a couch', 100, 'accepted',
              (now() AT TIME ZONE 'America/Chicago' + interval '90 minutes')::date,
              (now() AT TIME ZONE 'America/Chicago' + interval '90 minutes')::time, now() - interval '2 days');
    INSERT INTO public.applications (job_id, helper_id, status) VALUES ('${JOB}', '${HELPR}', 'accepted');`);
}
async function block(who, whom) {
  await db.exec(`RESET ROLE; SELECT set_config('request.jwt.claim.sub', '${who}', false); SET ROLE authenticated;`);
  try { return (await one(`SELECT public.block_user_and_settle('${whom}', NULL) AS r`)).r; }
  catch (e) { return { error: e.message }; }
  finally { await db.exec("RESET ROLE"); }
}
/** void-cancelled-payments Part A, single job: a waiver row means 0, otherwise the ladder re-prices the job. */
async function sweepFee() {
  const j = await one(`SELECT budget::float AS budget, date_needed::text AS date_needed, start_time::text AS start_time,
    cancelled_at::text AS cancelled_at, helper_id::text AS helper_id, helper_confirmed_at::text AS helper_confirmed_at,
    status::text AS status FROM public.jobs WHERE id = '${JOB}'`);
  const waived = !!(await one(`SELECT 1 AS w FROM public.job_cancel_id_waivers WHERE job_id = '${JOB}'`));
  return { status: j.status, waived, fee: waived ? 0 : computeCancellationFee(j) };
}

// JOB-406: the hired Helpr blocks the poster 90 minutes before a $100 job.
await seed();
let r = await block(HELPR, POSTER);
let s = await sweepFee();
check("block as the Helpr cancels the job", s.status === "cancelled" && !r?.error, JSON.stringify({ s, r }));
check("JOB-406: the sweep's fee decision pays the Helpr who blocked $0", s.fee === 0, JSON.stringify(s));
check("JOB-406: a job_cancel_id_waivers row (reason helpr_blocked) is written in the same call",
  (await one(`SELECT reason FROM public.job_cancel_id_waivers WHERE job_id = '${JOB}'`))?.reason === "helpr_blocked");
const strike = await one(`SELECT violation_type FROM public.user_violations WHERE user_id = '${HELPR}'`);
check("the Helpr's late strike is unchanged (job_denial inside 24 h)", strike?.violation_type === "job_denial", JSON.stringify(strike));
r = await block(HELPR, POSTER);
check("a repeat block writes no second waiver and does not fail", !r?.error &&
  (await one(`SELECT count(*)::int AS n FROM public.job_cancel_id_waivers`)).n === 1, JSON.stringify(r));

// Control: the poster blocks the committed Helpr 90 minutes out: the 50% fee still stands.
await seed();
r = await block(POSTER, HELPR);
s = await sweepFee();
check("control: the poster's block 90 min out keeps the Helpr's 50% ($50), no waiver", s.status === "cancelled" && !s.waived && s.fee === 50, JSON.stringify(s));

// The widened check still refuses an unknown reason.
let refused = false;
try { await db.exec(`INSERT INTO public.job_cancel_id_waivers (job_id, reason) VALUES ('${JOB}', 'whatever')`); } catch { refused = true; }
check("the reason check still refuses an unknown reason", refused);

console.log(failures === 0 ? "ALL PASS" : `${failures} FAIL`);
process.exit(failures === 0 ? 0 : 1);
