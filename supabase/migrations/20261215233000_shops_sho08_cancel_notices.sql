-- Shops deep audit 12-03, medium/low lane ml-sho-08: cancel and refund notices.
--
--   1. shops_buyer_cancel_order RESTATED from its newest CREATE (20261118055756_shops_cancel_notices_refund_words):
--      SHO-311: no ban refusal (a restricted buyer still gets the refund the shop's own rule owes; as preorders).
--      SHO-309: a late cancel of a Helpr delivery no Helpr picked up says the delivery money is coming back (never
--               "nothing is refunded") and returns delivery_refund_cents. The money itself is unchanged: the existing
--               trigger writes that refund and the cron sends it, as before.
--      SHO-314: the buyer's refund notice names "a small card processing cost" (no "and the sales tax on it").
--      SHO-318: the shop's notices say the stock went back (free) and that it need not hand the order over (late).
--   2. shop_record_hand_refund RESTATED from 20261208005306: SHO-310, the buyer is told about a refund made by hand.
--   3. shop_give_strike RESTATED from 20261206202741: SHO-315, "paused" (not "closes"/"closed") and when a strike ends.
--   4. trg_email_shop_order_notice RESTATED from 20261206171832: SHO-306, the shop's cancel, late-cancel, no-show,
--      refund and preorder-cancel notices are emailed too (a maker with push off kept baking a cancelled order). The
--      buyer branch is unchanged (its refund-words clause already mails the buyer's own refund confirmation).
--
-- MONEY: no amount, fee, refund or payout rule changes (notice words, one returned field, one buyer notice).
--   needs lh-money-escrow review (money functions restated).
-- AUTHZ: SHO-311 lets a banned or auto-suspended buyer cancel their own order under its refund rule (needs
--   lh-authz-rls review); every grant restated unchanged.
-- REPLAY-SAFE: CREATE OR REPLACE; DROP TRIGGER IF EXISTS before CREATE TRIGGER.
-- Proof: src/test/pglite/shopsSho08CancelNotices.pglite.mjs (applied 3x; NEW_MIGRATION=skip is red).

-- 1.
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
  v_delivery_back integer := 0;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  -- CHANGED (SHO-311): no ban refusal. Cancelling only lets the buyer's own money go under the shop's own rule (as
  -- shops_cancel_preorder, 20261112220952), so a restricted buyer still gets the refund the policy owes them.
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
      format('The buyer cancelled the order for %s inside your refund time. Do not make it; the items went back into your stock.', to_char(o.ready_date, 'FMMonth FMDD')),
      '/shops/dashboard', o.buyer_id);
    PERFORM public.declutter_notify(o.buyer_id, 'payment', 'Order cancelled',
      -- CHANGED (SHO-314): one name for the kept money, as the app says it ("a small card processing cost"); "and the
      -- sales tax on it" read as if the order's sales tax were kept.
      format('$%s is on its way back to your card. A small card processing cost isn''t refunded. Card refunds usually show up in 5 to 10 business days.',
             to_char(r.refund_cents / 100.0, 'FM999999990.00')),
      '/shops/orders', o.seller_id);
    RETURN jsonb_build_object('result', 'cancelled_free', 'order_id', o.id, 'refund_id', r.id, 'refund_cents', r.refund_cents);
  END IF;
  -- NEW (SHO-309): a Helpr delivery no Helpr has picked up yet comes back on a late cancel (the trigger writes it, the
  -- cron sends it): the same test shops_order_cancel_quote uses, read before the order leaves 'accepted'.
  IF o.fulfillment = 'helpr_delivers' AND public.shop_delivery_reserved_cents(o.id) = 0 THEN
    v_delivery_back := COALESCE(o.delivery_cents, 0);
  END IF;
  UPDATE public.shop_orders SET status = 'cancelled', close_reason = 'buyer_cancelled_late', closed_at = now()
   WHERE id = o.id AND status = 'accepted';
  v_owed := public.shop_owe_shop(o.id);
  PERFORM public.declutter_notify(o.seller_id, 'payment', 'Order cancelled late',
    -- CHANGED (SHO-318): says the order need not be handed over.
    format('The buyer cancelled the order for %s after your refund time, so you are paid for it ($%s). You don''t need to hand it over.',
           to_char(o.ready_date, 'FMMonth FMDD'), to_char(v_owed / 100.0, 'FM999999990.00')),
    '/shops/dashboard', o.buyer_id);
  -- CHANGED (SHO-309): never "nothing is refunded" while the delivery money is coming back.
  PERFORM public.declutter_notify(o.buyer_id, 'info', 'Order cancelled',
    CASE WHEN v_delivery_back > 0
      THEN format('You cancelled after the shop''s cancel-for-a-refund time, so the shop is paid for the order. The $%s for the delivery is coming back to your card.',
                  to_char(v_delivery_back / 100.0, 'FM999999990.00'))
      ELSE 'You cancelled after the shop''s cancel-for-a-refund time, so nothing is refunded and the shop is paid.' END,
    '/shops/orders', o.seller_id);
  RETURN jsonb_build_object('result', 'cancelled_late', 'order_id', o.id, 'refund_id', NULL, 'refund_cents', 0,
                            'delivery_refund_cents', v_delivery_back);
END;
$function$;
REVOKE ALL ON FUNCTION public.shops_buyer_cancel_order(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_buyer_cancel_order(uuid, text) TO authenticated, service_role;

-- 2.
CREATE OR REPLACE FUNCTION public.shop_record_hand_refund(p_payment_intent_id text, p_stripe_refund_id text,
  p_amount_cents integer, p_livemode boolean, p_how text, p_admin uuid, p_note text)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  o public.shop_orders;
  r public.shop_refunds;
  p public.shop_payouts;
  v_prior public.shop_hand_refunds;
  v_covered bigint;
  v_outcome text;
  v_full boolean;
BEGIN
  IF p_payment_intent_id IS NULL OR p_payment_intent_id !~ '^pi_'
     OR p_stripe_refund_id IS NULL OR p_stripe_refund_id !~ '^(re|pyr)_[A-Za-z0-9]+$'
     OR p_amount_cents IS NULL OR p_amount_cents <= 0 OR p_how IS NULL OR p_how NOT IN ('webhook', 'admin') THEN
    RAISE EXCEPTION 'invalid_hand_refund' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO v_prior FROM public.shop_hand_refunds h WHERE h.stripe_refund_id = p_stripe_refund_id;
  IF FOUND THEN
    RETURN CASE WHEN v_prior.stripe_payment_intent_id = p_payment_intent_id THEN 'already' ELSE 'recorded_other_order' END;
  END IF;
  -- The order row lock first (every Shops money path takes it).
  -- 11-07: an order paid in two charges is found by the rest's PaymentIntent too, so a refund made by hand there is
  -- recorded and holds the order exactly like one on the deposit (option B: such refunds are only ever made by hand).
  SELECT * INTO o FROM public.shop_orders
   WHERE stripe_payment_intent_id = p_payment_intent_id
      OR (balance_payment_intent_id = p_payment_intent_id AND payment_plan = 'deposit_50')
   ORDER BY (stripe_payment_intent_id = p_payment_intent_id) DESC LIMIT 1 FOR UPDATE;
  IF NOT FOUND THEN
    RETURN 'not_shops';
  END IF;
  SELECT * INTO r FROM public.shop_refunds WHERE order_id = o.id FOR UPDATE;
  IF r.id IS NOT NULL AND r.stripe_refund_id = p_stripe_refund_id THEN
    RETURN 'already';
  END IF;
  v_covered := p_amount_cents + COALESCE((SELECT sum(h.amount_cents) FROM public.shop_hand_refunds h
                                           WHERE h.order_id = o.id AND h.failed_at IS NULL), 0);
  -- CHANGED (SHO-448): full is judged against the whole charge, the setup fee included when it carried one.
  v_full := v_covered >= o.total_cents + (CASE WHEN o.setup_fee_state IN ('claimed', 'put_back') THEN COALESCE(o.setup_fee_cents, 0) ELSE 0 END);
  IF o.captured_at IS NULL THEN
    v_outcome := 'recorded_not_charged';
  ELSIF r.id IS NOT NULL THEN
    v_outcome := CASE WHEN r.status = 'succeeded' THEN 'recorded_row_already_settled' ELSE 'recorded_refund_held' END;
  ELSE
    SELECT * INTO p FROM public.shop_payouts WHERE order_id = o.id FOR UPDATE;
    v_outcome := CASE WHEN p.id IS NOT NULL AND p.status IN ('succeeded', 'settled_by_hand') THEN 'recorded_after_payout'
                      WHEN v_full THEN 'closed_refunded' ELSE 'closed_partially_refunded' END;
  END IF;
  INSERT INTO public.shop_hand_refunds (stripe_refund_id, stripe_payment_intent_id, order_id, shop_refund_id, amount_cents,
                                        livemode, recorded_how, recorded_by, outcome, note)
  VALUES (p_stripe_refund_id, p_payment_intent_id, o.id, r.id, p_amount_cents, p_livemode, p_how, p_admin, v_outcome,
          NULLIF(btrim(COALESCE(p_note, '')), ''));
  -- Rule A: the whole order is held (its unsent app refund and its unsent payout).
  PERFORM public.shop_hold_order_for_hand_refund(o.id,
    format('refunded_by_hand: %s ($%s) was refunded in Stripe; decide this row by hand',
           p_stripe_refund_id, to_char(p_amount_cents / 100.0, 'FM999999990.00')));
  IF r.id IS NOT NULL OR v_outcome = 'recorded_not_charged' THEN
    RETURN v_outcome;
  END IF;
  -- No app refund: the order closes (whatever it was), and the shop is not paid by any clock.
  IF o.status = 'accepted' THEN
    PERFORM public.shop_return_stock(o.id);
    DELETE FROM public.shop_cottage_sales WHERE source_ref = o.id;
  END IF;
  IF o.status IN ('accepted', 'handed_over', 'cancelled', 'partially_refunded') THEN
    UPDATE public.shop_orders
       SET status = CASE WHEN v_full THEN 'refunded' ELSE 'partially_refunded' END,
           close_reason = 'refunded_by_hand', closed_at = COALESCE(closed_at, now())
     WHERE id = o.id;
  END IF;
  IF v_outcome <> 'recorded_after_payout' THEN
    PERFORM public.declutter_notify(o.seller_id, 'warning', 'Order refunded',
      format('Louisiana Helpr refunded the order for %s to the buyer, so it is not paid out for now. Louisiana Helpr will tell you what happens next.',
             to_char(o.ready_date, 'FMMonth FMDD')),
      '/shops/dashboard', o.buyer_id);
  END IF;
  -- NEW (SHO-310): the buyer is told too (their card flipped to "Refunded by Louisiana Helpr" with no word).
  IF v_outcome IN ('closed_refunded', 'closed_partially_refunded') AND o.buyer_id IS NOT NULL THEN
    PERFORM public.declutter_notify(o.buyer_id, 'payment', 'Order refunded',
      format('Louisiana Helpr refunded $%s of your order from %s. Card refunds usually show up in 5 to 10 business days.',
             to_char(p_amount_cents / 100.0, 'FM999999990.00'),
             COALESCE((SELECT sh.name FROM public.shops sh WHERE sh.id = o.shop_id), 'the shop')),
      '/shops/orders', o.seller_id);
  END IF;
  RETURN v_outcome;
END;
$fn$;
REVOKE ALL ON FUNCTION public.shop_record_hand_refund(text, text, integer, boolean, text, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.shop_record_hand_refund(text, text, integer, boolean, text, uuid, text) TO service_role;

-- 3.
CREATE OR REPLACE FUNCTION public.shop_give_strike(p_user uuid, p_side text, p_reason text, p_order uuid)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_id uuid;
  v_count integer;
  -- NEW (SHO-418): what the strike is for, in the words ShopMyStrikes shows (src/lib/shops/strikes.ts REASON_WORDS).
  v_why text := CASE p_reason
    WHEN 'buyer_cancelled_late' THEN 'you cancelled an order too late'
    WHEN 'buyer_no_show' THEN 'you didn''t pick up an order'
    WHEN 'shop_cancelled' THEN 'your shop cancelled an accepted order'
    WHEN 'no_ready_photo' THEN 'your shop didn''t send the ready photo in time'
    WHEN 'problem_shop_fault' THEN 'a problem with an order was your shop''s fault'
    WHEN 'admin_strike' THEN 'given by Louisiana Helpr support'
    ELSE 'a Shops order problem' END;
BEGIN
  IF p_user IS NULL THEN
    RETURN NULL;
  END IF;
  -- NEW (SHO-455): one active strike per member per order, whatever the reason.
  IF p_order IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.shop_strikes k
     WHERE k.order_id = p_order AND k.user_id = p_user
       AND k.removed_at IS NULL AND k.expires_at > now()) THEN
    RETURN NULL;
  END IF;
  INSERT INTO public.shop_strikes (user_id, offender_side, reason, order_id, expires_at, is_seed)
  VALUES (p_user, p_side, p_reason, p_order, now() + interval '1 year',
          COALESCE((SELECT o.is_seed FROM public.shop_orders o WHERE o.id = p_order), false))
  ON CONFLICT (order_id, user_id, reason) WHERE order_id IS NOT NULL DO NOTHING
  RETURNING id INTO v_id;
  IF v_id IS NOT NULL THEN
    v_count := public.shop_active_strike_count(p_user);
    -- S046 (Shops audit 11-12): never "4 of 3". Under the limit, the count toward it; at or past it, the count and that
    -- Shops opens again once enough of them end (ShopMyStrikes names the day).
    PERFORM public.declutter_notify(p_user, 'warning', 'Shops strike',
      CASE WHEN v_count < 3
        -- CHANGED (SHO-315): one word for it everywhere ("paused", as ShopMyStrikes, the cancel dialog and the refusal).
        THEN format('You got a Shops strike (%s of 3): %s. Each strike ends a year after it''s given. With 3 at once, Shops is paused for you until one ends.', v_count, v_why)
        ELSE format('You got a Shops strike: %s. You now have %s, so Shops is paused for you until you are back under 3. Each strike ends a year after it''s given.', v_why, v_count)
      END
        || ' If this is wrong, contact Louisiana Helpr support.',
      -- CHANGED (SHO-418): the page that lists the strike. A shop's strikes show on its dashboard; a buyer's on My orders.
      CASE WHEN p_side = 'shop' THEN '/shops/dashboard' ELSE '/shops/orders' END);
  END IF;
  RETURN v_id;
END;
$fn$;
REVOKE ALL ON FUNCTION public.shop_give_strike(uuid, text, text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.shop_give_strike(uuid, text, text, uuid) TO service_role;

-- 4.
DROP TRIGGER IF EXISTS trg_email_shop_order_notice ON public.notifications;
CREATE TRIGGER trg_email_shop_order_notice
  AFTER INSERT ON public.notifications
  FOR EACH ROW
  WHEN (NEW.type = 'shops_orders' AND (
        (NEW.title IN ('New order', 'Payment sent', 'Order cancelled', 'Order cancelled late', 'No-show recorded',
                       'Order refunded', 'Preorder cancelled')
         AND NEW.link LIKE '/shops/dashboard%')
     OR (NEW.title IN ('Order accepted', 'Your order is ready', 'Order refunded', 'Order cancelled by the shop',
                       'Your download is ready')
         AND NEW.link LIKE '/shops/orders%')
     OR (NEW.link LIKE '/shops/orders%'
         AND (NEW.message ILIKE '%refund%' OR NEW.message ILIKE '%back to your card%' OR NEW.message ILIKE '%coming back%'))))
  EXECUTE FUNCTION public.email_shop_order_notice();
