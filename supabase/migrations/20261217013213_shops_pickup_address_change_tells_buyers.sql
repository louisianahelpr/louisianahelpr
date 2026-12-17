-- SHO-075 (Shops deep audit 12-03): changing the pickup address with accepted orders open never told those buyers.
-- shops_save_my_pickup_address (20261106180540) and its row trigger (20261110205854) just overwrite the row, and
-- shops_order_pickup_address reads the live row, so a buyer who noted the old address saw the new one only by
-- reopening the order. A buyer who went to the old address could then be marked "didn't show" (a late cancel, no
-- refund, a buyer strike). The save screen never warned the shop that open orders exist either.
--
-- Now:
--   1. shop_pickup_address_changed_tell_buyers (AFTER UPDATE trigger, new): when line1, line2, city or ZIP changes,
--      every buyer who can read that address on an order right now (exactly shops_order_pickup_address's buyer rule,
--      20261203154334: accepted, not a download, a pickup or a Helpr delivery that fell back to pickup, no at-home
--      line, within 7 days after the ready date) gets one notice linking to their orders.
--   2. shops_my_pickup_open_order_count() (new, the owner's own count of those same orders): the save screen says
--      "N buyers with open orders will be told" before the owner saves.
-- Nothing else changes: the BEFORE trigger and the save are not restated.
-- MONEY: none (a notice and a count). AUTHZ: the count is the caller's own shop only (auth.uid() = the address's
--   owner); EXECUTE to authenticated and service_role, never anon. The trigger function is not callable by members.
-- REPLAY-SAFE: CREATE OR REPLACE; DROP TRIGGER IF EXISTS before CREATE TRIGGER; REVOKE/GRANT idempotent.
-- Proof: src/test/pglite/shopsPickupAddressChangeTellsBuyers.pglite.mjs (migration 3x; NEW_MIGRATION=skip red).

-- The orders whose buyer reads this shop's pickup address now (shops_order_pickup_address's buyer branch).
CREATE OR REPLACE FUNCTION public.shop_pickup_address_open_orders(p_shop_id uuid, p_owner uuid)
RETURNS SETOF public.shop_orders
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
  SELECT o.* FROM public.shop_orders o
   WHERE o.shop_id = p_shop_id
     AND o.seller_id = p_owner
     AND o.status = 'accepted'
     AND public.shop_local_today() <= o.ready_date + 7
     AND NOT o.is_digital
     AND (o.fulfillment = 'pickup' OR (o.fulfillment = 'helpr_delivers' AND o.helpr_unfilled_at IS NOT NULL))
     AND NOT EXISTS (SELECT 1 FROM public.shop_order_lines l WHERE l.order_id = o.id AND l.at_buyer);
$fn$;
REVOKE ALL ON FUNCTION public.shop_pickup_address_open_orders(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.shop_pickup_address_open_orders(uuid, uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.shop_pickup_address_changed_tell_buyers()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  o public.shop_orders;
BEGIN
  IF (NEW.line1, NEW.line2, NEW.city, NEW.postal_code) IS NOT DISTINCT FROM (OLD.line1, OLD.line2, OLD.city, OLD.postal_code) THEN
    RETURN NULL;
  END IF;
  FOR o IN SELECT * FROM public.shop_pickup_address_open_orders(NEW.shop_id, NEW.owner_id) LOOP
    PERFORM public.declutter_notify(o.buyer_id, 'payment', 'Pickup address changed',
      format('The shop changed its pickup address for your order for %s. See your order for the new address.',
             to_char(o.ready_date, 'FMMonth FMDD')),
      '/shops/orders', o.seller_id);
  END LOOP;
  RETURN NULL;
END;
$fn$;
REVOKE ALL ON FUNCTION public.shop_pickup_address_changed_tell_buyers() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.shop_pickup_address_changed_tell_buyers() TO service_role;
DROP TRIGGER IF EXISTS trg_shop_pickup_address_changed_tell_buyers ON public.shop_pickup_addresses;
CREATE TRIGGER trg_shop_pickup_address_changed_tell_buyers
  AFTER UPDATE OF line1, line2, city, postal_code ON public.shop_pickup_addresses
  FOR EACH ROW EXECUTE FUNCTION public.shop_pickup_address_changed_tell_buyers();

-- The owner's own count of those orders, for the save screen's "N buyers with open orders will be told".
CREATE OR REPLACE FUNCTION public.shops_my_pickup_open_order_count()
RETURNS integer
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
  SELECT COALESCE((
    SELECT count(DISTINCT o.buyer_id)::integer
      FROM public.shop_pickup_addresses a
      CROSS JOIN LATERAL public.shop_pickup_address_open_orders(a.shop_id, a.owner_id) o
     WHERE a.owner_id = (SELECT auth.uid())), 0);
$fn$;
REVOKE ALL ON FUNCTION public.shops_my_pickup_open_order_count() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_my_pickup_open_order_count() TO authenticated, service_role;
