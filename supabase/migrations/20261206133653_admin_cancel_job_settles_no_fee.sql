-- JOB-562 (deep audit 12-03, Jobs): Admin > Jobs > Remove Job and Manual Override > Cancel wrote
-- jobs.status = 'cancelled' straight from the browser. Admins skip every status guard, so the buttons worked on any
-- job, and what happened to the money then depended on payment_status alone (no code reads removal_reason):
--   (a) escrow: void-cancelled-payments priced the job as if the POSTER had cancelled (computeCancellationFee never
--       reads cancelled_by), so a late removal took 25-50% of the budget out of the poster's refund and paid it to the
--       Helpr, even when the admin removed the job because of that Helpr;
--   (b) payout_pending: nothing reads cancelled + payout_pending, so the Helpr was never paid and the poster never
--       refunded;
--   (c) released (or completed): the record was relabelled cancelled after the money had gone out.
--
-- The fix: both buttons go through admin_cancel_job.
--   - Admin only (has_role), from the token's user id.
--   - Refuses a job whose money has settled or is about to (payout_pending, released) or that is completed:
--     'use_refund_poster'. Refund Poster (create-payment admin_refund_general) is the path that moves that money.
--   - Refuses an admin who is the job's poster, its hired Helpr or on its crew: 'admin_is_party' (as create-payment's
--     JOB-564 refusal), so an admin can't waive the late-cancel fee on their own job.
--   - A compare-and-set on the status the admin was looking at (Q760): 'job_changed' when someone moved it first.
--   - Writes the cancel with app.sanctioned_cancel on (so notify_on_job_update does not also tell the Helpr the job was
--     "cancelled by the poster"; the admin screen sends its own notices), and a job_cancel_id_waivers row with reason
--     'admin_removed' in the same transaction. That row is what void-cancelled-payments and money-reconciliation
--     already settle a single job's $0 fee from, so an admin's removal refunds the poster in full. A crew needs no row:
--     no fee shares are written for it, so its ledger prices nothing.
--   - Writes its own admin_audit_log row (Q76).
-- The waiver reason check gains 'admin_removed' (and keeps 'helpr_blocked', JOB-406's 20261206163412, so this file
-- still applies when that one reached the database first: db push runs with --include-all). No fee amount or percentage changes: the poster's own cancel prices
-- exactly as before.
--
-- Replay-safe: the constraint is dropped and re-added under a guard, CREATE OR REPLACE for the function.
-- Proof: src/test/pglite/adminCancelJobSettlesNoFee.pglite.mjs (applied 3x; RED with NEW_MIGRATION=skip).

DO $chk$
BEGIN
  IF to_regclass('public.job_cancel_id_waivers') IS NOT NULL THEN
    ALTER TABLE public.job_cancel_id_waivers DROP CONSTRAINT IF EXISTS job_cancel_id_waivers_reason_check;
    ALTER TABLE public.job_cancel_id_waivers ADD CONSTRAINT job_cancel_id_waivers_reason_check
      CHECK (reason IN ('id_check', 'payee_frozen', 'helpr_blocked', 'admin_removed'));
    COMMENT ON TABLE public.job_cancel_id_waivers IS
      'A single-Helpr job cancelled with no fee: the poster cancelled before the hired Helpr verified their ID (reason id_check, owner 2026-10-30), or while that Helpr was banned / under an open ban settlement review (reason payee_frozen, Q1415 e), both written by poster_cancel_job; or the hired Helpr blocked the poster (reason helpr_blocked, JOB-406, block_user_and_settle); or an admin removed or cancelled the job (reason admin_removed, JOB-562), written by admin_cancel_job. Read by void-cancelled-payments and money-reconciliation.';
  END IF;
END;
$chk$;

CREATE OR REPLACE FUNCTION public.admin_cancel_job(
  p_job_id uuid,
  p_expected_status text,
  p_reason text,
  p_removal boolean
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  v_uid uuid := auth.uid();
  v_job record;
  v_reason text := btrim(COALESCE(p_reason, ''));
  v_now timestamptz := now();
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not authenticated' USING ERRCODE = '42501';
  END IF;
  IF NOT public.has_role(v_uid, 'admin') THEN
    RAISE EXCEPTION 'admin only' USING ERRCODE = '42501';
  END IF;
  IF p_job_id IS NULL THEN
    RAISE EXCEPTION 'job_not_found';
  END IF;
  IF v_reason = '' THEN
    RAISE EXCEPTION 'reason_required' USING HINT = 'Say why; it goes to the poster and the audit log.';
  END IF;

  SELECT j.id, j.status::text AS status, j.payment_status, j.customer_id, j.helper_id, j.is_group_job
    INTO v_job
    FROM public.jobs j
   WHERE j.id = p_job_id
   FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'job_not_found';
  END IF;
  -- JOB-562 review (as JOB-564 in create-payment): an admin who is on the job never cancels it. Otherwise an admin who
  -- posted it could cancel late with the admin_removed waiver and leave the Helpr without the late-cancel fee.
  IF v_uid = v_job.customer_id OR v_uid = v_job.helper_id
     OR (COALESCE(v_job.is_group_job, false)
         AND EXISTS (SELECT 1 FROM public.group_job_helpers g WHERE g.job_id = p_job_id AND g.helper_id = v_uid)) THEN
    RAISE EXCEPTION 'admin_is_party' USING HINT = 'You''re part of this job, so another admin has to do this.';
  END IF;
  IF v_job.status = 'completed' OR COALESCE(v_job.payment_status, '') IN ('payout_pending', 'released') THEN
    RAISE EXCEPTION 'use_refund_poster'
      USING HINT = 'This job''s money has been paid or is about to be. Use Refund Poster.';
  END IF;
  IF v_job.status = 'cancelled' THEN
    RAISE EXCEPTION 'already_cancelled';
  END IF;
  IF v_job.status IS DISTINCT FROM p_expected_status THEN
    RAISE EXCEPTION 'job_changed' USING HINT = 'Someone changed this job while you were looking. Reload the list.';
  END IF;

  PERFORM set_config('app.sanctioned_cancel', 'on', true);
  IF COALESCE(p_removal, false) THEN
    UPDATE public.jobs
       SET status = 'cancelled',
           cancellation_reason = '[Admin removed] ' || v_reason,
           cancelled_at = v_now,
           cancelled_by = v_uid,
           cancellation_fee = 0,
           removal_reason = v_reason,
           removed_at = v_now,
           removed_by = v_uid
     WHERE id = p_job_id;
  ELSE
    UPDATE public.jobs
       SET status = 'cancelled',
           cancellation_reason = '[Admin override] ' || v_reason,
           cancelled_at = v_now,
           cancelled_by = v_uid,
           cancellation_fee = 0
     WHERE id = p_job_id;
  END IF;
  PERFORM set_config('app.sanctioned_cancel', 'off', true);

  INSERT INTO public.job_cancel_id_waivers (job_id, reason)
  VALUES (p_job_id, 'admin_removed')
  ON CONFLICT (job_id) DO NOTHING;

  -- Q76: the server's own audit row (the admin screen also logs remove_job / manual_status_override with its details).
  INSERT INTO public.admin_audit_log (admin_id, action, target_type, target_id, details)
  VALUES (v_uid, CASE WHEN COALESCE(p_removal, false) THEN 'admin_remove_job' ELSE 'admin_cancel_job' END, 'job', p_job_id::text,
          jsonb_build_object('from_status', v_job.status, 'payment_status', v_job.payment_status, 'reason', v_reason,
                             'cancellation_fee', 0, 'fee_waiver', 'admin_removed'));
END;
$fn$;

REVOKE ALL ON FUNCTION public.admin_cancel_job(uuid, text, text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_cancel_job(uuid, text, text, boolean) TO authenticated, service_role;
