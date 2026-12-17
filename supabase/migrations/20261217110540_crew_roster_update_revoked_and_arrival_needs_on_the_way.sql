-- Audit 1216 lane job-12: crew roster hardening.
--
-- JOB-526: the poster could still rewrite a crew member's status / joined_at with a direct PATCH. The policy
--   "Job owner can update group helpers" (20260901030422) was never dropped, and 20260919192559 revoked UPDATE only
--   from PUBLIC and anon, so authenticated kept it. Every roster write goes through SECURITY DEFINER RPCs (no client
--   .update() on group_job_helpers; edge functions use service_role), so the policy is dropped and UPDATE is revoked
--   from authenticated and anon. Checked: no SECURITY INVOKER function updates or locks (FOR UPDATE) the roster.
-- JOB-527: rpc_group_member_mark_arrival refuses 'on_the_way_required' when the member never tapped On my way.
--   Body: 20261206175918 verbatim plus the lines marked CHANGED 20261217110540.
--
-- MONEY: none. AUTHZ: narrows (drops a write policy, revokes a table privilege; the RPC's grants are restated as
-- they were). REPLAY-SAFE: DROP POLICY IF EXISTS, REVOKE is idempotent, CREATE OR REPLACE of the same signature.

DROP POLICY IF EXISTS "Job owner can update group helpers" ON public.group_job_helpers;
REVOKE UPDATE ON public.group_job_helpers FROM authenticated, anon;

CREATE OR REPLACE FUNCTION public.rpc_group_member_mark_arrival(_job_id uuid, p_lat numeric DEFAULT NULL::numeric, p_lng numeric DEFAULT NULL::numeric)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_slot uuid;
  v_row record;
  v_job record;
  v_dist double precision;
  v_verified boolean := false;
  v_near_miss boolean := false;
  v_new_window boolean := false;
  v_basis text;
  v_now timestamptz := now();
  v_arrived_at timestamptz;
  v_name text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  v_slot := public.group_member_slot(_job_id, v_uid);
  IF v_slot IS NULL THEN
    RAISE EXCEPTION 'not_on_this_crew' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_row FROM public.group_job_helpers WHERE id = v_slot FOR UPDATE;
  SELECT j.status::text AS status, j.latitude, j.longitude, j.title, j.customer_id
    INTO v_job
  FROM public.jobs j WHERE j.id = _job_id;

  IF v_job.status NOT IN ('accepted', 'in_progress') THEN
    RAISE EXCEPTION 'job_not_active' USING ERRCODE = '23514',
      HINT = 'Arrival can only be marked on an accepted or in-progress job.';
  END IF;
  -- Q729 (lh-authz-rls review #5, 2026-10-05): a member who never confirmed
  -- their spot cannot arrive, exactly as rpc_group_member_on_the_way refuses;
  -- otherwise an unconfirmed member could flip the crew to in_progress and
  -- step outside the unanswered-spot expiry.
  IF v_row.helper_confirmed_at IS NULL THEN
    RAISE EXCEPTION 'helper_not_confirmed' USING ERRCODE = '23514',
      HINT = 'Confirm the job before marking arrival.';
  END IF;
  -- CHANGED 20261217110540 (JOB-527): arrival needs On the way first (docs/JOB-LIFECYCLE.md row 7). The client
  -- offers the steps in order; a direct call skipped On my way, so the poster's live map never had a tracking row.
  -- Already-settled rows (below) keep answering as before only when they already arrived.
  IF v_row.helper_on_the_way_at IS NULL AND v_row.helper_arrived_at IS NULL THEN
    RAISE EXCEPTION 'on_the_way_required' USING ERRCODE = '23514',
      HINT = 'Tap I''m on my way before checking in.';
  END IF;

  -- Already settled by the poster for this member: nothing left to establish
  -- and nothing to re-measure. No write.
  IF v_row.poster_confirmed_arrival_at IS NOT NULL AND v_row.helper_arrived_at IS NOT NULL THEN
    RETURN jsonb_build_object(
      'arrival_recorded', true,
      'arrived_at', v_row.helper_arrived_at,
      'verified', v_row.helper_arrival_verified_at IS NOT NULL,
      'basis', 'already_confirmed',
      'poster_confirmation_required', false,
      'arrival_established', true
    );
  END IF;

  -- Already verified: a retry must never DOWNGRADE the verification. No write.
  -- CHANGED 20261206175918 (JOB-494): a verified arrival IS established (GPS skips the tap).
  IF v_row.helper_arrival_verified_at IS NOT NULL THEN
    RETURN jsonb_build_object(
      'arrival_recorded', true,
      'arrived_at', COALESCE(v_row.helper_arrived_at, v_row.helper_arrival_verified_at),
      'verified', true,
      'basis', 'already_verified',
      'poster_confirmation_required', false,
      'arrival_established', true
    );
  END IF;

  IF p_lat IS NULL OR p_lng IS NULL THEN
    v_basis := 'no_location';
  ELSIF p_lat NOT BETWEEN -90 AND 90 OR p_lng NOT BETWEEN -180 AND 180 THEN
    v_basis := 'location_invalid';
  ELSIF v_job.latitude IS NULL OR v_job.longitude IS NULL THEN
    -- CHANGED 20261203220648 (JOB-253): no job pin means nothing was checked; a claim, not a verification.
    v_verified := false;
    v_basis := 'no_job_coordinates';
  ELSE
    -- Haversine in feet (earth radius 20 902 231 ft), the same 500 ft threshold
    -- the client shows. LEAST(1, …) keeps asin in its domain.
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
      v_near_miss := true;
      v_basis := 'near_miss';
      v_new_window := v_row.helper_arrival_near_miss_at IS NULL
                      OR v_row.helper_arrival_near_miss_at <= v_now - interval '12 hours';
    ELSE
      v_basis := 'too_far';
    END IF;
  END IF;

  UPDATE public.group_job_helpers
     SET helper_arrived_at = COALESCE(helper_arrived_at, v_now),
         helper_arrival_verified_at = CASE
           WHEN v_verified THEN COALESCE(helper_arrival_verified_at, v_now)
           ELSE helper_arrival_verified_at END,
         helper_arrival_near_miss_at = CASE
           WHEN v_near_miss AND v_new_window THEN v_now
           ELSE helper_arrival_near_miss_at END,
         helper_arrival_near_miss_ft = CASE
           WHEN v_near_miss THEN round(v_dist)::integer
           ELSE helper_arrival_near_miss_ft END
   WHERE id = v_slot
   RETURNING helper_arrived_at INTO v_arrived_at;

  UPDATE public.jobs SET status = 'in_progress' WHERE id = _job_id AND status = 'accepted';

  -- CHANGED 20261206175918 (JOB-494, JOB-497): the notice names the member, and asks for the poster's tap only when
  -- the arrival is a claim. A GPS-verified arrival leaves the poster nothing to do (the 10-08 rule).
  IF v_job.customer_id IS NOT NULL THEN
    SELECT public.member_display_name(p.full_name, 'A crew member') INTO v_name
      FROM public.profiles p WHERE p.user_id = v_uid;
    v_name := COALESCE(v_name, 'A crew member');
    INSERT INTO public.notifications (user_id, title, message, type, link, job_id)
    VALUES (
      v_job.customer_id,
      CASE WHEN v_verified THEN v_name || ' has arrived' ELSE 'Is ' || v_name || ' at the door?' END,
      CASE WHEN v_verified
        THEN v_name || ' has arrived for "' || COALESCE(v_job.title, 'your job')
          || '". Their location confirmed they''re there. Nothing for you to do; they mark their part done when they finish.'
        ELSE v_name || ' checked in for "' || COALESCE(v_job.title, 'your job') || '"'
          || CASE WHEN v_near_miss THEN ', ' || round(v_dist)::bigint || ' ft from the map pin' ELSE '' END
          || '. If they are there, tap Confirm they''ve arrived so they can finish their part.'
      END,
      'job_updates',
      '/posts?job=' || _job_id,
      _job_id
    );
  END IF;

  -- CHANGED 20261206175918 (JOB-494): the verdict follows NOT verified, as mark_helper_arrival's does.
  RETURN jsonb_build_object(
    'arrival_recorded', true,
    'arrived_at', v_arrived_at,
    'verified', v_verified,
    'basis', v_basis,
    'distance_ft', CASE WHEN v_dist IS NULL THEN NULL ELSE round(v_dist::numeric) END,
    'poster_confirmation_required', NOT v_verified,
    'arrival_established', v_verified
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.rpc_group_member_mark_arrival(uuid, numeric, numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_group_member_mark_arrival(uuid, numeric, numeric) TO authenticated, service_role;
