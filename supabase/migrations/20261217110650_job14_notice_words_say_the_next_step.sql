-- Jobs deep audit 12-03, lane job-14 (audit-ml-1216): notice words that name the next step, and only promises the
-- code keeps. Each function is restated from its newest definition word for word apart from the lines marked CHANGED
-- or JOB-6xx:
--   request_job_schedule_change     20261102061755_schedule_change_replace_words_your_own.sql (JOB-618: the current
--                                   slot and the answer-by time in the "New date or time requested" notice)
--   respond_job_schedule_change     20261109224952_notices_card_fee_and_our_team.sql (JOB-625: a clash notice to the
--                                   Helpr who asked says "you", never "the Helpr")
--   notify_poster_on_status_change  20261209233500_q4_67_review_followup.sql (JOB-627: no "checked in"; the clock time
--                                   a no-show can be reported, 30 minutes after a timed start, F284)
--   nudge_confirm                   20261205180016_confirm_repost_keeps_no_strike_line.sql (JOB-633: no repost promise
--                                   for a series visit or a crew job, which the sweep never reposts)
--   sms_kind_for                    20261211030000_q4_98_declutter_checkout_texts_open_the_step.sql (JOB-632: the
--                                   confirm asks text "Confirm your job is still on.", kind 'confirm_day')
-- Train merge (audit-ml-1216 jobs train): the same functions were restated earlier in this train, so each body here
-- also carries those changes: 20261217110120 (JOB-174, request/respond_job_schedule_change), 20261217110250 and
-- 20261217110310 (JOB-247/JOB-248, nudge_confirm and the schedule-change words), 20261217110420 (JOB-275/JOB-293,
-- notify_poster_on_status_change), 20261217110550 (JOB-449) and 20261217110640 (JOB-529, sms_kind_for).
-- Spanish: supabase/functions/_shared/noticeEs.ts. Guards: src/test/auditMl1216Job14Sql.test.ts.
-- Replay-safe: CREATE OR REPLACE with the same signatures; grants restated by role name.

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
    -- CHANGED (JOB-618): the current slot, and the answer-by time (the request lapses at the current start).
    format('%s asked to move "%s" from %s%s to %s%s. Nothing changes unless you accept. Next: accept or decline by %s.%s',
           -- CHANGED 20261217110310 (JOB-248): the first name, the role words only when there is none.
           COALESCE(NULLIF(split_part(public.member_display_name((SELECT pr.full_name FROM public.profiles pr WHERE pr.user_id = v_uid), NULL), ' ', 1), ''),
                    CASE WHEN v_uid = v_job.customer_id THEN 'The person who posted it' ELSE 'The Helpr doing it' END),
           COALESCE(v_job.title, 'your job'),
           to_char(v_job.date_needed, 'FMDy FMMon FMDD'),
           CASE WHEN v_job.start_time IS NULL THEN '' ELSE ' at ' || to_char(v_job.start_time, 'FMHH12:MI AM') END,
           to_char(p_date, 'FMDy FMMon FMDD'),
           CASE WHEN p_start_time IS NULL THEN '' ELSE ' at ' || to_char(p_start_time, 'FMHH12:MI AM') END,
           to_char(v_starts_at AT TIME ZONE 'America/Chicago', 'FMDy FMHH12:MI AM'),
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
          -- CHANGED (JOB-625): the Helpr who asked reads "you", never "the Helpr"; a poster who asked reads "your Helpr".
          format('"%s" stays on %s%s: %s.', COALESCE(v_job.title, 'Your job'),
                 to_char(v_req.old_date, 'FMDy FMMon FMDD'),
                 CASE WHEN v_req.old_start_time IS NULL THEN '' ELSE ' at ' || to_char(v_req.old_start_time, 'FMHH12:MI AM') END,
                 CASE WHEN v_req.requested_by = v_job.helper_id
                      THEN 'you''re already booked for another job at the new time'
                      ELSE 'your Helpr is already booked at the new time' END),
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
         -- CHANGED 20261217110310 (JOB-248): the move cleared the confirms, so say the next step: the day before when
         -- the new day's confirm window has not opened, else now, on the job card.
         THEN format('"%s" is now on %s%s.%s', COALESCE(v_job.title, 'Your job'),
                     to_char(v_req.new_date, 'FMDy FMMon FMDD'),
                     CASE WHEN v_req.new_start_time IS NULL THEN '' ELSE ' at ' || to_char(v_req.new_start_time, 'FMHH12:MI AM') END,
                     CASE WHEN now() < ((v_req.new_date - 1)::timestamp AT TIME ZONE 'America/Chicago')
                          THEN ' Next: you''ll both confirm the new time the day before.'
                          ELSE ' Next: confirm the new time on the job card.' END)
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

CREATE OR REPLACE FUNCTION public.notify_poster_on_status_change()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_helper_name text;
  v_category text;
  v_title text;
  v_msg text;
  v_link text;
  v_after int;
  v_approve_by text;
  v_moved_day date;
BEGIN
  IF NEW.helper_id IS NULL OR NEW.customer_id IS NULL THEN
    RETURN NEW;
  END IF;

  -- The poster's active job lives in the "Scheduled" bucket of My Posts
  -- (postedActivityBucket: in_progress → scheduled). The old
  -- '/posts?job=<id>' used a param the page never reads and landed on the
  -- default "Needs you" list, which hides in-progress jobs.
  v_link := '/posts?job=' || NEW.id::text;
  SELECT public.member_display_name(full_name, 'Your Helpr') INTO v_helper_name
  FROM public.profiles WHERE user_id = NEW.helper_id;
  -- No profiles row: SELECT INTO leaves NULL (member_display_name never runs), every sentence would be NULL, and
  -- notifications.title/message are NOT NULL, so the INSERT would roll back the Helpr's own jobs UPDATE (mark done
  -- included). Same words as member_display_name's fallback. (code-review on this migration, 2026-10-23.)
  v_helper_name := COALESCE(v_helper_name, 'Your Helpr');

  -- Helper on the way
  IF NEW.helper_on_the_way_at IS DISTINCT FROM OLD.helper_on_the_way_at AND NEW.helper_on_the_way_at IS NOT NULL THEN
    v_category := 'transit_updates';
    -- CHANGED JOB-275: the title leads with the job, the same prefix as the arrival title.
    v_title := CASE WHEN char_length(btrim(COALESCE(NEW.title, ''))) > 22
                    THEN rtrim(substr(btrim(NEW.title), 1, 21)) || '…'
                    ELSE NULLIF(btrim(COALESCE(NEW.title, '')), '') END;
    v_title := COALESCE(v_title || ': ', '') || v_helper_name || ' is on the way';
    -- A3-36: says whether the poster has anything to do.
    v_msg := v_helper_name || ' is heading to your job: "' || NEW.title || '". Next: nothing for you to do until they arrive.';

  -- Helper arrived
  ELSIF NEW.helper_arrived_at IS DISTINCT FROM OLD.helper_arrived_at AND NEW.helper_arrived_at IS NOT NULL THEN
    v_category := 'transit_updates';
    -- CHANGED 20261111194335 (F435): the title leads with the job, so arrivals on different jobs differ at a glance.
    v_title := CASE WHEN char_length(btrim(COALESCE(NEW.title, ''))) > 22
                    THEN rtrim(left(btrim(NEW.title), 21)) || '…'
                    ELSE NULLIF(btrim(COALESCE(NEW.title, '')), '') END;
    v_title := COALESCE(v_title || ': ', '') || v_helper_name || ' has arrived';
    -- CHANGED 20261203233936 (JOB-255): the 10-08 rule ("GPS skips it"). Only an arrival the server measured at the
    -- job, or one the poster already confirmed, leaves the poster nothing to do. Any other arrival (no location, too
    -- far, or a job with no map pin) waits on the poster's "Confirm they've arrived" tap, so the notice asks for it.
    IF NEW.helper_arrival_verified_at IS NOT NULL THEN
      v_msg := v_helper_name || ' has arrived for "' || NEW.title || '". Their location confirmed they''re there. Nothing for you to do; they mark it done when they finish.';
    ELSIF NEW.poster_confirmed_arrival_at IS NOT NULL THEN
      v_msg := v_helper_name || ' has arrived for "' || NEW.title || '". Next: nothing for you to do; they mark it done when they finish.';
    ELSE
      v_msg := v_helper_name || ' checked in for "' || NEW.title || '". Tap Confirm they''ve arrived on the job so they can start.';
    END IF;

  -- Helper marked completed
  -- CHANGED 20261209233500 (JOB-298): checked BEFORE the status -> in_progress branch. A Helpr who marks done while
  -- the job is still 'accepted' writes status = 'in_progress' and helper_completed_at in one update; the in_progress
  -- branch used to win, so the poster got "Work has started" (and no email) and never the "marked the job complete"
  -- notice. create-payment no longer sends its own copy of that notice, so this is the only one.
  ELSIF NEW.helper_completed_at IS DISTINCT FROM OLD.helper_completed_at AND NEW.helper_completed_at IS NOT NULL THEN
    v_category := 'work_status';
    v_title := v_helper_name || ' marked the job complete';
    -- A3-36: the approval deadline the job page counts down (autoCompleteAt: helper_completed_at +
    -- APPROVAL_WINDOW_HOURS), in Louisiana time.
    v_approve_by := to_char((NEW.helper_completed_at + interval '24 hours') AT TIME ZONE 'America/Chicago',
                            'Dy, Mon FMDD "at" FMHH12:MI AM');
    -- Q2361: the photos waiting for the poster, counted from the row the completion wrote. Blank or NULL entries
    -- are not photos (cardinality() would count them).
    v_after := (SELECT count(*) FROM unnest(COALESCE(NEW.proof_after_urls, '{}'::text[])) AS p(path) WHERE COALESCE(btrim(p.path), '') <> '');
    IF v_after > 0 THEN
      v_msg := v_helper_name || ' finished "' || NEW.title || '" and added ' || v_after::text
        || CASE WHEN v_after = 1 THEN ' after photo' ELSE ' after photos' END
        || '. Next: review them and approve by ' || v_approve_by || '. If you don''t, our team reviews it and tells you what happens next.';
    ELSE
      v_msg := v_helper_name || ' has finished "' || NEW.title || '". Next: check the work and approve by '
        || v_approve_by || '. If you don''t, our team reviews it and tells you what happens next.';
    END IF;
    -- CHANGED JOB-293: Instant Release approves on auto-release-payment's next run (every 30 minutes) when the job is
    -- in progress and no "come back and finish" was agreed (loadComeBackJobs). Say that, not a 24-hour window.
    IF NEW.status = 'in_progress'::job_status
       AND EXISTS (SELECT 1 FROM public.profiles pr WHERE pr.user_id = NEW.customer_id AND pr.auto_release_on_complete)
       AND NOT EXISTS (SELECT 1 FROM public.refund_requests rr
                        WHERE rr.job_id = NEW.id AND (rr.status = 'coming_back' OR rr.closed_reason = 'coming_back')) THEN
      v_msg := v_helper_name || ' finished "' || NEW.title || '". Instant Release approves it for you within 30 minutes. Something wrong? Open the job now and tap Something''s not right.';
    END IF;
    -- CHANGED 20261108160000 (lead 11-08): a done on a continue day without a new after photo says so first.
    SELECT c.new_date INTO v_moved_day
      FROM public.job_continue_days c
     WHERE c.job_id = NEW.id AND c.done_without_new_photo_at = NEW.helper_completed_at
     ORDER BY c.created_at DESC LIMIT 1;
    IF v_moved_day IS NOT NULL THEN
      v_msg := 'No new photos from ' || to_char(v_moved_day, 'FMDy FMMM/FMDD') || ' — check the work before approving. ' || v_msg;
    END IF;
    -- A completed claim IS the poster's move — send them where the confirm
    -- action lives.
    v_link := '/posts?job=' || NEW.id::text;

  -- Helper started working (status -> in_progress)
  ELSIF NEW.status = 'in_progress'::job_status AND OLD.status IS DISTINCT FROM 'in_progress'::job_status THEN
    v_category := 'work_status';
    -- CHANGED 20261029160717 (audit 2026-10-29 A2-B12): auto_start_due_jobs
    -- sets in_progress at the start time whether or not the Helpr came. With
    -- no arrival recorded (theirs or the poster's word) the notice says so,
    -- never that work started.
    -- CHANGED 20261102235342 (Q2640): a job with no start time is started at the Central midnight that ENDS its day
    -- (20261102100421), so it has no start time to have passed; the notice says its day is over.
    IF NEW.helper_arrived_at IS NULL AND NEW.poster_confirmed_arrival_at IS NULL THEN
      -- CHANGED (JOB-627): the card's own words (F272 retired "checked in"), and the clock time a no-show can be
      -- reported (report_helper_no_show: 30 minutes after a timed start, F284).
      IF NEW.start_time IS NULL THEN
        v_title := 'Job day ended';
        v_msg := v_helper_name || ' didn''t say they were on the way for "' || NEW.title || '", and its day is over. Open the job to message them or report a no-show.';
      ELSE
        v_title := 'Start time passed';
        v_msg := format(CASE WHEN NEW.helper_on_the_way_at IS NOT NULL
                             THEN '%s is on the way to "%s" but hasn''t arrived yet. Message them from the job. If they don''t come, you can report a no-show from %s.'
                             ELSE '%s hasn''t tapped I''m on my way for "%s" yet. Message them from the job. If they don''t come, you can report a no-show from %s.' END,
                        v_helper_name, NEW.title, to_char(NEW.date_needed + NEW.start_time + interval '30 minutes', 'FMHH12:MI AM'));
      END IF;
    ELSE
      v_title := 'Work has started';
      v_msg := v_helper_name || ' has started working on "' || NEW.title || '"';
    END IF;

  ELSE
    RETURN NEW;
  END IF;

  -- CHANGED 20261108160000 (owner 11-08, F5): the in-app row is ALWAYS written. The poster's switch for the category
  -- ("Helpr on the way" = transit_updates, "Work status" = work_status) gates the PUSH only, which
  -- fan_out_push_on_notification already does through notification_type_pref_map. Before, a switch that was off
  -- skipped the row itself, so the notifications list had no record that the Helpr set out or arrived.
  INSERT INTO public.notifications (user_id, title, message, type, link, job_id)
  VALUES (NEW.customer_id, v_title, v_msg, v_category, v_link, NEW.id);
  PERFORM public.log_notification(NEW.customer_id, v_category, 'in_app', 'sent', v_title, NEW.id);

  -- CHANGED 20261108160000 (F5/F6): on the way and arrived email under "Helpr on the way" (email_transit_updates),
  -- marked complete under "Work status" (email_work_status). send-notification-email reads the switch for the type,
  -- the email master switch, and refuses test and seed recipients; "Work has started" keeps its own path.
  IF v_category = 'transit_updates'
     OR (NEW.helper_completed_at IS DISTINCT FROM OLD.helper_completed_at AND NEW.helper_completed_at IS NOT NULL) THEN
    PERFORM public.send_notice_email(NEW.customer_id, v_title, v_msg, v_category, v_link, NEW.id);
  END IF;

  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.notify_poster_on_status_change() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.notify_poster_on_status_change() TO service_role;

CREATE OR REPLACE FUNCTION public.nudge_confirm(p_job_id uuid)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $fn$
DECLARE
  v_job public.jobs;
  v_uid uuid := auth.uid();
  v_target uuid;
  v_sender text;
  v_owes boolean;
  v_by text;
  v_reposts boolean;
BEGIN
  SELECT * INTO v_job FROM public.jobs WHERE id = p_job_id;
  IF v_job.id IS NULL THEN
    RAISE EXCEPTION 'job_not_found' USING ERRCODE = 'PT404';
  END IF;
  IF v_uid IS NULL OR (v_uid IS DISTINCT FROM v_job.customer_id AND v_uid IS DISTINCT FROM v_job.helper_id) THEN
    RAISE EXCEPTION 'not_a_party' USING ERRCODE = '42501';
  END IF;
  -- A restricted account sends nobody anything (the ban gate, Q281).
  IF public.is_caller_banned() THEN
    RETURN 'account_restricted';
  END IF;
  IF v_job.status::text <> 'accepted' OR v_job.helper_id IS NULL OR v_job.helper_confirmed_at IS NULL THEN
    RETURN 'not_booked';
  END IF;
  v_target := CASE WHEN v_uid = v_job.customer_id THEN v_job.helper_id ELSE v_job.customer_id END;
  v_owes := CASE WHEN v_target = v_job.helper_id THEN v_job.helper_dayof_confirmed_at IS NULL ELSE v_job.poster_confirmed_at IS NULL END;
  IF NOT v_owes THEN
    RETURN 'already_confirmed';
  END IF;
  -- CHANGED 20261217110250 (JOB-247): not before the confirm window opens (midnight Central the day before the job,
  -- confirmOpensMs in supabase/functions/_shared/confirmDeadline.ts). A direct call days early sent "Please confirm"
  -- to someone whose Confirm button did not exist yet.
  IF v_job.date_needed IS NOT NULL AND now() < ((v_job.date_needed - 1)::timestamp AT TIME ZONE 'America/Chicago') THEN
    RETURN 'not_open';
  END IF;
  -- Once per 2 hours per job per sender: the notifications row is the record.
  IF EXISTS (SELECT 1 FROM public.notifications n
              WHERE n.user_id = v_target AND n.job_id = p_job_id AND n.title = 'Please confirm'
                AND n.created_at > now() - interval '2 hours') THEN
    RETURN 'too_soon';
  END IF;
  SELECT COALESCE(NULLIF(split_part(COALESCE(public.member_display_name(p.full_name, NULL), ''), ' ', 1), ''), 'They') INTO v_sender
    FROM public.profiles p WHERE p.user_id = v_uid;
  -- JOB-612 (3): the deadline as a clock time, 2 hours before the start (job-day midnight with no start time).
  -- NULL when the job has no date: the CASE below then says the rule in words.
  v_by := to_char(((v_job.date_needed + COALESCE(v_job.start_time, '00:00'::time)) - interval '2 hours'), 'FMDy FMHH12:MI AM');
  -- JOB-633: sweep_confirm_reminders_and_repost reposts only a solo job that is not a series visit
  -- (parent_job_id IS NULL, never a crew job), so only that job's nudge promises the repost.
  v_reposts := v_job.parent_job_id IS NULL AND v_job.is_group_job IS NOT TRUE;
  INSERT INTO public.notifications (user_id, title, message, type, link, job_id)
  VALUES (
    v_target, 'Please confirm',
    CASE
      WHEN v_target = v_job.helper_id AND v_by IS NOT NULL AND v_reposts
      THEN COALESCE(v_sender, 'They') || ' asked you to confirm you''ll be at "' || COALESCE(v_job.title, 'the job') || '". Confirm by '
           || v_by || ', or the job is reposted to other Helprs.'
      WHEN v_target = v_job.helper_id AND v_by IS NOT NULL
      THEN COALESCE(v_sender, 'They') || ' asked you to confirm you''ll be at "' || COALESCE(v_job.title, 'the job') || '". Confirm by '
           || v_by || '.'
      WHEN v_target = v_job.helper_id AND NOT v_reposts
      THEN COALESCE(v_sender, 'They') || ' asked you to confirm you''ll be at "' || COALESCE(v_job.title, 'the job')
           || '". Please confirm 2 hours before the start.'
      WHEN v_target = v_job.helper_id
      THEN COALESCE(v_sender, 'They') || ' asked you to confirm you''ll be at "' || COALESCE(v_job.title, 'the job')
           || '". If you don''t confirm 2 hours before the start, it''s reposted to other Helprs.'
      -- JOB-614: every Jobs notice ends with the next step (owner 11-01), in the button's own word.
      ELSE COALESCE(v_sender, 'They') || ' asked you to confirm "' || COALESCE(v_job.title, 'the job') || '" is still on. Next: tap Confirm so '
           || COALESCE(NULLIF(v_sender, 'They'), 'your Helpr') || ' knows to come.'
    END,
    'job_update',
    CASE WHEN v_target = v_job.customer_id THEN '/posts?job=' ELSE '/jobs?job=' END || p_job_id::text,
    p_job_id
  );
  RETURN 'sent';
END;
$fn$;

REVOKE ALL ON FUNCTION public.nudge_confirm(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.nudge_confirm(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.sms_kind_for(p_type text, p_title text, p_job_id uuid)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path TO 'public'
AS $fn$
  SELECT CASE
    -- Nearby / matching jobs are never texted (owner 2026-10-23). First, so nothing below can catch one.
    WHEN p_type = 'job_match' THEN NULL
    WHEN p_type = 'message' THEN 'message'
    -- Needs-you deadline reminders (owner 11-01 12:19 PM; 20261102002011): a step the member must take before a
    -- deadline. Jobs: approve the finished work (sweep_release_last_chance). Declutter: check out (the 24 h and 2 h
    -- checkout reminders), hand over (the 1-hour pickup reminder), answer an offer or a refund step
    -- (sweep_needs_you_reminders). Ahead of every catch-all.
    WHEN p_type IN ('warning', 'work_status') AND p_title = 'Please review the work' THEN 'needs_you'
    -- CHANGED (Q4-98 DEC-456): declutter_notify_strict files the checkout reminders as 'declutter_sales'
    -- (declutter_notice_type), so 'payment' alone never matched one. The free-claim pickup reminders are the same step.
    WHEN p_type IN ('payment', 'declutter_sales') AND p_title IN ('Check out within 24 hours', '2 hours left to check out',
                                                                  'Choose a pickup within 24 hours', '2 hours left to choose a pickup') THEN 'needs_you'
    WHEN p_type = 'declutter_pickups' AND (p_title IN ('Porch pickup in 1 hour', 'Pickup in 1 hour')
                                           OR p_title LIKE 'Porch pickup at %' OR p_title LIKE 'Pickup at %') THEN 'needs_you'
    WHEN p_type = 'declutter_offers' AND p_title IN ('Answer the offer', 'Offer closes soon') THEN 'needs_you'
    WHEN p_type = 'declutter_refunds' AND p_title IN ('Answer the refund request', 'Refund request closes soon',
                                                      'Answer the refund offer', 'Refund offer closes soon') THEN 'needs_you'
    -- CHANGED (DEC-242, fix queue 12-03 Q4-46): the return and no-show answer reminders sweep_needs_you_reminders sends.
    WHEN p_type = 'declutter_refunds' AND p_title IN ('Bring the item back', 'Send your return address', 'Pick up the return',
                                                      'Confirm the return', 'Return closes soon') THEN 'needs_you'
    WHEN p_type = 'declutter_pickups' AND p_title IN ('Answer the no-show report', 'No-show answer due soon') THEN 'needs_you'
    -- S016 (Shops audit 11-12): the shop's answer to a waiting order (sweep_needs_you_reminders). Ahead of the job offer
    -- row, which shares the 'new_offers' type.
    -- CHANGED (SHO-474): the sweep's '/shops/dashboard' link makes declutter_notice_type store the row as 'shops_orders',
    -- so that is the type this line sees; 'new_offers' stays for any row written under the old type.
    WHEN p_type IN ('new_offers', 'shops_orders') AND p_title IN ('Answer the new order', 'Order drops soon') THEN 'needs_you'
    -- A job offer has an answer deadline (direct offer, or the hire offer).
    WHEN p_type = 'new_offers' AND p_title IN ('You got a direct job offer!', 'New job offer', '📋 New job offer!') THEN 'job_offer'
    WHEN p_type = 'info' AND p_title = '📋 New job offer!' THEN 'job_offer'
    WHEN p_type = 'application' AND p_title = 'New application' THEN 'application'
    WHEN p_type = 'job_update' AND p_title = 'Starting soon' THEN 'starting_soon'
    -- Q2483: the 2-hour and head-out start reminders are as time-critical as Starting soon.
    WHEN p_type = 'job_update' AND p_title IN ('Your job starts in 2 hours', 'Time to head out') THEN 'starting_soon'
    -- CHANGED 20261209214119 (JOB-610): the Helpr's "Running late" is as time-critical as Starting soon (urgent: never
    -- held for the house quiet hours, never coalesced with message texts).
    WHEN p_type = 'job_updates' AND p_title = 'Running late' THEN 'starting_soon'
    WHEN p_type = 'job_updates' AND p_title = 'New date or time requested' THEN 'reschedule'
    WHEN p_type IN ('warning', 'job_updates') AND p_title IN ('A dispute was opened', 'Job disputed') THEN 'dispute'
    WHEN p_type IN ('payment', 'warning', 'job_updates') AND p_title IN ('Job cancelled', 'Job cancelled — you''ll be compensated') THEN 'job_cancelled'
    WHEN p_type IN ('warning', 'job_updates') AND p_title = 'Your Helpr cancelled' THEN 'job_cancelled'
    -- JOB-449: the expiry notice's title is now 'Your job expired'; the old title stays for rows already written.
    WHEN p_type = 'job_updates' AND p_title IN ('Job auto-cancelled', 'Your job expired') THEN 'job_cancelled'
    WHEN p_type = 'warning' AND p_title IN ('Your payout didn''t go through', 'Payout account needs attention',
                                            'Payment failed', 'Your bank payment failed', 'Job payment failed')
      THEN 'money_problem'
    -- CHANGED 20261217110640 (JOB-529): the failed-bank job notices moved off 'warning' (the poster's to 'payment', the
    -- Helpr's to 'job_updates'); they text exactly as before.
    WHEN p_type = 'payment' AND p_title IN ('Payment failed', 'Your bank payment failed') THEN 'money_problem'
    WHEN p_type = 'job_updates' AND p_title = 'Job payment failed' THEN 'money_problem'
    WHEN p_type = 'payment' AND p_title = 'A refund didn''t go through' THEN 'money_problem'
    WHEN p_type = 'financial_alerts' AND p_title IN ('Payout account required', 'We couldn''t send your payout') THEN 'money_problem'
    -- Back-out reminders moved from 'warning' to 'job_updates' and are still never texted: ahead of the catch-all.
    WHEN p_type = 'job_updates' AND p_title IN ('Offer declined', 'Offer expired', 'Your Helpr didn''t confirm',
                                                'Your Helpr hasn''t confirmed yet', 'A Helpr on your crew hasn''t confirmed yet',
                                                'A crew Helpr hasn''t confirmed yet')
      THEN NULL
    -- JOB-632: the day-before confirm asks (missing them reposts the job) get their own words, ahead of the catch-all.
    WHEN p_type IN ('job_update', 'job_updates') AND p_title IN ('Still on for tomorrow?', 'Still on for today?', 'Confirm you''ll be there', 'Please confirm')
      THEN 'confirm_day'
    -- Other updates on the member's own job.
    WHEN p_type IN ('job_updates', 'job_update', 'work_status', 'expired') AND p_job_id IS NOT NULL THEN 'job_update'
    WHEN p_type IN ('info', 'success') AND p_job_id IS NOT NULL THEN 'job_update'
    ELSE NULL
  END;
$fn$;

REVOKE ALL ON FUNCTION public.sms_kind_for(text, text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sms_kind_for(text, text, uuid) TO service_role;

-- JOB-628: noticeWhen's twin ("Sun 7 AM" / "Sun 7:30 AM", Louisiana time); NULL for a NULL time.
CREATE OR REPLACE FUNCTION public.job14_notice_when(p_at timestamptz)
 RETURNS text
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $fn$
  SELECT CASE WHEN p_at IS NULL THEN NULL
              ELSE to_char(p_at AT TIME ZONE 'America/Chicago', 'Dy') || ' '
                || CASE WHEN to_char(p_at AT TIME ZONE 'America/Chicago', 'MI') = '00'
                        THEN to_char(p_at AT TIME ZONE 'America/Chicago', 'FMHH12 AM')
                        ELSE to_char(p_at AT TIME ZONE 'America/Chicago', 'FMHH12:MI AM') END END;
$fn$;
REVOKE ALL ON FUNCTION public.job14_notice_when(timestamptz) FROM PUBLIC, anon, authenticated;

-- JOB-628: the day-before confirm notice names the real deadline and the next step (restated from
-- 20261206043000_dayof_confirm_through_rpc.sql; only the words change).
CREATE OR REPLACE FUNCTION public.confirm_job_still_on(p_job_id uuid)
 RETURNS timestamptz
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_job record;
  v_poster boolean;
  v_now timestamptz := now();
  v_opens timestamptz;
  v_closes timestamptz;
  v_recipient uuid;
  v_who text;
  v_day text;
  v_job_title text;
  v_title text;
  v_message text;
  v_link text;
  v_notice_id uuid;
  v_starts timestamptz;
  v_due timestamptz;
  v_when text;
BEGIN
  IF p_job_id IS NULL THEN
    RAISE EXCEPTION 'job_not_found' USING ERRCODE = 'PT404';
  END IF;
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_signed_in' USING ERRCODE = '42501';
  END IF;

  SELECT j.id, j.title, j.customer_id, j.helper_id, j.status, j.date_needed, j.start_time,
         j.helper_dayof_confirmed_at, j.poster_confirmed_at, j.accepted_at, j.parent_job_id, j.is_group_job
    INTO v_job
    FROM public.jobs j
   WHERE j.id = p_job_id
   FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'job_not_found' USING ERRCODE = 'PT404';
  END IF;

  IF v_uid = v_job.customer_id THEN
    v_poster := true;
  ELSIF v_uid = v_job.helper_id THEN
    v_poster := false;
  ELSE
    RAISE EXCEPTION 'not_your_job' USING ERRCODE = '42501';
  END IF;

  IF v_job.status NOT IN ('accepted', 'in_progress') THEN
    RAISE EXCEPTION 'job_not_live' USING ERRCODE = 'P0001';
  END IF;

  -- Already confirmed: the stamp stands (a double tap, or two open tabs).
  IF v_poster AND v_job.poster_confirmed_at IS NOT NULL THEN
    RETURN v_job.poster_confirmed_at;
  ELSIF NOT v_poster AND v_job.helper_dayof_confirmed_at IS NOT NULL THEN
    RETURN v_job.helper_dayof_confirmed_at;
  END IF;

  -- The window the confirm card shows (supabase/functions/_shared/confirmDeadline.ts confirmOpensMs, and
  -- posterConfirmClosesMs / helprConfirmClosed in src/lib/jobDate.ts), in the job's zone.
  v_opens := ((v_job.date_needed - 1)::timestamp) AT TIME ZONE 'America/Chicago';
  IF v_poster AND v_job.start_time IS NOT NULL THEN
    v_closes := (v_job.date_needed + v_job.start_time) AT TIME ZONE 'America/Chicago';
  ELSE
    v_closes := ((v_job.date_needed + 1)::timestamp) AT TIME ZONE 'America/Chicago';
  END IF;
  IF v_now < v_opens THEN
    RAISE EXCEPTION 'confirm_not_open' USING ERRCODE = 'P0001',
      HINT = 'You can confirm starting at midnight the day before.';
  END IF;
  IF v_now >= v_closes THEN
    RAISE EXCEPTION 'confirm_closed' USING ERRCODE = 'P0001';
  END IF;

  PERFORM set_config('app.confirm_rpc', '1', true);
  IF v_poster THEN
    UPDATE public.jobs SET poster_confirmed_at = v_now WHERE id = p_job_id;
  ELSE
    UPDATE public.jobs SET helper_dayof_confirmed_at = v_now WHERE id = p_job_id;
  END IF;
  PERFORM set_config('app.confirm_rpc', '', true);

  -- The other side's "confirmed" notice, in the same transaction as the stamp (JOB-238 review). The app used to send
  -- it with a second request after this RPC returned (create-notification 'job_confirmed'), so a closed app or a
  -- dropped connection in between stamped the confirm and told nobody. Only a real stamp gets here: the already-
  -- confirmed return above sends nothing. The words, type and link are exactly that template's
  -- (supabase/functions/_shared/notification-templates.ts job_confirmed), so the Spanish shapes in
  -- _shared/noticeEs.ts still match and an older app build's second call is dropped by
  -- suppress_exact_duplicate_notification (same user, type, title, message, link within 10 minutes). The sender's
  -- name is the first word of their profile name, as create-notification reads it.
  v_recipient := CASE WHEN v_poster THEN v_job.helper_id ELSE v_job.customer_id END;
  IF v_recipient IS NOT NULL THEN
    SELECT NULLIF((regexp_match(COALESCE(p.full_name, ''), '\S+'))[1], '')
      INTO v_who
      FROM public.profiles p
     WHERE p.user_id = v_uid;
    v_who := COALESCE(v_who, CASE WHEN v_poster THEN 'The person who posted this job' ELSE 'Your Helpr' END);
    v_day := CASE WHEN v_job.date_needed IS NULL THEN '' ELSE to_char(v_job.date_needed, 'Dy, Mon FMDD') END;
    v_job_title := COALESCE(NULLIF(btrim(v_job.title), ''), 'your job');
    v_link := '/jobs/' || p_job_id::text;
    IF (CASE WHEN v_poster THEN v_job.helper_dayof_confirmed_at ELSE v_job.poster_confirmed_at END) IS NOT NULL THEN
      v_title := 'You''re both confirmed';
      v_message := 'You''re both confirmed for "' || v_job_title || '"'
        || CASE WHEN v_day <> '' THEN ' on ' || v_day ELSE '' END || '.';
      -- CHANGED (JOB-628): the both-confirmed notice ends with the next step too (owner 11-01).
      v_message := v_message || CASE WHEN v_poster THEN ' Next: tap I''m on my way when you leave.'
        ELSE ' Next: nothing to do until ' || CASE WHEN v_who = 'Your Helpr' THEN 'your Helpr' ELSE v_who END
               || ' is on the way.' END;
    ELSIF v_poster THEN
      -- CHANGED (JOB-628): to the Helpr, the real confirm deadline (the sweep's: 2 hours before the start, or an
      -- hour after a late hire, never past the start; none inside 150 minutes), not "before <the job day>", and the
      -- repost, which a series visit or a crew job never has (confirmDeadlineMs / confirmReposts in
      -- _shared/confirmDeadline.ts, the template's twin).
      v_title := v_who || ' confirmed the job';
      v_starts := (v_job.date_needed + COALESCE(v_job.start_time, '00:00'::time)) AT TIME ZONE 'America/Chicago';
      v_due := v_starts - interval '2 hours';
      IF v_job.accepted_at IS NOT NULL THEN
        v_due := CASE WHEN v_job.accepted_at > v_starts - interval '150 minutes' THEN v_starts
                      ELSE LEAST(v_starts, GREATEST(v_due, v_job.accepted_at + interval '1 hour')) END;
      END IF;
      v_when := public.job14_notice_when(v_due);
      v_message := v_who || ' confirmed "' || v_job_title || '". Next: tap Confirm you''ll be there'
        || CASE WHEN v_when IS NOT NULL THEN ' by ' || v_when ELSE '' END
        || CASE WHEN v_when IS NOT NULL AND v_due < v_starts AND v_job.parent_job_id IS NULL
                     AND v_job.is_group_job IS NOT TRUE
                THEN ', or the job is reposted to other Helprs' ELSE '' END || '.';
    ELSE
      -- CHANGED (JOB-628): to the poster, whose confirm stays open until the start and gates nothing.
      v_title := v_who || ' confirmed the job';
      v_when := CASE WHEN v_job.start_time IS NULL THEN NULL
                     ELSE public.job14_notice_when((v_job.date_needed + v_job.start_time) AT TIME ZONE 'America/Chicago') END;
      v_message := v_who || ' confirmed they''ll be at "' || v_job_title || '". Next: tap Confirm it''s still on'
        || CASE WHEN v_when IS NOT NULL THEN ' before it starts ' || v_when ELSE '' END || '.';
    END IF;
    -- A BEFORE INSERT trigger may drop the row (a seed subject never notifies a real member, an exact duplicate):
    -- then there is no id and no email, as create-notification skips the email when its insert lands nothing.
    INSERT INTO public.notifications (user_id, title, message, type, link, job_id)
    VALUES (v_recipient, v_title, v_message, 'info', v_link, p_job_id)
    RETURNING id INTO v_notice_id;
    IF v_notice_id IS NOT NULL THEN
      -- The email create-notification chained (send-notification-email, type 'info'), queued through pg_net by
      -- the shared helper, which never rolls back the stamp when the email cannot be queued.
      PERFORM public.send_notice_email(v_recipient, v_title, v_message, 'info', v_link, p_job_id);
    END IF;
  END IF;

  RETURN v_now;
END;
$function$;

REVOKE ALL ON FUNCTION public.confirm_job_still_on(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.confirm_job_still_on(uuid) TO authenticated;
