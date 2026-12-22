-- JOB-276 (Jobs deep audit 12-03): "Arrival confirmed" (to the Helpr) and "<Name> started work" (to the poster) were
-- sent by the browser after its own write. A closed app or a dropped connection between the two left the step saved
-- and the other person never told. Both now come from the database, in the same transaction as the step, the way
-- "Work confirmed" already does (20261217110130). The client sends are gone (src/lib/posterArrival.ts,
-- src/components/statusUpdate.ts); an older app build that still asks create-notification is answered "already_sent".
--
-- The words, type and link are the arrival_confirmed / work_started templates'
-- (supabase/functions/_shared/notification-templates.ts), the sender named by first name only.
--
-- work started is written only when nothing else says it:
--   - jobs.status is already in_progress (accepted -> in_progress is notify_poster_on_status_change's);
--   - no SET continue day (continue_day_check_in says "started working again").
--
-- REPLAY-SAFETY: CREATE OR REPLACE + DROP TRIGGER IF EXISTS; reads only objects that exist before this file.

CREATE OR REPLACE FUNCTION public.notify_helper_arrival_confirmed()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $fn$
DECLARE
  v_poster text;
  v_started boolean;
BEGIN
  IF NEW.helper_id IS NULL OR OLD.poster_confirmed_arrival_at IS NOT NULL OR NEW.poster_confirmed_arrival_at IS NULL THEN
    RETURN NEW;
  END IF;
  v_poster := COALESCE(
    NULLIF(split_part(public.member_display_name((SELECT pr.full_name FROM public.profiles pr WHERE pr.user_id = NEW.customer_id), NULL), ' ', 1), ''),
    'The person who posted this job');
  -- FTU-1746: a Helpr who already started is asked only for Mark it done.
  v_started := EXISTS (SELECT 1 FROM public.job_tracking t
                        WHERE t.job_id = NEW.id AND t.helper_id = NEW.helper_id AND t.status IN ('working', 'done'));
  INSERT INTO public.notifications (user_id, title, message, type, link, job_id)
  VALUES (
    NEW.helper_id,
    'Arrival confirmed',
    v_poster || ' confirmed you''ve arrived for "' || COALESCE(NULLIF(btrim(NEW.title), ''), 'your job') || '". '
      || CASE WHEN v_started THEN 'Next: mark it done when you finish.'
              ELSE 'Next: start the work, and mark it done when you finish.' END,
    'success',
    '/jobs/' || NEW.id::text,
    NEW.id
  );
  RETURN NEW;
END;
$fn$;
REVOKE ALL ON FUNCTION public.notify_helper_arrival_confirmed() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_jobs_notify_arrival_confirmed ON public.jobs;
CREATE TRIGGER trg_jobs_notify_arrival_confirmed
  AFTER UPDATE OF poster_confirmed_arrival_at ON public.jobs
  FOR EACH ROW
  WHEN (OLD.poster_confirmed_arrival_at IS NULL AND NEW.poster_confirmed_arrival_at IS NOT NULL AND NEW.helper_id IS NOT NULL)
  EXECUTE FUNCTION public.notify_helper_arrival_confirmed();

CREATE OR REPLACE FUNCTION public.notify_poster_work_started()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $fn$
DECLARE
  v_job record;
  v_name text;
BEGIN
  IF NEW.status IS DISTINCT FROM 'working' THEN
    RETURN NULL;
  END IF;
  IF TG_OP = 'UPDATE' AND NEW.status IS NOT DISTINCT FROM OLD.status THEN
    RETURN NULL;
  END IF;
  IF EXISTS (SELECT 1 FROM public.job_continue_days c WHERE c.job_id = NEW.job_id AND c.status = 'set') THEN
    RETURN NULL;
  END IF;
  -- FOR SHARE (race class): the job's people and status are read under the lock the tracker's arrival gate takes.
  SELECT j.id, j.title, j.customer_id, j.helper_id, j.status::text AS status INTO v_job
    FROM public.jobs j WHERE j.id = NEW.job_id FOR SHARE;
  IF v_job.id IS NULL OR v_job.customer_id IS NULL OR v_job.status IS DISTINCT FROM 'in_progress'
     OR v_job.helper_id IS DISTINCT FROM NEW.helper_id THEN
    RETURN NULL;
  END IF;
  v_name := COALESCE(
    NULLIF(split_part(public.member_display_name((SELECT pr.full_name FROM public.profiles pr WHERE pr.user_id = NEW.helper_id), NULL), ' ', 1), ''),
    'Your Helpr');
  INSERT INTO public.notifications (user_id, title, message, type, link, job_id)
  VALUES (
    v_job.customer_id,
    v_name || ' started work',
    v_name || ' started work on "' || COALESCE(NULLIF(btrim(v_job.title), ''), 'your job')
      || '". Next: when they mark it done, check the work and tap Approve and release.',
    'info',
    '/jobs/' || v_job.id::text,
    v_job.id
  );
  RETURN NULL;
END;
$fn$;
REVOKE ALL ON FUNCTION public.notify_poster_work_started() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_job_tracking_notify_work_started ON public.job_tracking;
CREATE TRIGGER trg_job_tracking_notify_work_started
  AFTER INSERT OR UPDATE OF status ON public.job_tracking
  FOR EACH ROW
  WHEN (NEW.status = 'working')
  EXECUTE FUNCTION public.notify_poster_work_started();
