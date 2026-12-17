-- JOB-250 (Jobs deep audit 12-03): the day-before ask was always titled "Still on for tomorrow?", also for a job
-- that is today (booked the same day, re-hired after a repost, moved), under a body naming today.
--   sweep_dayof_confirm_reminders       restated from 20261205202617_dayof_confirm_skips_a_fresh_ask.sql: the title
--                                       is "Still on for today?" when date_needed is today in Louisiana (pass 1).
--   sweep_confirm_reminders_and_repost  restated from 20261216002531_confirm_repost_late_hires_combined.sql: its
--                                       two 3-hour dedupes count the new title too.
--   job_reminder_types                  a row for the new title, so job_reminder_kind recognises it (always on,
--                                       like dayof_confirm: the same pushes, texts and email as before).
-- REPLAY-SAFETY: CREATE OR REPLACE; the INSERT is ON CONFLICT DO NOTHING.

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
  v_title text;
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
      -- CHANGED 20261217110330 (JOB-250): a job that is TODAY in Louisiana (a same-day booking, a re-hire after a repost,
      -- a move) is asked "Still on for today?"; the body names the day either way.
      v_title := CASE WHEN rec.date_needed = (now() AT TIME ZONE 'America/Chicago')::date
                      THEN 'Still on for today?' ELSE 'Still on for tomorrow?' END;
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
        VALUES (rec.helper_id, 'job_update', v_title,
                format('"%s" starts %s. Tap to confirm you''ll be there by %s, or the job is reposted to other Helprs.', rec.title, v_when, v_by),
                '/jobs?job=' || rec.id::text, false, rec.id);
        total_pushed := total_pushed + 1;
      END IF;
      IF rec.poster_confirmed_at IS NULL THEN
        INSERT INTO public.notifications (user_id, type, title, message, link, read, job_id)
        VALUES (rec.customer_id, 'job_update', v_title,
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
      -- JOB-617: "Still on for tomorrow?" (sweep_dayof_confirm_reminders) is the first ask; this one follows every
      -- 3 hours after it. The T-23h30m fallback keeps a Helpr that sweep skipped reminded.
      ELSIF (r.dayof_confirm_reminder_sent_at IS NOT NULL OR r.starts_at <= now() + interval '23 hours 30 minutes')
        AND NOT EXISTS (SELECT 1 FROM public.notifications n
                         WHERE n.user_id = r.helper_id AND n.job_id = r.id
                           AND n.title IN ('Still on for tomorrow?', 'Still on for today?', 'Confirm you''ll be there', 'Please confirm')
                           AND n.created_at > now() - interval '3 hours') THEN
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

INSERT INTO public.job_reminder_types AS t (kind, label, description, always_on, pref_column, match_type, match_title, match_message_like, sort_order) VALUES
  ('dayof_confirm_today', 'Still on for today?', 'The morning of a job booked for today, so you can confirm you''ll be there.', true, NULL, 'job_update', 'Still on for today?', NULL, 10)
ON CONFLICT (kind) DO NOTHING;
