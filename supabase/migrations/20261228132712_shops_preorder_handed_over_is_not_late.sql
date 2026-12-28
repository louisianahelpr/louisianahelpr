-- SMA-02 (audit 2026-12-27): a shop that handed a late preorder over and tapped "Handed over" (not "Mark ready") could
-- have the buyer refunded in full that night. The late refund, the late warning and the buyer's cancel read only
-- ready_at; "Handed over" writes only shop_confirmed_at. The shop lost the item, the money and the card cost.
--
-- Now the shop's "Handed over" counts as ready everywhere a preorder is refunded:
--   * shop_preorder_sweep never refunds or warns about it (read again under the order's lock);
--   * shops_cancel_preorder refuses the buyer (shop_says_handed_over): "I didn't get it" is the way from there;
--   * shops_shop_cancel_order refuses the shop (handed_over_no_cancel), as its card already does.
-- No amount, fee or time limit changes. Replay-safe. Proof: src/test/pglite/shopsAudit1227.pglite.mjs (SMA-02).

-- Restated from 20261221210904_shops_notices_name_and_open_the_order.sql.
CREATE OR REPLACE FUNCTION public.shop_preorder_sweep()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  it record;
  c record;
  o public.shop_orders;
  r public.shop_refunds;
  v_now_local date := (now() AT TIME ZONE 'America/Chicago')::date;
  v_met integer := 0;
  v_missed integer := 0;
  v_missed_refunds integer := 0;
  v_warned integer := 0;
  v_late_refunds integer := 0;
  v_ended integer := 0;
BEGIN
  -- Goal met (paid units only).
  FOR it IN
    SELECT i.id, i.title, i.owner_id, i.preorder_goal, i.preorder_ready_by FROM public.shop_items i
     WHERE i.preorder_goal IS NOT NULL AND i.preorder_goal_met_at IS NULL AND i.preorder_goal_missed_at IS NULL
       AND public.shop_preorder_units(i.id, true) >= i.preorder_goal
     ORDER BY i.id LIMIT 100
  LOOP
    BEGIN
      UPDATE public.shop_items SET preorder_goal_met_at = now()
       WHERE id = it.id AND preorder_goal_met_at IS NULL AND preorder_goal_missed_at IS NULL;
      IF NOT FOUND THEN CONTINUE; END IF;
      PERFORM public.declutter_notify(it.owner_id, 'payment', 'Preorder goal reached',
        format('"%s" reached its goal of %s. Make it by %s.', it.title, it.preorder_goal, to_char(it.preorder_ready_by, 'FMMonth FMDD')),
        '/shops/dashboard', NULL);
      FOR c IN
        SELECT so.id, so.buyer_id FROM public.shop_orders so
         WHERE so.preorder_item_id = it.id AND so.status = 'accepted' AND so.captured_at IS NOT NULL
      LOOP
        PERFORM public.declutter_notify(c.buyer_id, 'info', 'Your preorder is happening',
          format('"%s" reached its goal, so the shop is making it. It is ready by %s.', it.title, to_char(it.preorder_ready_by, 'FMMonth FMDD')),
          '/shops/orders?order=' || c.id::text, it.owner_id);
      END LOOP;
      v_met := v_met + 1;
    EXCEPTION WHEN OTHERS THEN
      PERFORM public.log_cron_defect('shop_preorder_sweep', it.id::text, 'goal met: ' || SQLERRM);
    END;
  END LOOP;

  -- Goal missed: the goal date has ended (Louisiana time) and the goal is not met.
  FOR it IN
    SELECT i.id, i.title, i.owner_id, i.preorder_goal, i.preorder_goal_by FROM public.shop_items i
     WHERE i.preorder_goal IS NOT NULL AND i.preorder_goal_met_at IS NULL AND i.preorder_goal_missed_at IS NULL
       AND i.preorder_goal_by < v_now_local
     ORDER BY i.id LIMIT 100
  LOOP
    BEGIN
      -- One last count under the item lock: a goal reached on its last day is met, not missed.
      PERFORM 1 FROM public.shop_items WHERE id = it.id FOR UPDATE;
      IF public.shop_preorder_units(it.id, true) >= it.preorder_goal THEN
        UPDATE public.shop_items SET preorder_goal_met_at = now() WHERE id = it.id AND preorder_goal_met_at IS NULL;
        CONTINUE;
      END IF;
      UPDATE public.shop_items SET preorder_goal_missed_at = now() WHERE id = it.id AND preorder_goal_missed_at IS NULL;
      PERFORM public.declutter_notify(it.owner_id, 'warning', 'Preorder goal not reached',
        format('"%s" did not reach %s by %s, so every buyer is refunded in full. You do not need to make it.',
               it.title, it.preorder_goal, to_char(it.preorder_goal_by, 'FMMonth FMDD')),
        '/shops/dashboard', NULL);
      v_missed := v_missed + 1;
    EXCEPTION WHEN OTHERS THEN
      PERFORM public.log_cron_defect('shop_preorder_sweep', it.id::text, 'goal missed: ' || SQLERRM);
    END;
  END LOOP;
  FOR c IN
    SELECT so.id FROM public.shop_orders so JOIN public.shop_items i ON i.id = so.preorder_item_id
     WHERE i.preorder_goal_missed_at IS NOT NULL AND so.status = 'accepted' AND so.captured_at IS NOT NULL
       -- CHANGED (SMA-02): never one the shop says it handed over.
       AND NOT EXISTS (SELECT 1 FROM public.shop_handovers h WHERE h.order_id = so.id
                        AND (h.problem_at IS NOT NULL OR h.shop_confirmed_at IS NOT NULL))
       AND NOT EXISTS (SELECT 1 FROM public.shop_refunds x WHERE x.order_id = so.id)
     ORDER BY so.id LIMIT 200
  LOOP
    BEGIN
      o := public.shop_lock_open_charged_order(c.id, false);
      IF EXISTS (SELECT 1 FROM public.shop_handovers h WHERE h.order_id = o.id AND h.shop_confirmed_at IS NOT NULL) THEN
        CONTINUE;  -- handed over since the scan
      END IF;
      UPDATE public.shop_orders SET status = 'refunded', close_reason = 'preorder_goal_missed', closed_at = now()
       WHERE id = o.id AND status = 'accepted';
      r := public.shop_write_refund(o.id, 'preorder_goal_missed', NULL);
      PERFORM public.declutter_notify(o.buyer_id, 'payment', 'Preorder refunded',
        format('%s: the preorder of %s did not reach its goal, so all $%s is on its way back to your card. Card refunds usually show up in 5 to 10 business days.',
               public.shop_order_shop_words(o.id), public.shop_order_item_words(o.id),
               to_char(r.refund_cents / 100.0, 'FM999999990.00')),
        '/shops/orders?order=' || o.id::text, o.seller_id);
      v_missed_refunds := v_missed_refunds + 1;
    EXCEPTION WHEN OTHERS THEN
      PERFORM public.log_cron_defect('shop_preorder_sweep', c.id::text, 'goal missed refund: ' || SQLERRM);
    END;
  END LOOP;

  -- Late warning: ready-by + 4 days has started, an open paid preorder is neither marked ready nor handed over.
  FOR it IN
    SELECT i.id, i.title, i.owner_id, i.preorder_ready_by FROM public.shop_items i
     WHERE i.preorder_ready_by IS NOT NULL AND i.preorder_late_warned_at IS NULL
       AND ((i.preorder_ready_by + 4)::timestamp AT TIME ZONE 'America/Chicago') <= now()
       AND EXISTS (SELECT 1 FROM public.shop_orders so
                    LEFT JOIN public.shop_handovers h ON h.order_id = so.id
                    WHERE so.preorder_item_id = i.id AND so.status = 'accepted' AND h.ready_at IS NULL
                      AND h.shop_confirmed_at IS NULL)  -- CHANGED (SMA-02)
     ORDER BY i.id LIMIT 100
  LOOP
    BEGIN
      UPDATE public.shop_items SET preorder_late_warned_at = now() WHERE id = it.id AND preorder_late_warned_at IS NULL;
      PERFORM public.declutter_notify(it.owner_id, 'warning', 'Preorder is late',
        format('"%s" was due by %s. Mark each order ready by %s, or those buyers are refunded automatically and the card cost on each refund comes out of your next payout.',
               it.title, to_char(it.preorder_ready_by, 'FMMonth FMDD'), to_char(it.preorder_ready_by + 7, 'FMMonth FMDD')),
        '/shops/dashboard', NULL);
      v_warned := v_warned + 1;
    EXCEPTION WHEN OTHERS THEN
      PERFORM public.log_cron_defect('shop_preorder_sweep', it.id::text, 'late warning: ' || SQLERRM);
    END;
  END LOOP;

  -- Late: 7 days after ready-by has ended, a paid preorder the shop never marked ready is refunded in full.
  -- CHANGED (SMA-02): "Handed over" says more than "ready", so it stops the refund too; the buyer has 48 hours to say
  -- they didn't get it, and then the shop is paid (shop_handover_sweep).
  FOR c IN
    SELECT so.id FROM public.shop_orders so JOIN public.shop_items i ON i.id = so.preorder_item_id
      LEFT JOIN public.shop_handovers h ON h.order_id = so.id
     WHERE so.status = 'accepted' AND so.captured_at IS NOT NULL AND h.ready_at IS NULL AND h.shop_confirmed_at IS NULL
       AND h.problem_at IS NULL
       AND ((so.ready_date + 8)::timestamp AT TIME ZONE 'America/Chicago') <= now()
       AND NOT EXISTS (SELECT 1 FROM public.shop_refunds x WHERE x.order_id = so.id)
     ORDER BY so.id LIMIT 200
  LOOP
    BEGIN
      o := public.shop_lock_open_charged_order(c.id, false);
      IF EXISTS (SELECT 1 FROM public.shop_handovers h WHERE h.order_id = o.id
                  AND (h.ready_at IS NOT NULL OR h.shop_confirmed_at IS NOT NULL)) THEN
        CONTINUE;  -- marked ready or handed over since the scan
      END IF;
      UPDATE public.shop_orders SET status = 'refunded', close_reason = 'preorder_shop_late', closed_at = now()
       WHERE id = o.id AND status = 'accepted';
      r := public.shop_write_refund(o.id, 'preorder_shop_late', NULL);
      PERFORM public.declutter_notify(o.buyer_id, 'payment', 'Preorder refunded',
        format('%s: your preorder of %s was not ready within 7 days of %s, so all $%s is on its way back to your card.',
               public.shop_order_shop_words(o.id), public.shop_order_item_words(o.id),
               to_char(o.ready_date, 'FMMonth FMDD'), to_char(r.refund_cents / 100.0, 'FM999999990.00')),
        '/shops/orders?order=' || o.id::text, o.seller_id);
      PERFORM public.declutter_notify(o.seller_id, 'warning', 'Preorder refunded',
        format('The preorder due by %s was not marked ready within 7 days, so the buyer was refunded in full. $%s the card company kept comes out of your next payout.',
               to_char(o.ready_date, 'FMMonth FMDD'), to_char(r.card_fee_cents / 100.0, 'FM999990.00')),
        '/shops/dashboard?order=' || o.id::text, o.buyer_id);
      v_late_refunds := v_late_refunds + 1;
    EXCEPTION WHEN OTHERS THEN
      PERFORM public.log_cron_defect('shop_preorder_sweep', c.id::text, 'late refund: ' || SQLERRM);
    END;
  END LOOP;

  -- CHANGED (SHO-356): an ended preorder (its goal was missed, or its ready-by day is over) with no preorder order still
  -- open goes back to being an ordinary item, and its shop is told once (clearing the fields is the stamp). Last, so an
  -- order this run refunded no longer counts as open. The rule is shop_order_lines_preorder_guard's.
  FOR it IN
    SELECT i.id, i.title, i.owner_id FROM public.shop_items i
     WHERE i.preorder_ready_by IS NOT NULL
       AND (i.preorder_goal_missed_at IS NOT NULL OR i.preorder_ready_by < v_now_local)
       AND NOT EXISTS (SELECT 1 FROM public.shop_orders so WHERE so.preorder_item_id = i.id
                        AND so.status IN ('awaiting_hold', 'held', 'accepted'))
     ORDER BY i.id LIMIT 100
  LOOP
    BEGIN
      -- Re-checked under the item lock (shops_set_item_preorder and shops_push_preorder_date take it too).
      PERFORM 1 FROM public.shop_items WHERE id = it.id FOR UPDATE;
      UPDATE public.shop_items i
         SET preorder_ready_by = NULL, preorder_set_on = NULL, preorder_goal = NULL, preorder_goal_by = NULL,
             preorder_cap = NULL, preorder_moved_at = NULL, preorder_goal_met_at = NULL, preorder_goal_missed_at = NULL,
             preorder_late_warned_at = NULL, updated_at = now()
       WHERE i.id = it.id AND i.preorder_ready_by IS NOT NULL
         AND (i.preorder_goal_missed_at IS NOT NULL OR i.preorder_ready_by < v_now_local)
         AND NOT EXISTS (SELECT 1 FROM public.shop_orders so WHERE so.preorder_item_id = i.id
                          AND so.status IN ('awaiting_hold', 'held', 'accepted'));
      IF NOT FOUND THEN CONTINUE; END IF;
      PERFORM public.declutter_notify(it.owner_id, 'info', 'Preorder ended',
        left(format('Your preorder for "%s" ended. It''s a normal item again. Start a new preorder any time.', it.title), 1000),
        '/shops/mine', NULL);
      v_ended := v_ended + 1;
    EXCEPTION WHEN OTHERS THEN
      PERFORM public.log_cron_defect('shop_preorder_sweep', it.id::text, 'preorder ended: ' || SQLERRM);
    END;
  END LOOP;

  RETURN jsonb_build_object('goal_met', v_met, 'goal_missed', v_missed, 'goal_missed_refunds', v_missed_refunds,
                            'late_warned', v_warned, 'late_refunds', v_late_refunds, 'ended', v_ended);
END;
$function$;
REVOKE ALL ON FUNCTION public.shop_preorder_sweep() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.shop_preorder_sweep() TO service_role;

-- Restated from 20261221210904_shops_notices_name_and_open_the_order.sql.
CREATE OR REPLACE FUNCTION public.shops_cancel_preorder(p_order_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  o public.shop_orders;
  r public.shop_refunds;
  v_reason text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  -- No ban check and no switch check: cancelling only lets the buyer's money go (as shop-checkout's cancel, L91).
  SELECT * INTO o FROM public.shop_orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND OR o.buyer_id IS DISTINCT FROM v_uid OR o.preorder_item_id IS NULL THEN
    RAISE EXCEPTION 'order_not_found' USING ERRCODE = 'PT404';
  END IF;
  o := public.shop_lock_open_charged_order(o.id, false);
  -- NEW (SMA-02): the shop said it handed the preorder over, so a cancel can't take the money back; "I didn't get it" can.
  IF EXISTS (SELECT 1 FROM public.shop_handovers h WHERE h.order_id = o.id AND h.shop_confirmed_at IS NOT NULL) THEN
    RAISE EXCEPTION 'shop_says_handed_over' USING ERRCODE = '55000',
      HINT = 'The shop says you have this order, so it can''t be cancelled. If you don''t have it, tap "I didn''t get it".';
  END IF;
  IF EXISTS (SELECT 1 FROM public.shop_handovers h WHERE h.order_id = o.id AND h.ready_at IS NOT NULL) THEN
    RAISE EXCEPTION 'preorder_ready' USING ERRCODE = '55000',
      HINT = 'The shop already marked this order ready, so it can no longer be cancelled.';
  END IF;
  -- Money review 11-08: a cancel that lands after the sweep's own trigger is filed as the sweep would file it, so the
  -- shop carries the card fee: the goal-missed stamp is set (the sweep refunds every paid order of the item), or the
  -- late refund time (end of ready-by + 7, Louisiana time) has passed. Then a pushed date; else the buyer's own cancel.
  v_reason := CASE
    WHEN EXISTS (SELECT 1 FROM public.shop_items i WHERE i.id = o.preorder_item_id AND i.preorder_goal_missed_at IS NOT NULL)
      THEN 'preorder_goal_missed'
    WHEN ((o.ready_date + 8)::timestamp AT TIME ZONE 'America/Chicago') <= now() THEN 'preorder_shop_late'
    WHEN o.preorder_moved_at IS NOT NULL THEN 'preorder_date_moved'
    ELSE 'preorder_buyer_cancelled' END;
  UPDATE public.shop_orders SET status = 'refunded',
         close_reason = CASE WHEN v_reason = 'preorder_buyer_cancelled' THEN 'preorder_cancelled' ELSE v_reason END,
         closed_at = now()
   WHERE id = o.id AND status = 'accepted';
  r := public.shop_write_refund(o.id, v_reason, NULL);
  PERFORM public.declutter_notify(o.seller_id, 'warning', 'Preorder cancelled',
    -- Money review (S2-019 should-fix 1): the shop is told it carries the card processing cost on this refund.
    format('A buyer cancelled their preorder for %s. They get a full refund, and the small card processing cost comes out of your next payout.', to_char(o.ready_date, 'FMMonth FMDD')), '/shops/dashboard?order=' || o.id::text, o.buyer_id);
  PERFORM public.declutter_notify(o.buyer_id, 'payment', 'Preorder cancelled',
    format('$%s is on its way back to your card%s. Card refunds usually show up in 5 to 10 business days.',
           to_char(r.refund_cents / 100.0, 'FM999999990.00'),
           CASE WHEN r.kept_cents > 0 THEN ', less what the card company kept' ELSE '' END
           || CASE WHEN r.tax_kept_cents > 0 THEN ' and the sales tax on it' ELSE '' END),
    '/shops/orders?order=' || o.id::text, o.seller_id);
  RETURN jsonb_build_object('result', 'cancelled', 'order_id', o.id, 'refund_id', r.id, 'refund_cents', r.refund_cents);
END;
$fn$;
REVOKE ALL ON FUNCTION public.shops_cancel_preorder(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_cancel_preorder(uuid) TO authenticated, service_role;

-- Restated from 20261221210904_shops_notices_name_and_open_the_order.sql.
CREATE OR REPLACE FUNCTION public.shops_shop_cancel_order(p_order_id uuid, p_reason text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  o public.shop_orders;
  r public.shop_refunds;
  v_reason text := NULLIF(btrim(COALESCE(p_reason, '')), '');
  v_leak text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  IF char_length(v_reason) > 200 THEN
    RAISE EXCEPTION 'invalid_reason' USING ERRCODE = '22023', HINT = 'Keep the reason under 200 characters.';
  END IF;
  v_leak := public.contact_leak_reason(v_reason);
  IF v_leak IS NOT NULL THEN
    RAISE EXCEPTION USING ERRCODE = 'check_violation',
      MESSAGE = v_leak || ' in the reason. Keep phone numbers, emails and websites out; Louisiana Helpr does not allow contact details in Shops.';
  END IF;
  SELECT * INTO o FROM public.shop_orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND OR o.seller_id IS DISTINCT FROM v_uid THEN
    RAISE EXCEPTION 'order_not_found' USING ERRCODE = 'PT404';
  END IF;
  o := public.shop_lock_open_charged_order(o.id, false);
  -- NEW (SMA-02): an order the shop said it handed over is not cancelled, refunded and put back in stock.
  IF EXISTS (SELECT 1 FROM public.shop_handovers h WHERE h.order_id = o.id AND h.shop_confirmed_at IS NOT NULL) THEN
    RAISE EXCEPTION 'handed_over_no_cancel' USING ERRCODE = '55000',
      HINT = 'You said you handed this order over, so it can''t be cancelled. If something went wrong, contact support.';
  END IF;
  UPDATE public.shop_orders SET status = 'refunded', close_reason = 'shop_cancelled', decline_reason = v_reason, closed_at = now()
   WHERE id = o.id AND status = 'accepted';
  r := public.shop_write_refund(o.id, 'shop_cancelled', v_reason);
  PERFORM public.shop_return_stock(o.id);
  PERFORM public.shop_give_strike(o.seller_id, 'shop', 'shop_cancelled', o.id);
  PERFORM public.declutter_notify(o.buyer_id, 'payment', 'Order cancelled by the shop',
    format('%s: your order of %s for %s was cancelled by the shop. All $%s is on its way back to your card; card refunds usually show up in 5 to 10 business days.',
           public.shop_order_shop_words(o.id), public.shop_order_item_words(o.id),
           to_char(o.ready_date, 'FMMonth FMDD'), to_char(r.refund_cents / 100.0, 'FM999999990.00'))
      || CASE WHEN v_reason IS NOT NULL THEN ' Their note: ' || v_reason ELSE '' END,
    '/shops/orders?order=' || o.id::text, o.seller_id);
  PERFORM public.declutter_notify(o.seller_id, 'warning', 'Order cancelled',
    -- CHANGED (S010 leftover, F089 plain words, no number): the same words as the shop's cancel dialog.
    'You cancelled an accepted order. The buyer gets everything back, the card processing cost comes out of your next payout, and it counts as a Shops strike.',
    '/shops/dashboard?order=' || o.id::text, o.buyer_id);
  RETURN jsonb_build_object('result', 'cancelled', 'order_id', o.id, 'refund_id', r.id, 'refund_cents', r.refund_cents);
END;
$fn$;
REVOKE ALL ON FUNCTION public.shops_shop_cancel_order(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_shop_cancel_order(uuid, text) TO authenticated, service_role;
