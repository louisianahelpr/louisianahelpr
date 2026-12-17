-- Shops deep audit 12-03, lane ml-sho-04 (12-16): cancel and refund words, and who is told.
--   shops_buyer_cancel_order  RESTATED from 20261118055756 (newest CREATE). CHANGED, each marked:
--     SHO-311 a restricted buyer can still cancel for the refund the shop's policy owes (no account_restricted;
--             shops_cancel_preorder already skips it on purpose).
--     SHO-314 the buyer's free-cancel notice says "a small card processing cost isn't refunded" (no tax clause).
--     SHO-318 the shop's notices say the items went back into stock / it doesn't need to hand the order over.
--     SHO-309 a late cancel that gives a Helpr delivery back says so, and returns delivery_refund_cents.
--   shop_give_strike          RESTATED from 20261206202741 (newest CREATE). SHO-315: "paused", what stops, and that
--                             each strike ends a year after it's given.
--   shop_record_hand_refund   RESTATED from 20261208005306 (newest CREATE). SHO-310: the buyer is told about a
--                             refund made by hand in Stripe.
--   trg_email_shop_order_notice RESTATED from 20261206171832 (newest). SHO-306: the shop's cancel and refund notices
--                             are emailed. It also carries SHO-235's lists (fix/audit-ml-1215-sho-06,
--                             20261216120000) so whichever lands last keeps both.
-- MONEY: no amount changes; SHO-311 lets a restricted buyer reach the same refund any buyer gets. AUTHZ: SHO-311
-- drops a ban check on the buyer's own order (the buyer_id check stays). REPLAY-SAFE: CREATE OR REPLACE, grants
-- restated, DROP TRIGGER IF EXISTS before CREATE TRIGGER.
-- Guard: src/test/shopsMlSho04Sql.test.ts.

-- 1. SHO-309 SHO-311 SHO-314 SHO-318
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
  -- CHANGED (SHO-311): no account_restricted refusal. Cancelling only lets the buyer's own money go under the shop's
  -- policy (as shops_cancel_preorder, 20261112220952), so a restricted buyer still gets the refund they are owed.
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
      '/shops/dashboard', o.buyer_id);
    PERFORM public.declutter_notify(o.buyer_id, 'payment', 'Order cancelled',
      -- CHANGED (SHO-314): the buyer's one name for the kept money, "a small card processing cost" (the dialog's
      -- words); the tax clause read as if the order's sales tax were kept.
      format('$%s is on its way back to your card. A small card processing cost isn''t refunded. Card refunds usually show up in 5 to 10 business days.',
             to_char(r.refund_cents / 100.0, 'FM999999990.00')),
      '/shops/orders', o.seller_id);
    RETURN jsonb_build_object('result', 'cancelled_free', 'order_id', o.id, 'refund_id', r.id, 'refund_cents', r.refund_cents);
  END IF;
  UPDATE public.shop_orders SET status = 'cancelled', close_reason = 'buyer_cancelled_late', closed_at = now()
   WHERE id = o.id AND status = 'accepted';
  v_owed := public.shop_owe_shop(o.id);
  -- NEW (SHO-309): a Helpr delivery nobody picked up yet goes back on its own (trg_shop_orders_close_helpr_task wrote
  -- the row during the UPDATE above), so the buyer's words and the answer say so instead of "nothing is refunded".
  SELECT COALESCE(d.refund_cents, 0) INTO v_delivery FROM public.shop_delivery_refunds d WHERE d.order_id = o.id;
  v_delivery := COALESCE(v_delivery, 0);
  PERFORM public.declutter_notify(o.seller_id, 'payment', 'Order cancelled late',
    -- CHANGED (SHO-318): says the shop doesn't hand it over.
    format('The buyer cancelled the order for %s after your refund time, so you are paid for it ($%s). You don''t need to hand it over.',
           to_char(o.ready_date, 'FMMonth FMDD'), to_char(v_owed / 100.0, 'FM999999990.00')),
    '/shops/dashboard', o.buyer_id);
  PERFORM public.declutter_notify(o.buyer_id, 'info', 'Order cancelled',
    -- CHANGED (SHO-309): with a delivery refund the order is not refunded, but the delivery money is.
    CASE WHEN v_delivery > 0
      THEN 'You cancelled after the shop''s cancel-for-a-refund time, so the order isn''t refunded and the shop is paid for it. Your delivery money is coming back separately.'
      ELSE 'You cancelled after the shop''s cancel-for-a-refund time, so nothing is refunded and the shop is paid.' END,
    '/shops/orders', o.seller_id);
  RETURN jsonb_build_object('result', 'cancelled_late', 'order_id', o.id, 'refund_id', NULL, 'refund_cents', 0,
                            'delivery_refund_cents', v_delivery);
END;
$function$
;
REVOKE ALL ON FUNCTION public.shops_buyer_cancel_order(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_buyer_cancel_order(uuid, text) TO authenticated, service_role;

-- 2. SHO-315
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
        -- CHANGED (SHO-315): one wording everywhere: "paused", and what stops (selling and buying in Shops).
        THEN format('You got a Shops strike (%s of 3): %s. Each strike ends a year after it''s given. With 3 at once, Shops is paused for you: you can''t sell or buy in Shops until one ends.', v_count, v_why)
        ELSE format('You got a Shops strike: %s. You now have %s, so Shops is paused for you: you can''t sell or buy in Shops until you are back under 3. Each strike ends a year after it''s given.', v_why, v_count)
      END
        || ' If this is wrong, contact Louisiana Helpr support.',
      -- CHANGED (SHO-418): the page that lists the strike. A shop's strikes show on its dashboard; a buyer's on My orders.
      CASE WHEN p_side = 'shop' THEN '/shops/dashboard' ELSE '/shops/orders' END);
  END IF;
  RETURN v_id;
END;
$fn$
;
REVOKE ALL ON FUNCTION public.shop_give_strike(uuid, text, text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.shop_give_strike(uuid, text, text, uuid) TO service_role;

-- 3. SHO-310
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
  -- NEW (SHO-310): the buyer is told too, with the amount and when it shows up (emailed by the /shops/orders refund rule).
  IF v_outcome IN ('closed_refunded', 'closed_partially_refunded') THEN
    PERFORM public.declutter_notify(o.buyer_id, 'payment', 'Order refunded',
      format('Louisiana Helpr refunded $%s of your order from %s. Card refunds usually show up in 5 to 10 business days.',
             to_char(p_amount_cents / 100.0, 'FM999999990.00'),
             COALESCE((SELECT s.name FROM public.shops s WHERE s.id = o.shop_id), 'the shop')),
      '/shops/orders', o.seller_id);
  END IF;
  RETURN v_outcome;
END;
$fn$
;
REVOKE ALL ON FUNCTION public.shop_record_hand_refund(text, text, integer, boolean, text, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.shop_record_hand_refund(text, text, integer, boolean, text, uuid, text) TO service_role;

-- 4. SHO-306
DROP TRIGGER IF EXISTS trg_email_shop_order_notice ON public.notifications;
CREATE TRIGGER trg_email_shop_order_notice
  AFTER INSERT ON public.notifications
  FOR EACH ROW
  WHEN (NEW.type = 'shops_orders' AND (
        (NEW.title IN ('New order', 'Payment sent') AND NEW.link LIKE '/shops/dashboard%')
     OR (NEW.title IN ('Order accepted', 'Your order is ready', 'Order refunded', 'Order cancelled by the shop',
                       'Your download is ready')
         AND NEW.link LIKE '/shops/orders%')
     -- SHO-235 (fix/audit-ml-1215-sho-06): the buyer hears by email that the order ended and the hold came off.
     OR (NEW.title IN ('Order declined', 'Order not answered', 'Order could not go through')
         AND NEW.link LIKE '/shops/orders%')
     -- SHO-235 + CHANGED (SHO-306): the shop hears by email that an order it may be making ended or was refunded.
     OR (NEW.title IN ('Order dropped', 'Order withdrawn', 'Order cancelled', 'Order cancelled late', 'No-show recorded',
                       'Order refunded', 'Preorder cancelled')
         AND NEW.link LIKE '/shops/dashboard%')
     OR (NEW.link LIKE '/shops/orders%'
         AND (NEW.message ILIKE '%refund%' OR NEW.message ILIKE '%back to your card%' OR NEW.message ILIKE '%coming back%'))))
  EXECUTE FUNCTION public.email_shop_order_notice();
