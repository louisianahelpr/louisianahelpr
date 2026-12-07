-- SHO-036 review (fix queue 12-03, packet Q1-08): a request the shop's close withdrew no longer reads "You withdrew it".
--
-- The problem. shops_close_my_shop (20261207103734) moves open custom requests to 'withdrawn' and tells the buyer the
-- shop closed. shops_my_custom_requests still returns those rows, and ShopCustomRequestsList shows 'withdrawn' as
-- "You withdrew it" (buyer) and "The buyer withdrew it" (shop). Both are false for a close.
--
-- What changes.
--   * shop_custom_requests.closed_reason: NULL, or 'shop_closed' when the shop's close withdrew the request.
--   * shops_close_my_shop RESTATED whole from 20261207103734: its request UPDATE sets closed_reason = 'shop_closed',
--     and its item UPDATE clears live_at (as shops_withdraw_item does).
--   * shops_my_custom_requests RESTATED whole from 20261206213618: returns closed_reason.
-- MONEY: none. AUTHZ: same callers, same grants (restated). REPLAY-SAFE: ADD COLUMN IF NOT EXISTS, CREATE OR REPLACE.
-- PGlite proof: src/test/pglite/shopsCloseKeepsReviews.pglite.mjs.

ALTER TABLE public.shop_custom_requests ADD COLUMN IF NOT EXISTS closed_reason text
  CHECK (closed_reason IS NULL OR closed_reason = 'shop_closed');
COMMENT ON COLUMN public.shop_custom_requests.closed_reason IS
  'SHO-036: shop_closed when shops_close_my_shop withdrew the request; NULL otherwise.';

-- Newest: 20261207103734_shops_close_keeps_reviews.sql. CHANGED: closed_reason and live_at (marked).
CREATE OR REPLACE FUNCTION public.shops_close_my_shop()
RETURNS text[]
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_shop public.shops%ROWTYPE;
  v_paths text[];
  r record;
BEGIN
  PERFORM public.require_feature('shops');
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  -- Review finding 1 (slice 1): a shop an admin hid cannot be closed and
  -- reopened clean (that would undo L75). Account deletion still cascades it away.
  IF EXISTS (SELECT 1 FROM public.shops WHERE owner_id = v_uid AND hidden_at IS NOT NULL) THEN
    RAISE EXCEPTION 'shop_hidden' USING ERRCODE = '42501',
      HINT = 'Louisiana Helpr hid this shop. Contact support.';
  END IF;
  -- An already closed shop is no shop: closing twice reads as not found.
  SELECT * INTO v_shop FROM public.shops WHERE owner_id = v_uid AND closed_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'shop_not_found' USING ERRCODE = 'PT404';
  END IF;
  -- The delete trigger's rule and words (trg_shops_refuse_delete_with_open_orders), checked here now that nothing is
  -- deleted.
  IF EXISTS (SELECT 1 FROM public.shop_orders o
              WHERE o.shop_id = v_shop.id AND o.status IN ('awaiting_hold', 'held', 'accepted')) THEN
    RAISE EXCEPTION 'shop_has_open_orders' USING ERRCODE = '55000',
      HINT = 'Finish or decline your open orders before closing your shop.';
  END IF;
  -- A buyer's problem report still open, or a payout still on its way: the shop stays until it is settled.
  IF EXISTS (SELECT 1 FROM public.shop_orders o JOIN public.shop_handovers h ON h.order_id = o.id
              WHERE o.shop_id = v_shop.id AND h.problem_at IS NOT NULL AND h.confirmed_at IS NULL
                AND o.status NOT IN ('refunded', 'partially_refunded'))
     OR EXISTS (SELECT 1 FROM public.shop_orders o JOIN public.shop_payouts p ON p.order_id = o.id
                 WHERE o.shop_id = v_shop.id AND p.status IN ('pending', 'failed')) THEN
    RAISE EXCEPTION 'shop_has_unsettled_orders' USING ERRCODE = '55000',
      HINT = 'A buyer''s problem report or a payout is still open. You can close your shop once it is settled.';
  END IF;

  SELECT COALESCE(array_agg(p), '{}') INTO v_paths FROM (
    SELECT ph.storage_path AS p FROM public.shop_photos ph WHERE ph.owner_id = v_uid
    UNION ALL
    SELECT ip.storage_path FROM public.shop_item_photos ip WHERE ip.owner_id = v_uid) x;
  DELETE FROM public.shop_photos WHERE owner_id = v_uid;
  DELETE FROM public.shop_item_photos WHERE owner_id = v_uid;
  -- CHANGED (SHO-036 review): live_at clears too, as shops_withdraw_item does.
  UPDATE public.shop_items SET status = 'withdrawn', live_at = NULL, updated_at = now()
   WHERE shop_id = v_shop.id AND status IN ('live', 'pending_review');
  DELETE FROM public.shop_follows WHERE shop_id = v_shop.id;
  -- Open custom requests close, and each buyer hears why. Each row is closed once (RETURNING picks only rows still
  -- open), so nobody is told twice.
  FOR r IN
    UPDATE public.shop_custom_requests
       -- CHANGED (SHO-036 review): closed_reason says the shop closed it, so neither side reads "withdrew".
       SET status = 'withdrawn', closed_reason = 'shop_closed', closed_at = now(), updated_at = now()
     WHERE shop_id = v_shop.id AND status IN ('requested', 'quoted')
    RETURNING buyer_id
  LOOP
    CONTINUE WHEN r.buyer_id IS NULL OR public.are_users_blocked(r.buyer_id, v_uid);
    PERFORM public.declutter_notify(r.buyer_id, 'info', 'Custom order request closed',
      format('%s closed its shop, so your custom order request is closed. Nothing was charged.', v_shop.name),
      '/shops/orders', v_uid);
  END LOOP;
  UPDATE public.shops SET closed_at = now(), paused = true, updated_at = now() WHERE id = v_shop.id;
  RETURN v_paths;
END;
$fn$;
REVOKE ALL ON FUNCTION public.shops_close_my_shop() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_close_my_shop() TO authenticated, service_role;

-- Newest: 20261206213618_shops_custom_price_ready_from.sql. CHANGED: returns closed_reason (marked).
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
                 'closed_reason', r.closed_reason) AS j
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
