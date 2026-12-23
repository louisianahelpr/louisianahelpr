-- Round 4 gaps (SHO-301): a part refund is given once, and what is left after a part can go back too.
--
-- 1. The admin form makes a new request id each time it opens. After a dropped connection the admin reopened it and
--    pressed again: a second row, a second Stripe refund. Now a request for an amount already given on the order gets
--    that refund back, and a second refund of the same amount needs p_on_top_of. A different amount is a new refund.
--    The new argument has a default, so the shop-checkout that is live before this one keeps working.
-- 2. After a part, the whole refund tool refuses and a part had to be less than what was left, so the buyer could never
--    get the rest. Now the last part may be exactly what is left; it carries the fee and tax cents still not given, and
--    never more than what is left on the card. The first refund of a whole order still uses the whole refund tool.
--
-- Restated from 20261222200304_sho301_part_refunds.sql: shop_refund_part_amounts, shops_admin_refund_part_preview,
-- shops_admin_refund_part and shop_refund_not_after_part (its hint only).
-- rollback: restate the four from 20261222200304 and drop shops_admin_refund_part(uuid, integer, text, text, uuid, integer).

CREATE OR REPLACE FUNCTION public.shop_refund_part_amounts(p_order_id uuid, p_items_cents integer)
RETURNS TABLE (items_cents integer, premium_cents integer, tax_cents integer, refund_cents integer,
               items_left_cents integer, card_left_cents integer)
LANGUAGE sql
STABLE
SET search_path TO 'public', 'pg_temp'
AS $fn$
  WITH o AS (
    SELECT so.id, so.items_cents AS items, so.tax_cents AS tax,
           so.premium_cents - CASE WHEN so.fulfillment = 'shop_delivers'
             THEN greatest(so.premium_cents - (round(so.items_cents * 0.05)::integer + 70), 0) ELSE 0 END AS fee,
           so.total_cents - COALESCE(so.gift_cents, 0)
             - COALESCE((SELECT sum(d.refund_cents - d.gift_refund_cents) FROM public.shop_delivery_refunds d WHERE d.order_id = so.id), 0)
             - COALESCE((SELECT sum(h.amount_cents) FROM public.shop_hand_refunds h WHERE h.order_id = so.id AND h.failed_at IS NULL), 0) AS card,
           COALESCE((SELECT sum(t.items_cents) FROM public.shop_refund_parts t WHERE t.order_id = so.id), 0)::integer AS given_items,
           COALESCE((SELECT sum(t.refund_cents) FROM public.shop_refund_parts t WHERE t.order_id = so.id), 0)::integer AS given,
           COALESCE((SELECT sum(t.premium_cents) FROM public.shop_refund_parts t WHERE t.order_id = so.id), 0)::integer AS given_fee,
           COALESCE((SELECT sum(t.tax_cents) FROM public.shop_refund_parts t WHERE t.order_id = so.id), 0)::integer AS given_tax
      FROM public.shop_orders so WHERE so.id = p_order_id
  ), f AS (
    SELECT o.*, o.given_items > 0 AND p_items_cents = o.items - o.given_items AS rest FROM o
  ), g AS (
    SELECT f.*, CASE WHEN f.rest THEN greatest(f.fee - f.given_fee, 0)
                     ELSE round(p_items_cents::numeric * f.fee / f.items) END::integer AS fee_part FROM f
  ), t AS (
    SELECT g.*, CASE WHEN g.rest THEN greatest(g.tax - g.given_tax, 0)
                     ELSE round(g.tax::numeric * (p_items_cents + g.fee_part) / (g.items + g.fee)) END::integer AS tax_part FROM g
  )
  SELECT p_items_cents, t.fee_part, t.tax_part, p_items_cents + t.fee_part + t.tax_part,
         t.items - t.given_items, (t.card - t.given)::integer
    FROM t;
$fn$;
REVOKE ALL ON FUNCTION public.shop_refund_part_amounts(uuid, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.shop_refund_part_amounts(uuid, integer) TO service_role;

CREATE OR REPLACE FUNCTION public.shops_admin_refund_part_preview(p_order_id uuid, p_items_cents integer)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  o public.shop_orders;
  a record;
  v_block text;
  v_same integer;
  v_same_at timestamptz;
BEGIN
  IF v_uid IS NULL OR NOT public.has_role(v_uid, 'admin') THEN
    RAISE EXCEPTION 'admin_only' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO o FROM public.shop_orders WHERE id = p_order_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'order_not_found' USING ERRCODE = 'PT404';
  END IF;
  v_block := public.shop_refund_part_block(o);
  SELECT * INTO a FROM public.shop_refund_part_amounts(o.id, greatest(COALESCE(p_items_cents, 0), 0));
  IF v_block IS NULL AND COALESCE(p_items_cents, 0) > 0 AND (p_items_cents > a.items_left_cents
       OR (p_items_cents = a.items_left_cents AND a.items_left_cents = o.items_cents) OR a.refund_cents > a.card_left_cents) THEN
    v_block := 'part_refund_too_big';
  END IF;
  SELECT count(*)::integer, max(t.created_at) INTO v_same, v_same_at FROM public.shop_refund_parts t
   WHERE t.order_id = o.id AND t.items_cents = p_items_cents;
  RETURN jsonb_build_object('blocked', v_block, 'items_cents', a.items_cents, 'premium_cents', a.premium_cents,
    'tax_cents', a.tax_cents, 'refund_cents', a.refund_cents, 'items_left_cents', a.items_left_cents,
    'same_amount_count', v_same, 'same_amount_at', v_same_at);
END;
$fn$;
REVOKE ALL ON FUNCTION public.shops_admin_refund_part_preview(uuid, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_admin_refund_part_preview(uuid, integer) TO authenticated, service_role;

-- One function, not two: with the old five-argument one left in place PostgREST could not choose.
DROP FUNCTION IF EXISTS public.shops_admin_refund_part(uuid, integer, text, text, uuid);
CREATE OR REPLACE FUNCTION public.shops_admin_refund_part(p_order_id uuid, p_items_cents integer, p_reason text, p_note text,
  p_request_id uuid, p_on_top_of integer DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  o public.shop_orders;
  p public.shop_payouts;
  t public.shop_refund_parts;
  a record;
  v_note text := btrim(COALESCE(p_note, ''));
  v_block text;
  v_from text := 'payout';
  v_same integer;
  v_debt uuid;
  v_repeat boolean := false;
  v_netted integer := 0;   -- what this order's own unsent pay settles of the shop's share at once
BEGIN
  IF v_uid IS NULL OR NOT public.has_role(v_uid, 'admin') THEN
    RAISE EXCEPTION 'admin_only' USING ERRCODE = '42501';
  END IF;
  IF EXISTS (SELECT 1 FROM public.shop_orders x WHERE x.id = p_order_id AND v_uid IN (x.buyer_id, x.seller_id)) THEN
    RAISE EXCEPTION 'own_case' USING ERRCODE = '42501', HINT = 'Another admin must decide this.';
  END IF;
  IF char_length(v_note) NOT BETWEEN 1 AND 500 THEN
    RAISE EXCEPTION 'invalid_note' USING ERRCODE = '22023', HINT = 'Say why, in under 500 characters.';
  END IF;
  IF p_request_id IS NULL OR COALESCE(p_items_cents, 0) <= 0
     OR p_reason IS NULL OR p_reason NOT IN ('damaged', 'missing', 'not_as_described', 'late', 'other') THEN
    RAISE EXCEPTION 'invalid_refund' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO o FROM public.shop_orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'order_not_found' USING ERRCODE = 'PT404';
  END IF;
  -- The same press twice (a double tap, a retry after a lost answer) is one refund.
  SELECT * INTO t FROM public.shop_refund_parts WHERE request_id = p_request_id;
  IF FOUND THEN
    IF t.order_id <> o.id OR t.items_cents <> p_items_cents THEN
      RAISE EXCEPTION 'invalid_refund' USING ERRCODE = '22023';
    END IF;
  ELSE
    -- The form makes a new request id each time it opens, so a refund whose answer was lost comes back as a new request
    -- for the same amount. It is answered with the refund already given, unless the admin was shown that refund and said
    -- this is one more on top of it (p_on_top_of = how many of this amount they were shown).
    SELECT count(*)::integer INTO v_same FROM public.shop_refund_parts x WHERE x.order_id = o.id AND x.items_cents = p_items_cents;
    IF v_same > 0 AND p_on_top_of IS DISTINCT FROM v_same THEN
      v_repeat := true;
      SELECT * INTO t FROM public.shop_refund_parts x WHERE x.order_id = o.id AND x.items_cents = p_items_cents
       ORDER BY x.created_at DESC, x.id DESC LIMIT 1;
    END IF;
  END IF;
  -- A part refund that never finished is not sent again once somebody refunded this order by hand in Stripe: that may
  -- have been the same money. A person decides.
  IF t.id IS NOT NULL AND t.status <> 'succeeded' AND public.shop_order_unaccounted_hand_refund(o.id) THEN
    RAISE EXCEPTION 'part_refund_decide_by_hand' USING ERRCODE = '23514';
  END IF;
  IF t.id IS NULL THEN
    v_block := public.shop_refund_part_block(o);
    IF v_block IS NOT NULL THEN
      RAISE EXCEPTION USING MESSAGE = v_block, ERRCODE = '23514';
    END IF;
    SELECT * INTO a FROM public.shop_refund_part_amounts(o.id, p_items_cents);
    -- After an earlier part, all that is left of the item price may go back too (the whole refund tool refuses then).
    IF p_items_cents > a.items_left_cents
       OR (p_items_cents = a.items_left_cents AND a.items_left_cents = o.items_cents) OR a.refund_cents > a.card_left_cents THEN
      RAISE EXCEPTION 'part_refund_too_big' USING ERRCODE = '23514',
        HINT = 'It can''t be more than what is left. For the whole order, use the full refund.';
    END IF;
    IF o.status = 'handed_over' THEN
      SELECT * INTO p FROM public.shop_payouts WHERE order_id = o.id FOR UPDATE;
      -- Pay that nobody has tried to send, and that is not due this moment, is made smaller. Any other pay may already
      -- be on its way to Stripe, so the shop's share comes out of its next pay instead.
      IF p.id IS NOT NULL AND p.status IN ('pending', 'held_for_review') AND p.attempts = 0 AND NOT p.send_tried
         AND p.stripe_transfer_id IS NULL AND (p.status = 'held_for_review' OR p.next_attempt_at > now())
         AND NOT EXISTS (SELECT 1 FROM public.payout_send_marks m WHERE m.payout_kind = 'shop' AND m.payout_id = p.id) THEN
        IF p.amount_cents > p_items_cents THEN
          UPDATE public.shop_payouts SET items_cents = items_cents - p_items_cents, amount_cents = amount_cents - p_items_cents
           WHERE id = p.id;
        ELSE
          -- The part takes all of this pay (a pay row is never 0 of items): the pay settles what it can of the shop's
          -- share, nothing is sent, and only what is left over comes out of the next pay.
          v_from := 'next_pay';
          v_netted := p.amount_cents;
        END IF;
      ELSE
        v_from := 'next_pay';
      END IF;
    ELSIF o.items_cents + (CASE WHEN o.fulfillment = 'shop_delivers' THEN o.delivery_cents ELSE 0 END)
          - public.shop_refund_parts_items_cents(o.id) - p_items_cents <= 0 THEN
      -- A put-back order whose rest goes back: the shop's share is booked first, so the pay made below settles it.
      v_from := 'next_pay';
    END IF;
    INSERT INTO public.shop_refund_parts (order_id, request_id, stripe_payment_intent_id, reason, note, items_cents,
                                          premium_cents, tax_cents, refund_cents, shop_share_from, given_by)
    VALUES (o.id, p_request_id, o.stripe_payment_intent_id, p_reason, v_note, a.items_cents,
            a.premium_cents, a.tax_cents, a.refund_cents, v_from, v_uid)
    RETURNING * INTO t;
    IF v_from = 'next_pay' THEN
      INSERT INTO public.declutter_seller_fee_debts (seller_id, source_kind, source_ref, amount_cents, remaining_cents)
      VALUES (o.seller_id, 'shop_part_refund', t.id, t.items_cents, t.items_cents - v_netted)
      RETURNING id INTO v_debt;
      IF v_netted > 0 THEN
        INSERT INTO public.declutter_fee_debt_deductions (debt_id, payout_ref, deducted_cents)
        VALUES (v_debt, 'shop_order_' || o.id::text, v_netted);
        UPDATE public.shop_payouts SET debt_cents = debt_cents + v_netted, amount_cents = 0, status = 'nothing_due' WHERE id = p.id;
      END IF;
    END IF;
    -- A reported problem or a missed pickup is decided by the part refund: the order finishes and the shop is paid the rest.
    IF o.status = 'accepted' THEN
      PERFORM public.shop_complete_handover(o.id, 'admin');
    END IF;
    INSERT INTO public.admin_audit_log (admin_id, action, target_type, target_id, details)
    VALUES (v_uid, 'shops_admin_refund_part', 'shop_order', o.id::text,
            jsonb_build_object('note', v_note, 'reason', p_reason, 'items_cents', t.items_cents, 'refund_cents', t.refund_cents,
                               'part_id', t.id, 'shop_share_from', v_from));
    PERFORM public.declutter_notify(o.buyer_id, 'payment', 'Part of your order refunded',
      format('%s: you get $%s back for part of your order of %s. Card refunds usually show up in 5 to 10 business days.',
             public.shop_order_shop_words(o.id), to_char(t.refund_cents / 100.0, 'FM999999990.00'),
             public.shop_order_item_words(o.id)),
      '/shops/orders?order=' || o.id::text, o.seller_id);
    PERFORM public.declutter_notify(o.seller_id, 'payment', 'Part of an order refunded',
      CASE WHEN v_from = 'payout' OR v_netted = t.items_cents OR o.status = 'accepted'
           THEN format('Louisiana Helpr gave the buyer part of the price back for %s. Your pay for this order is $%s less.',
                       public.shop_order_item_words(o.id), to_char(t.items_cents / 100.0, 'FM999999990.00'))
           ELSE format('Louisiana Helpr gave the buyer part of the price back for %s. $%s comes out of your next pay.',
                       public.shop_order_item_words(o.id), to_char(t.items_cents / 100.0, 'FM999999990.00')) END,
      '/shops/dashboard?order=' || o.id::text, o.buyer_id);
  END IF;
  RETURN jsonb_build_object('refund_id', t.id, 'order_id', o.id, 'buyer_id', o.buyer_id, 'seller_id', o.seller_id,
    'payment_intent_id', t.stripe_payment_intent_id, 'refund_cents', t.refund_cents, 'livemode', o.payment_livemode,
    'checkout_session_id', o.stripe_checkout_session_id, 'attempts', t.attempts, 'status', t.status,
    'items_cents', t.items_cents, 'shop_share_from', t.shop_share_from,
    'repeat', v_repeat);
END;
$fn$;
REVOKE ALL ON FUNCTION public.shops_admin_refund_part(uuid, integer, text, text, uuid, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_admin_refund_part(uuid, integer, text, text, uuid, integer) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.shop_refund_not_after_part()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
BEGIN
  IF EXISTS (SELECT 1 FROM public.shop_refund_parts t WHERE t.order_id = NEW.order_id) THEN
    RAISE EXCEPTION 'part_already_refunded' USING ERRCODE = '23514',
      HINT = 'Part of this order was already refunded. Refund what is left with a part refund instead.';
  END IF;
  RETURN NEW;
END;
$fn$;
REVOKE ALL ON FUNCTION public.shop_refund_not_after_part() FROM PUBLIC, anon, authenticated;
