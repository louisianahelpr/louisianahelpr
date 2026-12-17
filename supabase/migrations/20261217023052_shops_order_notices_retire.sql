-- SHO-492 (Shops deep audit 12-03, lane sho-07 12-16): a shop's "New order", "Answer the new order" and "Order drops
-- soon" stayed unread (and kept warning the order drops) after the shop accepted or declined it, or it lapsed.
-- Declutter's actionable notices carry declutter_ref (Q2659) and declutter_retire_ref_notices marks them read once
-- their subject moves on; no Shops producer set the ref and no trigger watched shop_orders.
--
-- 1. shop_mark_order_held: restated VERBATIM from its newest CREATE (20261203155133_shops_ready_date_bounds_the_answer);
--    the only change is one PERFORM public.declutter_notice_ref(o.id) line before the seller's 'New order'.
-- 2. sweep_needs_you_reminders: restated VERBATIM from its newest CREATE
--    (20261209171447_q4_46_needs_you_return_and_no_show_reminders); the only change is that the shop_order step no
--    longer skips declutter_notice_ref (its ref_id is the shop order's id).
-- 3. trg_shop_orders_retire_notices: AFTER UPDATE OF status ON shop_orders, when an order LEAVES 'held' (accepted,
--    declined, withdrawn, expired), runs the existing declutter_retire_ref_notices(): the order's unread notices written
--    before this transaction are marked read. Only the seller's answer notices carry the order's id as their ref.
--
-- MONEY: none (notices only; the hold, capture and refund steps are untouched). AUTHZ: no member-callable function
-- added; grants restated as they were. REPLAY-SAFE: CREATE OR REPLACE, DROP TRIGGER IF EXISTS / CREATE TRIGGER.
-- Proof: src/test/pglite/shopsOrderNoticesRetire.pglite.mjs.

-- shop_mark_order_held: restated VERBATIM from 20261203155133; one CHANGED (SHO-492) line.
CREATE OR REPLACE FUNCTION public.shop_mark_order_held(p_session_id text, p_payment_intent_id text,
  p_amount_total integer, p_tax_cents integer, p_livemode boolean)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  o public.shop_orders;
  v_cap smallint;
  v_shop_name text;
  v_shop uuid;
  v_fee_charged boolean;
  v_won boolean;
  v_pre public.shop_items;
  v_pre_units integer;
  v_pre_home_food bigint;
  v_accept_by timestamptz;
  v_first public.shop_order_lines; -- CHANGED (SHO-244)
  v_more boolean;                  -- CHANGED (SHO-244)
BEGIN
  IF p_payment_intent_id IS NULL OR p_payment_intent_id !~ '^pi_' THEN
    RAISE EXCEPTION 'invalid_payment' USING ERRCODE = '22023';
  END IF;
  -- Lock order: the SHOP row first, then the order, the same order as
  -- shops_request_order (shop FOR SHARE, then the buyer's unpaid order), so a
  -- buyer asking again while their old page's payment lands cannot deadlock
  -- (lh-money-escrow re-review, 2026-10-18).
  SELECT shop_id INTO v_shop FROM public.shop_orders WHERE stripe_checkout_session_id = p_session_id;
  IF v_shop IS NOT NULL THEN
    PERFORM 1 FROM public.shops WHERE id = v_shop FOR UPDATE;
  END IF;
  SELECT * INTO o FROM public.shop_orders WHERE stripe_checkout_session_id = p_session_id FOR UPDATE;
  IF NOT FOUND THEN
    -- No row to record the hold on: the webhook cancels it now, and a failure
    -- there throws so Stripe redelivers the event.
    RETURN jsonb_build_object('result', 'cancel_hold', 'reason', 'order_missing');
  END IF;
  IF o.status IN ('held', 'accepted', 'handed_over', 'refunded') AND o.stripe_payment_intent_id = p_payment_intent_id THEN
    RETURN jsonb_build_object('result', 'already_held', 'order_id', o.id);
  END IF;
  IF o.status <> 'awaiting_hold' THEN
    -- The order closed while the buyer was on the page (asked again, withdrew,
    -- or the 2-hour unpaid sweep ran before a late webhook). The hold is
    -- recorded on the closed row, so shop_holds_to_release retries the cancel
    -- if the webhook's own cancel fails, and the buyer is told.
    IF o.stripe_payment_intent_id IS NULL AND o.status IN ('declined', 'expired', 'cancelled', 'superseded') THEN
      UPDATE public.shop_orders SET stripe_payment_intent_id = p_payment_intent_id, payment_livemode = p_livemode
       WHERE id = o.id;
      PERFORM public.declutter_notify(o.buyer_id, 'info', 'Order already closed',
        'This order had already closed when your payment went through, so nothing was charged and the hold on your card is released.',
        '/shops/orders', o.seller_id);
    END IF;
    RETURN jsonb_build_object('result', 'cancel_hold', 'reason', 'order_closed', 'order_id', o.id);
  END IF;
  -- Delivery (20261106180902): the page also carries the order's frozen delivery fee (0 for a pickup).
  -- H4-fee: the page carries the frozen setup fee on top of total (items + fee + tax), or, for a page opened
  -- before shop-checkout learned the fee, total alone (then nothing is claimed: not_charged).
  v_fee_charged := o.setup_fee_cents > 0 AND p_tax_cents IS NOT NULL
    AND p_amount_total + o.gift_cents IS NOT DISTINCT FROM o.items_cents + o.premium_cents + o.delivery_cents + p_tax_cents + o.setup_fee_cents;
  -- Q2105 step 2: the gift was sized on the tax shop-checkout worked out and wrote (tax_cents); a page that
  -- names any other tax does not add up.
  IF (o.gift_cents > 0 AND p_tax_cents IS DISTINCT FROM o.tax_cents)
     OR p_tax_cents IS NULL OR p_tax_cents < 0
     OR (NOT v_fee_charged AND p_amount_total + o.gift_cents IS DISTINCT FROM o.items_cents + o.premium_cents + o.delivery_cents + p_tax_cents) THEN
    UPDATE public.shop_orders SET status = 'expired', close_reason = 'amount_mismatch', closed_at = now(),
                                  stripe_payment_intent_id = p_payment_intent_id, payment_livemode = p_livemode
     WHERE id = o.id;
    PERFORM public.declutter_notify(o.buyer_id, 'info', 'Order could not go through',
      'Something did not add up with the payment for this order, so nothing was charged and the hold on your card is released. Please order again.',
      '/shops/orders', o.seller_id);
    RETURN jsonb_build_object('result', 'cancel_hold', 'reason', 'amount_mismatch', 'order_id', o.id);
  END IF;
  -- CHANGED (SHO-191, 12-03): a hold that lands after its ready date has passed (a page opened late in the evening, paid
  -- after midnight) goes back at no cost; no shop can answer for a day that is over. Preorders check their own date below.
  IF o.preorder_item_id IS NULL AND o.ready_date < public.shop_local_today() THEN
    UPDATE public.shop_orders SET status = 'expired', close_reason = 'order_closed', closed_at = now(),
                                  stripe_payment_intent_id = p_payment_intent_id, payment_livemode = p_livemode
     WHERE id = o.id;
    PERFORM public.declutter_notify(o.buyer_id, 'info', 'Order could not go through',
      'Your ready date passed before the shop could answer, so nothing was charged and the hold on your card is released.',
      '/shops/' || o.shop_id::text, o.seller_id);
    RETURN jsonb_build_object('result', 'cancel_hold', 'reason', 'ready_date_passed', 'order_id', o.id);
  END IF;
  -- The day may have filled while the buyer was on the page. The shop row is
  -- locked so two holds landing at once cannot both take the last slot.
  SELECT daily_order_cap, name INTO v_cap, v_shop_name FROM public.shops WHERE id = o.shop_id FOR UPDATE;
  -- Preorders (20261108184654): a preorder is never counted against the day (shop_day_count skips them), so its
  -- own ready-by date is never "full".
  IF o.preorder_item_id IS NULL AND v_cap IS NOT NULL
     AND public.shop_day_count(o.seller_id, o.ready_date, ARRAY['held', 'accepted', 'handed_over']) >= v_cap THEN
    UPDATE public.shop_orders SET status = 'expired', close_reason = 'day_full', closed_at = now(),
                                  stripe_payment_intent_id = p_payment_intent_id, payment_livemode = p_livemode
     WHERE id = o.id;
    PERFORM public.declutter_notify(o.buyer_id, 'info', 'That day filled up',
      'Another order took the last spot that day, so nothing was charged and the hold on your card was released. Pick another day.',
      '/shops/' || o.shop_id::text, o.seller_id);
    RETURN jsonb_build_object('result', 'cancel_hold', 'reason', 'day_full', 'order_id', o.id);
  END IF;
  -- Preorders: the item row is locked (every preorder hold of this item queues here), then the preorder must still be
  -- open (not missed, not past its goal deadline or ready-by) and the cap must still fit this order. Otherwise the hold
  -- goes back at no cost.
  IF o.preorder_item_id IS NOT NULL THEN
    SELECT * INTO v_pre FROM public.shop_items WHERE id = o.preorder_item_id FOR UPDATE;
    v_pre_units := public.shop_preorder_units(o.preorder_item_id, false);
    IF v_pre.id IS NULL OR v_pre.preorder_ready_by IS DISTINCT FROM o.ready_date OR v_pre.preorder_goal_missed_at IS NOT NULL
       OR v_pre.preorder_ready_by < public.shop_local_today()
       OR (v_pre.preorder_goal_by IS NOT NULL AND v_pre.preorder_goal_by < public.shop_local_today())
       OR (v_pre.preorder_cap IS NOT NULL
           AND v_pre_units + (SELECT COALESCE(sum(l.quantity), 0)::integer FROM public.shop_order_lines l WHERE l.order_id = o.id) > v_pre.preorder_cap) THEN
      UPDATE public.shop_orders SET status = 'expired', close_reason = 'order_closed', closed_at = now(),
                                    stripe_payment_intent_id = p_payment_intent_id, payment_livemode = p_livemode
       WHERE id = o.id;
      PERFORM public.declutter_notify(o.buyer_id, 'info', 'Preorder closed',
        'This preorder filled up or closed while you were paying, so nothing was charged and the hold on your card is released.',
        '/shops/' || o.shop_id::text, o.seller_id);
      RETURN jsonb_build_object('result', 'cancel_hold', 'reason', 'preorder_closed', 'order_id', o.id);
    END IF;
    -- Q345: a block between the buyer and the shop since the preorder was asked for: never accepted (accepting it is
    -- the shop's yes), the hold goes back at no cost, and the words say nothing of who blocked whom. A refusal, not a
    -- RAISE: this runs in the webhook, where the hold must still be released (hireRefusedAcrossBlock: CANCEL_HOLD_HIRES).
    IF public.are_users_blocked(o.buyer_id, o.seller_id) THEN
      UPDATE public.shop_orders SET status = 'expired', close_reason = 'order_closed', closed_at = now(),
                                    stripe_payment_intent_id = p_payment_intent_id, payment_livemode = p_livemode
       WHERE id = o.id;
      PERFORM public.declutter_notify(o.buyer_id, 'info', 'Preorder closed',
        'This preorder can''t go through, so nothing was charged and the hold on your card is released.',
        '/shops/orders', o.seller_id);
      RETURN jsonb_build_object('result', 'cancel_hold', 'reason', 'order_closed', 'order_id', o.id);
    END IF;
    -- S003 (Shops audit 11-12, High): the hold IS the shop's yes for a preorder, so it runs shops_accept_order's
    -- checks here: the shop not hidden, the owner able to sell (shop_owner_sell_block_reason), the buyer not banned,
    -- and the home-food yearly limit with THIS order in it (sales so far + accepted orders not yet charged + this
    -- order's home-food lines <= the cap; the shop row is locked above, so two holds cannot both fit). Any miss: the
    -- hold goes back at no cost, in words that never say which check failed.
    SELECT COALESCE(sum(l.line_cents), 0) INTO v_pre_home_food FROM public.shop_order_lines l
     WHERE l.order_id = o.id AND l.kind = 'home_food';
    IF EXISTS (SELECT 1 FROM public.shops s WHERE s.id = o.shop_id AND s.hidden_at IS NOT NULL)
       OR public.shop_owner_sell_block_reason(o.seller_id) IS NOT NULL
       OR o.buyer_id IS NULL
       OR EXISTS (SELECT 1 FROM public.profiles pr
                   WHERE pr.user_id = o.buyer_id
                     AND pr.ban_status IN ('banned', 'temp_banned', 'permanently_banned')
                     AND (pr.ban_status <> 'temp_banned' OR pr.auto_suspended_until IS NULL OR pr.auto_suspended_until > now()))
       OR (v_pre_home_food > 0 AND (
             (SELECT c.cap_cents FROM public.shop_cottage_settings c WHERE c.id) IS NULL
             OR public.shop_cottage_sales_cents(o.seller_id)
                + (SELECT COALESCE(sum(ol.line_cents), 0) FROM public.shop_orders x
                     JOIN public.shop_order_lines ol ON ol.order_id = x.id AND ol.kind = 'home_food'
                    WHERE x.seller_id = o.seller_id AND x.status = 'accepted' AND x.captured_at IS NULL AND x.id <> o.id)
                -- S033: "equal $100,000 or more" ends the exemption, so reaching the limit is refused too.
                + v_pre_home_food >= (SELECT c.cap_cents FROM public.shop_cottage_settings c WHERE c.id))) THEN
      UPDATE public.shop_orders SET status = 'expired', close_reason = 'order_closed', closed_at = now(),
                                    stripe_payment_intent_id = p_payment_intent_id, payment_livemode = p_livemode
       WHERE id = o.id;
      PERFORM public.declutter_notify(o.buyer_id, 'info', 'Preorder closed',
        'This preorder can''t go through, so nothing was charged and the hold on your card is released.',
        '/shops/orders', o.seller_id);
      RETURN jsonb_build_object('result', 'cancel_hold', 'reason', 'order_closed', 'order_id', o.id);
    END IF;
  END IF;
  -- H4-fee: the one-winner claim. Lost (the account paid the fee elsewhere while the buyer was on the page): the hold
  -- goes back at no cost and the buyer orders again without it, so the fee is never charged twice.
  IF v_fee_charged THEN
    UPDATE public.profiles
       SET onboarding_fee_paid = true, onboarding_fee_charged_at = now()
     WHERE user_id = o.buyer_id AND onboarding_fee_paid IS NOT TRUE
    RETURNING onboarding_fee_paid INTO v_won;
    IF v_won IS NOT TRUE THEN
      UPDATE public.shop_orders SET status = 'expired', close_reason = 'amount_mismatch', closed_at = now(),
                                    setup_fee_state = 'paid_elsewhere',
                                    stripe_payment_intent_id = p_payment_intent_id, payment_livemode = p_livemode
       WHERE id = o.id;
      PERFORM public.declutter_notify(o.buyer_id, 'info', 'Please order again',
        'You already paid the one-time account setup fee, so this order''s page should not have included it. Nothing was charged and the hold on your card is released. Order again and the fee will not be on it.',
        '/shops/' || o.shop_id::text, o.seller_id);
      RETURN jsonb_build_object('result', 'cancel_hold', 'reason', 'setup_fee_paid_elsewhere', 'order_id', o.id);
    END IF;
  END IF;
  -- CHANGED (SHO-191): the shop answers within 24 hours or by the end of the ready date, whichever comes first, so an
  -- order is never accepted (and charged) for a day that is already over. A preorder is accepted at once below.
  v_accept_by := CASE WHEN o.preorder_item_id IS NULL
                      THEN LEAST(now() + interval '24 hours', ((o.ready_date + 1)::timestamp AT TIME ZONE 'America/Chicago'))
                      ELSE now() + interval '24 hours' END;
  UPDATE public.shop_orders
     SET status = 'held', stripe_payment_intent_id = p_payment_intent_id, payment_livemode = p_livemode,
         tax_cents = p_tax_cents,
         -- H4-fee: total_cents stays the sale; the fee lives in setup_fee_cents.
         total_cents = p_amount_total + o.gift_cents - CASE WHEN v_fee_charged THEN o.setup_fee_cents ELSE 0 END,
         setup_fee_state = CASE WHEN v_fee_charged THEN 'claimed' WHEN o.setup_fee_cents > 0 THEN 'not_charged' ELSE NULL END,
         held_at = now(), accept_by = v_accept_by
   WHERE id = o.id;
  -- Preorders: the shop said yes when it opened the preorder, so the order is accepted at once and the webhook captures
  -- it right away (shop_captures_due picks up a capture that did not answer): the buyer pays in full at order (owner
  -- 11-08).
  IF o.preorder_item_id IS NOT NULL THEN
    UPDATE public.shop_orders SET status = 'accepted', accepted_at = now() WHERE id = o.id;
    PERFORM public.declutter_notify(o.seller_id, 'new_offers', 'New preorder',
      format('A new preorder for "%s" came in, ready by %s.', v_pre.title, to_char(o.ready_date, 'FMMonth FMDD')),
      '/shops/dashboard', o.buyer_id);
    RETURN jsonb_build_object('result', 'held', 'order_id', o.id, 'preorder', true);
  END IF;
  -- CHANGED (SHO-244 / SHO-222): the shop's push and email say what was ordered, what the shop gets for it and the
  -- answer-by time (Louisiana), and what "drops" means. The amount is the shop's own (items, plus its own delivery fee),
  -- the figure the dashboard card shows, never the buyer's total.
  SELECT * INTO v_first FROM public.shop_order_lines WHERE order_id = o.id ORDER BY id LIMIT 1;
  v_more := EXISTS (SELECT 1 FROM public.shop_order_lines WHERE order_id = o.id AND id <> v_first.id);
  PERFORM public.declutter_notice_ref(o.id); -- CHANGED (SHO-492): retired once the shop answers
  PERFORM public.declutter_notify(o.seller_id, 'new_offers', 'New order',
    format('New order: %s × "%s"%s for %s, $%s for you. Accept or decline by %s %s, or it''s cancelled and the buyer isn''t charged.',
           v_first.quantity, v_first.title, CASE WHEN v_more THEN ' and more' ELSE '' END,
           to_char(o.ready_date, 'FMMonth FMDD'),
           to_char((o.items_cents + CASE WHEN o.fulfillment = 'shop_delivers' THEN COALESCE(o.delivery_cents, 0) ELSE 0 END) / 100.0, 'FM999999990.00'),
           to_char(v_accept_by AT TIME ZONE 'America/Chicago', 'FMDy'),
           to_char(v_accept_by AT TIME ZONE 'America/Chicago', 'FMHH12:MI AM')),
    '/shops/dashboard', o.buyer_id);
  PERFORM public.declutter_notify(o.buyer_id, 'info', 'Order sent',
    CASE WHEN v_accept_by < now() + interval '24 hours'
         THEN format('Your card is held, not charged. %s has until the end of %s to accept; you are charged only if they do.',
                     COALESCE(v_shop_name, 'The shop'), to_char(o.ready_date, 'FMMonth FMDD'))
         ELSE format('Your card is held, not charged. %s has 24 hours to accept; you are charged only if they do.', COALESCE(v_shop_name, 'The shop'))
    END,
    '/shops/orders', o.seller_id);
  RETURN jsonb_build_object('result', 'held', 'order_id', o.id);
END;
$fn$;
REVOKE ALL ON FUNCTION public.shop_mark_order_held(text, text, integer, integer, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.shop_mark_order_held(text, text, integer, integer, boolean) TO service_role;

-- sweep_needs_you_reminders: restated VERBATIM from 20261209171447; one CHANGED (SHO-492) block.
CREATE OR REPLACE FUNCTION public.sweep_needs_you_reminders(p_now timestamptz DEFAULT now())
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  r record;
  v_sent integer := 0;
  v_rung smallint;
  v_day_start timestamptz := date_trunc('day', p_now AT TIME ZONE 'America/Chicago') AT TIME ZONE 'America/Chicago';
  v_by text;
  v_title text;
  v_body text;
  -- CHANGED (SHO-226): the last half hour before quiet hours (8:20 to 8:50 PM Louisiana time), and when they end.
  v_last_call boolean := (p_now AT TIME ZONE 'America/Chicago')::time >= time '20:20';
  v_night_end timestamptz := (((p_now AT TIME ZONE 'America/Chicago')::date + 1) + time '08:00') AT TIME ZONE 'America/Chicago';
BEGIN
  IF public.needs_you_reminder_quiet(p_now) THEN
    RETURN 0;
  END IF;

  FOR r IN
    -- An open offer: the side it waits on answers by respond_by.
    SELECT 'offer'::text AS step, o.id AS ref_id, o.respond_by AS deadline,
           CASE WHEN o.awaiting = 'seller' THEN o.seller_id ELSE o.buyer_id END AS to_id,
           CASE WHEN o.awaiting = 'seller' THEN o.buyer_id ELSE o.seller_id END AS other_id,
           o.awaiting AS side,
           COALESCE(NULLIF(btrim(i.title), ''), 'your Declutter item') AS what,
           -- CHANGED (DEC-461): the order a notice is about (none for an offer).
           NULL::uuid AS order_id
      FROM public.declutter_offers o
      LEFT JOIN public.declutter_items i ON i.id = o.item_id
     WHERE o.status = 'open' AND o.awaiting IN ('seller', 'buyer')
       AND o.respond_by IS NOT NULL AND o.respond_by > p_now AND o.respond_by <= p_now + interval '12 hours'
       AND COALESCE(o.is_seed, false) = false
    UNION ALL
    -- A refund request waiting on the seller's answer, or a refund offer waiting on the buyer's.
    SELECT CASE WHEN q.status = 'open' THEN 'refund_answer' ELSE 'refund_offer' END,
           q.id,
           CASE WHEN q.status = 'open' THEN q.answer_by ELSE q.offer_answer_by END,
           CASE WHEN q.status = 'open' THEN d.seller_id ELSE d.buyer_id END,
           CASE WHEN q.status = 'open' THEN d.buyer_id ELSE d.seller_id END,
           CASE WHEN q.status = 'open' THEN 'seller' ELSE 'buyer' END,
           COALESCE((SELECT NULLIF(btrim(i2.title), '') FROM public.declutter_cart_items c
                       JOIN public.declutter_items i2 ON i2.id = c.item_id
                      WHERE c.order_id = d.id ORDER BY c.created_at, c.id LIMIT 1), 'your Declutter item'),
           d.id -- CHANGED (DEC-461)
      FROM public.declutter_refund_requests q
      JOIN public.declutter_orders d ON d.id = q.order_id
     WHERE COALESCE(q.is_seed, false) = false
       AND ((q.status = 'open' AND q.answer_by > p_now AND q.answer_by <= p_now + interval '12 hours')
         OR (q.status = 'offered' AND q.offer_answer_by > p_now AND q.offer_answer_by <= p_now + interval '12 hours'))
    UNION ALL
    -- CHANGED (DEC-242): an item coming back on a full refund ('returning') goes to our team at
    -- declutter_return_backstop_at. Before then, the side the return waits on: the buyer while a drop-off has no photo
    -- or a collect has no address, else the seller (the item is at their door, or it is theirs to collect).
    SELECT 'refund_return', q.id, public.declutter_return_backstop_at(q),
           CASE WHEN (q.return_way = 'drop_off' AND q.return_dropped_off_at IS NULL)
                  OR (q.return_way = 'collect' AND q.return_address IS NULL) THEN d.buyer_id ELSE d.seller_id END,
           CASE WHEN (q.return_way = 'drop_off' AND q.return_dropped_off_at IS NULL)
                  OR (q.return_way = 'collect' AND q.return_address IS NULL) THEN d.seller_id ELSE d.buyer_id END,
           CASE WHEN (q.return_way = 'drop_off' AND q.return_dropped_off_at IS NULL)
                  OR (q.return_way = 'collect' AND q.return_address IS NULL) THEN 'buyer' ELSE 'seller' END
             || ':' || q.return_way,
           COALESCE((SELECT NULLIF(btrim(i2.title), '') FROM public.declutter_cart_items c
                       JOIN public.declutter_items i2 ON i2.id = c.item_id
                      WHERE c.order_id = d.id ORDER BY c.created_at, c.id LIMIT 1), 'your Declutter item'),
           d.id
      FROM public.declutter_refund_requests q
      JOIN public.declutter_orders d ON d.id = q.order_id
     WHERE COALESCE(q.is_seed, false) = false
       AND q.status = 'returning' AND q.return_way IN ('drop_off', 'collect') AND q.returned_at IS NULL
       AND public.declutter_return_backstop_at(q) > p_now
       AND public.declutter_return_backstop_at(q) <= p_now + interval '12 hours'
    UNION ALL
    -- CHANGED (DEC-242): the buyer said the seller didn't show (or deliver). The seller has until no_show_answer_by to
    -- answer, or declutter_handover_sweep (e) refunds the buyer in full and gives the seller a strike. Answered = an
    -- open problem on the order, as the sweep reads it.
    SELECT 'no_show_answer', d.id, h.no_show_answer_by, d.seller_id, d.buyer_id,
           CASE WHEN d.handover = 'seller_delivery' THEN 'seller:delivery' ELSE 'seller:pickup' END,
           COALESCE((SELECT NULLIF(btrim(i2.title), '') FROM public.declutter_cart_items c
                       JOIN public.declutter_items i2 ON i2.id = c.item_id
                      WHERE c.order_id = d.id ORDER BY c.created_at, c.id LIMIT 1), 'your Declutter item'),
           d.id
      FROM public.declutter_handovers h
      JOIN public.declutter_orders d ON d.id = h.order_id
     WHERE d.status = 'paid' AND d.is_seed IS NOT TRUE
       AND h.no_show_reported_at IS NOT NULL
       AND h.no_show_answer_by > p_now AND h.no_show_answer_by <= p_now + interval '12 hours'
       AND NOT EXISTS (SELECT 1 FROM public.declutter_problems p WHERE p.order_id = d.id AND p.status = 'open')
    UNION ALL
    -- S016 (Shops audit 11-12): a Shops order waiting on the shop's answer by accept_by (24 h after the hold), or it drops.
    SELECT 'shop_order', so.id, so.accept_by, so.seller_id, so.buyer_id, 'seller',
           COALESCE(NULLIF(btrim(sh.name), ''), 'your shop'),
           NULL::uuid -- CHANGED (DEC-461)
      FROM public.shop_orders so
      JOIN public.shops sh ON sh.id = so.shop_id
     WHERE so.status = 'held' AND so.accept_by IS NOT NULL
       AND so.accept_by > p_now
       -- CHANGED (SHO-226): or, at last call, an order whose remaining rung windows fall overnight.
       AND (so.accept_by <= p_now + interval '12 hours'
            OR (v_last_call AND so.accept_by <= v_night_end + interval '2 hours'))
       AND COALESCE(so.is_seed, false) = false
  LOOP
    CONTINUE WHEN r.to_id IS NULL;
    IF r.deadline <= p_now + interval '2 hours' THEN
      v_rung := 2;
    ELSIF r.step = 'shop_order' AND v_last_call AND r.deadline <= v_night_end THEN
      -- CHANGED (SHO-226): its last 2 hours are all overnight, so "Order drops soon" goes now.
      v_rung := 2;
    ELSIF r.step = 'shop_order' AND v_last_call AND r.deadline <= v_night_end + interval '30 minutes'
          AND EXISTS (SELECT 1 FROM public.needs_you_reminder_sends s
                       WHERE s.user_id = r.to_id AND s.step = r.step AND s.ref_id = r.ref_id
                         AND s.deadline = r.deadline AND s.rung >= 1) THEN
      -- CHANGED (SHO-226, review): it drops by 8:30 AM, so the morning would leave minutes (or, by 8:02, no run at
      -- all) for "Order drops soon". Once "Answer the new order" is out, it goes at the next last-call run instead.
      v_rung := 2;
    ELSE
      v_rung := 1;
    END IF;
    CONTINUE WHEN EXISTS (SELECT 1 FROM public.needs_you_reminder_sends s
                           WHERE s.user_id = r.to_id AND s.step = r.step AND s.ref_id = r.ref_id
                             AND s.deadline = r.deadline AND s.rung >= v_rung);
    -- At most 2 per member per item per Louisiana day (a reset deadline does not buy more).
    CONTINUE WHEN (SELECT count(*) FROM public.needs_you_reminder_sends s
                    WHERE s.user_id = r.to_id AND s.step = r.step AND s.ref_id = r.ref_id
                      AND s.sent_at >= v_day_start) >= 2;

    v_by := to_char(r.deadline AT TIME ZONE 'America/Chicago', 'FMHH12:MI AM')
            || CASE WHEN (r.deadline AT TIME ZONE 'America/Chicago')::date = (p_now AT TIME ZONE 'America/Chicago')::date
                    THEN ' today' ELSE ' tomorrow' END;
    IF r.step = 'offer' THEN
      v_title := CASE WHEN v_rung = 1 THEN 'Answer the offer' ELSE 'Offer closes soon' END;
      v_body := CASE WHEN r.side = 'seller'
        THEN format('An offer on "%s" is waiting on you. Next: accept, counter or decline by %s, or it expires.', r.what, v_by)
        ELSE format('The seller answered your offer on "%s". Next: accept, counter or decline by %s, or it expires.', r.what, v_by) END;
    ELSIF r.step = 'shop_order' THEN
      v_title := CASE WHEN v_rung = 1 THEN 'Answer the new order' ELSE 'Order drops soon' END;
      v_body := format('A new order at %s is waiting on you. Next: accept or decline it by %s, or it drops and the buyer''s hold is released.', r.what, v_by);
    ELSIF r.step = 'refund_answer' THEN
      v_title := CASE WHEN v_rung = 1 THEN 'Answer the refund request' ELSE 'Refund request closes soon' END;
      v_body := format('The buyer asked for a refund on "%s". Next: answer by %s, or our team decides.', r.what, v_by);
    ELSIF r.step = 'refund_offer' THEN -- CHANGED (DEC-242): was the ELSE; two steps follow it now
      v_title := CASE WHEN v_rung = 1 THEN 'Answer the refund offer' ELSE 'Refund offer closes soon' END;
      v_body := format('The seller offered part of a refund on "%s". Next: take it or ask our team to decide by %s, or our team decides.', r.what, v_by);
    ELSIF r.step = 'refund_return' THEN
      -- CHANGED (DEC-242)
      IF r.side = 'buyer:drop_off' THEN
        v_title := CASE WHEN v_rung = 1 THEN 'Bring the item back' ELSE 'Return closes soon' END;
        v_body := format('Your refund on "%s" waits on the item going back. Next: drop it off at the seller''s address and take the photo there by %s, or our team decides.', r.what, v_by);
      ELSIF r.side = 'buyer:collect' THEN
        v_title := CASE WHEN v_rung = 1 THEN 'Send your return address' ELSE 'Return closes soon' END;
        v_body := format('The seller is coming to get "%s". Next: send the address they pick it up from by %s, or our team decides.', r.what, v_by);
      ELSIF r.side = 'seller:collect' THEN
        v_title := CASE WHEN v_rung = 1 THEN 'Pick up the return' ELSE 'Return closes soon' END;
        v_body := format('You said you''d pick up "%s" from the buyer. Next: get it and tap I got it back by %s, or our team decides.', r.what, v_by);
      ELSE
        v_title := CASE WHEN v_rung = 1 THEN 'Confirm the return' ELSE 'Return closes soon' END;
        v_body := format('The buyer dropped off "%s" at your address. Next: tap I got it back by %s, or our team decides.', r.what, v_by);
      END IF;
    ELSIF r.step = 'no_show_answer' THEN
      -- CHANGED (DEC-242)
      v_title := CASE WHEN v_rung = 1 THEN 'Answer the no-show report' ELSE 'No-show answer due soon' END;
      v_body := format(CASE WHEN r.side = 'seller:delivery'
          THEN 'The buyer says "%s" wasn''t delivered. Next: answer by %s, or the buyer gets everything back and it counts against you.'
          ELSE 'The buyer says you didn''t show for "%s". Next: answer by %s, or the buyer gets everything back and it counts against you.' END,
        r.what, v_by);
    END IF;

    BEGIN
      INSERT INTO public.needs_you_reminder_sends (user_id, step, ref_id, deadline, rung, sent_at)
      VALUES (r.to_id, r.step, r.ref_id, r.deadline, v_rung, p_now);
      -- CHANGED (DEC-461): each notice opens the thing it is about and is retired once that moves on
      -- (declutter_notice_ref -> declutter_retire_ref_notices). The order is set for THIS notice only, so an earlier
      -- order in the same run never lends its &order= to a later one.
      PERFORM public.declutter_notice_about(r.order_id);
      -- CHANGED (SHO-492): the shop's order reminders carry the order too (ref_id = shop_orders.id), so
      -- trg_shop_orders_retire_notices marks them read once the order leaves 'held'.
      PERFORM public.declutter_notice_ref(CASE WHEN r.step = 'no_show_answer' THEN r.order_id ELSE r.ref_id END);
      IF r.step = 'offer' THEN
        PERFORM public.declutter_notify_strict(r.to_id, 'declutter_offers', v_title, v_body,
          CASE WHEN r.side = 'seller' THEN '/declutter?tab=selling' ELSE '/declutter?tab=buying' END, r.other_id);
      ELSIF r.step = 'shop_order' THEN
        -- Filed under the shop's Orders switch (declutter_notice_type: a /shops link is a Shops kind).
        PERFORM public.declutter_notify_strict(r.to_id, 'new_offers', v_title, v_body, '/shops/dashboard', r.other_id);
      ELSIF r.step = 'no_show_answer' THEN
        -- CHANGED (DEC-242)
        PERFORM public.declutter_notify_strict(r.to_id, 'declutter_pickups', v_title, v_body, '/declutter?tab=selling', r.other_id);
      ELSE
        PERFORM public.declutter_notify_strict(r.to_id, 'declutter_refunds', v_title, v_body,
          CASE WHEN r.side LIKE 'seller%' THEN '/declutter?tab=selling' ELSE '/declutter?tab=buying' END, r.other_id);
      END IF;
      PERFORM public.declutter_notice_about(NULL); -- CHANGED (DEC-461)
      v_sent := v_sent + 1;
    EXCEPTION WHEN OTHERS THEN
      -- The claim above rolls back with the notice, so the next run retries; recorded where ops reads.
      PERFORM public.log_cron_defect('sweep_needs_you_reminders', r.step || ':' || r.ref_id::text, SQLERRM,
        jsonb_build_object('user_id', r.to_id, 'step', r.step, 'ref_id', r.ref_id, 'rung', v_rung));
    END;
  END LOOP;
  RETURN v_sent;
END;
$function$;
REVOKE ALL ON FUNCTION public.sweep_needs_you_reminders(timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sweep_needs_you_reminders(timestamptz) TO service_role;

DROP TRIGGER IF EXISTS trg_shop_orders_retire_notices ON public.shop_orders;
CREATE TRIGGER trg_shop_orders_retire_notices
  AFTER UPDATE OF status ON public.shop_orders
  FOR EACH ROW WHEN (OLD.status = 'held' AND NEW.status IS DISTINCT FROM 'held')
  EXECUTE FUNCTION public.declutter_retire_ref_notices();
