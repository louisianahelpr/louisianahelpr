-- Fix queue 12-03, packet Q2-06: SHO-041 part 3 (deep audit Shops 02#7, 13#19, 14#11, 14#25).
--
-- What was broken: shops_admin_set_hidden told the shop's owner only when the hide closed open orders
-- (v_refunded + v_closed > 0), and that notice never said why. A shop with no open orders disappeared from browse
-- with no word, and a Show again sent nothing, while the admin's toast said "Its owner sees your reason."
--
-- The fix: shops_admin_set_hidden RESTATED from 20261112074135_shops_hide_refunds_open_orders.sql (its newest CREATE),
-- byte for byte but three things: it reads whether the shop was already hidden (v_was_hidden, in the same locked
-- SELECT), and after the order step it always sends the owner one bell notice: on a hide of a showing shop
-- "Your shop is hidden" with the admin's reason, on a Show again of a hidden shop "Your shop is showing again".
-- A repeat hide or a Show again of a showing shop sends nothing new. The "Open orders closed" notice and every order,
-- refund and stock line are unchanged.
-- Notice words are English like every other server-written notice; their Spanish shapes are in
-- supabase/functions/_shared/noticeEs.ts.
-- MONEY: none changed (the refund lines are byte-identical; refundsKeepTheCardFee pins the new body). AUTHZ: unchanged
-- admin-only check; CREATE OR REPLACE keeps its grants. REPLAY-SAFE: CREATE OR REPLACE, same signature.
-- Proof: src/test/pglite/shopsHideTellsOwner.pglite.mjs (3x; NEW_MIGRATION=skip red; mutants).

CREATE OR REPLACE FUNCTION public.shops_admin_set_hidden(p_shop_id uuid, p_hidden boolean, p_reason text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_owner uuid;
  c record;
  o public.shop_orders;
  r public.shop_refunds;
  v_refunded integer := 0;
  v_closed integer := 0;
  v_fee integer := 0;
  v_was_hidden boolean;
BEGIN
  IF v_uid IS NULL OR NOT public.has_role(v_uid, 'admin') THEN
    PERFORM public.require_feature('shops');
    RAISE EXCEPTION 'not_admin' USING ERRCODE = '42501';
  END IF;
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  IF p_hidden IS NULL THEN
    RAISE EXCEPTION 'invalid_hidden' USING ERRCODE = '22023';
  END IF;
  IF p_hidden AND (p_reason IS NULL OR char_length(btrim(p_reason)) < 3) THEN
    RAISE EXCEPTION 'hide_reason_required' USING ERRCODE = '22023';
  END IF;
  SELECT owner_id, hidden_at IS NOT NULL INTO v_owner, v_was_hidden FROM public.shops WHERE id = p_shop_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'shop_not_found' USING ERRCODE = 'PT404';
  END IF;
  IF v_owner = v_uid THEN
    RAISE EXCEPTION 'own_shop' USING ERRCODE = '22023';
  END IF;
  UPDATE public.shops
     SET hidden_at = CASE WHEN p_hidden THEN now() END,
         hidden_by = CASE WHEN p_hidden THEN v_uid END,
         hidden_reason = CASE WHEN p_hidden THEN left(btrim(p_reason), 500) END,
         updated_at = now()
   WHERE id = p_shop_id;
  -- S001 (Shops audit 11-12, High; spec L75 "open orders refunded IN FULL"): hiding a shop ends every open order.
  --   * charged (accepted + captured): refunded in full as 'shop_removed' (the shop pays the card cost, like its own
  --     cancel: shop_refund_fee_policy), closed admin_refunded; the buyer is told (and emailed: "Order refunded").
  --   * waiting for an answer (held) or for its page (awaiting_hold): declined / closed, so no charge is ever made and
  --     the hold goes back (shop_holds_to_release; a late page is cancel_hold in shop_mark_order_held).
  --   * accepted but still being charged, or refunded by hand in Stripe: shop_lock_open_charged_order refuses, so the
  --     whole hide is refused with its words ("try again in a few minutes" / "our team decides it"): an order is never
  --     left open on a hidden shop, and nothing is refunded twice.
  -- Handed-over orders are final and stay as they are. Every hide runs it (a repeat hide finds nothing open, so it is
  -- idempotent, and it also closes an order left open on a shop hidden before this migration); an unhide does not.
  IF p_hidden THEN
    FOR c IN SELECT so.id FROM public.shop_orders so
              WHERE so.shop_id = p_shop_id AND so.status = 'accepted' ORDER BY so.id
    LOOP
      o := public.shop_lock_open_charged_order(c.id, true);
      UPDATE public.shop_orders SET status = 'refunded', close_reason = 'admin_refunded', closed_at = now()
       WHERE id = o.id AND status = 'accepted';
      r := public.shop_write_refund(o.id, 'shop_removed', left(btrim(p_reason), 500));
      -- The stock it took at accept goes back, as on the shop's own cancel (review note).
      PERFORM public.shop_return_stock(o.id);
      v_refunded := v_refunded + 1;
      v_fee := v_fee + CASE WHEN r.fee_policy = 'full_shop_pays_fee' THEN r.card_fee_cents ELSE 0 END;
      PERFORM public.declutter_notify(o.buyer_id, 'payment', 'Order refunded',
        format('This shop is no longer on Louisiana Helpr, so your order for %s is cancelled and $%s is on its way back to your card. Card refunds usually show up in 5 to 10 business days.',
               to_char(o.ready_date, 'FMMonth FMDD'), to_char(r.refund_cents / 100.0, 'FM999999990.00')),
        '/shops/orders', o.seller_id);
    END LOOP;
    FOR c IN SELECT so.id, so.buyer_id, so.seller_id, so.status FROM public.shop_orders so
              WHERE so.shop_id = p_shop_id AND so.status IN ('held', 'awaiting_hold') ORDER BY so.id FOR UPDATE
    LOOP
      UPDATE public.shop_orders
         SET status = CASE WHEN c.status = 'held' THEN 'declined' ELSE 'cancelled' END,
             close_reason = CASE WHEN c.status = 'held' THEN 'declined' ELSE 'order_closed' END,
             closed_at = now()
       WHERE id = c.id AND status = c.status;
      v_closed := v_closed + 1;
      IF c.status = 'held' THEN
        PERFORM public.declutter_notify(c.buyer_id, 'info', 'Order cancelled',
          'This shop is no longer on Louisiana Helpr, so your order is cancelled. Nothing was charged and the hold on your card is released.',
          '/shops/orders', c.seller_id);
      END IF;
    END LOOP;
    IF v_refunded + v_closed > 0 THEN
      PERFORM public.declutter_notify(v_owner, 'warning', 'Open orders closed',
        format('Louisiana Helpr hid your shop, so its open orders were closed: %s refunded to the buyers in full and %s not charged.', v_refunded, v_closed)
          || CASE WHEN v_fee > 0 THEN format(' The $%s card cost comes out of your next payout.', to_char(v_fee / 100.0, 'FM999990.00')) ELSE '' END,
        '/shops/mine', NULL);
    END IF;
  END IF;
  -- SHO-041 (deep audit 12-03): the owner is always told. A hide (of a shop that was showing) says why, with or
  -- without open orders; a Show again says so. /shops/mine shows the hide and its reason too (ShopEditNotices).
  IF p_hidden AND NOT v_was_hidden THEN
    PERFORM public.declutter_notify(v_owner, 'warning', 'Your shop is hidden',
      format('Louisiana Helpr hid your shop. Why: %s. You can still fix its details on My shop. Contact support if you think this is a mistake.',
             rtrim(left(btrim(p_reason), 500), '.')),
      '/shops/mine', NULL);
  ELSIF NOT p_hidden AND v_was_hidden THEN
    PERFORM public.declutter_notify(v_owner, 'info', 'Your shop is showing again',
      'Louisiana Helpr shows your shop again. Buyers can find it and order.',
      '/shops/mine', NULL);
  END IF;
  INSERT INTO public.admin_audit_log (admin_id, action, target_type, target_id, details)
  VALUES (v_uid, CASE WHEN p_hidden THEN 'shop_hidden' ELSE 'shop_unhidden' END, 'shop', p_shop_id::text,
          jsonb_build_object('reason', p_reason, 'orders_refunded', v_refunded, 'orders_closed', v_closed));
  RETURN p_hidden;
END;
$fn$;
