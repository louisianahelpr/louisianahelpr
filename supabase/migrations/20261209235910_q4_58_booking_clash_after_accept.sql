-- JOB-174 (fix queue 1203 Q4-58, Jobs audit 12-03): the double-booking notice fired on an OFFER.
-- accept_application writes helper_id and status 'accepted' when the poster sends the offer, before the Helpr answers,
-- and helpr_booking_clashes counted exactly that shape as a booking. So an unanswered offer told the Helpr "Two jobs
-- booked at the same time ... open either job and tap Ask for a new date or time" (a control an offer card does not
-- have), the card said "You're also booked for ...", two pending offers said the same, and a real move could be refused
-- as schedule_change_clash because of an offer. When the Helpr really accepted (complete_job_accept stamps
-- helper_confirmed_at, a column the trigger did not watch) nothing fired.
--
-- Fix: a solo job is a booking once the Helpr has accepted it (helper_confirmed_at IS NOT NULL, the same handshake
-- cancellationFee.ts and the sweeps read; series visits are inserted with it stamped).
--   1. helpr_booking_clashes: restated verbatim from 20261012171958 with that one line in the solo branch.
--      my_schedule_clashes and notify_helpr_of_booking_clash read it, so the card notice and the notification follow.
--   2. request_job_schedule_change (newest: 20261102061755) and respond_job_schedule_change (newest: 20261109224952):
--      restated verbatim with the same line in their inline copies of the rule.
--   3. zz_notify_helpr_of_booking_clash also fires when helper_confirmed_at is stamped, so the Helpr hears about a
--      clash the moment their accept makes it real. The notify function itself is unchanged (20261111190845).
-- Crew seats keep their rule (unchanged). Replay-safe: CREATE OR REPLACE with the same signatures, grants restated,
-- DROP TRIGGER IF EXISTS.
-- Proof: src/test/pglite/q458BookingClashAfterAccept.pglite.mjs.

CREATE OR REPLACE FUNCTION public.helpr_booking_clashes(p_helper_id uuid)
RETURNS TABLE (job_id uuid, other_job_id uuid)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
  WITH b AS (
    SELECT j.id,
           j.date_needed,
           j.date_needed + j.start_time AS starts,
           j.date_needed + j.start_time
             + make_interval(mins => round(COALESCE(j.estimated_hours, 1) * 60)::int) AS ends
      FROM public.jobs j
     WHERE p_helper_id IS NOT NULL
       AND j.date_needed IS NOT NULL
       AND j.date_needed >= (now() AT TIME ZONE 'America/Chicago')::date
       AND j.start_time IS NOT NULL
       AND ((j.helper_id = p_helper_id
             AND j.status::text IN ('accepted', 'in_progress')
             -- JOB-174 (fix queue 1203 Q4-58): booked once the Helpr accepted, not while an offer waits.
             AND j.helper_confirmed_at IS NOT NULL
             AND j.helper_completed_at IS NULL)
            OR (j.status::text IN ('open', 'accepted', 'in_progress')
                AND EXISTS (SELECT 1 FROM public.group_job_helpers g
                             WHERE g.job_id = j.id AND g.helper_id = p_helper_id
                               AND g.status = 'accepted'
                               AND g.helper_completed_at IS NULL)))
  )
  SELECT a.id, o.id
    FROM b a
    JOIN b o ON o.id <> a.id AND o.date_needed = a.date_needed
   WHERE (a.starts, a.ends) OVERLAPS (o.starts, o.ends);
$fn$;

REVOKE ALL ON FUNCTION public.helpr_booking_clashes(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.helpr_booking_clashes(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.request_job_schedule_change(p_job_id uuid, p_date date, p_start_time time)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $fn$
DECLARE
  v_uid uuid := auth.uid();
  v_job record;
  v_other uuid;
  v_starts_at timestamptz;
  v_new_at timestamptz;
  v_id uuid;
  v_replaced int;
  v_replaced_theirs int;
  v_finish boolean := false;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated';
  END IF;
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;

  SELECT j.id, j.title, j.customer_id, j.helper_id, j.status, j.date_needed, j.start_time,
         j.parent_job_id, j.recurrence_days, j.is_group_job, j.helper_completed_at,
         j.estimated_hours
    INTO v_job
    FROM public.jobs j
   WHERE j.id = p_job_id
   FOR UPDATE;

  IF v_job.id IS NULL THEN
    RAISE EXCEPTION 'job_not_found';
  END IF;
  IF v_uid IS DISTINCT FROM v_job.customer_id AND v_uid IS DISTINCT FROM v_job.helper_id THEN
    RAISE EXCEPTION 'not_authorized';
  END IF;
  IF v_job.parent_job_id IS NOT NULL OR v_job.recurrence_days IS NOT NULL OR COALESCE(v_job.is_group_job, false) THEN
    RAISE EXCEPTION 'schedule_change_not_one_time';
  END IF;
  -- Q2326: the Helpr answering a live refund request on this job with "Come
  -- back and finish" (rpc_answer_refund_request sets the flag just around
  -- this call). Never a direct call: without the flag nothing changes here.
  v_finish := COALESCE(current_setting('app.refund_finish_rpc', true), '') = '1'
    AND v_job.status::text = 'in_progress'
    AND v_job.helper_id IS NOT NULL
    AND v_uid IS NOT DISTINCT FROM v_job.helper_id
    AND EXISTS (SELECT 1 FROM public.refund_requests rr
                 WHERE rr.job_id = v_job.id
                   AND rr.status = 'open'
                   AND rr.responder_id = v_uid
                   AND rr.answer_by > now());
  IF NOT v_finish AND (v_job.status::text <> 'accepted' OR v_job.helper_id IS NULL OR v_job.helper_completed_at IS NOT NULL) THEN
    RAISE EXCEPTION 'schedule_change_not_booked';
  END IF;

  v_starts_at := (v_job.date_needed + COALESCE(v_job.start_time, '00:00'::time)) AT TIME ZONE 'America/Chicago';
  IF NOT v_finish AND now() >= v_starts_at THEN
    RAISE EXCEPTION 'schedule_change_too_late';
  END IF;
  IF p_date IS NULL THEN
    RAISE EXCEPTION 'schedule_change_invalid';
  END IF;
  v_new_at := (p_date + COALESCE(p_start_time, '00:00'::time)) AT TIME ZONE 'America/Chicago';
  IF v_new_at <= now() THEN
    RAISE EXCEPTION 'schedule_change_in_past';
  END IF;
  -- At least an hour out (owner, 2026-10-08): a request for a start minutes
  -- away was accepted 19 s after that start and expired with nobody told
  -- (request 1f6349c9). An hour leaves the other person time to answer.
  IF v_new_at < now() + interval '1 hour' THEN
    RAISE EXCEPTION 'schedule_change_too_soon';
  END IF;
  IF p_date = v_job.date_needed AND p_start_time IS NOT DISTINCT FROM v_job.start_time THEN
    RAISE EXCEPTION 'schedule_change_same';
  END IF;

  -- Q736: the new start must not overlap another booking the Helpr already
  -- holds (their own hire, or a crew seat), ending at start + estimated_hours
  -- (1 hour when unset). A time-less side ("any time that day") is flexible
  -- and never clashes.
  IF p_start_time IS NOT NULL AND EXISTS (
    SELECT 1
      FROM public.jobs o
     WHERE o.id <> v_job.id
       AND o.date_needed = p_date
       AND o.start_time IS NOT NULL
       -- Q1676: the same booking rule as helpr_booking_clashes (20261012171958):
       -- their own hire while accepted / in progress and not yet marked done,
       -- OR a crew seat they hold (accepted, not marked done on their own row)
       -- on a crew job that is open (still filling), accepted or in progress.
       AND ((o.helper_id = v_job.helper_id
             AND o.status::text IN ('accepted', 'in_progress')
             -- JOB-174 (fix queue 1203 Q4-58): an offer the Helpr has not accepted is not a booking.
             AND o.helper_confirmed_at IS NOT NULL
             AND o.helper_completed_at IS NULL)
            OR (o.status::text IN ('open', 'accepted', 'in_progress')
                AND EXISTS (SELECT 1 FROM public.group_job_helpers g
                             WHERE g.job_id = o.id AND g.helper_id = v_job.helper_id
                               AND g.status = 'accepted'
                               AND g.helper_completed_at IS NULL)))
       AND (p_date + p_start_time, p_date + p_start_time + make_interval(mins => round(COALESCE(v_job.estimated_hours, 1) * 60)::int))
           OVERLAPS
           (o.date_needed + o.start_time, o.date_needed + o.start_time + make_interval(mins => round(COALESCE(o.estimated_hours, 1) * 60)::int))
  ) THEN
    RAISE EXCEPTION 'schedule_change_clash';
  END IF;

  v_other := CASE WHEN v_uid = v_job.customer_id THEN v_job.helper_id ELSE v_job.customer_id END;

  -- Q2297: the pending request this one replaces may be the OTHER person's own (they asked, and this caller answers
  -- with "Suggest another time"). Counted before the UPDATE closes it, so the notice says "your earlier request".
  SELECT count(*) INTO v_replaced_theirs
    FROM public.job_schedule_change_requests r
   WHERE r.job_id = v_job.id AND r.status = 'pending' AND r.requested_by = v_other;

  UPDATE public.job_schedule_change_requests r
     SET status = CASE WHEN r.expires_at <= now() THEN 'expired' ELSE 'replaced' END,
         decided_at = now()
   WHERE r.job_id = v_job.id AND r.status = 'pending';
  GET DIAGNOSTICS v_replaced = ROW_COUNT;

  -- Q2326: a come-back offer on a job under way lapses at the proposed new
  -- start at the latest (the original one has passed); every other request at
  -- the original. The poster has 1 day to answer it (owner, 2026-10-21; the
  -- reviews first set 2), never longer, whatever new time was proposed.
  IF v_finish THEN
    v_starts_at := LEAST(v_new_at, now() + interval '1 day');
  END IF;

  INSERT INTO public.job_schedule_change_requests
    (job_id, requested_by, responder_id, old_date, old_start_time, new_date, new_start_time, expires_at)
  VALUES
    (v_job.id, v_uid, v_other, v_job.date_needed, v_job.start_time, p_date, p_start_time, v_starts_at)
  RETURNING id INTO v_id;

  -- A come-back offer is announced by the refund answer itself (one notice).
  IF NOT v_finish THEN
  INSERT INTO public.notifications (user_id, job_id, title, message, type, link)
  VALUES (
    v_other, v_job.id,
    'New date or time requested',
    format('%s asked to move "%s" to %s%s. Nothing changes unless you accept.%s',
           CASE WHEN v_uid = v_job.customer_id THEN 'The person who posted it' ELSE 'The Helpr doing it' END,
           COALESCE(v_job.title, 'your job'),
           to_char(p_date, 'FMDy FMMon FMDD'),
           CASE WHEN p_start_time IS NULL THEN '' ELSE ' at ' || to_char(p_start_time, 'FMHH12:MI AM') END,
           CASE WHEN v_replaced = 0 THEN ''
                WHEN v_replaced_theirs > 0 THEN ' This replaces your earlier request.'
                ELSE ' This replaces their earlier request.' END),
    'job_updates',
    CASE WHEN v_other = v_job.customer_id THEN '/posts?job=' ELSE '/jobs?job=' END || v_job.id::text
  );
  END IF;

  RETURN jsonb_build_object('request_id', v_id, 'expires_at', v_starts_at, 'replaced', v_replaced);
END;
$fn$;

REVOKE ALL ON FUNCTION public.request_job_schedule_change(uuid, date, time) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.request_job_schedule_change(uuid, date, time) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.respond_job_schedule_change(p_request_id uuid, p_accept boolean)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_req record;
  v_job record;
  v_status text;
  v_reason text;
  v_refund_id uuid;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated';
  END IF;
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;

  -- Job first, then the request: the same order request_job_schedule_change
  -- takes (job FOR UPDATE, then the pending row).
  SELECT r.job_id INTO v_req FROM public.job_schedule_change_requests r WHERE r.id = p_request_id;
  IF v_req.job_id IS NULL THEN
    RAISE EXCEPTION 'request_not_found';
  END IF;
  SELECT j.id, j.title, j.customer_id, j.helper_id, j.status, j.date_needed, j.start_time,
         j.estimated_hours
    INTO v_job
    FROM public.jobs j
   WHERE j.id = v_req.job_id
   FOR UPDATE;
  SELECT r.* INTO v_req FROM public.job_schedule_change_requests r WHERE r.id = p_request_id FOR UPDATE;
  -- Q2326: the refund request this one answers ("Come back and finish"), if
  -- any. Locked after the job and this row (refund writers lock jobs ->
  -- refund_requests and never take a schedule-change row).
  SELECT rr.id INTO v_refund_id
    FROM public.refund_requests rr
   WHERE rr.schedule_change_id = p_request_id AND rr.status = 'finish_offered'
   FOR UPDATE;

  -- Only the party the request is addressed to, and only while they are still
  -- that party on the job.
  IF v_uid IS DISTINCT FROM v_req.responder_id
     OR v_uid IS DISTINCT FROM (CASE WHEN v_req.requested_by = v_job.customer_id THEN v_job.helper_id ELSE v_job.customer_id END) THEN
    RAISE EXCEPTION 'not_authorized';
  END IF;
  IF v_req.status <> 'pending' THEN
    RETURN jsonb_build_object('status', v_req.status);
  END IF;

  -- Expired (unanswered by the original start), or the job moved on since it
  -- was asked: nothing changes. Q2326: a come-back offer is judged on a job
  -- under way too; lapsed or moved on, its refund request goes on to Helpr.
  IF now() >= v_req.expires_at
     OR (v_job.status::text <> 'accepted' AND NOT (v_refund_id IS NOT NULL AND v_job.status::text = 'in_progress'))
     OR v_job.date_needed IS DISTINCT FROM v_req.old_date
     OR v_job.start_time IS DISTINCT FROM v_req.old_start_time THEN
    UPDATE public.job_schedule_change_requests SET status = 'expired', decided_at = now() WHERE id = v_req.id;
    IF v_refund_id IS NOT NULL THEN
      -- A come-back offer that lapsed or whose job moved on: its refund
      -- request goes on to Helpr. Said as that, never as "the original start
      -- arrived" (lh-authz-rls review, 2026-10-21); the sweep files it.
      UPDATE public.refund_requests SET status = 'declined' WHERE id = v_refund_id;
      INSERT INTO public.notifications (user_id, job_id, title, message, type, link)
      VALUES (
        v_req.requested_by, v_job.id,
        'Offer to come back not answered in time',
        format('Your offer to come back and finish "%s" was not accepted in time, so our team will decide the refund.',
               COALESCE(v_job.title, 'the job')),
        'job_updates',
        '/jobs?job=' || v_job.id::text
      );
      RETURN jsonb_build_object('status', 'expired', 'reason', 'come_back_lapsed');
    END IF;
    v_reason := CASE WHEN now() >= v_req.expires_at THEN 'job_started' ELSE 'job_changed' END;
    PERFORM public.notify_schedule_change_expired(v_req.id, v_reason);
    RETURN jsonb_build_object('status', 'expired', 'reason', v_reason);
  END IF;

  IF p_accept THEN
    -- The new start must still be ahead.
    IF ((v_req.new_date + COALESCE(v_req.new_start_time, '00:00'::time)) AT TIME ZONE 'America/Chicago') <= now() THEN
      UPDATE public.job_schedule_change_requests SET status = 'expired', decided_at = now() WHERE id = v_req.id;
      PERFORM public.notify_schedule_change_expired(v_req.id, 'new_time_passed');
      IF v_refund_id IS NOT NULL THEN
        UPDATE public.refund_requests SET status = 'declined' WHERE id = v_refund_id;
      END IF;
      RETURN jsonb_build_object('status', 'expired', 'reason', 'new_time_passed');
    END IF;

    -- Q925: the same clash check request_job_schedule_change runs, again at
    -- accept time. The request-time check is an unlocked read, and the Helpr
    -- can have been hired elsewhere in the days the request sat pending, so
    -- accepting could double-book them. Runs under the subject job's FOR
    -- UPDATE above and takes FOR SHARE on the overlapping bookings, so a
    -- cancel or completion of one waits for this accept instead of racing it.
    -- Q1262(2): a clash DECLINES the request (it can never be accepted while
    -- the Helpr is booked then) and tells whoever asked, instead of rolling
    -- back and leaving it pending with nobody told.
    -- A time-less new start ("any time that day") is flexible and never clashes.
    -- Two requests on two DIFFERENT jobs of the same Helpr, accepted at the same
    -- moment, each lock only their own job and would both pass the check (write
    -- skew; lh-authz-rls review 2026-10-04): one advisory lock per Helpr makes
    -- those accepts take turns, so the second sees the first's new slot.
    IF v_req.new_start_time IS NOT NULL THEN
      IF v_job.helper_id IS NOT NULL THEN
        PERFORM pg_advisory_xact_lock(hashtext('helpr_schedule:' || v_job.helper_id::text));
      END IF;
      PERFORM 1
        FROM public.jobs o
       WHERE o.id <> v_job.id
         AND o.date_needed = v_req.new_date
         AND o.start_time IS NOT NULL
         -- Q1676: the same booking rule as helpr_booking_clashes (see above).
         AND ((o.helper_id = v_job.helper_id
               AND o.status::text IN ('accepted', 'in_progress')
               -- JOB-174 (fix queue 1203 Q4-58): an offer the Helpr has not accepted is not a booking.
               AND o.helper_confirmed_at IS NOT NULL
               AND o.helper_completed_at IS NULL)
              OR (o.status::text IN ('open', 'accepted', 'in_progress')
                  AND EXISTS (SELECT 1 FROM public.group_job_helpers g
                               WHERE g.job_id = o.id AND g.helper_id = v_job.helper_id
                                 AND g.status = 'accepted'
                                 AND g.helper_completed_at IS NULL)))
         AND (v_req.new_date + v_req.new_start_time, v_req.new_date + v_req.new_start_time + make_interval(mins => round(COALESCE(v_job.estimated_hours, 1) * 60)::int))
             OVERLAPS
             (o.date_needed + o.start_time, o.date_needed + o.start_time + make_interval(mins => round(COALESCE(o.estimated_hours, 1) * 60)::int))
         FOR SHARE OF o;
      IF FOUND THEN
        UPDATE public.job_schedule_change_requests SET status = 'declined', decided_at = now() WHERE id = v_req.id;
        INSERT INTO public.notifications (user_id, job_id, title, message, type, link)
        VALUES (
          v_req.requested_by, v_job.id,
          'New date or time not possible',
          format('"%s" stays on %s%s: the Helpr is already booked at the new time.', COALESCE(v_job.title, 'Your job'),
                 to_char(v_req.old_date, 'FMDy FMMon FMDD'),
                 CASE WHEN v_req.old_start_time IS NULL THEN '' ELSE ' at ' || to_char(v_req.old_start_time, 'FMHH12:MI AM') END),
          'job_updates',
          CASE WHEN v_req.requested_by = v_job.customer_id THEN '/posts?job=' ELSE '/jobs?job=' END || v_job.id::text
        );
        IF v_refund_id IS NOT NULL THEN
          UPDATE public.refund_requests SET status = 'declined' WHERE id = v_refund_id;
        END IF;
        RETURN jsonb_build_object('status', 'declined', 'reason', 'schedule_change_clash');
      END IF;
    END IF;

    PERFORM set_config('app.schedule_change_rpc', '1', true);
    UPDATE public.jobs
       SET date_needed = v_req.new_date,
           start_time = v_req.new_start_time,
           -- The day-of machinery runs fresh for the new day (as a reopened
           -- job does, helper_cancel_booking).
           dayof_confirm_reminder_sent_at = NULL,
           dayof_unanswered_poster_alert_sent_at = NULL,
           start_reminder_sent_at = NULL
     WHERE id = v_job.id;
    PERFORM set_config('app.schedule_change_rpc', '0', true);
    -- Q2326: coming back to finish. The request turns 'coming_back', which
    -- still holds every payout; refund_requests_sweep (a server context, the
    -- only one enforce_completion_on_live_job lets clear a "done" stamp) then
    -- clears the Helpr's earlier "done", so no payout clock runs until they
    -- mark it done again, and closes the request: nothing was refunded.
    IF v_refund_id IS NOT NULL THEN
      UPDATE public.refund_requests SET status = 'coming_back' WHERE id = v_refund_id;
    END IF;
    v_status := 'accepted';
  ELSE
    v_status := 'declined';
    -- Q2326: the poster declined the come-back time: the refund request goes
    -- on to Helpr (a normal dispute, filed by refund_requests_sweep).
    IF v_refund_id IS NOT NULL THEN
      UPDATE public.refund_requests SET status = 'declined' WHERE id = v_refund_id;
    END IF;
  END IF;

  UPDATE public.job_schedule_change_requests SET status = v_status, decided_at = now() WHERE id = v_req.id;

  INSERT INTO public.notifications (user_id, job_id, title, message, type, link)
  VALUES (
    v_req.requested_by, v_job.id,
    CASE WHEN v_status = 'accepted' THEN 'New date or time accepted' ELSE 'New date or time declined' END,
    CASE WHEN v_status = 'accepted'
         THEN format('"%s" is now on %s%s.', COALESCE(v_job.title, 'Your job'),
                     to_char(v_req.new_date, 'FMDy FMMon FMDD'),
                     CASE WHEN v_req.new_start_time IS NULL THEN '' ELSE ' at ' || to_char(v_req.new_start_time, 'FMHH12:MI AM') END)
         WHEN v_refund_id IS NOT NULL
         THEN format('The new time to finish "%s" was declined, so our team will decide the refund.', COALESCE(v_job.title, 'your job'))
         ELSE format('"%s" stays on %s%s. The usual cancellation rules apply if either of you cancels.', COALESCE(v_job.title, 'Your job'),
                     to_char(v_req.old_date, 'FMDy FMMon FMDD'),
                     CASE WHEN v_req.old_start_time IS NULL THEN '' ELSE ' at ' || to_char(v_req.old_start_time, 'FMHH12:MI AM') END)
    END,
    'job_updates',
    CASE WHEN v_req.requested_by = v_job.customer_id THEN '/posts?job=' ELSE '/jobs?job=' END || v_job.id::text
  );

  RETURN jsonb_build_object('status', v_status,
                            'reason', CASE WHEN v_status = 'declined' AND v_refund_id IS NOT NULL THEN 'refund_escalated' END);
END;
$function$
;

REVOKE ALL ON FUNCTION public.respond_job_schedule_change(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.respond_job_schedule_change(uuid, boolean) TO authenticated, service_role;

DROP TRIGGER IF EXISTS zz_notify_helpr_of_booking_clash ON public.jobs;
CREATE TRIGGER zz_notify_helpr_of_booking_clash
  AFTER UPDATE OF helper_id, status, date_needed, start_time, estimated_hours, helper_confirmed_at ON public.jobs
  FOR EACH ROW
  WHEN (NEW.helper_id IS NOT NULL
        AND NEW.status::text IN ('accepted', 'in_progress')
        AND NEW.helper_confirmed_at IS NOT NULL
        AND (OLD.helper_id IS DISTINCT FROM NEW.helper_id
             OR OLD.status::text NOT IN ('accepted', 'in_progress')
             OR OLD.helper_confirmed_at IS NULL
             OR OLD.date_needed IS DISTINCT FROM NEW.date_needed
             OR OLD.start_time IS DISTINCT FROM NEW.start_time
             OR OLD.estimated_hours IS DISTINCT FROM NEW.estimated_hours))
  EXECUTE FUNCTION public.notify_helpr_of_booking_clash();
