#!/usr/bin/env node
/**
 * PGlite proof for 20261209162206_q4_70_block_honours_cancel_waivers.sql (JOB-413, Jobs deep audit 12-03, money).
 *
 *   npx tsx src/test/pglite/q470BlockHonoursWaivers.pglite.mjs            # GREEN: applied 3x
 *   npx tsx src/test/pglite/q470BlockHonoursWaivers.pglite.mjs --before   # RED: 20261206163412's body
 *
 * The poster blocks the hired Helpr 90 minutes before a $100 job. With the Helpr's ID check outstanding, or the
 * Helpr frozen (banned / under ban review), the sweep's fee decision (a job_cancel_id_waivers row, else
 * computeCancellationFee from the real module) must be $0 and the poster takes no strike, as poster_cancel_job.
 * Crew: the poster blocking a confirmed member a week out files no strike; an ID-outstanding member 90 min out gets no
 * fee row and no strike. Controls: a verified Helpr 90 min out keeps the $50 fee and the strike; a confirmed crew
 * member 90 min out keeps the crew_block_fees row and the strike.
 *
 * Functions load from their effective definitions before this migration (effectiveFunctionDefs);
 * payout_waits_on_identity, cancel_fee_payee_frozen and the consequence ladders are stubs. pglite from ~/.lh-pglite.
 */
import { readFileSync } from "node:fs";
import os from "node:os";
import { effectiveDefs } from "../helpers/effectiveFunctionDefs.ts";
import { computeCancellationFee } from "../../../supabase/functions/_shared/cancellationFee.ts";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const THIS = "20261209162206_q4_70_block_honours_cancel_waivers.sql";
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
const POSTER = U(2), HELPR = U(3), MEMBER = U(4), JOB = U(101), CREW = U(102);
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
  helper_on_the_way_at timestamptz, helper_arrived_at timestamptz, helper_arrival_verified_at timestamptz, poster_confirmed_arrival_at timestamptz,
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
-- job_cancel_id_waivers as 20261206163412 left it.
CREATE TABLE public.job_cancel_id_waivers (job_id uuid PRIMARY KEY REFERENCES public.jobs(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(), reason text NOT NULL DEFAULT 'id_check'
  CONSTRAINT job_cancel_id_waivers_reason_check CHECK (reason IN ('id_check', 'payee_frozen', 'helpr_blocked')));
${CREW_DDL}
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
GRANT ALL ON ALL TABLES IN SCHEMA public TO authenticated;
CREATE FUNCTION public.is_caller_banned() RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
CREATE FUNCTION public.apply_job_denial_consequence(p_user uuid, p_job uuid, p_desc text) RETURNS jsonb LANGUAGE sql AS
  $$ INSERT INTO public.user_violations (user_id, violation_type, job_id, description) VALUES (p_user, 'job_denial', p_job, p_desc) RETURNING jsonb_build_object('action', 'strike') $$;
CREATE FUNCTION public.apply_cancellation_violation_consequence(p_job uuid) RETURNS jsonb LANGUAGE sql AS
  $$ INSERT INTO public.user_violations (user_id, violation_type, job_id) VALUES (auth.uid(), 'cancel_with_helper', p_job) RETURNING jsonb_build_object('action', 'strike') $$;
CREATE TABLE public.stub_unverified (user_id uuid PRIMARY KEY);
CREATE TABLE public.stub_frozen (user_id uuid PRIMARY KEY);
CREATE FUNCTION public.payout_waits_on_identity(p uuid) RETURNS boolean LANGUAGE sql AS
  $$ SELECT EXISTS (SELECT 1 FROM public.stub_unverified s WHERE s.user_id = p) $$;
CREATE FUNCTION public.cancel_fee_payee_frozen(p uuid) RETURNS boolean LANGUAGE sql AS
  $$ SELECT EXISTS (SELECT 1 FROM public.stub_frozen s WHERE s.user_id = p) $$;
CREATE FUNCTION public.apply_consequence_ladder(p_user uuid, p_violation_type text, p_description text, p_job_id uuid,
  p_prior_count integer, p_rungs text[], p_effects text[], p_copy jsonb, p_permanent_requires_review boolean,
  p_suspension_days integer, p_clamp_to_worse_status boolean, p_admin_message_format text, p_ban_reason text)
  RETURNS jsonb LANGUAGE sql AS
  $$ INSERT INTO public.user_violations (user_id, violation_type, job_id) VALUES (p_user, p_violation_type, p_job_id) RETURNING jsonb_build_object('action', 'strike') $$;
GRANT ALL ON ALL TABLES IN SCHEMA public TO authenticated;
${FNS.map(fnStmt).join("\n\n")}
`);
if (!BEFORE) {
  for (let i = 1; i <= 3; i++) {
    try { await db.exec(MIGRATION); console.log(`applied ${THIS} (run ${i})`); }
    catch (e) { check(`migration applies (run ${i})`, false, e.message); }
  }
} else {
  console.log(`--before: ${THIS} NOT applied (the JOB-413 checks must FAIL)`);
}

const one = async (sql) => (await db.query(sql)).rows[0];
const at = (iv) => `(now() AT TIME ZONE 'America/Chicago' + interval '${iv}')`;
async function seed({ unverified = [], frozen = [] } = {}) {
  await db.exec(`
    RESET ROLE;
    DELETE FROM public.notifications; DELETE FROM public.user_violations; DELETE FROM public.user_blocks;
    DELETE FROM public.job_cancel_id_waivers; DELETE FROM public.applications; DELETE FROM public.crew_block_fees;
    DELETE FROM public.group_job_helpers; DELETE FROM public.jobs;
    DELETE FROM public.stub_unverified; DELETE FROM public.stub_frozen;
    INSERT INTO auth.users VALUES ('${POSTER}'), ('${HELPR}'), ('${MEMBER}') ON CONFLICT DO NOTHING;
    ${unverified.map((u) => `INSERT INTO public.stub_unverified VALUES ('${u}');`).join("\n")}
    ${frozen.map((u) => `INSERT INTO public.stub_frozen VALUES ('${u}');`).join("\n")}
    INSERT INTO public.jobs (id, customer_id, helper_id, title, budget, status, date_needed, start_time, helper_confirmed_at)
      VALUES ('${JOB}', '${POSTER}', '${HELPR}', 'Move a couch', 100, 'accepted',
              ${at("90 minutes")}::date, ${at("90 minutes")}::time, now() - interval '2 days');
    INSERT INTO public.applications (job_id, helper_id, status) VALUES ('${JOB}', '${HELPR}', 'accepted');`);
}
async function seedCrew(startIn, opts) {
  await seed(opts);
  await db.exec(`
    DELETE FROM public.applications; DELETE FROM public.jobs;
    INSERT INTO public.jobs (id, customer_id, title, budget, status, is_group_job, helpers_needed, date_needed, start_time)
      VALUES ('${CREW}', '${POSTER}', 'Clear a yard', 200, 'accepted', true, 2, ${at(startIn)}::date, ${at(startIn)}::time);
    INSERT INTO public.group_job_helpers (job_id, helper_id, slot_no, share_cents, helper_confirmed_at)
      VALUES ('${CREW}', '${MEMBER}', 1, 10000, now() - interval '1 day'), ('${CREW}', '${HELPR}', 2, 10000, now() - interval '1 day');
    INSERT INTO public.applications (job_id, helper_id, status) VALUES ('${CREW}', '${MEMBER}', 'accepted');`);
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
    status::text AS status, cancellation_fee::float AS recorded FROM public.jobs WHERE id = '${JOB}'`);
  const w = await one(`SELECT reason FROM public.job_cancel_id_waivers WHERE job_id = '${JOB}'`);
  return { status: j.status, recorded: j.recorded, waiver: w?.reason ?? null, fee: w ? 0 : computeCancellationFee(j) };
}
const posterStrikes = async () => (await one(`SELECT count(*)::int AS n FROM public.user_violations WHERE user_id = '${POSTER}'`)).n;

// JOB-413 (a): the poster blocks a hired Helpr whose ID check is outstanding, 90 minutes out.
await seed({ unverified: [HELPR] });
let r = await block(POSTER, HELPR);
let s = await sweepFee();
check("JOB-413: ID outstanding: the job is cancelled", s.status === "cancelled" && !r?.error, JSON.stringify({ s, r }));
check("JOB-413: ID outstanding: the fee is $0 (recorded and swept) with an id_check waiver", s.fee === 0 && s.recorded === 0 && s.waiver === "id_check", JSON.stringify(s));
check("JOB-413: ID outstanding: the poster takes no strike", (await posterStrikes()) === 0);

// JOB-413 (b): the hired Helpr is frozen (banned / under ban review).
await seed({ frozen: [HELPR] });
r = await block(POSTER, HELPR);
s = await sweepFee();
check("JOB-413: frozen Helpr: the fee is $0 with a payee_frozen waiver", s.fee === 0 && s.recorded === 0 && s.waiver === "payee_frozen", JSON.stringify(s));
check("JOB-413: frozen Helpr: the poster takes no strike", (await posterStrikes()) === 0);

// Control: a verified, unfrozen Helpr 90 minutes out keeps the 50% and the strike.
await seed();
r = await block(POSTER, HELPR);
s = await sweepFee();
check("control: verified Helpr 90 min out: $50, no waiver", s.fee === 50 && s.recorded === 50 && s.waiver === null, JSON.stringify(s));
check("control: verified Helpr 90 min out: the poster's strike stands", (await posterStrikes()) === 1);

// Control: JOB-406's Helpr-seat block is unchanged.
await seed({ unverified: [HELPR] });
r = await block(HELPR, POSTER);
s = await sweepFee();
check("control: the Helpr's own block keeps its helpr_blocked waiver", s.fee === 0 && s.waiver === "helpr_blocked", JSON.stringify(s));

// JOB-413 (c): crew, the poster blocks a confirmed member a week out: no strike.
await seedCrew("7 days");
r = await block(POSTER, MEMBER);
check("JOB-413: crew a week out: the member is off the crew", !r?.error &&
  (await one(`SELECT count(*)::int AS n FROM public.group_job_helpers WHERE helper_id = '${MEMBER}'`)).n === 0, JSON.stringify(r));
check("JOB-413: crew a week out: the poster takes no strike", (await posterStrikes()) === 0);

// JOB-413 (d): crew, an ID-outstanding member 90 minutes out: no fee row, no strike.
await seedCrew("90 minutes", { unverified: [MEMBER] });
r = await block(POSTER, MEMBER);
check("JOB-413: crew ID outstanding 90 min out: no crew_block_fees row", !r?.error &&
  (await one(`SELECT count(*)::int AS n FROM public.crew_block_fees`)).n === 0, JSON.stringify(r));
check("JOB-413: crew ID outstanding 90 min out: the poster takes no strike", (await posterStrikes()) === 0);

// JOB-413 (e): crew, a frozen member 90 minutes out: no fee row.
await seedCrew("90 minutes", { frozen: [MEMBER] });
r = await block(POSTER, MEMBER);
check("JOB-413: crew frozen member 90 min out: no crew_block_fees row, no strike",
  (await one(`SELECT count(*)::int AS n FROM public.crew_block_fees`)).n === 0 && (await posterStrikes()) === 0, JSON.stringify(r));

// Control: a confirmed, verified member 90 minutes out keeps the fee row and the strike.
await seedCrew("90 minutes");
r = await block(POSTER, MEMBER);
check("control: crew 90 min out: crew_block_fees row (50% of $100 share) and the strike",
  (await one(`SELECT fee_cents FROM public.crew_block_fees`))?.fee_cents === 5000 && (await posterStrikes()) === 1, JSON.stringify(r));

console.log(failures === 0 ? "ALL PASS" : `${failures} FAIL`);
process.exit(failures === 0 ? 0 : 1);
