-- Declutter deep audit 12-03, DEC-157 (owner pick Q5 A, 12-15, with B's protections built as a backstop).
--
-- What was broken: declutter_go_away (20261120015456) paused only live listings. A seller with a paid pickup, porch or
-- meetup sale still to hand over could go away; the buyer could still book the seller's usual times on away days
-- (declutter_order_slot_in_windows never read declutter_seller_away), and at paid + 7 days the handover sweep closed
-- an unbooked order as buyer_no_show with a BUYER strike.
--
-- The fix:
--   1. declutter_go_away (verbatim from 20261120015456_declutter_bulk_and_away.sql, CHANGED block marked): refuses with
--      'finish_sales_first' while the seller has a paid sale still to hand over. "To hand over" is the app's own count
--      (useSalesToHandOver): status 'paid', any handover but Helpr delivery, no open problem on it (an order on hold
--      for a problem waits for the admin, not the seller). Changing the back day while already away is refused the
--      same way, so a sale paid meanwhile is handed over first.
--   2. Backstop, declutter_order_slot_in_windows (verbatim from 20261211170000_declutter_no_helpr_becomes_a_meetup.sql,
--      CHANGED block marked): a time on a day the seller is away (from when away mode started, up to the day before
--      back_on, America/Chicago) is not in the seller's windows. Booking refuses it, and the handover sweep's
--      declutter_order_had_open_slot (which steps through this function) no longer counts away days as a time the
--      buyer could have booked, so a buyer whose only open times fell on away days is closed as nobody's fault
--      (admin_no_fault, the existing Q1-06/DEC-158 branch), never struck.
--
-- MONEY: no amount, fee or payout rule changes. Only which existing close branch the sweep takes for an order whose
-- open times all fell while the seller was away (the existing no-fault branch, as DEC-157 asks).
-- AUTHZ: grants restated as before.
-- REPLAY-SAFE: CREATE OR REPLACE only; REVOKE/GRANT idempotent.
-- Proof: src/test/pglite/dec157AwayWaitsForSales.pglite.mjs (3x replay; NEW_MIGRATION=skip red).
-- Guard: src/test/dec157AwayWaitsForSales.test.tsx.

-- 1. declutter_go_away: from 20261120015456_declutter_bulk_and_away.sql
CREATE OR REPLACE FUNCTION public.declutter_go_away(p_back_on date)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_today date := (now() AT TIME ZONE 'America/Chicago')::date;
  v_ids uuid[] := '{}';
  r record;
  -- CHANGED (DEC-157): the paid sales still to hand over.
  v_to_hand_over integer;
BEGIN
  PERFORM public.require_feature('declutter');
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  -- Not the selling gate on purpose (as Pause): anyone may hide their own listings.
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  IF p_back_on IS NULL OR p_back_on <= v_today OR p_back_on > v_today + 90 THEN
    RAISE EXCEPTION 'invalid_away_date' USING ERRCODE = '22023', HINT = 'Pick a day from tomorrow to 90 days out.';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtext('declutter_away:' || v_uid::text));
  -- CHANGED (DEC-157, owner pick Q5 A): away mode waits until every paid sale is handed over. The same count the app
  -- shows ("To hand over"): paid, not a Helpr delivery, not on hold for an open problem.
  SELECT count(*) INTO v_to_hand_over
    FROM public.declutter_orders o
   WHERE o.seller_id = v_uid
     AND o.status = 'paid'
     AND o.handover <> 'delivery'
     AND NOT EXISTS (SELECT 1 FROM public.declutter_problems p WHERE p.order_id = o.id AND p.status = 'open');
  IF v_to_hand_over > 0 THEN
    RAISE EXCEPTION 'finish_sales_first' USING ERRCODE = '55000',
      HINT = 'Hand over the sales you already made before you turn on away mode.';
  END IF;
  FOR r IN SELECT i.id FROM public.declutter_items i WHERE i.seller_id = v_uid AND i.status = 'live' ORDER BY i.id LOOP
    PERFORM public.declutter_pause_listing(r.id); -- Pause's own steps: open offers close, buyers told
    v_ids := v_ids || r.id;
  END LOOP;
  INSERT INTO public.declutter_seller_away AS a (seller_id, back_on, paused_item_ids)
  VALUES (v_uid, p_back_on, v_ids)
  ON CONFLICT (seller_id) DO UPDATE
    SET back_on = EXCLUDED.back_on,
        paused_item_ids = (SELECT array_agg(DISTINCT x) FROM unnest(a.paused_item_ids || EXCLUDED.paused_item_ids) x),
        updated_at = now();
  RETURN cardinality(v_ids);
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_go_away(date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_go_away(date) TO authenticated, service_role;

-- 2. declutter_order_slot_in_windows: from 20261211170000_declutter_no_helpr_becomes_a_meetup.sql
CREATE OR REPLACE FUNCTION public.declutter_order_slot_in_windows(p_order_id uuid, p_seller uuid, p_start timestamptz)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_hours jsonb;
  v_local timestamp := p_start AT TIME ZONE 'America/Chicago';
BEGIN
  -- Q140: a NULL argument never says yes (a NULL order would fall through to the seller's usual times).
  IF p_order_id IS NULL OR p_seller IS NULL OR p_start IS NULL THEN
    RETURN false;
  END IF;
  -- CHANGED (DEC-157 backstop): no time on a day the seller is away (from when away mode started up to the day before
  -- back_on) is open: booking refuses it, and the handover sweep's open-slot check never counts it against the buyer.
  IF EXISTS (SELECT 1 FROM public.declutter_seller_away a
              WHERE a.seller_id = p_seller
                AND p_start >= a.started_at
                AND v_local::date < a.back_on) THEN
    RETURN false;
  END IF;
  -- CHANGED (DEC-195): a meetup with no spot on the order (the no-Helpr fallback; a meetup chosen at checkout always has
  -- one) is at the time the two agree on in chat: any day, 8 AM to 8 PM, whatever the seller's pickup times are.
  IF EXISTS (SELECT 1 FROM public.declutter_orders o WHERE o.id = p_order_id AND o.handover = 'meetup')
     AND NOT EXISTS (SELECT 1 FROM public.declutter_order_meetups m WHERE m.order_id = p_order_id) THEN
    RETURN v_local::time BETWEEN time '08:00' AND time '19:30';
  END IF;
  SELECT op.windows INTO v_hours FROM public.declutter_order_porch_places op WHERE op.order_id = p_order_id;
  -- B110: a meetup at a seller's own spot with days and times keeps to THOSE.
  IF v_hours IS NULL THEN
    SELECT s.windows INTO v_hours
      FROM public.declutter_orders o
      JOIN public.declutter_order_meetups m ON m.order_id = o.id
      JOIN public.declutter_meetup_spots s ON s.id = m.spot_id
     WHERE o.id = p_order_id AND o.handover = 'meetup' AND s.seller_id IS NOT NULL;
  END IF;
  IF v_hours IS NULL THEN
    -- Review 2026-10-31 #2: a porch order with no frozen place keeps to the seller's porch days.
    IF EXISTS (SELECT 1 FROM public.declutter_orders o WHERE o.id = p_order_id AND o.handover = 'porch')
       AND NOT public.declutter_order_is_porch_day(p_order_id, extract(dow FROM v_local)::smallint) THEN
      RETURN false;
    END IF;
    RETURN public.declutter_slot_in_windows(p_seller, p_start);
  END IF;
  RETURN EXISTS (
    SELECT 1 FROM jsonb_array_elements(v_hours) e
     WHERE (e ->> 'weekday')::int = extract(dow FROM v_local)::int
       AND v_local::time >= (e ->> 'starts')::time
       AND (e ->> 'ends')::time >= (e ->> 'starts')::time + interval '30 minutes'
       AND v_local::time <= (e ->> 'ends')::time - interval '30 minutes');
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_order_slot_in_windows(uuid, uuid, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.declutter_order_slot_in_windows(uuid, uuid, timestamptz) TO service_role;
