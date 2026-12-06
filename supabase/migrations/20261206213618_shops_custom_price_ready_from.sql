-- Fix queue 12-03, packet Q2-07, SHO-323: a shop's custom-order price carries the first day it can be ready.
--
-- Owner L19 (docs/specs/local-shops-prep.md): "maker quotes price + ready date". The price form asked only for a price,
-- and the buyer could pick any open day from tomorrow, so a two-week job could be ordered for the next day. The shop
-- could only decline the held order, and the buyer was never told the price was still open for another day.
--   1. shop_custom_requests.ready_from date (nullable: prices sent before this, or by an older app version, have none).
--   2. shops_quote_custom_request RESTATED from 20261203154755 with p_ready_from date DEFAULT NULL: tomorrow to 90 days
--      out on one of the shop's open days (invalid_ready_from), stored, and named in the buyer's notice. The
--      5-argument version is dropped (two would be ambiguous to PostgREST); a 5-argument call reaches the new one.
--   3. shops_order_custom_quote RESTATED from 20261203154755: a ready date before ready_from is ready_date_too_soon.
--   4. shops_my_custom_requests RESTATED from 20261115181026: returns ready_from.
--   5. shop_orders_custom_request_reopen RESTATED from 20261112224850: when the shop declines (or lets its 24 hours run
--      out) and the price is still good, the buyer is told they can pick another day. Not when the buyer cancelled it
--      themselves, not across a block, and not while the shop is paused, hidden or not taking custom orders.
-- MONEY: none moves (a date check before the order row is written). AUTHZ: same callers, same grants.
-- REPLAY-SAFE: ADD COLUMN IF NOT EXISTS, DROP FUNCTION IF EXISTS, CREATE OR REPLACE, DROP TRIGGER IF EXISTS.
-- PGlite proof: src/test/pglite/fixQueueQ207ReadyFrom.pglite.mjs.

ALTER TABLE public.shop_custom_requests ADD COLUMN IF NOT EXISTS ready_from date;

DROP FUNCTION IF EXISTS public.shops_quote_custom_request(uuid, integer, text, text, text[]);
CREATE OR REPLACE FUNCTION public.shops_quote_custom_request(p_request_id uuid, p_quote_cents integer, p_note text,
  p_subtype text, p_statements text[], p_ready_from date DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid;
  r public.shop_custom_requests%ROWTYPE;
  s public.shops%ROWTYPE;
  v_kind text;
  v_need text[];
  v_note text := NULLIF(btrim(COALESCE(p_note, '')), '');
  v_leak text;
  v_now timestamptz := now();
  v_today date := public.shop_local_today();
BEGIN
  PERFORM public.require_feature('shops');
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  v_uid := public.shops_assert_owner_eligible();
  SELECT * INTO r FROM public.shop_custom_requests WHERE id = p_request_id FOR UPDATE;
  SELECT * INTO s FROM public.shops WHERE id = r.shop_id;
  IF r.id IS NULL OR s.owner_id IS DISTINCT FROM v_uid THEN
    RAISE EXCEPTION 'request_not_found' USING ERRCODE = 'PT404';
  END IF;
  IF s.hidden_at IS NOT NULL THEN
    RAISE EXCEPTION 'shop_hidden' USING ERRCODE = '42501';
  END IF;
  IF public.are_users_blocked(v_uid, r.buyer_id) THEN
    RAISE EXCEPTION 'request_not_found' USING ERRCODE = 'PT404';
  END IF;
  IF s.custom_orders = 'off' OR s.paused THEN
    RAISE EXCEPTION 'custom_orders_off' USING ERRCODE = '55000',
      HINT = 'Turn custom orders on (and your shop back on) before you send a price.';
  END IF;
  -- CHANGED (SHO-322, 12-03): a price the buyer could never pay (no pickup address or no open day) is not sent.
  IF NOT public.shop_takes_custom(s.id) THEN
    RAISE EXCEPTION 'custom_orders_need_setup' USING ERRCODE = '55000',
      HINT = 'Add your pickup address and the days you fill orders on Edit shop before you send a price.';
  END IF;
  IF r.status <> 'requested' THEN
    RAISE EXCEPTION 'request_not_open' USING ERRCODE = '55000', HINT = 'This request has already been answered or closed.';
  END IF;
  IF p_quote_cents IS NULL OR p_quote_cents NOT BETWEEN 100 AND 500000 THEN
    RAISE EXCEPTION 'invalid_price' USING ERRCODE = '22023', HINT = 'Set a price from $1 to $5,000.';
  END IF;
  -- CHANGED (SHO-323): the first day the shop can have it ready. NULL (an app version from before this) keeps tomorrow.
  IF p_ready_from IS NOT NULL AND (p_ready_from < v_today + 1 OR p_ready_from > v_today + 90
       OR NOT EXISTS (SELECT 1 FROM public.shop_hours h
                       WHERE h.shop_id = s.id AND h.weekday = extract(dow FROM p_ready_from)::smallint)) THEN
    RAISE EXCEPTION 'invalid_ready_from' USING ERRCODE = '22023',
      HINT = 'Pick the first day you can have it ready, on one of your open days.';
  END IF;
  SELECT st.kind INTO v_kind FROM public.shop_item_subtypes st WHERE st.slug = p_subtype;
  IF v_kind IS NULL OR v_kind NOT IN ('made', 'home_food', 'farm', 'service') THEN
    RAISE EXCEPTION 'invalid_subtype' USING ERRCODE = '22023', HINT = 'Pick what you are making for this order.';
  END IF;
  -- Lead decision 11-06: the same seller statements as listing this kind, checked as shops_attest_item checks them.
  v_need := public.shop_item_required_statements(v_kind, p_subtype);
  IF v_need IS NULL OR p_statements IS NULL
     OR EXISTS (SELECT 1 FROM unnest(p_statements) x WHERE x IS NULL)
     OR (SELECT array_agg(DISTINCT x ORDER BY x) FROM unnest(p_statements) x)
        IS DISTINCT FROM (SELECT array_agg(DISTINCT y ORDER BY y) FROM unnest(v_need) y) THEN
    RAISE EXCEPTION 'attestation_incomplete' USING ERRCODE = '22023',
      HINT = 'Tick every statement for this kind of order.';
  END IF;
  IF v_kind = 'home_food' THEN
    IF NOT EXISTS (SELECT 1 FROM public.shop_cottage_confirmations c
                    WHERE c.owner_id = v_uid AND c.limit_year = public.shop_cottage_year()) THEN
      RAISE EXCEPTION 'cottage_confirmation_required' USING ERRCODE = '22023';
    END IF;
    -- S033 follow-up: the price itself must fit under the limit, not only the sales so far.
    IF public.shop_cottage_would_reach(v_uid, p_quote_cents) THEN
      RAISE EXCEPTION 'cottage_cap_reached' USING ERRCODE = '42501';
    END IF;
  END IF;
  IF char_length(COALESCE(v_note, '')) > 500 THEN
    RAISE EXCEPTION 'invalid_note' USING ERRCODE = '22023', HINT = 'Keep the note under 500 characters.';
  END IF;
  v_leak := public.contact_leak_reason(COALESCE(v_note, ''));
  IF v_leak IS NOT NULL THEN
    RAISE EXCEPTION USING ERRCODE = 'check_violation',
      MESSAGE = v_leak || ' in the note. Keep phone numbers, emails and websites out; Louisiana Helpr does not allow contact details in Shops.';
  END IF;

  UPDATE public.shop_custom_requests
     SET status = 'quoted', quote_cents = p_quote_cents, quote_note = v_note, subtype = p_subtype,
         ready_from = p_ready_from,
         statements = (SELECT array_agg(DISTINCT y ORDER BY y) FROM unnest(v_need) y), statements_at = v_now,
         quoted_at = v_now, expires_at = v_now + interval '7 days', updated_at = v_now
   WHERE id = r.id;
  PERFORM public.declutter_notify(r.buyer_id, 'info', 'Your custom order has a price',
    format('%s sent a price of %s for your custom order%s. It stands for 7 days.', s.name,
           to_char(p_quote_cents / 100.0, 'FM$999,990.00'),
           CASE WHEN p_ready_from IS NULL THEN '' ELSE ', ready from ' || to_char(p_ready_from, 'FMMonth FMDD') END),
    '/shops/orders', v_uid);
  RETURN jsonb_build_object('request_id', r.id, 'status', 'quoted', 'quote_cents', p_quote_cents,
    'subtype', p_subtype, 'ready_from', p_ready_from, 'expires_at', v_now + interval '7 days');
END;
$fn$;
REVOKE ALL ON FUNCTION public.shops_quote_custom_request(uuid, integer, text, text, text[], date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_quote_custom_request(uuid, integer, text, text, text[], date) TO authenticated, service_role;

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

CREATE OR REPLACE FUNCTION public.shops_my_custom_requests()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
BEGIN
  PERFORM public.require_feature('shops');
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  RETURN COALESCE((
    SELECT jsonb_agg(x.j ORDER BY x.created_at DESC)
      FROM (
        SELECT r.created_at, jsonb_build_object(
                 'id', r.id, 'shop_id', r.shop_id, 'shop_name', s.name,
                 'role', CASE WHEN r.buyer_id = v_uid THEN 'buyer' ELSE 'shop' END,
                 'description', r.description, 'wanted_date', r.wanted_date, 'payment_plan', r.payment_plan,
                 -- A quote past its 7 days reads as expired here; shop_custom_request_sweep stores it and tells the buyer.
                 'status', CASE WHEN r.status = 'quoted' AND r.expires_at <= now() THEN 'expired' ELSE r.status END,
                 'quote_cents', r.quote_cents, 'quote_note', r.quote_note, 'ready_from', r.ready_from,
                 'quoted_at', r.quoted_at, 'expires_at', r.expires_at, 'created_at', r.created_at) AS j
          FROM public.shop_custom_requests r
          JOIN public.shops s ON s.id = r.shop_id
         WHERE (r.buyer_id = v_uid OR s.owner_id = v_uid)
           AND NOT public.are_users_blocked(r.buyer_id, s.owner_id)
         ORDER BY r.created_at DESC
         LIMIT 100) x), '[]'::jsonb);
END;
$function$;
REVOKE ALL ON FUNCTION public.shops_my_custom_requests() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_my_custom_requests() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.shop_orders_custom_request_reopen()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $fn$
DECLARE
  r record;
  v_name text;
  v_owner uuid;
  v_taking boolean;
BEGIN
  IF OLD.status = 'held' AND NEW.status IN ('declined', 'expired', 'cancelled') THEN
    FOR r IN
      UPDATE public.shop_custom_requests cr
         SET status = CASE WHEN cr.expires_at > now() THEN 'quoted' ELSE 'expired' END,
             order_id = NULL,
             closed_at = CASE WHEN cr.expires_at > now() THEN NULL ELSE cr.expires_at END,
             updated_at = now()
       WHERE cr.order_id = NEW.id
         AND cr.status = 'accepted'
      RETURNING cr.buyer_id, cr.shop_id, cr.status
    LOOP
      SELECT s.name, s.owner_id, NOT s.paused AND s.hidden_at IS NULL AND s.custom_orders <> 'off'
        INTO v_name, v_owner, v_taking FROM public.shops s WHERE s.id = r.shop_id;
      CONTINUE WHEN v_owner IS NULL OR public.are_users_blocked(r.buyer_id, v_owner);
      IF r.status = 'expired' THEN
        -- Money review should-fix 2: past its 7 days the price ends; say so as the request sweep does (never across a
        -- block).
        PERFORM public.declutter_notify(r.buyer_id, 'info', 'Custom order price ended',
          format('The price from %s for your custom order ended after 7 days. You can ask the shop again.', v_name),
          '/shops/orders', v_owner);
      ELSIF NEW.status IN ('declined', 'expired') AND v_taking THEN
        -- CHANGED (SHO-323): the shop couldn't do that day, but its price still stands. The buyer who cancelled the
        -- order themselves already knows.
        PERFORM public.declutter_notify(r.buyer_id, 'info', 'Your custom order price is still open',
          format('%s''s price is still open. Pick another day in Shops > Orders.', v_name),
          '/shops/orders', v_owner);
      END IF;
    END LOOP;
  END IF;
  RETURN NEW;
END;
$fn$;
REVOKE ALL ON FUNCTION public.shop_orders_custom_request_reopen() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_shop_orders_custom_request_reopen ON public.shop_orders;
CREATE TRIGGER trg_shop_orders_custom_request_reopen AFTER UPDATE OF status ON public.shop_orders
  FOR EACH ROW EXECUTE FUNCTION public.shop_orders_custom_request_reopen();
