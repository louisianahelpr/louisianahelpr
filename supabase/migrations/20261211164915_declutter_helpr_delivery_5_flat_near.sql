-- Declutter Helpr delivery: $5 near by (owner 2026-12-11). One checkout to one door costs a flat 500 cents when every
-- item is small or medium and the trip is 5 road miles or less. Past 5 road miles, or with any large or extra large
-- item, the price is exactly what it was: 600 + 150 a mile, + 2000 each large, + 4000 each extra large.
--   1 mile small 750 -> 500; 5 miles small 1350 -> 500; 6 miles small 1500 (same); 5 miles large 3350 (same).
--
-- WHY A NEW FUNCTION, and declutter_delivery_price_cents left as it is: Shops prices by that function too, in
--   shop_helpr_delivery_quote (20261106223244), shop_set_order_helpr_delivery and the stored CHECK
--   shop_orders_fulfillment (20261106194913: delivery_cents = declutter_delivery_price_cents(miles, '{small}')).
--   Changing its body would move Shops' price and make every shop order already placed within 5 miles fail its next
--   update. So it stays the per-mile price (Shops, and Declutter past 5 miles), and Declutter reads
--   declutter_helpr_delivery_cents, which adds the near price on top. Shops did the same on its own branch
--   (shop_helpr_delivery_price_cents).
--
-- Restated from the NEWEST definitions (20261101175628, the last to touch any of them):
--   declutter_delivery_compute   only the lines marked NEW and its price columns change. declutter_delivery_quote and
--                                declutter_start_checkout both read the price from it.
--   declutter_orders_delivery, declutter_order_deliveries_delivery_cents_check: the Helpr delivery floor, 750 -> 500.
-- Unchanged: the Helpr's fee (helpr_task_fee_cents: 5% + 70c, then rounded down: $5 pays $4), the buyer's fee, refunds,
--   tax. Orders already placed keep the price frozen on them (declutter_orders, declutter_order_deliveries).
-- ACK-REASON: each CHECK is dropped only to be re-added in the same block with a LOWER floor; every existing row
--   (delivery_cents >= 750) satisfies it.
-- ACK-DATA-LOSS: none; no column, table or row is dropped.
-- MONEY: yes. AUTHZ: one pure price function, service role only (its one caller is SECURITY DEFINER).
-- Replay-safe: CREATE OR REPLACE; DROP CONSTRAINT IF EXISTS then ADD. Proof: src/test/pglite/declutterDelivery5Near.pglite.mjs.

CREATE OR REPLACE FUNCTION public.declutter_helpr_delivery_cents(p_miles integer, p_sizes text[])
RETURNS integer
LANGUAGE sql
IMMUTABLE
SET search_path TO 'public', 'pg_temp'
AS $fn$
  -- No miles counts as 1, as in declutter_delivery_price_cents.
  SELECT CASE WHEN greatest(COALESCE(p_miles, 1), 1) <= 5
               AND NOT (COALESCE(p_sizes, '{}'::text[]) && ARRAY['large', 'xl'])
              THEN 500
              ELSE public.declutter_delivery_price_cents(p_miles, p_sizes) END;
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
  -- NEW (owner 2026-12-11): the delivery price, and whether it is the flat near price.
  v_cents integer;
  v_near boolean;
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
  -- Priced from the ROUNDED pickup point (2 decimals, ~1 km), never the exact
  -- one: the buyer chooses the drop-off, so a price measured from the exact
  -- point would let a buyer with an unpaid cart line trilaterate the seller's
  -- home by quoting chosen addresses (lh-authz-rls review #2, 2026-10-16; row
  -- 27). The error is at most about a mile, about $2.
  v_miles := public.declutter_road_miles(round(v_lat, 2), round(v_lng, 2), d.lat, d.lng);
  -- NEW (owner 2026-12-11): $5 flat near by, else the per-mile price. The flat price is all base: no miles, no size.
  v_cents := public.declutter_helpr_delivery_cents(v_miles, v_sizes);
  v_near := v_cents <> public.declutter_delivery_price_cents(v_miles, v_sizes);
  RETURN QUERY SELECT v_miles,
    CASE WHEN 'xl' = ANY (v_sizes) THEN 'xl' WHEN 'large' = ANY (v_sizes) THEN 'large' ELSE 'small' END,
    v_cents,
    CASE WHEN v_near THEN v_cents ELSE 600 END, CASE WHEN v_near THEN 0 ELSE 150 * v_miles END,
    CASE WHEN v_near THEN 0 ELSE v_cents - 600 - 150 * v_miles END,
    v_addr, v_lat, v_lng, d.address, d.area_label, d.lat, d.lng;
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_delivery_compute(uuid, uuid, uuid[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.declutter_delivery_compute(uuid, uuid, uuid[]) TO service_role;

DO $do$
BEGIN
  ALTER TABLE public.declutter_orders DROP CONSTRAINT IF EXISTS declutter_orders_delivery;
  -- A Helpr delivery carries its fee (>= $5 now); a seller delivery a whole-dollar rate: 0 when
  -- free, else inside the rules' $5-$150 (declutter_seller_delivery_rules; lh-money-escrow note 5).
  ALTER TABLE public.declutter_orders ADD CONSTRAINT declutter_orders_delivery
    CHECK (delivery_cents >= 0 AND (handover <> 'delivery' OR delivery_cents >= 500)
           AND (handover <> 'seller_delivery'
                OR (delivery_cents % 100 = 0 AND (delivery_cents = 0 OR delivery_cents BETWEEN 500 AND 15000))));
  ALTER TABLE public.declutter_order_deliveries DROP CONSTRAINT IF EXISTS declutter_order_deliveries_delivery_cents_check;
  ALTER TABLE public.declutter_order_deliveries ADD CONSTRAINT declutter_order_deliveries_delivery_cents_check
    CHECK (delivery_cents >= 500);
END
$do$;
