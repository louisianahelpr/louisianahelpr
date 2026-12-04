-- Fix queue 1203, packet Q1-05 review: Pay in a hold's last minutes, and the buyer's price in offer and watch notices.
--
-- DEC-122. Starting checkout stretches each line's hold to the Stripe page's end (declutter_attach_checkout_session,
-- capped at the line's hold + 31 min), and the cart shows that time. But declutter_start_checkout starts nothing after
-- the line's own hold + 10 min (BUY-1), and it ran that window before its idempotent return. So Back from Stripe, then
-- Pay again in the last ~16 minutes of a hold, failed with cart_empty while the cart still said the item was held (on a
-- 24-hour accepted offer that ends in the missed-checkout strike). The first fix handed the page back from the edge,
-- which skipped every check the RPC's idempotent return makes (drop-off address and miles, seller delivery address,
-- porch place and hours, ban and member gates, the door choice). Fixed here in SQL instead:
--   1. declutter_start_checkout: a line on the buyer's open order that already has a page passes the window too, so
--      Pay again reaches the idempotent return (the same page, every check intact). That exception reaches the
--      idempotent return ONLY (review 2, DEC-122): when anything changed (handover, drop-off, delivery price, slot,
--      spot, pickup time, quote, bundle, a line added) and a line of the checkout is past its hold + 10 min, it raises
--      new_page_too_late before the old order is superseded, so no replacement page starts past the window and the
--      open order and its page are left alone. Inside the window a changed order still supersedes as before. The
--      stretch cap and declutter_mark_order_paid's full refund for a page paid after its lines left the cart are
--      unchanged.
--   2. declutter_new_page_in_time (new, service_role only): raises new_page_too_late when a line of this checkout is
--      past its hold + 10 min. The edge asks before it closes a page it means to replace (a page of the other kind, or
--      a gift order's remainder page), so a buyer is never left with no page at all.
--   3. declutter_my_cart gains pay_until: until when Pay works for a line (the hold on an open order with a page;
--      otherwise the hold + 10 min, or the hold if that ends first). The cart's time and the Pay button use it.
--
-- FTU-0767 / FTU-1760. The app shows one buyer price everywhere (item + declutter_buyer_fee_cents), but these notices
-- still said the bare item price: the counteroffer to the buyer ("You got a $12.00 counteroffer" while the counter
-- sheet says $13.30), the automatic counter at the lowest price, both offer-to-saver notices ("for $22.50 (was $25.00)"),
-- and the price-drop notice to watchers ("dropped to $13" while the card shows $14.35). Only the buyer-facing amounts
-- change (4 to 8 below); every seller notice keeps the item price.
--
-- Each function is restated VERBATIM from its newest definition (named above each one), changed lines marked
-- "CHANGED 20261203181503". Grants restated by role name. Replay-safe: CREATE OR REPLACE throughout; declutter_my_cart
-- is DROP IF EXISTS + CREATE (a new OUT column), as 20261112054500 did.
-- Proof: src/test/pglite/fixQueueQ105Review.pglite.mjs. Sensitive: money (checkout) and authz (definer reads).

-- 1. declutter_start_checkout, restated VERBATIM from 20261120184430_declutter_no_id_no_setup_fee.sql; changed lines marked.
CREATE OR REPLACE FUNCTION public.declutter_start_checkout(p_seller_id uuid, p_handover text, p_slot_start timestamptz DEFAULT NULL,
  p_handoff text DEFAULT NULL, p_quote_id uuid DEFAULT NULL)
RETURNS TABLE (order_id uuid, items_cents integer, premium_cents integer, tax_cents integer,
               total_cents integer, superseded_session_id text, checkout_session_id text, delivery_cents integer,
               shipping_cents integer)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid;
  v_items integer;
  v_premium integer;
  v_order uuid;
  v_old_session text;
  v_n integer;
  v_lines uuid[];
  v_existing record;
  v_delivery integer := 0;
  v_setup integer := 0;
  v_dropoff_key text;
  q record;
  sd record;
  v_sd_dropoff text;
  v_rules jsonb := public.declutter_seller_delivery_rules();
  v_spot public.declutter_meetup_spots%ROWTYPE;
  v_bundle_off integer := 0;
  v_place public.declutter_porch_places%ROWTYPE;
  v_pickup_end timestamptz;
  v_shipping integer := 0;
  v_quote public.shipping_quotes%ROWTYPE;
BEGIN
  -- Row 62 (B44): no require_feature here. Nothing NEW can start without the
  -- switch (offer, Buy and accept all require it); a line already in the cart
  -- is a sale already agreed, and checkout below needs one.
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  v_uid := public.declutter_assert_member(true);
  IF p_handover IS NULL OR p_handover NOT IN ('pickup_home', 'porch', 'delivery', 'seller_delivery', 'meetup', 'ship') THEN
    RAISE EXCEPTION 'handover_unavailable' USING ERRCODE = '22023',
      HINT = 'Choose porch pickup, pickup at the seller''s home, a safe meeting spot, delivery by the seller, or Helpr delivery.';
  END IF;
  -- Q2425: a safe meeting spot is new work for the seller, so it needs the switch (row 62's rule).
  IF p_handover = 'meetup' THEN
    PERFORM public.require_feature('declutter');
  END IF;
  -- Slice 5: delivery is new work for a Helpr, so it needs the switch (row 62:
  -- a member the switch is off for can still finish with a pickup).
  IF p_handover = 'delivery' THEN
    PERFORM public.require_feature('declutter');
  END IF;
  -- Seller delivery is new work for the seller: both switches. The buyer says
  -- how they want it: left at the door or handed to them (owner 2026-10-22).
  IF p_handover = 'seller_delivery' THEN
    PERFORM public.require_feature('declutter');
    PERFORM public.require_feature('declutter_seller_delivery');
    IF p_handoff IS NULL OR p_handoff NOT IN ('leave', 'hand') THEN
      RAISE EXCEPTION 'invalid_handoff' USING ERRCODE = '22023',
        HINT = 'Choose "Leave it at my door" or "Hand it to me".';
    END IF;
  ELSIF p_handover = 'ship' THEN
    -- Shipping S3 (Q2259): new work for the seller, so both switches (row 62's rule); the buyer's quote is required.
    PERFORM public.require_feature('declutter');
    PERFORM public.require_feature('declutter_shipping');
    IF p_quote_id IS NULL THEN
      RAISE EXCEPTION 'shipping_quote_needed' USING ERRCODE = '22023', HINT = 'Get a shipping price for your address first.';
    END IF;
    p_slot_start := NULL;
    p_handoff := NULL;
  ELSIF p_handover IN ('porch', 'pickup_home', 'meetup') THEN
    -- B110 (owner 11-01): the buyer picks the pickup day and time BEFORE paying. Optional (NULL: an older app, or a
    -- seller with no times; the buyer books after paying as before). Checked here for the future and the 7-day
    -- pickup deadline; inside the seller's hours below, once the order (and its frozen place) exists.
    p_handoff := NULL;
    IF p_slot_start IS NOT NULL
       AND (p_slot_start <= now() OR p_slot_start + interval '30 minutes' > now() + interval '7 days') THEN
      RAISE EXCEPTION 'invalid_slot' USING ERRCODE = '22023',
        HINT = 'Pick a pickup time in the future, within the next 7 days.';
    END IF;
  ELSE
    p_slot_start := NULL;
    p_handoff := NULL;
  END IF;

  IF p_handover <> 'ship' THEN
    p_quote_id := NULL;
  END IF;

  -- Lock order: items -> orders -> lines.
  PERFORM 1 FROM public.declutter_items i
   WHERE i.id IN (SELECT c.item_id FROM public.declutter_cart_items c
                   WHERE c.buyer_id = v_uid AND c.seller_id = p_seller_id AND c.status = 'in_cart')
   ORDER BY i.id FOR UPDATE;
  SELECT o.id, o.handover, o.stripe_checkout_session_id, o.items_cents, o.premium_cents, o.tax_cents, o.total_cents,
         o.delivery_cents, o.setup_fee_cents,
         (SELECT od.dropoff_address || '|' || od.road_miles FROM public.declutter_order_deliveries od WHERE od.order_id = o.id) AS dropoff_key,
         (SELECT x.slot_start FROM public.declutter_seller_deliveries x
           WHERE x.order_id = o.id AND x.status = 'held' AND x.held_until > now()) AS held_slot,
         (SELECT x.dropoff_address FROM public.declutter_seller_deliveries x WHERE x.order_id = o.id) AS sd_dropoff,
         (SELECT m.spot_id FROM public.declutter_order_meetups m WHERE m.order_id = o.id) AS meetup_spot,
         -- Review 2026-10-31 (low): and the place's hours (20261031145652), so edited hours never reuse a stale order.
         (SELECT pp.place_id::text || '|' || pp.address || '|' || pp.lat || '|' || pp.lng || '|' || pp.weekdays::text
                 || '|' || coalesce(pp.windows::text, '')
            FROM public.declutter_order_porch_places pp WHERE pp.order_id = o.id) AS porch_key,
         ARRAY(SELECT c.id FROM public.declutter_cart_items c WHERE c.order_id = o.id AND c.status = 'in_cart' ORDER BY c.id) AS lines,
         o.pickup_slot_start,
         o.shipping_cents, o.shipping_quote_id
    INTO v_existing
    FROM public.declutter_orders o
   WHERE o.buyer_id = v_uid AND o.seller_id = p_seller_id AND o.status = 'awaiting_payment'
   FOR UPDATE;
  PERFORM 1 FROM public.declutter_cart_items c
   WHERE c.buyer_id = v_uid AND c.seller_id = p_seller_id AND c.status = 'in_cart'
   ORDER BY c.item_id FOR UPDATE;
  SELECT count(*), COALESCE(sum(c.price_cents), 0), ARRAY(SELECT c2.id FROM public.declutter_cart_items c2
           WHERE c2.buyer_id = v_uid AND c2.seller_id = p_seller_id AND c2.status = 'in_cart'
             AND c2.checkout_by > now()
             -- BUY-1 follow-up (lh-money-escrow): no new page once the line's own hold plus 10 min is over.
             AND (now() <= c2.created_at + public.declutter_hold_length(c2.price_cents, c2.source) + interval '10 minutes'
                  -- CHANGED 20261203181503 (DEC-122): or the line is on the open order that already has a page, so
                  -- Pay again reaches the idempotent return below (the same page, every check intact).
                  OR (c2.order_id = v_existing.id AND v_existing.stripe_checkout_session_id IS NOT NULL))
           ORDER BY c2.id)
    INTO v_n, v_items, v_lines
    FROM public.declutter_cart_items c
   WHERE c.buyer_id = v_uid AND c.seller_id = p_seller_id AND c.status = 'in_cart'
     AND c.checkout_by > now()
     -- BUY-1 follow-up: the same limit as the line list above.
     AND (now() <= c.created_at + public.declutter_hold_length(c.price_cents, c.source) + interval '10 minutes'
          -- CHANGED 20261203181503 (DEC-122): the same exception as the line list above.
          OR (c.order_id = v_existing.id AND v_existing.stripe_checkout_session_id IS NOT NULL));
  -- The caller's own cart first: an empty cart says nothing about the seller
  -- (no ban / strike / tax-flag oracle on an arbitrary id).
  IF v_n = 0 THEN
    RAISE EXCEPTION 'cart_empty' USING ERRCODE = '55000', HINT = 'Nothing from this seller is waiting for checkout.';
  END IF;
  -- Q2427: the seller's bundle discount on the paid lines (2 or more), from each line's ORIGINAL price every time,
  -- never below the item's floor (declutter_bundle_targets). The lines are locked above. Free lines never change.
  UPDATE public.declutter_cart_items c
     SET price_cents = t.target_cents,
         list_price_cents = CASE WHEN t.target_cents < t.base_cents THEN t.base_cents END
    FROM public.declutter_bundle_targets(p_seller_id, v_lines) t
   WHERE c.id = t.line_id
     AND (c.price_cents IS DISTINCT FROM t.target_cents
          OR c.list_price_cents IS DISTINCT FROM CASE WHEN t.target_cents < t.base_cents THEN t.base_cents END);
  SELECT COALESCE(sum(c.price_cents), 0)::integer,
         COALESCE(sum(COALESCE(c.list_price_cents, c.price_cents) - c.price_cents), 0)::integer
    INTO v_items, v_bundle_off
    FROM public.declutter_cart_items c WHERE c.id = ANY (v_lines);
  -- Only free items (20261027170717): nothing to pay, so never a payment page (no fee, no setup fee).
  -- declutter_checkout_free takes it. A cart mixing free and paid lines checks out here as usual:
  -- the free lines are $0 and the fee is on the paid total.
  IF v_items = 0 THEN
    RAISE EXCEPTION 'free_order' USING ERRCODE = '22023', HINT = 'These items are free. Choose a pickup and tap Get it free.';
  END IF;
  -- B33 tax hook: a business-like seller's sale is never taken untaxed.
  IF EXISTS (SELECT 1 FROM public.declutter_seller_flags f
              WHERE f.user_id = p_seller_id AND f.business_like) THEN
    RAISE EXCEPTION 'seller_tax_not_ready' USING ERRCODE = '55000',
      HINT = 'Checkout for this seller is not available yet.';
  END IF;
  IF public.declutter_seller_out(p_seller_id) OR public.are_users_blocked(p_seller_id, v_uid) THEN
    RAISE EXCEPTION 'item_not_found' USING ERRCODE = 'PT404';
  END IF;
  -- Row 101: porch only when EVERY line's item allows it. Read from the lines
  -- this checkout groups (v_lines), under the item locks taken above. Before the
  -- idempotent return, so no open porch order is handed back either.
  IF p_handover = 'porch' AND EXISTS (
       SELECT 1 FROM public.declutter_cart_items c
         JOIN public.declutter_items i ON i.id = c.item_id
        WHERE c.id = ANY (v_lines) AND NOT i.porch_ok) THEN
    RAISE EXCEPTION 'porch_unavailable' USING ERRCODE = '22023',
      HINT = 'The seller asked buyers to meet at their home for this item. Choose pickup at the seller''s home.';
  END IF;
  -- Owner 2026-10-28: the seller ticks which ways buyers may get each item (declutter_items.handovers,
  -- declutter_set_handovers); the ways checkout takes are those EVERY line here allows (an item listed before the
  -- choice, handovers NULL, allows every way). No fallback to the seller's door (owner 2026-10-28, Q2462 #3730:
  -- "let them chat to figure it out"): when no way works, the buyer and seller talk it through in a private
  -- Declutter chat and the missed-checkout strike waits (20261028235249_declutter_handover_talk).
  -- Shipping S3: an item ships only when its seller picked a parcel for it ("Ship it": declutter_items.ship_preset,
  -- small items only by its CHECK); the handovers ticks do not name 'ship'.
  IF p_handover = 'ship' AND EXISTS (
       SELECT 1 FROM public.declutter_cart_items c
         JOIN public.declutter_items i ON i.id = c.item_id
        WHERE c.id = ANY (v_lines) AND i.ship_preset IS NULL) THEN
    RAISE EXCEPTION 'handover_not_offered' USING ERRCODE = '22023',
      HINT = 'The seller doesn''t ship one of these items. Choose another way to get it.';
  END IF;
  IF p_handover <> 'ship' AND public.declutter_handover_refused(v_lines, p_handover) THEN
    RAISE EXCEPTION 'handover_not_offered' USING ERRCODE = '22023',
      HINT = 'The seller doesn''t offer that for one of these items. Choose another way to get it.';
  END IF;
  -- D-NEW14 (owner-approved 2026-10-29, 20261030164712): a seller with saved porch places hands over at the ONE the
  -- buyer picked (declutter_set_porch_place), for a porch pickup and for Helpr delivery alike. Read under a share
  -- lock so the seller cannot edit it mid-checkout; it is frozen on the order below. A seller with no places: as before.
  IF p_handover IN ('porch', 'pickup_home', 'delivery')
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
  -- Slice 5: the delivery for exactly these lines, from server data only.
  IF p_handover = 'delivery' THEN
    SELECT * INTO q FROM public.declutter_delivery_compute(v_uid, p_seller_id, v_lines);
    v_delivery := q.delivery_cents;
    v_dropoff_key := q.dropoff_address || '|' || q.road_miles;
  END IF;
  -- Seller delivery: under the seller's setting-row lock (held to the end of
  -- this transaction), taken BEFORE the setting is read (lh-money-escrow review
  -- of the free-delivery change #1): a seller saving a new price or turning
  -- delivery off mid-checkout is either seen here or waits, so the order never
  -- freezes terms the seller already changed. Then the setting, items, address,
  -- range and the rate; then the slot.
  IF p_handover = 'seller_delivery' THEN
    PERFORM 1 FROM public.declutter_seller_delivery s WHERE s.seller_id = p_seller_id FOR UPDATE;
    SELECT * INTO sd FROM public.declutter_seller_delivery_check(v_uid, p_seller_id, v_lines);
    IF sd.reason = 'address_needed' THEN
      RAISE EXCEPTION 'delivery_address_needed' USING ERRCODE = '22023', HINT = 'Enter the address to deliver to.';
    ELSIF sd.reason = 'out_of_range' THEN
      RAISE EXCEPTION 'delivery_out_of_range' USING ERRCODE = '22023',
        HINT = 'This seller doesn''t deliver that far. Choose pickup or another delivery.';
    ELSIF sd.reason IS NOT NULL THEN
      RAISE EXCEPTION 'seller_delivery_unavailable' USING ERRCODE = '22023',
        HINT = 'This seller can''t deliver these items. Choose another way to get them.';
    END IF;
    IF p_slot_start IS NULL OR NOT EXISTS (
         SELECT 1 FROM public.declutter_delivery_open_slots(p_seller_id, v_existing.id) s WHERE s = p_slot_start) THEN
      RAISE EXCEPTION 'slot_unavailable' USING ERRCODE = '22023',
        HINT = 'That delivery time was just taken or is no longer open. Pick another time.';
    END IF;
    -- Q2427 (lh-money-escrow follow-up review #1): the rate from THIS checkout's items total (v_items, from the
    -- lines it locked and priced above), never the check's own re-computation: the check reads the bundle rule
    -- and floors in a later snapshot (after the setting-row wait), so a rule saved in between could otherwise
    -- price the delivery on one total and the items on another. The seller's rate and free-over amount are the
    -- locked setting row's (sd.base_rate_cents, sd.free_over_cents).
    v_delivery := public.declutter_seller_delivery_rate_cents(sd.base_rate_cents, sd.free_over_cents, v_items);
    v_sd_dropoff := sd.dropoff_address;
  END IF;

  -- Shipping S3: the price is the buyer's own stored quote (ship-rates), never a number from the client: for this
  -- buyer and seller, still fresh, and for exactly the lines this checkout groups (one parcel, decision 10). A quote
  -- for other lines (one added, one expired) is stale: the app asks ship-rates again.
  IF p_handover = 'ship' THEN
    SELECT q2.* INTO v_quote FROM public.shipping_quotes q2
     WHERE q2.id = p_quote_id AND q2.buyer_id = v_uid AND q2.seller_id = p_seller_id;
    IF v_quote.id IS NULL OR v_quote.expires_at <= now()
       OR ARRAY(SELECT x FROM unnest(v_quote.cart_item_ids) x ORDER BY x) IS DISTINCT FROM v_lines THEN
      RAISE EXCEPTION 'shipping_quote_stale' USING ERRCODE = '22023',
        HINT = 'That shipping price ran out. Get a new one for your address.';
    END IF;
    v_shipping := v_quote.rate_cents;
  END IF;

  -- Q2425: a safe meeting spot is the one the buyer chose for this seller (declutter_set_meetup_spot), still
  -- active and still near these items. Never the seller's home: the address is not shared for a meetup.
  IF p_handover = 'meetup' THEN
    SELECT s.* INTO v_spot
      FROM public.declutter_meetup_choices mc
      JOIN public.declutter_meetup_spots s ON s.id = mc.spot_id
     WHERE mc.buyer_id = v_uid AND mc.seller_id = p_seller_id AND s.active
       AND public.declutter_meetup_spot_near_lines(s.id, v_lines);
    IF v_spot.id IS NULL THEN
      RAISE EXCEPTION 'meetup_spot_needed' USING ERRCODE = '22023',
        HINT = 'Pick a safe meeting spot near the seller.';
    END IF;
  END IF;

  -- CHANGED (owner 2026-11-20): a Declutter purchase never carries the one-time account setup fee (Q2352's
  -- first-purchase $2 is removed). setup_fee_cents stays on the order, always 0 from here.
  v_setup := 0;

  -- Idempotent (money review #3): the same lines and the same handover return
  -- the order already open, and its Stripe session for the app to reuse.
  -- Slice 5: and the same delivery (fee and drop-off). Seller delivery: and
  -- the same slot, still held, to the same address.
  IF v_existing.id IS NOT NULL AND v_existing.handover = p_handover AND v_existing.lines = v_lines
     AND v_existing.delivery_cents = v_delivery
     AND v_existing.dropoff_key IS NOT DISTINCT FROM v_dropoff_key
     -- Q2352: and the same setup fee (paid elsewhere since: a fresh order without it).
     AND v_existing.setup_fee_cents = v_setup
     -- Q2427: and the items total the bundle rule gives now (a changed or removed rule opens a new order).
     AND v_existing.items_cents = v_items
     AND (p_handover <> 'seller_delivery'
          OR (v_existing.held_slot = p_slot_start AND v_existing.sd_dropoff IS NOT DISTINCT FROM v_sd_dropoff))
     -- D-NEW14: and the same porch place, as it is now (an edited or changed place opens a new order).
     AND v_existing.porch_key IS NOT DISTINCT FROM
         (v_place.id::text || '|' || v_place.address || '|' || v_place.lat || '|' || v_place.lng || '|' || v_place.weekdays::text
          || '|' || coalesce(v_place.windows::text, ''))
     -- Q2425: and the same meeting spot.
     AND (p_handover <> 'meetup' OR v_existing.meetup_spot IS NOT DISTINCT FROM v_spot.id)
     -- B110: and the same pickup time (a changed time opens a new order; the app closes the old page first).
     AND (p_handover NOT IN ('porch', 'pickup_home', 'meetup')
          OR v_existing.pickup_slot_start IS NOT DISTINCT FROM p_slot_start)
     -- Shipping S3: and the same quote (a new price or address opens a new order).
     AND v_existing.shipping_quote_id IS NOT DISTINCT FROM p_quote_id
     AND v_existing.shipping_cents = v_shipping THEN
    -- lh-money-escrow review #1: an order handed back with NO page yet (the
    -- last try failed before Stripe attached one) gets a new page that lives
    -- 31 min from now, so its hold is re-armed from now too (the setting row
    -- is locked above). An order with a page keeps its hold: the page dies first.
    IF p_handover = 'seller_delivery' AND v_existing.stripe_checkout_session_id IS NULL THEN
      UPDATE public.declutter_seller_deliveries x
         SET held_until = now() + make_interval(mins => (v_rules ->> 'hold_minutes')::integer), updated_at = now()
       WHERE x.order_id = v_existing.id AND x.status = 'held' AND x.held_until > now();
    END IF;
    -- A changed door choice moves no money: it is updated on the order already open.
    IF p_handover = 'seller_delivery' THEN
      UPDATE public.declutter_seller_deliveries x SET handoff = p_handoff, updated_at = now()
       WHERE x.order_id = v_existing.id AND x.handoff IS DISTINCT FROM p_handoff;
    END IF;
    RETURN QUERY SELECT v_existing.id, v_existing.items_cents, v_existing.premium_cents, v_existing.tax_cents,
                        v_existing.total_cents, NULL::text, v_existing.stripe_checkout_session_id, v_existing.delivery_cents,
                        v_existing.shipping_cents;
    RETURN;
  END IF;
  -- CHANGED 20261203181503 (DEC-122 review 2): the window exception above reaches the idempotent return only. A line past
  -- its hold + 10 min never gets a NEW page: the open order (and its page) is left as it is, the change is refused.
  IF EXISTS (SELECT 1 FROM public.declutter_cart_items c
              WHERE c.id = ANY (v_lines)
                AND now() > c.created_at + public.declutter_hold_length(c.price_cents, c.source) + interval '10 minutes') THEN
    RAISE EXCEPTION 'new_page_too_late' USING ERRCODE = '55000',
      HINT = 'There isn''t time left to open a new payment page. If checkout is open on another device, pay there.';
  END IF;
  IF v_existing.id IS NOT NULL THEN
    UPDATE public.declutter_orders SET status = 'superseded', close_reason = 'superseded', closed_at = now()
     WHERE id = v_existing.id AND status = 'awaiting_payment';
    v_old_session := v_existing.stripe_checkout_session_id;
  END IF;

  -- F1: 5% of the item total + 70c, once per checkout (card cost inside it).
  -- The Helpr delivery fee is not part of the item total (row 29 prices it
  -- alone); the seller's delivery rate is (owner 2026-10-22, the shipping rule).
  v_premium := CASE WHEN p_handover = 'seller_delivery'
                    THEN public.declutter_buyer_fee_cents_seller_delivery(v_items, v_delivery)
                    -- Shipping S3 (decision 2): 5% of items + shipping + 70c, so the card fee is always covered.
                    WHEN p_handover = 'ship' THEN public.declutter_buyer_fee_cents_ship(v_items, v_shipping)
                    ELSE public.declutter_buyer_fee_cents(v_items) END;
  INSERT INTO public.declutter_orders (buyer_id, seller_id, handover, items_cents, premium_cents, tax_cents,
                                       delivery_cents, total_cents, setup_fee_cents, bundle_discount_cents,
                                       shipping_cents, shipping_quote_id)
  VALUES (v_uid, p_seller_id, p_handover, v_items, v_premium, 0, v_delivery, v_items + v_premium + v_delivery + v_shipping,
          v_setup, v_bundle_off, v_shipping, p_quote_id)
  RETURNING id INTO v_order;
  UPDATE public.declutter_cart_items c SET order_id = v_order
   WHERE c.id = ANY (v_lines);
  IF p_handover = 'delivery' THEN
    INSERT INTO public.declutter_order_deliveries (order_id, dropoff_address, dropoff_area, dropoff_lat, dropoff_lng,
                                                   road_miles, size, delivery_cents)
    VALUES (v_order, q.dropoff_address, q.dropoff_area, q.dropoff_lat, q.dropoff_lng, q.road_miles, q.size, v_delivery);
  END IF;
  IF p_handover = 'seller_delivery' THEN
    INSERT INTO public.declutter_seller_deliveries (order_id, buyer_id, seller_id, status, slot_start, slot_end, held_until,
                                                    dropoff_address, dropoff_area, dropoff_lat, dropoff_lng, handoff)
    VALUES (v_order, v_uid, p_seller_id, 'held', p_slot_start,
            p_slot_start + make_interval(mins => (v_rules ->> 'slot_minutes')::integer),
            now() + make_interval(mins => (v_rules ->> 'hold_minutes')::integer),
            sd.dropoff_address, sd.dropoff_area, sd.dropoff_lat, sd.dropoff_lng, p_handoff);
  END IF;

  -- D-NEW14: the chosen porch place, frozen: the seller editing or deleting it later never moves this sale.
  IF v_place.id IS NOT NULL THEN
    INSERT INTO public.declutter_order_porch_places (order_id, seller_id, place_id, label, address, area, lat, lng, weekdays)
    VALUES (v_order, p_seller_id, v_place.id, v_place.label, v_place.address, v_place.area, v_place.lat, v_place.lng, v_place.weekdays);
  END IF;

  IF p_handover = 'meetup' THEN
    -- A snapshot: an admin editing or retiring the spot later never moves a meeting already agreed.
    INSERT INTO public.declutter_order_meetups (order_id, spot_id, spot_name, spot_address, spot_lat, spot_lng)
    VALUES (v_order, v_spot.id, v_spot.name, v_spot.address, v_spot.lat, v_spot.lng);
  END IF;

  -- B110: the chosen pickup time, inside the seller's hours for THIS order (its frozen place's hours, else the
  -- seller's usual times; a porch order keeps to the porch days): declutter_book_pickup's own check. A porch pickup
  -- is a 2-hour window (lead 11-01: the seller leaves it out); a door pickup or a meetup is the 30-minute time.
  -- A refusal rolls back the whole checkout (the order above included).
  IF p_handover IN ('porch', 'pickup_home', 'meetup') AND p_slot_start IS NOT NULL THEN
    v_pickup_end := public.declutter_checkout_pickup_end(v_order, p_seller_id, p_handover, p_slot_start);
    IF v_pickup_end IS NULL THEN
      RAISE EXCEPTION 'invalid_slot' USING ERRCODE = '22023', HINT = 'Pick a time inside the seller''s pickup times.';
    END IF;
    UPDATE public.declutter_orders SET pickup_slot_start = p_slot_start, pickup_slot_end = v_pickup_end
     WHERE id = v_order;
  END IF;

  RETURN QUERY SELECT v_order, v_items, v_premium, 0, v_items + v_premium + v_delivery + v_shipping, v_old_session, NULL::text,
                      v_delivery, v_shipping;
END;
$fn$;

REVOKE ALL ON FUNCTION public.declutter_start_checkout(uuid, text, timestamptz, text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_start_checkout(uuid, text, timestamptz, text, uuid) TO authenticated, service_role;

-- 2. declutter_new_page_in_time (new): the edge asks before it closes a page it means to replace.
CREATE OR REPLACE FUNCTION public.declutter_new_page_in_time(p_buyer uuid, p_seller uuid)
RETURNS void
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
BEGIN
  -- declutter_start_checkout starts a new page only for lines inside their hold + 10 min (BUY-1). When the open order is
  -- retired, a line past that is left out of the next checkout, so the edge keeps the page the buyer already has.
  IF EXISTS (SELECT 1 FROM public.declutter_cart_items c
              WHERE c.buyer_id = p_buyer AND c.seller_id = p_seller AND c.status = 'in_cart'
                AND c.checkout_by > now()
                AND now() > c.created_at + public.declutter_hold_length(c.price_cents, c.source) + interval '10 minutes') THEN
    RAISE EXCEPTION 'new_page_too_late' USING ERRCODE = '55000',
      HINT = 'There isn''t time left to open a new payment page. If checkout is open on another device, pay there.';
  END IF;
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_new_page_in_time(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.declutter_new_page_in_time(uuid, uuid) TO service_role;

-- 3. declutter_my_cart, restated VERBATIM from 20261112054500_declutter_my_cart_photo_path.sql plus pay_until. A new OUT
-- column cannot be added by CREATE OR REPLACE, so it is dropped and created again (no SQL object calls it).
DROP FUNCTION IF EXISTS public.declutter_my_cart();
CREATE FUNCTION public.declutter_my_cart()
 RETURNS TABLE(line_id uuid, item_id uuid, item_title text, my_side text, seller_id uuid, price_cents integer, status text, checkout_by timestamp with time zone, order_id uuid, order_status text, handover text, premium_cents integer, total_cents integer, porch_ok boolean, delivery_cents integer, delivery_task_id uuid, handovers text[], closed_at timestamp with time zone, source text, photo_path text, pay_until timestamp with time zone)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
  SELECT c.id, c.item_id,
         -- DC-18: the title kept on the line once the listing is gone; "former member" only when the seller's account is.
         COALESCE(i.title, c.item_title,
                  CASE WHEN c.seller_id IS NULL THEN 'An item from a former member' ELSE 'A listing that was taken down' END),
         CASE WHEN c.seller_id = v_uid THEN 'seller' ELSE 'buyer' END,
         -- Q2427: a line still in the cart shows its original price (a bundle discount is applied at checkout).
         c.seller_id, CASE WHEN c.status = 'in_cart' THEN COALESCE(c.list_price_cents, c.price_cents) ELSE c.price_cents END,
         c.status, c.checkout_by, c.order_id,
         o.status, o.handover, o.premium_cents, o.total_cents,
         COALESCE(i.porch_ok, false), o.delivery_cents, od.task_id, i.handovers,
         c.closed_at,  -- DC-18: when an ended line ended
         CASE WHEN c.swap_id IS NOT NULL THEN 'swap' ELSE c.source END,  -- DB-5; CHANGED (trades #2): 'swap' = a trade line
         -- CHANGED 20261112054500 (F372): the item's first photo (storage path, the public job-photos bucket),
         -- for the line's own two sides only (the WHERE below); NULL once the listing or its photos are gone.
         (SELECT ph.storage_path FROM public.declutter_item_photos ph
           WHERE ph.item_id = c.item_id ORDER BY ph.position LIMIT 1),
         -- CHANGED 20261203181503 (DEC-122): until when Pay works for a line still in the cart. On an open order with a
         -- page: the hold (declutter_start_checkout hands that page back). Otherwise no new page starts after the
         -- line's own hold plus 10 minutes, so that, or the hold if it ends first. NULL once the line left the cart.
         CASE WHEN c.status <> 'in_cart' THEN NULL
              WHEN o.status = 'awaiting_payment' AND o.stripe_checkout_session_id IS NOT NULL THEN c.checkout_by
              ELSE LEAST(c.checkout_by,
                         c.created_at + public.declutter_hold_length(c.price_cents, c.source) + interval '10 minutes') END
    FROM public.declutter_cart_items c
    LEFT JOIN public.declutter_items i ON i.id = c.item_id
    LEFT JOIN public.declutter_orders o ON o.id = c.order_id
    LEFT JOIN public.declutter_order_deliveries od ON od.order_id = o.id
   WHERE (c.buyer_id = v_uid OR c.seller_id = v_uid)
     AND (c.status = 'in_cart' OR c.created_at > now() - interval '30 days')
     -- A test item stays out of a non-test viewer's cart (the items read policy's rule; its seller still sees it).
     AND (i.id IS NULL OR NOT i.is_seed OR c.seller_id = v_uid OR NOT public.seed_hidden_in_discovery())
   ORDER BY (c.status = 'in_cart') DESC, c.checkout_by
   LIMIT 200;
END;
$function$;

REVOKE ALL ON FUNCTION public.declutter_my_cart() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_my_cart() TO authenticated, service_role;

-- 4. declutter_respond_offer, restated VERBATIM from 20261112010100_declutter_names_hidden_across_block_or_ban.sql.
CREATE OR REPLACE FUNCTION public.declutter_respond_offer(p_offer_id uuid, p_action text, p_amount_cents integer)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid;
  v_item_id uuid;
  v_side text;
  o record;
  v_item record;
  v_other uuid;
  v_rules record;
  v_buyer text; -- CHANGED 20261112003050: "Ann S." on a seller's notice about a buyer's move; NULL on a Wanted reply.
BEGIN
  PERFORM public.require_feature('declutter');
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  v_uid := public.declutter_assert_member(true);
  IF p_action IS NULL OR p_action NOT IN ('accept', 'decline', 'counter', 'withdraw') THEN
    RAISE EXCEPTION 'invalid_action' USING ERRCODE = '22023';
  END IF;

  -- Learn the item, then lock ITEM before the thread (lock order item ->
  -- offer): two answers on one item serialize on the item row.
  SELECT f.item_id INTO v_item_id FROM public.declutter_offers f
   WHERE f.id = p_offer_id AND (f.buyer_id = v_uid OR f.seller_id = v_uid);
  IF NOT FOUND THEN
    RAISE EXCEPTION 'offer_not_found' USING ERRCODE = 'PT404';
  END IF;
  SELECT i.id, i.status, i.title, i.current_price_cents, i.accepts_offers INTO v_item
    FROM public.declutter_items i WHERE i.id = v_item_id FOR UPDATE;
  SELECT * INTO o FROM public.declutter_offers f WHERE f.id = p_offer_id FOR UPDATE;
  IF o.status <> 'open' THEN
    RAISE EXCEPTION 'offer_not_open' USING ERRCODE = '55000', HINT = 'This offer is already closed.';
  END IF;
  v_side := CASE WHEN o.buyer_id = v_uid THEN 'buyer' ELSE 'seller' END;
  v_other := CASE WHEN v_side = 'buyer' THEN o.seller_id ELSE o.buyer_id END;
  -- CHANGED 20261112003050 (owner 11-11): the buyer's first name + last initial, as declutter_my_offers.buyer_display
  -- shows it on the seller's offer card. Never on a Wanted reply (o.wanted_id set: that buyer is the Wanted poster).
  -- CHANGED 20261112010100: and never across a block or a ban (either side): the old words, "The buyer".
  IF o.wanted_id IS NULL AND NOT public.declutter_names_hidden(o.buyer_id, o.seller_id) THEN
    SELECT public.member_display_name(bp.full_name, NULL) INTO v_buyer FROM public.profiles bp WHERE bp.user_id = o.buyer_id;
  END IF;

  IF p_action = 'withdraw' THEN
    IF v_side <> 'buyer' THEN
      RAISE EXCEPTION 'invalid_action' USING ERRCODE = '22023';
    END IF;
    UPDATE public.declutter_offers SET status = 'withdrawn', closed_at = now(), updated_at = now()
     WHERE id = p_offer_id AND status = 'open';
    INSERT INTO public.declutter_offer_events (offer_id, actor_side, action) VALUES (p_offer_id, 'buyer', 'withdraw');
    PERFORM public.declutter_notify(o.seller_id, 'new_offers', 'Offer withdrawn',
      CASE WHEN v_buyer IS NOT NULL THEN format('%s took back their offer on "%s".', v_buyer, v_item.title)
           ELSE format('The buyer took back their offer on "%s".', v_item.title) END,
      '/declutter?tab=selling', o.buyer_id);
    RETURN 'withdrawn';
  END IF;

  IF o.awaiting <> v_side THEN
    RAISE EXCEPTION 'not_your_turn' USING ERRCODE = '55000', HINT = 'Waiting for the other side to answer.';
  END IF;
  IF o.respond_by <= now() THEN
    RAISE EXCEPTION 'offer_expired' USING ERRCODE = '55000', HINT = 'This offer ran out of time.';
  END IF;

  IF p_action = 'decline' THEN
    UPDATE public.declutter_offers SET status = 'declined', closed_at = now(), updated_at = now()
     WHERE id = p_offer_id AND status = 'open';
    INSERT INTO public.declutter_offer_events (offer_id, actor_side, action) VALUES (p_offer_id, v_side, 'decline');
    -- One wording for every decline (B26): never says why. F359m (audit 11-10): when the buyer says no to the
    -- seller's price, the seller made no offer and nothing could be charged to them, so their words say what happened.
    PERFORM public.declutter_notify(v_other, 'new_offers', 'Offer declined',
      CASE WHEN v_side = 'buyer'
        THEN format('%s said no to your $%s price on "%s".%s', COALESCE(v_buyer, 'The buyer'),
               to_char(o.amount_cents / 100.0, 'FM999990.00'),
               v_item.title, CASE WHEN v_item.status = 'live' THEN ' Your listing is still up.' ELSE '' END)
        ELSE format('Your offer on "%s" was declined. Nothing was charged.', v_item.title) END,
      CASE WHEN v_side = 'seller' THEN '/declutter/item/' || o.item_id::text ELSE '/declutter?tab=selling' END, v_uid);
    RETURN 'declined';
  END IF;

  -- accept / counter: the item must still be for sale, both sides still in.
  IF v_item.status <> 'live' THEN
    RAISE EXCEPTION 'item_not_available' USING ERRCODE = '55000', HINT = 'This item is no longer for sale.';
  END IF;
  IF public.declutter_seller_out(o.seller_id) OR public.are_users_blocked(o.seller_id, o.buyer_id) THEN
    RAISE EXCEPTION 'item_not_found' USING ERRCODE = 'PT404';
  END IF;
  IF public.declutter_member_out(v_other) THEN
    RAISE EXCEPTION 'other_side_unavailable' USING ERRCODE = '55000';
  END IF;

  IF p_action = 'counter' THEN
    -- Smart offers (owner 2026-10-29): with offers off the seller takes Buy only; a buyer's counter is refused,
    -- open threads stay and the seller may still answer them.
    IF v_side = 'buyer' AND NOT v_item.accepts_offers THEN
      RAISE EXCEPTION 'offers_off' USING ERRCODE = '55000', HINT = 'This seller is not taking offers. You can still buy it.';
    END IF;
    IF p_amount_cents IS NULL OR p_amount_cents < 100 OR p_amount_cents > v_item.current_price_cents THEN
      RAISE EXCEPTION 'invalid_offer_amount' USING ERRCODE = '22023';
    END IF;
    IF v_side = 'buyer' AND p_amount_cents * 2 < v_item.current_price_cents THEN
      RAISE EXCEPTION 'offer_too_low' USING ERRCODE = '22023', HINT = 'Offers must be at least half the current price.';
    END IF;
    IF p_amount_cents = o.amount_cents THEN
      RAISE EXCEPTION 'counter_same_amount' USING ERRCODE = '22023', HINT = 'To agree to this amount, accept it.';
    END IF;
    -- Smart offers: the seller's automatic answer. A buyer's counter at or above the seller's lowest price, with
    -- auto on and that price below today's, is accepted at once below, exactly as the seller tapping Accept.
    IF v_side = 'buyer' THEN
      SELECT p.auto_offers, p.floor_price_cents INTO v_rules FROM public.declutter_item_private p WHERE p.item_id = o.item_id;
      IF COALESCE(v_rules.auto_offers, false) AND v_rules.floor_price_cents < v_item.current_price_cents
         AND p_amount_cents >= v_rules.floor_price_cents THEN
        UPDATE public.declutter_offers SET amount_cents = p_amount_cents, updated_at = now()
         WHERE id = p_offer_id AND status = 'open';
        INSERT INTO public.declutter_offer_events (offer_id, actor_side, action, amount_cents)
        VALUES (p_offer_id, 'buyer', 'counter', p_amount_cents);
        o.amount_cents := p_amount_cents;
        v_side := 'seller';
        p_action := 'accept';
      END IF;
    END IF;
  END IF;

  IF p_action = 'counter' THEN
    UPDATE public.declutter_offers
       SET amount_cents = p_amount_cents,
           awaiting = CASE WHEN v_side = 'buyer' THEN 'seller' ELSE 'buyer' END,
           respond_by = now() + interval '48 hours',
           counter_count = counter_count + 1,
           updated_at = now()
     WHERE id = p_offer_id AND status = 'open';
    INSERT INTO public.declutter_offer_events (offer_id, actor_side, action, amount_cents)
    VALUES (p_offer_id, v_side, 'counter', p_amount_cents);
    PERFORM public.declutter_notice_ref(p_offer_id); -- Q2659
    PERFORM public.declutter_notify(v_other, 'new_offers', 'New counteroffer',
      CASE WHEN v_side = 'buyer' AND v_buyer IS NOT NULL
        THEN format('%s sent a $%s counteroffer on "%s". Accept, decline or send a different price within 48 hours.',
                    v_buyer, to_char(p_amount_cents / 100.0, 'FM999990.00'), v_item.title)
        -- CHANGED 20261203181503 (FTU-0767): a counter TO the buyer says the price they would pay (item + buyer fee,
        -- declutter_buyer_fee_cents), the figure the counter sheet shows; one to the seller keeps the item price.
        ELSE format('You got a $%s counteroffer on "%s". Accept, decline or send a different price within 48 hours.',
                    to_char(CASE WHEN v_side = 'seller' THEN p_amount_cents + public.declutter_buyer_fee_cents(p_amount_cents)
                                 ELSE p_amount_cents END / 100.0, 'FM999990.00'), v_item.title) END,
      '/declutter?tab=' || CASE WHEN v_side = 'buyer' THEN 'selling' ELSE 'buying' END, v_uid);
    RETURN 'countered';
  END IF;

  -- accept. The buyer pays, so the buyer needs a card on file and to be 18+
  -- (row 53) even when it is the seller who accepts.
  IF NOT EXISTS (SELECT 1 FROM public.declutter_buyer_cards c WHERE c.user_id = o.buyer_id) THEN
    RAISE EXCEPTION 'card_required' USING ERRCODE = '42501',
      HINT = 'The buyer needs a saved card. It is never charged until checkout.';
  END IF;
  IF public.member_under_18(o.buyer_id) THEN
    RAISE EXCEPTION 'other_side_unavailable' USING ERRCODE = '55000';
  END IF;
  -- B28: an agreed amount above today's price (the price dropped since the
  -- counter) is charged at today's price: accepting never costs more than Buy.
  INSERT INTO public.declutter_offer_events (offer_id, actor_side, action, amount_cents)
  VALUES (p_offer_id, v_side, 'accept', least(o.amount_cents, v_item.current_price_cents));
  PERFORM public.declutter_take_item(o.item_id, o.buyer_id, least(o.amount_cents, v_item.current_price_cents), 'offer', p_offer_id);
  IF v_side = 'seller' AND v_uid = o.buyer_id THEN
    PERFORM public.declutter_notify(o.seller_id, 'new_offers', 'Offer accepted automatically',
      CASE WHEN v_buyer IS NOT NULL
        THEN format('%s''s $%s offer on "%s" was accepted automatically (at or above your lowest price).',
                    v_buyer, to_char(least(o.amount_cents, v_item.current_price_cents) / 100.0, 'FM999990.00'), v_item.title)
        ELSE format('Accepted automatically at or above your lowest price: $%s for "%s".',
                    to_char(least(o.amount_cents, v_item.current_price_cents) / 100.0, 'FM999990.00'), v_item.title) END,
      '/declutter?tab=selling', o.buyer_id);
  END IF;
  RETURN 'accepted';
END;
$fn$;

REVOKE ALL ON FUNCTION public.declutter_respond_offer(uuid, text, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_respond_offer(uuid, text, integer) TO authenticated, service_role;

-- 5. declutter_make_offer, restated VERBATIM from 20261112003050_declutter_offer_notices_name_the_buyer.sql.
CREATE OR REPLACE FUNCTION public.declutter_make_offer(p_item_id uuid, p_amount_cents integer)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid;
  v_item record;
  v_id uuid;
  v_rules record;
  v_charge integer;
  v_buyer text; -- CHANGED 20261112003050: "Ann S.", the buyer as the seller's offer card shows them; NULL = no name.
BEGIN
  PERFORM public.require_feature('declutter');
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  v_uid := public.declutter_assert_member(true);
  SELECT * INTO v_item FROM public.declutter_lock_buyable_item(p_item_id, v_uid);
  -- Smart offers (owner 2026-10-29): offers off = Buy only.
  -- IS NOT TRUE, not NOT (...): a NULL accepts_offers must refuse, never skip the RAISE.
  IF (SELECT i.accepts_offers FROM public.declutter_items i WHERE i.id = p_item_id) IS NOT TRUE THEN
    RAISE EXCEPTION 'offers_off' USING ERRCODE = '55000', HINT = 'This seller is not taking offers. You can still buy it.';
  END IF;

  IF p_amount_cents IS NULL OR p_amount_cents < 100 OR p_amount_cents >= v_item.o_price_cents THEN
    RAISE EXCEPTION 'invalid_offer_amount'
      USING ERRCODE = '22023', HINT = 'Offer less than the price. To pay the price, use Buy.';
  END IF;
  IF p_amount_cents * 2 < v_item.o_price_cents THEN
    RAISE EXCEPTION 'offer_too_low'
      USING ERRCODE = '22023', HINT = 'Offers must be at least half the current price.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.declutter_offers o
              WHERE o.item_id = p_item_id AND o.buyer_id = v_uid AND o.status = 'open') THEN
    RAISE EXCEPTION 'offer_already_open'
      USING ERRCODE = '55000', HINT = 'You already have an offer on this item. Change it from your offers.';
  END IF;
  -- B27: at most 3 threads per buyer per item per 24 h.
  IF (SELECT count(*) FROM public.declutter_offers o
       WHERE o.item_id = p_item_id AND o.buyer_id = v_uid
         AND o.created_at > now() - interval '24 hours') >= 3 THEN
    RAISE EXCEPTION 'offer_rate_limited'
      USING ERRCODE = '54000', HINT = 'You can make 3 offers a day on one item.';
  END IF;

  INSERT INTO public.declutter_offers (item_id, buyer_id, seller_id, amount_cents, awaiting, respond_by)
  VALUES (p_item_id, v_uid, v_item.o_seller_id, p_amount_cents, 'seller', now() + interval '48 hours')
  RETURNING id INTO v_id;
  INSERT INTO public.declutter_offer_events (offer_id, actor_side, action, amount_cents)
  VALUES (v_id, 'buyer', 'offer', p_amount_cents);
  -- CHANGED 20261112003050 (owner 11-11): the seller's notices name the buyer, first name + last initial.
  SELECT public.member_display_name(bp.full_name, NULL) INTO v_buyer FROM public.profiles bp WHERE bp.user_id = v_uid;

  -- Smart offers: the seller's automatic answer, only with auto on and the lowest price below today's price
  -- (the item row is locked by declutter_lock_buyable_item).
  SELECT p.auto_offers, p.floor_price_cents INTO v_rules FROM public.declutter_item_private p WHERE p.item_id = p_item_id;
  IF COALESCE(v_rules.auto_offers, false) AND v_rules.floor_price_cents < v_item.o_price_cents THEN
    IF p_amount_cents >= v_rules.floor_price_cents THEN
      -- At or above the lowest price: accepted at once, exactly as the seller tapping Accept (declutter_respond_offer):
      -- the buyer's card and 18+ (the lock checked the card, strikes and blocks), the accept event, declutter_take_item
      -- with its notices, charged least(amount, price): never above today's price.
      IF NOT EXISTS (SELECT 1 FROM public.declutter_buyer_cards c WHERE c.user_id = v_uid) THEN
        RAISE EXCEPTION 'card_required' USING ERRCODE = '42501',
          HINT = 'The buyer needs a saved card. It is never charged until checkout.';
      END IF;
      IF public.member_under_18(v_uid) THEN
        RAISE EXCEPTION 'other_side_unavailable' USING ERRCODE = '55000';
      END IF;
      v_charge := least(p_amount_cents, v_item.o_price_cents);
      INSERT INTO public.declutter_offer_events (offer_id, actor_side, action, amount_cents)
      VALUES (v_id, 'seller', 'accept', v_charge);
      PERFORM public.declutter_take_item(p_item_id, v_uid, v_charge, 'offer', v_id);
      PERFORM public.declutter_notify(v_item.o_seller_id, 'new_offers', 'Offer accepted automatically',
        CASE WHEN v_buyer IS NOT NULL
          THEN format('%s''s $%s offer on "%s" was accepted automatically (at or above your lowest price).',
                      v_buyer, to_char(v_charge / 100.0, 'FM999990.00'), v_item.o_title)
          ELSE format('Accepted automatically at or above your lowest price: $%s for "%s".',
                      to_char(v_charge / 100.0, 'FM999990.00'), v_item.o_title) END,
        '/declutter?tab=selling', v_uid);
      RETURN v_id;
    END IF;
    -- Below it: the seller counters at the lowest price (48 hours, as a seller's counter).
    UPDATE public.declutter_offers
       SET amount_cents = v_rules.floor_price_cents, awaiting = 'buyer', respond_by = now() + interval '48 hours',
           counter_count = counter_count + 1, updated_at = now()
     WHERE id = v_id AND status = 'open';
    INSERT INTO public.declutter_offer_events (offer_id, actor_side, action, amount_cents)
    VALUES (v_id, 'seller', 'counter', v_rules.floor_price_cents);
    PERFORM public.declutter_notice_ref(v_id); -- Q2659
    PERFORM public.declutter_notify(v_uid, 'new_offers', 'New counteroffer',
      -- CHANGED 20261203181503 (FTU-0767): the buyer's automatic counter says what they would pay (lowest price + fee).
      format('You got a $%s counteroffer on "%s". Accept, decline or send a different price within 48 hours.',
             to_char((v_rules.floor_price_cents + public.declutter_buyer_fee_cents(v_rules.floor_price_cents)) / 100.0, 'FM999990.00'),
             v_item.o_title),
      '/declutter?tab=buying', v_item.o_seller_id);
    PERFORM public.declutter_notify(v_item.o_seller_id, 'new_offers', 'Offer answered automatically',
      CASE WHEN v_buyer IS NOT NULL
        THEN format('%s offered $%s on "%s". You answered automatically with your lowest price, $%s.',
                    v_buyer, to_char(p_amount_cents / 100.0, 'FM999990.00'), v_item.o_title,
                    to_char(v_rules.floor_price_cents / 100.0, 'FM999990.00'))
        ELSE format('You got a $%s offer on "%s" and answered it automatically with your lowest price, $%s.',
                    to_char(p_amount_cents / 100.0, 'FM999990.00'), v_item.o_title,
                    to_char(v_rules.floor_price_cents / 100.0, 'FM999990.00')) END,
      '/declutter?tab=selling', v_uid);
    RETURN v_id;
  END IF;

  PERFORM public.declutter_notice_ref(v_id); -- Q2659
  PERFORM public.declutter_notify(v_item.o_seller_id, 'new_offers', 'New offer',
    CASE WHEN v_buyer IS NOT NULL
      THEN format('%s offered $%s on "%s". Accept, decline or send a different price within 48 hours.',
                  v_buyer, to_char(p_amount_cents / 100.0, 'FM999990.00'), v_item.o_title)
      ELSE format('You got a $%s offer on "%s". Accept, decline or send a different price within 48 hours.',
                  to_char(p_amount_cents / 100.0, 'FM999990.00'), v_item.o_title) END,
    '/declutter?tab=selling', v_uid);
  RETURN v_id;
END;
$fn$;

REVOKE ALL ON FUNCTION public.declutter_make_offer(uuid, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_make_offer(uuid, integer) TO authenticated, service_role;

-- 6. declutter_send_saver_offer, restated VERBATIM from 20261120010630_declutter_offer_to_savers.sql.
CREATE OR REPLACE FUNCTION public.declutter_send_saver_offer(p_item_id uuid, p_percent_off integer, p_amount_cents integer)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid;
  v_item public.declutter_items%ROWTYPE;
  v_floor integer;
  v_amount integer;
  v_last timestamptz;
  v_test_seller boolean;
  v_seller_name text;
  v_send uuid := gen_random_uuid();
  v_offer uuid;
  v_sent integer := 0;
  r record;
BEGIN
  PERFORM public.require_feature('declutter');
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  v_uid := public.declutter_assert_member(true);
  IF (p_percent_off IS NULL) = (p_amount_cents IS NULL) THEN
    RAISE EXCEPTION 'invalid_input' USING ERRCODE = '22023', HINT = 'Pick a percent off or a price.';
  END IF;
  IF p_percent_off IS NOT NULL AND (p_percent_off < 5 OR p_percent_off > 50) THEN
    RAISE EXCEPTION 'invalid_input' USING ERRCODE = '22023', HINT = 'Pick between 5% and 50% off.';
  END IF;

  -- The item row lock serializes two sends (and any offer answer) on this item.
  SELECT * INTO v_item FROM public.declutter_items WHERE id = p_item_id AND seller_id = v_uid FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'item_not_found' USING ERRCODE = 'PT404';
  END IF;
  IF v_item.status <> 'live' OR v_item.seller_hidden THEN
    RAISE EXCEPTION 'item_not_available' USING ERRCODE = '55000', HINT = 'Only a listing that is for sale now can send an offer.';
  END IF;
  IF v_item.current_price_cents IS NULL OR v_item.current_price_cents < 200 THEN
    RAISE EXCEPTION 'invalid_offer_amount' USING ERRCODE = '22023', HINT = 'This price is too low to take anything off.';
  END IF;

  v_amount := COALESCE(p_amount_cents, round(v_item.current_price_cents * (100 - p_percent_off) / 100.0)::integer);
  IF v_amount < 100 OR v_amount >= v_item.current_price_cents THEN
    RAISE EXCEPTION 'invalid_offer_amount' USING ERRCODE = '22023', HINT = 'The offer has to be less than the price and at least $1.';
  END IF;
  IF v_amount * 2 < v_item.current_price_cents THEN
    RAISE EXCEPTION 'offer_too_low' USING ERRCODE = '22023', HINT = 'Offers must be at least half the current price.';
  END IF;
  SELECT p.floor_price_cents INTO v_floor FROM public.declutter_item_private p WHERE p.item_id = p_item_id;
  IF v_floor IS NOT NULL AND v_amount < v_floor THEN
    RAISE EXCEPTION 'below_your_lowest' USING ERRCODE = '22023',
      HINT = format('That is below your lowest price, %s. Pick a smaller discount or change your lowest price.',
                    public.declutter_price_text(v_floor));
  END IF;

  SELECT max(s.created_at) INTO v_last FROM public.declutter_saver_offer_sends s WHERE s.item_id = p_item_id;
  IF v_last IS NOT NULL AND v_last > now() - interval '24 hours' THEN
    RAISE EXCEPTION 'saver_offer_rate_limited' USING ERRCODE = '54000',
      HINT = 'You can send one offer a day for each item.';
  END IF;

  -- Q137 / owner rule: test data never reaches a real member.
  v_test_seller := v_item.is_seed
    OR COALESCE((SELECT pr.is_seed FROM public.profiles pr WHERE pr.user_id = v_uid), false)
    OR EXISTS (SELECT 1 FROM public.test_accounts t WHERE t.user_id = v_uid);
  SELECT public.member_display_name(pr.full_name, NULL) INTO v_seller_name FROM public.profiles pr WHERE pr.user_id = v_uid;

  -- The log row first (the offers point at it). A send that reaches nobody raises no_savers below, which rolls this
  -- row back with everything else, so the 24 hours are not spent.
  INSERT INTO public.declutter_saver_offer_sends (id, item_id, seller_id, percent_off, amount_cents, price_cents, sent_count)
  VALUES (v_send, p_item_id, v_uid, p_percent_off, v_amount, v_item.current_price_cents, 1);

  FOR r IN
    SELECT w.user_id
      FROM public.declutter_watchlist w
      LEFT JOIN public.profiles wp ON wp.user_id = w.user_id
     WHERE w.item_id = p_item_id
       AND w.user_id <> v_uid
       AND NOT EXISTS (SELECT 1 FROM public.declutter_offers o
                        WHERE o.item_id = p_item_id AND o.buyer_id = w.user_id AND o.status = 'open')
       AND NOT public.are_users_blocked(w.user_id, v_uid)
       AND NOT public.declutter_member_out(w.user_id)
       AND public.feature_enabled_for_user('declutter', w.user_id)
       AND (NOT v_test_seller
            OR COALESCE(wp.is_seed, false)
            OR EXISTS (SELECT 1 FROM public.test_accounts t WHERE t.user_id = w.user_id))
     ORDER BY w.created_at
     LIMIT 200
  LOOP
    INSERT INTO public.declutter_offers (item_id, buyer_id, seller_id, amount_cents, awaiting, respond_by, counter_count, saver_offer_id)
    VALUES (p_item_id, r.user_id, v_uid, v_amount, 'buyer', now() + interval '48 hours', 0, v_send)
    RETURNING id INTO v_offer;
    INSERT INTO public.declutter_offer_events (offer_id, actor_side, action, amount_cents)
    VALUES (v_offer, 'seller', 'offer', v_amount);
    PERFORM public.declutter_notice_ref(v_offer); -- Q2659: the notice opens this offer and retires once it is answered
    -- CHANGED 20261203181503 (FTU-0767): both amounts are what the saver would pay (item + buyer fee).
    PERFORM public.declutter_notify(r.user_id, 'declutter_offers', 'Offer on an item you saved',
      CASE WHEN v_seller_name IS NOT NULL AND NOT public.declutter_names_hidden(r.user_id, v_uid)
        THEN format('%s offered you "%s" for $%s (was $%s). Accept, decline or send a different price within 48 hours.',
                    v_seller_name, v_item.title, to_char((v_amount + public.declutter_buyer_fee_cents(v_amount)) / 100.0, 'FM999990.00'),
                    to_char((v_item.current_price_cents + public.declutter_buyer_fee_cents(v_item.current_price_cents)) / 100.0, 'FM999990.00'))
        ELSE format('The seller offered you "%s" for $%s (was $%s). Accept, decline or send a different price within 48 hours.',
                    v_item.title, to_char((v_amount + public.declutter_buyer_fee_cents(v_amount)) / 100.0, 'FM999990.00'),
                    to_char((v_item.current_price_cents + public.declutter_buyer_fee_cents(v_item.current_price_cents)) / 100.0, 'FM999990.00')) END,
      '/declutter?tab=buying', v_uid);
    v_sent := v_sent + 1;
  END LOOP;

  IF v_sent = 0 THEN
    RAISE EXCEPTION 'no_savers' USING ERRCODE = '55000',
      HINT = 'Nobody who saved this can get an offer right now (they may already have one open).';
  END IF;
  UPDATE public.declutter_saver_offer_sends SET sent_count = v_sent WHERE id = v_send;
  RETURN jsonb_build_object('sent', v_sent, 'amount_cents', v_amount, 'next_at', now() + interval '24 hours');
END;
$fn$;

REVOKE ALL ON FUNCTION public.declutter_send_saver_offer(uuid, integer, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_send_saver_offer(uuid, integer, integer) TO authenticated, service_role;

-- 7. declutter_auto_offer_new_saver, restated VERBATIM from 20261126002822_declutter_auto_offer_new_likers.sql (its trigger
-- is unchanged and still points at it).
CREATE OR REPLACE FUNCTION public.declutter_auto_offer_new_saver()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_pct smallint;
  v_item public.declutter_items%ROWTYPE;
  v_floor integer;
  v_amount integer;
  v_test_seller boolean;
  v_seller_name text;
  v_offer uuid;
BEGIN
  SELECT a.percent_off INTO v_pct FROM public.declutter_auto_liker_offers a WHERE a.item_id = NEW.item_id;
  IF v_pct IS NULL THEN
    RETURN NEW;
  END IF;
  -- The item row lock serializes this with a saver send and any offer answer on the item.
  SELECT * INTO v_item FROM public.declutter_items WHERE id = NEW.item_id FOR UPDATE;
  IF NOT FOUND OR v_item.status <> 'live' OR v_item.seller_hidden OR NEW.user_id = v_item.seller_id THEN
    RETURN NEW;
  END IF;
  IF v_item.current_price_cents IS NULL OR v_item.current_price_cents < 200 THEN
    RETURN NEW;
  END IF;
  v_amount := round(v_item.current_price_cents * (100 - v_pct) / 100.0)::integer;
  IF v_amount < 100 OR v_amount >= v_item.current_price_cents OR v_amount * 2 < v_item.current_price_cents THEN
    RETURN NEW;
  END IF;
  SELECT p.floor_price_cents INTO v_floor FROM public.declutter_item_private p WHERE p.item_id = NEW.item_id;
  IF v_floor IS NOT NULL AND v_amount < v_floor THEN
    RETURN NEW;
  END IF;
  IF EXISTS (SELECT 1 FROM public.declutter_offers o
              WHERE o.item_id = NEW.item_id AND o.buyer_id = NEW.user_id AND (o.status = 'open' OR o.auto_liker)) THEN
    RETURN NEW;
  END IF;
  -- Review (2026-11-25): a seller out of Declutter (banned, strikes, under 18, business-like) sends nothing, so a rule
  -- set before that never sends offers declutter_respond_offer would refuse to accept.
  IF public.are_users_blocked(NEW.user_id, v_item.seller_id)
     OR public.declutter_seller_out(v_item.seller_id)
     OR public.declutter_member_out(NEW.user_id)
     OR NOT public.feature_enabled_for_user('declutter', NEW.user_id) THEN
    RETURN NEW;
  END IF;
  -- Q137 / owner rule: test data never reaches a real member.
  v_test_seller := v_item.is_seed
    OR COALESCE((SELECT pr.is_seed FROM public.profiles pr WHERE pr.user_id = v_item.seller_id), false)
    OR EXISTS (SELECT 1 FROM public.test_accounts t WHERE t.user_id = v_item.seller_id);
  IF v_test_seller
     AND NOT COALESCE((SELECT pr.is_seed FROM public.profiles pr WHERE pr.user_id = NEW.user_id), false)
     AND NOT EXISTS (SELECT 1 FROM public.test_accounts t WHERE t.user_id = NEW.user_id) THEN
    RETURN NEW;
  END IF;

  -- The save always stands: the offer and its notice are one sub-block, and any error in it (say a buyer's own offer
  -- opened in the same instant, hitting declutter_offers_one_open_per_buyer) undoes only the offer, with a warning in
  -- the database log, never the heart tap. Review 2026-11-25.
  BEGIN
  INSERT INTO public.declutter_offers (item_id, buyer_id, seller_id, amount_cents, awaiting, respond_by, counter_count, auto_liker)
  VALUES (NEW.item_id, NEW.user_id, v_item.seller_id, v_amount, 'buyer', now() + interval '48 hours', 0, true)
  RETURNING id INTO v_offer;
  INSERT INTO public.declutter_offer_events (offer_id, actor_side, action, amount_cents)
  VALUES (v_offer, 'seller', 'offer', v_amount);
  SELECT public.member_display_name(pr.full_name, NULL) INTO v_seller_name FROM public.profiles pr WHERE pr.user_id = v_item.seller_id;
  PERFORM public.declutter_notice_ref(v_offer); -- Q2659: the notice opens this offer and retires once it is answered
  -- CHANGED 20261203181503 (FTU-0767): both amounts are what the saver would pay (item + buyer fee).
  PERFORM public.declutter_notify(NEW.user_id, 'declutter_offers', 'Offer on an item you saved',
    CASE WHEN v_seller_name IS NOT NULL AND NOT public.declutter_names_hidden(NEW.user_id, v_item.seller_id)
      THEN format('%s offered you "%s" for $%s (was $%s). Accept, decline or send a different price within 48 hours.',
                  v_seller_name, v_item.title, to_char((v_amount + public.declutter_buyer_fee_cents(v_amount)) / 100.0, 'FM999990.00'),
                  to_char((v_item.current_price_cents + public.declutter_buyer_fee_cents(v_item.current_price_cents)) / 100.0, 'FM999990.00'))
      ELSE format('The seller offered you "%s" for $%s (was $%s). Accept, decline or send a different price within 48 hours.',
                  v_item.title, to_char((v_amount + public.declutter_buyer_fee_cents(v_amount)) / 100.0, 'FM999990.00'),
                  to_char((v_item.current_price_cents + public.declutter_buyer_fee_cents(v_item.current_price_cents)) / 100.0, 'FM999990.00')) END,
    '/declutter?tab=buying', v_item.seller_id);
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'declutter_auto_offer_new_saver: item % saver %: %', NEW.item_id, NEW.user_id, SQLERRM;
  END;
  RETURN NEW;
END;
$fn$;

REVOKE ALL ON FUNCTION public.declutter_auto_offer_new_saver() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.declutter_auto_offer_new_saver() TO service_role;

-- 8. declutter_price_drop_alert, restated VERBATIM from 20261028171944_declutter_notice_copy.sql (its trigger is unchanged).
CREATE OR REPLACE FUNCTION public.declutter_price_drop_alert()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  w record;
  v_free boolean := NEW.current_price_cents = 0;
  v_title text;
  v_message text;
  v_link text := '/declutter/item/' || NEW.id::text;
  v_notified uuid;
BEGIN
  -- A seller out of Declutter keeps 'live' rows hidden (seller_hidden): their watchers cannot open them (review #3).
  IF NEW.status <> 'live' OR NEW.seller_hidden OR NEW.current_price_cents >= OLD.current_price_cents THEN
    RETURN NEW;
  END IF;
  v_title := CASE WHEN v_free THEN 'Now free' ELSE 'Price dropped' END;
  v_message := CASE WHEN v_free THEN format('"%s" is now free.', NEW.title)
                    -- CHANGED 20261203181503 (FTU-1760): the price the watcher would pay, as the item card shows it
                    -- (item + buyer fee). The alert ledger below keeps the item price.
                    ELSE format('"%s" dropped to %s.', NEW.title,
                                public.declutter_price_text(NEW.current_price_cents + public.declutter_buyer_fee_cents(NEW.current_price_cents))) END;
  FOR w IN
    SELECT wl.user_id
      FROM public.declutter_watchlist wl
      LEFT JOIN public.profiles wp ON wp.user_id = wl.user_id
     WHERE wl.item_id = NEW.id
       AND wl.user_id IS DISTINCT FROM NEW.seller_id
       -- Q137: a seed (test) listing never alerts a real watcher.
       AND (NOT NEW.is_seed OR COALESCE(wp.is_seed, false))
       AND NOT public.are_users_blocked(wl.user_id, NEW.seller_id)
       -- One per item per watcher every 3 days ("now free" always goes: it is the last drop).
       AND (v_free OR NOT EXISTS (SELECT 1 FROM public.declutter_price_alerts a
                                   WHERE a.item_id = NEW.id AND a.user_id = wl.user_id AND a.sent_at > now() - interval '3 days'))
       -- At most 5 price notices per watcher a day, across items.
       AND (SELECT count(*) FROM public.declutter_price_alerts a
             WHERE a.user_id = wl.user_id AND a.sent_at > now() - interval '1 day') < 5
  LOOP
    BEGIN
      v_notified := NULL;
      INSERT INTO public.notifications (user_id, type, title, message, link)
      VALUES (w.user_id, 'declutter_price_drops', v_title, v_message, v_link)
      RETURNING id INTO v_notified;
      -- The seed boundary trigger can suppress the bell: then nothing was told, nothing is counted, no email (review #4).
      IF v_notified IS NOT NULL THEN
        INSERT INTO public.declutter_price_alerts (item_id, user_id, price_cents) VALUES (NEW.id, w.user_id, NEW.current_price_cents);
        -- The email in its own block: a failed email never takes the bell and the ledger with it (review #1).
        BEGIN
          IF to_regnamespace('net') IS NOT NULL THEN
            PERFORM net.http_post(
              url := (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'supabase_url' LIMIT 1) || '/functions/v1/send-notification-email',
              headers := jsonb_build_object(
                'Content-Type', 'application/json',
                'Authorization', 'Bearer ' || (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'service_role_key' LIMIT 1)),
              body := jsonb_build_object('user_id', w.user_id, 'title', v_title, 'message', v_message, 'type', 'declutter_price_drops', 'link', v_link));
          END IF;
        EXCEPTION WHEN OTHERS THEN
          RAISE WARNING 'declutter_price_drop_alert: item % watcher % email not queued: %', NEW.id, w.user_id, SQLERRM;
          PERFORM public.log_cron_defect('declutter_price_drop_alert', NEW.id::text, SQLERRM,
            jsonb_build_object('watcher', w.user_id, 'step', 'email'));
        END;
      END IF;
    EXCEPTION WHEN OTHERS THEN
      -- A price change never fails because a watcher could not be told; the defect is logged where ops sees it (review #2).
      RAISE WARNING 'declutter_price_drop_alert: item % watcher % not told: %', NEW.id, w.user_id, SQLERRM;
      PERFORM public.log_cron_defect('declutter_price_drop_alert', NEW.id::text, SQLERRM,
        jsonb_build_object('watcher', w.user_id, 'step', 'notice'));
    END;
  END LOOP;
  RETURN NEW;
END;
$fn$;

REVOKE ALL ON FUNCTION public.declutter_price_drop_alert() FROM PUBLIC, anon, authenticated;
