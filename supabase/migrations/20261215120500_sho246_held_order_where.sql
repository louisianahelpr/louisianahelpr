-- SHO-246 (Shops deep audit 12-03, Low): the shop accepted a delivery or at-home order without knowing where it is. The
-- drop-off and the work address are withheld until the shop says yes (privacy: shops_order_delivery_address and
-- shops_order_service_address answer the shop only once the order is accepted), so on a held order the shop saw only
-- "You deliver this order" and committed to a drive without knowing the town or the distance.
-- Now public.shops_held_order_where(order): for the SHOP of a HELD order only, the town of the drop-off (a shop
-- delivery) or of the work (a service at the buyer's place), and for a shop delivery the miles the server measured when
-- it froze the delivery (shop_orders.delivery_miles, not column-granted to members). Never the street, the ZIP or the
-- point; NULL for anyone else, any other status, a banned caller, and an order with neither. The street still shows
-- only after accept, as before.
-- AUTHZ: one new definer reader granted to authenticated (needs lh-authz-rls review); allowlisted.
-- REPLAY-SAFE: CREATE OR REPLACE only.
-- Proof: src/test/pglite/sho246HeldOrderWhere.pglite.mjs (applied 3x; NEW_MIGRATION=skip is red).

CREATE OR REPLACE FUNCTION public.shops_held_order_where(p_order_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  o public.shop_orders%ROWTYPE;
  v_city text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO o FROM public.shop_orders WHERE id = p_order_id;
  -- The same answer (NULL) for no order, another member's order, an order that is not waiting, and a banned caller.
  IF o.id IS NULL OR o.seller_id IS DISTINCT FROM v_uid OR o.status <> 'held' OR public.is_caller_banned() THEN
    RETURN NULL;
  END IF;
  IF o.fulfillment = 'shop_delivers' THEN
    SELECT a.city INTO v_city FROM public.shop_order_delivery_addresses a WHERE a.order_id = o.id;
    IF v_city IS NULL THEN
      RETURN NULL;
    END IF;
    RETURN jsonb_build_object('kind', 'delivery', 'city', btrim(v_city), 'miles', o.delivery_miles);
  END IF;
  SELECT a.city INTO v_city FROM public.shop_order_service_addresses a WHERE a.order_id = o.id;
  IF v_city IS NULL THEN
    RETURN NULL;
  END IF;
  RETURN jsonb_build_object('kind', 'service', 'city', btrim(v_city), 'miles', NULL);
END;
$fn$;
REVOKE ALL ON FUNCTION public.shops_held_order_where(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_held_order_where(uuid) TO authenticated, service_role;
