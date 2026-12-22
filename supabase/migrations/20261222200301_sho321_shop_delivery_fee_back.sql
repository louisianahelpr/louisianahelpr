-- SHO-321 (owner 2026-12-22, docs/OWNER-DECISIONS.md "SHOPS MONEY": "The delivery fee goes back if no trip was made").
-- A buyer who cancels late still pays the shop for the items, but the shop's own delivery fee goes back when the shop
-- never drove. A trip counts as made once the shop marked the order handed over, or left it out with a photo.
-- The refund rides the same row, sender and key as a Helpr delivery nobody picked up (shop_delivery_refunds).
-- Proof: src/test/pglite/shopsMoneyRules.pglite.mjs

ALTER TABLE public.shop_delivery_refunds DROP CONSTRAINT IF EXISTS shop_delivery_refunds_reason_check;
ALTER TABLE public.shop_delivery_refunds ADD CONSTRAINT shop_delivery_refunds_reason_check
  CHECK (reason IN ('no_helpr', 'delivery_not_done', 'no_trip'));

-- What a late cancel gives back of the shop's own delivery fee: what was charged of it so far, or 0 once a trip was made.
CREATE OR REPLACE FUNCTION public.shop_untaken_delivery_cents(p_order_id uuid)
RETURNS integer
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
  SELECT COALESCE((
    SELECT CASE WHEN public.shop_order_balance_open(o) THEN o.delivery_cents - o.delivery_cents / 2 ELSE o.delivery_cents END
      FROM public.shop_orders o
     WHERE o.id = p_order_id AND o.fulfillment = 'shop_delivers' AND o.delivery_cents > 0 AND o.captured_at IS NOT NULL
       AND NOT EXISTS (SELECT 1 FROM public.shop_handovers h WHERE h.order_id = o.id
                        AND (h.shop_confirmed_at IS NOT NULL
                             OR (o.handover_mode = 'porch' AND h.ready_photo_path IS NOT NULL)))), 0)::integer;
$fn$;

REVOKE ALL ON FUNCTION public.shop_untaken_delivery_cents(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.shop_untaken_delivery_cents(uuid) TO service_role;

-- The shop's share leaves out its delivery fee once that fee went back to the buyer.

-- Restated from 20261106212437_shops_custom_deposit_split.sql.
CREATE OR REPLACE FUNCTION public.shop_order_shop_cents(o public.shop_orders)
RETURNS integer
LANGUAGE sql
STABLE
SET search_path TO 'public', 'pg_temp'
AS $fn$
  SELECT CASE WHEN public.shop_order_balance_open(o)
              THEN o.items_cents - o.items_cents / 2
              ELSE o.items_cents + CASE WHEN o.fulfillment = 'shop_delivers'
                     AND NOT EXISTS (SELECT 1 FROM public.shop_delivery_refunds d WHERE d.order_id = o.id AND d.reason = 'no_trip') THEN o.delivery_cents ELSE 0 END END;
$fn$;
REVOKE ALL ON FUNCTION public.shop_order_shop_cents(shop_orders) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.shop_order_shop_cents(shop_orders) TO service_role;

-- Restated from 20261221210904_shops_notices_name_and_open_the_order.sql.
CREATE OR REPLACE FUNCTION public.shops_buyer_cancel_order(p_order_id uuid, p_expect text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  o public.shop_orders;
  v_until timestamptz;
  v_free boolean;
  r public.shop_refunds;
  v_owed integer;
  v_delivery integer := 0;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  -- SHO-311 reverted in the landing train: who may cancel for a refund is a money rule, kept as it was (owner call).
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  IF p_expect IS NULL OR p_expect NOT IN ('free', 'late') THEN
    RAISE EXCEPTION 'invalid_expect' USING ERRCODE = '22023';
  END IF;
  -- 1. The row lock FIRST (the ready tap and the clock take the same lock).
  SELECT * INTO o FROM public.shop_orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND OR o.buyer_id IS DISTINCT FROM v_uid THEN
    RAISE EXCEPTION 'order_not_found' USING ERRCODE = 'PT404';
  END IF;
  o := public.shop_lock_open_charged_order(o.id, false);
  -- 2. ONE reading of the window, under the lock.
  v_until := public.shop_order_free_cancel_until(o.id);
  v_free := v_until IS NOT NULL AND now() < v_until;
  IF (p_expect = 'free') IS DISTINCT FROM v_free THEN
    RAISE EXCEPTION 'cancel_terms_changed' USING ERRCODE = '55000',
      HINT = 'The cancel-for-a-refund time for this order has changed. Look again before cancelling.';
  END IF;
  -- 3. Recorded on the order before commit; Stripe runs after it.
  IF v_free THEN
    UPDATE public.shop_orders SET status = 'refunded', close_reason = 'buyer_cancelled_free', closed_at = now()
     WHERE id = o.id AND status = 'accepted';
    r := public.shop_write_refund(o.id, 'buyer_cancelled', NULL);
    PERFORM public.shop_return_stock(o.id);
    PERFORM public.declutter_notify(o.seller_id, 'warning', 'Order cancelled',
      -- CHANGED (SHO-318): says the items went back into the shop's stock (shop_return_stock above).
      format('The buyer cancelled the order for %s inside your refund time. Don''t make it; the items went back into your stock.', to_char(o.ready_date, 'FMMonth FMDD')),
      '/shops/dashboard?order=' || o.id::text, o.buyer_id);
    PERFORM public.declutter_notify(o.buyer_id, 'payment', 'Order cancelled',
      -- CHANGED (SHO-314): the buyer's one name for the kept money, "a small card processing cost" (the dialog's
      -- words); the tax clause read as if the order's sales tax were kept.
      format('$%s is on its way back to your card. A small card processing cost isn''t refunded. Card refunds usually show up in 5 to 10 business days.',
             to_char(r.refund_cents / 100.0, 'FM999999990.00')),
      '/shops/orders?order=' || o.id::text, o.seller_id);
    RETURN jsonb_build_object('result', 'cancelled_free', 'order_id', o.id, 'refund_id', r.id, 'refund_cents', r.refund_cents);
  END IF;
  UPDATE public.shop_orders SET status = 'cancelled', close_reason = 'buyer_cancelled_late', closed_at = now()
   WHERE id = o.id AND status = 'accepted';
  -- NEW (SHO-321): the shop's own delivery fee goes back when no trip was made. Written before the shop's pay is
  -- worked out, so shop_owe_shop leaves it out.
  INSERT INTO public.shop_delivery_refunds (order_id, stripe_payment_intent_id, reason, refund_cents)
  SELECT o.id, o.stripe_payment_intent_id, 'no_trip', public.shop_untaken_delivery_cents(o.id)
   WHERE public.shop_untaken_delivery_cents(o.id) > 0
  ON CONFLICT (order_id) DO NOTHING;
  v_owed := public.shop_owe_shop(o.id);
  -- NEW (SHO-309): a Helpr delivery nobody picked up yet goes back on its own (trg_shop_orders_close_helpr_task wrote
  -- the row during the UPDATE above), so the buyer's words and the answer say so instead of "nothing is refunded".
  SELECT COALESCE(d.refund_cents, 0) INTO v_delivery FROM public.shop_delivery_refunds d WHERE d.order_id = o.id;
  v_delivery := COALESCE(v_delivery, 0);
  PERFORM public.declutter_notify(o.seller_id, 'payment', 'Order cancelled late',
    -- CHANGED (SHO-318): says the shop doesn't hand it over.
    format('The buyer cancelled the order for %s after your refund time, so you are paid for it ($%s). You don''t need to hand it over.' ||
           CASE WHEN o.fulfillment = 'shop_delivers' AND v_delivery > 0 THEN ' What the buyer paid for delivery went back to them, since you hadn''t driven yet.' ELSE '' END,
           to_char(o.ready_date, 'FMMonth FMDD'), to_char(v_owed / 100.0, 'FM999999990.00')),
    '/shops/dashboard?order=' || o.id::text, o.buyer_id);
  PERFORM public.declutter_notify(o.buyer_id, 'info', 'Order cancelled',
    -- CHANGED (SHO-309): with a delivery refund the order is not refunded, but the delivery money is.
    CASE WHEN v_delivery > 0 AND o.fulfillment = 'shop_delivers'
      THEN format('You cancelled after the shop''s cancel-for-a-refund time, so the shop is paid for the items. The $%s you paid for delivery is coming back to you, since no trip was made.', to_char(v_delivery / 100.0, 'FM999999990.00'))
      WHEN v_delivery > 0
      THEN 'You cancelled after the shop''s cancel-for-a-refund time, so the order isn''t refunded and the shop is paid for it. Your delivery money is coming back separately.'
      ELSE 'You cancelled after the shop''s cancel-for-a-refund time, so nothing is refunded and the shop is paid.' END,
    '/shops/orders?order=' || o.id::text, o.seller_id);
  RETURN jsonb_build_object('result', 'cancelled_late', 'order_id', o.id, 'refund_id', NULL, 'refund_cents', 0,
                            'delivery_refund_cents', v_delivery);
END;
$function$;
REVOKE ALL ON FUNCTION public.shops_buyer_cancel_order(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_buyer_cancel_order(uuid, text) TO authenticated, service_role;

-- Restated from 20261106194913_shops_helpr_delivery.sql.
CREATE OR REPLACE FUNCTION public.shops_order_cancel_quote(p_order_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  o public.shop_orders;
  v_until timestamptz;
  v_free boolean;
  a record;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO o FROM public.shop_orders WHERE id = p_order_id;
  IF NOT FOUND OR o.buyer_id IS DISTINCT FROM v_uid THEN
    RAISE EXCEPTION 'order_not_found' USING ERRCODE = 'PT404';
  END IF;
  IF o.status <> 'accepted' OR o.captured_at IS NULL
     OR EXISTS (SELECT 1 FROM public.shop_handovers h WHERE h.order_id = o.id AND h.problem_at IS NOT NULL) THEN
    RETURN jsonb_build_object('can_cancel', false);
  END IF;
  v_until := public.shop_order_free_cancel_until(o.id);
  v_free := v_until IS NOT NULL AND now() < v_until;
  -- The free cancel's figures are exactly what shop_write_refund will write.
  SELECT * INTO a FROM public.shop_refund_amounts(o.id, 'buyer_cancelled');
  RETURN jsonb_build_object('can_cancel', true, 'free', v_free,
    'free_until', CASE WHEN v_until IS NULL OR NOT isfinite(v_until) THEN NULL ELSE v_until END,
    'paid_cents', o.total_cents,
    -- Helpr delivery (20261106194913): a late cancel gives back the delivery no Helpr picked up yet.
    'refund_cents', CASE WHEN v_free THEN a.refund_cents
                         WHEN o.fulfillment = 'helpr_delivers' AND public.shop_delivery_reserved_cents(o.id) = 0
                         THEN o.delivery_cents
                         -- SHO-321: the shop's own delivery fee, when no trip was made.
                         ELSE public.shop_untaken_delivery_cents(o.id) END,
    'kept_cents', CASE WHEN v_free THEN a.kept_cents + a.tax_kept_cents
                       WHEN o.fulfillment = 'helpr_delivers' AND public.shop_delivery_reserved_cents(o.id) = 0
                       THEN o.total_cents - o.delivery_cents
                       ELSE o.total_cents - public.shop_untaken_delivery_cents(o.id) END);
END;
$fn$;
REVOKE ALL ON FUNCTION public.shops_order_cancel_quote(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_order_cancel_quote(uuid) TO authenticated, service_role;
