-- JOB-485: the refund sweep closed a request (the job was cancelled, the payment left hold, a dispute opened, the
-- Helpr changed) and told nobody: the poster's request was just gone, and the Helpr still thought an answer was due.
--
-- refund_request_closed_notice() sends one notice to each side still on the request, in plain words per closed_reason
-- (the poster's words match refundClosedLine in src/lib/refundRequests). refund_requests_sweep, restated from
-- 20261109224952, calls it at each of its three closes. 'coming_back' is not a close for either side (the work goes
-- on, and the schedule change has its own notice), so it sends nothing.
-- Replay-safe.

CREATE OR REPLACE FUNCTION public.refund_request_closed_notice(p_request_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_req record;
  v_why_poster text;
  v_why_helpr text;
BEGIN
  SELECT r.job_id, r.requester_id, r.responder_id, r.closed_reason, COALESCE(j.title, 'your job') AS title,
         j.customer_id, j.helper_id
    INTO v_req
    FROM public.refund_requests r
    JOIN public.jobs j ON j.id = r.job_id
   WHERE r.id = p_request_id AND r.status = 'closed'
     FOR UPDATE; -- the sweep already holds both rows, job first; this only says so
  IF NOT FOUND OR COALESCE(v_req.closed_reason, 'coming_back') IN ('coming_back', 'withdrawn_by_poster') THEN
    RETURN;
  END IF;

  v_why_poster := CASE v_req.closed_reason
    WHEN 'refund_request_helpr_changed' THEN 'the Helpr on this job changed. Nothing was refunded through it.'
    WHEN 'refund_request_no_helpr' THEN 'the Helpr on this job changed. Nothing was refunded through it.'
    WHEN 'refund_request_dispute_open' THEN 'a dispute was opened on this job. Our team decides it there.'
    WHEN 'refund_request_job_not_active' THEN 'the job was cancelled or ended. Nothing was refunded through it.'
    WHEN 'refund_request_not_held' THEN 'the payment is no longer held. Nothing was refunded through it.'
    ELSE 'the job''s payment changed. Nothing was refunded through it.'
  END;
  v_why_helpr := CASE v_req.closed_reason
    WHEN 'refund_request_poster_gone' THEN 'the person who asked is no longer on this job.'
    WHEN 'refund_request_helpr_changed' THEN 'you are no longer the Helpr on this job.'
    WHEN 'refund_request_no_helpr' THEN 'you are no longer the Helpr on this job.'
    WHEN 'refund_request_dispute_open' THEN 'a dispute was opened on this job. Our team decides it there.'
    WHEN 'refund_request_job_not_active' THEN 'the job was cancelled or ended.'
    WHEN 'refund_request_not_held' THEN 'the payment is no longer held.'
    ELSE 'the job''s payment changed.'
  END;

  -- Only the poster still on the job: one who left it has nothing to open.
  IF v_req.requester_id IS NOT NULL AND v_req.requester_id = v_req.customer_id THEN
    INSERT INTO public.notifications (user_id, job_id, title, message, type, link)
    VALUES (v_req.requester_id, v_req.job_id, 'Your refund request closed',
            format('Your refund request on "%s" closed because %s', v_req.title, v_why_poster),
            'payment', '/posts?job=' || v_req.job_id::text);
  END IF;
  IF v_req.responder_id IS NOT NULL THEN
    INSERT INTO public.notifications (user_id, job_id, title, message, type, link)
    VALUES (v_req.responder_id, v_req.job_id, 'A refund request closed',
            format('You don''t need to answer the refund request on "%s". It closed because %s', v_req.title, v_why_helpr),
            'payment',
            CASE WHEN v_req.responder_id = v_req.helper_id THEN '/jobs?job=' || v_req.job_id::text ELSE '/jobs' END);
  END IF;
END;
$function$;
REVOKE ALL ON FUNCTION public.refund_request_closed_notice(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.refund_requests_sweep()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_id uuid;
  v_req record;
  v_job record;
  v_dispute uuid;
  v_helpr text;
  v_closed integer := 0;
  v_expired integer := 0;
  v_declined integer := 0;
  v_back integer := 0;
  v_failed integer := 0;
  v_errors text[] := ARRAY[]::text[];
  v_sc record;
BEGIN
  FOR v_id IN
    SELECT r.id FROM public.refund_requests r
     WHERE r.status IN ('open', 'finish_offered', 'coming_back')
        OR (r.status = 'declined' AND r.dispute_id IS NULL)
     ORDER BY r.answer_by
     LIMIT 500
  LOOP
    BEGIN
      SELECT j.id, j.title, j.helper_id, j.customer_id, j.status::text AS status INTO v_job
        FROM public.jobs j
       WHERE j.id = (SELECT r.job_id FROM public.refund_requests r WHERE r.id = v_id)
       FOR UPDATE;
      SELECT r.* INTO v_req FROM public.refund_requests r WHERE r.id = v_id FOR UPDATE;
      CONTINUE WHEN v_req.id IS NULL
                 OR NOT (v_req.status IN ('open', 'finish_offered', 'coming_back')
                         OR (v_req.status = 'declined' AND v_req.dispute_id IS NULL));

      -- Q2326, "Come back and finish" ACCEPTED ('coming_back', or an accepted
      -- time the answer did not hand over). Handled FIRST, before any exit
      -- below (lh-money-escrow review, 2026-10-21): a dispute opened or the
      -- job moved between the accept and this pass must not leave the earlier
      -- "done" stamps standing, or a withdrawn dispute would make the payout
      -- due at once on them. Clears both done stamps (server context: the only
      -- one enforce_completion_on_live_job lets clear the Helpr's), so no
      -- payout clock runs until the work is marked done again, which
      -- refuse_done_before_come_back holds until the agreed time. Then closes.
      IF v_req.status = 'finish_offered' THEN
        SELECT sc.status, sc.expires_at INTO v_sc
          FROM public.job_schedule_change_requests sc
         WHERE sc.id = v_req.schedule_change_id
           FOR UPDATE;
        IF v_sc.status = 'accepted' THEN
          v_req.status := 'coming_back';
        END IF;
      END IF;
      IF v_req.status = 'coming_back' THEN
        UPDATE public.jobs
           SET helper_completed_at = NULL, poster_completed_at = NULL
         WHERE id = v_req.job_id
           AND status::text IN ('accepted', 'in_progress', 'revision_requested', 'disputed')
           AND (helper_completed_at IS NOT NULL OR poster_completed_at IS NOT NULL);
        UPDATE public.refund_requests
           SET status = 'closed', closed_reason = 'coming_back'
         WHERE id = v_id;
        v_back := v_back + 1;
        CONTINUE;
      END IF;

      -- Nobody left to file for: close, never a platform filing.
      IF v_req.requester_id IS NULL OR v_req.requester_id IS DISTINCT FROM v_job.customer_id THEN
        UPDATE public.refund_requests
           SET status = 'closed', closed_reason = 'refund_request_poster_gone'
         WHERE id = v_id;
        PERFORM public.refund_request_closed_notice(v_id);
        v_closed := v_closed + 1;
        CONTINUE;
      END IF;
      -- The Helpr asked is no longer the job's Helpr (lh-money-escrow review,
      -- #2): the request was theirs, never the new Helpr's to answer or pay for.
      IF v_req.responder_id IS DISTINCT FROM v_job.helper_id THEN
        UPDATE public.refund_requests
           SET status = 'closed', closed_reason = 'refund_request_helpr_changed'
         WHERE id = v_id;
        PERFORM public.refund_request_closed_notice(v_id);
        v_closed := v_closed + 1;
        CONTINUE;
      END IF;

      BEGIN
        PERFORM public.refund_request_assert_job_open(v_req.job_id);
      EXCEPTION WHEN raise_exception THEN
        UPDATE public.refund_requests
           SET status = 'closed', closed_reason = left(SQLERRM, 100)
         WHERE id = v_id;
        PERFORM public.refund_request_closed_notice(v_id);
        v_closed := v_closed + 1;
        CONTINUE;
      END;

      -- Q2326, a come-back offered and still waiting on the poster: nothing
      -- to do yet. Declined, replaced or lapsed: on to Helpr.
      IF v_req.status = 'finish_offered' THEN
        CONTINUE WHEN v_sc.status = 'pending' AND v_sc.expires_at > now();
        IF v_sc.status = 'pending' THEN
          UPDATE public.job_schedule_change_requests
             SET status = 'expired', decided_at = now()
           WHERE id = v_req.schedule_change_id;
        END IF;
        UPDATE public.refund_requests SET status = 'declined' WHERE id = v_id;
        v_req.status := 'declined';
      END IF;

      IF v_req.status = 'declined' THEN
        v_dispute := public.open_dispute_as(v_req.job_id, v_req.requester_id, v_req.reason, '{}'::text[]);
        UPDATE public.refund_requests SET dispute_id = v_dispute WHERE id = v_id;
        v_declined := v_declined + 1;
      ELSIF now() >= v_req.answer_by THEN
        v_dispute := public.open_dispute_as(v_req.job_id, v_req.requester_id, v_req.reason, '{}'::text[]);
        UPDATE public.refund_requests
           SET status = 'expired', dispute_id = v_dispute
         WHERE id = v_id;
        SELECT public.member_display_name(p.full_name, 'Your Helpr') INTO v_helpr
          FROM public.profiles p WHERE p.user_id = v_job.helper_id;
        IF v_req.requester_id IS NOT NULL THEN
          INSERT INTO public.notifications (user_id, job_id, title, message, type, link)
          VALUES (
            v_req.requester_id, v_req.job_id,
            'Your refund request goes to our team',
            format('%s didn''t answer within 2 days, so our team will decide the refund on "%s". The payment stays on hold until then.',
                   COALESCE(v_helpr, 'Your Helpr'), COALESCE(v_job.title, 'your job')),
            'payment',
            '/posts?job=' || v_req.job_id::text
          );
        END IF;
        v_expired := v_expired + 1;
      END IF;
    EXCEPTION WHEN OTHERS THEN
      v_failed := v_failed + 1;
      v_errors := v_errors || (v_id::text || ': ' || left(SQLERRM, 200));
    END;
  END LOOP;
  RETURN jsonb_build_object('closed', v_closed, 'expired', v_expired, 'declined', v_declined, 'coming_back', v_back,
                            'failed', v_failed, 'errors', to_jsonb(v_errors));
END;
$function$;

REVOKE ALL ON FUNCTION public.refund_requests_sweep() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.refund_requests_sweep() TO service_role;
