-- DEC-224 (Declutter deep audit 12-03, fix round 2 12-12): "Deliveries you can take" listed every open delivery
-- statewide, soonest first and with no miles, until the Helpr tapped "Nearest first" (DeliverView sends p_lat NULL).
-- helpr_go_online already falls back to the saved area; this does the same here. Body otherwise verbatim from
-- 20261210200000_helpr_open_deliveries_item_photo.sql. Proof: src/test/pglite/helprOpenDeliveriesSavedArea.pglite.mjs.
CREATE OR REPLACE FUNCTION public.helpr_tasks_open_near(p_lat numeric, p_lng numeric, p_limit integer)
RETURNS TABLE (task_id uuid, source_kind text, size text, title text, pickup_area text, dropoff_area text,
               trip_miles integer, miles_to_pickup integer, take_home_cents integer, open_until timestamptz,
               latest_pickup_at timestamptz, photo_path text)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid;
  v_lat numeric := p_lat;
  v_lng numeric := p_lng;
BEGIN
  PERFORM public.helpr_task_source_require_feature('declutter_delivery');
  v_uid := public.helpr_task_assert_helpr();
  IF p_lat IS NOT NULL AND (p_lat NOT BETWEEN -90 AND 90 OR p_lng IS NULL OR p_lng NOT BETWEEN -180 AND 180) THEN
    RAISE EXCEPTION 'invalid_location' USING ERRCODE = '22023';
  END IF;
  -- DEC-224 (new): no position sent = the Helpr's saved area (profiles.latitude / longitude, rounded to 2 places as
  -- helpr_go_online does), so the list starts nearest first with miles. No saved area: as before (soonest first).
  IF v_lat IS NULL THEN
    SELECT round(pr.latitude::numeric, 2), round(pr.longitude::numeric, 2) INTO v_lat, v_lng
      FROM public.profiles pr WHERE pr.user_id = v_uid AND pr.latitude IS NOT NULL AND pr.longitude IS NOT NULL;
  END IF;
  RETURN QUERY
  SELECT t.id, t.source_kind, t.size, t.title, t.pickup_area, t.dropoff_area, t.trip_miles,
         CASE WHEN v_lat IS NULL THEN NULL
              ELSE greatest(1, ceil(public.helpr_task_distance_m(v_lat, v_lng, round(t.pickup_lat, 2), round(t.pickup_lng, 2)) / 1609.344))::integer END,
         public.helpr_payout_round_down_cents(t.pay_cents - t.fee_cents), t.open_until, t.latest_pickup_at,
         -- FTU-0979 (new): the first item's first listing photo, as the route's stop card shows it.
         (public.helpr_task_items(t.source_kind, t.source_id) -> 0 ->> 'photo_path')
    FROM public.helpr_tasks t
   WHERE t.status = 'open' AND t.open_until > now()
     AND v_uid IS DISTINCT FROM t.customer_id AND v_uid IS DISTINCT FROM t.pickup_contact_id
     AND public.helpr_task_vehicle_fits(v_uid, t.size)
     AND (t.source_kind <> 'shop_delivery' OR public.feature_enabled_for_user('shops', v_uid))
     AND NOT public.are_users_blocked(v_uid, t.customer_id)
     AND NOT public.are_users_blocked(v_uid, t.pickup_contact_id)
     AND public.helpr_task_same_stripe_mode(v_uid, t.customer_id)
     -- BUY-41 (new): never one this Helpr backed out of or missed (helpr_task_accept refuses it: task_taken) ...
     AND NOT EXISTS (SELECT 1 FROM public.helpr_task_events e
                      WHERE e.task_id = t.id AND e.actor_id = v_uid AND e.task_event IN ('released', 'helpr_no_show'))
     -- ... and never one whose sale is held by an open problem (refused: problem_open).
     AND NOT public.helpr_task_source_held(t.source_kind, t.source_id)
   ORDER BY CASE WHEN v_lat IS NULL THEN 0 ELSE public.helpr_task_distance_m(v_lat, v_lng, round(t.pickup_lat, 2), round(t.pickup_lng, 2)) END, t.open_until
   LIMIT least(greatest(COALESCE(p_limit, 50), 1), 100);
END;
$fn$;

REVOKE ALL ON FUNCTION public.helpr_tasks_open_near(numeric, numeric, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.helpr_tasks_open_near(numeric, numeric, integer) TO authenticated, service_role;
