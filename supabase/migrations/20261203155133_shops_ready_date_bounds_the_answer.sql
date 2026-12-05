-- SHO-191 (deep audit 12-03, money): a shop could accept an order after its ready date had passed, then report the
-- buyer as a no-show (buyer charged in full plus a strike).
--
-- shop_mark_order_held set accept_by = now() + 24 hours for every order, whatever its ready date. Same-day orders are
-- allowed until closing time and next-day orders can be placed in the evening, so a shop could accept on Dec 4 an
-- order whose ready date was Dec 3. The card was charged for a day already over, the cancel window was already shut,
-- and shops_report_no_show only waited for the ready date to end, so the shop could report a no-show at once.
--
-- Fix (restated from their newest bodies; only the CHANGED lines differ):
--   1. shop_mark_order_held (20261112075702): accept_by = the earlier of 24 hours and the end of the ready date
--      (America/Chicago) for a non-preorder; a hold that lands after the ready date passed goes back at no cost
--      (cancel_hold, reason ready_date_passed) with a plain notice. The New order / Order sent notices name the
--      shorter window when it applies.
--   2. shops_accept_order (20261112075702): refuses once the ready date is over (ready_date_passed), a backstop for
--      orders held before this migration.
--   3. shops_report_no_show (20261112084138): refuses for an order accepted after its ready date ended
--      (accepted_after_ready_date). Accepted the same morning is still fine (lead fix: not the START of the day).
--   4. shop_order_sweep (20261018164442): its two notices say "in time", not "in 24 hours".
-- Replay-safe: CREATE OR REPLACE only.
-- Proof: src/test/pglite/shopsReadyDateBoundsTheAnswer.pglite.mjs (red with NEW_MIGRATION=skip).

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
  PERFORM public.declutter_notify(o.seller_id, 'new_offers', 'New order',
    -- CHANGED (SHO-191): the notice names the shorter window when the ready date ends first.
    CASE WHEN v_accept_by < now() + interval '24 hours'
         THEN format('A new order for %s is waiting. Accept or decline it by the end of %s, or it drops.',
                     to_char(o.ready_date, 'FMMonth FMDD'), to_char(o.ready_date, 'FMMonth FMDD'))
         ELSE format('A new order for %s is waiting. Accept or decline it within 24 hours, or it drops.', to_char(o.ready_date, 'FMMonth FMDD'))
    END,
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

CREATE OR REPLACE FUNCTION public.shops_accept_order(p_order_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  o public.shop_orders;
  v_cap smallint;
  l record;
  v_block text;
  v_home_food bigint;
  v_cottage_cap bigint;
BEGIN
  PERFORM public.require_feature('shops');
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO o FROM public.shop_orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND OR o.seller_id IS DISTINCT FROM v_uid THEN
    RAISE EXCEPTION 'order_not_found' USING ERRCODE = 'PT404';
  END IF;
  IF o.status = 'accepted' THEN
    -- A retry after the capture step failed to answer: the edge function captures again (idempotent).
    -- Not re-checked for a block made since: the order was accepted (hired) before it, as for every hire.
    RETURN jsonb_build_object('result', 'already_accepted', 'order_id', o.id, 'captured', o.captured_at IS NOT NULL);
  END IF;
  IF o.status <> 'held' THEN
    RAISE EXCEPTION 'order_not_open' USING ERRCODE = '55000', HINT = 'This order is no longer waiting for an answer.';
  END IF;
  IF now() > o.accept_by THEN
    RAISE EXCEPTION 'order_expired' USING ERRCODE = '55000', HINT = 'The time to accept has passed.';
  END IF;
  -- CHANGED (SHO-191, 12-03): never accept (and charge) an order whose ready date is over, whatever accept_by says
  -- (orders held before 20261203155133 still carry a flat 24 hours).
  IF public.shop_local_today() > o.ready_date THEN
    RAISE EXCEPTION 'ready_date_passed' USING ERRCODE = '55000',
      HINT = 'This order''s ready date has passed. Decline it so the buyer''s hold is released.';
  END IF;
  -- The maker must be able to be paid at handover (L3: payout setup) and in good standing.
  v_block := public.shop_owner_sell_block_reason(v_uid);
  IF v_block IS NOT NULL THEN
    RAISE EXCEPTION '%', v_block USING ERRCODE = '42501';
  END IF;
  -- The buyer must still be able to buy from this maker (a block or a ban
  -- since the order was sent): the maker declines instead, and the hold drops.
  -- A block is refused on its own, before any write, with the code every hire
  -- RPC uses (Q345, hireRefusedAcrossBlock; its words never say who blocked).
  IF public.are_users_blocked(v_uid, o.buyer_id) THEN
    RAISE EXCEPTION 'applicant_blocked' USING ERRCODE = '42501',
      HINT = 'This order can no longer be accepted. Decline it so the buyer''s hold is released.';
  END IF;
  IF o.buyer_id IS NULL OR EXISTS (
       SELECT 1 FROM public.profiles pr
        WHERE pr.user_id = o.buyer_id
          AND pr.ban_status IN ('banned', 'temp_banned', 'permanently_banned')
          AND (pr.ban_status <> 'temp_banned' OR pr.auto_suspended_until IS NULL OR pr.auto_suspended_until > now())) THEN
    RAISE EXCEPTION 'buyer_unavailable' USING ERRCODE = '55000',
      HINT = 'This order can no longer be accepted. Decline it so the buyer''s hold is released.';
  END IF;
  -- Every accept of this shop is serialized on the shop row (FOR UPDATE), so
  -- two accepts at once cannot both take the day's last slot (L22) or both
  -- fit under the home-food yearly limit (L8). Only accepted orders count now.
  SELECT daily_order_cap INTO v_cap FROM public.shops WHERE id = o.shop_id FOR UPDATE;
  -- A shop Louisiana Helpr hid takes no money (lh-authz-rls review, 2026-10-18).
  IF EXISTS (SELECT 1 FROM public.shops WHERE id = o.shop_id AND hidden_at IS NOT NULL) THEN
    RAISE EXCEPTION 'shop_hidden' USING ERRCODE = '42501',
      HINT = 'Louisiana Helpr hid your shop, so it cannot accept orders. Decline them so the buyers'' holds are released.';
  END IF;
  IF v_cap IS NOT NULL AND public.shop_day_count(v_uid, o.ready_date, ARRAY['accepted', 'handed_over']) >= v_cap THEN
    RAISE EXCEPTION 'day_full' USING ERRCODE = '55000', HINT = 'You already accepted your most orders for that day.';
  END IF;
  -- L8 at acceptance: sales already counted + accepted orders not yet charged
  -- + this order's home-food lines must stay within the yearly limit.
  SELECT COALESCE(sum(line_cents), 0) INTO v_home_food FROM public.shop_order_lines
   WHERE order_id = o.id AND kind = 'home_food';
  IF v_home_food > 0 THEN
    SELECT c.cap_cents INTO v_cottage_cap FROM public.shop_cottage_settings c WHERE c.id;
    IF v_cottage_cap IS NULL OR public.shop_cottage_sales_cents(v_uid)
         + (SELECT COALESCE(sum(ol.line_cents), 0) FROM public.shop_orders x
              JOIN public.shop_order_lines ol ON ol.order_id = x.id AND ol.kind = 'home_food'
             WHERE x.seller_id = v_uid AND x.status = 'accepted' AND x.captured_at IS NULL AND x.id <> o.id)
         -- S033 (Shops audit 11-12): the exemption ends when sales "equal $100,000 or more" (La. R.S. 40:4.9(B), Act 801
         -- of 2026), so an order may only bring the year's home-food sales to just under the limit, never to it.
         + v_home_food >= v_cottage_cap THEN
      RAISE EXCEPTION 'cottage_limit_reached' USING ERRCODE = '55000',
        HINT = 'Accepting this order would go over your yearly home-food sales limit. Decline it so the buyer''s hold is released.';
    END IF;
  END IF;
  -- L20: stock is taken at acceptance, items locked in id order (no deadlock between two accepts).
  FOR l IN
    SELECT ol.item_id, ol.quantity, i.stock_count, i.title
      FROM public.shop_order_lines ol JOIN public.shop_items i ON i.id = ol.item_id
     WHERE ol.order_id = o.id
     ORDER BY ol.item_id
       FOR UPDATE OF i
  LOOP
    IF l.stock_count IS NOT NULL AND l.stock_count < l.quantity THEN
      RAISE EXCEPTION 'out_of_stock' USING ERRCODE = '55000',
        HINT = format('You have %s of "%s" left; this order needs %s.', l.stock_count, l.title, l.quantity);
    END IF;
  END LOOP;
  -- Variants: each combination's own stock, locked in id order after the items.
  FOR l IN
    SELECT ol.variant_id, ol.quantity, v.stock_count, ol.title
      FROM public.shop_order_lines ol JOIN public.shop_item_variants v ON v.id = ol.variant_id
     WHERE ol.order_id = o.id
     ORDER BY ol.variant_id
       FOR UPDATE OF v
  LOOP
    IF l.stock_count IS NOT NULL AND l.stock_count < l.quantity THEN
      RAISE EXCEPTION 'out_of_stock' USING ERRCODE = '55000',
        HINT = format('You have %s of "%s" left; this order needs %s.', l.stock_count, l.title, l.quantity);
    END IF;
  END LOOP;
  UPDATE public.shop_item_variants v SET stock_count = v.stock_count - ol.quantity, updated_at = now()
    FROM public.shop_order_lines ol
   WHERE ol.order_id = o.id AND ol.variant_id = v.id AND v.stock_count IS NOT NULL;
  -- An item with variants takes its stock from them (shop_items_variant_rollup).
  UPDATE public.shop_items i SET stock_count = i.stock_count - ol.quantity, updated_at = now()
    FROM public.shop_order_lines ol
   WHERE ol.order_id = o.id AND ol.item_id = i.id AND i.stock_count IS NOT NULL AND ol.variant_id IS NULL;
  UPDATE public.shop_orders SET status = 'accepted', accepted_at = now() WHERE id = o.id;
  RETURN jsonb_build_object('result', 'accepted', 'order_id', o.id, 'captured', false);
END;
$fn$;
REVOKE ALL ON FUNCTION public.shops_accept_order(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_accept_order(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.shops_report_no_show(p_order_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  o public.shop_orders;
  v_owed integer;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO o FROM public.shop_orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND OR o.seller_id IS DISTINCT FROM v_uid THEN
    RAISE EXCEPTION 'order_not_found' USING ERRCODE = 'PT404';
  END IF;
  o := public.shop_lock_open_charged_order(o.id, false);
  -- S004 (Shops audit 11-12, High): a Helpr-delivered order's handover is the Helpr's drop-off, not the buyer coming
  -- to the shop, so the shop can never call it the buyer's no-show (a Helpr who never came would strike the buyer and
  -- pay the shop). Only an order that fell back to pickup (no Helpr took it: helpr_unfilled_at) can be one.
  IF o.fulfillment = 'helpr_delivers' AND o.helpr_unfilled_at IS NULL THEN
    RAISE EXCEPTION 'helpr_delivery_no_show' USING ERRCODE = '55000',
      HINT = 'A Helpr delivers this order, so it can''t be a buyer no-show. If the Helpr didn''t come, report it on the order.';
  END IF;
  IF o.handover_mode <> 'in_person' THEN
    RAISE EXCEPTION 'not_in_person' USING ERRCODE = '55000',
      HINT = 'A left-out order cannot be a no-show; it finishes on its own after the ready date.';
  END IF;
  -- Only an order the shop marked ready (/code-review of shops-m3-v1 #2): a shop
  -- that never said "it's ready" cannot say the buyer failed to come for it.
  -- S049 (Shops audit 11-12): a service or at-home order has no ready tap (its step is "Mark complete"), so it can be a
  -- no-show without one, once its day is over (checked below), as a goods order needs its ready mark.
  IF NOT public.shop_order_is_service(o.id)
     AND NOT EXISTS (SELECT 1 FROM public.shop_handovers h WHERE h.order_id = o.id AND h.ready_at IS NOT NULL) THEN
    RAISE EXCEPTION 'not_ready' USING ERRCODE = '55000',
      HINT = 'Mark the order ready first. A no-show can only be reported for an order you had ready.';
  END IF;
  IF now() < ((o.ready_date + 1)::timestamp AT TIME ZONE 'America/Chicago') THEN
    RAISE EXCEPTION 'too_early_for_no_show' USING ERRCODE = '55000',
      HINT = 'You can report a no-show once the ready date is over.';
  END IF;
  -- CHANGED (SHO-191, 12-03): an order accepted after its ready date ended can't be the buyer's no-show; the buyer
  -- could not have come on a day that was over before the shop said yes. (Accepted that morning is fine.)
  IF o.accepted_at >= ((o.ready_date + 1)::timestamp AT TIME ZONE 'America/Chicago') THEN
    RAISE EXCEPTION 'accepted_after_ready_date' USING ERRCODE = '55000',
      HINT = 'This order was accepted after its ready date, so it can''t be a no-show. Cancel it so the buyer is refunded.';
  END IF;
  UPDATE public.shop_orders SET status = 'cancelled', close_reason = 'buyer_no_show', closed_at = now()
   WHERE id = o.id AND status = 'accepted';
  v_owed := public.shop_owe_shop(o.id);
  PERFORM public.shop_give_strike(o.buyer_id, 'buyer', 'buyer_no_show', o.id);
  -- Delivery (20261106180902): a shop-delivered order was not received, not "not picked up".
  PERFORM public.declutter_notify(o.buyer_id, 'warning',
    CASE WHEN public.shop_order_is_service(o.id) THEN 'Missed appointment' WHEN o.fulfillment = 'shop_delivers' THEN 'Missed delivery' ELSE 'Missed pickup' END,
    CASE WHEN public.shop_order_is_service(o.id) THEN
      -- S049: a service's words (no pickup, nothing delivered).
      format('The shop says you weren''t there for your order on %s. A missed appointment counts as a late cancel: nothing is refunded and the shop is paid. If you were there, contact Louisiana Helpr support.',
             to_char(o.ready_date, 'FMMonth FMDD'))
    WHEN o.fulfillment = 'shop_delivers' THEN
      -- S019 (Shops audit 11-12): the words read backwards ("says you didn't receive it ... if you did receive it").
      format('The shop says you weren''t there for the delivery of your order for %s. A missed delivery counts as a late cancel: nothing is refunded and the shop is paid. If you were there, contact Louisiana Helpr support.',
             to_char(o.ready_date, 'FMMonth FMDD'))
    ELSE
      format('The shop says you did not pick up your order for %s. A missed pickup counts as a late cancel: nothing is refunded and the shop is paid. If you did pick it up, contact Louisiana Helpr support.',
             to_char(o.ready_date, 'FMMonth FMDD'))
    END,
    '/shops/orders', o.seller_id);
  PERFORM public.declutter_notify(o.seller_id, 'payment', 'No-show recorded',
    format('You are paid for the order ($%s).', to_char(v_owed / 100.0, 'FM999999990.00')),
    '/shops/dashboard', o.buyer_id);
  RETURN jsonb_build_object('result', 'no_show', 'order_id', o.id, 'refund_id', NULL, 'refund_cents', 0);
END;
$fn$;
REVOKE ALL ON FUNCTION public.shops_report_no_show(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_report_no_show(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.shop_order_sweep()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  o record;
  v_no_answer integer := 0;
  v_unpaid integer;
BEGIN
  FOR o IN
    UPDATE public.shop_orders SET status = 'expired', close_reason = 'no_answer', closed_at = now()
     WHERE status = 'held' AND accept_by < now()
    RETURNING id, buyer_id, seller_id, ready_date
  LOOP
    v_no_answer := v_no_answer + 1;
    PERFORM public.declutter_notify(o.buyer_id, 'info', 'Order not answered',
      'The shop did not answer in time, so the order dropped. Nothing was charged, and the hold on your card is released.',
      '/shops/orders', o.seller_id);
    PERFORM public.declutter_notify(o.seller_id, 'warning', 'Order dropped',
      format('You did not answer the order for %s in time, so it dropped.', to_char(o.ready_date, 'FMMonth FMDD')),
      '/shops/dashboard', o.buyer_id);
  END LOOP;
  UPDATE public.shop_orders SET status = 'expired', close_reason = 'page_unpaid', closed_at = now()
   WHERE status = 'awaiting_hold' AND created_at < now() - interval '2 hours';
  GET DIAGNOSTICS v_unpaid = ROW_COUNT;
  RETURN jsonb_build_object('no_answer', v_no_answer, 'page_unpaid', v_unpaid);
END;
$fn$;
REVOKE ALL ON FUNCTION public.shop_order_sweep() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.shop_order_sweep() TO service_role;
