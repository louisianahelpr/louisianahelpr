-- SHO-485 (Shops deep audit 12-03, lane sho-07 12-16): with a gift card on a Shops order, "your card was charged $X"
-- overstated the card charge. Since Q2105 step 2, total_cents includes gift_cents (shop_mark_order_held: total_cents =
-- amount_total + gift_cents - fee), so the card paid total + setup fee - gift, and nothing when the gift covered it.
-- Latent today (shop-checkout refuses gift cards while SHOP_GIFT_CARDS is off), and in the way of turning it on.
--
-- shop_order_captured RESTATED from 20261206193851_shops_capture_falls_back_to_pickup.sql (newest CREATE); only the
-- buyer's 'Order accepted' and 'Your download is ready' words change (lines marked CHANGED (SHO-485)). With no gift
-- (every order today) the words are exactly as before. Amounts, capture, fees and payouts are untouched.
-- MONEY: none (notice words only). AUTHZ: none new; grants restated. REPLAY-SAFE: CREATE OR REPLACE.
-- Proof: src/test/pglite/shopsGiftCapturedWords.pglite.mjs (NEW_MIGRATION=skip is red).

CREATE OR REPLACE FUNCTION public.shop_order_captured(p_order_id uuid, p_card_fee_cents integer)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  o public.shop_orders;
  v_home_food integer;
  v_fee integer;
  v_paid integer;
  v_task_err text; -- CHANGED (SHO-257)
  v_gift integer; -- CHANGED (SHO-485)
  v_card integer; -- CHANGED (SHO-485)
  v_fee_words text; -- CHANGED (SHO-485)
BEGIN
  SELECT * INTO o FROM public.shop_orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'order_not_found' USING ERRCODE = 'PT404';
  END IF;
  IF o.captured_at IS NOT NULL THEN
    RETURN jsonb_build_object('result', 'already_captured', 'order_id', o.id);
  END IF;
  IF o.status <> 'accepted' THEN
    RAISE EXCEPTION 'order_not_accepted' USING ERRCODE = '55000';
  END IF;
  -- H4-fee: what the card paid on top of the sale (0 unless this order holds the account's fee).
  v_fee := CASE WHEN o.setup_fee_state = 'claimed' THEN o.setup_fee_cents ELSE 0 END;
  v_paid := CASE WHEN o.payment_plan = 'deposit_50' THEN o.total_cents - COALESCE(o.balance_cents, 0) ELSE o.total_cents END;
  -- CHANGED (SHO-485): total_cents includes what the buyer's gift balance paid (shop_mark_order_held: total_cents =
  -- amount_total + gift_cents - fee), so the card paid total + setup fee - gift. The words say what each one paid.
  v_gift := GREATEST(COALESCE(o.gift_cents, 0), 0);
  v_card := GREATEST(o.total_cents + v_fee - v_gift, 0);
  v_fee_words := CASE WHEN v_fee > 0
    THEN format(', including the one-time $%s account setup fee (charged once per account)', to_char(v_fee / 100.0, 'FM999990.00'))
    ELSE '' END;
  UPDATE public.shop_orders
     SET captured_at = now(), capture_last_error = NULL,
         -- CHANGED (S053): Stripe's fee is on the whole charge (the sale part it carries + the buyer's one-time setup
         -- fee). Only the sale part's share is recorded, so a refund that keeps the card fee, or a shop that cancels,
         -- never pays Stripe's fee on Helpr's own setup fee: fee x paid / (paid + setup fee), rounded, at most paid.
         -- paid is the sale part of THIS charge: the whole total, or a deposit order's deposit (total - balance; the
         -- balance is its own charge with its own fee, balance_card_fee_cents). No setup fee: the fee as read.
         card_fee_cents = least(v_paid, round(
           COALESCE(p_card_fee_cents, public.declutter_card_fee_estimate(v_paid + v_fee))::numeric
           * v_paid / NULLIF(v_paid + v_fee, 0))::integer)
   WHERE id = o.id;
  -- L8: the app counts its own home-food sales (once per order: source_ref UNIQUE).
  SELECT COALESCE(sum(line_cents), 0)::integer INTO v_home_food FROM public.shop_order_lines
   WHERE order_id = o.id AND kind = 'home_food';
  IF v_home_food > 0 THEN
    INSERT INTO public.shop_cottage_sales (owner_id, source_ref, amount_cents, is_seed)
    VALUES (o.seller_id, o.id, v_home_food, o.is_seed)
    ON CONFLICT (source_ref) DO NOTHING;
  END IF;
  -- CHANGED (digital): a download is ready the moment it is paid; the buyer is told so, and the shop is told of the
  -- sale (shop_digital_mark_paid already sent nothing: the charge is what makes it a sale).
  IF o.is_digital THEN
    PERFORM public.declutter_notify(o.buyer_id, 'payment', 'Your download is ready',
      -- CHANGED (SHO-485): a gift balance that paid part or all of it is named.
      CASE WHEN v_gift = 0 THEN
        format('You paid $%s%s. Open Shops > Orders and tap Download. It stays there for as long as you have an account.',
               to_char((o.total_cents + v_fee) / 100.0, 'FM999999990.00'), v_fee_words)
      WHEN v_card = 0 THEN
        format('Your gift balance paid all $%s. Open Shops > Orders and tap Download. It stays there for as long as you have an account.',
               to_char((o.total_cents + v_fee) / 100.0, 'FM999999990.00'))
      ELSE
        format('$%s came from your gift balance and $%s was charged to your card%s. Open Shops > Orders and tap Download. It stays there for as long as you have an account.',
               to_char(v_gift / 100.0, 'FM999999990.00'), to_char(v_card / 100.0, 'FM999999990.00'), v_fee_words)
      END,
      '/shops/orders', o.seller_id);
    -- The email (lead default) rides on this notifications row: trg_email_shop_download_ready (below) mails it after
    -- the row passes notifications_seed_boundary, so a seed or test subject never emails a real person.
    PERFORM public.declutter_notify(o.seller_id, 'payment', 'You sold a download',
      'A buyer bought one of your downloads. You are paid 72 hours after the sale unless the buyer reports a problem with the file.',
      '/shops/dashboard', o.buyer_id);
    RETURN jsonb_build_object('result', 'captured', 'order_id', o.id, 'digital', true);
  END IF;
  PERFORM public.declutter_notify(o.buyer_id, 'payment', 'Order accepted',
    -- CHANGED (SHO-485): a gift balance that paid part or all of it is named; "your card was charged" only for the card.
    CASE WHEN v_gift = 0 THEN
      format('The shop accepted your order for %s and your card was charged $%s%s.', to_char(o.ready_date, 'FMMonth FMDD'),
             to_char((o.total_cents + v_fee) / 100.0, 'FM999999990.00'), v_fee_words)
    WHEN v_card = 0 THEN
      format('The shop accepted your order for %s. Your gift balance paid all $%s.', to_char(o.ready_date, 'FMMonth FMDD'),
             to_char((o.total_cents + v_fee) / 100.0, 'FM999999990.00'))
    ELSE
      format('The shop accepted your order for %s. $%s came from your gift balance and $%s was charged to your card%s.',
             to_char(o.ready_date, 'FMMonth FMDD'), to_char(v_gift / 100.0, 'FM999999990.00'),
             to_char(v_card / 100.0, 'FM999999990.00'), v_fee_words)
    END
    -- CHANGED (SHO-244): what happens next, so a newcomer knows where to look.
    || CASE WHEN public.shop_order_is_service(o.id) THEN ' Open Shops > Orders for the details.'
            WHEN o.fulfillment = 'helpr_delivers' THEN ' A Helpr brings it to you. Open Shops > Orders to follow it.'
            WHEN o.fulfillment = 'shop_delivers' THEN ' The shop brings it to you. Open Shops > Orders for the details.'
            ELSE ' Open Shops > Orders to see where to pick it up.' END,
    '/shops/orders', o.seller_id);
  -- Helpr delivery (20261106194913): the charged order gets its Helpr task now.
  IF o.fulfillment = 'helpr_delivers' THEN
    -- CHANGED (SHO-257): a task that cannot open (no pickup point after an address edit, a missing drop-off) no longer
    -- undoes the capture. The card is already charged, so the order is recorded as paid and becomes a pickup at the
    -- shop, like an unfilled delivery: the delivery price goes back and both sides are told.
    BEGIN
      PERFORM public.shop_delivery_open_task(o.id);
    EXCEPTION WHEN OTHERS THEN
      v_task_err := SQLERRM;
      BEGIN
        IF o.delivery_cents > 0 AND o.stripe_payment_intent_id IS NOT NULL THEN
          PERFORM public.shop_delivery_refund(o.id, 'no_helpr');
        END IF;
        UPDATE public.shop_orders SET helpr_unfilled_at = now() WHERE id = o.id AND helpr_unfilled_at IS NULL;
        PERFORM public.declutter_notify(o.buyer_id, 'payment', 'Pick up your order at the shop',
          CASE WHEN o.delivery_cents > 0
            THEN format('A Helpr delivery couldn''t be set up for your order. The $%s you paid for delivery is coming back to your card. Pick it up at the shop instead.',
                        to_char(o.delivery_cents / 100.0, 'FM999990.00'))
            ELSE 'A Helpr delivery couldn''t be set up for your order. Pick it up at the shop instead.' END,
          '/shops/orders', o.seller_id);
        PERFORM public.declutter_notify(o.seller_id, 'payment', 'The buyer will pick it up',
          'A Helpr delivery couldn''t be set up for this order, so the buyer picks it up at the shop instead. Check your pickup address in your shop settings.',
          '/shops/dashboard', o.buyer_id);
      EXCEPTION WHEN OTHERS THEN
        v_task_err := v_task_err || ' | fallback: ' || SQLERRM;
      END;
      PERFORM public.log_cron_defect('shop_order_captured', o.id::text, v_task_err,
        jsonb_build_object('order_id', o.id, 'step', 'shop_delivery_open_task'));
      RETURN jsonb_build_object('result', 'captured', 'order_id', o.id, 'delivery', 'pickup_instead');
    END;
  END IF;
  RETURN jsonb_build_object('result', 'captured', 'order_id', o.id);
END;
$fn$;
REVOKE ALL ON FUNCTION public.shop_order_captured(uuid, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.shop_order_captured(uuid, integer) TO service_role;
