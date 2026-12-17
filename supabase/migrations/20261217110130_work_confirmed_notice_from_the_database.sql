-- JOB-229 (Jobs deep audit 12-03): the poster's "Confirm they're working" wrote jobs.poster_confirmed_working_at from
-- the browser, then the browser asked create-notification to tell the Helpr ('work_confirmed'). A closed tab or a
-- dropped connection between the two left the stamp written and the Helpr never told: the same defect the no-show
-- notice had (Jobs audit 11-08 #7, moved into its RPC). The notice now comes from the database, in the same
-- transaction as the stamp, and the client call is gone (useLifecycleHandlers.confirmWorking).
--
-- Fires once: only when the stamp goes from NULL to a value on a job with a Helpr. The words are the
-- work_confirmed template's (supabase/functions/_shared/notification-templates.ts), the poster named by first name
-- only (member_display_name, first word), the link the job page, as the template's.
--
-- REPLAY-SAFETY: CREATE OR REPLACE + DROP TRIGGER IF EXISTS; reads only objects that exist before this file.

CREATE OR REPLACE FUNCTION public.notify_helper_work_confirmed()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $fn$
DECLARE
  v_poster text;
BEGIN
  IF NEW.helper_id IS NULL OR OLD.poster_confirmed_working_at IS NOT NULL OR NEW.poster_confirmed_working_at IS NULL THEN
    RETURN NEW;
  END IF;
  v_poster := COALESCE(
    NULLIF(split_part(public.member_display_name((SELECT pr.full_name FROM public.profiles pr WHERE pr.user_id = NEW.customer_id), NULL), ' ', 1), ''),
    'The person who posted this job');
  INSERT INTO public.notifications (user_id, title, message, type, link, job_id)
  VALUES (
    NEW.helper_id,
    'Work confirmed',
    v_poster || ' confirmed you''re working on "' || COALESCE(NULLIF(btrim(NEW.title), ''), 'your job') || '". Next: mark it done when you finish.',
    'success',
    '/jobs/' || NEW.id::text,
    NEW.id
  );
  RETURN NEW;
END;
$fn$;
REVOKE ALL ON FUNCTION public.notify_helper_work_confirmed() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_jobs_notify_work_confirmed ON public.jobs;
CREATE TRIGGER trg_jobs_notify_work_confirmed
  AFTER UPDATE OF poster_confirmed_working_at ON public.jobs
  FOR EACH ROW
  WHEN (OLD.poster_confirmed_working_at IS NULL AND NEW.poster_confirmed_working_at IS NOT NULL AND NEW.helper_id IS NOT NULL)
  EXECUTE FUNCTION public.notify_helper_work_confirmed();
