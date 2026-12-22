-- JOB-262: the server refuses arrival and done out of order.
--
-- mark_helper_arrival checked only the assigned Helpr and the status, so a direct
-- call could check in days early with no I'm on my way: the job went to
-- in_progress and the poster was told the Helpr had arrived.
-- rpc_helper_mark_done never asked whether Start working happened.
--
-- Arrival now needs helper_on_the_way_at and an open start window. Done now
-- needs the Helpr's Working step (or the poster's working stamp). Continue days,
-- revisions and repeated calls are exempt. Replay-safe: CREATE OR REPLACE.

CREATE OR REPLACE FUNCTION public.mark_helper_arrival(p_job_id uuid, p_lat numeric DEFAULT NULL::numeric, p_lng numeric DEFAULT NULL::numeric)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_job public.jobs;
  v_dist double precision;
  v_verified boolean := false;
  v_near_miss boolean := false;
  v_new_window boolean := false;
  v_now timestamptz := now();
  v_basis text;
  v_arrived_at timestamptz;
  v_start timestamptz;
BEGIN
  -- FOR UPDATE: a double tap must not run two verdicts against one row.
  SELECT * INTO v_job FROM public.jobs WHERE id = p_job_id FOR UPDATE;
  IF v_job.id IS NULL THEN
    RAISE EXCEPTION 'job_not_found' USING ERRCODE = 'PT404';
  END IF;
  IF auth.uid() IS NULL OR auth.uid() IS DISTINCT FROM v_job.helper_id THEN
    RAISE EXCEPTION 'not_the_assigned_helper' USING ERRCODE = '42501';
  END IF;
  IF v_job.status NOT IN ('accepted', 'in_progress') THEN
    RAISE EXCEPTION 'job_not_active' USING ERRCODE = '23514',
      HINT = 'Arrival can only be marked on an accepted or in-progress job.';
  END IF;

  -- ALREADY SETTLED BY THE POSTER. Their tap IS the arrival under the new
  -- rule, so there is nothing left for a retry to establish and nothing to
  -- re-measure — a pin known to be wrong must not be measured against again.
  -- No write. (Generalised from the 20260915074058 near-miss-only carve-out.)
  IF v_job.poster_confirmed_arrival_at IS NOT NULL
     AND v_job.helper_arrived_at IS NOT NULL THEN
    RETURN jsonb_build_object(
      'arrival_recorded', true,
      'arrived_at', v_job.helper_arrived_at,
      'verified', v_job.helper_arrival_verified_at IS NOT NULL,
      'basis', 'already_confirmed',
      'distance_ft', v_job.helper_arrival_near_miss_ft,
      'poster_confirmed', true,
      'poster_confirmation_required', false,
      'poster_can_confirm', false,
      'arrival_established', true
    );
  END IF;

  -- ALREADY VERIFIED. A second call (double tap, a retry after a lost
  -- response) must not be refused because the Helpr has since walked to their
  -- van, and must never DOWNGRADE the verification to a bare claim. No write.
  IF v_job.helper_arrival_verified_at IS NOT NULL THEN
    RETURN jsonb_build_object(
      'arrival_recorded', true,
      'arrived_at', COALESCE(v_job.helper_arrived_at, v_job.helper_arrival_verified_at),
      'verified', true,
      'basis', 'already_verified',
      'distance_ft', NULL,
      'poster_confirmed', false,
      'poster_confirmation_required', false,
      'poster_can_confirm', true,
      'arrival_established', true
    );
  END IF;

  -- STEP ORDER (JOB-262, 20261221203110): arrival needs On the way first, and
  -- On the way opens 2 hours before the start (helper_mark_on_the_way). Both
  -- short-circuits above stay ahead of this, so a continue-day re-arrival and a
  -- double tap are never refused.
  IF v_job.helper_arrived_at IS NULL THEN
    IF v_job.helper_on_the_way_at IS NULL THEN
      RAISE EXCEPTION 'on_the_way_required' USING ERRCODE = '23514',
        HINT = 'Tap I''m on my way first, then check in when you get there.';
    END IF;
    IF v_job.date_needed IS NOT NULL THEN
      v_start := (v_job.date_needed + COALESCE(v_job.start_time, '00:00'::time)) AT TIME ZONE 'America/Chicago';
      IF v_job.start_time IS NOT NULL THEN
        v_start := v_start - interval '2 hours';
      END IF;
      IF v_now < v_start THEN
        IF NOT public.job_posted_by_seed(v_job.customer_id) THEN
          RAISE EXCEPTION 'arrival_too_early' USING ERRCODE = '23514',
            HINT = 'You can check in from 2 hours before the job starts.';
        END IF;
      END IF;
    END IF;
  END IF;

  -- WHAT DID THE LOCATION PROVE? Every branch below RECORDS the arrival; they
  -- differ only in whether they can also verify it. Nothing raises.
  IF p_lat IS NULL OR p_lng IS NULL THEN
    -- Location off, denied, or no fix. Owner, 2026-09-19: "if gps is not on,
    -- they can mark themselves as arrived but can not move on until the poster
    -- marks them arrived."
    v_basis := 'no_location';
  ELSIF p_lat NOT BETWEEN -90 AND 90 OR p_lng NOT BETWEEN -180 AND 180 THEN
    v_basis := 'location_invalid';
  ELSIF v_job.latitude IS NULL OR v_job.longitude IS NULL THEN
    -- CHANGED 20261203220648 (JOB-253): the job never geocoded, so there is
    -- nothing to measure the fix against. Since the 10-08 rule a verified
    -- arrival skips the poster's tap, so counting any fix as verified let a
    -- Helpr check in from anywhere and start and finish unchecked. Recorded as a
    -- claim: the poster's "Confirm they've arrived" moves the job on.
    v_verified := false;
    v_basis := 'no_job_coordinates';
  ELSE
    -- Haversine, in feet (earth radius 20 902 231 ft) — the same 500 ft
    -- threshold the client shows. LEAST(1, …) keeps asin in its domain for a
    -- near-antipodal fix, where rounding can push the argument past 1.
    v_dist := 20902231 * 2 * asin(LEAST(1::double precision, sqrt(
      power(sin(radians((p_lat - v_job.latitude)::double precision) / 2), 2)
      + cos(radians(v_job.latitude::double precision))
        * cos(radians(p_lat::double precision))
        * power(sin(radians((p_lng - v_job.longitude)::double precision) / 2), 2)
    )));
    IF v_dist <= 500 THEN
      v_verified := true;
      v_basis := 'gps_verified';
    ELSIF v_dist <= 5280 THEN
      -- BAD PIN (VN-33(b), 20260915074058), recorded exactly as before. The
      -- stamp is the FIRST near miss of a 12-hour window, not the latest: the
      -- no-show hold (report_helper_no_show GUARD 0b) and the admin escalation
      -- count from it, so a Helpr who keeps tapping from 1,500 ft away cannot
      -- hold them open indefinitely. The distance is always the latest.
      v_near_miss := true;
      v_basis := 'near_miss';
      v_new_window := v_job.helper_arrival_near_miss_at IS NULL
                      OR v_job.helper_arrival_near_miss_at <= v_now - interval '12 hours';
    ELSE
      -- Beyond a mile. Recorded as a claim and nothing more: no verification,
      -- no near-miss stamp (the near-miss columns mean "close enough that the
      -- pin is the likely culprit", and a mile out is not that). The poster's
      -- confirmation is what can still move this job, and they are told the
      -- Helpr marked arrived by notify_poster_on_status_change.
      v_basis := 'too_far';
    END IF;
  END IF;

  -- THE WRITE. One statement, so a double tap cannot interleave two.
  --   helper_arrived_at           first claim wins; a retry never re-stamps it.
  --   helper_arrival_verified_at  set only on a genuine verification, and only
  --                               if not already set — a later claim from the
  --                               van can never clear or move it.
  --   near-miss columns           as before.
  --   status                      accepted → in_progress, because the Helpr is
  --                               on site. This is NOT the working unlock; that
  --                               is the tracker's 'working' row, gated on the
  --                               poster's confirmation below.
  -- The transaction-local flag is what lets the helper column whitelist admit
  -- these four columns from this ONE function; it is dropped the moment its
  -- single UPDATE is done, so nothing later in the transaction inherits it.
  PERFORM set_config('app.arrival_rpc', '1', true);
  UPDATE public.jobs
     SET helper_arrived_at = COALESCE(helper_arrived_at, v_now),
         helper_arrival_verified_at = CASE
           WHEN v_verified THEN COALESCE(helper_arrival_verified_at, v_now)
           ELSE helper_arrival_verified_at END,
         helper_arrival_near_miss_at = CASE
           WHEN v_near_miss AND v_new_window THEN v_now
           ELSE helper_arrival_near_miss_at END,
         helper_arrival_near_miss_ft = CASE
           WHEN v_near_miss THEN round(v_dist)::integer
           ELSE helper_arrival_near_miss_ft END,
         status = CASE WHEN status = 'accepted' THEN 'in_progress' ELSE status END
   WHERE id = p_job_id
   RETURNING helper_arrived_at INTO v_arrived_at;
  PERFORM set_config('app.arrival_rpc', '0', true);

  -- One near-miss notice per 12-hour window, however often the Helpr retries
  -- (arrival-confirm-reminder sends the follow-ups). The generic "<Helpr> has
  -- arrived" notice is sent by notify_poster_on_status_change off
  -- helper_arrived_at, which now fires for EVERY recorded arrival; this extra
  -- one exists because it carries the distance and names the control.
  IF v_near_miss AND v_new_window AND v_job.customer_id IS NOT NULL THEN
    INSERT INTO public.notifications (user_id, title, message, type, link)
    VALUES (
      v_job.customer_id,
      'Is your Helpr at the door?',
      '"' || v_job.title || '": their location is ' || round(v_dist)::bigint
        || ' ft from the map pin. If they''re there, tap Confirm they''ve arrived.',
      'job_updates',
      '/posts?job=' || p_job_id
    );
  END IF;

  -- THE VERDICT. `poster_confirmation_required` is true on every path that
  -- reaches here: the owner's rule is that the poster confirms either way, so
  -- a verified arrival is just as blocked as a fix-less one. `poster_can_confirm`
  -- is kept (and widened from the near-miss-only case) so the currently shipped
  -- client, which branches on it, degrades into telling the Helpr the truth
  -- rather than into an error toast.
  RETURN jsonb_build_object(
    'arrival_recorded', true,
    'arrived_at', v_arrived_at,
    'verified', v_verified,
    'basis', v_basis,
    'distance_ft', CASE WHEN v_dist IS NULL THEN NULL ELSE round(v_dist::numeric) END,
    'poster_confirmed', false,
    'poster_confirmation_required', NOT v_verified,
    'poster_can_confirm', NOT v_verified,
    'arrival_established', v_verified
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.rpc_helper_mark_done(_job_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  -- `record`, not `public.jobs`, so the function body does not bind the jobs
  -- rowtype at CREATE time (keeps this file creatable on a from-scratch replay
  -- before jobs exists, and matches the trigger's skip guard below).
  v_job record;
  v_uid uuid := auth.uid();
  v_now timestamptz := now();
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;

  -- FOR UPDATE: a double tap must not run two stamps against one row.
  SELECT * INTO v_job FROM public.jobs WHERE id = _job_id FOR UPDATE;
  IF v_job.id IS NULL THEN
    RAISE EXCEPTION 'job_not_found' USING ERRCODE = 'PT404';
  END IF;

  IF v_uid IS DISTINCT FROM v_job.helper_id THEN
    RAISE EXCEPTION 'not_the_assigned_helper' USING ERRCODE = '42501';
  END IF;

  -- Already done: keep the FIRST stamp and report state.
  IF v_job.helper_completed_at IS NOT NULL THEN
    RETURN jsonb_build_object(
      'already_done', true,
      'helper_completed_at', v_job.helper_completed_at,
      'poster_completed_at', v_job.poster_completed_at
    );
  END IF;

  IF v_job.status::text NOT IN ('accepted', 'in_progress', 'revision_requested') THEN
    RAISE EXCEPTION 'job_not_completable' USING ERRCODE = '42501',
      HINT = 'This job is no longer active (status=' || v_job.status::text || '), so it cannot be marked done.';
  END IF;

  -- The gate checks below mirror enforce_helper_completion_gates, which is
  -- AUTHORITATIVE: it fires on this UPDATE too (its trigger is BEFORE UPDATE OF
  -- helper_completed_at, status, and auth.uid() is still the Helpr inside this
  -- definer). These give the Helpr a clean, specific refusal before the write;
  -- if the two ever drift, the trigger still fails closed. Keep them in step.
  --
  -- Arrival established = the poster's confirmation, GPS or no GPS (owner,
  -- 2026-09-19; the exact predicate the trigger enforces on the write).
  IF v_job.poster_confirmed_arrival_at IS NULL
     AND v_job.helper_arrival_verified_at IS NULL THEN  -- GPS skips the tap (2026-10-08)
    RAISE EXCEPTION 'completion_requires_confirmed_arrival' USING ERRCODE = '23514',
      HINT = 'The person who posted this job has to tap Confirm They Arrived before you can mark it complete.';
  END IF;

  -- STEP ORDER (JOB-262, 20261221203110): done needs Start working first. The
  -- Helpr's own tracker says so, or the poster's working stamp does. The
  -- tracker goes back a step on a continue day and on a revision, so those are
  -- not asked again.
  IF v_job.status::text <> 'revision_requested'
     AND v_job.poster_confirmed_working_at IS NULL
     AND NOT EXISTS (SELECT 1 FROM public.job_tracking t
                      WHERE t.job_id = v_job.id AND t.helper_id = v_uid
                        AND t.status::text IN ('working', 'done'))
     AND NOT EXISTS (SELECT 1 FROM public.job_continue_days c WHERE c.job_id = v_job.id AND c.status IN ('set', 'finished')) THEN
    RAISE EXCEPTION 'completion_requires_working' USING ERRCODE = '23514',
      HINT = 'Tap Start working first, then mark the job done when you finish.';
  END IF;

  -- LEAD-LIST-FOR-SELLER: a Have-a-Helpr-list-it job waits until its listings are sent (the trigger's rule, said first).
  IF v_job.category::text = 'declutter_help' AND NOT public.sell_for_me_listings_sent(v_job.id) THEN
    RAISE EXCEPTION 'completion_requires_listings_sent' USING ERRCODE = '23514',
      HINT = 'Send the listings to the seller for approval first, then mark the job done.';
  END IF;
  IF COALESCE(v_job.require_photo_proof, true)
     AND (COALESCE(array_length(v_job.proof_before_urls, 1), 0) = 0
          OR COALESCE(array_length(v_job.proof_after_urls, 1), 0) = 0) THEN
    RAISE EXCEPTION 'completion_requires_proof_photos' USING ERRCODE = '23514',
      HINT = 'Add before and after photos before marking the job done.';
  END IF;

  -- From the Helpr's own arrival (audit 2026-10-28 F12), as the trigger.
  IF LEAST(v_job.poster_confirmed_working_at, v_job.helper_arrived_at) IS NOT NULL
     AND v_now - LEAST(v_job.poster_confirmed_working_at, v_job.helper_arrived_at) < interval '30 minutes' THEN
    RAISE EXCEPTION 'completion_min_work_time' USING ERRCODE = '23514',
      HINT = 'A job can be marked done 30 minutes after you arrived.';
  END IF;

  -- THE STAMP. The server clock, never a client-chosen time. Conditional on the
  -- live status and an unset stamp so a cancel / release / stamp that committed
  -- between the SELECT and here wins the race and this no-ops rather than
  -- reviving a job that moved on.
  UPDATE public.jobs
     SET helper_completed_at = v_now
   WHERE id = _job_id
     AND helper_completed_at IS NULL
     AND status IN ('accepted', 'in_progress', 'revision_requested');

  IF NOT FOUND THEN
    RAISE EXCEPTION 'job_not_completable' USING ERRCODE = '42501',
      HINT = 'This job is no longer active, so it cannot be marked done.';
  END IF;

  RETURN jsonb_build_object(
    'already_done', false,
    'helper_completed_at', v_now,
    'poster_completed_at', v_job.poster_completed_at
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.mark_helper_arrival(uuid, numeric, numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mark_helper_arrival(uuid, numeric, numeric) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.rpc_helper_mark_done(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_helper_mark_done(uuid) TO authenticated, service_role;
