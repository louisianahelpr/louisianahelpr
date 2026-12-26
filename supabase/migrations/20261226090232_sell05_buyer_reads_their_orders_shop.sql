-- SELL-05: a buyer's own Shops orders were headed "A shop", with "No hours listed", whenever the shop was hidden, closed or
-- its owner not in good standing. The app read the name through the shops table, whose read rule (shop_publicly_visible)
-- turns false in all of those, so the embed came back null. The buyer paid that shop, and may still have to pick up.
--
-- shops_my_order_shops(order ids): the shop's name and weekly hours for the CALLER'S OWN orders as the buyer, and nothing
-- else about the shop (no owner id, no address, no state). An order of anyone else's gives no row. No Shops switch check:
-- the orders themselves are readable while Shops is off, so an order can be finished (SHO-004, owner decision L91).
-- AUTHZ: SECURITY DEFINER, scoped by shop_orders.buyer_id = auth.uid(). MONEY: none. No table or policy changes.
-- REPLAY-SAFE: CREATE OR REPLACE; grants restated.
-- PGlite: node src/test/pglite/sell05OrderShopNames.pglite.mjs
CREATE OR REPLACE FUNCTION public.shops_my_order_shops(p_order_ids uuid[])
RETURNS TABLE (order_id uuid, shop_name text, hours jsonb)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
    SELECT o.id, s.name,
           COALESCE((SELECT jsonb_agg(jsonb_build_object('weekday', h.weekday, 'opens', h.opens_local, 'closes', h.closes_local)
                                      ORDER BY h.weekday, h.opens_local)
                       FROM public.shop_hours h WHERE h.shop_id = s.id), '[]'::jsonb)
      FROM public.shop_orders o
      JOIN public.shops s ON s.id = o.shop_id
     WHERE o.buyer_id = v_uid
       AND o.id = ANY (COALESCE(p_order_ids, ARRAY[]::uuid[]))
     LIMIT 100;
END;
$fn$;
REVOKE ALL ON FUNCTION public.shops_my_order_shops(uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_my_order_shops(uuid[]) TO authenticated, service_role;
