-- Deep audit 12-03 (Shops), lane sho-05 fixes.
--   1. shops_my_custom_requests RESTATED from 20261207112408: also returns subtype and kind (SHO-343: the buyer's order
--      form says "Pickup only" for goods, never for a service).
--   2. shops_quote_custom_request RESTATED from 20261206213618: the buyer's notice names the day and time the price
--      ends ("Order it by December 23 at 3:10 PM in Shops > Orders.") instead of "It stands for 7 days" (SHO-348).
--   3. SHO-340: at most one unpaid (awaiting_hold) order per buyer and shop. Every order writer supersedes the earlier
--      unpaid page with UPDATE ... RETURNING stripe_checkout_session_id INTO, which errors when it updates more than
--      one row. The shop row is locked only FOR SHARE, so two near-simultaneous orders (two tabs or devices) could
--      each insert one, and every later order with that shop then failed until the 2-hour sweep. With this index the
--      second concurrent insert fails once (the buyer tries again and it supersedes), and the state the writers
--      can't handle never exists. Any duplicates already there are superseded first, keeping the newest.
-- MONEY: none moves. AUTHZ: same callers, same grants. REPLAY-SAFE: CREATE OR REPLACE.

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
                 'quoted_at', r.quoted_at, 'expires_at', r.expires_at, 'created_at', r.created_at,
                 -- CHANGED (SHO-036 review): 'shop_closed' when the shop's close withdrew it.
                 'closed_reason', r.closed_reason,
                 -- CHANGED (SHO-343): the priced kind, so the order form says "Pickup only" for goods and not a service.
                 'subtype', r.subtype,
                 'kind', (SELECT st.kind FROM public.shop_item_subtypes st WHERE st.slug = r.subtype)) AS j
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
    -- CHANGED (SHO-348): the day and time the price ends, in Louisiana time, instead of "It stands for 7 days".
    format('%s sent a price of %s for your custom order%s. Order it by %s in Shops > Orders.', s.name,
           to_char(p_quote_cents / 100.0, 'FM$999,990.00'),
           CASE WHEN p_ready_from IS NULL THEN '' ELSE ', ready from ' || to_char(p_ready_from, 'FMMonth FMDD') END,
           to_char((v_now + interval '7 days') AT TIME ZONE 'America/Chicago', 'FMMonth FMDD "at" FMHH12:MI AM')),
    '/shops/orders', v_uid);
  RETURN jsonb_build_object('request_id', r.id, 'status', 'quoted', 'quote_cents', p_quote_cents,
    'subtype', p_subtype, 'ready_from', p_ready_from, 'expires_at', v_now + interval '7 days');
END;
$fn$;
REVOKE ALL ON FUNCTION public.shops_quote_custom_request(uuid, integer, text, text, text[], date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_quote_custom_request(uuid, integer, text, text, text[], date) TO authenticated, service_role;

-- SHO-340: clear any duplicate unpaid pages (the newest stays), then allow only one.
UPDATE public.shop_orders o SET status = 'superseded', close_reason = 'superseded', closed_at = now()
 WHERE o.status = 'awaiting_hold'
   AND EXISTS (SELECT 1 FROM public.shop_orders n
                WHERE n.status = 'awaiting_hold' AND n.buyer_id = o.buyer_id AND n.seller_id = o.seller_id
                  AND (n.created_at, n.id) > (o.created_at, o.id));
CREATE UNIQUE INDEX IF NOT EXISTS shop_orders_one_awaiting_hold_per_pair
  ON public.shop_orders (buyer_id, seller_id) WHERE status = 'awaiting_hold';
