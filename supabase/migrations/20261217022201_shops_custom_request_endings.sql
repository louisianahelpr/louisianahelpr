-- Shops deep audit 12-03, lane ml-sho-04 (12-16): custom request and price endings.
--   shops_order_custom_quote   RESTATED from 20261206213618 (newest). SHO-326: a price already ordered raises
--                              quote_already_ordered ("You already ordered this price. It's in your orders."), not
--                              quote_not_open ("ask the shop again").
--   shop_custom_request_sweep  RESTATED from 20261112091830 (newest). SHO-335 (a) the shop is told its price ended
--                              unordered; (c) a price whose Stripe page is still open (31 minutes) is not ended under
--                              the paying buyer.
--   shops_set_custom_orders    RESTATED from 20261108195900 (newest). SHO-335 (b) switching custom orders off closes
--                              the open requests and prices as declined, supersedes their unpaid pages, tells each buyer.
-- MONEY: no amount moves; (b) supersedes an unpaid page exactly as shops_decline_custom_request does (its hold, if
-- one lands, is released by the existing paths). AUTHZ: unchanged (the owner's own shop only).
-- REPLAY-SAFE: CREATE OR REPLACE only; grants restated. Guard: src/test/shopsMlSho04Sql.test.ts.

CREATE OR REPLACE FUNCTION public.shops_order_custom_quote(p_request_id uuid, p_shop_id uuid, p_ready_date date, p_note text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  r public.shop_custom_requests%ROWTYPE;
  s public.shops;
  v_kind text;
  v_today date := public.shop_local_today();
  v_note text := btrim(COALESCE(p_note, ''));
  v_leak text;
  v_items integer;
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
  -- The same budget as shops_request_order: each call writes an order row.
  IF (SELECT count(*) FROM public.shop_orders x WHERE x.buyer_id = v_uid AND x.created_at > now() - interval '1 hour') >= 30 THEN
    RAISE EXCEPTION 'too_many_order_requests' USING ERRCODE = '54000',
      HINT = 'You have started a lot of orders in the last hour. Wait a while and try again.';
  END IF;

  SELECT * INTO r FROM public.shop_custom_requests WHERE id = p_request_id FOR UPDATE;
  -- p_shop_id is the shop shop-checkout read the terms, the Stripe mode and the tax address from: it must be this
  -- request's shop.
  IF r.id IS NULL OR r.buyer_id IS DISTINCT FROM v_uid OR r.shop_id IS DISTINCT FROM p_shop_id THEN
    RAISE EXCEPTION 'request_not_found' USING ERRCODE = 'PT404';
  END IF;
  -- NEW (SHO-326): a price the buyer already ordered (the hold landed) says so, not "ask the shop again".
  IF r.status = 'accepted' THEN
    RAISE EXCEPTION 'quote_already_ordered' USING ERRCODE = '55000', HINT = 'You already ordered this price. It''s in your orders.';
  END IF;
  IF r.status <> 'quoted' OR r.expires_at <= now() THEN
    RAISE EXCEPTION 'quote_not_open' USING ERRCODE = '55000', HINT = 'This price is no longer open. Ask the shop again.';
  END IF;
  SELECT st.kind INTO v_kind FROM public.shop_item_subtypes st WHERE st.slug = r.subtype;
  IF v_kind IS NULL OR v_kind NOT IN ('made', 'home_food', 'farm', 'service') THEN
    RAISE EXCEPTION 'quote_not_open' USING ERRCODE = '55000', HINT = 'This price is no longer open. Ask the shop again.';
  END IF;
  -- The shop's statements for this kind, as a listed item needs them at publish (lead decision 11-06).
  IF r.statements IS DISTINCT FROM (SELECT array_agg(DISTINCT y ORDER BY y)
                                      FROM unnest(public.shop_item_required_statements(v_kind, r.subtype)) y) THEN
    RAISE EXCEPTION 'quote_not_open' USING ERRCODE = '55000', HINT = 'This price is no longer open. Ask the shop again.';
  END IF;

  -- The shop: locked so a pause or a close cannot slip between the checks and the insert.
  SELECT * INTO s FROM public.shops WHERE id = r.shop_id FOR SHARE;
  IF NOT FOUND OR NOT public.shop_visible_to(s.id, v_uid) OR public.are_users_blocked(v_uid, s.owner_id) THEN
    RAISE EXCEPTION 'shop_not_found' USING ERRCODE = 'PT404';
  END IF;
  IF s.paused THEN
    RAISE EXCEPTION 'shop_paused' USING ERRCODE = '55000', HINT = 'This shop is taking a break and is not taking new orders.';
  END IF;
  -- Slice 2 (review follow-up b on 9abcc8018a): the shop must still take custom orders when the buyer pays.
  IF s.custom_orders = 'off' THEN
    RAISE EXCEPTION 'custom_orders_off' USING ERRCODE = '55000', HINT = 'This shop is not taking custom orders right now.';
  END IF;
  -- CHANGED (SHO-153, 12-03): a custom-only shop (offers_selling off) can be paid for its price; only a sell block
  -- stops it here.
  IF public.shop_owner_sell_block_reason(s.owner_id) IS NOT NULL THEN
    RAISE EXCEPTION 'shop_not_selling' USING ERRCODE = '55000', HINT = 'This shop is not taking orders right now.';
  END IF;
  -- Slice 2a: the deposit split, gates and payout are built; the balance charge (2b) is not, so a deposit price is
  -- still refused and nothing is ever taken on a deposit promise. The plan is frozen on the request when it is
  -- sent, so only a new request can change it (review follow-up c on 9abcc8018a).
  IF r.payment_plan <> 'full_hold' THEN
    RAISE EXCEPTION 'deposit_not_ready' USING ERRCODE = '55000',
      HINT = 'Paying a deposit opens soon. Send the shop a new request after it opens.';
  END IF;

  IF char_length(v_note) > 500 THEN
    RAISE EXCEPTION 'invalid_note' USING ERRCODE = '22023', HINT = 'Keep the note under 500 characters.';
  END IF;
  v_leak := public.contact_leak_reason(v_note);
  IF v_leak IS NOT NULL THEN
    RAISE EXCEPTION USING ERRCODE = 'check_violation',
      MESSAGE = v_leak || ' in the note. Keep phone numbers, emails and websites out; Louisiana Helpr does not allow contact details in Shops.';
  END IF;

  -- The ready date (L21, D4): from tomorrow, at most 90 days out, on an open day, not on a full day.
  IF p_ready_date IS NULL OR p_ready_date < v_today + 1 THEN
    RAISE EXCEPTION 'ready_date_too_soon' USING ERRCODE = '22023',
      HINT = format('The earliest date for this order is %s.', to_char(v_today + 1, 'FMMonth FMDD'));
  END IF;
  -- CHANGED (SHO-323): never before the day the shop said it can have it ready (NULL: an older price, no such day).
  IF p_ready_date < r.ready_from THEN
    RAISE EXCEPTION 'ready_date_too_soon' USING ERRCODE = '22023',
      HINT = format('The shop can have it ready from %s.', to_char(r.ready_from, 'FMMonth FMDD'));
  END IF;
  IF p_ready_date > v_today + 90 THEN
    RAISE EXCEPTION 'ready_date_too_far' USING ERRCODE = '22023', HINT = 'Pick a date in the next 90 days.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.shop_hours h WHERE h.shop_id = s.id AND h.weekday = extract(dow FROM p_ready_date)::smallint) THEN
    RAISE EXCEPTION 'shop_closed_that_day' USING ERRCODE = '22023', HINT = 'The shop does not fill orders on that day.';
  END IF;
  IF s.daily_order_cap IS NOT NULL
     AND public.shop_day_count(s.owner_id, p_ready_date, ARRAY['held', 'accepted', 'handed_over']) >= s.daily_order_cap THEN
    RAISE EXCEPTION 'day_full' USING ERRCODE = '55000', HINT = 'That day is full. Pick another day.';
  END IF;
  -- S033 follow-up: this order's own price counts, so a quote that would bring the year to the limit is refused before
  -- the buyer's card is held (shops_accept_order would refuse it later anyway).
  IF v_kind = 'home_food' AND public.shop_cottage_would_reach(s.owner_id, r.quote_cents) THEN
    RAISE EXCEPTION 'cottage_limit_reached' USING ERRCODE = '55000',
      HINT = 'This home kitchen has reached its yearly sales limit and cannot take home-food orders this year.';
  END IF;

  -- Asking again before paying replaces the unpaid page (its page is expired by shop-checkout).
  -- SHO-213 (deep audit 12-03): one buyer's requests to one seller run one at a time, so two tabs asking at the
  -- same instant cannot each insert an unpaid order (two payable pages), and the next ask never meets two rows here
  -- ("query returned more than one row"). The same key in all four requesters.
  PERFORM pg_advisory_xact_lock(hashtextextended('shop_request:' || v_uid::text || ':' || s.owner_id::text, 0));
  UPDATE public.shop_orders SET status = 'superseded', close_reason = 'superseded', closed_at = now()
   WHERE buyer_id = v_uid AND seller_id = s.owner_id AND status = 'awaiting_hold'
  RETURNING stripe_checkout_session_id INTO v_old_session;

  v_items := r.quote_cents;
  INSERT INTO public.shop_orders (buyer_id, seller_id, shop_id, ready_date, cancel_policy, note,
                                  items_cents, premium_cents, tax_cents, total_cents, payment_plan)
  VALUES (v_uid, s.owner_id, s.id, p_ready_date, s.cancel_policy, v_note,
          v_items, public.declutter_buyer_fee_cents(v_items), 0, v_items + public.declutter_buyer_fee_cents(v_items),
          r.payment_plan)
  RETURNING id INTO v_order;
  INSERT INTO public.shop_order_lines (order_id, item_id, variant_id, variant_label, title, kind, unit_cents,
                                       quantity, line_cents, custom_request_id, is_seed)
  VALUES (v_order, NULL, NULL, NULL, left('Custom order: ' || r.description, 120), v_kind, v_items,
          1, v_items, r.id, (SELECT o.is_seed FROM public.shop_orders o WHERE o.id = v_order));
  UPDATE public.shop_custom_requests SET order_id = v_order, updated_at = now() WHERE id = r.id;

  RETURN jsonb_build_object('order_id', v_order, 'items_cents', v_items,
    'premium_cents', public.declutter_buyer_fee_cents(v_items),
    'ready_date', p_ready_date, 'superseded_session_id', v_old_session);
END;
$fn$;
REVOKE ALL ON FUNCTION public.shops_order_custom_quote(uuid, uuid, date, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_order_custom_quote(uuid, uuid, date, text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.shop_custom_request_sweep()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  r record;
  s public.shops;
  v_lapsed integer := 0;
  v_expired integer := 0;
BEGIN
  FOR r IN
    UPDATE public.shop_custom_requests c
       SET status = 'lapsed', closed_at = now(), updated_at = now()
     WHERE c.status = 'requested'
       AND (c.created_at <= now() - interval '7 days'
            OR (c.wanted_date IS NOT NULL AND c.wanted_date < public.shop_local_today()))
    RETURNING c.id, c.buyer_id, c.shop_id
  LOOP
    v_lapsed := v_lapsed + 1;
    SELECT * INTO s FROM public.shops WHERE id = r.shop_id;
    -- As shops_decline_custom_request (20261106212437): no notice across a block. The other side is passed, so
    -- declutter_notify's seed guard keeps test data from reaching a real member.
    CONTINUE WHEN s.id IS NULL OR public.are_users_blocked(r.buyer_id, s.owner_id);
    PERFORM public.declutter_notify(r.buyer_id, 'info', 'Custom order request ended',
      format('%s didn''t answer your custom order request in time, so it ended. You can send a new one.', s.name),
      '/shops/orders', s.owner_id);
    PERFORM public.declutter_notify(s.owner_id, 'info', 'Custom order request ended',
      'A buyer''s custom order request ended because it wasn''t answered in time. There is nothing to do.',
      '/shops/dashboard', r.buyer_id);
  END LOOP;
  FOR r IN
    UPDATE public.shop_custom_requests c
       SET status = 'expired', closed_at = c.expires_at, updated_at = now()
     WHERE c.status = 'quoted' AND c.expires_at <= now()
       -- NEW (SHO-335 c): a buyer whose Stripe page for this price is still open (shop-checkout PAGE_LIFETIME_S,
       -- 31 minutes) is not told the price ended while paying; the next run ends it if the page closes unpaid.
       AND NOT EXISTS (SELECT 1 FROM public.shop_orders o
                        WHERE o.id = c.order_id AND o.status = 'awaiting_hold'
                          AND o.created_at > now() - interval '31 minutes')
    RETURNING c.id, c.buyer_id, c.shop_id
  LOOP
    v_expired := v_expired + 1;
    SELECT * INTO s FROM public.shops WHERE id = r.shop_id;
    CONTINUE WHEN s.id IS NULL OR public.are_users_blocked(r.buyer_id, s.owner_id);
    PERFORM public.declutter_notify(r.buyer_id, 'info', 'Custom order price ended',
      format('The price from %s for your custom order ended after 7 days. You can ask the shop again.', s.name),
      '/shops/orders', s.owner_id);
    -- NEW (SHO-335 a): the shop learns its price went unordered.
    PERFORM public.declutter_notify(s.owner_id, 'info', 'Custom order price ended',
      'Your price for a custom request ended without an order. There is nothing to do.',
      '/shops/dashboard', r.buyer_id);
  END LOOP;
  RETURN jsonb_build_object('lapsed', v_lapsed, 'expired', v_expired);
END;
$fn$;
REVOKE ALL ON FUNCTION public.shop_custom_request_sweep() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.shop_custom_request_sweep() TO service_role;

CREATE OR REPLACE FUNCTION public.shops_set_custom_orders(p_mode text)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid;
  v_shop public.shops%ROWTYPE;
  r record;
BEGIN
  PERFORM public.require_feature('shops');
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  v_uid := public.shops_assert_owner_eligible();
  IF p_mode IS NULL OR p_mode NOT IN ('off', 'full_hold', 'deposit_50') THEN
    RAISE EXCEPTION 'invalid_custom_orders' USING ERRCODE = '22023';
  END IF;
  -- audit 11-08 #1: half up front stays closed while shops_order_custom_quote refuses it (deposit_not_ready).
  IF p_mode = 'deposit_50' THEN
    RAISE EXCEPTION 'deposit_orders_closed' USING ERRCODE = '55000',
      HINT = 'Half up front isn''t open yet. Pick custom orders paid in full for now.';
  END IF;
  UPDATE public.shops SET custom_orders = p_mode, updated_at = now() WHERE owner_id = v_uid;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'shop_not_found' USING ERRCODE = 'PT404';
  END IF;
  -- NEW (SHO-335 b): switching custom orders off closes the open requests and prices (they could only fail with
  -- custom_orders_off), as the shop's Decline does: each closes as declined, a buyer's unpaid page for the price is
  -- superseded (shop_mark_order_held answers cancel_hold for it; shop_holds_to_release cancels a hold that lands),
  -- and each buyer is told, never across a block.
  IF p_mode = 'off' THEN
    SELECT * INTO v_shop FROM public.shops WHERE owner_id = v_uid;
    FOR r IN
      UPDATE public.shop_custom_requests c
         SET status = 'declined', closed_at = now(), updated_at = now()
       WHERE c.shop_id = v_shop.id AND c.status IN ('requested', 'quoted')
      RETURNING c.id, c.buyer_id
    LOOP
      UPDATE public.shop_orders o SET status = 'superseded', close_reason = 'superseded', closed_at = now()
       WHERE o.status = 'awaiting_hold' AND o.buyer_id = r.buyer_id
         AND EXISTS (SELECT 1 FROM public.shop_order_lines ol WHERE ol.order_id = o.id AND ol.custom_request_id = r.id);
      CONTINUE WHEN public.are_users_blocked(r.buyer_id, v_uid);
      PERFORM public.declutter_notify(r.buyer_id, 'info', 'Custom order declined',
        format('%s stopped taking custom orders, so your request closed. Nothing was charged.', v_shop.name),
        '/shops/orders', v_uid);
    END LOOP;
  END IF;
  RETURN p_mode;
END;
$fn$;
REVOKE ALL ON FUNCTION public.shops_set_custom_orders(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_set_custom_orders(text) TO authenticated, service_role;
