-- JOB-053 (deep audit 12-03, review of Q4-16): moving an open job's start must give 2 hours' notice, same as
-- posting it.
--
-- refuse_short_notice_job (20261008190546, newest 20261104073000) runs BEFORE INSERT only. Edit job now refuses a
-- moved start under 2 hours away in the client, but any other writer (an old app build, a direct PostgREST call)
-- could still move an open, unbooked job to a start that has already passed or is minutes away, and everyone who
-- applied got the "changed the date and time" notice for a job nobody can do.
--
-- This adds a BEFORE UPDATE OF date_needed, start_time, date_window_end trigger with the insert rule:
--   * judged only for a signed-in writer (NOT is_server_context()), on an open job no Helpr holds
--     (status = 'open' AND helper_id IS NULL), when the schedule really moved;
--   * a series visit (parent_job_id) and a job posted by an is_seed test account are not judged, as on insert;
--   * the start is COALESCE(date_window_end, date_needed) + COALESCE(start_time, 11:59 PM) in America/Chicago;
--   * under 2 hours away -> job_start_too_soon (22023), the code Post a job and Edit job already turn into words.
-- A booked job's schedule moves through request_job_schedule_change, which has its own lead-time rule.
--
-- New function, nothing restated. It returns trigger (not a boolean helper), so no NULL-arg guard applies.
-- Replay-safe: CREATE OR REPLACE, DROP TRIGGER IF EXISTS.
-- Proof: src/test/pglite/openJobMoveNeedsTwoHours.pglite.mjs (red with NEW_MIGRATION=skip).

CREATE OR REPLACE FUNCTION public.refuse_short_notice_job_move()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $fn$
DECLARE
  v_start timestamptz;
BEGIN
  IF NEW.date_needed IS NOT DISTINCT FROM OLD.date_needed
     AND NEW.start_time IS NOT DISTINCT FROM OLD.start_time
     AND NEW.date_window_end IS NOT DISTINCT FROM OLD.date_window_end THEN
    RETURN NEW;
  END IF;
  IF NEW.date_needed IS NULL OR NEW.parent_job_id IS NOT NULL THEN
    RETURN NEW;
  END IF;
  IF NEW.status IS DISTINCT FROM 'open' OR NEW.helper_id IS NOT NULL THEN
    RETURN NEW;
  END IF;
  IF public.is_server_context() THEN
    RETURN NEW;
  END IF;
  IF EXISTS (SELECT 1 FROM public.profiles p WHERE p.user_id = NEW.customer_id AND p.is_seed) THEN
    RETURN NEW;
  END IF;
  v_start := (COALESCE(NEW.date_window_end, NEW.date_needed) + COALESCE(NEW.start_time, '23:59'::time)) AT TIME ZONE 'America/Chicago';
  IF v_start < now() + interval '2 hours' THEN
    RAISE EXCEPTION 'job_start_too_soon' USING ERRCODE = '22023',
      HINT = 'A job needs at least 2 hours'' notice.';
  END IF;
  RETURN NEW;
END;
$fn$;

REVOKE ALL ON FUNCTION public.refuse_short_notice_job_move() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_jobs_short_notice_move ON public.jobs;
CREATE TRIGGER trg_jobs_short_notice_move
  BEFORE UPDATE OF date_needed, start_time, date_window_end ON public.jobs
  FOR EACH ROW EXECUTE FUNCTION public.refuse_short_notice_job_move();
