-- Declutter Helpr delivery: one flat price per checkout, to one door, at any distance (owner 2026-12-11: "5 for packages
-- 50 for large appliances/ couch etc", "Same price any distance"). 500 cents when every item is small or medium (size
-- 'small'), 5000 when any item is large or extra large. No miles and no add-on per item. Replaces the rule of
-- 20261211164915 ($5 within 5 road miles, else 600 + 150 a mile, + 2000 each large, + 4000 each extra large).
--   6 miles small 1500 -> 500; 5 miles large 3350 -> 5000; 30 miles extra large 9100 -> 5000; two large items 5000 once.
--
-- declutter_delivery_price_cents is left as it is: Shops prices by it (shop_helpr_delivery_quote,
--   shop_set_order_helpr_delivery and the stored CHECK shop_orders_fulfillment), and Shops' price does not change.
--
-- Restated from the NEWEST definitions (20261211164915), only the lines marked NEW change:
--   declutter_helpr_delivery_cents   the flat price. p_miles stays in the signature (its caller passes it) and is unused.
--   declutter_delivery_compute       the whole price is base_cents; per_mile_cents and size_cents are 0, so the three still
--                                    add up to delivery_cents. Road miles are still returned, as information.
-- Unchanged: the 500 floor on declutter_orders and declutter_order_deliveries (20261211164915), the Helpr's fee
--   (helpr_task_fee_cents: 5% + 70c, then rounded down: $5 pays $4, $50 pays $46), the buyer's fee, refunds, tax, raising
--   the pay. Orders already placed keep the price frozen on them (declutter_orders, declutter_order_deliveries).
-- ACK-DATA-LOSS: none; no column, table, constraint or row is touched.
-- MONEY: yes. AUTHZ: same grants as before, service role only (both are read by SECURITY DEFINER functions).
-- Replay-safe: CREATE OR REPLACE only. Proof: src/test/pglite/declutterDeliveryFlat.pglite.mjs.

CREATE OR REPLACE FUNCTION public.declutter_helpr_delivery_cents(p_miles integer, p_sizes text[])
RETURNS integer
LANGUAGE sql
IMMUTABLE
SET search_path TO 'public', 'pg_temp'
AS $fn$
  -- NEW (owner 2026-12-11): the same price at any distance. No sizes counts as small.
  SELECT CASE WHEN COALESCE(p_sizes, '{}'::text[]) && ARRAY['large', 'xl'] THEN 5000 ELSE 500 END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_helpr_delivery_cents(integer, text[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.declutter_helpr_delivery_cents(integer, text[]) TO service_role;

CREATE OR REPLACE FUNCTION public.declutter_delivery_compute(p_buyer uuid, p_seller uuid, p_lines uuid[])
RETURNS TABLE (road_miles integer, size text, delivery_cents integer, base_cents integer, per_mile_cents integer,
               size_cents integer, pickup_address text, pickup_lat numeric, pickup_lng numeric, dropoff_address text,
               dropoff_area text, dropoff_lat numeric, dropoff_lng numeric)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  d public.declutter_delivery_dropoffs;
  v_sizes text[];
  v_addr text;
  v_lat numeric;
  v_lng numeric;
  v_far integer;
  v_miles integer;
  v_place public.declutter_porch_places%ROWTYPE;
  -- NEW (owner 2026-12-11): the delivery price, one flat figure.
  v_cents integer;
BEGIN
  SELECT * INTO d FROM public.declutter_delivery_dropoffs x WHERE x.buyer_id = p_buyer AND x.seller_id = p_seller;
  IF NOT FOUND OR d.geocoded_at < now() - interval '24 hours' THEN
    RAISE EXCEPTION 'delivery_address_needed' USING ERRCODE = '22023',
      HINT = 'Enter the address to deliver to.';
  END IF;
  -- D-NEW14 (20261030164712): a seller with saved porch places is picked up from the place the buyer chose.
  IF EXISTS (SELECT 1 FROM public.declutter_porch_places pl WHERE pl.seller_id = p_seller) THEN
    SELECT pl.* INTO v_place
      FROM public.declutter_porch_place_choices ch
      JOIN public.declutter_porch_places pl ON pl.id = ch.place_id
     WHERE ch.buyer_id = p_buyer AND ch.seller_id = p_seller AND pl.seller_id = p_seller;
    IF v_place.id IS NULL THEN
      RAISE EXCEPTION 'porch_place_needed' USING ERRCODE = '22023',
        HINT = 'Pick which of the seller''s pickup places the Helpr picks up from.';
    END IF;
  END IF;
  SELECT array_agg(i.delivery_size ORDER BY c.id),
         (array_agg(p.pickup_address ORDER BY c.id))[1],
         (array_agg(p.pickup_lat ORDER BY c.id))[1],
         (array_agg(p.pickup_lng ORDER BY c.id))[1]
    INTO v_sizes, v_addr, v_lat, v_lng
    FROM public.declutter_cart_items c
    JOIN public.declutter_items i ON i.id = c.item_id
    JOIN public.declutter_item_private p ON p.item_id = c.item_id
   WHERE c.buyer_id = p_buyer AND c.seller_id = p_seller
     AND (CASE WHEN p_lines IS NULL THEN c.status = 'in_cart' AND c.checkout_by > now() ELSE c.id = ANY (p_lines) END);
  IF v_sizes IS NULL OR cardinality(v_sizes) = 0 THEN
    RAISE EXCEPTION 'cart_empty' USING ERRCODE = '55000';
  END IF;
  IF v_lat IS NULL OR v_lng IS NULL THEN
    RAISE EXCEPTION 'delivery_unavailable' USING ERRCODE = '22023';
  END IF;
  IF v_place.id IS NOT NULL THEN
    -- D-NEW14: one place is one pickup stop.
    v_addr := v_place.address;
    v_lat := v_place.lat;
    v_lng := v_place.lng;
  ELSE
  -- B61: one pickup stop. Every item within 200 m of the first one's address.
  SELECT max(public.helpr_task_distance_m(v_lat, v_lng, p.pickup_lat, p.pickup_lng)) INTO v_far
    FROM public.declutter_cart_items c
    JOIN public.declutter_item_private p ON p.item_id = c.item_id
   WHERE c.buyer_id = p_buyer AND c.seller_id = p_seller
     AND (CASE WHEN p_lines IS NULL THEN c.status = 'in_cart' AND c.checkout_by > now() ELSE c.id = ANY (p_lines) END);
  IF v_far IS NULL OR v_far > 200 THEN
    RAISE EXCEPTION 'delivery_one_address' USING ERRCODE = '22023',
      HINT = 'These items are at different addresses, so they can''t be delivered together. Choose pickup.';
  END IF;
  END IF;
  -- Measured from the ROUNDED pickup point (2 decimals, ~1 km), never the exact
  -- one: the buyer chooses the drop-off and reads the miles, so miles measured from
  -- the exact point would let a buyer with an unpaid cart line trilaterate the
  -- seller's home by quoting chosen addresses (lh-authz-rls review #2, 2026-10-16;
  -- row 27). The error is at most about a mile. The miles do not change the price.
  v_miles := public.declutter_road_miles(round(v_lat, 2), round(v_lng, 2), d.lat, d.lng);
  -- NEW (owner 2026-12-11): $5, or $50 with a large or extra large item. All of it is base: nothing for miles or size.
  v_cents := public.declutter_helpr_delivery_cents(v_miles, v_sizes);
  RETURN QUERY SELECT v_miles,
    CASE WHEN 'xl' = ANY (v_sizes) THEN 'xl' WHEN 'large' = ANY (v_sizes) THEN 'large' ELSE 'small' END,
    v_cents, v_cents, 0, 0,
    v_addr, v_lat, v_lng, d.address, d.area_label, d.lat, d.lng;
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_delivery_compute(uuid, uuid, uuid[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.declutter_delivery_compute(uuid, uuid, uuid[]) TO service_role;
