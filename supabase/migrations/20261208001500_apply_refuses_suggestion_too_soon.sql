-- JOB-135 (Jobs deep audit 12-03, fix queue Q4-06): a Helpr could suggest a time that had already passed
-- today, or one under 2 hours away. apply_to_job_with_time (20261023134752) checked only that the DAY was
-- from today to 90 days out, so the suggestion was stored. At hire, accept_application_at_suggested_time
-- refuses any suggested start under 2 hours away (suggestion_too_soon), the plain hire is refused by
-- trg_applications_hire_agrees_to_suggestion (suggested_time_not_agreed), and the Helpr has no way to change
-- the suggestion. The application could never be accepted.
--
-- THE CHANGE: apply_to_job_with_time refuses the same thing the hire refuses, at apply time, with the same
-- code (suggestion_too_soon): the suggested start (the suggested time, else the job's own start time, else
-- 23:59, exactly as accept_application_at_suggested_time reads it) in America/Chicago must be at least
-- 2 hours from now. Everything else is the 20261023134752 body unchanged (newest definition restated).
-- The apply sheet already stops this before Apply (suggestionProblem.ts, min on the time input); this is
-- the server holding the line for any client.
--
-- REPLAY-SAFETY: CREATE OR REPLACE with the same signature and return type; grants restated.

CREATE OR REPLACE FUNCTION public.apply_to_job_with_time(p_job_id uuid, p_message text, p_suggested_date date, p_suggested_time time without time zone)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_app_id uuid;
  v_job record;
  v_today date := (now() AT TIME ZONE 'America/Chicago')::date;
BEGIN
  IF p_suggested_date IS NULL AND p_suggested_time IS NOT NULL THEN
    RAISE EXCEPTION 'suggestion_date_invalid' USING ERRCODE = '22023', HINT = 'Pick a day for the time you suggest.';
  END IF;

  -- Every apply check, unchanged, first (it takes the helper's advisory lock, then the job FOR SHARE, in
  -- its own order); a refusal below rolls its insert back with it.
  v_app_id := public.apply_to_job(p_job_id, p_message);

  IF p_suggested_date IS NOT NULL THEN
    -- Already held FOR SHARE by apply_to_job in this transaction: no new lock order.
    SELECT j.date_needed, j.start_time, j.is_group_job, j.parent_job_id, j.is_recurring, j.recurrence_days, j.pricing_mode
      INTO v_job
      FROM public.jobs j WHERE j.id = p_job_id
      FOR SHARE;
    IF COALESCE(v_job.is_group_job, false) OR v_job.parent_job_id IS NOT NULL
       OR COALESCE(v_job.is_recurring, false) OR v_job.recurrence_days IS NOT NULL OR v_job.pricing_mode = 'quotes' THEN
      RAISE EXCEPTION 'suggestion_not_allowed' USING ERRCODE = '22023',
        HINT = 'This job keeps one time for everyone, so a different time can''t be suggested.';
    END IF;
    IF p_suggested_date < v_today OR p_suggested_date > v_today + 90 THEN
      RAISE EXCEPTION 'suggestion_date_invalid' USING ERRCODE = '22023',
        HINT = 'Pick a day from today to 90 days out.';
    END IF;
    IF p_suggested_date = v_job.date_needed
       AND COALESCE(p_suggested_time, v_job.start_time) IS NOT DISTINCT FROM v_job.start_time THEN
      RAISE EXCEPTION 'suggestion_same_as_job' USING ERRCODE = '22023',
        HINT = 'That is the job''s own day and time. Choose "Yes, that works" instead.';
    END IF;
    -- JOB-135: the hire's own floor (accept_application_at_suggested_time), read the same way, so a
    -- suggestion that could never be hired is never stored.
    IF ((p_suggested_date + COALESCE(p_suggested_time, v_job.start_time, '23:59'::time)) AT TIME ZONE 'America/Chicago') < now() + interval '2 hours' THEN
      RAISE EXCEPTION 'suggestion_too_soon' USING ERRCODE = '22023',
        HINT = 'Pick a time at least 2 hours from now.';
    END IF;
  END IF;

  IF p_suggested_date IS NOT NULL THEN
    UPDATE public.applications
       SET suggested_date = p_suggested_date,
           suggested_start_time = p_suggested_time
     WHERE id = v_app_id;
  END IF;

  RETURN v_app_id;
END;
$function$;
REVOKE ALL ON FUNCTION public.apply_to_job_with_time(uuid, text, date, time without time zone) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.apply_to_job_with_time(uuid, text, date, time without time zone) TO authenticated, service_role;
