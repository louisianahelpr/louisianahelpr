-- Receipts and Spent say what the CARD paid a shop, and every part that came back (Shops audit 2026-12-27, SSH-07).
--
-- Both screens counted a gift card's part as card money, and after a late cancel (or a late refund) they did not show the
-- delivery money that came back. Neither figure had a member read: shop_orders.gift_cents and shop_delivery_refunds are
-- the server's. This is the Shops twin of my_card_extras (20261228060009), one row per order that has either:
--   gift_cents           the gift card's part of the order (not a charge; the screens take it off one)
--   gift_back_cents      the part of it that refunds gave back to the gift balance
--   delivery_back_cents  the delivery money given back on its own (shop_delivery_refunds), whoever it went back to: card
--                        or gift balance. It is never inside the order's own refund (shop_refund_amounts leaves it out).
-- Gift cards are off in Shops today (SHOP_GIFT_CARDS), so gift_cents is 0 on every order until that is switched on.
--
-- Caller scoped (buyer_id = auth.uid(), no id argument), read only, no Stripe ids.
-- REPLAY-SAFETY: CREATE OR REPLACE; grants restated. Proof: src/test/pglite/shopsAudit1227.pglite.mjs (SSH-07).

SET lock_timeout = '3s';

CREATE OR REPLACE FUNCTION public.shops_my_card_extras()
RETURNS TABLE (order_id uuid, gift_cents integer, gift_back_cents integer, delivery_back_cents integer)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
  SELECT o.id, o.gift_cents, public.shop_order_gift_refunded_cents(o.id), COALESCE(d.refund_cents, 0)
    FROM public.shop_orders o
    LEFT JOIN public.shop_delivery_refunds d ON d.order_id = o.id
   WHERE o.buyer_id = (SELECT auth.uid()) AND o.captured_at IS NOT NULL
     AND (o.gift_cents > 0 OR d.refund_cents > 0)
$fn$;
REVOKE ALL ON FUNCTION public.shops_my_card_extras() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_my_card_extras() TO authenticated, service_role;
