-- Fix queue 1203, packet Q1-18 (Declutter: Helpr delivery and seller delivers). Three findings, one migration.
--
-- DEC-196 (High): helpr_task_sweep's no-show loop struck the Helpr and re-posted the delivery 2 hours after the pickup
--   time even when the seller had tapped "Handed over" for that Helpr (handed_over_to = helpr_id), and
--   helpr_task_picked_up still refused the Helpr's photo more than 200 m from the stored pickup point (not_at_pickup),
--   so a wrong pin, GPS off or a Helpr who drove off before tapping ended in a strike while the item sat in their car.
--   Now: (a) the sweep never strikes or re-posts a handed-over task. It tells the Helpr once to tap Picked up and tells
--   our team once (no admin notice for test data), marked by handover_nudged_for (the Helpr told, so a later Helpr on
--   the same task is told again). No problem row is opened: an open problem holds the task (helpr_task_source_held)
--   and helpr_task_picked_up would then refuse Picked up with problem_open. (b) helpr_task_picked_up takes the photo
--   at any distance once the seller handed it over to this Helpr, and logs the distance (or that there was no
--   location). Every other check (party, status, held, too_early, photo uploaded) is unchanged.
--   Fix (3) of the finding (clearing handed_over_* in helpr_task_reopen) is left out: the second checker found it only
--   tidying (helpr_task_view and helpr_my_route read handed_over_at only when handed_over_to is the CURRENT Helpr).
--
-- DEC-203 (Medium, missing build): nothing reminded the Helpr or the seller before a booked Helpr pickup, though a
--   missed pickup costs the Helpr a strike. Now helpr_task_sweep sends a 24-hour and a 1-hour reminder to both
--   (declutter_pickups notices, strict: a reminder that cannot be written is retried next run). The marks
--   (pickup_reminded_hours) count only for the Helpr and pickup time they were sent for (pickup_reminded_for =
--   '<helpr_id>@<epoch of pickup_slot_start>'), so a re-post (helpr_task_reopen), a new Helpr or the seller's moved
--   pickup (helpr_task_seller_move_pickup) starts with none sent, without restating those functions. A Helpr who
--   booked inside a window is not reminded of a time they just picked. Test tasks (is_seed) are skipped; a test
--   counterpart never notifies a real member (declutter_notify_strict's own rule).
--
-- DEC-201 (High): a Helpr's finished delivery read "Decided as damaged in delivery. Not paid." for every 'failed'
--   task, though four paths close a task as failed, each with its own close_note (measured in the repo's newest
--   definitions: declutter_admin_decide_delivery_damage 'Damaged in delivery'; declutter_admin_decide_stuck_delivery
--   and declutter_admin_decide_problem 'Decided as the Helpr''s fault'; helpr_task_customer_confirm 'The buyer
--   collected it from the Helpr'; declutter_delivery_return_finish 'The Helpr could not finish'), and a no-fault return
--   confirms the task with no drop-off. helpr_my_tasks() gains end_reason: damaged, helpr_fault, buyer_collected,
--   back_with_seller, returned_paid (confirmed, never delivered, returned to the seller), or NULL. Everything else is
--   20261203200820's body unchanged. A RETURNS TABLE shape cannot change under CREATE OR REPLACE, so it is dropped and
--   created again in this transaction with its grants restated.
--
-- MONEY: none moves differently. No strike is given for a handed-over task (the item is with the Helpr); the money
--   stays held until Picked up, the drop-off and the buyer's confirm, as before. AUTHZ: unchanged (same party checks,
--   grants restated). REPLAY-SAFE: ADD COLUMN IF NOT EXISTS, DROP FUNCTION IF EXISTS + CREATE, CREATE OR REPLACE;
--   applied 3x in PGlite: src/test/pglite/helprDeliveryHandoverRemindersEndReason.pglite.mjs (and the sweep's clock
--   proof, src/test/pglite/helprTaskSweepClock.pglite.mjs).

-- ---------------------------------------------------------------------------
-- 1. The columns (DEC-196, DEC-203).
ALTER TABLE public.helpr_tasks ADD COLUMN IF NOT EXISTS pickup_reminded_hours integer[] NOT NULL DEFAULT '{}'::integer[];
ALTER TABLE public.helpr_tasks ADD COLUMN IF NOT EXISTS pickup_reminded_for text;
ALTER TABLE public.helpr_tasks ADD COLUMN IF NOT EXISTS handover_nudged_for uuid;

-- ---------------------------------------------------------------------------
-- 2. helpr_my_tasks (DEC-201): restated from 20261203200820_helpr_my_tasks_payout_amount.sql plus end_reason.
DROP FUNCTION IF EXISTS public.helpr_my_tasks();

CREATE FUNCTION public.helpr_my_tasks()
RETURNS TABLE (task_id uuid, status text, size text, title text, pickup_area text, dropoff_area text,
               trip_miles integer, take_home_cents integer, pickup_slot_start timestamptz, payout_status text,
               ended_at timestamptz, amount_cents integer, end_reason text)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
  SELECT t.id, t.status, t.size, t.title, t.pickup_area, t.dropoff_area, t.trip_miles, public.helpr_payout_round_down_cents(t.pay_cents - t.fee_cents),
         t.pickup_slot_start, p.status,
         CASE WHEN t.status IN ('open', 'accepted', 'picked_up', 'delivered') THEN NULL
              ELSE COALESCE(t.confirmed_at, t.closed_at, t.updated_at) END,
         p.amount_cents,
         -- NEW (DEC-201): how it ended, from the close_note each closing path writes.
         CASE WHEN t.status = 'failed' AND t.close_note = 'Damaged in delivery' THEN 'damaged'
              WHEN t.status = 'failed' AND t.close_note = 'Decided as the Helpr''s fault' THEN 'helpr_fault'
              WHEN t.status = 'failed' AND t.close_note = 'The buyer collected it from the Helpr' THEN 'buyer_collected'
              WHEN t.status = 'failed' AND t.close_note = 'The Helpr could not finish' THEN 'back_with_seller'
              WHEN t.status = 'confirmed' AND t.delivered_at IS NULL AND t.returned_at IS NOT NULL THEN 'returned_paid'
         END
    FROM public.helpr_tasks t
    LEFT JOIN public.helpr_task_payouts p ON p.task_id = t.id
   WHERE t.helpr_id = v_uid
     AND (t.status IN ('accepted', 'picked_up', 'delivered') OR t.updated_at > now() - interval '30 days')
   ORDER BY (t.status IN ('accepted', 'picked_up', 'delivered')) DESC, t.pickup_slot_start
   LIMIT 100;
END;
$fn$;

REVOKE ALL ON FUNCTION public.helpr_my_tasks() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.helpr_my_tasks() TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 3. helpr_task_picked_up (DEC-196): restated from 20261104175521_q2390_last_member_not_found_is_404.sql.
CREATE OR REPLACE FUNCTION public.helpr_task_picked_up(p_task_id uuid, p_photo_path text, p_lat numeric, p_lng numeric)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  t public.helpr_tasks;
  v_m integer;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  t := public.helpr_task_lock(p_task_id);
  IF t.helpr_id IS DISTINCT FROM v_uid THEN
    RAISE EXCEPTION 'task_not_found' USING ERRCODE = 'PT404';
  END IF;
  IF t.status = 'picked_up' THEN
    RETURN jsonb_build_object('result', 'already_picked_up');
  END IF;
  IF t.status <> 'accepted' THEN
    RAISE EXCEPTION 'task_not_active' USING ERRCODE = '55000';
  END IF;
  IF public.helpr_task_source_held(t.source_kind, t.source_id) THEN
    RAISE EXCEPTION 'problem_open' USING ERRCODE = '55000';
  END IF;
  -- 20261030012018 (audit 1c #1): not before 30 minutes ahead of the booked pickup, unless the seller
  -- tapped "Handed over" for this Helpr. A NULL slot (never left by helpr_task_accept) is refused too.
  IF t.handed_over_to IS DISTINCT FROM v_uid
     AND (t.pickup_slot_start IS NULL OR now() < t.pickup_slot_start - interval '30 minutes') THEN
    RAISE EXCEPTION 'too_early' USING ERRCODE = '55000',
      HINT = 'You can mark it picked up 30 minutes before the pickup time, or once the seller taps Handed over.';
  END IF;
  IF NOT public.helpr_task_photo_ok(t.id, v_uid, p_photo_path) THEN
    RAISE EXCEPTION 'photo_not_uploaded' USING ERRCODE = '22023';
  END IF;
  -- CHANGED (DEC-196): once the seller tapped "Handed over" for this Helpr, the seller's word is the evidence: the
  -- photo is taken at any distance (a wrong map pin, GPS off, or a Helpr who drove off before tapping), and the
  -- distance, or that there was none, is logged. Otherwise the photo is taken at the pickup point (<= 200 m).
  IF t.handed_over_to IS NOT DISTINCT FROM v_uid THEN
    IF p_lat IS NOT NULL AND p_lng IS NOT NULL AND p_lat BETWEEN -90 AND 90 AND p_lng BETWEEN -180 AND 180 THEN
      v_m := public.helpr_task_distance_m(p_lat, p_lng, t.pickup_lat, t.pickup_lng);
    END IF;
  ELSE
    IF p_lat IS NULL OR p_lng IS NULL OR p_lat NOT BETWEEN -90 AND 90 OR p_lng NOT BETWEEN -180 AND 180 THEN
      RAISE EXCEPTION 'location_required' USING ERRCODE = '22023';
    END IF;
    v_m := public.helpr_task_distance_m(p_lat, p_lng, t.pickup_lat, t.pickup_lng);
    IF v_m IS NULL OR v_m > 200 THEN
      RAISE EXCEPTION 'not_at_pickup' USING ERRCODE = '22023', HINT = 'Take the photo at the pickup address.';
    END IF;
  END IF;
  UPDATE public.helpr_tasks SET status = 'picked_up', picked_up_at = now(), pickup_photo_path = p_photo_path, updated_at = now()
   WHERE id = t.id AND status = 'accepted';
  PERFORM public.helpr_task_log(t.id, 'picked_up', v_uid,
    CASE WHEN t.handed_over_to IS NOT DISTINCT FROM v_uid
         THEN COALESCE(v_m::text || ' m', 'no location') || '; the seller handed it over'
         ELSE v_m::text || ' m' END);
  PERFORM public.helpr_task_source_event(t.id, 'picked_up', NULL);
  RETURN jsonb_build_object('result', 'picked_up', 'distance_m', v_m);
END;
$fn$;

REVOKE ALL ON FUNCTION public.helpr_task_picked_up(uuid, text, numeric, numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.helpr_task_picked_up(uuid, text, numeric, numeric) TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 4. helpr_task_sweep (DEC-196, DEC-203): restated from 20261110205345_push_titles_fit_lock_screen.sql.
CREATE OR REPLACE FUNCTION public.helpr_task_sweep()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  r record;
  t public.helpr_tasks;
  v_unfilled integer := 0;
  v_noshow integer := 0;
  v_auto integer := 0;
  v_in_hand integer := 0;
  v_stuck integer := 0;
  v_o public.declutter_orders;
  a record;
  v_no_answer integer := 0;
  -- NEW (DEC-196, DEC-203): handed over but not marked picked up; pickup reminders.
  v_handed integer := 0;
  v_reminded integer := 0;
  v_key text;
  v_h integer;
BEGIN
  -- NEW (soldstates-5): the seller said the Helpr didn't come and the Helpr didn't answer in 24 hours. A strike, and a
  -- task still booked goes back up for another Helpr. The buyer's money is not refunded: the delivery goes on. An open
  -- problem on the order means Louisiana Helpr already has it: nothing here.
  FOR r IN SELECT x.id FROM public.helpr_tasks x
            WHERE x.seller_no_show_answer_by <= now() AND x.seller_no_show_answered_at IS NULL
              AND x.seller_no_show_settled_at IS NULL ORDER BY x.id LIMIT 200 LOOP
    BEGIN
      t := public.helpr_task_lock(r.id);
      IF t.seller_no_show_answer_by <= now() AND t.seller_no_show_answered_at IS NULL AND t.seller_no_show_settled_at IS NULL
         AND NOT EXISTS (SELECT 1 FROM public.declutter_problems p WHERE p.order_id = t.source_id AND p.status = 'open')
         AND NOT (t.source_kind = 'shop_delivery' AND EXISTS (SELECT 1 FROM public.shop_handovers h WHERE h.order_id = t.source_id AND h.problem_at IS NOT NULL)) THEN
        UPDATE public.helpr_tasks SET seller_no_show_settled_at = now(), updated_at = now() WHERE id = t.id;
        -- Review #4: only a Helpr still booked for it (picked up, cancelled or closed since: no strike).
        IF t.status = 'accepted' THEN
          PERFORM public.helpr_task_give_job_strike(t.helpr_id, 'delivery_no_show', t.id,
            'The seller said you didn''t come for a Helpr delivery pickup, and you didn''t answer within 24 hours');
          -- helpr_task_reopen clears the report, so the next Helpr starts clean (review #3).
          PERFORM public.helpr_task_reopen(t.id, 'helpr_no_show', t.helpr_id, 'the seller said the Helpr did not come; no answer in 24 h');
        END IF;
        v_no_answer := v_no_answer + 1;
      END IF;
    EXCEPTION WHEN OTHERS THEN
      PERFORM public.log_cron_defect('helpr_task_sweep', r.id::text, SQLERRM);
    END;
  END LOOP;
  FOR r IN SELECT x.id FROM public.helpr_tasks x WHERE x.status = 'open' AND x.open_until <= now() ORDER BY x.id LIMIT 200 LOOP
    BEGIN
      t := public.helpr_task_lock(r.id);
      -- An open problem freezes the task: the admin decides the money, never
      -- this sweep (lh-money-escrow re-review #1, 2026-10-16: the late
      -- fall-through close would otherwise refund under the no-fault rule and
      -- leave the problem undecidable).
      IF t.status = 'open' AND t.open_until <= now()
         AND NOT public.helpr_task_source_held(t.source_kind, t.source_id) THEN
        PERFORM public.helpr_task_close(t.id, 'unfilled', 'No Helpr took it in time');
        PERFORM public.helpr_task_source_event(t.id, 'unfilled', NULL);
        v_unfilled := v_unfilled + 1;
      END IF;
    EXCEPTION WHEN OTHERS THEN
      PERFORM public.log_cron_defect('helpr_task_sweep', r.id::text, SQLERRM);
    END;
  END LOOP;
  FOR r IN SELECT x.id FROM public.helpr_tasks x
            WHERE x.status = 'accepted' AND x.pickup_slot_start + interval '2 hours' <= now()
              -- NEW (DEC-196): a handed-over task already answered below is not read again every run.
              AND NOT (x.handed_over_to IS NOT NULL AND x.handed_over_to = x.helpr_id AND x.handover_nudged_for IS NOT DISTINCT FROM x.helpr_id)
            ORDER BY x.id LIMIT 200 LOOP
    BEGIN
      t := public.helpr_task_lock(r.id);
      -- A problem on the source (e.g. the Helpr's "the seller wasn't there")
      -- freezes the task: an admin decides, the Helpr is not a no-show.
      IF t.status = 'accepted' AND t.pickup_slot_start + interval '2 hours' <= now()
         AND NOT public.helpr_task_source_held(t.source_kind, t.source_id)
         AND t.handed_over_to IS NOT NULL AND t.handed_over_to = t.helpr_id THEN
        -- NEW (DEC-196): the seller tapped "Handed over" for this Helpr, so the item is in their car. Never a strike
        -- and never re-posted to a second Helpr. The Helpr is told once to tap Picked up (helpr_task_picked_up takes it
        -- at any distance now), and our team is told once (test data reaches no admin). No problem row: an open
        -- problem holds the task, and Picked up would then be refused.
        IF t.handover_nudged_for IS DISTINCT FROM t.helpr_id THEN
          UPDATE public.helpr_tasks SET handover_nudged_for = t.helpr_id WHERE id = t.id;
          PERFORM public.declutter_notify(t.helpr_id, 'warning', 'Tap Picked up on this delivery',
            format('The seller says they handed you "%s". Take the photo and tap Picked up on your route, wherever you are now.', t.title),
            '/declutter?tab=deliver', t.pickup_contact_id);
          IF NOT (t.is_seed OR public.is_test_subject(t.customer_id) OR public.is_test_subject(t.pickup_contact_id) OR public.is_test_subject(t.helpr_id)) THEN
            FOR a IN SELECT DISTINCT ur.user_id FROM public.user_roles ur WHERE ur.role = 'admin' LOOP
              PERFORM public.declutter_notify(a.user_id, 'warning', 'Handed over, not marked picked up',
                'The seller handed a delivery to the Helpr 2 hours ago and the Helpr hasn''t tapped Picked up. No strike was given.', '/admin');
            END LOOP;
          END IF;
          v_handed := v_handed + 1;
        END IF;
      ELSIF t.status = 'accepted' AND t.pickup_slot_start + interval '2 hours' <= now()
         AND NOT public.helpr_task_source_held(t.source_kind, t.source_id) THEN
        PERFORM public.helpr_task_reopen(t.id, 'helpr_no_show', t.helpr_id, 'not picked up 2 h after the pickup time');
        PERFORM public.helpr_task_give_job_strike(t.helpr_id, 'delivery_no_show', t.id,
          'Did not pick up a Helpr delivery within 2 hours of the pickup time');
        v_noshow := v_noshow + 1;
      END IF;
    EXCEPTION WHEN OTHERS THEN
      PERFORM public.log_cron_defect('helpr_task_sweep', r.id::text, SQLERRM);
    END;
  END LOOP;
  -- NEW (DEC-203): a reminder before a booked Helpr pickup, 24 hours and 1 hour ahead, to the Helpr and to the seller
  -- (a missed pickup costs the Helpr a strike, above). One per run per task: the nearest one due, and a 1-hour one marks
  -- the 24-hour one sent too, so "tomorrow" never comes after "in an hour". The marks belong to one Helpr and one pickup
  -- time (pickup_reminded_for): a re-post, a new Helpr or a moved pickup time starts with none sent. A Helpr who booked
  -- inside the window already knows the time: marked, not sent. The notices are strict, so one that cannot be written
  -- rolls its mark back and the next run retries it. A test task reaches nobody; a test counterpart never notifies a
  -- real member (declutter_notify_strict).
  FOR r IN SELECT x.id FROM public.helpr_tasks x
            WHERE x.status = 'accepted' AND x.helpr_id IS NOT NULL
              AND x.pickup_slot_start > now() AND x.pickup_slot_start <= now() + interval '24 hours'
              AND NOT (x.pickup_reminded_for IS NOT DISTINCT FROM (x.helpr_id::text || '@' || extract(epoch FROM x.pickup_slot_start)::bigint::text)
                       AND 1 = ANY (x.pickup_reminded_hours))
              AND x.is_seed IS NOT TRUE
            ORDER BY x.pickup_slot_start LIMIT 500 LOOP
    BEGIN
      t := public.helpr_task_lock(r.id);
      CONTINUE WHEN t.status <> 'accepted' OR t.helpr_id IS NULL OR t.pickup_slot_start IS NULL OR t.pickup_slot_start <= now()
        OR t.pickup_slot_start > now() + interval '24 hours' OR public.helpr_task_source_held(t.source_kind, t.source_id);
      v_key := t.helpr_id::text || '@' || extract(epoch FROM t.pickup_slot_start)::bigint::text;
      v_h := CASE WHEN t.pickup_slot_start <= now() + interval '1 hour' THEN 1 ELSE 24 END;
      CONTINUE WHEN t.pickup_reminded_for IS NOT DISTINCT FROM v_key AND v_h = ANY (t.pickup_reminded_hours);
      UPDATE public.helpr_tasks
         SET pickup_reminded_for = v_key,
             pickup_reminded_hours = CASE WHEN v_h = 1 THEN ARRAY[1, 24] ELSE ARRAY[24] END
       WHERE id = t.id;
      IF t.accepted_at IS NULL OR t.accepted_at <= t.pickup_slot_start - make_interval(hours => v_h) THEN
        PERFORM public.declutter_notify_strict(t.helpr_id, 'declutter_pickups', 'Pickup coming up',
          format('Pick up "%s" in %s on %s. Take the photo there when you have it.',
                 t.title, t.pickup_area, public.declutter_delivery_when(t.pickup_slot_start)),
          '/declutter?tab=deliver', t.pickup_contact_id);
        PERFORM public.declutter_notify_strict(t.pickup_contact_id, 'declutter_pickups', 'Helpr pickup coming up',
          CASE WHEN t.source_kind = 'shop_delivery'
               THEN format('A Helpr picks up the order on %s. Have it ready.', public.declutter_delivery_when(t.pickup_slot_start))
               ELSE format('A Helpr picks up "%s" on %s. Have it ready.', t.title, public.declutter_delivery_when(t.pickup_slot_start)) END,
          CASE WHEN t.source_kind = 'shop_delivery' THEN '/shops/dashboard' ELSE '/declutter?tab=selling' END, t.helpr_id);
        v_reminded := v_reminded + 1;
      END IF;
    EXCEPTION WHEN OTHERS THEN
      PERFORM public.log_cron_defect('helpr_task_sweep', r.id::text, SQLERRM);
    END;
  END LOOP;
  FOR r IN SELECT x.id FROM public.helpr_tasks x
            WHERE x.status = 'delivered' AND x.delivered_at + interval '24 hours' <= now() ORDER BY x.id LIMIT 200 LOOP
    BEGIN
      t := public.helpr_task_lock(r.id);
      IF t.status = 'delivered' AND t.delivered_at + interval '24 hours' <= now()
         AND NOT public.helpr_task_source_held(t.source_kind, t.source_id) THEN
        PERFORM public.helpr_task_source_event(t.id, 'confirmed', 'auto');
        v_auto := v_auto + 1;
      END IF;
    EXCEPTION WHEN OTHERS THEN
      PERFORM public.log_cron_defect('helpr_task_sweep', r.id::text, SQLERRM);
    END;
  END LOOP;
  -- BUY-37: picked up, never marked delivered, nobody has said anything. Nudged 24 hours after the pickup, then weekly.
  -- No money moves and no strike: the money stays held (owner 10-30, "Nobody taps at all: hold the money"). An open
  -- problem means an admin already has it. Test data reaches nobody.
  FOR r IN SELECT x.id FROM public.helpr_tasks x
            WHERE x.status = 'picked_up' AND x.picked_up_at + interval '24 hours' <= now()
              AND x.stuck_stage IS NULL
              AND (x.in_hand_nudged_at IS NULL OR x.in_hand_nudged_at + interval '7 days' <= now())
              AND NOT public.helpr_task_source_held(x.source_kind, x.source_id)
              AND x.is_seed IS NOT TRUE
              AND NOT EXISTS (SELECT 1 FROM public.test_accounts ta WHERE ta.user_id IN (x.customer_id, x.pickup_contact_id, x.helpr_id))
              AND NOT EXISTS (SELECT 1 FROM public.profiles pr WHERE pr.user_id IN (x.customer_id, x.pickup_contact_id, x.helpr_id) AND pr.is_seed)
            ORDER BY x.id LIMIT 200 LOOP
    BEGIN
      t := public.helpr_task_lock(r.id);
      IF t.status = 'picked_up' AND t.picked_up_at + interval '24 hours' <= now()
         AND (t.in_hand_nudged_at IS NULL OR t.in_hand_nudged_at + interval '7 days' <= now())
         AND NOT public.helpr_task_source_held(t.source_kind, t.source_id) THEN
        UPDATE public.helpr_tasks SET in_hand_nudged_at = now() WHERE id = t.id;
        PERFORM public.helpr_task_source_event(t.id, 'still_in_hand', NULL);
        v_in_hand := v_in_hand + 1;
      END IF;
    EXCEPTION WHEN OTHERS THEN
      PERFORM public.log_cron_defect('helpr_task_sweep', r.id::text, SQLERRM);
    END;
  END LOOP;
  -- BUY-36: the clocks on a delivery the Helpr can't finish. A problem freezes them all: an admin decides.
  FOR r IN SELECT x.id FROM public.helpr_tasks x
            WHERE x.status = 'picked_up'
              AND ((x.stuck_stage = 'waiting_fix' AND x.stuck_fix_by <= now())
                OR (x.stuck_stage = 'returned' AND x.return_answer_by <= now())
                OR (x.stuck_stage IN ('returning', 'collecting') AND x.stuck_return_by <= now())
                OR (x.stuck_stage = 'awaiting_choice' AND x.stuck_choice_by <= now()))
              AND NOT public.helpr_task_source_held(x.source_kind, x.source_id)
            ORDER BY x.id LIMIT 200 LOOP
    BEGIN
      t := public.helpr_task_lock(r.id);
      CONTINUE WHEN t.status <> 'picked_up' OR public.helpr_task_source_held(t.source_kind, t.source_id);
      IF t.stuck_stage = 'waiting_fix' AND t.stuck_fix_by <= now() THEN
        -- Not fixed in 24 hours: as a failed retry.
        UPDATE public.helpr_tasks SET stuck_stage = 'returning', stuck_return_by = now() + interval '48 hours', updated_at = now() WHERE id = t.id;
        PERFORM public.declutter_notify(t.helpr_id, 'info', 'Take it back to the seller',
          format('The buyer didn''t fix the delivery of "%s". Take it back to the seller within 48 hours, and you''re paid for the trip.', t.title),
          '/declutter?tab=deliver', t.customer_id);
        PERFORM public.declutter_notify(t.customer_id, 'declutter_pickups', 'The delivery couldn''t be finished',
          format('"%s" goes back to the seller and the sale is cancelled. You get back what you paid, less what the delivery cost, which pays the Helpr for the trip, and less the card cost.', t.title),
          '/declutter?tab=buying', t.helpr_id);
        PERFORM public.declutter_notify(t.pickup_contact_id, 'declutter_sales', 'Your item is coming back',
          format('The Helpr couldn''t leave "%s" and brings it back within 48 hours. Confirm in Selling when you have it.', t.title),
          '/declutter?tab=selling', t.helpr_id);
        v_stuck := v_stuck + 1;
      ELSIF t.stuck_stage = 'returned' AND t.return_answer_by <= now() THEN
        PERFORM public.declutter_delivery_return_finish(t.id);
        v_stuck := v_stuck + 1;
      ELSIF (t.stuck_stage IN ('returning', 'collecting') AND t.stuck_return_by <= now())
         OR (t.stuck_stage = 'awaiting_choice' AND t.stuck_choice_by <= now()) THEN
        -- Nobody finished it: Louisiana Helpr decides, the money held, and no second strike.
        SELECT * INTO v_o FROM public.declutter_orders WHERE id = t.source_id;
        INSERT INTO public.declutter_problems (order_id, reporter_id, reporter_side, reason, note, photo_paths)
        VALUES (t.source_id, t.helpr_id, 'helpr', 'other',
                CASE WHEN t.stuck_stage = 'awaiting_choice' THEN 'The item is back with the seller, and the buyer hasn''t chosen a refund or re-posting in 48 hours.'
                     WHEN t.stuck_stage = 'collecting' THEN 'The buyer was going to collect the item from the Helpr, and 48 hours have passed without it being confirmed.'
                     ELSE 'The Helpr reported they couldn''t finish, and hasn''t brought the item back to the seller in 48 hours.' END,
                '{}');
        PERFORM public.declutter_notify(t.customer_id, 'declutter_pickups', 'Our team is looking at this delivery',
          format('About "%s". The money stays held until our team decides.', t.title), '/declutter?tab=buying', t.helpr_id);
        PERFORM public.declutter_notify(t.pickup_contact_id, 'declutter_sales', 'Our team is looking at this delivery',
          format('About "%s". The money stays held until our team decides.', t.title), '/declutter?tab=selling', t.helpr_id);
        PERFORM public.declutter_notify(t.helpr_id, 'warning', 'Our team is looking at this delivery',
          format('About "%s". Our team decides what happens next.', t.title), '/declutter?tab=deliver', NULL);
        -- A cron has no caller for the gate to read, so test data is skipped here too (20261030150104's rule).
        IF NOT (t.is_seed OR public.is_test_subject(t.customer_id) OR public.is_test_subject(t.pickup_contact_id) OR public.is_test_subject(t.helpr_id)) THEN
          FOR a IN SELECT DISTINCT ur.user_id FROM public.user_roles ur WHERE ur.role = 'admin' LOOP
            PERFORM public.declutter_notify(a.user_id, 'warning', 'Declutter delivery stuck',
              'A delivery a Helpr couldn''t finish has stalled. The money is held until you decide it.', '/admin');
          END LOOP;
        END IF;
        v_stuck := v_stuck + 1;
      END IF;
    EXCEPTION WHEN OTHERS THEN
      PERFORM public.log_cron_defect('helpr_task_sweep', r.id::text, SQLERRM);
    END;
  END LOOP;
  RETURN jsonb_build_object('unfilled', v_unfilled, 'helpr_no_show', v_noshow, 'auto_confirmed', v_auto,
                            'still_in_hand_nudged', v_in_hand, 'seller_report_unanswered', v_no_answer,
                            'stuck_steps', v_stuck, 'handed_over_not_picked_up', v_handed,
                            'pickup_reminders', v_reminded);
END;
$function$;
REVOKE ALL ON FUNCTION public.helpr_task_sweep() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.helpr_task_sweep() TO service_role;
