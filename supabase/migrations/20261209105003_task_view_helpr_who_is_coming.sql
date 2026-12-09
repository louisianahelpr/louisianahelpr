-- FTU-1275 + FTU-0998 (first-time user audit 12-03, Medium + Low; fix queue Q3-19): the seller and the buyer got only
-- the Helpr's first name for the stranger coming to their door: no photo, no sign they passed the ID check, no vehicle.
-- Every delivery Helpr passes Stripe ID before taking a delivery (owner's allowed ID moment), but the people it
-- protects were never told.
--
-- WHAT THIS CHANGES: helpr_task_view (newest: 20261203235910_q4_15_seller_moved_pickup_in_task_view.sql) restated whole,
-- with three more keys, for the customer (buyer) and the pickup_contact (seller) only, and only once a Helpr has the
-- task (helpr_id set), and never when the reader and the Helpr have blocked each other (are_users_blocked). The
-- Helpr and a candidate read NULL.
--   helpr_avatar_url   profiles.avatar_url of the Helpr (the photo their public profile shows).
--   helpr_id_verified  is_identity_verified(helpr_id): true only when Stripe Identity says verified. Test accounts and
--                      the identity_check switch can skip the check, so this is read, never assumed.
--   helpr_vehicle      what this delivery comes in: 'truck' for a large or xl item when the Helpr has one (it needs
--                      one); 'car' only for a Helpr with a car and no truck. Every truck owner also has has_car
--                      (20261028012406: a truck is a car), so a truck owner on a small or medium item could come in
--                      either: NULL, no vehicle word, rather than a wrong one. NULL with no helpr_vehicles row.
-- Everything else (caller checks, every other key and its role rule, grants) is verbatim.
--
-- MONEY: none. REPLAY-SAFE: CREATE OR REPLACE.
-- Proof: src/test/pglite/taskViewHelprWhoIsComing.pglite.mjs (applied 3x; MUTANT=verified / roles / blocked / ownstruck / truckiscar fail).

CREATE OR REPLACE FUNCTION public.helpr_task_view(p_task_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  t public.helpr_tasks;
  v_role text;
  v_active boolean;
  v_drop_shown boolean;
  v_helpr_name text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO t FROM public.helpr_tasks WHERE id = p_task_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'task_not_found' USING ERRCODE = 'PT404';
  END IF;
  v_role := CASE WHEN t.helpr_id = v_uid THEN 'helpr'
                 WHEN t.customer_id = v_uid THEN 'customer'
                 WHEN t.pickup_contact_id = v_uid THEN 'pickup_contact' END;
  IF v_role IS NULL THEN
    -- An open task is visible to a Helpr who could take it (area words only).
    PERFORM public.helpr_task_source_require_feature(t.source_kind);
    PERFORM public.helpr_task_assert_helpr();
    -- The same checks helpr_tasks_open_near applies (lh-authz-rls #8).
    IF t.status <> 'open' OR t.open_until <= now() OR NOT public.helpr_task_vehicle_fits(v_uid, t.size)
       OR public.are_users_blocked(v_uid, t.customer_id) OR public.are_users_blocked(v_uid, t.pickup_contact_id)
       OR NOT public.helpr_task_same_stripe_mode(v_uid, t.customer_id) THEN
      RAISE EXCEPTION 'task_not_found' USING ERRCODE = 'PT404';
    END IF;
    v_role := 'candidate';
  END IF;
  v_active := t.status IN ('accepted', 'picked_up', 'delivered');
  v_drop_shown := v_role = 'helpr' AND v_active
                  AND COALESCE(now() > public.helpr_task_dropoff_shows_at(t.helpr_id, t.status, t.pickup_slot_start), false);
  SELECT NULLIF(split_part(COALESCE(public.member_display_name(pr.full_name, NULL), ''), ' ', 1), '') INTO v_helpr_name
    FROM public.profiles pr WHERE pr.user_id = t.helpr_id;
  RETURN jsonb_build_object(
    'task_id', t.id, 'source_kind', t.source_kind, 'source_id', CASE WHEN v_role <> 'candidate' THEN t.source_id END,
    'role', v_role, 'status', t.status, 'size', t.size, 'title', t.title,
    'pickup_area', t.pickup_area, 'dropoff_area', t.dropoff_area, 'trip_miles', t.trip_miles,
    'take_home_cents', CASE WHEN v_role IN ('helpr', 'candidate') THEN public.helpr_payout_round_down_cents(t.pay_cents - t.fee_cents) END,
    'pay_cents', CASE WHEN v_role IN ('helpr', 'candidate') THEN t.pay_cents END,
    'fee_cents', CASE WHEN v_role IN ('helpr', 'candidate') THEN t.fee_cents END,
    'open_until', t.open_until, 'latest_pickup_at', t.latest_pickup_at,
    'pickup_slot_start', t.pickup_slot_start, 'accepted_at', t.accepted_at,
    'picked_up_at', t.picked_up_at, 'delivered_at', t.delivered_at, 'confirmed_at', t.confirmed_at,
    'confirmed_by', t.confirmed_by,
    'helpr_first_name', CASE WHEN v_role IN ('customer', 'pickup_contact') THEN v_helpr_name END,
    'pickup_address', CASE WHEN v_role = 'helpr' AND v_active THEN t.pickup_address END,
    'pickup_lat', CASE WHEN v_role = 'helpr' AND v_active THEN t.pickup_lat END,
    'pickup_lng', CASE WHEN v_role = 'helpr' AND v_active THEN t.pickup_lng END,
    'dropoff_address', CASE WHEN v_drop_shown THEN t.dropoff_address END,
    'dropoff_lat', CASE WHEN v_drop_shown THEN t.dropoff_lat END,
    'dropoff_lng', CASE WHEN v_drop_shown THEN t.dropoff_lng END,
    'pickup_photo_path', CASE WHEN v_role <> 'candidate' THEN t.pickup_photo_path END,
    'dropoff_photo_path', CASE WHEN v_role <> 'candidate' THEN t.dropoff_photo_path END,
    -- 20261030012018: the seller's "Handed over" (only while it is for the current Helpr), and a problem
    -- holding the sale (the Helpr's "The seller wasn't there" among them), for the three parties only.
    'handed_over_at', CASE WHEN v_role <> 'candidate' AND t.helpr_id IS NOT NULL AND t.handed_over_to = t.helpr_id THEN t.handed_over_at END,
    'problem_open', CASE WHEN v_role <> 'candidate' THEN public.helpr_task_source_held(t.source_kind, t.source_id) END,
    -- BUY-36: where a delivery the Helpr can't finish stands, for the three parties. The collect note is for the two who meet.
    'stuck_stage', CASE WHEN v_role <> 'candidate' THEN t.stuck_stage END,
    'stuck_reason', CASE WHEN v_role <> 'candidate' THEN t.stuck_reason END,
    'stuck_note', CASE WHEN v_role <> 'candidate' THEN t.stuck_note END,
    'stuck_fault', CASE WHEN v_role <> 'candidate' THEN t.stuck_fault END,
    'stuck_fix_by', CASE WHEN v_role <> 'candidate' THEN t.stuck_fix_by END,
    'stuck_fix_note', CASE WHEN v_role IN ('helpr', 'customer') THEN t.stuck_fix_note END,
    'stuck_return_by', CASE WHEN v_role <> 'candidate' THEN t.stuck_return_by END,
    -- DEC-202 (fix queue 12-03 Q1-07): the seller (pickup_contact) reads the buyer's choice too, so their "I have it
    -- back" sheet can say whether the sale is cancelled, goes on with another Helpr, or waits on the buyer.
    'stuck_choice', CASE WHEN v_role IN ('helpr', 'customer', 'pickup_contact') THEN t.stuck_choice END,
    'stuck_choice_by', CASE WHEN v_role = 'customer' THEN t.stuck_choice_by END,
    'stuck_collect_note', CASE WHEN v_role IN ('helpr', 'customer') THEN t.stuck_collect_note END,
    'returned_at', CASE WHEN v_role <> 'candidate' THEN t.returned_at END,
    'return_photo_path', CASE WHEN v_role <> 'candidate' THEN t.return_photo_path END,
    'return_answer_by', CASE WHEN v_role <> 'candidate' THEN t.return_answer_by END,
    -- FTU-0982 / FTU-1208 (fix queue 12-03 Q4-15): whether the seller already used their one move of this Helpr's
    -- pickup, by the same rule helpr_task_seller_move_pickup refuses with already_moved (a pickup_moved event by the
    -- seller since the Helpr took it). The seller only; the card hides "Move pickup time" and says to message the Helpr.
    'seller_moved_pickup', CASE WHEN v_role = 'pickup_contact' THEN
      EXISTS (SELECT 1 FROM public.helpr_task_events e
               WHERE e.task_id = t.id AND e.task_event = 'pickup_moved' AND e.actor_id = t.pickup_contact_id
                 AND e.created_at >= t.accepted_at) END,
    -- FTU-1275 / FTU-0998 (new): who is coming to the seller's and the buyer's door, once a Helpr has it.
    'helpr_avatar_url', CASE WHEN v_role IN ('customer', 'pickup_contact') AND t.helpr_id IS NOT NULL
                              AND NOT public.are_users_blocked(v_uid, t.helpr_id) THEN
      (SELECT pr.avatar_url FROM public.profiles pr WHERE pr.user_id = t.helpr_id) END,
    'helpr_id_verified', CASE WHEN v_role IN ('customer', 'pickup_contact') AND t.helpr_id IS NOT NULL
                              AND NOT public.are_users_blocked(v_uid, t.helpr_id) THEN
      public.is_identity_verified(t.helpr_id) END,
    'helpr_vehicle', CASE WHEN v_role IN ('customer', 'pickup_contact') AND t.helpr_id IS NOT NULL
                              AND NOT public.are_users_blocked(v_uid, t.helpr_id) THEN
      (SELECT CASE WHEN t.size IN ('large', 'xl') AND hv.has_truck THEN 'truck' WHEN hv.has_car AND NOT hv.has_truck THEN 'car' END
         FROM public.helpr_vehicles hv WHERE hv.user_id = t.helpr_id) END);
END;
$fn$;

REVOKE ALL ON FUNCTION public.helpr_task_view(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.helpr_task_view(uuid) TO authenticated, service_role;
