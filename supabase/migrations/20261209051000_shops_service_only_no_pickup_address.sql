-- SHO-353 follow-up (fix queue 12-03, packet Q1-24): a shop that only does work at the buyer's place could not take
-- a single order.
--
-- 20261207114756 let any service be done at the buyer's place (lawn care, plumbing, a DJ). But every new shop_orders
-- row still needed a pickup address: trg_shop_orders_need_pickup_address (20261018210400) is a BEFORE INSERT trigger
-- on shop_orders, so it ran before the order's lines existed and could not see that nothing would be picked up.
-- shop_takes_orders (20261204072422, read by shops_get_shop as 'takes_orders') used the same rule, so the shop page
-- said the shop takes no orders. A lawn shop with no storefront had to type in a "pickup address" or sell nothing.
--
-- Fix:
--   1. shop_orders_need_pickup_address RESTATED from 20261018210400: it still refuses with pickup_address_missing
--      (55000), but passes when the shop has a pickup address OR the order has lines and every one of them is at the
--      buyer's place (shop_order_lines.at_buyer, frozen by shop_order_line_snapshot_tax_kind). It is now SECURITY
--      DEFINER: a deferred trigger fires at COMMIT as the caller's own role, which cannot read either table.
--   2. trg_shop_orders_need_pickup_address becomes a CONSTRAINT trigger, AFTER INSERT, DEFERRABLE INITIALLY DEFERRED,
--      so it checks at the end of the order's transaction, once shops_request_order (and every other order RPC) has
--      written the lines. An order with no lines and no pickup address is still refused, as before.
--   3. shop_takes_orders RESTATED from 20261204072422: true when the shop has a pickup address (as before) OR it has
--      live items and every live item is a service done at the buyer's place. shops_get_shop calls this helper
--      (newest 20261207111018), so its 'takes_orders' follows without restating it.
-- Everything else (who sees the address, digital orders, mixed carts) is unchanged: any line that is not at the
-- buyer's place still needs the address.
-- MONEY: none (shop-checkout already figures an at-home order's tax at the service address). AUTHZ: the helper keeps
-- service_role only; the trigger function stays revoked from PUBLIC, anon and authenticated.
-- REPLAY-SAFE: CREATE OR REPLACE; DROP TRIGGER IF EXISTS then CREATE; REVOKE/GRANT restated.
-- Proof: src/test/pglite/shopsServiceOnlyNoPickupAddress.pglite.mjs (applied 3x; NEW_MIGRATION=skip is red).
-- Guard: src/test/fixQueue1203/q1-24-service-only-shop.test.ts.

-- 1. RESTATED from 20261018210400 (the rule widened for at-home work; SECURITY DEFINER for the deferred firing).
CREATE OR REPLACE FUNCTION public.shop_orders_need_pickup_address()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $fn$
BEGIN
  IF NEW.shop_id IS NULL THEN
    RAISE EXCEPTION 'pickup_address_missing' USING ERRCODE = '55000';
  END IF;
  IF EXISTS (SELECT 1 FROM public.shop_pickup_addresses a WHERE a.shop_id = NEW.shop_id) THEN
    RETURN NEW;
  END IF;
  -- SHO-353: nothing is picked up when every line is work done at the buyer's place.
  IF EXISTS (SELECT 1 FROM public.shop_order_lines l WHERE l.order_id = NEW.id)
     AND NOT EXISTS (SELECT 1 FROM public.shop_order_lines l
                      WHERE l.order_id = NEW.id AND NOT COALESCE(l.at_buyer, false)) THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'pickup_address_missing' USING ERRCODE = '55000';
END;
$fn$;
REVOKE ALL ON FUNCTION public.shop_orders_need_pickup_address() FROM PUBLIC, anon, authenticated;

-- 2. Checked once the order's lines are in (end of the transaction).
DROP TRIGGER IF EXISTS trg_shop_orders_need_pickup_address ON public.shop_orders;
CREATE CONSTRAINT TRIGGER trg_shop_orders_need_pickup_address
  AFTER INSERT ON public.shop_orders
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION public.shop_orders_need_pickup_address();

-- 3. RESTATED from 20261204072422 (the same rule as the trigger, read from the shop's live items).
CREATE OR REPLACE FUNCTION public.shop_takes_orders(p_shop_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
  SELECT EXISTS (SELECT 1 FROM public.shop_pickup_addresses a WHERE a.shop_id = p_shop_id)
      -- SHO-353: a shop whose live items are all done at the buyer's place needs no pickup address.
      OR (EXISTS (SELECT 1 FROM public.shop_items i WHERE i.shop_id = p_shop_id AND i.status = 'live')
          AND NOT EXISTS (SELECT 1 FROM public.shop_items i
                           WHERE i.shop_id = p_shop_id AND i.status = 'live'
                             AND NOT (i.kind = 'service' AND COALESCE(i.at_buyer, false))));
$fn$;
REVOKE ALL ON FUNCTION public.shop_takes_orders(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.shop_takes_orders(uuid) TO service_role;
