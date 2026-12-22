-- JOB-505 + FTU-0555 (owner decisions 2026-12-22). helper_cancel_booking:
--  * a crew member who accepted their spot can back out until 2 hours before the start;
--  * a Helpr on a one-Helpr job who never set out can still back out after the start time, as a late cancel.
-- JOB-417: whenever nobody showed up, the poster has 24 hours from that moment to pick a new date (auto-expire-jobs
-- waits that long). This sentence is the one place the deadline is worded for notices.

CREATE OR REPLACE FUNCTION public.pick_new_date_by_words(p_from timestamptz)
RETURNS text
LANGUAGE sql
STABLE
SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT 'Pick a new date by ' || to_char((p_from + interval '24 hours') AT TIME ZONE 'America/Chicago', 'FMDy, FMMon FMDD')
      || ' at ' || to_char((p_from + interval '24 hours') AT TIME ZONE 'America/Chicago', 'FMHH12:MI AM')
      || ', or the job is cancelled and you get every cent back, fees included.';
$function$;

REVOKE ALL ON FUNCTION public.pick_new_date_by_words(timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pick_new_date_by_words(timestamptz) TO service_role;

-- Restated from 20261206175918; changed lines are marked.
CREATE OR REPLACE FUNCTION public.helper_cancel_booking(p_job_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_job record;
  v_starts_at timestamptz;
  v_result jsonb;
  v_slot_id uuid;
  v_slot_completed_at timestamptz;
  v_slot_confirmed_at timestamptz;
  v_slot_on_the_way_at timestamptz;
  v_slot_arrived_at timestamptz;
  v_remaining int;
  v_released date[];
  v_after_start boolean;
BEGIN
  -- Q737: a series visit is cancelled under its series' lock, taken BEFORE the
  -- visit's, the order claim_series_dates / offer_series_dates /
  -- give_up_series_dates / end_recurring_series all use (parent, then visit).
  -- Visit-first deadlocked against a claim of the same date: the claim held
  -- the parent and waited on the visit while series_release_dates' writes
  -- (the release row, the series notifications) needed a key-share lock on the
  -- parent. parent_job_id never changes once a visit exists; a one-off job
  -- has none, so this locks nothing for it.
  PERFORM 1 FROM public.jobs pj
   WHERE pj.id = (SELECT c.parent_job_id FROM public.jobs c WHERE c.id = p_job_id)
   FOR UPDATE;

  SELECT j.id, j.title, j.customer_id, j.helper_id, j.status,
         j.date_needed, j.start_time, j.helper_completed_at, j.helper_confirmed_at,
         j.is_group_job, j.helpers_needed,
         j.parent_job_id, j.recurrence_days
    INTO v_job
    FROM public.jobs j
   WHERE j.id = p_job_id
   FOR UPDATE;

  IF v_job.id IS NULL THEN
    RAISE EXCEPTION 'job_not_found';
  END IF;

  IF v_job.is_group_job IS TRUE THEN
    -- CHANGED 20261206175918 (JOB-498): also the caller's own set-out and arrival stamps.
    SELECT g.id, g.helper_completed_at, g.helper_confirmed_at, g.helper_on_the_way_at, g.helper_arrived_at
      INTO v_slot_id, v_slot_completed_at, v_slot_confirmed_at, v_slot_on_the_way_at, v_slot_arrived_at
      FROM public.group_job_helpers g
     WHERE g.job_id = v_job.id AND g.helper_id = auth.uid()
     FOR UPDATE;
  END IF;

  v_starts_at := ((v_job.date_needed + COALESCE(v_job.start_time, '00:00'::time))
                    AT TIME ZONE 'America/Chicago');

  -- ── THE CREW BRANCH (20260925140148) ─────────────────────────────────────
  -- Membership is the caller's roster slot, not jobs.helper_id (the lead). A
  -- group job's lead with no slot (hired before the roster existed) falls
  -- through to the single-helper path below, which is the job they hold.
  IF v_job.is_group_job IS TRUE
     AND (v_slot_id IS NOT NULL OR v_job.helper_id IS DISTINCT FROM auth.uid()) THEN
    IF v_slot_id IS NULL THEN
      RAISE EXCEPTION 'not_authorized';
    END IF;
    -- 'open' included: a crew that is still staffing already holds the
    -- members hired so far. Q706: a member has COMMITTED only once they
    -- confirmed their own spot (rpc_group_member_confirm); before that,
    -- leaving costs them nothing, as it costs the poster no fee.
    -- CHANGED 20261206175918 (JOB-498): the crew-wide status flips to in_progress on the FIRST member's
    -- "I'm on my way", which used to lock every other member in. A member is judged on their OWN slot: not set out,
    -- not arrived (the start-time check below still applies to everyone).
    IF v_job.status::text NOT IN ('open', 'accepted', 'in_progress') THEN
      RAISE EXCEPTION 'not_cancellable'
        USING HINT = 'Only a booked job that has not started can be cancelled this way.';
    END IF;
    IF v_slot_on_the_way_at IS NOT NULL OR v_slot_arrived_at IS NOT NULL THEN
      RAISE EXCEPTION 'not_cancellable'
        USING HINT = 'You already set out for this job, so you can''t leave the crew now. Message the person who posted it.';
    END IF;
    -- Leaving would drop a part this Helpr already marked done out of the
    -- roll-up that pays the crew.
    IF v_slot_completed_at IS NOT NULL THEN
      RAISE EXCEPTION 'not_cancellable'
        USING HINT = 'You already marked your part done, so you can''t leave this job. Message the person who posted it or open a dispute.';
    END IF;

    -- ADDED 20261222200202 (JOB-505, owner 2026-12-22): a member who accepted their spot can back out until 2 hours
    -- before the start. One who never accepted can still turn it down until the start.
    IF v_slot_confirmed_at IS NOT NULL AND now() >= public.crew_backout_closes_at(v_job.date_needed, v_job.start_time) THEN
      RAISE EXCEPTION 'crew_backout_closed'
        USING HINT = 'It''s less than 2 hours before the start, so you can''t leave the crew here. Message the person who posted this job if something comes up.';
    END IF;

    IF v_starts_at IS NOT NULL AND now() >= v_starts_at THEN
      RAISE EXCEPTION 'job_already_started'
        USING HINT = 'The scheduled start has passed — contact the person who posted it or support.';
    END IF;

    -- Owner decision Q407 (11): a strike only within 24 hours of the start.
    -- Q706: and only for a member who confirmed their spot.
    IF v_slot_confirmed_at IS NULL THEN
      v_result := jsonb_build_object('action', 'none', 'reason', 'spot_never_confirmed');
    ELSIF public.is_late_cancellation(true, EXTRACT(EPOCH FROM (v_starts_at - now())) / 3600.0) THEN
      v_result := public.apply_job_denial_consequence(
        auth.uid(), v_job.id,
        'Cancelled after committing to: "' || COALESCE(v_job.title, 'Unknown') || '"');
    ELSE
      v_result := jsonb_build_object('action', 'none', 'reason', 'more_than_24h_before_start');
    END IF;

    -- trg_sync_job_after_roster_departure rejects this Helpr's application
    -- and, when they were the lead, moves or clears the lead together with
    -- its confirmation stamps, response deadline and reminder sent-ats.
    DELETE FROM public.group_job_helpers WHERE id = v_slot_id;

    SELECT count(*) INTO v_remaining
      FROM public.group_job_helpers g
     WHERE g.job_id = v_job.id;

    -- Q1378 (owner 2026-10-05): THE REST CARRY ON. A booked crew stays
    -- booked when a member leaves: the members left can still set out, arrive
    -- and finish (those RPCs need accepted or in_progress), their shares are
    -- paid as normal, the empty spot's share is refunded to the poster when
    -- the job pays out (process-scheduled-payouts, crew_completes_when_hired_done),
    -- and the poster may refill the spot before the start
    -- (accept_group_application). Only a crew with NOBODY left reopens.
    IF v_job.status::text = 'accepted' AND v_remaining = 0 THEN
      UPDATE public.jobs
         SET status = 'open'
       WHERE id = v_job.id;
    END IF;

    INSERT INTO public.notifications (user_id, title, message, type, link, job_id)
    VALUES (
      v_job.customer_id,
      'A Helpr left your crew',
      'One of your Helprs can''t make "' || COALESCE(v_job.title, 'your job')
        -- Q1-29 review (JOB-498): a crew already in_progress cannot take a new hire (accept_group_application,
        -- 20261103025348, admits only open/accepted), so that notice makes no hiring promise.
        || CASE WHEN v_job.status::text = 'accepted' AND v_remaining > 0
             THEN '". The rest of your crew is still on. You can hire someone from your applicants for the open spot before it starts; if it stays empty, that spot''s share is refunded to you once the job is done.'
             WHEN v_job.status::text = 'in_progress' AND v_remaining > 0
             THEN '". The rest of your crew is still on. If the spot stays empty, that spot''s share is refunded to you once the job is done.'
             ELSE '". Their spot is open to everyone again.'
           END,
      'warning',
      '/posts?job=' || v_job.id::text,
      v_job.id
    );

    RETURN v_result;
  END IF;

  -- ── THE SINGLE-HELPER PATH ───────────────────────────────────────────────
  IF v_job.helper_id IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'not_authorized';
  END IF;
  IF v_job.status <> 'accepted' THEN
    RAISE EXCEPTION 'not_cancellable'
      USING HINT = 'Only a booked job that has not started can be cancelled this way.';
  END IF;
  -- Q706: an offer the Helpr has not accepted is not a booking. Its way out is
  -- decline_job_offer, which carries the offer's own rule (no strike while
  -- payout setup is unfinished, Q1180); this path struck it as "cancelled
  -- after committing" with no commitment.
  IF v_job.helper_confirmed_at IS NULL THEN
    RAISE EXCEPTION 'offer_not_accepted'
      USING HINT = 'You haven''t accepted this offer, so there''s no booking to cancel. Decline the offer instead.';
  END IF;
  -- Reopening would hand the next Helpr this one's done stamp.
  IF v_job.helper_completed_at IS NOT NULL THEN
    RAISE EXCEPTION 'not_cancellable'
      USING HINT = 'You already marked this job done, so it can''t be cancelled. Message the person who posted it or open a dispute.';
  END IF;

  -- CHANGED 20261222200202 (FTU-0555, owner 2026-12-22 "normal late-cancel rule"): a Helpr who never set out can still
  -- back out once the start has passed. It used to be refused, so their card had no way out. It counts as a late cancel
  -- below, and the poster gets 24 hours to pick a new date or a full refund (no_show_reported_at, as helper_abort_job).
  -- A job with no start time is due at the end of its day (20261102100421): never "after the start" on its day.
  v_after_start := v_job.date_needed IS NOT NULL
    AND now() >= (CASE WHEN v_job.start_time IS NULL THEN (v_job.date_needed + 1) + '00:00'::time ELSE v_job.date_needed + v_job.start_time END) AT TIME ZONE 'America/Chicago';

  -- Owner decisions Q407 (6) and (11): a strike only within 24 hours of the
  -- start, for a series visit and a one-time job alike.
  IF public.is_late_cancellation(true, EXTRACT(EPOCH FROM (v_starts_at - now())) / 3600.0) THEN
    v_result := public.apply_job_denial_consequence(
      auth.uid(), v_job.id,
      'Cancelled after committing to: "' || COALESCE(v_job.title, 'Unknown') || '"');
  ELSE
    v_result := jsonb_build_object('action', 'none', 'reason', 'more_than_24h_before_start');
  END IF;

  -- CHANGED 20261031013445: the close says why (closed_reason 'helper_cancelled').
  UPDATE public.applications
     SET status = 'rejected',
         closed_reason = 'helper_cancelled'
   WHERE job_id = v_job.id AND helper_id = auth.uid() AND status = 'accepted';

  -- Reopen with a clean slate for the next helper: confirmation stamps and
  -- the reminder sent-ats reset so the day-of machinery runs fresh.
  -- Q402: the reminder sent-ats are not on the Helpr column whitelist; this
  -- flag lets this one UPDATE clear them (enforce_helper_jobs_column_whitelist).
  PERFORM set_config('app.helper_cancel_rpc', '1', true);
  IF v_after_start THEN
    PERFORM set_config('app.no_show_report_rpc', '1', true);
  END IF;
  UPDATE public.jobs
     SET status = 'open',
         no_show_reported_at = CASE WHEN v_after_start THEN now() ELSE no_show_reported_at END,
         helper_id = NULL,
         response_deadline = NULL,
         helper_confirmed_at = NULL,
         helper_dayof_confirmed_at = NULL,
         dayof_confirm_reminder_sent_at = NULL,
         dayof_unanswered_poster_alert_sent_at = NULL,
         start_reminder_sent_at = NULL
   WHERE id = v_job.id;
  PERFORM set_config('app.helper_cancel_rpc', '0', true);
  PERFORM set_config('app.no_show_report_rpc', '0', true);

  IF v_job.parent_job_id IS NOT NULL THEN
    -- The date goes back to the series: the poster and the other Helprs on it
    -- are told by series_release_dates.
    v_released := public.series_release_dates(v_job.parent_job_id, auth.uid(), ARRAY[v_job.date_needed], 'visit_cancelled',
                                              v_job.title, v_job.customer_id);
    -- Review LOW-1: nothing released (this Helpr held no hold on the date,
    -- e.g. legacy data) must still reach the poster, who can offer it.
    IF COALESCE(cardinality(v_released), 0) = 0 AND v_job.customer_id IS NOT NULL THEN
      INSERT INTO public.notifications (user_id, title, message, type, link, job_id)
      VALUES (
        v_job.customer_id,
        'Your Helpr cancelled',
        format('Your Helpr can''t make "%s" on %s. The visit stays paid for: offer the date to someone new from the series card. If nobody takes it, most of what you paid comes back to your card.',
               COALESCE(v_job.title, 'your series'), to_char(v_job.date_needed, 'FMDy FMMon FMDD')),
        'warning',
        '/posts?job=' || v_job.parent_job_id::text,
        v_job.parent_job_id
      );
    END IF;
  ELSE
    INSERT INTO public.notifications (user_id, title, message, type, link)
    VALUES (
      v_job.customer_id,
      'Your Helpr cancelled',
      'Your Helpr can''t make "' || COALESCE(v_job.title, 'your job')
        || CASE WHEN v_after_start
             THEN '", and the start time has passed. ' || public.pick_new_date_by_words(now())
             ELSE '". It''s open to everyone again. Your payment stays protected for whoever you pick next.'
           END,
      'warning',
      '/posts?job=' || v_job.id::text
    );
  END IF;

  RETURN v_result || jsonb_build_object('full_refund', v_after_start);
END;
$function$;

REVOKE ALL ON FUNCTION public.helper_cancel_booking(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.helper_cancel_booking(uuid) TO authenticated, service_role;
