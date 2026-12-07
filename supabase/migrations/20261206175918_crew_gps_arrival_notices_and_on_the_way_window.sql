-- Crew jobs, per-member lifecycle (Jobs deep audit 12-03, fix queue Q1-29): JOB-494, JOB-497, JOB-498.
--
-- JOB-494 (High). The 10-08 rule is "GPS skips the tap": a member whose arrival the server measured at the job may
-- finish without the poster's "Confirm they've arrived" (enforce_group_member_completion_gates, 20261029042735).
-- rpc_group_member_mark_arrival still answered poster_confirmation_required true and arrival_established false on
-- EVERY path, the GPS-verified one and its 'already_verified' retry included, and sent the poster an unnamed
-- "a crew member marked themselves arrived ... tap Confirm They Arrived" even when GPS had confirmed it. Now the
-- verdict follows NOT verified (as mark_helper_arrival's does), and the notice names the member and asks for the
-- tap only when the arrival is a claim.
--
-- JOB-497 (High). notify_poster_on_status_change returns when jobs.helper_id IS NULL, which it is on a crew job, and
-- the crew RPCs sent no poster notices of their own. The poster now hears, by name:
--   rpc_group_member_confirm          "<Name> confirmed their spot" (the words the after-setup confirm already uses)
--   rpc_group_member_on_the_way       "<Name> is on the way" (transit_updates)
--   rpc_group_member_mark_done        "<Name> finished their part. Next: confirm their work", or, on the part that
--                                     finishes the crew, "Your crew finished" with the approve-by time the single
--                                     job's notice gives (helper_completed_at + 24 hours, Louisiana time)
--   rpc_poster_confirm_member_arrival tells the MEMBER "<Poster> confirmed you arrived. You can finish your part."
-- Each is sent once, on the write that sets the stamp (a retry that changes nothing sends nothing). These rows also
-- ride the notifications:insert realtime topic the Jobs and Posts lists already invalidate on, so the other side's
-- screen moves without a refresh.
--
-- JOB-498 (High). rpc_group_member_on_the_way had no time check, and the first member's tap flips the crew to
-- in_progress, after which helper_cancel_booking's crew branch refused every other member. Now:
--   * on the way refuses on_the_way_too_early before start minus 2 hours (no start time: before the job's day), the
--     single job's window (helper_mark_on_the_way, Q1570), seed posters exempt as there;
--   * helper_cancel_booking's crew branch judges the caller's OWN slot (not set out, not arrived, before the start)
--     instead of the crew-wide status, so one member setting out no longer locks the others in.
--
-- RESTATED VERBATIM from the newest definitions, checked by name, changing only the marked lines:
--   rpc_group_member_mark_arrival(uuid, numeric, numeric)   from 20261203220648
--   rpc_group_member_on_the_way(uuid, float8, float8)       from 20260919192559
--   rpc_group_member_confirm(uuid)                          from 20261027185146
--   rpc_group_member_mark_done(uuid)                        from 20261006031350
--   rpc_poster_confirm_member_arrival(uuid, uuid)           from 20261104175521
--   helper_cancel_booking(uuid)                             from 20261031013445
-- Grants restated as live (authenticated + service_role).
--
-- Replay-safe: CREATE OR REPLACE only. Proof: src/test/pglite/crewLifecycleNoticesAndWindow.pglite.mjs (3x, red with
-- NEW_MIGRATION=skip). Guard: src/test/fixQueue1203/q1-29.test.tsx.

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

CREATE OR REPLACE FUNCTION public.rpc_group_member_on_the_way(
  _job_id uuid,
  p_lat double precision DEFAULT NULL,
  p_lng double precision DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_slot uuid;
  v_row record;
  v_status text;
  v_now timestamptz := now();
  v_tracking_id uuid;
  v_stamp timestamptz;
  v_job record;
  v_start timestamptz;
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
  SELECT j.status::text INTO v_status FROM public.jobs j WHERE j.id = _job_id;
  SELECT j.title, j.customer_id, j.date_needed, j.start_time INTO v_job FROM public.jobs j WHERE j.id = _job_id;

  IF v_status NOT IN ('accepted', 'in_progress') THEN
    RAISE EXCEPTION 'job_not_active' USING ERRCODE = '23514',
      HINT = 'On-the-way can only be marked on an accepted or in-progress job.';
  END IF;
  IF v_row.helper_confirmed_at IS NULL THEN
    RAISE EXCEPTION 'helper_not_confirmed' USING ERRCODE = '23514',
      HINT = 'Confirm the job before heading out.';
  END IF;

  -- CHANGED 20261206175918 (JOB-498): the single job's window (helper_mark_on_the_way, Q1570). With a start time,
  -- not before start minus 2 hours; with none, not before the job's day. A second tap after setting out is a no-op
  -- below, never refused here. Seed posters' jobs are exempt, as there.
  IF v_row.helper_on_the_way_at IS NULL
     AND v_job.date_needed IS NOT NULL
     AND NOT public.job_posted_by_seed(v_job.customer_id) THEN
    v_start := (v_job.date_needed + COALESCE(v_job.start_time, '00:00'::time)) AT TIME ZONE 'America/Chicago';
    IF (v_job.start_time IS NOT NULL AND v_now < v_start - interval '2 hours')
       OR (v_job.start_time IS NULL AND v_now < v_start) THEN
      RAISE EXCEPTION 'on_the_way_too_early' USING ERRCODE = '23514',
        HINT = 'I''m on my way turns on 2 hours before the job starts.';
    END IF;
  END IF;

  -- Tracking row, per (job, member) — the same shape helper_mark_on_the_way
  -- writes for the single-helper path.
  SELECT id INTO v_tracking_id
    FROM public.job_tracking
   WHERE job_id = _job_id AND helper_id = v_uid
   ORDER BY created_at DESC
   LIMIT 1;
  IF v_tracking_id IS NOT NULL THEN
    UPDATE public.job_tracking
       SET status = 'on_the_way', latitude = p_lat, longitude = p_lng, updated_at = v_now
     WHERE id = v_tracking_id;
  ELSE
    INSERT INTO public.job_tracking (job_id, helper_id, status, latitude, longitude)
    VALUES (_job_id, v_uid, 'on_the_way', p_lat, p_lng)
    RETURNING id INTO v_tracking_id;
  END IF;

  UPDATE public.group_job_helpers
     SET helper_on_the_way_at = COALESCE(helper_on_the_way_at, v_now)
   WHERE id = v_slot
   RETURNING helper_on_the_way_at INTO v_stamp;

  -- The JOB moves to in_progress on the FIRST member who sets out; it is
  -- already in_progress for everyone after that.
  UPDATE public.jobs
     SET status = 'in_progress'
   WHERE id = _job_id AND status = 'accepted';

  -- CHANGED 20261206175918 (JOB-497): the poster hears it, by name, once (the tap that set the stamp).
  IF v_row.helper_on_the_way_at IS NULL AND v_job.customer_id IS NOT NULL THEN
    SELECT public.member_display_name(p.full_name, 'A crew member') INTO v_name
      FROM public.profiles p WHERE p.user_id = v_uid;
    v_name := COALESCE(v_name, 'A crew member');
    INSERT INTO public.notifications (user_id, title, message, type, link, job_id)
    VALUES (
      v_job.customer_id,
      v_name || ' is on the way',
      v_name || ' is heading to your job: "' || COALESCE(v_job.title, 'your job') || '". Next: nothing for you to do until they arrive.',
      'transit_updates',
      '/posts?job=' || _job_id::text,
      _job_id
    );
  END IF;

  RETURN jsonb_build_object('helper_on_the_way_at', v_stamp, 'tracking_id', v_tracking_id);
END;
$function$;

REVOKE ALL ON FUNCTION public.rpc_group_member_on_the_way(uuid, double precision, double precision) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_group_member_on_the_way(uuid, double precision, double precision) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.rpc_group_member_confirm(_job_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_slot uuid;
  v_row record;
  v_status text;
  v_now timestamptz := now();
  v_stamp timestamptz;
  v_reason text;
  v_payment text;
  v_job record;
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
  SELECT j.status::text, j.payment_status INTO v_status, v_payment FROM public.jobs j WHERE j.id = _job_id;

  -- `in_progress` is admitted here and is NOT admitted by the single-helper
  -- `enforce_confirm_on_live_job`, on purpose. `jobs.status` on a crew job is a
  -- CREW-WIDE aggregate: the first member to set out flips it to in_progress
  -- (rpc_group_member_on_the_way, below). Judging a member's own confirmation
  -- against it would mean a slower crew member is locked out of confirming
  -- their slot by a colleague's departure — the same class of deadlock the
  -- 2026-09-19 arrival reversal removed. A member's confirmation is judged
  -- against their OWN slot; the job only has to still be live.
  IF v_status IS NULL OR v_status NOT IN ('open', 'accepted', 'in_progress') THEN
    RAISE EXCEPTION 'job_not_confirmable' USING ERRCODE = '23514',
      HINT = 'This job is no longer live (status=' || COALESCE(v_status, 'null') || ').';
  END IF;

  -- Payouts or ID not ready: the Confirm is RECORDED and completes when both
  -- are (complete_pending_crew_confirms_on_setup), as a single job's Accept
  -- does (accept_job_offer's pending_setup), judged by the SAME helper
  -- (helper_accept_block_reason: payout setup AND the one identity rule;
  -- owner 2026-10-20, ID once at the accept). A spot already confirmed stays
  -- confirmed.
  IF v_row.helper_confirmed_at IS NULL THEN
    v_reason := public.helper_accept_block_reason(v_uid);
    IF v_reason = 'helper_unknown' THEN
      RAISE EXCEPTION 'helper_unknown';
    END IF;
    IF v_reason IS NOT NULL THEN
      INSERT INTO public.crew_confirm_pending (slot_id, job_id, helper_id)
      VALUES (v_slot, _job_id, v_uid)
      ON CONFLICT (slot_id) DO NOTHING;
      RETURN jsonb_build_object('action', 'pending_setup',
                                'missing', to_jsonb(public.helper_accept_missing(v_uid)));
    END IF;
  END IF;

  -- Q2399: the first confirmed spot on a held card is the hire: create-payment
  -- capture_hold charges the card first (the job moves to escrow), then this
  -- Confirm is retried. An unready member's Confirm was recorded above.
  IF v_row.helper_confirmed_at IS NULL AND v_payment = 'held' THEN
    RAISE EXCEPTION 'payment_not_captured' USING ERRCODE = '42501';
  END IF;

  UPDATE public.group_job_helpers
     SET helper_confirmed_at = COALESCE(helper_confirmed_at, v_now)
   WHERE id = v_slot
   RETURNING helper_confirmed_at INTO v_stamp;

  -- CHANGED 20261206175918 (JOB-497): the poster hears it, in the words complete_pending_crew_confirms_on_setup
  -- already uses for a confirm that completes after setup. Once: only the confirm that set the stamp.
  IF v_row.helper_confirmed_at IS NULL THEN
    SELECT j.title, j.customer_id INTO v_job FROM public.jobs j WHERE j.id = _job_id;
    IF v_job.customer_id IS NOT NULL THEN
      SELECT public.member_display_name(p.full_name, 'Someone') INTO v_name
        FROM public.profiles p WHERE p.user_id = v_uid;
      v_name := COALESCE(v_name, 'Someone');
      INSERT INTO public.notifications (user_id, title, message, type, link, job_id)
      VALUES (
        v_job.customer_id,
        v_name || ' confirmed their spot',
        v_name || ' confirmed their spot on "' || COALESCE(v_job.title, 'your job') || '".',
        'job_updates',
        '/posts?job=' || _job_id::text,
        _job_id
      );
    END IF;
  END IF;

  RETURN jsonb_build_object('helper_confirmed_at', v_stamp);
END;
$function$;

REVOKE ALL ON FUNCTION public.rpc_group_member_confirm(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_group_member_confirm(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.rpc_group_member_mark_done(_job_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_slot uuid;
  v_row record;
  v_now timestamptz := now();
  v_remaining int;
  v_filled int;
  v_needed int;
  v_job_complete boolean := false;
  v_title text;
  v_gone uuid[];
  v_left int;
  v_job record;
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

  IF v_row.helper_completed_at IS NOT NULL THEN
    RETURN jsonb_build_object('already_done', true, 'helper_completed_at', v_row.helper_completed_at);
  END IF;

  -- The §3 trigger is AUTHORITATIVE and fires on the UPDATE below. This write
  -- is plain: no pre-flight copy of the gates to drift out of step with it.
  UPDATE public.group_job_helpers
     SET helper_completed_at = v_now
   WHERE id = v_slot
     AND helper_completed_at IS NULL;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'part_not_completable' USING ERRCODE = '42501';
  END IF;

  -- THE ROLL-UP. Lock the job row so two members finishing at once cannot both
  -- decide they were last.
  PERFORM 1 FROM public.jobs WHERE id = _job_id FOR UPDATE;

  -- Q1378 money review (2026-10-05): only members who CONFIRMED their spot
  -- count. A member who never confirmed cannot set out, arrive or finish
  -- (rpc_group_member_on_the_way / _mark_arrival refuse them), so counting
  -- them held the crew's completion, and its escrow, until a sweep that never
  -- looked at a started crew removed them.
  SELECT count(*) FILTER (WHERE g.helper_completed_at IS NULL AND g.helper_confirmed_at IS NOT NULL),
         count(*) FILTER (WHERE g.helper_confirmed_at IS NOT NULL OR g.helper_completed_at IS NOT NULL)
    INTO v_remaining, v_filled
  FROM public.group_job_helpers g
  WHERE g.job_id = _job_id;

  SELECT COALESCE(j.helpers_needed, 1) INTO v_needed FROM public.jobs j WHERE j.id = _job_id;

  -- Every slot the poster paid for must be BOTH filled and finished. An
  -- under-filled roster does not complete the job on its own: that is a human
  -- decision about the unallocated share, which process-scheduled-payouts
  -- already pages on, and silently completing here would hand it that decision
  -- by default.
  -- CHANGED 2026-09-25 (money review MEDIUM-4, owner being asked): under the
  -- crew_completes_when_hired_done rule an under-filled crew completes once
  -- every HIRED member is done; the unfilled slots' shares are refunded to the
  -- poster by process-scheduled-payouts. With the rule off, every slot the
  -- poster paid for must be filled and finished, as before.
  IF v_remaining = 0
     AND (v_filled >= v_needed
          OR (public.crew_completes_when_hired_done() AND v_filled >= 1)) THEN
    -- Q1378 money review (2026-10-05): the work is done, so a spot still
    -- unconfirmed closes now, exactly as an unanswered spot expires (owner:
    -- no fee), with no strike (their answer-by had not run out). Taking the
    -- row off the roster is what keeps process-scheduled-payouts from paying
    -- it: the payout pays the roster and refunds the rest of the budget.
    --
    -- RACE (lh-money-escrow review of bc9ea3a47): the count above used this
    -- statement's snapshot, and rpc_group_member_confirm locks only the
    -- member's own slot. A member confirming at this instant is invisible to
    -- the count. So the order is: DELETE first (it waits on that member's row
    -- lock and, once their confirm commits, re-checks the row and skips it),
    -- close and tell ONLY the rows it actually removed, then count again with
    -- a fresh snapshot. If anyone is still not done (the member who just
    -- confirmed), nothing here happens: the subtransaction rolls back the
    -- closing and the crew does not complete. The caller's own Done stands.
    BEGIN
      SELECT j.title INTO v_title FROM public.jobs j WHERE j.id = _job_id;
      WITH gone AS (
        DELETE FROM public.group_job_helpers
         WHERE job_id = _job_id
           AND helper_confirmed_at IS NULL
           AND helper_completed_at IS NULL
        RETURNING helper_id
      )
      SELECT array_agg(helper_id) INTO v_gone FROM gone;

      -- trg_sync_job_after_roster_departure already set each removed member's
      -- accepted application to rejected; say why.
      UPDATE public.applications a
         SET status = 'rejected', closed_reason = 'offer_expired'
       WHERE a.job_id = _job_id
         AND a.helper_id = ANY (COALESCE(v_gone, '{}'::uuid[]))
         AND a.status IN ('accepted', 'rejected')
         AND a.closed_reason IS NULL;
      INSERT INTO public.notifications (user_id, title, message, type, link, job_id)
      SELECT m,
             'Your offer closed',
             'The rest of the crew finished "' || COALESCE(v_title, 'the job')
               || '" before you confirmed your spot, so the offer closed. No strike.',
             'expired',
             '/jobs?job=' || _job_id::text,
             _job_id
        FROM unnest(COALESCE(v_gone, '{}'::uuid[])) AS m
       WHERE m IS NOT NULL;

      SELECT count(*) INTO v_left
        FROM public.group_job_helpers g
       WHERE g.job_id = _job_id
         AND g.helper_completed_at IS NULL;
      IF v_left > 0 THEN
        RAISE EXCEPTION 'crew_changed_under_completion' USING ERRCODE = 'LHC01';
      END IF;

      -- An under-filled crew is still 'open' (only the last slot books it):
      -- close its staffing first, so the job reads as booked by the crew that
      -- did the work and the poster's approval sees a live job.
      IF v_filled < v_needed THEN
        UPDATE public.jobs
           SET status = 'accepted'
         WHERE id = _job_id
           AND status = 'open';
      END IF;
      -- The transaction-local flag enforce_helper_completion_gates reads; it
      -- admits THIS write on a group job only and is dropped right after.
      PERFORM set_config('app.group_rollup_rpc', '1', true);
      UPDATE public.jobs
         SET helper_completed_at = v_now
       WHERE id = _job_id
         AND helper_completed_at IS NULL
         AND status IN ('accepted', 'in_progress', 'revision_requested');
      PERFORM set_config('app.group_rollup_rpc', '0', true);
      v_job_complete := true;
    EXCEPTION WHEN SQLSTATE 'LHC01' THEN
      -- Someone confirmed while the roll-up ran: they now count, and the crew
      -- completes on their Done. Nothing above this block is undone.
      PERFORM set_config('app.group_rollup_rpc', '0', true);
      v_job_complete := false;
    END;
  END IF;

  -- CHANGED 20261206175918 (JOB-497): the poster hears it, by name. The part that finishes the crew sends ONE notice
  -- that says so, with the approve-by time the single job's notice gives (helper_completed_at + 24 hours, Louisiana
  -- time). A job that still carries a lead in jobs.helper_id already hears the roll-up from
  -- notify_poster_on_status_change, so it gets the member notice only.
  SELECT j.title, j.customer_id, j.helper_id, j.helper_completed_at INTO v_job FROM public.jobs j WHERE j.id = _job_id;
  IF v_job.customer_id IS NOT NULL THEN
    SELECT public.member_display_name(p.full_name, 'A crew member') INTO v_name
      FROM public.profiles p WHERE p.user_id = v_uid;
    v_name := COALESCE(v_name, 'A crew member');
    IF v_job_complete AND v_job.helper_id IS NULL AND v_job.helper_completed_at IS NOT NULL THEN
      INSERT INTO public.notifications (user_id, title, message, type, link, job_id)
      VALUES (
        v_job.customer_id,
        'Your crew finished',
        'Your crew finished "' || COALESCE(v_job.title, 'your job') || '". Next: check the work and approve by '
          || to_char((v_job.helper_completed_at + interval '24 hours') AT TIME ZONE 'America/Chicago',
                     'Dy, Mon FMDD "at" FMHH12:MI AM')
          || '. If you don''t, our team reviews it and tells you what happens next.',
        'work_status',
        '/posts?job=' || _job_id::text,
        _job_id
      );
    ELSE
      INSERT INTO public.notifications (user_id, title, message, type, link, job_id)
      VALUES (
        v_job.customer_id,
        v_name || ' finished their part',
        v_name || ' finished their part of "' || COALESCE(v_job.title, 'your job') || '". Next: confirm their work.',
        'work_status',
        '/posts?job=' || _job_id::text,
        _job_id
      );
    END IF;
  END IF;

  RETURN jsonb_build_object(
    'already_done', false,
    'helper_completed_at', v_now,
    'crew_remaining', v_remaining,
    'job_complete', v_job_complete
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.rpc_group_member_mark_done(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_group_member_mark_done(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.rpc_poster_confirm_member_arrival(_job_id uuid, _helper_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_slot uuid;
  v_row record;
  v_customer uuid;
  v_status text;
  v_now timestamptz := now();
  v_stamp timestamptz;
  v_title text;
  v_name text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  SELECT j.customer_id, j.status::text INTO v_customer, v_status
    FROM public.jobs j WHERE j.id = _job_id;
  IF v_customer IS DISTINCT FROM v_uid THEN
    RAISE EXCEPTION 'not_the_poster' USING ERRCODE = '42501';
  END IF;
  IF v_status NOT IN ('accepted', 'in_progress', 'revision_requested') THEN
    RAISE EXCEPTION 'job_not_active' USING ERRCODE = '23514';
  END IF;

  v_slot := public.group_member_slot(_job_id, _helper_id);
  IF v_slot IS NULL THEN
    RAISE EXCEPTION 'not_on_this_crew' USING ERRCODE = 'PT404';
  END IF;

  SELECT * INTO v_row FROM public.group_job_helpers WHERE id = v_slot FOR UPDATE;

  -- The poster confirms an arrival that EXISTS. Under the 2026-09-19 rule a
  -- Helpr can always record one, so there is no case where this is unreachable.
  IF v_row.helper_arrived_at IS NULL THEN
    RAISE EXCEPTION 'arrival_confirm_before_arrival' USING ERRCODE = '23514',
      HINT = 'That Helpr has not marked arrived yet.';
  END IF;

  UPDATE public.group_job_helpers
     SET poster_confirmed_arrival_at = COALESCE(poster_confirmed_arrival_at, v_now),
         poster_confirmed_working_at = COALESCE(poster_confirmed_working_at, v_now)
   WHERE id = v_slot
   RETURNING poster_confirmed_arrival_at INTO v_stamp;

  -- CHANGED 20261206175918 (JOB-497): the member hears it, once (the tap that set the stamp).
  IF v_row.poster_confirmed_arrival_at IS NULL AND _helper_id IS NOT NULL THEN
    SELECT j.title INTO v_title FROM public.jobs j WHERE j.id = _job_id;
    SELECT public.member_display_name(p.full_name, 'The person who posted this job') INTO v_name
      FROM public.profiles p WHERE p.user_id = v_uid;
    v_name := COALESCE(v_name, 'The person who posted this job');
    INSERT INTO public.notifications (user_id, title, message, type, link, job_id)
    VALUES (
      _helper_id,
      'You''re confirmed on site',
      v_name || ' confirmed you arrived for "' || COALESCE(v_title, 'the job') || '". You can finish your part.',
      'job_updates',
      '/jobs?job=' || _job_id::text,
      _job_id
    );
  END IF;

  RETURN jsonb_build_object('poster_confirmed_arrival_at', v_stamp);
END;
$function$;

REVOKE ALL ON FUNCTION public.rpc_poster_confirm_member_arrival(_job_id uuid, _helper_id uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_poster_confirm_member_arrival(_job_id uuid, _helper_id uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.helper_cancel_booking(p_job_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_job record;
  v_starts_at timestamptz;
  v_result jsonb;
  v_slot_id uuid;
  v_slot_completed_at timestamptz;
  v_slot_confirmed_at timestamptz;
  v_slot_on_the_way_at timestamptz;
  v_slot_arrived_at timestamptz;
  v_remaining int;
  v_released date[];
BEGIN
  -- Q737: a series visit is cancelled under its series' lock, taken BEFORE the
  -- visit's, the order claim_series_dates / offer_series_dates /
  -- give_up_series_dates / end_recurring_series all use (parent, then visit).
  -- Visit-first deadlocked against a claim of the same date: the claim held
  -- the parent and waited on the visit while series_release_dates' writes
  -- (the release row, the series notifications) needed a key-share lock on the
  -- parent. parent_job_id never changes once a visit exists; a one-off job
  -- has none, so this locks nothing for it.
  PERFORM 1 FROM public.jobs pj
   WHERE pj.id = (SELECT c.parent_job_id FROM public.jobs c WHERE c.id = p_job_id)
   FOR UPDATE;

  SELECT j.id, j.title, j.customer_id, j.helper_id, j.status,
         j.date_needed, j.start_time, j.helper_completed_at, j.helper_confirmed_at,
         j.is_group_job, j.helpers_needed,
         j.parent_job_id, j.recurrence_days
    INTO v_job
    FROM public.jobs j
   WHERE j.id = p_job_id
   FOR UPDATE;

  IF v_job.id IS NULL THEN
    RAISE EXCEPTION 'job_not_found';
  END IF;

  IF v_job.is_group_job IS TRUE THEN
    -- CHANGED 20261206175918 (JOB-498): also the caller's own set-out and arrival stamps.
    SELECT g.id, g.helper_completed_at, g.helper_confirmed_at, g.helper_on_the_way_at, g.helper_arrived_at
      INTO v_slot_id, v_slot_completed_at, v_slot_confirmed_at, v_slot_on_the_way_at, v_slot_arrived_at
      FROM public.group_job_helpers g
     WHERE g.job_id = v_job.id AND g.helper_id = auth.uid()
     FOR UPDATE;
  END IF;

  v_starts_at := ((v_job.date_needed + COALESCE(v_job.start_time, '00:00'::time))
                    AT TIME ZONE 'America/Chicago');

  -- ── THE CREW BRANCH (20260925140148) ─────────────────────────────────────
  -- Membership is the caller's roster slot, not jobs.helper_id (the lead). A
  -- group job's lead with no slot (hired before the roster existed) falls
  -- through to the single-helper path below, which is the job they hold.
  IF v_job.is_group_job IS TRUE
     AND (v_slot_id IS NOT NULL OR v_job.helper_id IS DISTINCT FROM auth.uid()) THEN
    IF v_slot_id IS NULL THEN
      RAISE EXCEPTION 'not_authorized';
    END IF;
    -- 'open' included: a crew that is still staffing already holds the
    -- members hired so far. Q706: a member has COMMITTED only once they
    -- confirmed their own spot (rpc_group_member_confirm); before that,
    -- leaving costs them nothing, as it costs the poster no fee.
    -- CHANGED 20261206175918 (JOB-498): the crew-wide status flips to in_progress on the FIRST member's
    -- "I'm on my way", which used to lock every other member in. A member is judged on their OWN slot: not set out,
    -- not arrived (the start-time check below still applies to everyone).
    IF v_job.status::text NOT IN ('open', 'accepted', 'in_progress') THEN
      RAISE EXCEPTION 'not_cancellable'
        USING HINT = 'Only a booked job that has not started can be cancelled this way.';
    END IF;
    IF v_slot_on_the_way_at IS NOT NULL OR v_slot_arrived_at IS NOT NULL THEN
      RAISE EXCEPTION 'not_cancellable'
        USING HINT = 'You already set out for this job, so you can''t leave the crew now. Message the person who posted it.';
    END IF;
    -- Leaving would drop a part this Helpr already marked done out of the
    -- roll-up that pays the crew.
    IF v_slot_completed_at IS NOT NULL THEN
      RAISE EXCEPTION 'not_cancellable'
        USING HINT = 'You already marked your part done, so you can''t leave this job. Message the person who posted it or open a dispute.';
    END IF;

    IF v_starts_at IS NOT NULL AND now() >= v_starts_at THEN
      RAISE EXCEPTION 'job_already_started'
        USING HINT = 'The scheduled start has passed — contact the person who posted it or support.';
    END IF;

    -- Owner decision Q407 (11): a strike only within 24 hours of the start.
    -- Q706: and only for a member who confirmed their spot.
    IF v_slot_confirmed_at IS NULL THEN
      v_result := jsonb_build_object('action', 'none', 'reason', 'spot_never_confirmed');
    ELSIF public.is_late_cancellation(true, EXTRACT(EPOCH FROM (v_starts_at - now())) / 3600.0) THEN
      v_result := public.apply_job_denial_consequence(
        auth.uid(), v_job.id,
        'Cancelled after committing to: "' || COALESCE(v_job.title, 'Unknown') || '"');
    ELSE
      v_result := jsonb_build_object('action', 'none', 'reason', 'more_than_24h_before_start');
    END IF;

    -- trg_sync_job_after_roster_departure rejects this Helpr's application
    -- and, when they were the lead, moves or clears the lead together with
    -- its confirmation stamps, response deadline and reminder sent-ats.
    DELETE FROM public.group_job_helpers WHERE id = v_slot_id;

    SELECT count(*) INTO v_remaining
      FROM public.group_job_helpers g
     WHERE g.job_id = v_job.id;

    -- Q1378 (owner 2026-10-05): THE REST CARRY ON. A booked crew stays
    -- booked when a member leaves: the members left can still set out, arrive
    -- and finish (those RPCs need accepted or in_progress), their shares are
    -- paid as normal, the empty spot's share is refunded to the poster when
    -- the job pays out (process-scheduled-payouts, crew_completes_when_hired_done),
    -- and the poster may refill the spot before the start
    -- (accept_group_application). Only a crew with NOBODY left reopens.
    IF v_job.status::text = 'accepted' AND v_remaining = 0 THEN
      UPDATE public.jobs
         SET status = 'open'
       WHERE id = v_job.id;
    END IF;

    INSERT INTO public.notifications (user_id, title, message, type, link, job_id)
    VALUES (
      v_job.customer_id,
      'A Helpr left your crew',
      'One of your Helprs can''t make "' || COALESCE(v_job.title, 'your job')
        -- Q1-29 review (JOB-498): a crew already in_progress cannot take a new hire (accept_group_application,
        -- 20261103025348, admits only open/accepted), so that notice makes no hiring promise.
        || CASE WHEN v_job.status::text = 'accepted' AND v_remaining > 0
             THEN '". The rest of your crew is still on. You can hire someone from your applicants for the open spot before it starts; if it stays empty, that spot''s share is refunded to you once the job is done.'
             WHEN v_job.status::text = 'in_progress' AND v_remaining > 0
             THEN '". The rest of your crew is still on. If the spot stays empty, that spot''s share is refunded to you once the job is done.'
             ELSE '" — their spot is open to everyone again.'
           END,
      'warning',
      '/posts?job=' || v_job.id::text,
      v_job.id
    );

    RETURN v_result;
  END IF;

  -- ── THE SINGLE-HELPER PATH ───────────────────────────────────────────────
  IF v_job.helper_id IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'not_authorized';
  END IF;
  IF v_job.status <> 'accepted' THEN
    RAISE EXCEPTION 'not_cancellable'
      USING HINT = 'Only a booked job that has not started can be cancelled this way.';
  END IF;
  -- Q706: an offer the Helpr has not accepted is not a booking. Its way out is
  -- decline_job_offer, which carries the offer's own rule (no strike while
  -- payout setup is unfinished, Q1180); this path struck it as "cancelled
  -- after committing" with no commitment.
  IF v_job.helper_confirmed_at IS NULL THEN
    RAISE EXCEPTION 'offer_not_accepted'
      USING HINT = 'You haven''t accepted this offer, so there''s no booking to cancel. Decline the offer instead.';
  END IF;
  -- Reopening would hand the next Helpr this one's done stamp.
  IF v_job.helper_completed_at IS NOT NULL THEN
    RAISE EXCEPTION 'not_cancellable'
      USING HINT = 'You already marked this job done, so it can''t be cancelled. Message the person who posted it or open a dispute.';
  END IF;

  -- Once the start has passed this is a no-show question, not a cancellation.
  IF v_starts_at IS NOT NULL AND now() >= v_starts_at THEN
    RAISE EXCEPTION 'job_already_started'
      USING HINT = 'The scheduled start has passed — contact the person who posted it or support.';
  END IF;

  -- Owner decisions Q407 (6) and (11): a strike only within 24 hours of the
  -- start, for a series visit and a one-time job alike.
  IF public.is_late_cancellation(true, EXTRACT(EPOCH FROM (v_starts_at - now())) / 3600.0) THEN
    v_result := public.apply_job_denial_consequence(
      auth.uid(), v_job.id,
      'Cancelled after committing to: "' || COALESCE(v_job.title, 'Unknown') || '"');
  ELSE
    v_result := jsonb_build_object('action', 'none', 'reason', 'more_than_24h_before_start');
  END IF;

  -- CHANGED 20261031013445: the close says why (closed_reason 'helper_cancelled').
  UPDATE public.applications
     SET status = 'rejected',
         closed_reason = 'helper_cancelled'
   WHERE job_id = v_job.id AND helper_id = auth.uid() AND status = 'accepted';

  -- Reopen with a clean slate for the next helper: confirmation stamps and
  -- the reminder sent-ats reset so the day-of machinery runs fresh.
  -- Q402: the reminder sent-ats are not on the Helpr column whitelist; this
  -- flag lets this one UPDATE clear them (enforce_helper_jobs_column_whitelist).
  PERFORM set_config('app.helper_cancel_rpc', '1', true);
  UPDATE public.jobs
     SET status = 'open',
         helper_id = NULL,
         response_deadline = NULL,
         helper_confirmed_at = NULL,
         helper_dayof_confirmed_at = NULL,
         dayof_confirm_reminder_sent_at = NULL,
         dayof_unanswered_poster_alert_sent_at = NULL,
         start_reminder_sent_at = NULL
   WHERE id = v_job.id;
  PERFORM set_config('app.helper_cancel_rpc', '0', true);

  IF v_job.parent_job_id IS NOT NULL THEN
    -- The date goes back to the series: the poster and the other Helprs on it
    -- are told by series_release_dates.
    v_released := public.series_release_dates(v_job.parent_job_id, auth.uid(), ARRAY[v_job.date_needed], 'visit_cancelled',
                                              v_job.title, v_job.customer_id);
    -- Review LOW-1: nothing released (this Helpr held no hold on the date,
    -- e.g. legacy data) must still reach the poster, who can offer it.
    IF COALESCE(cardinality(v_released), 0) = 0 AND v_job.customer_id IS NOT NULL THEN
      INSERT INTO public.notifications (user_id, title, message, type, link, job_id)
      VALUES (
        v_job.customer_id,
        'Your Helpr cancelled',
        format('Your Helpr can''t make "%s" on %s. The visit stays paid for: offer the date to someone new from the series card. If nobody takes it, most of what you paid comes back to your card.',
               COALESCE(v_job.title, 'your series'), to_char(v_job.date_needed, 'FMDy FMMon FMDD')),
        'warning',
        '/posts?job=' || v_job.parent_job_id::text,
        v_job.parent_job_id
      );
    END IF;
  ELSE
    INSERT INTO public.notifications (user_id, title, message, type, link)
    VALUES (
      v_job.customer_id,
      'Your Helpr cancelled',
      'Your Helpr can''t make "' || COALESCE(v_job.title, 'your job')
        || '" — it''s open to everyone again. Your payment stays protected for whoever you pick next.',
      'warning',
      '/posts?job=' || v_job.id::text
    );
  END IF;

  RETURN v_result;
END;
$function$;

REVOKE ALL ON FUNCTION public.helper_cancel_booking(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.helper_cancel_booking(uuid) TO authenticated, service_role;
