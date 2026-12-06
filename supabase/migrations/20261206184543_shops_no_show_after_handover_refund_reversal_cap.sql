-- Fix queue 12-03 Q2-02, two Shops money/trust holes (restated from their newest bodies; only the CHANGED lines differ):
--
-- 1. SHO-260 (trust): after the shop's own "Handed over" tap (shop_handovers.shop_confirmed_at), the shop could still
--    report "Buyer didn't show". shops_report_no_show (newest 20261203155133) never read shop_confirmed_at, so the order
--    closed as a late cancel and the buyer got a Shops strike for an order the shop had just said they had. It now
--    refuses (already_marked_handed_over) with a plain hint. The app hides the button too (ShopOrderCancel.tsx).
--
-- 2. SHO-294 (money): shop_refund_reversed (20261019071055) reopened a recorded refund Stripe later failed with a FRESH
--    run of tries every time, so a card that can't take refunds (expired_or_canceled_card, lost_or_stolen_card) was
--    refunded, failed, reopened and refunded again forever. It never reached the 12-try give-up, nobody looked, and the
--    buyer, told "$X is on its way back to your card", never heard otherwise. New shop_refund_reopen_or_hold(id,
--    stripe refund id, why) answers text: 'reopened' (first failure, a fresh run as before), 'held' (the second failure,
--    or at once for a card that can't take refunds: status held_for_review, review_reason 'refund_failed: <why>', and
--    the buyer gets "Your refund did not go through"), or 'unchanged' (no row recorded this refund). Held rows show on
--    the admin held list and its notifier (20261019112103), which settles or releases them. shop_refund_reversed
--    (boolean) stays for any caller still on it and applies the same cap (it calls the new one).
-- Replay-safe: CREATE OR REPLACE only.
-- Proof: src/test/pglite/shopsNoShowAfterHandoverRefundCap.pglite.mjs (red with NEW_MIGRATION=skip).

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
  -- CHANGED (SHO-260, 12-03): the shop said it handed the order over, so it can't now say the buyer never came. If the
  -- buyer says they didn't get it, that is a problem report Louisiana Helpr decides.
  IF EXISTS (SELECT 1 FROM public.shop_handovers h WHERE h.order_id = o.id AND h.shop_confirmed_at IS NOT NULL) THEN
    RAISE EXCEPTION 'already_marked_handed_over' USING ERRCODE = '55000',
      HINT = 'You said you handed it over. If the buyer says they didn''t get it, Louisiana Helpr decides.';
  END IF;
  IF now() < ((o.ready_date + 1)::timestamp AT TIME ZONE 'America/Chicago') THEN
    RAISE EXCEPTION 'too_early_for_no_show' USING ERRCODE = '55000',
      HINT = 'You can report a no-show once the ready date is over.';
  END IF;
  -- (SHO-191, 12-03): an order accepted after its ready date ended can't be the buyer's no-show; the buyer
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

-- SHO-294: Stripe failed or canceled a Shops refund the row had recorded (stripe-webhook charge.refund.updated).
CREATE OR REPLACE FUNCTION public.shop_refund_reopen_or_hold(p_refund_id uuid, p_stripe_refund_id text, p_why text)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  r public.shop_refunds;
  v_buyer uuid;
  v_seller uuid;
  v_shop text;
BEGIN
  SELECT * INTO r FROM public.shop_refunds
   WHERE id = p_refund_id AND status = 'succeeded' AND stripe_refund_id = p_stripe_refund_id
   FOR UPDATE;
  IF NOT FOUND THEN
    RETURN 'unchanged';
  END IF;
  -- First failure: a fresh run of tries under new keys (shop-refund-<id>-v<reversals>), as before. Second failure, or a
  -- card Stripe says can never take a refund: stop and hold for a person.
  IF r.reversals + 1 < 2
     AND COALESCE(p_why, '') !~ '(expired_or_canceled_card|lost_or_stolen_card)' THEN
    UPDATE public.shop_refunds
       SET status = 'failed', stripe_refund_id = NULL, next_attempt_at = now(),
           attempts = 0, reversals = least(reversals + 1, 100),
           last_error = left('Stripe reversed refund ' || COALESCE(p_stripe_refund_id, '?') || ' (' || COALESCE(p_why, 'no reason given') || ')', 500)
     WHERE id = r.id;
    RETURN 'reopened';
  END IF;
  UPDATE public.shop_refunds
     SET status = 'held_for_review', stripe_refund_id = NULL, reversals = least(reversals + 1, 100),
         review_reason = left('refund_failed: ' || COALESCE(p_why, 'no reason given'), 300), review_held_at = now(),
         last_error = left('Stripe reversed refund ' || COALESCE(p_stripe_refund_id, '?') || ' (' || COALESCE(p_why, 'no reason given') || ')', 500)
   WHERE id = r.id;
  SELECT o.buyer_id, o.seller_id, s.name INTO v_buyer, v_seller, v_shop
    FROM public.shop_orders o LEFT JOIN public.shops s ON s.id = o.shop_id
   WHERE o.id = r.order_id;
  IF v_buyer IS NOT NULL THEN
    PERFORM public.declutter_notify(v_buyer, 'payment', 'Your refund did not go through',
      format('Your bank couldn''t take the $%s refund for your order from %s. Louisiana Helpr is sending it another way and will tell you when it''s done.',
             to_char(r.refund_cents / 100.0, 'FM999999990.00'), COALESCE(v_shop, 'the shop')),
      '/shops/orders', v_seller);
  END IF;
  RETURN 'held';
END;
$fn$;
REVOKE ALL ON FUNCTION public.shop_refund_reopen_or_hold(uuid, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.shop_refund_reopen_or_hold(uuid, text, text) TO service_role;

-- The 2-argument form (20261019071055) keeps its boolean answer (TRUE = the row changed) and the same cap.
CREATE OR REPLACE FUNCTION public.shop_refund_reversed(p_refund_id uuid, p_stripe_refund_id text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
BEGIN
  IF p_refund_id IS NULL OR p_stripe_refund_id IS NULL THEN
    RETURN false;
  END IF;
  RETURN public.shop_refund_reopen_or_hold(p_refund_id, p_stripe_refund_id, NULL::text) <> 'unchanged';
END;
$fn$;
REVOKE ALL ON FUNCTION public.shop_refund_reversed(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.shop_refund_reversed(uuid, text) TO service_role;
