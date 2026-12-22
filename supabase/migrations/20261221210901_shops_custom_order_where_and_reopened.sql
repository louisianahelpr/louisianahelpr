-- Custom orders, three audit gaps (audit final 12-21: SHO-328, SHO-350).
-- 1. A custom SERVICE can be done at the buyer's place. The shop says so with its price (p_at_buyer); the order line
--    then freezes at_buyer = true, so checkout asks for the buyer's address and taxes there, the pickup address is
--    refused, and the shop reads the address once it accepts, all exactly as a listed service at the buyer's place.
-- 2. When an order for a price falls through and the price is still open, reopened_at says so on the request itself, so
--    the card can tell the buyer why it is back. A new order or a new price clears it.
-- Replay-safe: ADD COLUMN IF NOT EXISTS, DROP FUNCTION IF EXISTS on the old signature, CREATE OR REPLACE.
ALTER TABLE public.shop_custom_requests ADD COLUMN IF NOT EXISTS at_buyer boolean NOT NULL DEFAULT false;
ALTER TABLE public.shop_custom_requests ADD COLUMN IF NOT EXISTS reopened_at timestamptz;

CREATE OR REPLACE FUNCTION public.shop_order_line_snapshot_tax_kind()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
BEGIN
  -- CHANGED (digital): a download line keeps its type's answer too (the custom-request fallback finds none for it).
  NEW.tax_kind := CASE WHEN NEW.kind IN ('service', 'digital') THEN
    COALESCE(
      (SELECT st.tax_kind FROM public.shop_items i JOIN public.shop_item_subtypes st ON st.slug = i.subtype
        WHERE i.id = NEW.item_id),
      (SELECT st.tax_kind FROM public.shop_custom_requests cr JOIN public.shop_item_subtypes st ON st.slug = cr.subtype
        WHERE NEW.item_id IS NULL AND cr.id = NEW.custom_request_id)) END;
  -- CHANGED (SHO-353): done at the buyer's place, for any service line (was carpet or furniture cleaning only).
  -- CHANGED (SHO-328): a custom line has no item; the shop's price says where the work is done.
  NEW.at_buyer := COALESCE(NEW.kind = 'service' AND CASE WHEN NEW.item_id IS NULL
    THEN (SELECT cr.at_buyer FROM public.shop_custom_requests cr WHERE cr.id = NEW.custom_request_id)
    ELSE (SELECT i.at_buyer FROM public.shop_items i WHERE i.id = NEW.item_id) END, false);
  RETURN NEW;
END;
$fn$;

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
             -- CHANGED (SHO-350): the card says the last order fell through and the price is still open.
             reopened_at = CASE WHEN cr.expires_at > now() THEN now() END,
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

CREATE OR REPLACE FUNCTION public.shop_orders_custom_request_accepted()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $fn$
BEGIN
  IF NEW.status = 'held' AND OLD.status IS DISTINCT FROM 'held' THEN
    UPDATE public.shop_custom_requests cr
       SET status = 'accepted', order_id = NEW.id, closed_at = now(), reopened_at = NULL, updated_at = now()
      FROM public.shop_order_lines ol
     WHERE ol.order_id = NEW.id AND ol.custom_request_id = cr.id AND cr.status IN ('quoted', 'expired');
  END IF;
  RETURN NEW;
END;
$fn$;

DROP FUNCTION IF EXISTS public.shops_quote_custom_request(uuid, integer, text, text, text[], date);
CREATE OR REPLACE FUNCTION public.shops_quote_custom_request(p_request_id uuid, p_quote_cents integer, p_note text,
  p_subtype text, p_statements text[], p_ready_from date DEFAULT NULL,
  p_at_buyer boolean DEFAULT NULL)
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
         -- CHANGED (SHO-328): where the work is done. NULL (an older app) keeps what the last price said.
         at_buyer = v_kind = 'service' AND COALESCE(p_at_buyer, r.at_buyer, false), reopened_at = NULL,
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
REVOKE ALL ON FUNCTION public.shops_quote_custom_request(uuid, integer, text, text, text[], date, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_quote_custom_request(uuid, integer, text, text, text[], date, boolean) TO authenticated, service_role;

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
                 -- SHO-334 (the sibling 20261221210830 adds it; restated here so this newer file does not drop it): the
                 -- buyer's first name for the shop's side, by shops_talk_view's rule (none across a block or a ban).
                 'buyer_first_name', CASE WHEN r.buyer_id = v_uid OR public.declutter_names_hidden(s.owner_id, r.buyer_id) THEN NULL
                   ELSE NULLIF(split_part((SELECT public.member_display_name(p.full_name, NULL) FROM public.profiles p WHERE p.user_id = r.buyer_id), ' ', 1), '') END,
                 'description', r.description, 'wanted_date', r.wanted_date, 'payment_plan', r.payment_plan,
                 -- A quote past its 7 days reads as expired here; shop_custom_request_sweep stores it and tells the buyer.
                 'status', CASE WHEN r.status = 'quoted' AND r.expires_at <= now() THEN 'expired' ELSE r.status END,
                 'quote_cents', r.quote_cents, 'quote_note', r.quote_note, 'ready_from', r.ready_from,
                 'quoted_at', r.quoted_at, 'expires_at', r.expires_at, 'created_at', r.created_at,
                 -- CHANGED (SHO-036 review): 'shop_closed' when the shop's close withdrew it.
                 'closed_reason', r.closed_reason,
                 -- CHANGED (SHO-343): the priced kind, so the order form says "Pickup only" for goods and not a service.
                 'subtype', r.subtype,
                 -- NEW (SHO-328, SHO-350)
                 'at_buyer', r.at_buyer, 'reopened_at', r.reopened_at,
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

NOTIFY pgrst, 'reload schema';
