-- JOB-562 (fix queue 12-03 Q1-01): two branches each re-added job_cancel_id_waivers_reason_check with their own new
-- reason. 20261206133653 (admin_cancel_job) added 'admin_removed'; 20261206163412 (JOB-406, block_user_and_settle)
-- added 'helpr_blocked'. Replayed in filename order, 163412 runs last and drops 'admin_removed', so every
-- admin_cancel_job call would fail its waiver insert (check violation) and Remove Job / Override > Cancel would be
-- refused on every job.
--
-- This restates the check with all four reasons, after both. No money rule changes: the reasons are the same ones
-- the two files already write, and void-cancelled-payments / money-reconciliation read any waiver row as "fee 0".
--
-- Replay-safe: the constraint is dropped IF EXISTS and re-added under a guard (any existing row holds one of the four).
-- Proof: src/test/pglite/adminRemovedWaiverKept.pglite.mjs (applied 3x after 163412; RED with NEW_MIGRATION=skip).

DO $chk$
BEGIN
  IF to_regclass('public.job_cancel_id_waivers') IS NOT NULL THEN
    ALTER TABLE public.job_cancel_id_waivers DROP CONSTRAINT IF EXISTS job_cancel_id_waivers_reason_check;
    ALTER TABLE public.job_cancel_id_waivers ADD CONSTRAINT job_cancel_id_waivers_reason_check
      CHECK (reason IN ('id_check', 'payee_frozen', 'helpr_blocked', 'admin_removed'));
    COMMENT ON TABLE public.job_cancel_id_waivers IS
      'A single-Helpr job cancelled with no fee for the Helpr: the poster cancelled because the hired Helpr had not verified their ID (reason id_check, owner 2026-10-30) or was banned / under an open ban settlement review (reason payee_frozen, Q1415 e), both written by poster_cancel_job; or the hired Helpr blocked the poster (reason helpr_blocked, JOB-406, block_user_and_settle); or an admin removed or cancelled the job (reason admin_removed, JOB-562, admin_cancel_job). Read by void-cancelled-payments and money-reconciliation: any row means the fee is 0.';
  END IF;
END;
$chk$;
