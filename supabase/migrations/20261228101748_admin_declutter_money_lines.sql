-- Declutter is in the owner's money screens and files (ADM-09, audit 2026-12-27)
--
-- The home's money, the tax set-aside, Analytics and the exports read only jobs, so the first real Declutter sale would have
-- shown as $0. This gives them one line for each paid sale and each paid bump, real members only, and every screen adds up
-- the same lines. It reads; it changes no fee and no payment.
--
-- fees_cents is what Louisiana Helpr kept on that line, before Stripe's card cost:
--   a sale              the buyer fee, plus a first-sale setup fee that was charged and not given back
--   a sale refunded     nothing, or only what the refund's own rule says we keep (kept_cents, a buyer who never came)
--   a part refund       the buyer fee stays: the part comes out of the price
--   a bump              its whole price
-- charged_cents is what the buyer paid (tax, delivery and the setup fee in it), refunded_cents what went back: our refunds,
-- the delivery part given back alone, the setup fee, and refunds made in the Stripe Dashboard. Left out, and the screens say
-- so: a delivery pay raise, which the buyer pays apart and which goes to the Helpr.
CREATE OR REPLACE FUNCTION public.admin_declutter_money()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_out jsonb;
BEGIN
  IF auth.uid() IS NULL OR NOT COALESCE(public.has_role(auth.uid(), 'admin'::public.app_role), false) THEN
    RAISE EXCEPTION 'admin_only' USING ERRCODE = '42501';
  END IF;
  WITH who AS MATERIALIZED (
    SELECT o.buyer_id AS id FROM public.declutter_orders o
    UNION SELECT o.seller_id FROM public.declutter_orders o
    UNION SELECT b.seller_id FROM public.declutter_bumps b
    UNION SELECT f.buyer_id FROM public.declutter_offers f WHERE f.updated_at > now() - interval '30 days'
    UNION SELECT i.seller_id FROM public.declutter_items i WHERE i.live_at > now() - interval '30 days'
  ), test AS MATERIALIZED (
    SELECT w.id FROM who w WHERE w.id IS NOT NULL AND public.is_test_subject(w.id)
  ), back AS (
    SELECT r.order_id,
           sum(CASE WHEN r.status = 'settled_by_hand' THEN COALESCE(r.settled_by_hand_cents, r.refund_cents) ELSE r.refund_cents END) AS cents,
           bool_or(r.fee_policy <> 'agreed_part') AS whole,
           max(r.kept_cents) AS kept,
           -- Settled with a refund made in the Stripe Dashboard (or by hand): that refund is in the hand ledger too.
           bool_or(r.status = 'settled_by_hand' OR EXISTS (SELECT 1 FROM public.declutter_hand_refunds h WHERE h.stripe_refund_id = r.stripe_refund_ref)) AS by_hand
      FROM public.declutter_refunds r
      JOIN public.declutter_orders o ON o.id = r.order_id AND o.stripe_payment_intent_id IS NOT DISTINCT FROM r.stripe_payment_intent_id
     WHERE r.status IN ('succeeded', 'settled_by_hand')
     GROUP BY r.order_id
  ), hand AS (
    -- Refunds made in the Stripe Dashboard on the order's own payment, whether or not they settled a refund row. One that is
    -- already a delivery refund's or a setup fee's own refund is counted there.
    SELECT h.stripe_payment_intent_id AS pi, sum(h.amount_cents) AS cents
      FROM public.declutter_hand_refunds h
     WHERE h.failed_at IS NULL
       AND NOT EXISTS (SELECT 1 FROM public.declutter_delivery_refunds d WHERE d.stripe_refund_ref = h.stripe_refund_id)
       AND NOT EXISTS (SELECT 1 FROM public.declutter_orders so WHERE so.setup_fee_refund_id = h.stripe_refund_id)
     GROUP BY 1
  ), carry AS (
    -- The delivery or shipping part given back on its own.
    SELECT d.order_id, sum(CASE WHEN d.status = 'settled_by_hand' THEN COALESCE(d.settled_by_hand_cents, d.refund_cents) ELSE d.refund_cents END) AS cents
      FROM public.declutter_delivery_refunds d WHERE d.status IN ('succeeded', 'settled_by_hand') GROUP BY 1
  ), sales AS (
    SELECT o.*, COALESCE(b.whole, false) OR o.status = 'refunded' AS whole, COALESCE(b.kept, 0) AS kept,
           -- The setup fee is charged on top of total_cents, so what was charged of it is paid in, and sent back when it was.
           CASE WHEN o.setup_fee_state IN ('claimed', 'refund_due', 'refunded') THEN o.setup_fee_cents ELSE 0 END AS setup_in,
           CASE WHEN o.setup_fee_state = 'refunded' THEN o.setup_fee_cents ELSE 0 END AS setup_back,
           -- A row a Dashboard refund settled is the same money as that refund: the larger of the two, never both.
           CASE WHEN COALESCE(b.by_hand, false) THEN GREATEST(COALESCE(b.cents, 0), COALESCE(h.cents, 0))
                ELSE COALESCE(b.cents, 0) + COALESCE(h.cents, 0) END + COALESCE(c.cents, 0) AS price_back
      FROM public.declutter_orders o
      LEFT JOIN back b ON b.order_id = o.id
      LEFT JOIN hand h ON h.pi = o.stripe_payment_intent_id
      LEFT JOIN carry c ON c.order_id = o.id
     WHERE o.paid_at IS NOT NULL AND o.is_seed IS NOT TRUE AND o.paid_with IS DISTINCT FROM 'free'
       -- A shipped sale's card is only held until its label is bought: held or released is no money.
       AND (o.ship_capture IS NULL OR o.ship_capture = 'captured')
       AND NOT EXISTS (SELECT 1 FROM test t WHERE t.id IN (o.buyer_id, o.seller_id))
  ), lines AS (
    SELECT 'sale'::text AS kind, s.id, s.paid_at AS at, s.seller_id, s.buyer_id, s.status, s.items_cents, s.tax_cents,
           s.delivery_cents + s.shipping_cents AS delivery_cents, s.total_cents + s.setup_in AS charged_cents,
           LEAST(s.total_cents + s.setup_in, s.price_back + s.setup_back)::integer AS refunded_cents,
           -- All of the price sent back = no buyer fee left, also when no refund row says so (a Dashboard refund).
           CASE WHEN s.whole THEN s.kept WHEN s.price_back >= s.total_cents THEN 0 ELSE s.premium_cents END
             -- What came back past the price came out of the setup fee (a whole Dashboard refund sends that back too).
             + CASE WHEN s.setup_fee_state = 'claimed' THEN GREATEST(0, s.setup_fee_cents - GREATEST(0, s.price_back - s.total_cents))::integer ELSE 0 END AS fees_cents
      FROM sales s
    UNION ALL
    SELECT 'bump', p.id, p.paid_at, p.seller_id, p.seller_id, p.status, 0, 0, 0, p.amount_cents, 0, p.amount_cents
      FROM public.declutter_bumps p
      LEFT JOIN public.declutter_items i ON i.id = p.item_id
     WHERE p.status = 'paid' AND i.is_seed IS NOT TRUE
       AND NOT EXISTS (SELECT 1 FROM test t WHERE t.id = p.seller_id)
  )
  SELECT jsonb_build_object(
    'lines', COALESCE((SELECT jsonb_agg(to_jsonb(l) ORDER BY l.at DESC, l.id) FROM lines l), '[]'::jsonb),
    -- Who used Declutter in the last 30 days: listed, offered, bought or sold.
    'active', COALESCE((SELECT jsonb_agg(DISTINCT a.id) FROM (
        SELECT i.seller_id AS id FROM public.declutter_items i WHERE i.live_at > now() - interval '30 days' AND i.is_seed IS NOT TRUE
        UNION SELECT f.buyer_id FROM public.declutter_offers f WHERE f.updated_at > now() - interval '30 days' AND f.is_seed IS NOT TRUE
        UNION SELECT u.id FROM lines l, unnest(ARRAY[l.buyer_id, l.seller_id]) AS u(id) WHERE l.at > now() - interval '30 days') a
      WHERE a.id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM test t WHERE t.id = a.id)), '[]'::jsonb))
    INTO v_out;
  RETURN v_out;
END;
$function$;
REVOKE ALL ON FUNCTION public.admin_declutter_money() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_declutter_money() TO authenticated, service_role;
