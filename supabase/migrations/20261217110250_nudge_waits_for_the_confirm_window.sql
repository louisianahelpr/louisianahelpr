-- JOB-247 (Jobs deep audit 12-03): nudge_confirm checked booked, owed and the 2-hour limit, but not that the confirm
-- window is open. The UI shows Nudge only once it is open; a direct call days early still sent "Please confirm" with
-- the "reposted 2 hours before" warning. Restated verbatim from 20261205180016_confirm_repost_keeps_no_strike_line.sql
-- plus one check: before midnight Central the day before the job it returns 'not_open' and writes nothing.
-- REPLAY-SAFETY: CREATE OR REPLACE; grants restated as they were.

CREATE OR REPLACE FUNCTION public.nudge_confirm(p_job_id uuid)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $fn$
DECLARE
  v_job public.jobs;
  v_uid uuid := auth.uid();
  v_target uuid;
  v_sender text;
  v_owes boolean;
  v_by text;
BEGIN
  SELECT * INTO v_job FROM public.jobs WHERE id = p_job_id;
  IF v_job.id IS NULL THEN
    RAISE EXCEPTION 'job_not_found' USING ERRCODE = 'PT404';
  END IF;
  IF v_uid IS NULL OR (v_uid IS DISTINCT FROM v_job.customer_id AND v_uid IS DISTINCT FROM v_job.helper_id) THEN
    RAISE EXCEPTION 'not_a_party' USING ERRCODE = '42501';
  END IF;
  -- A restricted account sends nobody anything (the ban gate, Q281).
  IF public.is_caller_banned() THEN
    RETURN 'account_restricted';
  END IF;
  IF v_job.status::text <> 'accepted' OR v_job.helper_id IS NULL OR v_job.helper_confirmed_at IS NULL THEN
    RETURN 'not_booked';
  END IF;
  v_target := CASE WHEN v_uid = v_job.customer_id THEN v_job.helper_id ELSE v_job.customer_id END;
  v_owes := CASE WHEN v_target = v_job.helper_id THEN v_job.helper_dayof_confirmed_at IS NULL ELSE v_job.poster_confirmed_at IS NULL END;
  IF NOT v_owes THEN
    RETURN 'already_confirmed';
  END IF;
  -- CHANGED 20261217110250 (JOB-247): not before the confirm window opens (midnight Central the day before the job,
  -- confirmOpensMs in supabase/functions/_shared/confirmDeadline.ts). A direct call days early sent "Please confirm"
  -- to someone whose Confirm button did not exist yet.
  IF v_job.date_needed IS NOT NULL AND now() < ((v_job.date_needed - 1)::timestamp AT TIME ZONE 'America/Chicago') THEN
    RETURN 'not_open';
  END IF;
  -- Once per 2 hours per job per sender: the notifications row is the record.
  IF EXISTS (SELECT 1 FROM public.notifications n
              WHERE n.user_id = v_target AND n.job_id = p_job_id AND n.title = 'Please confirm'
                AND n.created_at > now() - interval '2 hours') THEN
    RETURN 'too_soon';
  END IF;
  SELECT COALESCE(NULLIF(split_part(COALESCE(public.member_display_name(p.full_name, NULL), ''), ' ', 1), ''), 'They') INTO v_sender
    FROM public.profiles p WHERE p.user_id = v_uid;
  -- JOB-612 (3): the deadline as a clock time, 2 hours before the start (job-day midnight with no start time).
  -- NULL when the job has no date: the CASE below then says the rule in words.
  v_by := to_char(((v_job.date_needed + COALESCE(v_job.start_time, '00:00'::time)) - interval '2 hours'), 'FMDy FMHH12:MI AM');
  INSERT INTO public.notifications (user_id, title, message, type, link, job_id)
  VALUES (
    v_target, 'Please confirm',
    CASE
      WHEN v_target = v_job.helper_id AND v_by IS NOT NULL
      THEN COALESCE(v_sender, 'They') || ' asked you to confirm you''ll be at "' || COALESCE(v_job.title, 'the job') || '". Confirm by '
           || v_by || ', or the job is reposted to other Helprs.'
      WHEN v_target = v_job.helper_id
      THEN COALESCE(v_sender, 'They') || ' asked you to confirm you''ll be at "' || COALESCE(v_job.title, 'the job')
           || '". If you don''t confirm 2 hours before the start, it''s reposted to other Helprs.'
      -- JOB-614: every Jobs notice ends with the next step (owner 11-01), in the button's own word.
      ELSE COALESCE(v_sender, 'They') || ' asked you to confirm "' || COALESCE(v_job.title, 'the job') || '" is still on. Next: tap Confirm so '
           || COALESCE(NULLIF(v_sender, 'They'), 'your Helpr') || ' knows to come.'
    END,
    'job_update',
    CASE WHEN v_target = v_job.customer_id THEN '/posts?job=' ELSE '/jobs?job=' END || p_job_id::text,
    p_job_id
  );
  RETURN 'sent';
END;
$fn$;

REVOKE ALL ON FUNCTION public.nudge_confirm(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.nudge_confirm(uuid) TO authenticated, service_role;
