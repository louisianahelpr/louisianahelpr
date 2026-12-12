-- FTU-1761 review fixes: the free card's own checkout, and pricing of the paid card, use the same line rule.
--
-- 1. declutter_checkout_free took only the $0 lines when a TRADE was waiting. With a free claim and a priced line (no
--    trade) it took both and raised not_free_order, so neither checkout took the free claim. Now it takes only the $0 lines
--    whenever one is waiting (v_has_free); a cart of only priced lines is still not_free_order.
-- 2. beside the paid card's open order (its page or not) the free order is made already 'paid' (as declutter_pick_free_request
--    does) and the open order is neither refused nor superseded. Today's refusal and supersede stay when the open order
--    holds one of the $0 lines.
-- 3. declutter_delivery_quote and declutter_seller_delivery_offer price and check the lines the paid checkout takes
--    (a free claim that isn't a trade is left out when a priced line waits), so the quote equals what checkout charges.
-- Restated from 20261120184430 (checkout_free), 20261103072510 (delivery_quote), 20261103173728 (seller_delivery_offer);
-- changed lines marked CHANGED (FTU-1761). Replay-safe. Sensitive: money (checkout).
-- Proof: src/test/pglite/freeLineNotInPaidCheckout.pglite.mjs.

CREATE OR REPLACE FUNCTION public.declutter_checkout_free(p_seller_id uuid, p_handover text)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid;
  v_taker text;
  v_n integer;
  v_items integer;
  v_lines uuid[];
  v_existing record;
  v_order uuid;
  r record;
  v_place public.declutter_porch_places%ROWTYPE;
  v_has_swap boolean;  -- trades #8
  v_has_free boolean;  -- CHANGED (FTU-1761): a $0 line is waiting
  v_holds_free boolean := false;  -- CHANGED (FTU-1761): the open order holds one of the $0 lines checked out here
BEGIN
  -- Row 62: no require_feature (a claim is a sale already agreed), the same as declutter_start_checkout.
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  v_uid := public.declutter_assert_member(true);
  -- Free pickups at launch: at the seller's home or from the porch. Delivery costs money, so not for a $0 order.
  IF p_handover IS NULL OR p_handover NOT IN ('pickup_home', 'porch') THEN
    RAISE EXCEPTION 'handover_unavailable' USING ERRCODE = '22023',
      HINT = 'Free items are picked up: from the porch or at the seller''s home.';
  END IF;
  -- Lock order as checkout: items -> orders -> lines.
  PERFORM 1 FROM public.declutter_items i
   WHERE i.id IN (SELECT c.item_id FROM public.declutter_cart_items c
                   WHERE c.buyer_id = v_uid AND c.seller_id = p_seller_id AND c.status = 'in_cart')
   ORDER BY i.id FOR UPDATE;
  SELECT o.id, o.stripe_checkout_session_id INTO v_existing
    FROM public.declutter_orders o
   WHERE o.buyer_id = v_uid AND o.seller_id = p_seller_id AND o.status = 'awaiting_payment'
   FOR UPDATE;
  PERFORM 1 FROM public.declutter_cart_items c
   WHERE c.buyer_id = v_uid AND c.seller_id = p_seller_id AND c.status = 'in_cart'
   ORDER BY c.item_id FOR UPDATE;
  -- CHANGED (trades #8): when this seller's lines include a trade line, only the $0 lines check out here; a priced
  -- line from the same seller stays in the cart for its card checkout (a trade line can never join a card order).
  v_has_swap := EXISTS (SELECT 1 FROM public.declutter_cart_items c
                         WHERE c.buyer_id = v_uid AND c.seller_id = p_seller_id AND c.status = 'in_cart'
                           AND c.checkout_by > now() AND c.swap_id IS NOT NULL);
  -- CHANGED (FTU-1761): the same for any waiting $0 line (a free claim as well as a trade): this checkout takes only the
  -- $0 lines, and a priced line from the same seller stays for the paid checkout. A cart of only priced lines is still
  -- not_free_order below.
  v_has_free := EXISTS (SELECT 1 FROM public.declutter_cart_items c
                         WHERE c.buyer_id = v_uid AND c.seller_id = p_seller_id AND c.status = 'in_cart'
                           AND c.checkout_by > now() AND c.price_cents = 0);
  SELECT count(*), COALESCE(sum(c.price_cents), 0), ARRAY(SELECT c2.id FROM public.declutter_cart_items c2
           WHERE c2.buyer_id = v_uid AND c2.seller_id = p_seller_id AND c2.status = 'in_cart'
             AND c2.checkout_by > now() AND (c2.price_cents = 0 OR NOT v_has_free) ORDER BY c2.id)
    INTO v_n, v_items, v_lines
    FROM public.declutter_cart_items c
   WHERE c.buyer_id = v_uid AND c.seller_id = p_seller_id AND c.status = 'in_cart'
     AND c.checkout_by > now() AND (c.price_cents = 0 OR NOT v_has_free);
  IF v_n = 0 THEN
    RAISE EXCEPTION 'cart_empty' USING ERRCODE = '55000', HINT = 'Nothing from this seller is waiting for checkout.';
  END IF;
  IF v_items <> 0 THEN
    RAISE EXCEPTION 'not_free_order' USING ERRCODE = '22023', HINT = 'Some of these items have a price. Check out to pay for them.';
  END IF;
  IF public.declutter_seller_out(p_seller_id) OR public.are_users_blocked(p_seller_id, v_uid) THEN
    RAISE EXCEPTION 'item_not_found' USING ERRCODE = 'PT404';
  END IF;
  -- CHANGED (owner 2026-11-20): no ID check and no setup fee for a free claim or a trade. The first-timer gate
  -- (declutter_free_claim_gate) and the trade's ID check are gone; the address opens once the handover is chosen.
  IF p_handover = 'porch' AND EXISTS (
       SELECT 1 FROM public.declutter_cart_items c JOIN public.declutter_items i ON i.id = c.item_id
        WHERE c.id = ANY (v_lines) AND NOT i.porch_ok) THEN
    RAISE EXCEPTION 'porch_unavailable' USING ERRCODE = '22023',
      HINT = 'The seller asked to meet at their home for this item. Choose pickup at the seller''s home.';
  END IF;
  -- Owner 2026-10-28: the seller ticks which ways buyers may get each item (declutter_items.handovers,
  -- declutter_set_handovers); the ways checkout takes are those EVERY line here allows (an item listed before the
  -- choice, handovers NULL, allows every way). No fallback to the seller's door (owner 2026-10-28, Q2462 #3730:
  -- "let them chat to figure it out"): when no way works, the buyer and seller talk it through in a private
  -- Declutter chat and the missed-checkout strike waits (20261028235249_declutter_handover_talk).
  IF public.declutter_handover_refused(v_lines, p_handover) THEN
    RAISE EXCEPTION 'handover_not_offered' USING ERRCODE = '22023',
      HINT = 'The seller doesn''t offer that for one of these items. Choose another way to get it.';
  END IF;
  -- D-NEW14 (20261030164712): a free porch pickup from a seller with saved places is at the place the buyer picked.
  IF p_handover IN ('porch', 'pickup_home')
     AND EXISTS (SELECT 1 FROM public.declutter_porch_places pl WHERE pl.seller_id = p_seller_id) THEN
    SELECT pl.* INTO v_place
      FROM public.declutter_porch_place_choices ch
      JOIN public.declutter_porch_places pl ON pl.id = ch.place_id
     WHERE ch.buyer_id = v_uid AND ch.seller_id = p_seller_id AND pl.seller_id = p_seller_id
       FOR SHARE OF pl;
    IF v_place.id IS NULL THEN
      RAISE EXCEPTION 'porch_place_needed' USING ERRCODE = '22023',
        HINT = 'Pick which of the seller''s pickup places you''ll use.';
    END IF;
  END IF;
  -- CHANGED (FTU-1761): an open order is touched only when it holds one of these $0 lines. The paid card's open order
  -- (its page, or one waiting for a page) holds the priced lines only, so it stays exactly as it is.
  v_holds_free := v_existing.id IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.declutter_cart_items c WHERE c.id = ANY (v_lines) AND c.order_id = v_existing.id);
  -- An order still open on a payment page that holds one of these lines is never replaced here:
  -- that page could still be paid. The buyer finishes or leaves it first (it closes in 31 minutes).
  IF v_holds_free AND v_existing.stripe_checkout_session_id IS NOT NULL THEN
    RAISE EXCEPTION 'checkout_page_open' USING ERRCODE = '55000',
      HINT = 'A payment page for this seller is still open. Close it, then try again in a few minutes.';
  END IF;
  IF v_holds_free THEN
    UPDATE public.declutter_orders SET status = 'superseded', close_reason = 'superseded', closed_at = now()
     WHERE id = v_existing.id AND status = 'awaiting_payment';
  END IF;
  -- The order: $0 everywhere, paid_with 'free' (fee rule 'free' from the trigger), never a Stripe page,
  -- no setup fee. It is paid-equivalent at once: the existing handover RPCs take it from here.
  -- CHANGED (FTU-1761): beside the paid card's open order it is made already 'paid' (as declutter_pick_free_request
  -- does), so it never meets declutter_orders_one_awaiting; paid_at is set below, once the lines are linked.
  INSERT INTO public.declutter_orders (buyer_id, seller_id, handover, items_cents, premium_cents, tax_cents,
                                       delivery_cents, total_cents, setup_fee_cents, paid_with, status, card_fee_cents)
  VALUES (v_uid, p_seller_id, p_handover, 0, 0, 0, 0, 0, 0, 'free',
          CASE WHEN v_existing.id IS NOT NULL AND NOT v_holds_free THEN 'paid' ELSE 'awaiting_payment' END, 0)
  RETURNING id INTO v_order;
  UPDATE public.declutter_cart_items c SET order_id = v_order WHERE c.id = ANY (v_lines);
  IF v_place.id IS NOT NULL THEN
    INSERT INTO public.declutter_order_porch_places (order_id, seller_id, place_id, label, address, area, lat, lng, weekdays)
    VALUES (v_order, p_seller_id, v_place.id, v_place.label, v_place.address, v_place.area, v_place.lat, v_place.lng, v_place.weekdays);
  END IF;
  UPDATE public.declutter_orders SET status = 'paid', paid_at = now(), card_fee_cents = 0
   WHERE id = v_order AND paid_at IS NULL;
  FOR r IN
    UPDATE public.declutter_cart_items c SET status = 'paid', closed_at = now()
     WHERE c.order_id = v_order AND c.status = 'in_cart'
    RETURNING c.item_id
  LOOP
    UPDATE public.declutter_items SET status = 'sold', updated_at = now() WHERE id = r.item_id AND status = 'reserved';
  END LOOP;
  SELECT public.member_display_name(p.full_name, 'Someone') INTO v_taker FROM public.profiles p WHERE p.user_id = v_uid;
  -- CHANGED (trades #2): a trade pickup says trade, never "free item". Its own kind (declutter_pickups), since
  -- declutter_notice_type does not list these titles (src/test/declutterNoticeKinds.test.ts).
  IF v_has_swap THEN
    PERFORM public.declutter_notify(v_uid, 'declutter_pickups', 'Trade pickup set',
      'Your trade pickup is set. Next: choose when to pick it up. No money changes hands.',
      '/declutter?view=cart', p_seller_id);
    PERFORM public.declutter_notify(p_seller_id, 'declutter_pickups', 'Trade pickup chosen',
      COALESCE(v_taker, 'Someone') || ' chose how to pick up their trade item. No money changes hands.',
      '/declutter?tab=selling', v_uid);
  ELSE
  PERFORM public.declutter_notify(v_uid, 'payment', 'It''s yours',
    'Your free item is set. Next: choose when to pick it up. Nothing was charged.',
    '/declutter?view=cart', p_seller_id);
  PERFORM public.declutter_notify(p_seller_id, 'payment', 'Free item claimed',
    COALESCE(v_taker, 'Someone') || ' is picking up your free item. Nothing to pay and nothing to set up.',
    '/declutter?tab=selling', v_uid);
  END IF;
  RETURN v_order;
END;
$fn$;

CREATE OR REPLACE FUNCTION public.declutter_delivery_quote(p_seller_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid;
  q record;
  v_lines uuid[];
  v_has_paid boolean;
BEGIN
  PERFORM public.require_feature('declutter');
  v_uid := public.declutter_assert_member(true);
  IF p_seller_id IS NULL THEN
    RAISE EXCEPTION 'item_not_found' USING ERRCODE = 'PT404';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.declutter_cart_items c
                  WHERE c.buyer_id = v_uid AND c.seller_id = p_seller_id
                    AND c.status = 'in_cart' AND c.checkout_by > now()) THEN
    RAISE EXCEPTION 'cart_empty' USING ERRCODE = '55000';
  END IF;
  IF public.declutter_seller_out(p_seller_id) OR public.are_users_blocked(p_seller_id, v_uid) THEN
    RAISE EXCEPTION 'item_not_found' USING ERRCODE = 'PT404';
  END IF;
  -- CHANGED (FTU-1761): priced exactly the lines the paid checkout takes (declutter_start_checkout): when a priced line
  -- waits, a free claim (not a trade) is left out, so the quote matches the checkout.
  v_has_paid := EXISTS (SELECT 1 FROM public.declutter_cart_items c
                         WHERE c.buyer_id = v_uid AND c.seller_id = p_seller_id AND c.status = 'in_cart'
                           AND c.checkout_by > now() AND c.price_cents > 0);
  v_lines := ARRAY(SELECT c.id FROM public.declutter_cart_items c
                    WHERE c.buyer_id = v_uid AND c.seller_id = p_seller_id AND c.status = 'in_cart'
                      AND c.checkout_by > now() AND (c.price_cents > 0 OR c.source = 'swap' OR NOT v_has_paid)
                    ORDER BY c.id);
  SELECT * INTO q FROM public.declutter_delivery_compute(v_uid, p_seller_id, v_lines);
  RETURN jsonb_build_object('road_miles', q.road_miles, 'size', q.size, 'delivery_cents', q.delivery_cents,
    'base_cents', q.base_cents, 'per_mile_cents', q.per_mile_cents, 'size_cents', q.size_cents,
    'dropoff_area', q.dropoff_area);
END;
$fn$;

CREATE OR REPLACE FUNCTION public.declutter_seller_delivery_offer(p_seller_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid;
  v_lines uuid[];
  v_has_paid boolean;
  v_rules jsonb := public.declutter_seller_delivery_rules();
  c record;
  v_open uuid;
  v_held timestamptz;
  v_slots timestamptz[] := '{}';
  v_reason text;
BEGIN
  PERFORM public.require_feature('declutter');
  PERFORM public.require_feature('declutter_seller_delivery');
  v_uid := public.declutter_assert_member(false);
  IF p_seller_id IS NULL OR p_seller_id = v_uid THEN
    RAISE EXCEPTION 'item_not_found' USING ERRCODE = 'PT404';
  END IF;
  -- CHANGED (FTU-1761): the lines the paid checkout takes: a free claim (not a trade) is left out when a priced line waits.
  v_has_paid := EXISTS (SELECT 1 FROM public.declutter_cart_items x
                         WHERE x.buyer_id = v_uid AND x.seller_id = p_seller_id AND x.status = 'in_cart'
                           AND x.checkout_by > now() AND x.price_cents > 0);
  v_lines := ARRAY(SELECT x.id FROM public.declutter_cart_items x
                    WHERE x.buyer_id = v_uid AND x.seller_id = p_seller_id AND x.status = 'in_cart'
                      AND x.checkout_by > now() AND (x.price_cents > 0 OR x.source = 'swap' OR NOT v_has_paid)
                    ORDER BY x.id);
  -- Nothing from this seller is waiting (audit 2 LO2-1, 20261028200440): an answer, not an error. Asked before
  -- the seller is looked at, so it says nothing about the seller (no schedule or ban oracle).
  IF cardinality(v_lines) = 0 THEN
    RETURN jsonb_build_object('available', false, 'reason', 'cart_empty', 'rate_cents', NULL, 'base_rate_cents', NULL,
      'free_over_cents', NULL, 'items_cents', NULL, 'radius_miles', NULL, 'dropoff_area', NULL,
      'slot_minutes', (v_rules ->> 'slot_minutes')::integer, 'slots', '[]'::jsonb, 'held_slot', NULL);
  END IF;
  IF public.declutter_seller_out(p_seller_id) OR public.are_users_blocked(p_seller_id, v_uid) THEN
    RAISE EXCEPTION 'item_not_found' USING ERRCODE = 'PT404';
  END IF;
  SELECT * INTO c FROM public.declutter_seller_delivery_check(v_uid, p_seller_id, v_lines);
  SELECT o.id INTO v_open FROM public.declutter_orders o
   WHERE o.buyer_id = v_uid AND o.seller_id = p_seller_id AND o.status = 'awaiting_payment';
  SELECT d.slot_start INTO v_held FROM public.declutter_seller_deliveries d
   WHERE d.order_id = v_open AND d.status = 'held' AND d.held_until > now();
  IF c.reason IS NULL THEN
    v_slots := ARRAY(SELECT s FROM public.declutter_delivery_open_slots(p_seller_id, v_open) s);
  END IF;
  v_reason := COALESCE(c.reason, CASE WHEN cardinality(v_slots) = 0 THEN 'no_times' END);
  RETURN jsonb_build_object(
    'available', v_reason IS NULL,
    'reason', v_reason,
    -- What this order pays (0 = free) and why: the seller's rate, their free-delivery amount,
    -- and this order's items total from the seller (owner 2026-10-27).
    'rate_cents', c.rate_cents,
    'base_rate_cents', c.base_rate_cents,
    'free_over_cents', c.free_over_cents,
    'items_cents', c.items_cents,
    'radius_miles', c.radius_miles,
    'dropoff_area', c.dropoff_area,
    'slot_minutes', (v_rules ->> 'slot_minutes')::integer,
    'slots', to_jsonb(v_slots),
    'held_slot', v_held);
END;
$fn$;

REVOKE ALL ON FUNCTION public.declutter_checkout_free(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_checkout_free(uuid, text) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.declutter_delivery_quote(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_delivery_quote(uuid) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.declutter_seller_delivery_offer(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_seller_delivery_offer(uuid) TO authenticated, service_role;
