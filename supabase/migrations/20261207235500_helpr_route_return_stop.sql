-- FTU-1264 (first-time user audit 12-3, High): while a delivery goes back to the seller, "Your route", its map and
-- Open in Maps still sent the Helpr to the buyer's door.
--
-- The newest helpr_my_route (20261030152601) was written before "can't finish a delivery" (BUY-36, 20261031231150)
-- and listed the drop-off of every picked-up delivery whatever its stuck_stage. So in the 'returning' stage the stop
-- read "Drop off" at the buyer's address, the map pinned it next, and Google Maps opened to the buyer, while the
-- stop's own body said to take it back to the seller. In waiting_fix, returned, awaiting_choice and collecting there
-- is nowhere to drive, but a drop-off still showed.
--
-- Fix: helpr_my_route restated from 20261030152601 (the newest definition) with only the lines marked FTU-1264
-- changed. 'returning' gives one stop of kind 'return' at the pickup point and address (the seller's, which the
-- Helpr already holds); the other stuck stages give no stop; 'retrying' (the one retry at the door) keeps its
-- drop-off. helpr_route_plan treats a 'return' like any stop that needs no pickup first.
--
-- Replay-safe: CREATE OR REPLACE only; grants by role name. Proof: src/test/pglite/helprRouteReturnStop.pglite.mjs.
-- Guard: src/test/fixQueue1203/q3-43.test.ts.

CREATE OR REPLACE FUNCTION public.helpr_my_route(p_lat numeric, p_lng numeric)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_stops jsonb := '[]'::jsonb;
  v_plan jsonb;
  v_out jsonb := '[]'::jsonb;
  t public.helpr_tasks;
  p jsonb;
  v_items jsonb;
  v_porch boolean;
  v_shows timestamptz;
  v_shown boolean;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  PERFORM public.helpr_task_source_require_feature('declutter_delivery');
  IF p_lat IS NOT NULL AND (p_lat NOT BETWEEN -90 AND 90 OR p_lng IS NULL OR p_lng NOT BETWEEN -180 AND 180) THEN
    RAISE EXCEPTION 'invalid_location' USING ERRCODE = '22023';
  END IF;
  FOR t IN SELECT * FROM public.helpr_tasks x
            WHERE x.helpr_id = v_uid AND x.status IN ('accepted', 'picked_up')
              -- 20261030012018 (D3-4): a pickup held by an open problem (the Helpr reported "The seller wasn't
              -- there") is no stop until Louisiana Helpr decides; an item already in the car keeps its drop-off.
              AND NOT (x.status = 'accepted' AND public.helpr_task_source_held(x.source_kind, x.source_id))
            ORDER BY x.pickup_slot_start, x.id LOOP
    IF t.status = 'accepted' THEN
      v_stops := v_stops || jsonb_build_array(jsonb_build_object('key', t.id::text || ':pickup', 'task', t.id, 'kind', 'pickup',
        'lat', t.pickup_lat, 'lng', t.pickup_lng, 'slot', t.pickup_slot_start,
        -- D3-2: for the plan only, never returned: pickups join one visit only at the same seller.
        'seller', t.pickup_contact_id));
    END IF;
    -- FTU-1264: a delivery the Helpr couldn't finish (BUY-36, 20261031231150) goes nowhere near the buyer. While it is
    -- going back to the seller ('returning') the stop is a 'return' at the pickup point; while it waits for the buyer's
    -- fix, a decision or a collection (waiting_fix, returned, awaiting_choice, collecting) there is no stop at all.
    -- 'retrying' is the one retry at the buyer's door and keeps its drop-off.
    IF t.status = 'picked_up' AND t.stuck_stage IS NOT NULL AND t.stuck_stage <> 'retrying' THEN
      IF t.stuck_stage = 'returning' THEN
        v_stops := v_stops || jsonb_build_array(jsonb_build_object('key', t.id::text || ':return', 'task', t.id, 'kind', 'return',
          'lat', t.pickup_lat, 'lng', t.pickup_lng, 'slot', NULL));
      END IF;
      CONTINUE;
    END IF;
    -- The drop-off's exact point only once it is the Helpr's to read (issue #3684); until then ~1 km.
    v_shown := COALESCE(now() > public.helpr_task_dropoff_shows_at(v_uid, t.status, t.pickup_slot_start), false);
    v_stops := v_stops || jsonb_build_array(jsonb_build_object('key', t.id::text || ':dropoff', 'task', t.id, 'kind', 'dropoff',
      'lat', CASE WHEN v_shown THEN t.dropoff_lat ELSE round(t.dropoff_lat, 2) END,
      'lng', CASE WHEN v_shown THEN t.dropoff_lng ELSE round(t.dropoff_lng, 2) END,
      'slot', NULL));
  END LOOP;
  v_plan := public.helpr_route_plan(v_stops, p_lat, p_lng, now());
  FOR p IN SELECT e FROM jsonb_array_elements(v_plan->'stops') e LOOP
    -- Re-read with the same ownership filter as the first loop (lh-authz-rls review #4).
    SELECT * INTO t FROM public.helpr_tasks
     WHERE id = (p->>'task')::uuid AND helpr_id = v_uid AND status IN ('accepted', 'picked_up');
    CONTINUE WHEN NOT FOUND;
    v_shows := public.helpr_task_dropoff_shows_at(v_uid, t.status, t.pickup_slot_start);
    -- FTU-1264: a return goes to the seller's address, which the Helpr already holds (they picked it up there).
    v_shown := p->>'kind' IN ('pickup', 'return') OR COALESCE(now() > v_shows, false);
    v_items := public.helpr_task_items(t.source_kind, t.source_id);
    v_out := v_out || jsonb_build_array(jsonb_build_object(
      'seq', (p->>'seq')::integer,
      'task_id', t.id,
      'kind', p->>'kind',
      'status', t.status,
      'title', t.title,
      'size', t.size,
      'area', CASE WHEN p->>'kind' IN ('pickup', 'return') THEN t.pickup_area ELSE t.dropoff_area END,
      'address', CASE WHEN p->>'kind' IN ('pickup', 'return') THEN t.pickup_address WHEN v_shown THEN t.dropoff_address END,
      -- A drop-off not shown yet says when it will be (2 hours before the booked pickup).
      'address_shows_at', CASE WHEN NOT v_shown THEN v_shows END,
      -- Where the item is: at the seller's ('seller': porch or door, the seller never chose one for a Helpr pickup;
      -- an item's porch_ok defaults to true, so it is no choice), always the buyer's door at the drop-off.
      -- The point only where the address is shown (the in-app map pins it; Apple MapKit, never Google).
      'lat', CASE WHEN p->>'kind' IN ('pickup', 'return') THEN t.pickup_lat WHEN v_shown THEN t.dropoff_lat END,
      'lng', CASE WHEN p->>'kind' IN ('pickup', 'return') THEN t.pickup_lng WHEN v_shown THEN t.dropoff_lng END,
      'place', CASE WHEN p->>'kind' = 'dropoff' THEN 'door' ELSE 'seller' END,
      'items', (SELECT COALESCE(jsonb_agg(it - 'porch_ok'), '[]'::jsonb) FROM jsonb_array_elements(v_items) it),
      'slot_start', CASE WHEN p->>'kind' = 'pickup' THEN t.pickup_slot_start END,
      'slot_end', CASE WHEN p->>'kind' = 'pickup' THEN t.pickup_slot_start + interval '30 minutes' END,
      -- D3-2 follow-up: "Picked up" opens at once after the seller's "Handed over" to THIS Helpr (helpr_task_picked_up's own
      -- gate compares handed_over_to with the caller, so a handover from before a reopen does not count).
      'handed_over_at', CASE WHEN p->>'kind' = 'pickup' AND t.handed_over_to = v_uid THEN t.handed_over_at END,
      'arrive_at', p->'arrive_at',
      'late', (p->>'late')::boolean,
      'leg_miles', (p->>'leg_miles')::numeric));
  END LOOP;
  RETURN jsonb_build_object('stops', v_out, 'miles', v_plan->'miles', 'drive_minutes', v_plan->'drive_minutes',
                            'finish_at', v_plan->'finish_at');
END;
$fn$;
REVOKE ALL ON FUNCTION public.helpr_my_route(numeric, numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.helpr_my_route(numeric, numeric) TO authenticated, service_role;
