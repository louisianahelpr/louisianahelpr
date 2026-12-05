-- Fix queue 12-03, packet Q1-06, review follow-up for DEC-159 (a door-pickup seller with more than one pickup place is
-- never told which place the buyer is coming to).
--
-- What was wrong: 20261203175523 put the place on the seller's order card and in the 1-hour door reminder, but the
-- first notice a door seller gets, "Pickup booked" / "Pickup time changed" from declutter_book_pickup, still read only
-- "Pickup is Thu Dec 3 at 3:00 PM." A seller who books far ahead and reads only that notice was not told where.
--
-- What this does: declutter_book_pickup is restated from its newest definition (20261103221614); only the lines marked
-- "Q1-06 review" differ. When the buyer books or moves a door pickup (handover 'pickup_home') and the order has a frozen
-- place (declutter_order_porch_places, 20261120184430), the seller's notice adds ", at <label> (<address>)":
-- "Pickup is Thu Dec 3 at 3:00 PM, at Office (412 Jefferson St)." The address is the seller's own, sent to the seller.
-- The buyer's notice (a seller's move), porch and meetup orders, and an order with no frozen place read as before.
-- Every rule, error and grant is unchanged. Replay-safe: CREATE OR REPLACE.
-- Proof: src/test/pglite/declutterBookedNoticeNamesDoorPlace.pglite.mjs (3x replay; NEW_MIGRATION=skip is red).

-- The door place line, for the order's SELLER only (land #5144, placeLabelsSellerOnly): the seller's own label with its
-- address ("Office (412 Jefferson St)"), the address alone when there is no label, NULL when there is no frozen place.
-- p_to is the person the line is written for (the notice's recipient); anyone but the order's seller gets NULL, so a
-- buyer's notice can never carry the label or the address. Internal: callable only from the definer functions here.
-- Restated identically in 20261203201745 and 20261203201747 so each migration (and its PGlite proof) stands alone.
CREATE OR REPLACE FUNCTION public.declutter_door_place_line(p_order_id uuid, p_to uuid)
RETURNS text
LANGUAGE plpgsql
STABLE
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  -- The side of the person the line is for (the recipient), not the caller.
  v_side text;
  v_label text;
  v_address text;
BEGIN
  SELECT CASE WHEN p_to IS NULL THEN NULL WHEN o.buyer_id = p_to THEN 'buyer' WHEN o.seller_id = p_to THEN 'seller' END INTO v_side
    FROM public.declutter_orders o WHERE o.id = p_order_id;
  IF v_side IS DISTINCT FROM 'seller' THEN
    RETURN NULL;
  END IF;
  SELECT NULLIF(btrim(CASE WHEN v_side = 'seller' THEN pp.label END), ''), NULLIF(btrim(pp.address), '')
    INTO v_label, v_address
    FROM public.declutter_order_porch_places pp WHERE pp.order_id = p_order_id;
  RETURN NULLIF(btrim(concat_ws(' ', v_label, CASE WHEN v_address IS NULL THEN NULL
                                                   WHEN v_label IS NULL THEN v_address
                                                   ELSE '(' || v_address || ')' END)), '');
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_door_place_line(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.declutter_door_place_line(uuid, uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.declutter_book_pickup(p_order_id uuid, p_slot_start timestamptz)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  o public.declutter_orders;
  b public.declutter_bookings;
  v_side text;
  v_kind text;
  -- CHANGED (Q1-06 review, DEC-159): the door pickup's frozen place, for the seller's notice.
  v_place text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  o := public.declutter_lock_order(p_order_id);
  v_side := public.declutter_order_side(o.buyer_id, o.seller_id, v_uid);
  IF v_side IS NULL THEN
    RAISE EXCEPTION 'item_not_found' USING ERRCODE = 'PT404';
  END IF;
  IF o.status <> 'paid' THEN
    RAISE EXCEPTION 'order_not_paid' USING ERRCODE = '55000';
  END IF;
  IF EXISTS (SELECT 1 FROM public.declutter_problems p WHERE p.order_id = o.id AND p.status = 'open') THEN
    RAISE EXCEPTION 'problem_open' USING ERRCODE = '55000';
  END IF;
  IF p_slot_start IS NULL OR p_slot_start <= now() OR p_slot_start + interval '30 minutes' > o.paid_at + interval '7 days' THEN
    RAISE EXCEPTION 'invalid_slot' USING ERRCODE = '22023',
      HINT = 'Pick a time in the future, before the 7-day pickup deadline.';
  END IF;
  SELECT * INTO b FROM public.declutter_bookings WHERE order_id = o.id FOR UPDATE;
  IF v_side = 'buyer' THEN
    IF NOT public.declutter_order_slot_in_windows(o.id, o.seller_id, p_slot_start) THEN
      RAISE EXCEPTION 'invalid_slot' USING ERRCODE = '22023', HINT = 'Pick a time inside the seller''s pickup times.';
    END IF;
    IF b.order_id IS NULL THEN
      v_kind := 'booked';
    ELSIF b.slot_start IS NULL THEN
      IF b.buyer_rebooked THEN
        RAISE EXCEPTION 'reschedule_used' USING ERRCODE = '55000';
      END IF;
      v_kind := 'rebooked';
    ELSE
      IF b.buyer_reschedules >= 1 THEN
        RAISE EXCEPTION 'reschedule_used' USING ERRCODE = '55000', HINT = 'You already moved this pickup once.';
      END IF;
      v_kind := 'rescheduled';
    END IF;
  ELSE
    IF b.order_id IS NULL OR b.slot_start IS NULL THEN
      RAISE EXCEPTION 'not_booked_yet' USING ERRCODE = '55000', HINT = 'The buyer books the pickup first.';
    END IF;
    IF b.seller_reschedules >= 1 THEN
      RAISE EXCEPTION 'reschedule_used' USING ERRCODE = '55000', HINT = 'You already moved this pickup once.';
    END IF;
    v_kind := 'seller_rescheduled';
  END IF;
  IF b.order_id IS NULL THEN
    INSERT INTO public.declutter_bookings (order_id, buyer_id, seller_id, slot_start, slot_end)
    VALUES (o.id, o.buyer_id, o.seller_id, p_slot_start, p_slot_start + interval '30 minutes');
    INSERT INTO public.declutter_handovers (order_id, code) VALUES (o.id, public.declutter_new_handover_code())
    ON CONFLICT (order_id) DO NOTHING;
  ELSE
    UPDATE public.declutter_bookings
       SET slot_start = p_slot_start, slot_end = p_slot_start + interval '30 minutes', updated_at = now(),
           -- a moved porch slot asks the seller again (row 97)
           porch_mode = NULL, porch_until = NULL,
           buyer_reschedules = buyer_reschedules + CASE WHEN v_kind = 'rescheduled' THEN 1 ELSE 0 END,
           seller_reschedules = seller_reschedules + CASE WHEN v_kind = 'seller_rescheduled' THEN 1 ELSE 0 END,
           buyer_rebooked = buyer_rebooked OR v_kind = 'rebooked'
     WHERE order_id = o.id;
  END IF;
  -- A3-63 follow-up (lead 11-01): the order's chosen time follows the booking, so a moved (or later-booked) pickup
  -- keeps the checkout's shape: a porch pickup is the 2-hour window the seller leaves it out for, cut at the end of
  -- the seller's hours (declutter_checkout_pickup_end, 20261101191500); a door pickup or a meetup is the 30-minute
  -- time. A start outside every window (the seller's free-typed move) keeps 30 minutes.
  IF o.handover IN ('porch', 'pickup_home', 'meetup') THEN
    UPDATE public.declutter_orders
       SET pickup_slot_start = p_slot_start,
           pickup_slot_end = COALESCE(public.declutter_checkout_pickup_end(o.id, o.seller_id, o.handover, p_slot_start),
                                      p_slot_start + interval '30 minutes')
     WHERE id = o.id;
  END IF;
  -- CHANGED (Q1-06 review, DEC-159): a door pickup tells the SELLER which of their places the buyer picked at checkout
  -- (declutter_order_porch_places), built as the 1-hour reminder builds it (20261203175523): the seller's label with its
  -- address, the address alone when there is no label. No frozen place, or the buyer's own notice: reads as before.
  IF v_side = 'buyer' AND o.handover = 'pickup_home' THEN
    v_place := public.declutter_door_place_line(o.id, o.seller_id);
  END IF;
  PERFORM public.declutter_notify(CASE WHEN v_side = 'buyer' THEN o.seller_id ELSE o.buyer_id END, 'payment',
    CASE v_kind WHEN 'booked' THEN 'Pickup booked' ELSE 'Pickup time changed' END,
    -- A porch pickup says its window ("Sat 11/7, 3–5 PM", declutter_pickup_when); the others say the time as before.
    format('Pickup is %s%s.', CASE WHEN o.handover = 'porch' THEN COALESCE(public.declutter_pickup_when(o.id),
                                   to_char(p_slot_start AT TIME ZONE 'America/Chicago', 'Dy Mon FMDD at FMHH12:MI AM'))
                                 ELSE to_char(p_slot_start AT TIME ZONE 'America/Chicago', 'Dy Mon FMDD at FMHH12:MI AM') END,
           CASE WHEN v_place IS NULL THEN '' ELSE ', at ' || v_place END),
    '/declutter?view=' || CASE WHEN v_side = 'buyer' THEN 'sales' ELSE 'cart' END,
    v_uid);
  RETURN jsonb_build_object('result', v_kind, 'slot_start', p_slot_start);
END;
$fn$;

REVOKE ALL ON FUNCTION public.declutter_book_pickup(uuid, timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_book_pickup(uuid, timestamptz) TO authenticated, service_role;
