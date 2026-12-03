-- DEC-161 (fix queue 12-03 Q4-30): a meetup at the seller's own spot offered times the server refuses.
--
-- The buyer's time chips come from declutter_order_pickup_windows. It read the porch place's frozen hours, or else
-- the seller's usual pickup windows. The booking check, declutter_order_slot_in_windows (20261101194608, B110),
-- reads a third source in between: for a meetup at a spot the seller added (declutter_meetup_spots.seller_id set)
-- with its own days and times, THOSE hours. So the chips came from the wrong hours: a chip outside the spot's hours
-- answered invalid_slot ("Pick a time inside the seller's pickup times"), and times inside the spot's hours were
-- never offered.
--
-- Fix: restate declutter_order_pickup_windows (newest: 20261103052255) with the same order of checks as
-- declutter_order_slot_in_windows: the porch place's hours, then the order's seller-spot meetup hours, then the
-- seller's usual windows. Everything else is unchanged: the switch, the 401/404 answers, who may read it, the
-- porch-day rule and the 7-day deadline. Grants restated as they were.
--
-- REPLAY-SAFETY: CREATE OR REPLACE of a function that 20261031145652 creates; the tables it reads
-- (declutter_order_meetups, declutter_meetup_spots) exist from 20261101194608, and plpgsql resolves them at call time.
-- Proof: src/test/pglite/declutterMeetupSpotChips.pglite.mjs (applied 3x; NEW_MIGRATION=skip shows the old chips).

CREATE OR REPLACE FUNCTION public.declutter_order_pickup_windows(p_order_id uuid)
RETURNS TABLE(weekday smallint, starts time, ends time, latest_pickup_at timestamptz)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  o public.declutter_orders;
  v_hours jsonb;
BEGIN
  PERFORM public.require_feature('declutter');
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO o FROM public.declutter_orders WHERE id = p_order_id;
  IF o.id IS NULL
     OR NOT (
          (o.buyer_id = v_uid AND o.status = 'paid')
       OR o.seller_id = v_uid
       OR EXISTS (SELECT 1 FROM public.helpr_tasks t
                   WHERE t.source_kind = 'declutter_delivery' AND t.source_id = o.id AND t.helpr_id = v_uid
                     AND t.status IN ('accepted', 'picked_up', 'delivered', 'confirmed'))) THEN
    RAISE EXCEPTION 'item_not_found' USING ERRCODE = 'PT404';
  END IF;
  SELECT op.windows INTO v_hours FROM public.declutter_order_porch_places op WHERE op.order_id = o.id;
  -- DEC-161: a meetup at a seller's own spot with days and times offers THOSE, as declutter_order_slot_in_windows
  -- accepts them (B110).
  IF v_hours IS NULL THEN
    SELECT s.windows INTO v_hours
      FROM public.declutter_order_meetups m
      JOIN public.declutter_meetup_spots s ON s.id = m.spot_id
     WHERE m.order_id = o.id AND o.handover = 'meetup' AND s.seller_id IS NOT NULL;
  END IF;
  IF v_hours IS NOT NULL THEN
    RETURN QUERY
      SELECT (e ->> 'weekday')::smallint, (e ->> 'starts')::time, (e ->> 'ends')::time, o.paid_at + interval '7 days'
        FROM jsonb_array_elements(v_hours) e
       ORDER BY 1, 2;
    RETURN;
  END IF;
  RETURN QUERY
    SELECT w.weekday, w.starts_local, w.ends_local, o.paid_at + interval '7 days'
      FROM public.declutter_pickup_windows w
     WHERE w.seller_id = o.seller_id
       -- Review 2026-10-31 #2: a porch order with no frozen place keeps to the seller's porch days.
       AND (o.handover IS DISTINCT FROM 'porch' OR public.declutter_order_is_porch_day(o.id, w.weekday))
     ORDER BY w.weekday, w.starts_local;
END;
$fn$;

REVOKE ALL ON FUNCTION public.declutter_order_pickup_windows(p_order_id uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_order_pickup_windows(p_order_id uuid) TO authenticated, service_role;
