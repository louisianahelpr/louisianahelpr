-- JOB-505 (owner decision 2026-12-22): a crew member can back out until 2 hours before the start.
-- One instant does three things: a confirmed member's back-out closes (helper_cancel_booking, 20261222200202), a short
-- crew is booked with the Helprs it has (here; it was about 15 minutes before the start), and "I'm on my way" opens
-- (rpc_group_member_on_the_way already opens at start minus 2 hours). Hiring for an open spot still runs until 15
-- minutes before the start (crew_spots_open, unchanged).

-- With no start time the day itself is the start (Central midnight), as helper_cancel_booking reads it.
CREATE OR REPLACE FUNCTION public.crew_backout_closes_at(p_date date, p_start time)
RETURNS timestamptz
LANGUAGE sql
IMMUTABLE
SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT ((p_date + COALESCE(p_start, '00:00'::time)) AT TIME ZONE 'America/Chicago') - interval '2 hours';
$function$;

REVOKE ALL ON FUNCTION public.crew_backout_closes_at(date, time) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.crew_backout_closes_at(date, time) TO service_role;

-- Restated from 20261209234500; changed lines are marked.
CREATE OR REPLACE FUNCTION public.start_underfilled_crews()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  rec     record;
  started integer := 0;
  v_hired integer;
  v_total integer;
BEGIN
  FOR rec IN
    SELECT j.id, j.customer_id, j.title, j.helpers_needed, j.date_needed, j.start_time
      FROM public.jobs j
     WHERE j.status = 'open'::job_status
       AND j.is_group_job IS TRUE
       AND public.job_payment_is_funded(j.payment_status)
       AND (
             -- CHANGED 20261222200201 (JOB-505): 2 hours before the start, the same instant a member's back-out closes and
             -- "I'm on my way" opens. Booked at 15 minutes, a short crew could not set out in time.
             public.crew_backout_closes_at(j.date_needed, j.start_time) <= now()
          OR (j.expires_at IS NOT NULL AND j.expires_at < now())
          OR (j.expires_at IS NULL AND j.date_needed < (now() AT TIME ZONE 'America/Chicago')::date)
       )
       AND EXISTS (SELECT 1 FROM public.group_job_helpers g
                    WHERE g.job_id = j.id AND g.helper_id IS NOT NULL AND g.helper_confirmed_at IS NOT NULL)
     FOR UPDATE OF j SKIP LOCKED
  LOOP
    BEGIN
      SELECT count(*) INTO v_hired
        FROM public.group_job_helpers g
       WHERE g.job_id = rec.id AND g.helper_id IS NOT NULL AND g.helper_confirmed_at IS NOT NULL;
      v_total := COALESCE(rec.helpers_needed, v_hired);

      UPDATE public.jobs
         SET status = 'accepted'::job_status
       WHERE id = rec.id
         AND status = 'open'::job_status;

      IF FOUND THEN
        started := started + 1;
        IF rec.customer_id IS NOT NULL THEN
          INSERT INTO public.notifications (user_id, job_id, title, message, type, link)
          VALUES (
            rec.customer_id, rec.id,
            'Your crew is starting',
            CASE WHEN now() < public.crew_backout_closes_at(rec.date_needed, rec.start_time) + interval '105 minutes'
              THEN format('"%s" starts soon with the %s of %s Helprs who accepted. You can still hire for an open spot until 15 minutes before the start. You only pay for the Helprs who work it. Most of an empty spot''s share comes back to your card after the job.',
                          rec.title, v_hired, v_total)
              ELSE format('"%s" is starting with the %s of %s Helprs who accepted. You only pay for the Helprs who work it. Most of an empty spot''s share comes back to your card after the job.',
                          rec.title, v_hired, v_total)
            END,
            'job_updates',
            '/posts?job=' || rec.id::text
          );
        END IF;

        -- JOB-505: every member who accepted their spot hears that it is going ahead, and that they can set out.
        INSERT INTO public.notifications (user_id, job_id, title, message, type, link)
        SELECT g.helper_id, rec.id,
               'Your crew job is going ahead',
               format('"%s" is going ahead with %s of %s Helprs. Your pay doesn''t change. Tap I''m on my way when you head out.',
                      rec.title, v_hired, v_total),
               'job_updates',
               '/jobs?job=' || rec.id::text
          FROM public.group_job_helpers g
         WHERE g.job_id = rec.id AND g.helper_id IS NOT NULL AND g.helper_confirmed_at IS NOT NULL;
      END IF;
    EXCEPTION WHEN OTHERS THEN
      PERFORM public.log_cron_defect(
        'start_underfilled_crews', rec.id::text, SQLERRM,
        jsonb_build_object('job_id', rec.id));
    END;
  END LOOP;
  RETURN started;
END;
$function$;

REVOKE ALL ON FUNCTION public.start_underfilled_crews() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.start_underfilled_crews() TO service_role;
