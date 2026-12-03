-- Fix queue 1203 Q4-08 review (JOB-612, last step): helper_mark_on_the_way's refusal hint for a Helpr who has not
-- confirmed the day before names the button as the card shows it, "Confirm you'll be at the job" (cl.h.confirm_day),
-- not the Title Case "Confirm You'll Be at the Job". Restated from its NEWEST definition
-- (20261103043002_job_offers_arrival_continue_day_not_found_is_404.sql); only that HINT changes.
-- MONEY: none. AUTHZ: unchanged (same SECURITY DEFINER, search_path and grants). Replay-safe: CREATE OR REPLACE.
-- Proof: src/test/pglite/onTheWayHintNamesTheButton.pglite.mjs; guard src/test/fixQueue1203/q4-08.test.tsx.

CREATE OR REPLACE FUNCTION public.helper_mark_on_the_way(p_job_id uuid, p_lat double precision DEFAULT NULL::double precision, p_lng double precision DEFAULT NULL::double precision)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_job public.jobs;
  v_now timestamptz := now();
  v_tracking_id uuid;
  v_start timestamptz;
BEGIN
  -- Lock the row: two concurrent taps must not both run the transition.
  SELECT * INTO v_job FROM public.jobs WHERE id = p_job_id FOR UPDATE;
  IF v_job.id IS NULL THEN
    RAISE EXCEPTION 'job_not_found' USING ERRCODE = 'PT404';
  END IF;
  IF auth.uid() IS NULL OR auth.uid() IS DISTINCT FROM v_job.helper_id THEN
    RAISE EXCEPTION 'not_the_assigned_helper' USING ERRCODE = '42501';
  END IF;
  IF v_job.status NOT IN ('accepted', 'in_progress') THEN
    RAISE EXCEPTION 'job_not_active' USING ERRCODE = '23514',
      HINT = 'On-the-way can only be marked on an accepted or in-progress job.';
  END IF;
  IF v_job.helper_confirmed_at IS NULL THEN
    RAISE EXCEPTION 'helper_not_confirmed' USING ERRCODE = '23514',
      HINT = 'Confirm the job before heading out.';
  END IF;

  -- THE DAY-BEFORE CONFIRM AND THE 2-HOUR WINDOW (Q1570). A second tap after
  -- heading out is a no-op below, never refused here.
  IF v_job.helper_on_the_way_at IS NULL
     AND NOT public.job_posted_by_seed(v_job.customer_id) THEN
    IF v_job.helper_dayof_confirmed_at IS NULL THEN
      RAISE EXCEPTION 'helper_not_dayof_confirmed' USING ERRCODE = '23514',
        HINT = 'Tap "Confirm you''ll be at the job" before heading out.';
    END IF;
    IF v_job.date_needed IS NOT NULL THEN
      v_start := (v_job.date_needed + COALESCE(v_job.start_time, '00:00'::time)) AT TIME ZONE 'America/Chicago';
      IF (v_job.start_time IS NOT NULL AND v_now < v_start - interval '2 hours')
         OR (v_job.start_time IS NULL AND v_now < v_start) THEN
        RAISE EXCEPTION 'on_the_way_too_early' USING ERRCODE = '23514',
          HINT = 'I''m On My Way turns on 2 hours before the job starts.';
      END IF;
    END IF;
  END IF;

  -- Tracking row: job_tracking has no unique(job_id, helper_id), so update
  -- the newest existing row for this pair, else insert one.
  SELECT id INTO v_tracking_id
    FROM public.job_tracking
   WHERE job_id = p_job_id AND helper_id = v_job.helper_id
   ORDER BY created_at DESC
   LIMIT 1;

  IF v_tracking_id IS NOT NULL THEN
    UPDATE public.job_tracking
       SET status = 'on_the_way',
           latitude = p_lat,
           longitude = p_lng,
           updated_at = v_now
     WHERE id = v_tracking_id;
  ELSE
    INSERT INTO public.job_tracking (job_id, helper_id, status, latitude, longitude)
    VALUES (p_job_id, v_job.helper_id, 'on_the_way', p_lat, p_lng)
    RETURNING id INTO v_tracking_id;
  END IF;

  -- ONE update: status transition + departure stamp together, so the notify
  -- trigger sees both in a single firing and an interrupted run can never
  -- leave one without the other.
  UPDATE public.jobs
     SET status = CASE WHEN status = 'accepted' THEN 'in_progress' ELSE status END,
         helper_on_the_way_at = COALESCE(helper_on_the_way_at, v_now)
   WHERE id = p_job_id;

  RETURN v_tracking_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.helper_mark_on_the_way(uuid, double precision, double precision) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.helper_mark_on_the_way(uuid, double precision, double precision) TO authenticated, service_role;
