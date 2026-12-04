-- SHOPS HELPR DELIVERY: THE NOTICE SAYS WHAT THE CARD GETS BACK FOR THE DELIVERY (reviews of P1, 12-03).
--
-- The three notices sent with a Shops delivery refund said "the $X you paid for delivery" and printed o.delivery_cents.
-- Each now prints the refund row's own refund_cents (what shop_delivery_refund wrote, and what shop-delivery-refunds
-- sends to Stripe), falling back to shop_delivery_refund_cents(order) only if no row is found, and says only that the
-- amount is coming back for the delivery, never that it was the delivery price (ShopOrderCancel's "you get $X back for
-- the delivery"). The amount is one source: shop_delivery_refund_cents (20261203192728), the delivery price on both
-- rules, so today the figure is the same as before ($5.00 on a v2 $5 delivery, $12.00 on a v1 order); only the words
-- change. The fee and its sales tax are untouched here (lead 12-03: no tax change without the owner's OK; the whole
-- buyer fee stays taxed like the items, memo Q5, and shop_refund_amounts is not restated).
--
-- Bodies RESTATED from their newest CREATE, unchanged except the lines marked NEW:
--   shop_delivery_on_task_event   20261106194913 (the 'unfilled' notice);
--   shop_orders_close_helpr_task  20261106194913 (the late-cancel / no-show notice; trigger re-created as it was);
--   shop_complete_handover        20261203155644 (the admin decision on a delivery nobody made).
-- A deposit order is never a Helpr delivery, so the deposit (balance-open) branch of shop_refund_amounts never sees a
-- delivery refund row: CHECK shop_orders_deposit_no_helpr_delivery (20261107162454 section 4, not dropped or redefined
-- by any later migration) refuses payment_plan 'deposit_50' with fulfillment 'helpr_delivers'.
-- Depends on 20261203192728 (shop_delivery_refund_cents).
-- MONEY: notice words only; no amount written or sent changes (lh-money-escrow).
-- Grants restated as each newest CREATE left them.
-- REPLAY-SAFE: CREATE OR REPLACE (same signatures), DROP TRIGGER IF EXISTS then CREATE TRIGGER.
-- PGlite proof: src/test/pglite/shopsHelprDelivery.pglite.mjs (part 15: each notice prints the refund row's amount,
-- $5.00 on v2 and the $12.00 delivery price on v1, in the new words).

-- 1. The 'unfilled' notice (RESTATED from 20261106194913).
CREATE OR REPLACE FUNCTION public.shop_delivery_on_task_event(p_order_id uuid, p_task uuid, p_event text, p_by text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  o public.shop_orders;
  t public.helpr_tasks;
  v_when text;
  -- NEW (12-03): the refund row's own amount, so the notice says what the card gets back.
  v_refund_cents integer;
BEGIN
  SELECT * INTO o FROM public.shop_orders WHERE id = p_order_id;
  SELECT * INTO t FROM public.helpr_tasks WHERE id = p_task;
  v_when := to_char(t.pickup_slot_start AT TIME ZONE 'America/Chicago', 'Dy Mon FMDD at FMHH12:MI AM');
  IF p_event = 'accepted' THEN
    PERFORM public.declutter_notify(o.buyer_id, 'payment', 'A Helpr took your delivery',
      format('A Helpr picks up your order from the shop %s. They leave it at your door with a photo.', v_when),
      '/shops/orders', t.helpr_id);
    PERFORM public.declutter_notify(o.seller_id, 'payment', 'Helpr pickup booked',
      format('A Helpr picks up the order %s. Have it ready.', v_when), '/shops/dashboard', t.helpr_id);
  ELSIF p_event = 'released' THEN
    PERFORM public.declutter_notify(o.buyer_id, 'info', 'Finding another Helpr',
      'Your Helpr can''t make it. Your delivery is back up for another Helpr.', '/shops/orders', NULL);
    PERFORM public.declutter_notify(o.seller_id, 'info', 'Pickup time cancelled',
      'The Helpr can''t make it. You''ll be told the new pickup time.', '/shops/dashboard', NULL);
  ELSIF p_event = 'picked_up' THEN
    PERFORM public.declutter_notify(o.buyer_id, 'payment', 'Your order is on its way',
      'The Helpr picked up your order. They leave it at your door with a photo; tap "I got it" when you have it.',
      '/shops/orders', t.helpr_id);
    PERFORM public.declutter_notify(o.seller_id, 'payment', 'Picked up',
      'The Helpr picked up the order. You''re paid when the buyer has it.', '/shops/dashboard', t.helpr_id);
  ELSIF p_event = 'delivered' THEN
    PERFORM public.declutter_notify(o.buyer_id, 'payment', 'Delivered',
      'The Helpr left your order at the drop-off address. Tap "I got it", or report a problem within 24 hours.',
      '/shops/orders', t.helpr_id);
  ELSIF p_event = 'confirmed' THEN
    -- The drop-off IS the handover: the shop is paid its items (and the Helpr, by helpr_task_confirm).
    RETURN public.shop_complete_handover(o.id,
      CASE p_by WHEN 'customer' THEN 'buyer' WHEN 'code' THEN 'buyer' WHEN 'admin' THEN 'admin' ELSE 'auto' END);
  ELSIF p_event = 'unfilled' THEN
    -- No Helpr in time (Declutter's row 40): the delivery price goes back in full, and the order becomes a pickup at
    -- the shop (shop_delivery_refunds, reason no_helpr; a later refund of the order leaves it out: reserved).
    IF o.status = 'accepted' AND o.helpr_unfilled_at IS NULL THEN
      PERFORM public.shop_delivery_refund(o.id, 'no_helpr');
      -- NEW (12-03): the order's one delivery refund row (UNIQUE order_id).
      SELECT d.refund_cents INTO v_refund_cents FROM public.shop_delivery_refunds d WHERE d.order_id = o.id;
      UPDATE public.shop_orders SET helpr_unfilled_at = now() WHERE id = o.id;
      PERFORM public.declutter_notify(o.buyer_id, 'payment', 'No Helpr took your delivery',
        format('No Helpr took the delivery of your order. $%s is coming back to your card for the delivery. Pick it up at the shop instead.',
               to_char(COALESCE(v_refund_cents, public.shop_delivery_refund_cents(o)) / 100.0, 'FM999990.00')),
        '/shops/orders', o.seller_id);
      PERFORM public.declutter_notify(o.seller_id, 'payment', 'The buyer will pick it up',
        'No Helpr took the delivery of this order. The buyer picks it up at the shop instead.', '/shops/dashboard', o.buyer_id);
    END IF;
    RETURN jsonb_build_object('result', 'unfilled');
  ELSIF p_event = 'pickup_no_show' THEN
    -- The Helpr says the shop was not there: a problem on the handover holds the money for an admin.
    INSERT INTO public.shop_handovers (order_id, problem_at, problem_note, is_seed)
    VALUES (o.id, now(), left(format('The Helpr says the shop wasn''t there for the pickup at %s (%s m from the pickup address).',
                                     v_when, COALESCE(NULLIF(split_part(p_by, '|', 1), ''), '?')), 500), o.is_seed)
    ON CONFLICT (order_id) DO UPDATE SET problem_at = COALESCE(public.shop_handovers.problem_at, EXCLUDED.problem_at),
                                         problem_note = COALESCE(public.shop_handovers.problem_note, EXCLUDED.problem_note);
    PERFORM public.declutter_notify(o.seller_id, 'info', 'The Helpr couldn''t pick up',
      'The Helpr says you weren''t there to hand over the order. Louisiana Helpr will look at it and decide; the money waits until then.',
      '/shops/dashboard', t.helpr_id);
    PERFORM public.declutter_notify(o.buyer_id, 'info', 'Your delivery is on hold',
      'The Helpr couldn''t pick up your order from the shop. Louisiana Helpr will look at it and decide; you''ll be told.',
      '/shops/orders', t.helpr_id);
    RETURN jsonb_build_object('result', 'reported');
  END IF;
  RETURN jsonb_build_object('result', p_event);
END;
$fn$;
REVOKE ALL ON FUNCTION public.shop_delivery_on_task_event(uuid, uuid, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.shop_delivery_on_task_event(uuid, uuid, text, text) TO service_role;

-- 2. The late-cancel / no-show notice (RESTATED from 20261106194913).
CREATE OR REPLACE FUNCTION public.shop_orders_close_helpr_task()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  t public.helpr_tasks;
  v_refund uuid;
  -- NEW (12-03): the refund row's own amount, so the notice says what the card gets back.
  v_refund_cents integer;
BEGIN
  IF NEW.fulfillment = 'helpr_delivers' AND OLD.status = 'accepted' AND NEW.status NOT IN ('accepted', 'handed_over') THEN
    SELECT * INTO t FROM public.helpr_tasks
     WHERE source_kind = 'shop_delivery' AND source_id = NEW.id FOR UPDATE;
    IF t.id IS NOT NULL AND t.status IN ('picked_up', 'delivered') THEN
      PERFORM public.helpr_task_confirm(t.id, 'admin', NULL);
    ELSIF t.id IS NOT NULL AND t.status IN ('open', 'accepted') THEN
      PERFORM public.helpr_task_close(t.id, 'cancelled', 'The shop order was closed: ' || COALESCE(NEW.close_reason, NEW.status));
    END IF;
    -- The shop is paid and the buyer refunded nothing (shop_owe_shop): the delivery nobody made goes back alone.
    IF NEW.status = 'cancelled' AND NEW.close_reason IN ('buyer_cancelled_late', 'buyer_no_show')
       AND NEW.captured_at IS NOT NULL AND public.shop_delivery_reserved_cents(NEW.id) = 0 THEN
      v_refund := public.shop_delivery_refund(NEW.id, 'delivery_not_done');
      -- NEW (12-03): the refund row this call wrote (or found).
      SELECT d.refund_cents INTO v_refund_cents FROM public.shop_delivery_refunds d WHERE d.id = v_refund;
      PERFORM public.declutter_notify(NEW.buyer_id, 'payment', 'Delivery money coming back',
        format('No Helpr had picked up your order, so $%s is coming back to your card for the delivery.',
               to_char(COALESCE(v_refund_cents, public.shop_delivery_refund_cents(NEW)) / 100.0, 'FM999990.00')),
        '/shops/orders', NEW.seller_id);
    END IF;
  END IF;
  RETURN NEW;
END;
$fn$;
REVOKE ALL ON FUNCTION public.shop_orders_close_helpr_task() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_shop_orders_close_helpr_task ON public.shop_orders;
CREATE TRIGGER trg_shop_orders_close_helpr_task AFTER UPDATE OF status ON public.shop_orders
  FOR EACH ROW EXECUTE FUNCTION public.shop_orders_close_helpr_task();

-- 3. The admin decision on a delivery nobody made (RESTATED from 20261203155644).
CREATE OR REPLACE FUNCTION public.shop_complete_handover(p_order_id uuid, p_how text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  o public.shop_orders;
  v_debt integer;
  v_payout uuid;
  v_send integer;
  v_setup_fee integer := 0;
  v_fee_later integer := 0;
  -- NEW (SHO-251): the order's Helpr task, when a Helpr delivers it.
  v_task public.helpr_tasks;
  -- NEW (12-03): the delivery refund's own amount, so the notice says what the card gets back.
  v_refund_cents integer;
BEGIN
  -- Never 'shop': the shop cannot complete its own order (owner 2026-10-18 ~21:00Z).
  IF p_how IS NULL OR p_how NOT IN ('buyer', 'auto', 'admin') THEN
    RAISE EXCEPTION 'invalid_method' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO o FROM public.shop_orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'order_not_found' USING ERRCODE = 'P0002';
  END IF;
  IF o.status = 'handed_over' THEN
    RETURN jsonb_build_object('result', 'already_handed_over', 'order_id', o.id);
  END IF;
  IF o.status <> 'accepted' OR o.captured_at IS NULL THEN
    RAISE EXCEPTION 'order_not_charged_yet' USING ERRCODE = '55000',
      HINT = 'This order is not charged yet, so it cannot be handed over.';
  END IF;
  -- CHANGED (digital, owner 11-08): a download is final 72 hours after its charge (the sweep, 'auto'), or by an admin.
  -- The buyer's "I got it" and the shop's taps do not apply to a file.
  IF o.is_digital AND p_how = 'buyer' THEN
    RAISE EXCEPTION 'digital_no_pickup' USING ERRCODE = '55000', HINT = 'A download has no pickup to confirm.';
  END IF;
  IF o.is_digital AND p_how = 'auto' AND o.captured_at + interval '72 hours' > now() THEN
    RAISE EXCEPTION 'too_soon' USING ERRCODE = '55000', HINT = 'A download is paid out 72 hours after the sale.';
  END IF;
  IF p_how <> 'admin' AND EXISTS (SELECT 1 FROM public.shop_handovers h WHERE h.order_id = o.id AND h.problem_at IS NOT NULL) THEN
    RAISE EXCEPTION 'problem_open' USING ERRCODE = '55000',
      HINT = 'A problem was reported on this order. Our team decides before anyone is paid.';
  END IF;
  -- NEW (SHO-251, 20261203155644): a Helpr delivery closes its task with the order, Declutter's block from
  -- declutter_complete_handover (20261120184430) as it is: a Helpr who picked it up or dropped it off is confirmed and
  -- paid (helpr_task_confirm writes the one helpr_task_payouts row); an admin decision on a delivery nobody made
  -- cancels the task and gives the delivery price back; anything else is refused, never a paid order with a Helpr
  -- still on the way.
  IF o.fulfillment = 'helpr_delivers' AND o.helpr_unfilled_at IS NULL THEN
    SELECT * INTO v_task FROM public.helpr_tasks
     WHERE source_kind = 'shop_delivery' AND source_id = o.id FOR UPDATE;
    IF v_task.status IN ('picked_up', 'delivered') THEN
      -- NEW (SHO-251 review): the clock finishes a Helpr delivery only 24 hours after the drop-off, the buyer's
      -- promised window to report a problem (helpr_task_sweep's own rule). Not dropped off yet: the money stays held
      -- (BUY-37, "Nobody taps at all: hold the money"). shop_handover_sweep no longer calls here for a Helpr delivery
      -- (below), so this is the backstop for any other 'auto' caller.
      IF p_how = 'auto' AND v_task.status = 'picked_up' THEN
        RAISE EXCEPTION 'delivery_not_done' USING ERRCODE = '55000',
          HINT = 'The Helpr has not dropped the order off yet.';
      END IF;
      IF p_how = 'auto' AND (v_task.delivered_at IS NULL OR v_task.delivered_at + interval '24 hours' > now()) THEN
        RAISE EXCEPTION 'too_soon' USING ERRCODE = '55000',
          HINT = 'A Helpr delivery is final 24 hours after the drop-off.';
      END IF;
      PERFORM public.helpr_task_confirm(v_task.id,
        CASE p_how WHEN 'buyer' THEN 'customer' WHEN 'admin' THEN 'admin' ELSE 'auto' END, NULL);
    -- BUY-36: or the buyer collected it from a Helpr who couldn't finish (helpr_task_customer_confirm failed the task,
    -- unpaid, and gave the delivery price back); or an admin's decision that failed the task itself.
    ELSIF v_task.status = 'confirmed' OR (p_how = 'admin' AND v_task.status = 'failed')
          OR (v_task.status = 'failed' AND v_task.stuck_stage = 'collecting') THEN
      NULL;
    ELSIF p_how = 'admin' AND (v_task.id IS NULL OR v_task.status IN ('open', 'accepted')) THEN
      IF v_task.id IS NOT NULL THEN
        PERFORM public.helpr_task_close(v_task.id, 'cancelled', 'The order was decided without a delivery');
      END IF;
      IF public.shop_delivery_reserved_cents(o.id) = 0 THEN
        PERFORM public.shop_delivery_refund(o.id, 'delivery_not_done');
        -- NEW (12-03): the order's one delivery refund row (UNIQUE order_id).
        SELECT d.refund_cents INTO v_refund_cents FROM public.shop_delivery_refunds d WHERE d.order_id = o.id;
        PERFORM public.declutter_notify(o.buyer_id, 'payment', 'Delivery money coming back',
          format('No Helpr delivered your order, so $%s is coming back to your card for the delivery.',
                 to_char(COALESCE(v_refund_cents, public.shop_delivery_refund_cents(o)) / 100.0, 'FM999990.00')),
          '/shops/orders', o.seller_id);
      END IF;
    ELSE
      RAISE EXCEPTION 'delivery_not_done' USING ERRCODE = '55000',
        HINT = 'The Helpr has not picked the order up yet.';
    END IF;
  END IF;
  INSERT INTO public.shop_handovers (order_id) VALUES (o.id) ON CONFLICT (order_id) DO NOTHING;
  UPDATE public.shop_handovers SET confirmed_at = now(), confirmed_how = p_how WHERE order_id = o.id AND confirmed_at IS NULL;
  UPDATE public.shop_orders
     SET status = 'handed_over', close_reason = 'handed_over', handed_over_at = now(), closed_at = now()
   WHERE id = o.id AND status = 'accepted';
  -- Delivery (20261106180902, 20261106194913): the shop is paid its items, and its own delivery fee only when IT
  -- delivered (shop_delivers); a Helpr's pay comes from helpr_task_payouts. shop_payouts.items_cents carries what
  -- the shop is owed, so shop_payouts_amount (amount = items - debt) is unchanged.
  -- The seller's card-fee debt (Declutter and Shops share one ledger) comes out first.
  v_debt := public.declutter_consume_fee_debt(o.seller_id, 'shop_order_' || o.id::text, (o.items_cents + CASE WHEN o.fulfillment = 'shop_delivers' THEN o.delivery_cents ELSE 0 END));
  INSERT INTO public.shop_payouts (order_id, items_cents, debt_cents, amount_cents, status, next_attempt_at)
  VALUES (o.id, (o.items_cents + CASE WHEN o.fulfillment = 'shop_delivers' THEN o.delivery_cents ELSE 0 END), v_debt, (o.items_cents + CASE WHEN o.fulfillment = 'shop_delivers' THEN o.delivery_cents ELSE 0 END) - v_debt,
          CASE WHEN (o.items_cents + CASE WHEN o.fulfillment = 'shop_delivers' THEN o.delivery_cents ELSE 0 END) - v_debt = 0 THEN 'nothing_due' ELSE 'pending' END,
          now())
  ON CONFLICT (order_id) DO NOTHING
  RETURNING id INTO v_payout;
  -- The clock finishing an order is not a pickup anybody saw: say so (money review of 201265b4c).
  -- S011 (Shops audit 11-12): the amount the payout will really send. The one-time setup fee comes out of the first
  -- payout (shop_payout_take_setup_fee: same amount and same "never under $1" skip).
  v_send := (o.items_cents + CASE WHEN o.fulfillment = 'shop_delivers' THEN o.delivery_cents ELSE 0 END) - v_debt;
  IF v_send > 0 THEN
    v_setup_fee := COALESCE(public.declutter_setup_fee_from_payout_cents(o.seller_id), 0);
    IF v_setup_fee <= 0 OR v_send - v_setup_fee < 100
       OR EXISTS (SELECT 1 FROM public.profiles pr WHERE pr.user_id = o.seller_id AND pr.onboarding_fee_paid IS TRUE) THEN
      v_setup_fee := 0;
    END IF;
    -- NEW (S011 money note, 20261112093000): another unsent payout of this account (a shop order, a Declutter sale or a
    -- Helpr task) may be sent first and take the fee, so this notice does not subtract it; it says which payout pays it.
    IF v_setup_fee > 0 AND public.setup_fee_other_payout_first(o.seller_id, v_payout, v_setup_fee) THEN
      v_fee_later := v_setup_fee;
      v_setup_fee := 0;
    END IF;
  END IF;
  PERFORM public.declutter_notify(o.seller_id, 'payment', CASE WHEN o.is_digital THEN 'Download sale final' WHEN p_how = 'buyer' AND public.shop_order_is_service(o.id) THEN 'Order done' WHEN p_how = 'buyer' THEN 'Order picked up' ELSE 'Order finished' END,
    CASE
      WHEN v_send = 0 THEN
        format('This order paid off the $%s card cost you owed, so there is nothing to send.', to_char(v_debt / 100.0, 'FM999990.00'))
      WHEN NOT EXISTS (SELECT 1 FROM public.profiles pr WHERE pr.user_id = o.seller_id AND pr.stripe_account_id IS NOT NULL) THEN
        format('Set up payouts in Settings to get your $%s. We send it as soon as you do.', to_char((v_send - v_setup_fee) / 100.0, 'FM999990.00'))
          || public.setup_fee_later_words(v_fee_later)
      -- CHANGED (owner 2026-11-20): no ID check for Shops, so a shop's payout never waits on it and the
      -- "Verify your ID in Settings" branch is gone.
      ELSE format('$%s is on its way to your payout account%s.', to_char((v_send - v_setup_fee) / 100.0, 'FM999990.00'),
        CASE
          WHEN v_debt > 0 AND v_setup_fee > 0 THEN format(' ($%s card cost you owed and the one-time $%s setup fee were taken out)',
                                                           to_char(v_debt / 100.0, 'FM999990.00'), to_char(v_setup_fee / 100.0, 'FM999990.00'))
          WHEN v_debt > 0 THEN format(' ($%s card cost you owed was taken out)', to_char(v_debt / 100.0, 'FM999990.00'))
          WHEN v_setup_fee > 0 THEN format(' (the one-time $%s setup fee was taken out)', to_char(v_setup_fee / 100.0, 'FM999990.00'))
          ELSE ''
        END) || public.setup_fee_later_words(v_fee_later)
    END,
    '/shops/dashboard', o.buyer_id);
  -- CHANGED (digital): the buyer already has the download (told at the charge); nothing more to say.
  IF o.is_digital THEN
    RETURN jsonb_build_object('result', 'handed_over', 'order_id', o.id, 'payout_id', v_payout, 'by', p_how);
  END IF;
  PERFORM public.declutter_notify(o.buyer_id, 'payment', CASE WHEN p_how = 'buyer' THEN 'Enjoy your order' ELSE 'Order finished' END,
    CASE p_how
      -- S017 (Shops audit 11-12): a service is done, a delivery delivered; a Helpr delivery confirms 24 h after delivered_at.
      WHEN 'buyer' THEN CASE
        WHEN public.shop_order_is_service(o.id) THEN 'The work is done and the order is final. Thank you for buying local.'
        WHEN o.fulfillment IN ('shop_delivers', 'helpr_delivers') THEN 'The delivery is done and the order is final. Thank you for buying local.'
        ELSE 'The pickup is done and the order is final. Thank you for buying local.' END
      -- H5: the clock only runs after the shop said it was handed over (or left out with a photo).
      WHEN 'auto' THEN CASE
        WHEN public.shop_order_is_service(o.id) THEN 'Nobody reported a problem in the 48 hours after the shop marked the work done, so the order is final and the shop is paid.'
        WHEN o.fulfillment = 'helpr_delivers' AND o.helpr_unfilled_at IS NULL THEN 'Nobody reported a problem in the 24 hours after your Helpr delivered the order, so the order is final and the shop is paid.'
        WHEN o.fulfillment = 'shop_delivers' THEN 'Nobody reported a problem in the 48 hours after the shop said your order was delivered, so the order is final and the shop is paid.'
        ELSE 'Nobody reported a problem in the 48 hours after the shop said your order was handed over, so the order is final and the shop is paid.' END
      ELSE 'Louisiana Helpr finished this order, and the shop is paid.'
    END,
    '/shops/orders', o.seller_id);
  RETURN jsonb_build_object('result', 'handed_over', 'order_id', o.id, 'payout_id', v_payout, 'by', p_how);
END;
$function$;
REVOKE ALL ON FUNCTION public.shop_complete_handover(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.shop_complete_handover(uuid, text) TO service_role;
