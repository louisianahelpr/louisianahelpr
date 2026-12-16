-- JOB-408 (audit 12-03, owner Q6 answer A): a Helpr's "Cancel job" after the start refunds the poster in full.
--
-- The Helpr's Cancel job shows on an in_progress card before On my way, which (without On my way) only exists once
-- auto_start_due_jobs flips the job at its start time. helper_abort_job's Branch A then reopened a job whose start
-- had passed: Browse hides it, so nobody could apply, and auto-expire-jobs cancelled it within the hour as "nobody
-- hired". void-cancelled-payments then kept the card, service and setup fees, though the Helpr walked away on the
-- day, which the owner's F272 rule refunds in full for a no-show. The poster was told the payment "stays protected
-- in escrow for whoever you pick next", and the Helpr's application closed with no reason ("Not selected").
--
-- Owner A: treat it like a no-show. Branch A, at or past the start, stamps jobs.no_show_reported_at (the
-- server-owned marker void-cancelled-payments and create-payment cancel_quote key the full refund on, with no
-- confirmed Helpr, which Branch A clears) through report_helper_no_show's transaction-local flag; the poster's notice
-- says so; the application closes 'helper_cancelled'. Before the start nothing changes but the close reason.
-- Branch B (work started -> dispute) is unchanged. The RPC also answers full_refund for the app's words.
--
-- Restates the live body (20260924220318_rename_tab_addresses, with the wording 20260925143327 and 20261030220537
-- rewrote in place; pg_get_functiondef read 2026-12-15) with only those changes.
-- REPLAY-SAFETY: CREATE OR REPLACE; no_show_reported_at exists since 20261111213317 and 'helper_cancelled' is
-- allowed by applications_closed_reason_check since 20261031013445.

CREATE OR REPLACE FUNCTION public.helper_abort_job(p_job_id uuid, p_reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_job record;
  v_uid uuid := auth.uid();
  v_reason text;
  v_work_started boolean;
  v_dispute_id uuid;
  v_result jsonb;
  v_after_start boolean;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated';
  END IF;

  v_reason := NULLIF(btrim(COALESCE(p_reason, '')), '');
  IF v_reason IS NULL THEN
    RAISE EXCEPTION 'reason_required'
      USING HINT = 'Tell the person who posted it why you can''t finish.';
  END IF;
  -- Keep it a sentence, not an essay dumped into a notification body.
  v_reason := left(v_reason, 1000);

  SELECT j.id, j.title, j.customer_id, j.helper_id, j.status,
         j.helper_arrived_at, j.helper_completed_at,
         j.proof_before_urls, j.proof_after_urls, j.date_needed, j.start_time
    INTO v_job
    FROM public.jobs j
   WHERE j.id = p_job_id
   FOR UPDATE;

  IF v_job.id IS NULL THEN
    RAISE EXCEPTION 'job_not_found';
  END IF;

  -- Server owns the decision: only the ASSIGNED helper, only from a state
  -- this exit is actually for. A poster (or any third party) hitting this
  -- gets not_authorized, not a partial write.
  IF v_job.helper_id IS DISTINCT FROM v_uid THEN
    RAISE EXCEPTION 'not_authorized';
  END IF;

  IF v_job.status NOT IN ('in_progress', 'revision_requested') THEN
    RAISE EXCEPTION 'not_abortable'
      USING HINT = 'Only a job that is underway can be abandoned this way.';
  END IF;

  v_work_started :=
        v_job.helper_arrived_at IS NOT NULL
     OR v_job.helper_completed_at IS NOT NULL
     OR COALESCE(array_length(v_job.proof_before_urls, 1), 0) > 0
     OR COALESCE(array_length(v_job.proof_after_urls, 1), 0) > 0;

  -- The strike lands first and identically in both branches — the ladder does
  -- not care which settlement path the money takes.
  v_result := public.apply_job_denial_consequence(
    v_uid, v_job.id,
    'Abandoned a job in progress: "' || COALESCE(v_job.title, 'Unknown')
      || '" — ' || v_reason);

  IF v_work_started THEN
    -- ── Branch B: partial work exists → a human decides who gets what. ──
    v_dispute_id := public.rpc_open_dispute(
      v_job.id,
      'Helpr could not finish the job: ' || v_reason,
      '{}'::text[]);

    -- Admin-only from here (see header): never auto-release to the abandoner.
    UPDATE public.jobs
       SET dispute_status = 'escalated'
     WHERE id = v_job.id;

    INSERT INTO public.notifications (user_id, title, message, type, link, job_id)
    VALUES (
      v_job.customer_id,
      'Your Helpr couldn''t finish',
      'Your Helpr had to stop work on "' || COALESCE(v_job.title, 'your job')
        || '": ' || v_reason
        || ' Because work had already started, we''re reviewing it — your payment stays on hold until a decision is made, and you don''t need to do anything.',
      'warning',
      '/posts?job=' || v_job.id::text,
      v_job.id
    );

    RETURN v_result || jsonb_build_object(
      'outcome', 'disputed',
      'dispute_id', v_dispute_id);
  END IF;

  -- ── Branch A: nothing was done → reopen, no money moves. ──
  -- JOB-408 (owner Q6 answer A): past the start, nobody new can be hired (Browse hides it, auto-expire-jobs cancels
  -- it within the hour), so the Helpr walking away is treated like a no-show: the server-owned marker the refund
  -- paths read (no_show_reported_at; void-cancelled-payments and create-payment cancel_quote) is stamped, and the
  -- poster gets every cent back, fees included, when it is cancelled with nobody hired.
  -- A job with no start time is due at the end of its day (20261102100421): never "after the start" on its day.
  v_after_start := v_job.date_needed IS NOT NULL
    AND now() >= (CASE WHEN v_job.start_time IS NULL THEN (v_job.date_needed + 1) + '00:00'::time ELSE v_job.date_needed + v_job.start_time END) AT TIME ZONE 'America/Chicago';

  -- JOB-408: the close says why, as helper_cancel_booking's does (20261031013445).
  UPDATE public.applications
     SET status = 'rejected',
         closed_reason = 'helper_cancelled'
   WHERE job_id = v_job.id AND helper_id = v_uid AND status = 'accepted';

  -- Same clean slate helper_cancel_booking leaves, so the day-of machinery
  -- runs fresh for the next helper rather than inheriting this one's stamps.
  -- The marker is field-locked; report_helper_no_show's transaction-local flag lets this one server write through.
  IF v_after_start THEN
    PERFORM set_config('app.no_show_report_rpc', '1', true);
  END IF;
  UPDATE public.jobs
     SET status = 'open',
         no_show_reported_at = CASE WHEN v_after_start THEN COALESCE(no_show_reported_at, now()) ELSE no_show_reported_at END,
         helper_id = NULL,
         response_deadline = NULL,
         helper_confirmed_at = NULL,
         helper_dayof_confirmed_at = NULL,
         helper_on_the_way_at = NULL,
         helper_arrived_at = NULL,
         dayof_confirm_reminder_sent_at = NULL,
         dayof_unanswered_poster_alert_sent_at = NULL,
         start_reminder_sent_at = NULL,
         revision_requested_at = NULL,
         revision_note = NULL,
         revision_deadline = NULL
   WHERE id = v_job.id;
  PERFORM set_config('app.no_show_report_rpc', '', true);

  INSERT INTO public.notifications (user_id, title, message, type, link, job_id)
  VALUES (
    v_job.customer_id,
    'Your Helpr couldn''t finish',
    'Your Helpr had to drop "' || COALESCE(v_job.title, 'your job')
      || '": ' || v_reason
      || CASE WHEN v_after_start
           THEN ' They never started, and the start time has passed. If you don''t hire someone else, the job is cancelled and you get every cent back, fees included.'
           ELSE ' They never started, so nothing was charged — the job is open to everyone again and your payment stays protected for whoever you pick next.'
         END,
    'warning',
    '/posts?job=' || v_job.id::text,
    v_job.id
  );

  RETURN v_result || jsonb_build_object('outcome', 'reopened', 'full_refund', v_after_start);
END;
$function$;

REVOKE ALL ON FUNCTION public.helper_abort_job(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.helper_abort_job(uuid, text) TO authenticated, service_role;
