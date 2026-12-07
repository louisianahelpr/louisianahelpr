-- Fix queue 12-03, packet Q2-07, SHO-194: the buyer's calendar greyed out days the server would still take.
--
-- shops_order_terms.full_days (newest 20261103073509) counted every held, accepted or handed_over order on a date.
-- The server's own daily-cap check, shop_day_count (newest 20261108185110, used by shops_request_order and
-- shops_accept_order), skips preorders (preorder_item_id IS NULL) and downloads (NOT is_digital). A download is dated
-- today and a preorder its ready-by date, so a shop with a cap of 3 that sold 3 downloads today had today greyed out
-- as "That day is full" for every buyer (readyDateProblem, src/lib/shops/orders.ts), and lost those orders.
--
-- RESTATED VERBATIM from 20261103073509. The ONLY change: the full_days subquery adds
-- `AND o.preorder_item_id IS NULL AND NOT o.is_digital`, the shop_day_count predicate. Return type, volatility,
-- SECURITY DEFINER, search_path and grants as before. No money moves; a STABLE read.
-- REPLAY-SAFE: CREATE OR REPLACE; shop_orders.preorder_item_id (20261108184654) and is_digital (20261108185110) are
-- older than this file. PGlite proof: src/test/pglite/fixQueueQ207FullDays.pglite.mjs.

CREATE OR REPLACE FUNCTION public.shops_order_terms(p_shop_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  s public.shops;
  v_today date := public.shop_local_today();
BEGIN
  PERFORM public.require_feature('shops');
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO s FROM public.shops WHERE id = p_shop_id;
  -- A member the owner blocked (or who blocked the owner) sees no terms, as
  -- shops_request_order refuses them (lh-authz-rls review, 2026-10-18).
  IF NOT FOUND OR NOT public.shop_visible_to(p_shop_id, v_uid) OR public.are_users_blocked(v_uid, s.owner_id) THEN
    RAISE EXCEPTION 'shop_not_found' USING ERRCODE = 'PT404';
  END IF;
  RETURN jsonb_build_object(
    'cancel_policy', s.cancel_policy,
    'ready_tap_cancel', s.ready_tap_cancel,
    'paused', s.paused,
    'open_weekdays', (SELECT COALESCE(jsonb_agg(DISTINCT h.weekday ORDER BY h.weekday), '[]'::jsonb)
                        FROM public.shop_hours h WHERE h.shop_id = s.id),
    'daily_order_cap', s.daily_order_cap,
    'today', v_today,
    'last_day', v_today + 90,
    'full_days', CASE WHEN s.daily_order_cap IS NULL THEN '[]'::jsonb ELSE (
      SELECT COALESCE(jsonb_agg(d ORDER BY d), '[]'::jsonb) FROM (
        SELECT o.ready_date AS d FROM public.shop_orders o
         WHERE o.seller_id = s.owner_id AND o.ready_date BETWEEN v_today AND v_today + 90
           AND o.status IN ('held', 'accepted', 'handed_over')
           -- CHANGED (SHO-194): the same rows shop_day_count counts (newest 20261108185110), so the calendar greys out
           -- only a day the server would refuse. A preorder never fills a day and a download takes no day's slot.
           AND o.preorder_item_id IS NULL AND NOT o.is_digital
         GROUP BY o.ready_date HAVING count(*) >= s.daily_order_cap) f) END);
END;
$fn$;

REVOKE ALL ON FUNCTION public.shops_order_terms(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_order_terms(uuid) TO authenticated, service_role;
