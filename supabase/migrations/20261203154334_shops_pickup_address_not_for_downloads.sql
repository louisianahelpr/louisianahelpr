-- SHO-068 (deep audit 12-03): a buyer of a digital download could read the shop's private pickup address.
--
-- shops_order_pickup_address (newest: 20261108195900) gives the buyer the address when the order is 'accepted', a
-- pickup, and no line is at the buyer's place. A download is a normal shop_orders row (is_digital = true,
-- ready_date = today, fulfillment left at its default 'pickup'), and shop_digital_mark_paid sets it 'accepted' at
-- payment. So for the days before the download auto-finishes, its buyer could call this RPC straight through the
-- API and get the maker's street address, which is often their home. Nothing is picked up for a download.
--
-- Fix: restate the function from 20261108195900 with one more condition on the buyer branch, AND NOT o.is_digital.
-- The shop still reads its own address back; pickup buyers are unchanged.
-- Replay-safe: CREATE OR REPLACE; shop_orders.is_digital exists since 20261108185110.
-- Proof: src/test/pglite/shopsDepositHiddenPickupPrivate.pglite.mjs (#3, red with NEW_MIGRATION=skip).

CREATE OR REPLACE FUNCTION public.shops_order_pickup_address(p_order_id uuid)
RETURNS TABLE (line1 text, line2 text, city text, state text, postal_code text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $fn$
  SELECT a.line1, a.line2, a.city, a.state_code, a.postal_code
  FROM public.shop_orders o
  JOIN public.shop_pickup_addresses a ON a.shop_id = o.shop_id
  WHERE o.id = p_order_id
    AND auth.uid() IS NOT NULL
    -- The address is the order's seller's own (defence if shops ever change hands).
    AND a.owner_id = o.seller_id
    AND (o.seller_id = auth.uid()
         OR (o.buyer_id = auth.uid()
             AND o.status = 'accepted'
             AND public.shop_local_today() <= o.ready_date + 7
             -- SHO-068: a download is never picked up, so its buyer never reads where the shop is.
             AND NOT o.is_digital
             -- audit 11-08 #2: only a buyer who picks up at the shop, and never for work at the buyer's place.
             AND (o.fulfillment = 'pickup'
                  OR (o.fulfillment = 'helpr_delivers' AND o.helpr_unfilled_at IS NOT NULL))
             AND NOT EXISTS (SELECT 1 FROM public.shop_order_lines l WHERE l.order_id = o.id AND l.at_buyer)
             AND NOT public.is_caller_banned()));
$fn$;
REVOKE ALL ON FUNCTION public.shops_order_pickup_address(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_order_pickup_address(uuid) TO authenticated, service_role;
