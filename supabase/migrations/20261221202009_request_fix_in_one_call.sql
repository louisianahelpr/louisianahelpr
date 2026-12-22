-- JOB-289: "Something's not right" is one server call, and the fix clock belongs to the server.
--
-- The approve sheet used to insert job_revisions, read revision_count, then update jobs with no status precondition,
-- then send the Helpr's notice from the browser. A drop part way left a request nobody was told about, and because a
-- poster's plain UPDATE may write any column the money lock does not name, a poster could also push
-- revision_acceptance_deadline or revision_deadline out for ever (or flip the job back out of revision_requested) and
-- hold a Helpr's pay with no fix asked.
--
-- 1. rpc_request_fix: under the job's row lock, writes the job_revisions row, moves the job, and writes the Helpr's
--    notice in one transaction. set_revision_deadline and track_revision_scope_creep still own the clock and the count.
-- 2. enforce_revision_columns_client_lock: a job party's direct UPDATE may not touch the revision clock, the count, the
--    two release-notice flags, or the status into or out of revision_requested. It runs as the CALLER, so definer RPCs
--    (rpc_request_fix, open_dispute_as, rpc_withdraw_dispute, poster_cancel_job, ...) and the service role pass: the
--    same shape as enforce_series_columns_client_lock. An admin who is not on the job keeps the admin console's update.
--
-- Lands together with client_compat_floor 4 (20261221210850): an older installed app still inserts job_revisions itself
-- and then updates jobs, which the lock below refuses, so without the floor it would leave a job_revisions row with no
-- fix clock running.
--
-- Replay-safe: CREATE OR REPLACE + DROP/CREATE TRIGGER.

CREATE OR REPLACE FUNCTION public.rpc_request_fix(p_job_id uuid, p_description text, p_photos text[] DEFAULT '{}'::text[])
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $fn$
DECLARE
  v_uid uuid := auth.uid();
  v_job public.jobs%ROWTYPE;
  v_text text := btrim(COALESCE(p_description, ''));
  v_photos text[] := COALESCE(p_photos, '{}'::text[]);
  v_who text;
  v_id uuid;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_job FROM public.jobs WHERE id = p_job_id FOR UPDATE;
  IF NOT FOUND OR v_job.customer_id IS DISTINCT FROM v_uid THEN
    RAISE EXCEPTION 'job_not_found' USING ERRCODE = 'PT404';
  END IF;
  -- JOB-496 (owner Q7 A): a crew has no one Helpr to tell; its poster reports a problem instead.
  IF COALESCE(v_job.is_group_job, false) THEN
    RAISE EXCEPTION 'crew_job_no_revision' USING ERRCODE = '22023';
  END IF;
  IF v_text = '' THEN
    RAISE EXCEPTION 'fix_needs_description' USING ERRCODE = '22023';
  END IF;
  -- Only this job's own fix photos (the sheet uploads to <job>/revisions/), never a signed link that expires.
  IF cardinality(v_photos) > 3 OR EXISTS (
    SELECT 1 FROM unnest(v_photos) AS p(path)
     WHERE p.path IS NULL OR NOT starts_with(p.path, p_job_id::text || '/revisions/')
  ) THEN
    RAISE EXCEPTION 'fix_photos_invalid' USING ERRCODE = '22023';
  END IF;
  IF v_job.status::text = 'revision_requested' AND v_job.revision_completed_at IS NULL THEN
    RAISE EXCEPTION 'fix_already_asked' USING ERRCODE = '22023';
  END IF;
  IF v_job.helper_id IS NULL OR v_job.status::text NOT IN ('in_progress', 'revision_requested') THEN
    RAISE EXCEPTION 'job_not_in_progress' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.job_revisions (job_id, requested_by, description, photos, status)
  VALUES (p_job_id, v_uid, v_text, v_photos, 'pending')
  RETURNING id INTO v_id;

  -- clock_timestamp(): a second ask must stamp a NEW revision_requested_at, which is what restarts the round.
  UPDATE public.jobs
     SET status = 'revision_requested', revision_note = v_text, revision_requested_at = clock_timestamp()
   WHERE id = p_job_id;

  -- The words are create-notification's revision_requested template.
  SELECT COALESCE(NULLIF(split_part(public.member_display_name(p.full_name, ''), ' ', 1), ''), 'The person who posted this job')
    INTO v_who FROM public.profiles p WHERE p.user_id = v_uid;
  v_who := COALESCE(v_who, 'The person who posted this job');
  INSERT INTO public.notifications (user_id, title, message, type, link, job_id)
  VALUES (
    v_job.helper_id,
    v_who || ' asked for a fix',
    v_who || ' asked for a fix on "' || COALESCE(NULLIF(btrim(v_job.title), ''), 'your job') || '": "'
      || left(v_text, 80) || CASE WHEN length(v_text) > 80 THEN '…' ELSE '' END
      || '". Next: fix it, then tap Mark fix done.',
    'work_status',
    '/jobs/' || p_job_id::text,
    p_job_id
  );
  RETURN v_id;
END;
$fn$;
REVOKE ALL ON FUNCTION public.rpc_request_fix(uuid, text, text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_request_fix(uuid, text, text[]) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.enforce_revision_columns_client_lock()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public'
AS $fn$
BEGIN
  -- A definer RPC (current_user = its owner), service_role, or postgres.
  IF current_user::text NOT IN ('authenticated', 'anon') THEN
    RETURN NEW;
  END IF;
  -- Not a party: only an admin gets past RLS here, and the admin console has its own rules and audit.
  IF auth.uid() IS DISTINCT FROM OLD.customer_id AND auth.uid() IS DISTINCT FROM OLD.helper_id THEN
    RETURN NEW;
  END IF;

  IF NEW.status IS DISTINCT FROM OLD.status
     AND (NEW.status::text = 'revision_requested' OR OLD.status::text = 'revision_requested') THEN
    RAISE EXCEPTION 'fix_status_locked: a job enters or leaves a fix only through its own actions (job_id=%)', OLD.id
      USING ERRCODE = '42501';
  END IF;

  IF (NEW.revision_deadline, NEW.revision_acceptance_deadline, NEW.revision_completed_at, NEW.revision_requested_at,
      NEW.revision_count, NEW.payment_confirm_notif_sent, NEW.release_last_chance_notif_sent_at)
     IS DISTINCT FROM
     (OLD.revision_deadline, OLD.revision_acceptance_deadline, OLD.revision_completed_at, OLD.revision_requested_at,
      OLD.revision_count, OLD.payment_confirm_notif_sent, OLD.release_last_chance_notif_sent_at) THEN
    RAISE EXCEPTION 'fix_clock_locked: the fix deadlines, count and release notices are set by the server (job_id=%)', OLD.id
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$fn$;
REVOKE ALL ON FUNCTION public.enforce_revision_columns_client_lock() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_enforce_revision_columns_client_lock ON public.jobs;
CREATE TRIGGER trg_enforce_revision_columns_client_lock
  BEFORE UPDATE ON public.jobs
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_revision_columns_client_lock();
