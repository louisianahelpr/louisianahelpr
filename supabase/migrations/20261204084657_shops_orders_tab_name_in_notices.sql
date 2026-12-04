-- SHO-380 (fix queue 12-03, Q5-104 review): the Shops tab is "Orders", not "My orders". The buyer's "Your download is
-- ready" notice (and the email that rides on it) said "Open Shops > My orders and tap Download", and buying the same
-- download twice answered "It is in Shops > My orders." Only those two strings change.
-- RESTATED FROM THE NEWEST CREATE, checked by name:
--   shops_request_digital_order from 20261108185110 (newest), verbatim except the already_bought HINT;
--   shop_order_captured from 20261112095500 (newest), verbatim except the digital paid notice's "Shops > Orders".
-- No amount, fee, grant or rule changes. REPLAY-SAFE: CREATE OR REPLACE. Grants restated as they were.
-- Proof: src/test/pglite/shopsOrdersTabName.pglite.mjs (3x; NEW_MIGRATION=skip red).

-- 1. The buyer asks for one download.
CREATE OR REPLACE FUNCTION public.shops_request_digital_order(p_item_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  s public.shops;
  v_item public.shop_items;
  v_unit integer;
  v_order uuid;
  v_old_session text;
BEGIN
  PERFORM public.require_feature('shops');
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501',
      HINT = 'This account is suspended or banned. See /account-banned for details.';
  END IF;
  IF public.shop_active_strike_count(v_uid) >= 3 THEN
    RAISE EXCEPTION 'shop_strikes_blocked' USING ERRCODE = '42501',
      HINT = 'You have 3 Shops strikes. Shops opens again when one expires.';
  END IF;
  IF public.member_under_18(v_uid) THEN
    RAISE EXCEPTION 'under_18' USING ERRCODE = '42501', HINT = 'You must be 18 or older to order from Shops.';
  END IF;
  IF (SELECT count(*) FROM public.shop_orders x WHERE x.buyer_id = v_uid AND x.created_at > now() - interval '1 hour') >= 30 THEN
    RAISE EXCEPTION 'too_many_order_requests' USING ERRCODE = '54000',
      HINT = 'You have started a lot of orders in the last hour. Wait a while and try again.';
  END IF;
  SELECT * INTO v_item FROM public.shop_items WHERE id = p_item_id;
  IF NOT FOUND OR v_item.kind <> 'digital' OR v_item.status <> 'live' THEN
    RAISE EXCEPTION 'item_unavailable' USING ERRCODE = '55000', HINT = 'This download is no longer listed.';
  END IF;
  SELECT * INTO s FROM public.shops WHERE id = v_item.shop_id FOR SHARE;
  IF NOT FOUND OR NOT public.shop_visible_to(s.id, v_uid) OR public.are_users_blocked(v_uid, s.owner_id) THEN
    RAISE EXCEPTION 'shop_not_found' USING ERRCODE = 'PT404';
  END IF;
  IF s.owner_id = v_uid THEN
    RAISE EXCEPTION 'own_shop' USING ERRCODE = '22023', HINT = 'You cannot order from your own shop.';
  END IF;
  IF s.paused THEN
    RAISE EXCEPTION 'shop_paused' USING ERRCODE = '55000', HINT = 'This shop is taking a break and is not taking new orders.';
  END IF;
  IF NOT s.offers_selling OR public.shop_owner_sell_block_reason(s.owner_id) IS NOT NULL THEN
    RAISE EXCEPTION 'shop_not_selling' USING ERRCODE = '55000', HINT = 'This shop is not taking orders right now.';
  END IF;
  -- Bought once, kept: a paid order for this download that is not refunded already gives it.
  -- An order marked paid but not captured yet counts too (review 11-08): buying again in that gap would charge twice.
  IF EXISTS (SELECT 1 FROM public.shop_orders o JOIN public.shop_order_lines l ON l.order_id = o.id
              WHERE o.buyer_id = v_uid AND o.is_digital AND l.item_id = v_item.id
                AND o.status IN ('accepted', 'handed_over')) THEN
    RAISE EXCEPTION 'already_bought' USING ERRCODE = '22023', HINT = 'You already bought this. It is in Shops > Orders.';
  END IF;
  -- At least one checked file (publishing required one; a file removed since is never sold as nothing).
  IF NOT EXISTS (SELECT 1 FROM public.shop_item_files f WHERE f.item_id = v_item.id AND f.checked_at IS NOT NULL) THEN
    RAISE EXCEPTION 'item_unavailable' USING ERRCODE = '55000', HINT = 'This download is not ready right now.';
  END IF;

  -- Asking again before paying replaces the unpaid page (shop-checkout expires it), as shops_request_order does.
  UPDATE public.shop_orders SET status = 'superseded', close_reason = 'superseded', closed_at = now()
   WHERE buyer_id = v_uid AND seller_id = s.owner_id AND status = 'awaiting_hold'
  RETURNING stripe_checkout_session_id INTO v_old_session;

  v_unit := v_item.price_cents;
  INSERT INTO public.shop_orders (buyer_id, seller_id, shop_id, ready_date, cancel_policy, note,
                                  items_cents, premium_cents, tax_cents, total_cents, is_digital)
  VALUES (v_uid, s.owner_id, s.id, public.shop_local_today(), s.cancel_policy, '',
          v_unit, public.declutter_buyer_fee_cents(v_unit), 0, v_unit + public.declutter_buyer_fee_cents(v_unit), true)
  RETURNING id INTO v_order;
  INSERT INTO public.shop_order_lines (order_id, item_id, title, kind, unit_cents, quantity, line_cents, is_seed)
  VALUES (v_order, v_item.id, v_item.title, 'digital', v_unit, 1, v_unit,
          (SELECT o.is_seed FROM public.shop_orders o WHERE o.id = v_order));
  RETURN jsonb_build_object('order_id', v_order, 'items_cents', v_unit,
    'premium_cents', public.declutter_buyer_fee_cents(v_unit), 'superseded_session_id', v_old_session);
END;
$fn$;
REVOKE ALL ON FUNCTION public.shops_request_digital_order(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_request_digital_order(uuid) TO authenticated, service_role;

-- 2. The page was paid (a hold): the checks of shop_mark_order_held (20261106180902), then 'accepted' at once.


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
    PERFORM public.shop_delivery_open_task(o.id);
  END IF;
  RETURN jsonb_build_object('result', 'captured', 'order_id', o.id);
END;
$fn$;
REVOKE ALL ON FUNCTION public.shop_order_captured(uuid, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.shop_order_captured(uuid, integer) TO service_role;
