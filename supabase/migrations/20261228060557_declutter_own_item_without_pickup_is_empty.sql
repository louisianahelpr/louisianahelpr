-- Declutter: a seller's OWN listing with no saved pickup answers with no row, not "not found".
--
-- "Sell an item" starts a new listing from the seller's last one (src/lib/declutter/lastSetup.ts) and asks this for its
-- pickup. A last listing that never saved one made it raise item_not_found (PT404, 20261103044329): the app carried on,
-- but every such tap logged a failed request (press-every-control 51303077494, "Sell an item").
--
-- WHAT CHANGES: only the caller's own item with no declutter_item_private row, which now returns zero rows. An item that
-- is not theirs, or does not exist, still raises item_not_found, so a stranger learns nothing new. The columns, the
-- switch check and the grants are unchanged (body otherwise as prod runs it, read from pg_proc 2026-12-28).
--
-- REPLAY-SAFE: CREATE OR REPLACE with the same signature. Proof: src/test/pglite/declutterOwnItemWithoutPickup.pglite.mjs.
CREATE OR REPLACE FUNCTION public.declutter_seller_item_private(p_item_id uuid)
RETURNS TABLE(floor_price_cents integer, pickup_address text, pickup_lat numeric, pickup_lng numeric, auto_offers boolean)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
BEGIN
  IF NOT public.declutter_in_agreed_sale(p_item_id, (SELECT auth.uid())) THEN
    PERFORM public.require_feature('declutter');
  END IF;
  RETURN QUERY
    SELECT p.floor_price_cents, p.pickup_address, p.pickup_lat, p.pickup_lng, p.auto_offers
      FROM public.declutter_item_private p
     WHERE p.item_id = p_item_id
       AND p.seller_id = (SELECT auth.uid());
  IF NOT FOUND AND NOT EXISTS (
       SELECT 1 FROM public.declutter_items i WHERE i.id = p_item_id AND i.seller_id = (SELECT auth.uid())) THEN
    RAISE EXCEPTION 'item_not_found' USING ERRCODE = 'PT404';
  END IF;
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_seller_item_private(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_seller_item_private(uuid) TO authenticated, service_role;
