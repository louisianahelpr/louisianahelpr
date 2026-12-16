-- JOB-246 (Jobs deep audit 12-03): sweep_job_start_reminders, restated from its effective definition
-- (20260927012241_group_crew_reminders_and_counts.sql; prod md5 40cc8b3e matched per the audit). Changes, solo half only:
--  * the poster's copy says "Your Helpr" (it read "Your helpr");
--  * the Helpr's "Head out" row is skipped once they tapped On my way or arrived (the poster's row still goes);
--  * a job whose Helpr never confirmed (helper_confirmed_at NULL) is not reminded: helper_mark_on_the_way refuses
--    them (helper_not_confirmed), so "Head out" asked for a step they cannot take.
-- Links unchanged: the job page '/jobs/<id>' (audit 11-01 JA-58), and job_id is filled from the link by
-- trg_notifications_fill_job_id. The crew half is unchanged.
-- REPLAY-SAFETY: CREATE OR REPLACE; every column and function it reads exists before this file.

CREATE OR REPLACE FUNCTION public.sweep_job_start_reminders()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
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
      ((j.date_needed + j.start_time) AT TIME ZONE 'America/Chicago') AS scheduled_start,
      (j.helper_on_the_way_at IS NOT NULL OR j.helper_arrived_at IS NOT NULL) AS helper_left
    FROM public.jobs j
    WHERE j.start_reminder_sent_at IS NULL
      AND j.status = 'accepted'
      AND j.helper_id IS NOT NULL
      -- CHANGED 20261216234500 (JOB-246): an offered Helpr who never confirmed is not told to head out.
      AND j.helper_confirmed_at IS NOT NULL
      AND j.start_time IS NOT NULL
      AND j.date_needed IS NOT NULL
      AND ((j.date_needed + j.start_time) AT TIME ZONE 'America/Chicago')
            BETWEEN NOW() AND NOW() + INTERVAL '35 minutes'
    ORDER BY (j.date_needed + j.start_time)
    LIMIT 100
  LOOP
    BEGIN
      -- CHANGED 20261216234500 (JOB-246): "Your Helpr" (capital H, the app's word). The link stays the job page
      -- (audit 11-01 JA-58: a notice opens the job, not a list).
      INSERT INTO public.notifications (user_id, type, title, message, link, read)
      VALUES (
          rec.customer_id,
          'job_update',
          'Starting soon',
          format('"%s" starts in about 30 minutes. Your Helpr should be on the way.', rec.title),
          format('/jobs/%s', rec.id),
          false
        );
      total_pushed := total_pushed + 1;

      -- CHANGED 20261216234500 (JOB-246): a Helpr who already tapped On my way (or arrived) is not told to head out.
      IF NOT rec.helper_left THEN
        INSERT INTO public.notifications (user_id, type, title, message, link, read)
        VALUES (
            rec.helper_id,
            'job_update',
            'Starting soon',
            format('"%s" starts in about 30 minutes. Head out so you arrive on time.', rec.title),
            format('/jobs/%s', rec.id),
            false
          );
        total_pushed := total_pushed + 1;
      END IF;

      UPDATE public.jobs
      SET start_reminder_sent_at = NOW()
      WHERE id = rec.id;
    EXCEPTION WHEN OTHERS THEN
      PERFORM public.log_cron_defect(
        'sweep_job_start_reminders', rec.id::text, SQLERRM,
        jsonb_build_object('job_id', rec.id));
      RAISE NOTICE 'sweep_job_start_reminders: job % failed: %', rec.id, SQLERRM;
    END;
  END LOOP;
  -- Q728: a CREW (no lead, helper_id NULL): the poster and every hired member.
  FOR rec IN
    SELECT j.id, j.title, j.customer_id
    FROM public.jobs j
    WHERE j.start_reminder_sent_at IS NULL
      AND j.is_group_job IS TRUE
      AND j.status IN ('open', 'accepted')
      AND j.start_time IS NOT NULL
      AND j.date_needed IS NOT NULL
      AND EXISTS (SELECT 1 FROM public.group_job_helpers g WHERE g.job_id = j.id AND g.helper_id IS NOT NULL)
      AND ((j.date_needed + j.start_time) AT TIME ZONE 'America/Chicago')
            BETWEEN NOW() AND NOW() + INTERVAL '35 minutes'
    ORDER BY (j.date_needed + j.start_time)
    LIMIT 100
  LOOP
    BEGIN
      IF rec.customer_id IS NOT NULL THEN
        INSERT INTO public.notifications (user_id, type, title, message, link, read, job_id)
        VALUES (rec.customer_id, 'job_update', 'Starting soon',
                format('"%s" starts in about 30 minutes. Your crew should be on the way.', rec.title),
                '/posts?job=' || rec.id::text, false, rec.id);
        total_pushed := total_pushed + 1;
      END IF;
      FOR v_member IN
        SELECT g.helper_id FROM public.group_job_helpers g WHERE g.job_id = rec.id AND g.helper_id IS NOT NULL
      LOOP
        INSERT INTO public.notifications (user_id, type, title, message, link, read, job_id)
        VALUES (v_member, 'job_update', 'Starting soon',
                format('"%s" starts in about 30 minutes. Head out so you arrive on time.', rec.title),
                '/jobs?job=' || rec.id::text, false, rec.id);
        total_pushed := total_pushed + 1;
      END LOOP;
      UPDATE public.jobs SET start_reminder_sent_at = NOW() WHERE id = rec.id;
    EXCEPTION WHEN OTHERS THEN
      PERFORM public.log_cron_defect(
        'sweep_job_start_reminders', 'crew:' || rec.id::text, SQLERRM,
        jsonb_build_object('job_id', rec.id, 'crew', true));
      RAISE NOTICE 'sweep_job_start_reminders: crew job % failed: %', rec.id, SQLERRM;
    END;
  END LOOP;

  RETURN total_pushed;
EXCEPTION WHEN OTHERS THEN
  PERFORM public.log_cron_defect(
    'sweep_job_start_reminders', 'run', SQLERRM,
    jsonb_build_object('phase', 'scan', 'pushed_before_failure', total_pushed));
  RETURN total_pushed;
END;
$$;
REVOKE ALL ON FUNCTION public.sweep_job_start_reminders() FROM PUBLIC, anon, authenticated;
