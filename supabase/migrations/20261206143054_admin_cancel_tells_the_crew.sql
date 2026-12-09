-- JOB-562 review 2 (Q1-01, 12-06): admin_cancel_job (20261206133653) turned on app.sanctioned_cancel around its
-- cancel write. notify_on_job_update (20261109231855) skips its 'Job cancelled' notice when that flag is on, and that
-- notice is the only one a crew member gets: the admin screen tells customer_id and helper_id, and a crew job has no
-- helper_id (trg_group_job_has_no_lead). So after an admin Remove or Cancel of a crew job every member kept a
-- cancelled job with no word of it. The flag was never needed for the wording: F176 already says '... was cancelled
-- by our team.' when cancelled_by is an admin. This file restates admin_cancel_job without the flag (the admin
-- screen drops its own Helpr notice so a single Helpr is told once).
--
-- Two more holes from the same review:
--   * A disputed job is refused with 'decide_in_disputes'. Cancelling it let the sweep refund the poster with no fee
--     and skip the dispute decision, which can bill a Helpr found at fault.
--   * Re-opening a job an admin cancelled (Manual Override > Re-open, cancelled -> open) left its 'admin_removed'
--     waiver behind, so a later late cancel by the poster on the re-opened job would have been charged no fee. A
--     jobs trigger now deletes that waiver when a cancelled job goes back to open. Only the admin_removed row: the
--     poster's own id_check / payee_frozen waivers are poster_cancel_job's and are not touched here.
--
-- No fee amount, percentage or refund rule changes. Replay-safe: CREATE OR REPLACE, DROP TRIGGER IF EXISTS.
-- Proof: src/test/pglite/adminCancelTellsTheCrew.pglite.mjs (applied 3x; RED with NEW_MIGRATION=skip).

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
  -- JOB-562 review 2: a disputed job's money is decided in the dispute (rpc_decide_dispute / admin_refund_dispute can
  -- bill a Helpr found at fault). A cancel here would let the sweep refund the poster and skip that decision.
  IF v_job.status = 'disputed' THEN
    RAISE EXCEPTION 'decide_in_disputes' USING HINT = 'This job is in a dispute. Decide it in Disputes.';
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

  -- JOB-562 review 2: no app.sanctioned_cancel here. notify_on_job_update (20261109231855, F176) then tells the hired
  -- Helpr and every crew member '"<job>" was cancelled by our team.' (cancelled_by is this admin). A crew has no
  -- helper_id, so that notice is the only one its members get; the admin screen tells the poster.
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


-- Re-open drops the admin's no-fee waiver (JOB-562 review 2).
CREATE OR REPLACE FUNCTION public.jobs_reopen_drops_admin_waiver()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $fn$
BEGIN
  DELETE FROM public.job_cancel_id_waivers w
   WHERE w.job_id = NEW.id
     AND w.reason = 'admin_removed';
  RETURN NULL;
END;
$fn$;

REVOKE ALL ON FUNCTION public.jobs_reopen_drops_admin_waiver() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_jobs_reopen_drops_admin_waiver ON public.jobs;
CREATE TRIGGER trg_jobs_reopen_drops_admin_waiver
  AFTER UPDATE OF status ON public.jobs
  FOR EACH ROW
  WHEN (OLD.status::text = 'cancelled' AND NEW.status::text = 'open')
  EXECUTE FUNCTION public.jobs_reopen_drops_admin_waiver();
