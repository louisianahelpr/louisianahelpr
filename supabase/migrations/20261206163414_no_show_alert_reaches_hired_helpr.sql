-- JOB-407 (Jobs deep audit 12-03, High): the "Has your Helpr arrived?" alert never reached a hired Helpr's poster.
--
-- sweep_no_show_alerts' one-Helpr loop took only jobs.status = 'accepted' 30 minutes to 6 hours after the start. But
-- auto_start_due_jobs (every 15 minutes) moves every accepted job whose Helpr accepted (helper_confirmed_at set) to
-- 'in_progress' at its start. So at +30 min a hired job was never 'accepted' and never alerted. Measured on prod
-- 12-03 by the auditor: the 5 one-Helpr alerts in 90 days all went to jobs whose Helpr never accepted
-- (helper_confirmed_at NULL); none of the 98 hired one-Helpr jobs that started got one. Those offerees were told
-- "Tap Start when you arrive" for a job they never took.
--
-- Now the loop takes 'accepted' OR 'in_progress', only with the Helpr's accept on file (helper_confirmed_at), no
-- arrival claim, no Done, no near miss in the last 12 h (report_helper_no_show refuses then: GUARD 0b), no open
-- set continue day, and never a crew (the crew loop below handles those). Both rows carry job_id. The poster's row
-- links /posts?job=<id> (their card, where No-show is) and adds "If they don't come, you can report a no-show now."
-- (report_helper_no_show opens at start + 30 min, the same moment). The Helpr's row links /jobs?job=<id> and names
-- the real button, I've arrived.
--
-- The crew loop is restated verbatim from 20261103214229. Replay-safe: CREATE OR REPLACE, same signature, grants
-- restated (service_role only). PGlite: src/test/pglite/q123NoShowAlertHiredHelpr.pglite.mjs
-- (NEW_MIGRATION=skip shows today's body red).

CREATE OR REPLACE FUNCTION public.sweep_no_show_alerts()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  rec RECORD;
  total_pushed integer := 0;
  v_member uuid;
BEGIN
  FOR rec IN
    SELECT
      j.id,
      j.title,
      j.customer_id,
      j.helper_id,
      j.start_time
    FROM public.jobs j
    WHERE j.no_show_alert_sent_at IS NULL
      -- JOB-407: auto_start_due_jobs moves every hired job to in_progress at its start, so at +30 min a hired job is
      -- never 'accepted'. Both states, the Helpr's accept on file, and no arrival or Done yet.
      AND j.status IN ('accepted', 'in_progress')
      AND j.is_group_job IS NOT TRUE
      AND j.helper_id IS NOT NULL
      AND j.helper_confirmed_at IS NOT NULL
      AND j.helper_arrived_at IS NULL
      AND j.helper_completed_at IS NULL
      -- A Helpr recorded near the job in the last 12 h may be at the real door of a wrong pin (VN-33(b)).
      AND (j.helper_arrival_near_miss_at IS NULL OR j.helper_arrival_near_miss_at < NOW() - INTERVAL '12 hours')
      -- A job with an open SET continue day is dated by that day, not its passed first date (owner bug 11-03).
      AND NOT EXISTS (SELECT 1 FROM public.job_continue_days d
                       WHERE d.job_id = j.id AND d.status = 'set' AND d.closed_at IS NULL)
      AND j.start_time IS NOT NULL
      AND j.date_needed IS NOT NULL
      -- Scheduled start was at least 30 min ago and at most 6 hours ago.
      -- The 6-hour cap stops the sweep from re-alerting on stale rows
      -- whose helpers genuinely abandoned them — those become an admin
      -- triage problem, not a notification spam loop.
      AND ((j.date_needed + j.start_time) AT TIME ZONE 'America/Chicago')
            BETWEEN NOW() - INTERVAL '6 hours' AND NOW() - INTERVAL '30 minutes'
    ORDER BY (j.date_needed + j.start_time)
    LIMIT 100
  LOOP
    BEGIN
      -- JOB-407: job_id on both rows; the poster lands on their own card, where No-show is, and is told it is open.
      -- An ownerless job (poster deleted) gets the Helpr's row only.
      IF rec.customer_id IS NOT NULL THEN
        INSERT INTO public.notifications (user_id, type, title, message, link, read, job_id)
        VALUES (
          rec.customer_id,
          'job_update',
          'Has your Helpr arrived?',
          format('"%s" was scheduled to start at %s. If your Helpr hasn''t arrived, message them from the job. If they don''t come, you can report a no-show now.', rec.title, to_char(rec.start_time, 'FMHH12:MI AM')),
          '/posts?job=' || rec.id::text,
          false,
          rec.id
        );
      END IF;
      INSERT INTO public.notifications (user_id, type, title, message, link, read, job_id)
      VALUES (
        rec.helper_id,
        'work_status',
        'Did you start this job?',
        format('"%s" was scheduled to start at %s. Tap I''ve arrived when you get there, or message the person who posted it if you''re delayed.', rec.title, to_char(rec.start_time, 'FMHH12:MI AM')),
        '/jobs?job=' || rec.id::text,
        false,
        rec.id
      );

      UPDATE public.jobs
      SET no_show_alert_sent_at = NOW()
      WHERE id = rec.id;

      total_pushed := total_pushed + CASE WHEN rec.customer_id IS NOT NULL THEN 2 ELSE 1 END;
    EXCEPTION WHEN OTHERS THEN
      PERFORM public.log_cron_defect(
        'sweep_no_show_alerts', rec.id::text, SQLERRM,
        jsonb_build_object('job_id', rec.id));
      RAISE NOTICE 'sweep_no_show_alerts: job % failed: %', rec.id, SQLERRM;
    END;
  END LOOP;
  -- Q728: a CREW (no lead, helper_id NULL). Each hired member who has not
  -- arrived is asked, and the poster is asked once, only while someone on the
  -- crew has not arrived. A crew is in_progress as soon as ONE member sets
  -- out, so both states are read here.
  FOR rec IN
    SELECT j.id, j.title, j.customer_id, j.start_time,
           (SELECT count(*) FROM public.group_job_helpers g
             WHERE g.job_id = j.id AND g.helper_id IS NOT NULL AND g.helper_arrived_at IS NULL)::int AS not_arrived
    FROM public.jobs j
    WHERE j.no_show_alert_sent_at IS NULL
      AND j.is_group_job IS TRUE
      AND j.status IN ('open', 'accepted', 'in_progress')
      AND j.start_time IS NOT NULL
      AND j.date_needed IS NOT NULL
      -- Owner bug 11-03: a crew job with an open SET continue day is not asked about its passed first day.
      AND NOT EXISTS (SELECT 1 FROM public.job_continue_days d
                       WHERE d.job_id = j.id AND d.status = 'set' AND d.closed_at IS NULL)
      AND ((j.date_needed + j.start_time) AT TIME ZONE 'America/Chicago')
            BETWEEN NOW() - INTERVAL '6 hours' AND NOW() - INTERVAL '30 minutes'
    ORDER BY (j.date_needed + j.start_time)
    LIMIT 100
  LOOP
    CONTINUE WHEN rec.not_arrived = 0;
    BEGIN
      IF rec.customer_id IS NOT NULL THEN
        INSERT INTO public.notifications (user_id, type, title, message, link, read, job_id)
        VALUES (rec.customer_id, 'job_update', 'Has your crew arrived?',
                format('"%s" was scheduled to start at %s and not everyone on the crew has checked in. If someone hasn''t arrived, message them from the job.', rec.title, to_char(rec.start_time, 'FMHH12:MI AM')),
                '/posts?job=' || rec.id::text, false, rec.id);
        total_pushed := total_pushed + 1;
      END IF;
      FOR v_member IN
        SELECT g.helper_id FROM public.group_job_helpers g
         WHERE g.job_id = rec.id AND g.helper_id IS NOT NULL AND g.helper_arrived_at IS NULL
      LOOP
        INSERT INTO public.notifications (user_id, type, title, message, link, read, job_id)
        VALUES (v_member, 'work_status', 'Did you start this job?',
                format('"%s" was scheduled to start at %s. Tap Start when you arrive, or message the person who posted it if you''re delayed.', rec.title, to_char(rec.start_time, 'FMHH12:MI AM')),
                '/jobs?job=' || rec.id::text, false, rec.id);
        total_pushed := total_pushed + 1;
      END LOOP;
      UPDATE public.jobs SET no_show_alert_sent_at = NOW() WHERE id = rec.id;
    EXCEPTION WHEN OTHERS THEN
      PERFORM public.log_cron_defect(
        'sweep_no_show_alerts', 'crew:' || rec.id::text, SQLERRM,
        jsonb_build_object('job_id', rec.id, 'crew', true));
      RAISE NOTICE 'sweep_no_show_alerts: crew job % failed: %', rec.id, SQLERRM;
    END;
  END LOOP;

  RETURN total_pushed;
EXCEPTION WHEN OTHERS THEN
  PERFORM public.log_cron_defect(
    'sweep_no_show_alerts', 'run', SQLERRM,
    jsonb_build_object('phase', 'scan', 'pushed_before_failure', total_pushed));
  RETURN total_pushed;
END;
$function$;

REVOKE ALL ON FUNCTION public.sweep_no_show_alerts() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sweep_no_show_alerts() TO service_role;
