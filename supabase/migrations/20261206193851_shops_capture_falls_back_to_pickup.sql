-- SHO-257 (fix queue 12-03, packet Q2-04; Shops audit 08#5): Accept charged the buyer's card, then the order stuck at
-- "Accepted (charging the buyer's card)" for good when its Helpr delivery task could not open.
-- shop_order_captured ran PERFORM shop_delivery_open_task with no guard. shop_delivery_open_task raises
-- helpr_delivery_addresses_missing when the shop's pickup point is NULL, and trg_shop_pickup_addresses_clear_point
-- clears that point on every pickup-address edit (it comes back only if the separate geocode call works). Then Stripe
-- captured, shop_order_captured threw, captureShopHold (_shared/shopHolds.ts) rethrew, and captured_at was never
-- written: the card was charged, no handover controls showed, and every retry failed the same way.
-- Now the task is opened inside its own BEGIN ... EXCEPTION block. When it cannot open, the capture is still recorded
-- and the order becomes a pickup at the shop, the same way an unfilled delivery does
-- (shop_delivery_on_task_event 'unfilled', 20261106194913): the delivery price goes back in full
-- (shop_delivery_refund, reason 'no_helpr'), helpr_unfilled_at is set, both sides are told, and log_cron_defect records
-- why for ops. The refund is asked only when there is a delivery price and a payment to refund (shop_delivery_refund
-- raises otherwise); a failure in this fallback is recorded too and never undoes the capture.
-- shop_order_captured RESTATED from 20261204084657_shops_orders_tab_name_in_notices.sql (newest CREATE); only the
-- lines marked CHANGED (SHO-257) are new.
-- MONEY: the delivery price refund is the existing no-Helpr refund (shop_delivery_refunds), nothing new is charged.
-- AUTHZ: none new (service_role only, grants kept). REPLAY-SAFE: CREATE OR REPLACE.
-- Proof: src/test/pglite/fixQueueQ204Capture.pglite.mjs (3x; NEW_MIGRATION=skip red). Guard:
-- src/test/fixQueue1203/q2-04.test.tsx.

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
      format('You paid $%s%s. Open Shops > Orders and tap Download. It stays there for as long as you have an account.',
             to_char((o.total_cents + v_fee) / 100.0, 'FM999999990.00'),
             CASE WHEN v_fee > 0
               THEN format(', including the one-time $%s account setup fee (charged once per account)', to_char(v_fee / 100.0, 'FM999990.00'))
               ELSE '' END),
      '/shops/orders', o.seller_id);
    -- The email (lead default) rides on this notifications row: trg_email_shop_download_ready (below) mails it after
    -- the row passes notifications_seed_boundary, so a seed or test subject never emails a real person.
    PERFORM public.declutter_notify(o.seller_id, 'payment', 'You sold a download',
      'A buyer bought one of your downloads. You are paid 72 hours after the sale unless the buyer reports a problem with the file.',
      '/shops/dashboard', o.buyer_id);
    RETURN jsonb_build_object('result', 'captured', 'order_id', o.id, 'digital', true);
  END IF;
  PERFORM public.declutter_notify(o.buyer_id, 'payment', 'Order accepted',
    format('The shop accepted your order for %s and your card was charged $%s%s.', to_char(o.ready_date, 'FMMonth FMDD'),
           to_char((o.total_cents + v_fee) / 100.0, 'FM999999990.00'),
           CASE WHEN v_fee > 0
             THEN format(', including the one-time $%s account setup fee (charged once per account)', to_char(v_fee / 100.0, 'FM999990.00'))
             ELSE '' END),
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
