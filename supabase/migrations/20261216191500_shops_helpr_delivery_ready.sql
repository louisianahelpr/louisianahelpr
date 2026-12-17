-- SHO-093 / SHO-082 (Shops deep audit 12-03): a shop could have Helpr delivery on (shops.helpr_delivery) while its
-- pickup address had no map point: trg_shop_pickup_addresses_clear_point (20261106194913) nulls lat/lng on any address
-- change, and a failed follow-up lookup left only a passing toast. The buyer's sheet still offered Helpr delivery
-- (it read helpr_delivery alone), and the order then refused it in shop_set_order_helpr_delivery (a.lat IS NULL).
-- The owner's "Offer it" tap had the same blind spot: with no address, or with one not found on the map, the toast
-- read "Save your pickup address first" either way.
--
-- shops_helpr_delivery_ready(p_shop_id): exactly the test shop_set_order_helpr_delivery applies (the shop exists,
-- helpr_delivery is on, and its pickup address has a point). A boolean only: no address, point or distance leaves
-- the server. The sheet offers Helpr delivery only when it is true; the owner's toggle says the address still needs
-- finding on the map when helpr_delivery is on and this is false.
-- AUTHZ: SECURITY DEFINER (shop_pickup_addresses.lat is not readable by members, 20261106194913); EXECUTE for
--   authenticated and service_role only, never anon. MONEY: none. REPLAY-SAFE: CREATE OR REPLACE.
-- Proof: src/test/pglite/shopsHelprDeliveryReady.pglite.mjs (3x; NEW_MIGRATION=skip red).

CREATE OR REPLACE FUNCTION public.shops_helpr_delivery_ready(p_shop_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
  SELECT COALESCE((
    SELECT s.helpr_delivery
           AND EXISTS (SELECT 1 FROM public.shop_pickup_addresses a WHERE a.shop_id = s.id AND a.lat IS NOT NULL)
      FROM public.shops s
     WHERE s.id = p_shop_id
  ), false)
$fn$;
REVOKE ALL ON FUNCTION public.shops_helpr_delivery_ready(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_helpr_delivery_ready(uuid) TO authenticated, service_role;
COMMENT ON FUNCTION public.shops_helpr_delivery_ready(uuid) IS
  'SHO-093: true when a buyer can really pick Helpr delivery from this shop (helpr_delivery on and the pickup address found on the map), the same test shop_set_order_helpr_delivery applies.';
