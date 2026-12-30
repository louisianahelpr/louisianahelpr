-- DBU-09 (owner 2026-12-29: "Yes. Look at Vinted and depop rules and we can kind of mirror"): a porch item that changed
-- hands with no porch photo could be finished only by our team. Now the buyer can finish it: once the booked pickup has
-- started, "I have it" (declutter_confirm_handover, the same call as "I got it") completes the sale through
-- declutter_complete_handover, so the payout, the 24 hours to ask for a refund and the reviews are the ordinary ones.
--
-- Still refused: the seller (wrong_side), before the booked start or with nothing booked (porch_photo_not_in), while the
-- buyer's "It wasn't put out" runs (not_put_out_reported), while a person's problem report is open (problem_open, in
-- declutter_complete_handover), and any order no longer paid, refunded ones included (order_not_paid). A second tap finds
-- the order handed over and answers already_handed_over; declutter_lock_order makes two taps take turns.
-- NOT changed: time alone never pays a porch sale with no photo (declutter_handover_sweep), what happens once the photo
-- is in, the buyer's pickup PHOTO (declutter_porch_photo still waits for the seller's), and "The buyer has it", which goes
-- to our team.
--
-- Restated from 20261104175521 (md5(prosrc) d3f17caa83b7dc4bc1bbedcf72252594, equal to prod 2026-12-29); only the porch
-- block changed. REPLAY-SAFE: CREATE OR REPLACE. Grants as prod.
-- Proof: src/test/pglite/porchBuyerFinishesWithoutPhoto.pglite.mjs. Guard: src/test/declutterPorchGotItWaitsForPhoto.test.ts.
CREATE OR REPLACE FUNCTION public.declutter_confirm_handover(p_order_id uuid, p_method text, p_code text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  o public.declutter_orders;
  v_side text;
  v_slot timestamptz;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  IF p_method IS NULL OR p_method <> 'buyer' THEN
    RAISE EXCEPTION 'invalid_method' USING ERRCODE = '22023';
  END IF;
  o := public.declutter_lock_order(p_order_id);
  v_side := public.declutter_order_side(o.buyer_id, o.seller_id, v_uid);
  IF v_side IS NULL THEN
    RAISE EXCEPTION 'item_not_found' USING ERRCODE = 'PT404';
  END IF;
  IF o.status = 'handed_over' THEN
    RETURN jsonb_build_object('result', 'already_handed_over');
  END IF;
  IF o.status <> 'paid' THEN
    RAISE EXCEPTION 'order_not_paid' USING ERRCODE = '55000';
  END IF;
  IF v_side <> 'buyer' THEN
    -- the seller cannot tap "I got it" for the buyer
    RAISE EXCEPTION 'wrong_side' USING ERRCODE = '42501';
  END IF;
  -- BUY-17 (owner 11-03): on a porch pickup the buyer's "I got it" waits for the seller's porch photo
  -- (declutter_handovers.set_out_at): before it nobody has said the item is out, and the tap pays the seller.
  -- CHANGED (DBU-09, owner 2026-12-29 "Yes"): with no photo, the BUYER may say "I have it" once the booked pickup has
  -- started, and that finishes the sale like any "I got it". Only the buyer's own word does: the seller is refused above
  -- (wrong_side), and the sweep still never finishes a porch sale with no photo.
  IF o.handover = 'porch' AND NOT EXISTS (
       SELECT 1 FROM public.declutter_handovers h WHERE h.order_id = o.id AND h.set_out_at IS NOT NULL) THEN
    IF NOT EXISTS (SELECT 1 FROM public.declutter_bookings b WHERE b.order_id = o.id AND b.slot_start <= now()) THEN
      RAISE EXCEPTION 'porch_photo_not_in' USING ERRCODE = '22023',
        HINT = 'You can say you have it once your pickup time starts, or once the seller posts the porch photo.';
    END IF;
    -- "It wasn't put out" is running: the buyer's own report, with a refund on its way (declutter_handover_sweep (e)).
    IF EXISTS (SELECT 1 FROM public.declutter_handovers h WHERE h.order_id = o.id AND h.no_show_reported_at IS NOT NULL) THEN
      RAISE EXCEPTION 'not_put_out_reported' USING ERRCODE = '55000',
        HINT = 'You said it wasn''t put out, so this sale waits for the seller''s answer. If you have it now, message Support.';
    END IF;
  END IF;
  -- A seller delivery (20261028202844, #7): only once the seller marked it delivered, or from the delivery
  -- day on the Louisiana calendar. No time booked and not delivered: not yet.
  IF o.handover = 'seller_delivery' AND NOT EXISTS (
       SELECT 1 FROM public.declutter_seller_deliveries d
        WHERE d.order_id = o.id
          AND (d.delivered_at IS NOT NULL
               OR (d.status = 'booked' AND d.slot_start IS NOT NULL
                   AND (now() AT TIME ZONE 'America/Chicago')::date >= (d.slot_start AT TIME ZONE 'America/Chicago')::date))) THEN
    RAISE EXCEPTION 'not_delivered_yet' USING ERRCODE = '55000',
      HINT = 'You can confirm you got it from the delivery day, or once the seller marks it delivered.';
  END IF;
  -- A safe meeting spot or a door pickup (audit 1030 DB-3): only with a time booked, and from the hour before it
  -- that "I'm here" opens (declutter_meetup_rules().here_from_minutes_before).
  IF o.handover IN ('meetup', 'pickup_home') THEN
    SELECT b.slot_start INTO v_slot FROM public.declutter_bookings b WHERE b.order_id = o.id AND b.slot_start IS NOT NULL;
    IF v_slot IS NULL THEN
      RAISE EXCEPTION 'not_booked_yet' USING ERRCODE = '55000', HINT = 'Book a time first.';
    END IF;
    IF now() < v_slot - make_interval(mins => (public.declutter_meetup_rules() ->> 'here_from_minutes_before')::integer) THEN
      RAISE EXCEPTION 'got_it_too_early' USING ERRCODE = '55000',
        HINT = 'You can tap I got it from an hour before the booked time.';
    END IF;
  END IF;
  -- Shipping S2 (review fix 10): a shipped order only after the USPS delivered scan.
  IF o.handover = 'ship' AND NOT EXISTS (
       SELECT 1 FROM public.shipments s
        WHERE s.declutter_order_id = o.id AND s.tracking_status = 'delivered' AND s.delivered_at IS NOT NULL) THEN
    RAISE EXCEPTION 'not_delivered_yet' USING ERRCODE = '55000',
      HINT = 'You can confirm you got it once the post office scans it as delivered.';
  END IF;
  -- CHANGED (owner 10-30): the buyer's tap is enough, even on a sale held 60 days: that problem is nobody's report, and
  -- the buyer has just spoken. Any other open problem still holds it (declutter_complete_handover refuses).
  UPDATE public.declutter_problems SET status = 'withdrawn', withdrawn_at = now()
   WHERE order_id = o.id AND status = 'open' AND reporter_side = 'system';
  RETURN public.declutter_complete_handover(o.id, p_method);
END;
$function$;
REVOKE ALL ON FUNCTION public.declutter_confirm_handover(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_confirm_handover(uuid, text, text) TO authenticated, service_role;
