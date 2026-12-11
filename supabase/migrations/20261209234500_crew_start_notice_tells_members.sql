-- Fix queue 12-03, Q4-74 (Jobs deep audit 12-03, JOB-505 and JOB-511): the start of an under-filled crew.
--
-- JOB-505: start_underfilled_crews (20261006225402) books a short crew at its hire cutoff and tells ONLY the poster.
-- Each member who accepted their spot was told "You can head out once the job is booked" (crewAcceptCopy) and then
-- heard nothing: no notice that the crew is going ahead short, and no word that I'm on my way now works. Now every
-- member who accepted gets one notice in the same transaction as the booking.
-- Not changed here: WHEN the crew books (still the hire cutoff minus 15 minutes). The audit asked to book at the
-- 2-hour on-the-way window instead; a booked crew is a different cancellation state for the poster, so that move is
-- left for the owner (it was already folded with the hire-cutoff question, JOB-505 alsoFold).
--
-- JOB-511: the poster's notice said "the open spots' share is refunded to you once the job is done" while every other
-- crew surface says something else. It now ends with the ONE sentence the app uses (src/lib/crewMoneyCopy.ts
-- CREW_SHARE_BACK, word for word): "Most of an empty spot's share comes back to your card after the job." (No fee
-- name: owner 2026-10-25.)
--
-- Restated from the newest definition (20261006225402); the selection, the lock, the booking UPDATE, the defect log
-- and the grants are unchanged. The member notice reads group_job_helpers inside the per-crew block, so a failure
-- there rolls back that crew's booking with it and is logged like any other (log_cron_defect).
-- Server-only: no grant to anon/authenticated. Replay-safe: CREATE OR REPLACE; grants restated.
-- Proof: src/test/pglite/crewStartTellsMembers.pglite.mjs (--before red, after green, applied 3x).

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
    SELECT j.id, j.customer_id, j.title, j.helpers_needed
      FROM public.jobs j
     WHERE j.status = 'open'::job_status
       AND j.is_group_job IS TRUE
       AND public.job_payment_is_funded(j.payment_status)
       AND (
             public.job_offer_cutoff(j.date_needed, j.start_time) <= now() + interval '15 minutes'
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
            format('"%s" is starting with the %s of %s Helprs who accepted. You only pay for the Helprs who work it. Most of an empty spot''s share comes back to your card after the job.',
                   rec.title, v_hired, v_total),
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
