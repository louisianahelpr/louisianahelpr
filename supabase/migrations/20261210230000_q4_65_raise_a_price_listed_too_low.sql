-- Fix queue 1203, packet Q4-65, FTU-0854: a price set too low can be raised.
--
-- Before: "Change price" refused any price above the price the item was listed at (price_above_listed), so a seller
-- who typed $5 instead of $50 had to take the listing down, which removes its photos, and photograph it again.
-- Now: while no buyer has acted on the listing, a higher price is the new listed price (price_cents and
-- current_price_cents both move, so no card ever shows a "was" price the item was not offered at). Once a buyer
-- has acted on it, the old rule stays: an open or accepted offer, any offer to savers or new likers, a cart line,
-- a recorded price drop (savers and saved searches were told about it), or a shop sale holding it.
--
-- declutter_set_listing_price restated VERBATIM from 20261120015456_declutter_bulk_and_away.sql (its newest
-- definition); the changes are marked CHANGED 20261210230000. Same signature, same grants.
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
  IF NOT FOUND THEN
    RAISE EXCEPTION 'item_not_found' USING ERRCODE = 'PT404';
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
