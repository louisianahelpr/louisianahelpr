-- Receipts and Spent show everything a member's card paid for in Declutter (audit 12-27, MOQ-11).
--
-- Receipts says "a receipt for each" thing you paid for, but never read listing bumps, raises on a delivery or delivery
-- tips, and never said that a gift card paid some of an order. declutter_delivery_raises and
-- declutter_orders.gift_cents have no member read, so one function answers for the caller's own rows:
--   bump            a paid bump of their listing
--   delivery_raise  a paid raise on the delivery of an order they bought (with what came back)
--   delivery_tip    a tip they paid on a delivery (with what came back)
--   order_gift      an order they bought that a gift card helped pay for: the gift's part, and the part of it that went
--                   back to their gift balance (declutter_gift_restores). Not a charge; the screens take it off one.
-- Prod today: 0 bumps, 0 raises, 0 delivery tips, 0 gift orders (read 2026-12-28). Job boosts are not here: whether
-- they belong is the owner's question.
--
-- Caller scoped (auth.uid() on every branch, no id argument), read only.
-- REPLAY-SAFETY: CREATE OR REPLACE; grants restated. Proof: src/test/pglite/moneyDeep1227.pglite.mjs.

SET lock_timeout = '3s';

CREATE OR REPLACE FUNCTION public.my_card_extras()
RETURNS TABLE (kind text, id uuid, order_id uuid, title text, paid_at timestamptz, charged_cents integer, refunded_cents integer)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
  SELECT 'bump'::text, b.id, NULL::uuid, i.title::text, b.paid_at, b.amount_cents, 0
    FROM public.declutter_bumps b
    LEFT JOIN public.declutter_items i ON i.id = b.item_id
   WHERE b.seller_id = (SELECT auth.uid()) AND b.status = 'paid' AND b.paid_at IS NOT NULL
  UNION ALL
  SELECT 'delivery_raise', r.id, r.order_id,
         (SELECT c.item_title::text FROM public.declutter_cart_items c WHERE c.order_id = r.order_id AND c.buyer_id = o.buyer_id
           ORDER BY c.created_at, c.id LIMIT 1),
         r.paid_at, r.paid_cents, CASE WHEN r.status IN ('refunding', 'refunded') THEN COALESCE(r.refund_cents, 0) ELSE 0 END
    FROM public.declutter_delivery_raises r
    JOIN public.declutter_orders o ON o.id = r.order_id
   WHERE o.buyer_id = (SELECT auth.uid()) AND r.paid_cents IS NOT NULL AND r.paid_at IS NOT NULL
  UNION ALL
  SELECT 'delivery_tip', t.id, NULL, (SELECT k.title::text FROM public.helpr_tasks k WHERE k.id = t.task_id),
         t.paid_at, t.charged_cents, CASE WHEN t.payment_status = 'refunded' THEN t.charged_cents ELSE 0 END
    FROM public.helpr_task_tips t
   WHERE t.tipper_id = (SELECT auth.uid()) AND t.payment_status <> 'pending' AND t.charged_cents IS NOT NULL
  UNION ALL
  SELECT 'order_gift', o.id, o.id, NULL, o.paid_at, o.gift_cents,
         COALESCE((SELECT sum(g.restore_cents) FROM public.declutter_gift_restores g WHERE g.order_id = o.id), 0)::integer
    FROM public.declutter_orders o
   WHERE o.buyer_id = (SELECT auth.uid()) AND o.gift_cents > 0 AND o.paid_at IS NOT NULL
$fn$;
REVOKE ALL ON FUNCTION public.my_card_extras() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_card_extras() TO authenticated, service_role;
