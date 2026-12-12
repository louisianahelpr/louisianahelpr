-- OWN-10 live (owner 2026-12-11 "Everything for declutter should be on for everyone", relayed by the lead): Declutter
-- shipping labels for live (real-money) orders, not only Stripe TEST orders between test accounts.
-- Test accounts stay on test mode: a shipment's label_mode is the order's Stripe mode (ship-rates writes it on the
-- quote from stripeModeForParties; declutter-checkout refuses a quote whose mode is not the order's).
-- This migration does NOT turn shipping on for anyone: the declutter_shipping switch stays as it is (the owner's flip).
--
-- 1. The three refund/close paths that held back a LIVE label (paged ops "void it by hand") now send it to the label
--    worker's void pass, exactly like a test label (compare-and-set bought + no acceptance scan -> void_requested). The
--    worker voids it with the key of the label's own mode (shipLabelRun.ts runVoids). Newest definitions copied whole,
--    one condition changed in each ('test' -> IN ('test', 'live')); the ELSE now pages only a mode that is neither:
--      declutter_close_paid_order (20261210231722), declutter_ship_no_fault_label (20261103211330),
--      declutter_ship_sweep (20261109224952). Grants restated as they were.
-- 2. Return labels: the CHECK (label_mode = 'test') on shipping_return_labels becomes IN ('test', 'live') (label_mode
--    is kept), and declutter_admin_request_return_label copies the outbound label's mode instead of refusing a live one
--    (return_label_test_only). Prod read 2026-12-11 (SELECT): 0 rows in shipping_return_labels, 0 in shipments.
-- Replay-safe: CREATE OR REPLACE, DROP CONSTRAINT IF EXISTS before ADD.

-- 1a.
CREATE OR REPLACE FUNCTION public.declutter_close_paid_order(p_order_id uuid, p_reason text, p_strike_side text,
  p_strike_reason text, p_why text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  o public.declutter_orders;
  v_refund uuid;
  v_seller_fault boolean := p_reason IN ('seller_no_show', 'not_as_described', 'seller_backed_out', 'ship_lost');
  r record;
  v_struck boolean := false;
  v_task public.helpr_tasks;
  v_reserved integer;
  -- Shipping S6 2d: the shipping held back from a buyer-fault refund until the label is voided.
  v_ship integer := 0;
  v_label record;
  -- CHANGED (Q1928 gap 3): the reason the refund is recorded under.
  v_fee_reason text := p_reason;
  -- CHANGED (Q1-06, DEC-381): a missed free pickup's 30-day pause, and the item it names.
  v_free_until timestamptz;
  v_title text;
BEGIN
  SELECT * INTO o FROM public.declutter_orders WHERE id = p_order_id;
  -- A free claim (20261027170717) has no payment to refund: it closes, the strike rules still apply.
  IF o.status IS NOT DISTINCT FROM 'paid' AND o.paid_with = 'free' THEN
    UPDATE public.declutter_orders SET status = 'refunded', close_reason = 'refunded', closed_at = now() WHERE id = o.id;
    SELECT string_agg(i.title, ', ' ORDER BY i.title) INTO v_title
      FROM public.declutter_cart_items c JOIN public.declutter_items i ON i.id = c.item_id WHERE c.order_id = o.id;
    FOR r IN
      UPDATE public.declutter_cart_items c
         SET status = CASE WHEN v_seller_fault THEN 'cancelled_by_seller' ELSE 'missed' END, closed_at = now()
       WHERE c.order_id = o.id AND c.status = 'paid'
      RETURNING c.item_id, c.id
    LOOP
      UPDATE public.declutter_items SET status = CASE WHEN v_seller_fault THEN 'withdrawn' ELSE 'live' END, updated_at = now()
       WHERE id = r.item_id AND status = 'sold';
      IF p_strike_side IS NOT NULL AND NOT v_struck THEN
        -- The callers' words speak of refunds and card fees; a free pickup has neither.
        PERFORM public.declutter_give_strike(CASE WHEN p_strike_side = 'seller' THEN o.seller_id ELSE o.buyer_id END,
          p_strike_side, p_strike_reason, r.item_id,
          CASE WHEN p_strike_side = 'seller' THEN 'You did not show up for a booked free Declutter pickup.'
               ELSE 'You missed a booked free Declutter pickup.' END, r.id);
        v_struck := true;
      END IF;
    END LOOP;
    -- CHANGED (Q1-06, DEC-381): a missed free pickup pauses asking for free items for 30 days (owner 2026-10-29). The
    -- pause row is written here: close_reason stays 'refunded' (CHECK declutter_orders_close_reason has no
    -- 'buyer_no_show'), so the old trigger on close_reason never fired. A pause already running is never shortened.
    -- Only a booked pickup that was missed pauses: a free claim closed at 7 days with no time ever picked keeps the
    -- plain "Free pickup cancelled" notice (it was never a missed pickup).
    IF p_reason = 'buyer_no_show' AND o.buyer_id IS NOT NULL
       AND EXISTS (SELECT 1 FROM public.declutter_bookings bk WHERE bk.order_id = o.id
                    AND (bk.slot_start IS NOT NULL OR bk.pickup_day IS NOT NULL OR bk.buyer_missed_at IS NOT NULL)) THEN
      v_free_until := now() + interval '30 days';
      INSERT INTO public.declutter_free_pauses (user_id, free_blocked_until, order_id)
      VALUES (o.buyer_id, v_free_until, o.id)
      ON CONFLICT (user_id) DO UPDATE
        SET free_blocked_until = GREATEST(public.declutter_free_pauses.free_blocked_until, EXCLUDED.free_blocked_until),
            order_id = EXCLUDED.order_id
      RETURNING free_blocked_until INTO v_free_until;
      PERFORM public.declutter_notify(o.buyer_id, 'payment', 'You missed your free pickup',
        format('"%s": you didn''t come at your pickup time, so it went back up for others. You can ask for free items again on %s.',
               COALESCE(v_title, 'Your free item'), to_char(v_free_until AT TIME ZONE 'America/Chicago', 'FMMonth FMDD')),
        '/declutter?view=cart', o.seller_id);
    ELSE
      PERFORM public.declutter_notify(o.buyer_id, 'payment', 'Free pickup cancelled',
        'This free pickup was cancelled. Nothing was charged.', '/declutter?view=cart', o.seller_id);
    END IF;
    PERFORM public.declutter_notify(o.seller_id, 'payment', 'Free pickup cancelled',
      CASE WHEN v_seller_fault THEN 'This free pickup was cancelled.'
           ELSE 'This free pickup was cancelled. Your item is back up.' END,
      '/declutter?view=sales', o.buyer_id);
    RETURN jsonb_build_object('result', 'cancelled', 'free', true);
  END IF;
  -- CHANGED (Q?giftclose): a gift-only order (the gift paid it all: no payment intent, gift_cents > 0) is paid too; its
  -- refund row is all gift with no payment intent (declutter_record_refund, 20261105042758). An order with neither is
  -- still refused.
  IF o.status IS DISTINCT FROM 'paid' OR (o.stripe_payment_intent_id IS NULL AND COALESCE(o.gift_cents, 0) <= 0) THEN
    RAISE EXCEPTION 'order_not_paid' USING ERRCODE = '55000';
  END IF;
  IF EXISTS (SELECT 1 FROM public.declutter_payouts p WHERE p.order_id = o.id) THEN
    RAISE EXCEPTION 'already_paid_out' USING ERRCODE = '55000';
  END IF;
  -- Slice 5: the order's Helpr task.
  SELECT t.* INTO v_task FROM public.declutter_order_deliveries od JOIN public.helpr_tasks t ON t.id = od.task_id
   WHERE od.order_id = o.id FOR UPDATE OF t;
  IF v_task.id IS NOT NULL THEN
    IF v_task.status IN ('picked_up', 'delivered') THEN
      PERFORM public.helpr_task_confirm(v_task.id, 'admin', NULL);
    ELSIF v_task.status IN ('open', 'accepted') THEN
      PERFORM public.helpr_task_close(v_task.id, 'cancelled', p_reason);
    END IF;
  END IF;
  v_reserved := public.declutter_delivery_reserved_cents(o.id);
  -- CHANGED (Q1928 gap 3, lead 11-02): a seller who can no longer sell (declutter_seller_out: banned, suspended, 3
  -- strikes, under 18, flagged business-like) when a paid sale is closed as the buyer's no-show or nobody's fault owes
  -- the card fee, as at payment (owner answer 7): the refund is recorded as seller_out, so the buyer gets every cent
  -- (less a Helpr's delivery reserve) and the fee is the seller's debt. The item's status is unchanged.
  -- CHANGED (Q4-95 DEC-173, small call S1): the buyer gets no strike then. A banned or paused seller can't answer, post a
  -- porch photo or tap Picked up, so a missed pickup is not the buyer's doing; the seller's own strikes are unchanged.
  IF p_reason IN ('buyer_no_show', 'admin_no_fault') AND public.declutter_seller_out(o.seller_id) THEN
    v_fee_reason := 'seller_out';
  END IF;
  -- CHANGED (Shipping S6 2d, spec 5.3 / section 11 fix 5): a buyer-fault close of a shipped order whose label was bought
  -- refunds everything else now and the SHIPPING only once the label is voided (declutter_ship_refund_after_void). A
  -- seller-fault close still refunds everything now (a rejected void is the seller's debt: 20261102045553).
  IF v_fee_reason IN ('buyer_no_show', 'admin_buyer_fault', 'buyer_cancelled', 'buyer_restarted_checkout') THEN  -- CHANGED (Q1928 gap 3)
    v_ship := COALESCE(public.declutter_shipping_reserved_cents(o.id), 0);
  END IF;
  -- CHANGED (Q1935, restored: 2d was restated from a base before 20261102040952): the card fee prorated to the part
  -- refunded. CHANGED (Q1928 gap 3): recorded under v_fee_reason.
  v_refund := public.declutter_record_refund(o.id, o.stripe_payment_intent_id, v_fee_reason, o.total_cents - v_reserved - v_ship,
    public.declutter_card_fee_left(o.card_fee_cents, o.total_cents, v_reserved));
  UPDATE public.declutter_orders SET status = 'refunded', close_reason = 'refunded', closed_at = now() WHERE id = o.id;
  FOR r IN
    UPDATE public.declutter_cart_items c
       SET status = CASE WHEN v_seller_fault THEN 'cancelled_by_seller' ELSE 'missed' END, closed_at = now()
     WHERE c.order_id = o.id AND c.status = 'paid'
    RETURNING c.item_id, c.id
  LOOP
    UPDATE public.declutter_items SET status = CASE WHEN v_seller_fault THEN 'withdrawn' ELSE 'live' END, updated_at = now()
     WHERE id = r.item_id AND status = 'sold';
    -- One strike per order, recorded against its first line. CHANGED (Q4-95 DEC-173): none for the buyer of an out seller.
    IF p_strike_side IS NOT NULL AND NOT v_struck AND NOT (p_strike_side = 'buyer' AND v_fee_reason = 'seller_out') THEN
      PERFORM public.declutter_give_strike(CASE WHEN p_strike_side = 'seller' THEN o.seller_id ELSE o.buyer_id END,
        p_strike_side, p_strike_reason, r.item_id, p_why, r.id);
      v_struck := true;
    END IF;
  END LOOP;
  -- S6 2d: the held-back shipping. A label not yet handed to the carrier is sent to be voided (the label worker
  -- voids it in its own mode; the same compare-and-set as requestShipVoid). CHANGED (OWN-10 live, 2026-12-11): a
  -- live label is voided the same way (it was paged for a void by hand); only an unknown mode is paged. A label
  -- already voided gives the shipping back at once. A rejected void or a parcel already scanned: the buyer keeps no
  -- shipping (spec 5.3).
  IF v_ship > 0 THEN
    SELECT s.id, s.label_state, s.label_mode, s.accepted_at INTO v_label
      FROM public.shipments s WHERE s.declutter_order_id = o.id FOR UPDATE;
    IF v_label.label_state = 'bought' AND v_label.accepted_at IS NULL THEN
      IF v_label.label_mode IN ('test', 'live') THEN
        UPDATE public.shipments SET label_state = 'void_requested', last_error = NULL, next_attempt_at = now()
         WHERE id = v_label.id AND label_state = 'bought' AND accepted_at IS NULL;
      ELSE
        PERFORM public.log_cron_defect('declutter_close_paid_order-unknown-mode-void', o.id::text,
          format('order %s was cancelled on the buyer (%s); its label has no known mode (%s): void it by hand, then refund the shipping', o.id, p_reason, COALESCE(v_label.label_mode, 'none')));
      END IF;
    ELSIF v_label.label_state = 'voided' THEN
      PERFORM public.declutter_ship_refund_after_void(o.id);
    END IF;
  END IF;
  -- CHANGED (Q2106 S3b step 5): the text is unchanged; declutter_refund_notice_names_gift names the gift balance
  -- for the refund row's gift share (a card-only refund's text comes back as is).
  PERFORM public.declutter_notify(o.buyer_id, 'payment', 'Refund on its way', public.declutter_refund_notice_names_gift(v_refund,
    CASE WHEN v_seller_fault AND v_reserved > 0
         THEN format('$%s is coming back to your card. What you paid for delivery went to the Helpr who made the trip.',
                     to_char((o.total_cents - v_reserved) / 100.0, 'FM999990.00'))
         WHEN v_seller_fault
         THEN format('All $%s is coming back to your card.', to_char(o.total_cents / 100.0, 'FM999990.00'))
         -- CHANGED (LEAD-ADMIN-HELPR-FAULT): the Helpr's fault refunds everything, delivery included (the task failed,
         -- so nothing is reserved); it said "The card fee is not refunded".
         WHEN p_reason = 'helpr_fault'
         THEN format('All $%s is coming back to your card, delivery included.', to_char((o.total_cents - v_reserved) / 100.0, 'FM999990.00'))
         -- S6 2d: the shipping is said apart: it comes back once the label is cancelled.
         -- CHANGED (Q1928 gap 3): an out seller's close gives every cent back (less a Helpr's delivery reserve).
         WHEN v_fee_reason = 'seller_out'
         THEN format('$%s is coming back to your card.', to_char((o.total_cents - v_reserved) / 100.0, 'FM999990.00'))
         WHEN p_reason IN ('buyer_no_show', 'admin_buyer_fault') AND v_ship > 0
         THEN format(CASE WHEN o.tax_cents > 0 THEN 'The item price and its tax, $%s, is coming back to your card. The $%s for shipping comes back once the shipping label is cancelled.'
                          ELSE 'The item price, $%s, is coming back to your card. The $%s for shipping comes back once the shipping label is cancelled.' END,
                     to_char((o.total_cents - v_reserved - v_ship - o.premium_cents) / 100.0, 'FM999990.00'), to_char(v_ship / 100.0, 'FM999990.00'))
         -- CHANGED (A3-72): a seller delivery nobody set a time for in 7 days: everything back.
         WHEN p_reason = 'delivery_never_booked'
         THEN format('No delivery time was picked within 7 days, so the order is cancelled. All $%s is coming back to your card.',
                     to_char((o.total_cents - v_reserved) / 100.0, 'FM999990.00'))
         WHEN p_reason IN ('buyer_no_show', 'admin_buyer_fault')
         THEN format(CASE WHEN o.tax_cents > 0 THEN 'The item price and its tax, $%s, is coming back to your card.'
                          ELSE 'The item price, $%s, is coming back to your card.' END,
                     to_char((o.total_cents - v_reserved - o.premium_cents) / 100.0, 'FM999990.00'))
         WHEN v_ship > 0
         THEN format('Your refund is on its way. The $%s for shipping comes back once the shipping label is cancelled.', to_char(v_ship / 100.0, 'FM999990.00'))
         ELSE 'Your refund is on its way.' END),
    '/declutter?view=cart', o.seller_id);
  PERFORM public.declutter_notify(o.seller_id, 'payment', 'Sale cancelled',
    CASE WHEN v_seller_fault THEN 'This sale was cancelled and the buyer refunded.'
         -- S6 2d: a shipped sale cancelled before the parcel left: the label is cancelled, so nothing goes in the mail.
         WHEN v_ship > 0 THEN 'This sale was cancelled and the buyer refunded. Don''t ship it: its label is being cancelled. Your item is back on sale.'
         -- CHANGED (A3-72)
         WHEN p_reason = 'delivery_never_booked'
         THEN 'No delivery time was picked within 7 days, so this sale was cancelled and the buyer refunded. Your item is back on sale.'
         ELSE 'This sale was cancelled and the buyer refunded. Your item is back on sale.' END,
    '/declutter?view=sales', o.buyer_id);
  RETURN public.declutter_refund_answer(v_refund);
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_close_paid_order(uuid, text, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.declutter_close_paid_order(uuid, text, text, text, text) TO service_role;

-- 1b.
CREATE OR REPLACE FUNCTION public.declutter_ship_no_fault_label()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_seller uuid;
  v_label record;
  v_kind text;
  v_title text;
  v_id uuid;
BEGIN
  -- CHANGED (20261103211330): the seller-fault reasons join (spec 5.3: a spent label is the seller's on not_as_described,
  -- seller_no_show, seller_backed_out; seller_out is admin_no_fault while the seller can no longer sell, Q1928 gap 3).
  IF NEW.reason IS NULL OR NEW.reason NOT IN ('admin_no_fault', 'ship_lost', 'not_as_described', 'seller_no_show',
                                              'seller_backed_out', 'seller_out') OR NEW.order_id IS NULL THEN
    RETURN NEW;
  END IF;
  SELECT o.seller_id INTO v_seller FROM public.declutter_orders o WHERE o.id = NEW.order_id AND o.handover = 'ship';
  IF NOT FOUND THEN
    RETURN NEW;
  END IF;
  SELECT s.id, s.label_state, s.label_mode, s.accepted_at, s.delivered_at, s.label_cost_cents INTO v_label
    FROM public.shipments s WHERE s.declutter_order_id = NEW.order_id FOR UPDATE;
  IF v_label.id IS NULL THEN
    RETURN NEW;
  END IF;
  SELECT i.title INTO v_title FROM public.declutter_cart_items c JOIN public.declutter_items i ON i.id = c.item_id
   WHERE c.order_id = NEW.order_id ORDER BY c.id LIMIT 1;
  IF v_label.label_state = 'bought' AND v_label.accepted_at IS NULL AND v_label.delivered_at IS NULL THEN
    -- CHANGED (OWN-10 live, 2026-12-11): a live label is voided too (it was paged); only an unknown mode is paged.
    IF v_label.label_mode IN ('test', 'live') THEN
      UPDATE public.shipments SET label_state = 'void_requested', last_error = NULL, next_attempt_at = now()
       WHERE id = v_label.id AND label_state = 'bought' AND accepted_at IS NULL AND delivered_at IS NULL;
      IF v_seller IS NOT NULL THEN
        PERFORM public.declutter_notify(v_seller, 'info', 'Don''t ship it',
          format('The sale of %s was called off, so its shipping label is being cancelled. Don''t put it in the mail.',
                 COALESCE('"' || v_title || '"', 'your item')),
          '/declutter?tab=selling');
      END IF;
    ELSE
      PERFORM public.log_cron_defect('declutter_ship_no_fault_label-unknown-mode-void', NEW.order_id::text,
        format('order %s was refunded with no one at fault; its label has no known mode (%s): void it by hand (a rejected void is the seller''s debt)', NEW.order_id, COALESCE(v_label.label_mode, 'none')));
    END IF;
    RETURN NEW;
  END IF;
  v_kind := CASE WHEN v_label.label_state = 'bought' THEN 'ship_label'
                 WHEN v_label.label_state = 'void_rejected' THEN 'ship_void_rejected' END;
  IF v_kind IS NULL OR COALESCE(v_label.label_cost_cents, 0) <= 0 OR v_seller IS NULL
     OR NOT EXISTS (SELECT 1 FROM auth.users u WHERE u.id = v_seller) THEN
    RETURN NEW;
  END IF;
  INSERT INTO public.declutter_seller_fee_debts (seller_id, source_kind, source_ref, amount_cents, remaining_cents)
  VALUES (v_seller, v_kind, v_label.id, v_label.label_cost_cents, v_label.label_cost_cents)
  ON CONFLICT (source_kind, source_ref) DO NOTHING
  RETURNING id INTO v_id;
  IF v_id IS NOT NULL THEN
    PERFORM public.declutter_notify(v_seller, 'info', 'Shipping label added to what you owe',
      format('The shipping label for %s was already used when the buyer was refunded, so its $%s comes out of your next Declutter payout.',
             COALESCE('"' || v_title || '"', 'your sale'), to_char(v_label.label_cost_cents / 100.0, 'FM999999990.00')),
      '/declutter?tab=selling');
  END IF;
  RETURN NEW;
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_ship_no_fault_label() FROM PUBLIC, anon, authenticated;

-- 1c.
CREATE OR REPLACE FUNCTION public.declutter_ship_sweep()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  r record;
  o public.declutter_orders;
  v_done integer := 0;
  v_never integer := 0;
  v_mode text;
  v_lost integer := 0;
BEGIN
  FOR r IN
    SELECT o2.id FROM public.declutter_orders o2
      JOIN public.shipments s ON s.declutter_order_id = o2.id
     WHERE o2.status = 'paid' AND o2.handover = 'ship' AND o2.ship_capture = 'captured'
       AND s.tracking_status = 'delivered' AND s.delivered_at IS NOT NULL
       AND s.delivered_at + interval '24 hours' <= now()
       AND NOT EXISTS (SELECT 1 FROM public.declutter_problems p WHERE p.order_id = o2.id AND p.status = 'open')
     ORDER BY o2.id LIMIT 200
  LOOP
    BEGIN
      o := public.declutter_lock_order(r.id);
      IF o.status = 'paid' AND o.handover = 'ship' AND o.ship_capture = 'captured'
         AND EXISTS (SELECT 1 FROM public.shipments s
                      WHERE s.declutter_order_id = o.id AND s.tracking_status = 'delivered' AND s.delivered_at IS NOT NULL
                        AND s.delivered_at + interval '24 hours' <= now())
         AND NOT EXISTS (SELECT 1 FROM public.declutter_problems p WHERE p.order_id = o.id AND p.status = 'open') THEN
        PERFORM public.declutter_complete_handover(o.id, 'auto');
        v_done := v_done + 1;
      END IF;
    EXCEPTION WHEN OTHERS THEN
      PERFORM public.log_cron_defect('declutter_ship_sweep', r.id::text, SQLERRM);
    END;
  END LOOP;

  -- S6 2b: never shipped by ship-by.
  FOR r IN
    SELECT o2.id FROM public.declutter_orders o2
      JOIN public.shipments s ON s.declutter_order_id = o2.id
     WHERE o2.status = 'paid' AND o2.handover = 'ship' AND o2.ship_capture = 'captured'
       AND s.label_state = 'bought' AND s.accepted_at IS NULL
       AND now() >= public.declutter_ship_by(o2.paid_at)
       AND NOT EXISTS (SELECT 1 FROM public.declutter_problems p WHERE p.order_id = o2.id AND p.status = 'open')
     ORDER BY o2.id LIMIT 200
  LOOP
    BEGIN
      o := public.declutter_lock_order(r.id);
      SELECT s.label_mode INTO v_mode FROM public.shipments s
       WHERE s.declutter_order_id = o.id AND s.label_state = 'bought' AND s.accepted_at IS NULL
       FOR UPDATE;
      IF FOUND AND o.status = 'paid' AND o.handover = 'ship' AND o.ship_capture = 'captured'
         AND now() >= public.declutter_ship_by(o.paid_at)
         AND NOT EXISTS (SELECT 1 FROM public.declutter_problems p WHERE p.order_id = o.id AND p.status = 'open') THEN
        -- CHANGED (OWN-10 live, 2026-12-11): a live label is voided too (it was paged); only an unknown mode is paged.
        IF v_mode IN ('test', 'live') THEN
          UPDATE public.shipments SET label_state = 'void_requested', last_error = NULL, next_attempt_at = now()
           WHERE declutter_order_id = o.id AND label_state = 'bought' AND accepted_at IS NULL;
        ELSE
          PERFORM public.log_cron_defect('declutter_ship_sweep-unknown-mode-void', o.id::text,
            format('order %s was never shipped by its ship-by and was refunded; its label has no known mode (%s): void it by hand', o.id, COALESCE(v_mode, 'none')));
        END IF;
        PERFORM public.declutter_close_paid_order(o.id, 'seller_backed_out', 'seller', 'item_gone_after_sale',
          'You did not ship a paid Declutter order by its ship-by date. The buyer got everything back, shipping included; the cost of that refund comes out of your next Declutter payout.');
        v_never := v_never + 1;
      END IF;
    EXCEPTION WHEN OTHERS THEN
      PERFORM public.log_cron_defect('declutter_ship_sweep', r.id::text, SQLERRM);
    END;
  END LOOP;

  -- Shipping lost sweep (20261103203204): handed to the carrier 10 days ago and still no delivered scan.
  FOR r IN
    SELECT o2.id FROM public.declutter_orders o2
      JOIN public.shipments s ON s.declutter_order_id = o2.id
     WHERE o2.status = 'paid' AND o2.handover = 'ship' AND o2.ship_capture = 'captured'
       AND s.label_state = 'bought' AND s.accepted_at IS NOT NULL AND s.accepted_at + interval '10 days' <= now()
       AND s.delivered_at IS NULL AND s.tracking_status IS DISTINCT FROM 'delivered'
       AND s.tracking_status IS DISTINCT FROM 'available_for_pickup'
       AND NOT EXISTS (SELECT 1 FROM public.declutter_problems p WHERE p.order_id = o2.id AND p.status = 'open')
     ORDER BY o2.id LIMIT 200
  LOOP
    BEGIN
      o := public.declutter_lock_order(r.id);
      PERFORM 1 FROM public.shipments s
       WHERE s.declutter_order_id = o.id AND s.label_state = 'bought' AND s.accepted_at IS NOT NULL
         AND s.accepted_at + interval '10 days' <= now() AND s.delivered_at IS NULL
         AND s.tracking_status IS DISTINCT FROM 'delivered' AND s.tracking_status IS DISTINCT FROM 'available_for_pickup'
       FOR UPDATE;
      IF FOUND AND o.status = 'paid' AND o.handover = 'ship' AND o.ship_capture = 'captured'
         AND NOT EXISTS (SELECT 1 FROM public.declutter_problems p WHERE p.order_id = o.id AND p.status = 'open') THEN
        PERFORM public.declutter_close_paid_order(o.id, 'ship_lost', NULL, NULL,
          'Your package was never delivered, 10 days after the carrier took it. The buyer got everything back, shipping included; the label and the buyer''s card cost come out of your next Declutter payout.');
        v_lost := v_lost + 1;
      END IF;
    EXCEPTION WHEN OTHERS THEN
      PERFORM public.log_cron_defect('declutter_ship_sweep', r.id::text, SQLERRM);
    END;
  END LOOP;
  RETURN jsonb_build_object('delivered_handed_over', v_done, 'never_shipped_closed', v_never, 'lost_closed', v_lost);
END;
$function$
;
REVOKE ALL ON FUNCTION public.declutter_ship_sweep() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.declutter_ship_sweep() TO service_role;

-- 2.
ALTER TABLE public.shipping_return_labels DROP CONSTRAINT IF EXISTS shipping_return_labels_label_mode_check;
ALTER TABLE public.shipping_return_labels ADD CONSTRAINT shipping_return_labels_label_mode_check
  CHECK (label_mode IN ('test', 'live'));

CREATE OR REPLACE FUNCTION public.declutter_admin_request_return_label(p_order_id uuid, p_note text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_note text := btrim(COALESCE(p_note, ''));
  o public.declutter_orders;
  s record;
  v_prior public.shipping_return_labels;
  v_id uuid;
BEGIN
  PERFORM public.require_feature('declutter_shipping');
  IF v_uid IS NULL OR NOT public.has_role(v_uid, 'admin') THEN
    RAISE EXCEPTION 'admin_only' USING ERRCODE = '42501';
  END IF;
  IF char_length(v_note) NOT BETWEEN 1 AND 500 THEN
    RAISE EXCEPTION 'invalid_note' USING ERRCODE = '22023', HINT = 'Say why the item should come back, in under 500 characters.';
  END IF;
  o := public.declutter_lock_order(p_order_id);
  SELECT * INTO v_prior FROM public.shipping_return_labels r WHERE r.order_id = o.id;
  IF FOUND THEN
    RETURN jsonb_build_object('result', 'already_requested', 'return_id', v_prior.id, 'state', v_prior.state);
  END IF;
  IF o.handover IS DISTINCT FROM 'ship' THEN
    RAISE EXCEPTION 'not_a_shipped_order' USING ERRCODE = '22023', HINT = 'A return label is only for an order that was shipped.';
  END IF;
  -- A refund after the handover leaves the order 'handed_over' with its refund row; before it, the order is 'refunded'.
  IF o.status NOT IN ('refunded', 'handed_over') OR NOT EXISTS (SELECT 1 FROM public.declutter_refunds d
                                           WHERE d.order_id = o.id AND d.reason = 'not_as_described') THEN
    RAISE EXCEPTION 'return_not_allowed' USING ERRCODE = '55000',
      HINT = 'A return label is only for an order refunded as damaged or not as described.';
  END IF;
  SELECT x.id, x.label_state, x.label_mode, x.delivered_at INTO s
    FROM public.shipments x WHERE x.declutter_order_id = o.id ORDER BY x.created_at DESC, x.id LIMIT 1;
  IF s.id IS NULL OR s.label_state <> 'bought' OR s.delivered_at IS NULL THEN
    RAISE EXCEPTION 'not_delivered' USING ERRCODE = '55000', HINT = 'The package was never delivered, so there is nothing to send back.';
  END IF;
  -- CHANGED (OWN-10 live, 2026-12-11): a live outbound label gets a live return label (was return_label_test_only).
  IF s.label_mode IS NULL OR s.label_mode NOT IN ('test', 'live') THEN
    RAISE EXCEPTION 'return_label_unknown_mode' USING ERRCODE = '55000',
      HINT = 'The outbound label has no known mode. Arrange this return by hand.';
  END IF;
  INSERT INTO public.shipping_return_labels (order_id, shipment_id, label_mode, note, is_seed)
  VALUES (o.id, s.id, s.label_mode, v_note, COALESCE(o.is_seed, false))
  RETURNING id INTO v_id;
  INSERT INTO public.admin_audit_log (admin_id, action, target_type, target_id, details)
  VALUES (v_uid, 'declutter_admin_request_return_label', 'declutter_order', o.id::text,
          jsonb_build_object('return_id', v_id, 'shipment_id', s.id, 'note', v_note));
  RETURN jsonb_build_object('result', 'requested', 'return_id', v_id, 'state', 'requested');
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_admin_request_return_label(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_admin_request_return_label(uuid, text) TO authenticated, service_role;
