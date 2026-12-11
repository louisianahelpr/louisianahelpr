-- Fix queue 1203 Q4-80, DEC-361: "Change price" on a listing with no lowest price saved.
--
-- Before: a listing with no declutter_item_private row (an older one) opened Change price to a skeleton that never
-- ended, and every save of a price or lowest price (Change price, the offer rules' "Use $X") raised item_not_found.
-- Now the app opens the price editor with an empty lowest-price box, and this function makes the missing row:
--   declutter_set_listing_price: restated from 20261210230000 (its newest definition) with ONE changed part, where the
--     private UPDATE finds no row. It INSERTs one ... ON CONFLICT (item_id) DO UPDATE, with the lowest price the seller
--     typed. The row's pickup address (NOT NULL) is the seller's own saved address for this same spot: their newest
--     other listing whose address rounds to this listing's area_lat/area_lng (two places, as every listing's public
--     spot is made from its address), used only when ALL such listings share ONE address. No such listing, or two
--     different addresses at that spot (home and work, a neighbor's porch): listing_no_pickup_spot (55000), and
--     nothing is written, so a buyer is never sent to an address the seller did not set for this listing.
--   Every other check, its order and the drop-stop handling are as before.
--
-- MONEY: no money moves; the same price and lowest-price rules apply. AUTHZ: seller's own listing only, as before
-- (v_item is read WHERE seller_id = v_uid). PRIVACY: the copied address is the same seller's own, for the same spot.
-- REPLAY-SAFE: CREATE OR REPLACE; grants restated as before.
-- Proof: src/test/pglite/q4-80SetPriceMakesPrivateRow.pglite.mjs (applied 3x; NEW_MIGRATION=skip is red).

CREATE OR REPLACE FUNCTION public.declutter_set_listing_price(
  p_item_id uuid, p_price_cents integer, p_floor_price_cents integer
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid;
  v_item public.declutter_items%ROWTYPE;
  v_stopped boolean;
  v_spot record;
  v_addresses integer;
BEGIN
  PERFORM public.require_feature('declutter');
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  v_uid := public.declutter_assert_member(true);

  SELECT * INTO v_item FROM public.declutter_items WHERE id = p_item_id AND seller_id = v_uid FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'item_not_found' USING ERRCODE = 'PT404';
  END IF;
  IF v_item.status NOT IN ('live', 'paused') THEN
    RAISE EXCEPTION 'item_not_editable' USING ERRCODE = '22023';
  END IF;
  IF p_price_cents IS NULL OR p_price_cents < 100 OR p_price_cents > 100000 THEN
    RAISE EXCEPTION 'invalid_price' USING ERRCODE = '22023', HINT = 'The price must be between $1 and $1,000.';
  END IF;
  -- Never above the price it was listed at (authz review 2): raising then cutting
  -- would put a "was" price on the card the item was never really offered at.
  -- CHANGED 20261210230000 (FTU-0854): above the listed price is allowed while no buyer has acted on the listing;
  -- the new price then becomes the listed price too (UPDATE below), so there is no "was" price to fake.
  IF p_price_cents > v_item.price_cents AND (
       EXISTS (SELECT 1 FROM public.declutter_offers o
                WHERE o.item_id = p_item_id
                  AND (o.status IN ('open', 'accepted') OR o.saver_offer_id IS NOT NULL OR o.auto_liker))
    OR EXISTS (SELECT 1 FROM public.declutter_saver_offer_sends s WHERE s.item_id = p_item_id)
    OR EXISTS (SELECT 1 FROM public.declutter_cart_items c WHERE c.item_id = p_item_id AND c.status = 'in_cart')
    OR EXISTS (SELECT 1 FROM public.declutter_item_price_drops d WHERE d.item_id = p_item_id)
    OR EXISTS (SELECT 1 FROM public.declutter_shop_sale_items x WHERE x.item_id = p_item_id AND x.restored_at IS NULL)
  ) THEN
    RAISE EXCEPTION 'price_above_listed'
      USING ERRCODE = '22023', HINT = 'Buyers have offers or a lower price on it, so it can''t go above the price you listed it at.';
  END IF;
  -- CHANGED 20261120015456 (review 11-19 #3): no lowering while the listing is in a running shop sale; the sale's price
  -- would stack and stay. Raising it (back toward the listed price) is still allowed and is kept after the sale.
  IF p_price_cents < v_item.current_price_cents AND EXISTS (
       SELECT 1 FROM public.declutter_shop_sale_items x
         JOIN public.declutter_shop_sales s ON s.id = x.sale_id AND s.status = 'on'
        WHERE x.item_id = p_item_id AND x.restored_at IS NULL) THEN
    RAISE EXCEPTION 'sale_running' USING ERRCODE = '55000', HINT = 'End your sale to change prices.';
  END IF;
  IF p_floor_price_cents IS NULL OR p_floor_price_cents < 100 OR p_floor_price_cents > p_price_cents THEN
    RAISE EXCEPTION 'invalid_floor_price'
      USING ERRCODE = '22023', HINT = 'The lowest price must be at least $1 and no more than the price.';
  END IF;

  SELECT p.drops_stopped INTO v_stopped FROM public.declutter_item_private p WHERE p.item_id = p_item_id;

  -- CHANGED 20261210230000 (FTU-0854): a raise above the listed price moves the listed price with it.
  UPDATE public.declutter_items
     SET price_cents = greatest(price_cents, p_price_cents),
         current_price_cents = p_price_cents,
         updated_at = now()
   WHERE id = p_item_id;

  -- A floor change re-picks the stop (trg_declutter_item_private_drop_stop).
  UPDATE public.declutter_item_private
     SET floor_price_cents = p_floor_price_cents, updated_at = now()
   WHERE item_id = p_item_id;
  -- CHANGED 20261211004000 (DEC-361): a listing with no private row gets one here, instead of item_not_found. Its
  -- pickup address is the seller's own saved one for this same spot: their newest other listing whose address rounds
  -- to this listing's area_lat/area_lng (how a listing's public spot is made). With none, it says so.
  -- DEC-361 review: only when every such listing has the SAME address. Two different ones at that spot (about 1 km
  -- across) and the right one can't be known, so it says so instead of guessing.
  IF NOT FOUND THEN
    SELECT count(DISTINCT lower(btrim(p.pickup_address))) INTO v_addresses
      FROM public.declutter_item_private p
     WHERE p.seller_id = v_uid
       AND p.item_id <> p_item_id
       AND round(p.pickup_lat::numeric, 2) = v_item.area_lat
       AND round(p.pickup_lng::numeric, 2) = v_item.area_lng;
    IF v_addresses <> 1 THEN
      RAISE EXCEPTION 'listing_no_pickup_spot' USING ERRCODE = '55000',
        HINT = 'This listing has no pickup address saved. Take it down and post it again to change its price.';
    END IF;
    SELECT p.pickup_address, p.pickup_lat, p.pickup_lng INTO v_spot
      FROM public.declutter_item_private p
     WHERE p.seller_id = v_uid
       AND p.item_id <> p_item_id
       AND round(p.pickup_lat::numeric, 2) = v_item.area_lat
       AND round(p.pickup_lng::numeric, 2) = v_item.area_lng
     ORDER BY p.updated_at DESC
     LIMIT 1;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'listing_no_pickup_spot' USING ERRCODE = '55000',
        HINT = 'This listing has no pickup address saved. Take it down and post it again to change its price.';
    END IF;
    INSERT INTO public.declutter_item_private AS p (item_id, seller_id, floor_price_cents, pickup_address, pickup_lat, pickup_lng)
    VALUES (p_item_id, v_uid, p_floor_price_cents, v_spot.pickup_address, v_spot.pickup_lat, v_spot.pickup_lng)
    ON CONFLICT (item_id) DO UPDATE SET floor_price_cents = EXCLUDED.floor_price_cents, updated_at = now();
  END IF;
  -- Prod CHECK declutter_item_private_stop_above_floor: stop > floor. A stop one
  -- cent above a price that sits at the floor still means "never drop" (the
  -- sweep drops only while current > greatest(floor, stop)). Money review 2.
  IF COALESCE(v_stopped, false) THEN
    UPDATE public.declutter_item_private
       SET drop_stop_cents = greatest(p_price_cents, p_floor_price_cents + 1), updated_at = now()
     WHERE item_id = p_item_id;
  END IF;
  RETURN p_price_cents;
END;
$fn$;

REVOKE ALL ON FUNCTION public.declutter_set_listing_price(uuid, integer, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_set_listing_price(uuid, integer, integer) TO authenticated, service_role;
