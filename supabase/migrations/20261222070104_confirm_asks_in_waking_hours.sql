-- JOB-623 (Jobs deep audit 12-03): the "Confirm you'll be there" asks went out every 3 hours around the clock, so a
-- Helpr booked for 9 AM was woken at midnight and 3 AM. The asks that fell between 9 PM and 7 AM Central now go out
-- in waking hours: the same number (one per 3 hours between the first ask and the deadline), spread over 7 AM to 9 PM,
-- and the last one is still inside the hour before the job is reposted (from 6 AM, for a morning deadline).
--   confirm_ask_waking_time             NEW: how much of 7 AM to 9 PM Central lies between two instants.
--   confirm_ask_is_due                  NEW: whether the next ask goes now.
--   sweep_confirm_reminders_and_repost  restated from 20261217110330_dayof_ask_says_today.sql: only the last branch's
--                                       3-hour dedupe changed. The deadline, the repost, the late-hire asks (every 30
--                                       minutes) and every notice's words are as they were.
-- REPLAY-SAFETY: CREATE OR REPLACE only.

CREATE OR REPLACE FUNCTION public.confirm_ask_waking_time(p_from timestamptz, p_to timestamptz)
RETURNS interval
LANGUAGE sql
STABLE
SET search_path TO 'public'
AS $fn$
  -- Whole Central days, so a clock change inside the span is counted right. Negative or empty spans are zero.
  SELECT COALESCE(sum(GREATEST(
           LEAST(p_to, (d.day::date + time '21:00') AT TIME ZONE 'America/Chicago')
             - GREATEST(p_from, (d.day::date + time '07:00') AT TIME ZONE 'America/Chicago'),
           interval '0')), interval '0')
    FROM generate_series((p_from AT TIME ZONE 'America/Chicago')::date::timestamp,
                         (p_to AT TIME ZONE 'America/Chicago')::date::timestamp, interval '1 day') AS d(day);
$fn$;

REVOKE ALL ON FUNCTION public.confirm_ask_waking_time(timestamptz, timestamptz) FROM PUBLIC, anon, authenticated;

-- p_last is the last ask for this booking (NULL when there was none), p_from the moment asking starts (a day before the
-- start, or the hire when that is later), p_due the repost.
CREATE OR REPLACE FUNCTION public.confirm_ask_is_due(p_now timestamptz, p_last timestamptz, p_from timestamptz, p_due timestamptz)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SET search_path TO 'public'
AS $fn$
DECLARE
  v_clock time := (p_now AT TIME ZONE 'America/Chicago')::time;
  -- The final ask goes in the hour before the repost, when at least 15 minutes of that hour are after 6 AM and before
  -- 9 PM. A deadline in the night has no final ask of its own: the evening's last one is it.
  v_has_final boolean := ((p_due - interval '15 minutes') AT TIME ZONE 'America/Chicago')::time >= time '06:00'
                     AND ((p_due - interval '15 minutes') AT TIME ZONE 'America/Chicago')::time < time '21:00';
  v_final_opens timestamptz := p_due - interval '1 hour';
  v_count integer;
  v_gap interval;
BEGIN
  -- Booked in the night for the early morning: with an hour or less of daytime left before the repost, a Helpr who was
  -- never asked is asked now, at any hour, so nobody loses a job without being asked.
  IF (p_last IS NULL OR p_last < p_from)
     AND public.confirm_ask_waking_time(p_now, p_due) <= interval '1 hour' THEN
    RETURN true;
  END IF;

  IF v_has_final AND p_now >= v_final_opens THEN
    RETURN v_clock >= time '06:00' AND v_clock < time '21:00'
       AND (p_last IS NULL OR p_last < v_final_opens);
  END IF;

  IF v_clock < time '07:00' OR v_clock >= time '21:00' THEN
    RETURN false;
  END IF;
  IF p_last IS NULL OR p_last < p_from THEN
    RETURN true;
  END IF;

  -- One ask per 3 hours of the whole span, as before, less the final one; spread evenly over its daytime.
  v_count := GREATEST(1, ceil(EXTRACT(epoch FROM p_due - p_from) / 10800)::integer - CASE WHEN v_has_final THEN 1 ELSE 0 END);
  v_gap := GREATEST(interval '30 minutes', LEAST(interval '3 hours',
             public.confirm_ask_waking_time(p_from, CASE WHEN v_has_final THEN v_final_opens ELSE p_due END) / v_count));
  RETURN public.confirm_ask_waking_time(p_last, p_now) >= v_gap;
END;
$fn$;

REVOKE ALL ON FUNCTION public.confirm_ask_is_due(timestamptz, timestamptz, timestamptz, timestamptz) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.sweep_confirm_reminders_and_repost()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $fn$
DECLARE
  r record;
  v_reminded integer := 0;
  v_reposted integer := 0;
  v_name text;
  v_by text;
  v_due timestamptz;
  v_late boolean;
  v_notice record;
  v_text record;
BEGIN
  FOR r IN
    SELECT j.id, j.title, j.customer_id, j.helper_id, j.dayof_confirm_reminder_sent_at, j.accepted_at, j.helper_confirmed_at,
           (j.date_needed + COALESCE(j.start_time, '00:00'::time)) AT TIME ZONE 'America/Chicago' AS starts_at
      FROM public.jobs j
     WHERE j.status = 'accepted'
       AND j.helper_id IS NOT NULL
       AND j.helper_confirmed_at IS NOT NULL
       AND j.helper_dayof_confirmed_at IS NULL
       AND j.is_group_job IS NOT TRUE
       AND j.parent_job_id IS NULL
       AND j.date_needed IS NOT NULL
       AND NOT public.job_posted_by_seed(j.customer_id)
       AND (j.date_needed + COALESCE(j.start_time, '00:00'::time)) AT TIME ZONE 'America/Chicago'
           BETWEEN now() AND now() + interval '24 hours'
     FOR UPDATE OF j SKIP LOCKED
  LOOP
    -- JOB-244: one job's failure is logged and skipped; it never rolls back the others.
    BEGIN
      -- CHANGED (FTU-1728): the deadline is 2 hours before the start, or 1 hour after the hire when that is later
      -- (posters can hire up to 15 minutes before the start), never past the start. A Helpr hired 2h09m out had 9
      -- minutes; one hired inside 2 hours was reposted by the next run. A job whose deadline is its start is never
      -- reposted here (this loop only reads jobs that have not started). Same rule as confirmDeadlineMs
      -- (supabase/functions/_shared/confirmDeadline.ts, CONFIRM_GRACE_AFTER_HIRE_MINUTES).
      v_due := LEAST(r.starts_at, GREATEST(r.starts_at - interval '2 hours', COALESCE(r.accepted_at + interval '1 hour', r.starts_at - interval '2 hours')));
      -- JOB-612: the deadline as a clock time ("Thu 7:00 AM"), the moment the repost happens.
      v_by := to_char(v_due AT TIME ZONE 'America/Chicago', 'FMDy FMHH12:MI AM');
      -- COMBINED (JOB-236, owner Q1 answer A): a Helpr hired (helper_confirmed_at / accepted_at, the accept stamps) or
      -- whose time was moved (an accepted job_schedule_change_requests row) inside the last 2.5 hours before the start
      -- is never reposted; they are asked every 30 minutes instead. Everyone else keeps FTU-1728's deadline above.
      -- GREATEST skips a NULL stamp (accepted_at is NULL on older rows) and COALESCE keeps v_late a real boolean, so
      -- NOT v_late never reads NULL and silently skips a repost that is due.
      v_late := COALESCE(GREATEST(r.helper_confirmed_at, r.accepted_at) > r.starts_at - interval '2 hours 30 minutes', false)
        OR EXISTS (SELECT 1 FROM public.job_schedule_change_requests c
                    WHERE c.job_id = r.id AND c.status = 'accepted'
                      AND c.decided_at > r.starts_at - interval '2 hours 30 minutes');
      IF now() >= v_due AND v_due < r.starts_at AND NOT v_late THEN
        -- THE REPOST. The flag tells record_backout_notice this is not a cancel.
        PERFORM set_config('app.repost_unconfirmed', '1', true);
        UPDATE public.jobs
           SET status = 'open', helper_id = NULL, response_deadline = NULL,
               helper_confirmed_at = NULL, helper_dayof_confirmed_at = NULL,
               dayof_confirm_reminder_sent_at = NULL, dayof_unanswered_poster_alert_sent_at = NULL,
               start_reminder_sent_at = NULL
         WHERE id = r.id AND status = 'accepted' AND helper_id = r.helper_id AND helper_dayof_confirmed_at IS NULL;
        IF FOUND THEN
          PERFORM set_config('app.repost_unconfirmed', '0', true);
          UPDATE public.applications SET status = 'rejected', closed_reason = 'not_confirmed'
           WHERE job_id = r.id AND helper_id = r.helper_id AND status = 'accepted';
          INSERT INTO public.notifications (user_id, title, message, type, link, job_id)
          VALUES (r.helper_id, 'Job reposted',
                  'You didn''t confirm "' || COALESCE(r.title, 'the job') || '" by ' || v_by || ', so it was reposted to other Helprs. Don''t go. This isn''t a strike.',
                  'warning', '/jobs?job=' || r.id::text, r.id);
          -- JOB-239: the poster hears it NOW (bell + push), in the back-out banner's own words. Marking the banner
          -- pushed keeps sweep_backout_notice_reminders from sending the same thing again 30 minutes later.
          SELECT n.id, n.actor_name INTO v_notice
            FROM public.backout_notices n
           WHERE n.job_id = r.id AND n.user_id = r.customer_id AND n.backout_kind = 'helper_unconfirmed'
             AND n.acknowledged_at IS NULL
           ORDER BY n.created_at DESC
           LIMIT 1;
          SELECT * INTO v_text FROM public.backout_notice_text('helper_unconfirmed', v_notice.actor_name, r.title);
          INSERT INTO public.notifications (user_id, title, message, type, link, job_id)
          VALUES (r.customer_id, v_text.title, v_text.message, 'warning', '/posts?job=' || r.id::text, r.id);
          IF v_notice.id IS NOT NULL THEN
            UPDATE public.backout_notices SET last_push_at = now() WHERE id = v_notice.id;
          END IF;
          v_reposted := v_reposted + 1;
        ELSE
          PERFORM set_config('app.repost_unconfirmed', '0', true);
        END IF;
      ELSIF v_late THEN
        IF NOT EXISTS (SELECT 1 FROM public.notifications n
                        WHERE n.user_id = r.helper_id AND n.job_id = r.id
                          AND n.title IN ('Still on for tomorrow?', 'Still on for today?', 'Confirm you''ll be there', 'Please confirm')
                          AND n.created_at > now() - interval '30 minutes') THEN
          INSERT INTO public.notifications (user_id, title, message, type, link, job_id)
          VALUES (r.helper_id, 'Confirm you''ll be there',
                  'Open "' || COALESCE(r.title, 'the job') || '" and tap Confirm so the person who posted it knows you''re coming.',
                  'job_update', '/jobs?job=' || r.id::text, r.id);
          v_reminded := v_reminded + 1;
        END IF;
      -- JOB-617: "Still on for tomorrow?" (sweep_dayof_confirm_reminders) is the first ask; these follow it up to the
      -- repost. The T-23h30m fallback keeps a Helpr that sweep skipped reminded.
      -- CHANGED (JOB-623): when each one goes is confirm_ask_is_due's answer. It was "3 hours since the last one",
      -- which sent asks at midnight and 3 AM; now the same number is spread over 7 AM to 9 PM Central.
      ELSIF (r.dayof_confirm_reminder_sent_at IS NOT NULL OR r.starts_at <= now() + interval '23 hours 30 minutes')
        AND public.confirm_ask_is_due(
              now(),
              (SELECT max(n.created_at) FROM public.notifications n
                WHERE n.user_id = r.helper_id AND n.job_id = r.id
                  AND n.title IN ('Still on for tomorrow?', 'Still on for today?', 'Confirm you''ll be there', 'Please confirm')),
              GREATEST(r.starts_at - interval '24 hours', r.accepted_at, r.helper_confirmed_at),
              v_due) THEN
        INSERT INTO public.notifications (user_id, title, message, type, link, job_id)
        VALUES (r.helper_id, 'Confirm you''ll be there',
                'Open "' || COALESCE(r.title, 'the job') || '" and tap Confirm by ' || v_by || ', or the job is reposted to other Helprs.',
                'job_update', '/jobs?job=' || r.id::text, r.id);
        v_reminded := v_reminded + 1;
      END IF;
    EXCEPTION WHEN OTHERS THEN
      PERFORM set_config('app.repost_unconfirmed', '0', true);
      PERFORM public.log_cron_defect(
        'sweep_confirm_reminders_and_repost', r.id::text, SQLERRM,
        jsonb_build_object('job_id', r.id));
      RAISE NOTICE 'sweep_confirm_reminders_and_repost: job % failed: %', r.id, SQLERRM;
    END;
  END LOOP;
  RETURN jsonb_build_object('reminded', v_reminded, 'reposted', v_reposted);
END;
$fn$;

REVOKE ALL ON FUNCTION public.sweep_confirm_reminders_and_repost() FROM PUBLIC, anon, authenticated;
