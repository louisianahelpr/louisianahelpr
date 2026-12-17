-- JOB-573 + JOB-568 (Jobs deep audit 12-03, admin on report): admin_cancel_job, restated verbatim from its newest
-- definition (20261206143054_admin_cancel_tells_the_crew.sql) with two marked changes:
--
--   * JOB-573: an admin Remove or Cancel of a one-off job with a hired Helpr (accepted / in progress) sent that Helpr
--     notify_on_job_update's 'Job cancelled ... by our team.' AND record_backout_notice's banner + email from
--     'Helpr support'. app.sanctioned_cancel is now on around the cancel write for exactly that case, so the Helpr gets
--     the one 'Helpr support' notice. Crews, series visits and open jobs are unchanged (the backout notice skips them,
--     so notify_on_job_update stays their notice). The flag is restored right after the write.
--   * JOB-568: a removal resolves every open report on the job and on its applications, messages and reviews, so
--     trg_reports_zz_reporter_outcome tells each reporter once. Before, the report stayed New and the reporter heard
--     nothing unless an admin went back and tapped Resolve.
--
-- No fee, refund or payout rule changes: the cancel write, the admin_removed waiver and the audit row are unchanged.
-- Replay-safe: CREATE OR REPLACE; grants restated.
-- Proof: src/test/pglite/adminCancelOneNoticeResolvesReports.pglite.mjs (RED with NEW_MIGRATION=skip).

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
  -- JOB-573: the session's flag before this call, put back after the cancel write.
  v_prev_flag text := COALESCE(current_setting('app.sanctioned_cancel', true), 'off');
  v_quiet_helpr boolean;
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

  SELECT j.id, j.status::text AS status, j.payment_status, j.customer_id, j.helper_id, j.is_group_job, j.parent_job_id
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

  -- JOB-562 review 2: notify_on_job_update (20261109231855, F176) tells a crew member '"<job>" was cancelled by our
  -- team.' (a crew has no helper_id, so that notice is the only one its members get); the admin screen tells the poster.
  -- JOB-573: a single hired Helpr on an accepted or in-progress one-off job is ALSO told by record_backout_notice (the
  -- Needs You banner and the email, actor 'Helpr support', Walk 3 2026-12-01). Two notices for one event named the
  -- actor two ways, so for exactly that case app.sanctioned_cancel is on around the write and notify_on_job_update's
  -- notice is skipped (it is the only reader of the flag that sends anything; enforce_cancellation_requires_rpc
  -- already lets an admin through). Crews, series visits and open jobs keep notify_on_job_update's notice: the backout
  -- notice skips them.
  v_quiet_helpr := v_job.helper_id IS NOT NULL
    AND v_job.status IN ('accepted', 'in_progress')
    AND v_job.is_group_job IS NOT TRUE
    AND v_job.parent_job_id IS NULL;
  IF v_quiet_helpr THEN
    PERFORM set_config('app.sanctioned_cancel', 'on', true);
  END IF;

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

  IF v_quiet_helpr THEN
    PERFORM set_config('app.sanctioned_cancel', v_prev_flag, true);
  END IF;

  -- JOB-568: a removal is the action on every open report about this job, its applications, its messages and its
  -- reviews. Resolving them fires trg_reports_zz_reporter_outcome, so each reporter is told once that we took action
  -- (ReportDialog promised a notice). Already-closed reports are left alone (no second notice). Override > Cancel is
  -- not a moderation removal and leaves reports as they are.
  IF COALESCE(p_removal, false) THEN
    UPDATE public.reports r
       SET status = 'resolved'
     WHERE r.status IN ('pending', 'new', 'investigating')
       AND (   (r.reported_type = 'job' AND r.reported_id = p_job_id)
            OR (r.reported_type = 'application' AND r.reported_id IN (SELECT a.id FROM public.applications a WHERE a.job_id = p_job_id))
            OR (r.reported_type = 'message' AND r.reported_id IN (SELECT m.id FROM public.messages m WHERE m.job_id = p_job_id))
            OR (r.reported_type = 'review' AND r.reported_id IN (SELECT v.id FROM public.reviews v WHERE v.job_id = p_job_id)));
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
