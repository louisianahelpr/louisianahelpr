-- SHO-075 (Shops deep audit 12-03): a shop that changed its pickup address with accepted orders open never told those
-- buyers. shops_order_pickup_address reads the live row, so a buyer who noted the old address went there, the shop
-- tapped "Buyer didn't show", and the buyer got a late cancel and a strike.
--
-- The fix: an AFTER UPDATE trigger on shop_pickup_addresses. When the street, second line, city or ZIP changes, each
-- buyer who can read that address on an order (the same rule as shops_order_pickup_address, newest 20261203154334:
-- accepted, up to 7 days after the ready date, not a download, a pickup or a Helpr delivery that fell back to pickup,
-- no work at the buyer's place) gets one notice linking to their orders. The address itself is never in the notice.
-- A first save (INSERT) has no accepted order to tell: an order needs the address before it can be placed.
-- AUTHZ: trigger function, SECURITY DEFINER (writes notices for other members), EXECUTE revoked from every role.
-- No money moves. REPLAY-SAFE: CREATE OR REPLACE + DROP TRIGGER IF EXISTS.
-- Proof: src/test/pglite/shopsPickupAddressChangeTellsBuyers.pglite.mjs (3x; NEW_MIGRATION=skip red).

CREATE OR REPLACE FUNCTION public.shop_pickup_address_changed_tell_buyers()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  o record;
BEGIN
  IF NEW.line1 IS NOT DISTINCT FROM OLD.line1 AND NEW.line2 IS NOT DISTINCT FROM OLD.line2
     AND NEW.city IS NOT DISTINCT FROM OLD.city AND NEW.postal_code IS NOT DISTINCT FROM OLD.postal_code THEN
    RETURN NEW;
  END IF;
  FOR o IN
    SELECT so.id, so.buyer_id, so.seller_id, so.ready_date
      FROM public.shop_orders so
     WHERE so.shop_id = NEW.shop_id
       AND so.seller_id = NEW.owner_id
       AND so.status = 'accepted'
       AND public.shop_local_today() <= so.ready_date + 7
       AND NOT so.is_digital
       AND (so.fulfillment = 'pickup' OR (so.fulfillment = 'helpr_delivers' AND so.helpr_unfilled_at IS NOT NULL))
       AND NOT EXISTS (SELECT 1 FROM public.shop_order_lines l WHERE l.order_id = so.id AND l.at_buyer)
  LOOP
    PERFORM public.declutter_notify(o.buyer_id, 'info', 'Pickup address changed',
      format('The shop changed its pickup address for your order for %s. Open the order to see the new address before you go.',
             to_char(o.ready_date, 'FMMonth FMDD')),
      '/shops/orders', o.seller_id);
  END LOOP;
  RETURN NEW;
END;
$fn$;
REVOKE ALL ON FUNCTION public.shop_pickup_address_changed_tell_buyers() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_shop_pickup_address_changed_tell_buyers ON public.shop_pickup_addresses;
CREATE TRIGGER trg_shop_pickup_address_changed_tell_buyers
  AFTER UPDATE OF line1, line2, city, postal_code ON public.shop_pickup_addresses
  FOR EACH ROW EXECUTE FUNCTION public.shop_pickup_address_changed_tell_buyers();
