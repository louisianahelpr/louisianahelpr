-- Shops deep audit 12-03, lane ml-sho-04 (12-16), SHO-330: a shop can change a price it sent.
--   shops_quote_custom_request RESTATED from 20261206213618 (newest). CHANGED: a price still open (status quoted, not
--   ended; a landed hold makes the request 'accepted', so none has) can be sent again: the buyer's unpaid page for the
--   old price is superseded (as shops_decline_custom_request does), order_id is cleared, the price, kind, statements,
--   ready-from day, quoted_at and expires_at are rewritten, and the buyer is told "<shop> changed the price to $Y".
--   Every other check (owner only, eligibility, block, custom orders on, setup, price range, statements, cottage
--   limit, note) is unchanged.
-- MONEY: no amount moves (an unpaid page is closed; a hold that lands on it is released by the existing paths).
-- AUTHZ: unchanged (the shop's owner only). REPLAY-SAFE: CREATE OR REPLACE; grants restated.
-- Guard: src/test/shopsMlSho04Sql.test.ts.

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
  v_requote boolean;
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
  -- CHANGED (SHO-330): a price still open (quoted, not ended, no hold landed: a landed hold makes it 'accepted') can be
  -- changed, so a typo like $4 for $40 is fixed instead of declined.
  v_requote := r.status = 'quoted' AND r.expires_at > now();
  IF r.status <> 'requested' AND NOT v_requote THEN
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

  -- NEW (SHO-330): the buyer's unpaid page for the old price closes with it, exactly as Decline does
  -- (shop_mark_order_held answers cancel_hold for a superseded order; shop_holds_to_release cancels a hold that lands).
  IF v_requote THEN
    UPDATE public.shop_orders o SET status = 'superseded', close_reason = 'superseded', closed_at = now()
     WHERE o.status = 'awaiting_hold' AND o.buyer_id = r.buyer_id
       AND EXISTS (SELECT 1 FROM public.shop_order_lines ol WHERE ol.order_id = o.id AND ol.custom_request_id = r.id);
  END IF;
  UPDATE public.shop_custom_requests
     SET status = 'quoted', order_id = NULL, quote_cents = p_quote_cents, quote_note = v_note, subtype = p_subtype,
         ready_from = p_ready_from,
         statements = (SELECT array_agg(DISTINCT y ORDER BY y) FROM unnest(v_need) y), statements_at = v_now,
         quoted_at = v_now, expires_at = v_now + interval '7 days', updated_at = v_now
   WHERE id = r.id;
  PERFORM public.declutter_notify(r.buyer_id, 'info',
    CASE WHEN v_requote THEN 'Your custom order has a new price' ELSE 'Your custom order has a price' END,
    -- CHANGED (SHO-348): the day and time the price ends, in Louisiana time, instead of "It stands for 7 days".
    format(CASE WHEN v_requote THEN '%s changed the price to %s for your custom order%s. Order it by %s in Shops > Orders.'
                ELSE '%s sent a price of %s for your custom order%s. Order it by %s in Shops > Orders.' END, s.name,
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
