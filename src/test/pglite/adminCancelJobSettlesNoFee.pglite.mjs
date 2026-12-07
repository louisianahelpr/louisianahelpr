#!/usr/bin/env node
/**
 * PGlite proof for 20261206133653_admin_cancel_job_settles_no_fee (JOB-562): Admin > Jobs > Remove Job and Manual
 * Override > Cancel go through admin_cancel_job. An admin's cancel of an escrow job writes a job_cancel_id_waivers row
 * (reason 'admin_removed'), the row void-cancelled-payments and money-reconciliation settle a $0 fee from, so the poster
 * is refunded in full. A payout_pending, released or completed job is refused ('use_refund_poster'), a job that moved is
 * refused ('job_changed'), an admin who is on the job (poster, hired Helpr, crew) is refused ('admin_is_party'), a
 * member is refused (42501), and a member cannot call it as anon.
 *
 *   node src/test/pglite/adminCancelJobSettlesNoFee.pglite.mjs                    # GREEN (the migration 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/adminCancelJobSettlesNoFee.pglite.mjs # RED (no admin_cancel_job)
 *   MUTANT=<name> node src/test/pglite/adminCancelJobSettlesNoFee.pglite.mjs      # a planted defect: must FAIL
 *
 * Fixture: a prod-shaped slice (jobs' cancel and removal columns, has_role over user_roles, job_cancel_id_waivers as
 * 20261031220849 + 20261102074317 left it, with its two-reason check). pglite is not a dependency (CLAUDE.md): loaded
 * from ~/.lh-pglite (PGLITE_DIR).
 */
import { readFileSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const THIS = "20261206133653_admin_cancel_job_settles_no_fee.sql";
const skip = process.env.NEW_MIGRATION === "skip";
const MUTANT = process.env.MUTANT ?? "";
const MUTANTS = {
  // No waiver row: the sweep would price the admin's removal as the poster's late cancel.
  noWaiver: ["  VALUES (p_job_id, 'admin_removed')\n  ON CONFLICT (job_id) DO NOTHING;", "  SELECT p_job_id, 'admin_removed' WHERE false\n  ON CONFLICT (job_id) DO NOTHING;"],
  // A payout_pending job is cancelled (the Helpr is never paid, the poster never refunded).
  payoutPending: ["IN ('payout_pending', 'released')", "IN ('released')"],
  // Any member can cancel any job.
  noAdmin: ["  IF NOT public.has_role(v_uid, 'admin') THEN", "  IF false THEN"],
  // An admin on the job (poster, Helpr, crew) can cancel it and waive the late-cancel fee.
  partyOk: ["  IF v_uid = v_job.customer_id OR v_uid = v_job.helper_id\n", "  IF false\n"],
  crewOk: ["AND EXISTS (SELECT 1 FROM public.group_job_helpers g WHERE g.job_id = p_job_id AND g.helper_id = v_uid)", "AND false"],
  // The compare-and-set on the status the admin saw is gone.
  noCas: ["  IF v_job.status IS DISTINCT FROM p_expected_status THEN", "  IF false THEN"],
  // The reason check is left at two reasons (the insert would fail).
  oldCheck: ["CHECK (reason IN ('id_check', 'payee_frozen', 'helpr_blocked', 'admin_removed'))", "CHECK (reason IN ('id_check', 'payee_frozen'))"],
  // No server audit row.
  noAudit: ["  INSERT INTO public.admin_audit_log (admin_id, action, target_type, target_id, details)\n  VALUES (v_uid, CASE", "  PERFORM (v_uid, CASE"],
  // Left executable by anon.
  openGrant: ["REVOKE ALL ON FUNCTION public.admin_cancel_job(uuid, text, text, boolean) FROM PUBLIC, anon;", ""],
};
if (MUTANT && !MUTANTS[MUTANT]) throw new Error(`unknown MUTANT ${MUTANT}`);
let sql = readFileSync(DIR + THIS, "utf8");
if (MUTANT) {
  const [find, repl] = MUTANTS[MUTANT];
  if (!sql.includes(find)) throw new Error(`MUTANT ${MUTANT}: text not found`);
  sql = sql.replace(find, repl);
}

const id = (n) => `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`;
const [ADMIN, POSTER, HELPR, ADMIN2] = [1, 2, 3, 4].map(id);
const [ESCROW, PAYOUT, RELEASED, DONE, UNPAID, MOVED, DISPUTED, OWN_POST, OWN_HIRE, OWN_CREW] = [11, 12, 13, 14, 15, 16, 17, 18, 19, 20].map(id);

const SCHEMA = `
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN CREATE ROLE service_role; END IF;
END $$;
CREATE SCHEMA IF NOT EXISTS auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role;
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
CREATE TYPE public.app_role AS ENUM ('admin', 'moderator', 'user');
CREATE TABLE public.user_roles (user_id uuid NOT NULL, role public.app_role NOT NULL);
CREATE FUNCTION public.has_role(_user_id uuid, _role public.app_role) RETURNS boolean
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
  AS $$ SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = _user_id AND role = _role) $$;
CREATE TABLE public.jobs (
  id uuid PRIMARY KEY,
  customer_id uuid,
  helper_id uuid,
  status text NOT NULL,
  payment_status text,
  cancellation_reason text,
  cancelled_at timestamptz,
  cancelled_by uuid,
  cancellation_fee numeric,
  removal_reason text,
  removed_at timestamptz,
  removed_by uuid,
  is_group_job boolean DEFAULT false
);
CREATE TABLE public.group_job_helpers (id bigserial PRIMARY KEY, job_id uuid NOT NULL, helper_id uuid NOT NULL);
REVOKE ALL ON TABLE public.group_job_helpers FROM PUBLIC, anon, authenticated;
CREATE TABLE public.job_cancel_id_waivers (
  job_id uuid PRIMARY KEY REFERENCES public.jobs (id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  reason text NOT NULL DEFAULT 'id_check'
);
ALTER TABLE public.job_cancel_id_waivers ADD CONSTRAINT job_cancel_id_waivers_reason_check
  CHECK (reason IN ('id_check', 'payee_frozen'));
REVOKE ALL ON TABLE public.job_cancel_id_waivers FROM PUBLIC, anon, authenticated;
CREATE TABLE public.admin_audit_log (id bigserial PRIMARY KEY, admin_id uuid, action text NOT NULL, target_type text, target_id text, details jsonb);
REVOKE ALL ON TABLE public.admin_audit_log FROM PUBLIC, anon, authenticated;
`;

const db = new PGlite();
await db.exec(SCHEMA);
let fails = 0;
const check = (ok, what) => { console.log(`${ok ? "PASS" : "FAIL"} ${what}`); if (!ok) fails += 1; };

if (!skip) {
  for (let i = 0; i < 3; i++) {
    await db.exec(sql);
    // Supabase's default EXECUTE grant on new functions in public, re-applied as the platform does, then the file's own REVOKE.
    if (i === 0) {
      await db.exec(`GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO anon, authenticated;`);
      await db.exec(sql);
    }
  }
}

await db.exec(`
INSERT INTO public.user_roles VALUES ('${ADMIN}', 'admin'), ('${ADMIN2}', 'admin');
INSERT INTO public.jobs (id, customer_id, helper_id, status, payment_status) VALUES
  ('${ESCROW}', '${POSTER}', '${HELPR}', 'accepted', 'escrow'),
  ('${PAYOUT}', '${POSTER}', '${HELPR}', 'completed', 'payout_pending'),
  ('${RELEASED}', '${POSTER}', '${HELPR}', 'in_progress', 'released'),
  ('${DONE}', '${POSTER}', '${HELPR}', 'completed', 'escrow'),
  ('${UNPAID}', '${POSTER}', NULL, 'open', 'unpaid'),
  ('${MOVED}', '${POSTER}', '${HELPR}', 'in_progress', 'escrow'),
  -- A dispute filed inside the 3-day payout window: payout_pending under a status that is not completed.
  ('${DISPUTED}', '${POSTER}', '${HELPR}', 'disputed', 'payout_pending'),
  -- JOB-562 review: jobs ADMIN2 is on: its own post, its own hire, and a crew job it is on the roster of.
  ('${OWN_POST}', '${ADMIN2}', '${HELPR}', 'accepted', 'escrow'),
  ('${OWN_HIRE}', '${POSTER}', '${ADMIN2}', 'accepted', 'escrow');
INSERT INTO public.jobs (id, customer_id, helper_id, status, payment_status, is_group_job) VALUES
  ('${OWN_CREW}', '${POSTER}', NULL, 'accepted', 'escrow', true);
INSERT INTO public.group_job_helpers (job_id, helper_id) VALUES ('${OWN_CREW}', '${ADMIN2}');
GRANT SELECT, UPDATE ON public.jobs TO authenticated;
`);

/** Calls admin_cancel_job as `who` (role authenticated) and answers the error message, or "" on success. */
async function call(who, job, expected, removal = true, role = "authenticated") {
  try {
    await db.exec(`BEGIN; SET LOCAL ROLE ${role}; SELECT set_config('request.jwt.claim.sub', '${who}', true);`);
    await db.query(`SELECT public.admin_cancel_job($1, $2, 'Spam listing', $3)`, [job, expected, removal]);
    await db.exec("COMMIT;");
    return "";
  } catch (e) {
    await db.exec("ROLLBACK;");
    return String(e.message ?? e);
  }
}
const job = async (j) => (await db.query(`SELECT * FROM public.jobs WHERE id = $1`, [j])).rows[0];
const waiver = async (j) => (await db.query(`SELECT reason FROM public.job_cancel_id_waivers WHERE job_id = $1`, [j])).rows[0]?.reason ?? null;

// 1. An admin removes an escrow job: cancelled, no fee recorded, and the waiver the sweep refunds in full from.
const e1 = await call(ADMIN, ESCROW, "accepted", true);
check(e1 === "", `admin removes an escrow job (${e1 || "ok"})`);
const j1 = await job(ESCROW);
check(j1?.status === "cancelled" && Number(j1?.cancellation_fee) === 0, "the escrow job is cancelled with cancellation_fee 0");
check(j1?.removal_reason === "Spam listing" && j1?.removed_by === ADMIN && j1?.cancelled_by === ADMIN, "removal_reason, removed_by and cancelled_by are the admin's");
check((await waiver(ESCROW)) === "admin_removed", "a job_cancel_id_waivers row (admin_removed) settles the sweep's fee at $0");
const audit = (await db.query(`SELECT admin_id, action, details FROM public.admin_audit_log WHERE target_id = $1`, [ESCROW])).rows;
check(audit.length === 1 && audit[0].action === "admin_remove_job" && audit[0].admin_id === ADMIN && audit[0].details?.from_status === "accepted",
  "the removal writes one admin_audit_log row naming the admin and the status it left");

// 2. Override > Cancel (not a removal) writes the same waiver and no removal columns.
const e2 = await call(ADMIN, UNPAID, "open", false);
check(e2 === "", `admin cancels an unpaid job by override (${e2 || "ok"})`);
const j2 = await job(UNPAID);
check(j2?.status === "cancelled" && j2?.removal_reason === null && /^\[Admin override\] /.test(j2?.cancellation_reason ?? ""), "the override cancel is not a removal");

// 3. Money paid or about to be: refused, nothing changes.
for (const [j, st, what] of [[PAYOUT, "completed", "payout_pending"], [DISPUTED, "disputed", "disputed payout_pending"], [RELEASED, "in_progress", "released"], [DONE, "completed", "completed"]]) {
  const e = await call(ADMIN, j, st, true);
  check(/use_refund_poster/.test(e), `${what} is refused with use_refund_poster (${e || "no error"})`);
  check((await job(j))?.status === st && (await waiver(j)) === null, `${what} is left as it was, with no waiver`);
}

// 4. The job moved since the admin looked: refused.
const e4 = await call(ADMIN, MOVED, "accepted", true);
check(/job_changed/.test(e4), `a job that moved is refused with job_changed (${e4 || "no error"})`);
check((await job(MOVED))?.status === "in_progress", "the moved job keeps its status");

// 5. A member (the poster) is refused; anon cannot execute it at all.
const e5 = await call(POSTER, MOVED, "in_progress", true);
check(/admin only/.test(e5), `a member is refused (${e5 || "no error"})`);
const e6 = await call(POSTER, MOVED, "in_progress", true, "anon");
check(/permission denied/.test(e6), `anon cannot execute admin_cancel_job (${e6 || "no error"})`);
check((await job(MOVED))?.status === "in_progress", "the member's and anon's calls changed nothing");

// 6. JOB-562 review: an admin on the job (its poster, its hired Helpr, on its crew) is refused, and nothing changes.
for (const [j, what] of [[OWN_POST, "the job's poster"], [OWN_HIRE, "the job's hired Helpr"], [OWN_CREW, "on the job's crew"]]) {
  const e = await call(ADMIN2, j, "accepted", true);
  check(/admin_is_party/.test(e), `an admin who is ${what} is refused with admin_is_party (${e || "no error"})`);
  check((await job(j))?.status === "accepted" && (await waiver(j)) === null, `the job of an admin who is ${what} is left as it was, with no waiver`);
}
// Another admin, not on it, can still cancel the crew job (the refusal is the party's alone).
const e7 = await call(ADMIN, OWN_CREW, "accepted", false);
check(e7 === "" && (await job(OWN_CREW))?.status === "cancelled", `an admin not on the crew job can cancel it (${e7 || "ok"})`);

console.log(fails === 0 ? "\nGREEN: every check passed" : `\nRED: ${fails} check(s) failed`);
process.exit(fails === 0 ? 0 : 1);
