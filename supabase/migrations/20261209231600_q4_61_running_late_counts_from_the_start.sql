-- Fix queue 12-03 Q4-61, JOB-610 (review): "They expect to arrive around <time>" counted from the tap, not the start.
--
-- helper_running_late (20261209214119) set the arrival to now() + p_minutes. The sheet is offered all day on the job
-- day, before the Helpr leaves, so a tap at 8:00 AM for a 2:00 PM job told the poster "around 8:20 AM", and a tap at
-- 7:20 for a 7:30 job said "about 10 min late" and "around 7:30". Now:
--   - the job's start is (date_needed + start_time) in Louisiana time; the arrival is GREATEST(now(), start) + n min.
--   - a job with no start time names no arrival time: '<Helpr> is running about <n> min late on "<job>".'
--     (its Spanish shape is in supabase/functions/_shared/noticeEs.ts).
--
-- helper_running_late restated from 20261209214119 (its newest), verbatim except the lines marked CHANGED 20261209231600.
-- MONEY: none. AUTHZ: unchanged (the hired or crew Helpr; EXECUTE for authenticated only). REPLAY-SAFE: CREATE OR
-- REPLACE, REVOKE/GRANT. Proof: src/test/pglite/q461RunningLateTime.pglite.mjs.

CREATE OR REPLACE FUNCTION public.helper_running_late(p_job_id uuid, p_minutes integer)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $fn$
DECLARE
  v_uid uuid := auth.uid();
  v_job public.jobs;
  v_name text;
  v_start timestamptz;
  v_tail text := '';
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  IF p_job_id IS NULL OR p_minutes IS NULL OR p_minutes < 1 OR p_minutes > 180 THEN
    RAISE EXCEPTION 'invalid_minutes' USING ERRCODE = '22023';
  END IF;
  -- Locked, so the status read below is the one a concurrent cancel or completion is not changing.
  SELECT * INTO v_job FROM public.jobs WHERE id = p_job_id FOR UPDATE;
  IF v_job.id IS NULL
     OR NOT (v_job.helper_id = v_uid
             OR EXISTS (SELECT 1 FROM public.group_job_helpers g WHERE g.job_id = p_job_id AND g.helper_id = v_uid)) THEN
    RAISE EXCEPTION 'not_your_job' USING ERRCODE = '42501';
  END IF;
  IF v_job.status::text NOT IN ('accepted', 'in_progress') THEN
    RAISE EXCEPTION 'job_not_active' USING ERRCODE = '22023';
  END IF;
  -- A job can outlive its poster: nobody to tell.
  IF v_job.customer_id IS NULL THEN
    RAISE EXCEPTION 'no_poster' USING ERRCODE = '22023';
  END IF;

  -- The same chat row the sheet sent (runningLateMessage in RunningLateSheet.tsx), so the chat shows it.
  INSERT INTO public.messages (job_id, sender_id, receiver_id, content, read, is_system)
  VALUES (p_job_id, v_uid, v_job.customer_id,
          'Running about ' || p_minutes || ' minutes late. Sorry for the wait.', false, false);

  SELECT public.member_display_name(full_name, 'Your Helpr') INTO v_name FROM public.profiles WHERE user_id = v_uid;
  -- CHANGED 20261209231600 (JOB-610 review): late counts from the start time (or from now, once the start has passed);
  -- with no start time there is nothing to count from, so no arrival time is named.
  IF v_job.start_time IS NOT NULL THEN
    v_start := (v_job.date_needed + v_job.start_time) AT TIME ZONE 'America/Chicago';
    v_tail := ' They expect to arrive around '
      || to_char((GREATEST(now(), v_start) + make_interval(mins => p_minutes)) AT TIME ZONE 'America/Chicago', 'FMHH12:MI AM')
      || '.';
  END IF;
  INSERT INTO public.notifications (user_id, title, message, type, link, job_id)
  VALUES (v_job.customer_id, 'Running late',
          COALESCE(v_name, 'Your Helpr') || ' is running about ' || p_minutes || ' min late on "'
            || COALESCE(NULLIF(btrim(v_job.title), ''), 'your job') || '".' || v_tail,
          'job_updates', '/posts?job=' || p_job_id::text, p_job_id);
END;
$fn$;
REVOKE ALL ON FUNCTION public.helper_running_late(uuid, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.helper_running_late(uuid, integer) TO authenticated, service_role;
