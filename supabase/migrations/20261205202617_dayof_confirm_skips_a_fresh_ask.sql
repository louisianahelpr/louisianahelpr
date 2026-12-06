-- Fix queue 1203 Q4-08, review of JOB-617 (deep audit 12-03). sweep_dayof_confirm_reminders restated from its newest
-- definition (20261203192005_confirm_reminders_say_the_deadline.sql) with one change in pass 1:
--
--   JOB-241 dropped the 24-hour grace, so a Helpr hired inside the 24-hour window now gets "Still on for tomorrow?".
--   JOB-617's fallback lets sweep_confirm_reminders_and_repost (minutes 3-59/5) send "Confirm you'll be there" to
--   that Helpr first, and this sweep (minutes 4, 19, 34, 49) then asked again a few minutes later. A job with no
--   start time had the same order (the fallback at 12:30 AM, this ask at 9:00 AM). Pass 1 now skips the Helpr's ask
--   when "Confirm you'll be there" or the poster's "Please confirm" nudge reached them in the last 3 hours, and still
--   stamps dayof_confirm_reminder_sent_at, so the Helpr hears the ask once. The poster's ask, pass 1c and pass 2 are
--   unchanged.
--
-- Also: the comment on cron 'expire-time-asks' in 20261203192005 now says :06, :16, ... (its schedule is 6-59/10).
-- MONEY: none. AUTHZ: none; the grants are restated as they were. Replay-safe: CREATE OR REPLACE.
-- Proof: src/test/pglite/confirmRemindersSayTheDeadline.pglite.mjs (late hire: one ask across a repost-sweep run and a
-- day-before run); guard src/test/fixQueue1203/q4-08.test.tsx.

CREATE OR REPLACE FUNCTION public.sweep_dayof_confirm_reminders()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  rec RECORD;
  total_pushed integer := 0;
  v_start timestamptz;
  v_member uuid;
  -- F477 (audit 11-10 W6): the job's day and time in the house style ("Wed, Nov 11 at 9:00 AM"), or the day alone when no time was set.
  v_when text;
  -- JOB-612: the confirm deadline as a clock time ("Thu 7:00 AM"): 2 hours before the start, job-day midnight when
  -- there is no start time (the repost sweep's own rule).
  v_by text;
  -- JOB-613: the Helpr's first name, never "your Helpr" when there is one.
  v_first text;
BEGIN
  -- Pass 1: window open — remind the unanswered parties.
  FOR rec IN
    SELECT j.id, j.title, j.customer_id, j.helper_id, j.date_needed, j.start_time,
           j.helper_confirmed_at, j.helper_dayof_confirmed_at, j.poster_confirmed_at,
           ((j.date_needed + COALESCE(j.start_time, '09:00'::time)) AT TIME ZONE 'America/Chicago') AS scheduled_start
    FROM public.jobs j
    WHERE j.dayof_confirm_reminder_sent_at IS NULL
      AND j.status = 'accepted'
      AND j.helper_id IS NOT NULL
      AND j.date_needed IS NOT NULL
      AND ((j.date_needed + COALESCE(j.start_time, '09:00'::time)) AT TIME ZONE 'America/Chicago')
            BETWEEN NOW() AND NOW() + INTERVAL '24 hours'
    ORDER BY (j.date_needed + j.start_time)
    LIMIT 100
  LOOP
    BEGIN
      v_start := rec.scheduled_start;
      v_when := CASE WHEN rec.start_time IS NULL THEN to_char(rec.date_needed, 'FMDy, FMMon FMDD')
                     ELSE public.continue_day_label(rec.date_needed, rec.start_time) END;
      v_by := to_char(((rec.date_needed + COALESCE(rec.start_time, '00:00'::time)) - interval '2 hours'), 'FMDy FMHH12:MI AM');
      SELECT NULLIF(split_part(COALESCE(public.member_display_name(p.full_name, NULL), ''), ' ', 1), '') INTO v_first
        FROM public.profiles p WHERE p.user_id = rec.helper_id;
      -- JOB-241: an accepted booking is reminded whenever it was accepted (accepting never counts as the day-of
      -- confirm, Q1570); an offer the Helpr has not accepted yet gets no "Still on for tomorrow?".
      -- JOB-617 (review): a Helpr hired inside the window (or on a job with no start time) can already have the
      -- 3-hourly "Confirm you'll be there", or the poster's "Please confirm" nudge, from the last 3 hours. Then this
      -- ask would say the same thing again minutes later, so it is skipped (the job is still stamped below).
      IF rec.helper_dayof_confirmed_at IS NULL AND rec.helper_confirmed_at IS NOT NULL
         AND NOT EXISTS (SELECT 1 FROM public.notifications n
                          WHERE n.user_id = rec.helper_id AND n.job_id = rec.id
                            AND n.title IN ('Confirm you''ll be there', 'Please confirm')
                            AND n.created_at > now() - interval '3 hours') THEN
        INSERT INTO public.notifications (user_id, type, title, message, link, read, job_id)
        VALUES (rec.helper_id, 'job_update', 'Still on for tomorrow?',
                format('"%s" starts %s. Tap to confirm you''ll be there by %s, or the job is reposted to other Helprs.', rec.title, v_when, v_by),
                '/jobs?job=' || rec.id::text, false, rec.id);
        total_pushed := total_pushed + 1;
      END IF;
      IF rec.poster_confirmed_at IS NULL THEN
        INSERT INTO public.notifications (user_id, type, title, message, link, read, job_id)
        VALUES (rec.customer_id, 'job_update', 'Still on for tomorrow?',
                format('"%s" starts %s. Tap to confirm it''s still on so %s knows it''s a go.', rec.title, v_when, COALESCE(v_first, 'your Helpr')),
                '/posts?job=' || rec.id::text, false, rec.id);
        total_pushed := total_pushed + 1;
      END IF;
      UPDATE public.jobs SET dayof_confirm_reminder_sent_at = NOW() WHERE id = rec.id;
    EXCEPTION WHEN OTHERS THEN
      PERFORM public.log_cron_defect(
        'sweep_dayof_confirm_reminders', format('p1:%s', rec.id), SQLERRM,
        jsonb_build_object('pass', 1, 'job_id', rec.id));
      RAISE NOTICE 'sweep_dayof_confirm_reminders p1: job % failed: %', rec.id, SQLERRM;
    END;
  END LOOP;

  -- Pass 1c (Q728): a CREW. No lead (Q407), so the single pass above never
  -- matches it (helper_id IS NULL): every hired member who has not confirmed
  -- for the day is reminded on their own roster row, and the poster once.
  -- Same window, same grace (a member hired inside the window is not
  -- reminded), same one-per-job stamp. A crew still staffing ('open' with
  -- members) is booked for the members already hired.
  FOR rec IN
    SELECT j.id, j.title, j.customer_id, j.poster_confirmed_at, j.date_needed, j.start_time,
           ((j.date_needed + COALESCE(j.start_time, '09:00'::time)) AT TIME ZONE 'America/Chicago') AS scheduled_start
    FROM public.jobs j
    WHERE j.dayof_confirm_reminder_sent_at IS NULL
      AND j.is_group_job IS TRUE
      AND j.status IN ('open', 'accepted')
      AND j.date_needed IS NOT NULL
      AND EXISTS (SELECT 1 FROM public.group_job_helpers g WHERE g.job_id = j.id AND g.helper_id IS NOT NULL)
      AND ((j.date_needed + COALESCE(j.start_time, '09:00'::time)) AT TIME ZONE 'America/Chicago')
            BETWEEN NOW() AND NOW() + INTERVAL '24 hours'
    ORDER BY (j.date_needed + j.start_time)
    LIMIT 100
  LOOP
    BEGIN
      v_start := rec.scheduled_start;
      v_when := CASE WHEN rec.start_time IS NULL THEN to_char(rec.date_needed, 'FMDy, FMMon FMDD')
                     ELSE public.continue_day_label(rec.date_needed, rec.start_time) END;
      FOR v_member IN
        SELECT g.helper_id FROM public.group_job_helpers g
         WHERE g.job_id = rec.id AND g.helper_id IS NOT NULL
           AND g.helper_dayof_confirmed_at IS NULL
           AND (g.helper_confirmed_at IS NULL OR v_start - g.helper_confirmed_at > INTERVAL '24 hours')
      LOOP
        -- JOB-605: a heads-up, not an ask (a crew owes no day-of confirm, A3-51).
        INSERT INTO public.notifications (user_id, type, title, message, link, read, job_id)
        VALUES (v_member, 'job_update', 'Your crew job is tomorrow',
                format('"%s" starts %s. Nothing to confirm. Just tap I''m on my way when you leave.', rec.title, v_when),
                '/jobs?job=' || rec.id::text, false, rec.id);
        total_pushed := total_pushed + 1;
      END LOOP;
      IF rec.poster_confirmed_at IS NULL AND rec.customer_id IS NOT NULL THEN
        INSERT INTO public.notifications (user_id, type, title, message, link, read, job_id)
        VALUES (rec.customer_id, 'job_update', 'Your crew comes tomorrow',
                format('"%s" starts %s. You''ll see each Helpr on the job as they head out and arrive.', rec.title, v_when),
                '/posts?job=' || rec.id::text, false, rec.id);
        total_pushed := total_pushed + 1;
      END IF;
      UPDATE public.jobs SET dayof_confirm_reminder_sent_at = NOW() WHERE id = rec.id;
    EXCEPTION WHEN OTHERS THEN
      PERFORM public.log_cron_defect(
        'sweep_dayof_confirm_reminders', format('p1c:%s', rec.id), SQLERRM,
        jsonb_build_object('pass', '1c', 'job_id', rec.id));
      RAISE NOTICE 'sweep_dayof_confirm_reminders p1c: job % failed: %', rec.id, SQLERRM;
    END;
  END LOOP;

  -- Pass 2: T-12h and the helper still hasn't answered — alert the poster.
  -- JOB-241: any accepted booking (no 24-hour grace). JOB-616: a job with no start time is measured from job-day
  -- midnight (its repost is at 10 PM the night before), not a made-up 9:00 AM.
  FOR rec IN
    SELECT j.id, j.title, j.customer_id, j.helper_id, j.date_needed, j.start_time
    FROM public.jobs j
    WHERE j.dayof_unanswered_poster_alert_sent_at IS NULL
      AND j.status = 'accepted'
      AND j.helper_id IS NOT NULL
      AND j.date_needed IS NOT NULL
      AND j.helper_dayof_confirmed_at IS NULL
      AND j.helper_confirmed_at IS NOT NULL
      AND ((j.date_needed + COALESCE(j.start_time, '00:00'::time)) AT TIME ZONE 'America/Chicago')
            BETWEEN NOW() AND NOW() + INTERVAL '12 hours'
    ORDER BY (j.date_needed + j.start_time)
    LIMIT 100
  LOOP
    BEGIN
      v_by := to_char(((rec.date_needed + COALESCE(rec.start_time, '00:00'::time)) - interval '2 hours'), 'FMDy FMHH12:MI AM');
      SELECT NULLIF(split_part(COALESCE(public.member_display_name(p.full_name, NULL), ''), ' ', 1), '') INTO v_first
        FROM public.profiles p WHERE p.user_id = rec.helper_id;
      v_first := COALESCE(v_first, 'your Helpr');
      -- JOB-613: names the Helpr and the deadline, and says the app reposts (there is no "backup" to line up, and
      -- cancelling inside 24 hours can cost a fee the poster never needed to pay).
      INSERT INTO public.notifications (user_id, type, title, message, link, read, job_id)
      VALUES (rec.customer_id, 'warning', 'Your Helpr hasn''t confirmed yet',
              CASE WHEN rec.start_time IS NULL
                THEN format('"%s" is tomorrow (any time) and %s hasn''t confirmed yet. Message %s from the job. If %s doesn''t confirm by %s, we''ll repost your job so other Helprs can apply. No need to cancel.',
                            rec.title, v_first, v_first, v_first, v_by)
                ELSE format('"%s" starts %s and %s hasn''t confirmed yet. Message %s from the job. If %s doesn''t confirm by %s, we''ll repost your job so other Helprs can apply. No need to cancel.',
                            rec.title, public.continue_day_label(rec.date_needed, rec.start_time), v_first, v_first, v_first, v_by)
              END,
              '/posts?job=' || rec.id::text, false, rec.id);
      UPDATE public.jobs SET dayof_unanswered_poster_alert_sent_at = NOW() WHERE id = rec.id;
      total_pushed := total_pushed + 1;
    EXCEPTION WHEN OTHERS THEN
      PERFORM public.log_cron_defect(
        'sweep_dayof_confirm_reminders', format('p2:%s', rec.id), SQLERRM,
        jsonb_build_object('pass', 2, 'job_id', rec.id));
      RAISE NOTICE 'sweep_dayof_confirm_reminders p2: job % failed: %', rec.id, SQLERRM;
    END;
  END LOOP;

  -- Pass 2c (Q728) is gone (JOB-605): it told every crew poster "not everyone on the crew has confirmed" at T-12h,
  -- but a crew has no day-of confirm to give, so it was a false alarm on every crew.

  RETURN total_pushed;
EXCEPTION WHEN OTHERS THEN
  PERFORM public.log_cron_defect(
    'sweep_dayof_confirm_reminders', 'run', SQLERRM,
    jsonb_build_object('phase', 'scan', 'pushed_before_failure', total_pushed));
  RETURN total_pushed;
END;
$function$;

REVOKE ALL ON FUNCTION public.sweep_dayof_confirm_reminders() FROM PUBLIC, anon, authenticated;
