-- Fix queue 1203, packet Q4-60 (Jobs: cancellations, no-shows and expired listings). Three server fixes.
--
-- JOB-416: report_helper_no_show reopens a job by clearing helper_id, but the old Helpr's helper_on_the_way_at
-- (and helper_dayof_confirmed_at) stayed on the row, so the next Helpr hired started "on the way". The Helpr-change
-- block of enforce_jobs_arrival_integrity (restated from 20260915074058) now clears both, which covers every reopen
-- path at once.
--
-- JOB-418: nothing on the server stopped a Helpr's live location after a cancel or a block, and the poster could
-- read the last position forever. The INSERT and UPDATE policies on job_tracking now also need the job to be
-- accepted, in progress or revision_requested (the poster asked for changes; rpc_helper_mark_done accepts it) and
-- the two people not to be blocked. One more write is allowed on a completed job: the tracker's own 'done' step.
-- statusUpdate.ts finishes the release first (job -> completed) and only then writes job_tracking 'done', the order
-- enforce_job_tracking_arrival_gate already expects. A position ping on a completed or cancelled job is refused.
-- A new AFTER UPDATE trigger on jobs clears latitude, longitude and ETA on the tracking rows of a job that is cancelled (every row) or whose Helpr changes (the
-- departing Helpr's rows). Status is left alone and completed jobs are not touched. The poster's SELECT policy is
-- left as it is: crew posters read each member's row, and the cleared rows now hold no position.
-- enforce_job_tracking_arrival_gate (restated from 20261103230126) lets a pure clear through, since the trigger
-- runs inside the poster's own call where the job no longer names that Helpr.
-- A one-time backfill clears the positions that rows already in the table still hold (cancelled jobs, and Helprs
-- who already left a reopened job), so nothing written before this migration stays readable either.
--
-- JOB-423: sweep_backout_notice_reminders (restated from 20261019020032) INSERTed a new bell row every 2 hours, up
-- to 14 identical unread rows per job. It still INSERTs each repeat, so the push, the SMS and the email go out
-- exactly as before (never trim Helpr reminders), and then deletes the earlier identical rows for that notice, so the
-- bell shows one unread row per back-out with the newest time. sms_claim_due skips a missing notification, and those
-- earlier rows' texts were due 3 minutes after they were written, well before the 2-hour repeat.
--
-- REPLAY-SAFETY: functions are CREATE OR REPLACE; policies are DROP IF EXISTS then CREATE inside to_regclass guards;
-- the trigger is DROP IF EXISTS then CREATE; the one-time position backfill only touches rows that still hold one.

-- 1. JOB-416 ---------------------------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.enforce_jobs_arrival_integrity()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
BEGIN
  -- A new (or no) helper on a job that is not finished starts with a clean
  -- arrival: nothing the previous helper earned carries over.
  IF NEW.helper_id IS DISTINCT FROM OLD.helper_id
     AND OLD.helper_completed_at IS NULL
     AND NEW.helper_completed_at IS NULL
     AND NEW.status::text IN ('open', 'accepted', 'in_progress') THEN
    NEW.helper_arrived_at := NULL;
    NEW.helper_arrival_verified_at := NULL;
    NEW.poster_confirmed_arrival_at := NULL;
    NEW.poster_confirmed_working_at := NULL;
    NEW.helper_arrival_near_miss_at := NULL;
    NEW.helper_arrival_near_miss_ft := NULL;
    -- ADDED 20261209212000 (JOB-416): the departure and day-of stamps were the previous Helpr's too. Kept, the
    -- next Helpr skipped helper_mark_on_the_way's day-of and 2-hours-before checks, cards read "on the way", and
    -- poster_cancel_job's ID-outstanding waiver (helper_on_the_way_at IS NULL) never applied.
    NEW.helper_on_the_way_at := NULL;
    NEW.helper_dayof_confirmed_at := NULL;
  END IF;

  -- The poster confirms an arrival that exists. The app only shows "Confirm
  -- They Arrived" once helper_arrived_at is stamped; this makes that the rule.
  IF auth.uid() IS NOT NULL
     AND auth.uid() = OLD.customer_id
     AND NEW.poster_confirmed_arrival_at IS NOT NULL
     AND OLD.poster_confirmed_arrival_at IS NULL
     AND NEW.helper_arrived_at IS NULL THEN
    -- VN-33(b) BAD PIN: the current Helpr was refused as too far, but within a
    -- mile, in the last 12 hours. The poster at the real door attests the
    -- arrival; that confirmation IS the arrival. helper_arrival_verified_at is
    -- left NULL on purpose, so the row still shows the GPS never passed.
    IF NEW.helper_id IS NOT DISTINCT FROM OLD.helper_id
       AND OLD.helper_id IS NOT NULL
       AND OLD.helper_arrival_near_miss_at IS NOT NULL
       AND OLD.helper_arrival_near_miss_at > now() - interval '12 hours'
       AND OLD.status::text IN ('accepted', 'in_progress')
       AND NEW.status::text IN ('accepted', 'in_progress') THEN
      NEW.helper_arrived_at := now();
    ELSE
      RAISE EXCEPTION 'arrival_confirm_before_arrival' USING ERRCODE = '23514',
        HINT = 'Your Helpr has not marked arrived yet.';
    END IF;
  END IF;

  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.enforce_jobs_arrival_integrity() FROM PUBLIC, anon, authenticated;


-- 2. JOB-418 ---------------------------------------------------------------------------------------------------

DO $do$
BEGIN
  IF to_regclass('public.job_tracking') IS NOT NULL AND to_regprocedure('public.are_users_blocked(uuid,uuid)') IS NOT NULL THEN
    DROP POLICY IF EXISTS "Helpers can insert tracking" ON public.job_tracking;
    CREATE POLICY "Helpers can insert tracking"
      ON public.job_tracking
      FOR INSERT
      WITH CHECK (
        (SELECT auth.uid()) = helper_id
        AND EXISTS (
          SELECT 1 FROM public.jobs j
          WHERE j.id = job_tracking.job_id
            AND j.helper_id = (SELECT auth.uid())
            AND (
              j.status::text IN ('accepted', 'in_progress', 'revision_requested')
              OR (j.status::text = 'completed' AND job_tracking.status = 'done')
            )
            AND NOT public.are_users_blocked(j.customer_id, (SELECT auth.uid()))
        )
      );

    DROP POLICY IF EXISTS "Helpers can update their tracking" ON public.job_tracking;
    CREATE POLICY "Helpers can update their tracking"
      ON public.job_tracking
      FOR UPDATE
      USING (
        (SELECT auth.uid()) = helper_id
        AND EXISTS (
          SELECT 1 FROM public.jobs j
          WHERE j.id = job_tracking.job_id
            AND j.helper_id = (SELECT auth.uid())
            AND j.status::text IN ('accepted', 'in_progress', 'revision_requested', 'completed')
            AND NOT public.are_users_blocked(j.customer_id, (SELECT auth.uid()))
        )
      )
      WITH CHECK (
        (SELECT auth.uid()) = helper_id
        AND EXISTS (
          SELECT 1 FROM public.jobs j
          WHERE j.id = job_tracking.job_id
            AND j.helper_id = (SELECT auth.uid())
            AND (
              j.status::text IN ('accepted', 'in_progress', 'revision_requested')
              OR (j.status::text = 'completed' AND job_tracking.status = 'done')
            )
            AND NOT public.are_users_blocked(j.customer_id, (SELECT auth.uid()))
        )
      );
  END IF;
END;
$do$;

CREATE OR REPLACE FUNCTION public.clear_tracking_position_on_job_exit()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF to_regclass('public.job_tracking') IS NULL THEN
    RETURN NULL;
  END IF;
  -- Cancelled: nobody is on the way any more; every row on the job keeps its step but loses its position.
  IF NEW.status::text = 'cancelled' AND OLD.status::text IS DISTINCT FROM 'cancelled' THEN
    UPDATE public.job_tracking
       SET latitude = NULL, longitude = NULL, eta_minutes = NULL
     WHERE job_id = NEW.id
       AND (latitude IS NOT NULL OR longitude IS NOT NULL OR eta_minutes IS NOT NULL);
  -- The Helpr left (no-show, reopen, reassign): their rows lose the position. A completed job is left alone.
  ELSIF OLD.helper_id IS NOT NULL
        AND NEW.helper_id IS DISTINCT FROM OLD.helper_id
        AND NEW.status::text IS DISTINCT FROM 'completed' THEN
    UPDATE public.job_tracking
       SET latitude = NULL, longitude = NULL, eta_minutes = NULL
     WHERE job_id = NEW.id
       AND helper_id = OLD.helper_id
       AND (latitude IS NOT NULL OR longitude IS NOT NULL OR eta_minutes IS NOT NULL);
  END IF;
  RETURN NULL;
END;
$function$;
REVOKE ALL ON FUNCTION public.clear_tracking_position_on_job_exit() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_clear_tracking_position_on_job_exit ON public.jobs;
CREATE TRIGGER trg_clear_tracking_position_on_job_exit
  AFTER UPDATE OF status, helper_id ON public.jobs
  FOR EACH ROW
  WHEN (NEW.status IS DISTINCT FROM OLD.status OR NEW.helper_id IS DISTINCT FROM OLD.helper_id)
  EXECUTE FUNCTION public.clear_tracking_position_on_job_exit();

-- Restated from 20261103230126 with one early return (marked ADDED).
CREATE OR REPLACE FUNCTION public.enforce_job_tracking_arrival_gate()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_job public.jobs;
  -- Scalars, not a record: a %ROWTYPE of group_job_helpers would bind at CREATE
  -- time, and an unassigned `record` raises on field access when the SELECT
  -- finds nothing — which is exactly the case this has to test for.
  v_slot_id                  uuid;
  v_slot_arrived_at          timestamptz;
  v_slot_poster_arrival_at   timestamptz;
  v_slot_verified_at         timestamptz;
  v_slot_completed_at        timestamptz;
  v_slot_proof_before        text[];
  -- The app's own rule (src/lib/photoProofPolicy.ts requiredProof().before)
  -- for a job with one Helpr: the job-level before photo.
  v_needs_before_photo       boolean;
  -- The same rule for one crew member: that member's own roster photo.
  v_slot_needs_before_photo  boolean;
BEGIN
  -- Server-side writers (service role) are not constrained. The helper's
  -- on-the-way RPC writes 'on_the_way', which is not gated here. A NULL uid
  -- alone is not the service role — anon has one too (20260915101102).
  IF public.is_server_context() THEN
    RETURN NEW;
  END IF;
  -- ADDED 20261209212000 (JOB-418): a write that only CLEARS the position (same row, same step, latitude,
  -- longitude and ETA all NULL) is let through. clear_tracking_position_on_job_exit writes exactly that when a
  -- job is cancelled or its Helpr leaves, from inside the poster's own call, where the job no longer names
  -- that Helpr; refusing it here would refuse the cancel or the no-show report. Clearing gives nothing away.
  IF TG_OP = 'UPDATE'
     AND NEW.job_id IS NOT DISTINCT FROM OLD.job_id
     AND NEW.helper_id IS NOT DISTINCT FROM OLD.helper_id
     AND NEW.status IS NOT DISTINCT FROM OLD.status
     AND NEW.latitude IS NULL AND NEW.longitude IS NULL AND NEW.eta_minutes IS NULL THEN
    RETURN NEW;
  END IF;
  -- FOR SHARE: the stamps this decides from must not change under it (the race
  -- class fixed in 20260913014328). helper_mark_on_the_way holds this jobs row
  -- FOR UPDATE when it writes 'on_the_way' here; a share lock taken by the same
  -- transaction does not wait on its own row lock.
  SELECT * INTO v_job FROM public.jobs WHERE id = NEW.job_id FOR SHARE;
  IF v_job.id IS NULL THEN
    RAISE EXCEPTION 'job_not_found' USING ERRCODE = 'PT404';
  END IF;

  -- MIRROR OF requiredProof(job).before && (beforeUrls?.length ?? 0) === 0.
  -- Read off the row this function already holds FOR SHARE, so the photo it
  -- judges cannot be deleted out from under the decision.
  v_needs_before_photo :=
    COALESCE(v_job.require_photo_proof, true)
    AND COALESCE(array_length(v_job.proof_before_urls, 1), 0) = 0;

  -- ── THE SINGLE-HELPER PATH, UNCHANGED ────────────────────────────────────
  -- FIRST in the function on purpose: the standing parity guard
  -- (src/test/jobsGuardRpcParity.test.ts) reads the FIRST Working branch in
  -- this body as THE Working predicate, so it must keep landing on the rule
  -- every real job runs, not on the crew rule below.
  IF v_job.is_group_job IS NOT TRUE THEN
    -- The row must belong to the job's assigned helper — on EVERY client write,
    -- position pings included.
    IF v_job.helper_id IS DISTINCT FROM NEW.helper_id THEN
      RAISE EXCEPTION 'tracker_not_assigned_helper' USING ERRCODE = '42501',
        HINT = 'Only the Helpr assigned to this job can update its tracker.';
    END IF;

    IF TG_OP = 'UPDATE' AND NEW.status IS NOT DISTINCT FROM OLD.status THEN
      -- Position pings (latitude/longitude/updated_at) never move a step.
      RETURN NEW;
    END IF;
    IF NEW.status NOT IN ('arrived', 'working', 'done') THEN
      RETURN NEW;
    END IF;

    IF NEW.status = 'arrived' AND v_job.helper_arrived_at IS NULL THEN
      RAISE EXCEPTION 'tracker_requires_arrival' USING ERRCODE = '23514',
        HINT = 'Mark arrival at the job site first.';
    END IF;

    -- THE WORKING UNLOCK. Owner, 2026-09-19: "they can not start working until
    -- the poster confirms they are there … even if gps does confirm they are
    -- there the poster still needs ro cfnrm wither way". So this reads ONE
    -- stamp. The GPS half (helper_arrival_verified_at / the near-miss columns)
    -- is evidence shown to both parties, and not part of this predicate.
    -- GPS SKIPS THE POSTER'S TAP (owner, 2026-10-08): a verified arrival
    -- unlocks Working on its own; an unverified one still needs the poster.
    IF NEW.status = 'working'
       AND v_job.helper_completed_at IS NULL
       AND v_job.poster_confirmed_arrival_at IS NULL
       AND v_job.helper_arrival_verified_at IS NULL THEN
      RAISE EXCEPTION 'tracker_requires_arrival' USING ERRCODE = '23514',
        HINT = 'The person who posted this job has to tap Confirm They Arrived before you can start working.';
    END IF;

    -- THE BEFORE PHOTO (owner, 2026-09-19). Second, deliberately — see the
    -- header. `helper_completed_at IS NULL` carried over from the arrival gate
    -- for the same reason it is there: a job already marked complete is not
    -- re-gated by its tracker, so a late tracker write cannot strand a finished
    -- job behind a photo nobody can add any more.
    IF NEW.status = 'working'
       AND v_job.helper_completed_at IS NULL
       AND v_needs_before_photo THEN
      RAISE EXCEPTION 'tracker_requires_before_photo' USING ERRCODE = '23514',
        HINT = 'Tap Before Photo on this job and add one before you start working.';
    END IF;

    IF NEW.status = 'done'
       AND v_job.helper_completed_at IS NULL
       AND v_job.poster_completed_at IS NULL
       AND v_job.status IS DISTINCT FROM 'completed' THEN
      RAISE EXCEPTION 'tracker_requires_completion' USING ERRCODE = '23514',
        HINT = 'Mark the job complete first.';
    END IF;

    RETURN NEW;
  END IF;

  -- ── THE CREW BRANCH ──────────────────────────────────────────────────────
  SELECT g.id, g.helper_arrived_at, g.poster_confirmed_arrival_at, g.helper_completed_at,
         g.proof_before_urls, g.helper_arrival_verified_at
    INTO v_slot_id, v_slot_arrived_at, v_slot_poster_arrival_at, v_slot_completed_at,
         v_slot_proof_before, v_slot_verified_at
  FROM public.group_job_helpers g
  WHERE g.job_id = NEW.job_id AND g.helper_id = NEW.helper_id
  FOR SHARE;

  IF v_slot_id IS NULL THEN
    RAISE EXCEPTION 'tracker_not_assigned_helper' USING ERRCODE = '42501',
      HINT = 'Only a Helpr on this job''s crew can update its tracker.';
  END IF;

  IF TG_OP = 'UPDATE' AND NEW.status IS NOT DISTINCT FROM OLD.status THEN
    RETURN NEW;
  END IF;
  IF NEW.status NOT IN ('arrived', 'working', 'done') THEN
    RETURN NEW;
  END IF;

  IF NEW.status = 'arrived' AND v_slot_arrived_at IS NULL THEN
    RAISE EXCEPTION 'tracker_requires_arrival' USING ERRCODE = '23514',
      HINT = 'Mark arrival at the job site first.';
  END IF;

  IF NEW.status = 'working'
     AND v_slot_completed_at IS NULL
     AND v_slot_poster_arrival_at IS NULL
     AND v_slot_verified_at IS NULL THEN
    RAISE EXCEPTION 'tracker_requires_arrival' USING ERRCODE = '23514',
      HINT = 'The person who posted this job has to tap Confirm They Arrived before you can start working.';
  END IF;

  -- Each member's before photo is their own (rpc_group_member_set_proof writes
  -- it to their roster row, and enforce_group_member_completion_gates reads it
  -- there), the lead's included. One member's photo never clears another
  -- member's step, and the job-level photo clears nobody's: it may belong to
  -- a lead who has since left.
  v_slot_needs_before_photo :=
    COALESCE(v_job.require_photo_proof, true)
    AND COALESCE(array_length(v_slot_proof_before, 1), 0) = 0;

  IF NEW.status = 'working'
     AND v_slot_completed_at IS NULL
     AND v_slot_needs_before_photo THEN
    RAISE EXCEPTION 'tracker_requires_before_photo' USING ERRCODE = '23514',
      HINT = 'Tap Before Photo on this job and add one before you start working.';
  END IF;

  IF NEW.status = 'done'
     AND v_slot_completed_at IS NULL
     AND v_job.poster_completed_at IS NULL
     AND v_job.status IS DISTINCT FROM 'completed' THEN
    RAISE EXCEPTION 'tracker_requires_completion' USING ERRCODE = '23514',
      HINT = 'Mark your part complete first.';
  END IF;

  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION public.enforce_job_tracking_arrival_gate() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.enforce_job_tracking_arrival_gate() TO service_role;

-- One-time backfill (JOB-418 review): the trigger only acts on changes from now on. Rows that already exist keep
-- their last position: every row on a job that is already cancelled, and the rows of a Helpr who already left a
-- reopened or reassigned job (a one-Helpr job whose helper_id no longer names them). Clear those positions once;
-- the step is kept. A completed job and a crew job's member rows are left alone. Replay-safe: a second run finds
-- nothing to clear. A migration runs in server context, and the arrival gate lets a pure clear through anyway.
DO $do$
BEGIN
  IF to_regclass('public.job_tracking') IS NOT NULL THEN
    UPDATE public.job_tracking t
       SET latitude = NULL, longitude = NULL, eta_minutes = NULL
      FROM public.jobs j
     WHERE j.id = t.job_id
       AND (t.latitude IS NOT NULL OR t.longitude IS NOT NULL OR t.eta_minutes IS NOT NULL)
       AND (
         j.status::text = 'cancelled'
         OR (j.is_group_job IS NOT TRUE AND j.status::text <> 'completed' AND t.helper_id IS DISTINCT FROM j.helper_id)
       );
  END IF;
END;
$do$;

-- 3. JOB-423 ---------------------------------------------------------------------------------------------------

-- Restated from 20261019020032 (live body matches it) with the repeat collapsing its bell rows.
CREATE OR REPLACE FUNCTION public.sweep_backout_notice_reminders()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $fn$
DECLARE
  r record;
  v_text record;
  v_sent integer := 0;
  v_link text;
  v_new uuid;
BEGIN
  -- A notice whose job closed after it was written has nothing left to say.
  PERFORM public.close_moot_backout_notices(NULL);

  FOR r IN
    SELECT n.id, n.user_id, n.backout_kind, n.actor_name, n.created_at AS notice_at, j.id AS job_id, j.title, j.customer_id
      FROM public.backout_notices n
      JOIN public.jobs j ON j.id = n.job_id
     WHERE n.acknowledged_at IS NULL
       AND public.backout_notice_applies(n.backout_kind, j.status::text)
       AND n.created_at < now() - interval '30 minutes'
       AND (n.last_push_at IS NULL OR n.last_push_at < now() - interval '2 hours')
       AND j.date_needed IS NOT NULL
       AND (j.date_needed + COALESCE(j.start_time, '00:00'::time)) AT TIME ZONE 'America/Chicago'
           BETWEEN now() AND now() + interval '24 hours'
     FOR UPDATE OF n SKIP LOCKED
  LOOP
    SELECT * INTO v_text FROM public.backout_notice_text(r.backout_kind, r.actor_name, r.title);
    v_link := CASE WHEN r.user_id = r.customer_id THEN '/posts?job=' ELSE '/jobs?job=' END || r.job_id::text;
    v_new := NULL;
    -- Every repeat is still a new row: its INSERT is what sends the push, the SMS and the email, unchanged.
    INSERT INTO public.notifications (user_id, title, message, type, link)
    VALUES (r.user_id, v_text.title, v_text.message, 'warning', v_link)
    RETURNING id INTO v_new;
    -- CHANGED 20261209212000 (JOB-423): one bell row per back-out. The earlier identical rows of this notice go,
    -- so the bell keeps only the newest, unread, with the newest time.
    IF v_new IS NOT NULL THEN
      DELETE FROM public.notifications o
       WHERE o.user_id = r.user_id
         AND o.id <> v_new
         AND o.link IS NOT DISTINCT FROM v_link
         AND o.title IS NOT DISTINCT FROM v_text.title
         AND o.message IS NOT DISTINCT FROM v_text.message
         AND o.created_at >= r.notice_at - interval '1 minute';
    END IF;
    UPDATE public.backout_notices SET last_push_at = now() WHERE id = r.id;
    v_sent := v_sent + 1;
  END LOOP;
  RETURN v_sent;
END;
$fn$;
REVOKE ALL ON FUNCTION public.sweep_backout_notice_reminders() FROM PUBLIC, anon, authenticated;
