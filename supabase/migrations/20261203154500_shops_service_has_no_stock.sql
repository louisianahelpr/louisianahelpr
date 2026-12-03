-- SHO-108 (deep audit 12-03): a service could carry a hidden stock count.
--
-- Edit item hides "I have some ready now" for a service, but the form still sent the count when the box had been
-- ticked before the kind changed (or an AI suggestion changed it). The server took it: shops_check_item_fields
-- refused stock only for a download, and shops_set_item_stock had no kind check. Buyers then saw "Ready now (5 left)"
-- on a service, each booking took one, and at 0 it showed "Sold out for now" with no control left to fix it.
--
-- Fix (the app stops sending it too):
--   1. shops_check_item_fields, restated from 20261108182917 with one more refusal: a service has no stock count
--      (service_no_stock).
--   2. shops_set_item_stock, restated from 20261017061157 with the same refusal for a service item.
--   3. A one-off clean-up: a service with no option lists drops any stock count it carries. (With option lists the
--      count is rolled up from the options by trg_shop_items_variant_rollup, so it is left alone.)
-- Replay-safe: CREATE OR REPLACE; the UPDATE is a no-op once run.
-- Proof: src/test/pglite/shopsServiceHasNoStock.pglite.mjs (red with NEW_MIGRATION=skip).

-- 1. Restated from shops_check_item_fields (20261108182917_shops_digital_downloads.sql).
CREATE OR REPLACE FUNCTION public.shops_check_item_fields(
  p_kind text, p_subtype text, p_title text, p_description text, p_price_cents integer,
  p_lead_time_days integer, p_stock_count integer)
RETURNS void
LANGUAGE plpgsql
STABLE
SET search_path TO 'public', 'pg_temp'
AS $fn$
BEGIN
  IF p_kind IS NULL OR p_kind NOT IN ('made', 'home_food', 'farm', 'service', 'rental', 'digital') THEN
    RAISE EXCEPTION 'invalid_kind' USING ERRCODE = '22023';
  END IF;
  IF p_subtype IS NULL OR NOT EXISTS (SELECT 1 FROM public.shop_item_subtypes s WHERE s.slug = p_subtype AND s.kind = p_kind) THEN
    RAISE EXCEPTION 'invalid_subtype' USING ERRCODE = '22023';
  END IF;
  IF p_title IS NULL OR char_length(btrim(p_title)) NOT BETWEEN 3 AND 80 THEN
    RAISE EXCEPTION 'invalid_title' USING ERRCODE = '22023';
  END IF;
  IF char_length(COALESCE(p_description, '')) > 2000 THEN
    RAISE EXCEPTION 'description_too_long' USING ERRCODE = '22023';
  END IF;
  -- Owner 11-05 (answer 5): up to $5,000 an item, for catering and big orders.
  IF p_price_cents IS NULL OR p_price_cents NOT BETWEEN 100 AND 500000 THEN
    RAISE EXCEPTION 'invalid_price' USING ERRCODE = '22023', HINT = 'Set a price from $1 to $5,000.';
  END IF;
  IF p_lead_time_days IS NULL OR p_lead_time_days NOT BETWEEN 0 AND 60 THEN
    RAISE EXCEPTION 'invalid_lead_time' USING ERRCODE = '22023';
  END IF;
  IF p_stock_count IS NOT NULL AND p_stock_count NOT BETWEEN 0 AND 9999 THEN
    RAISE EXCEPTION 'invalid_stock' USING ERRCODE = '22023';
  END IF;
  -- CHANGED (digital): a download never runs out and is ready at once (no stock count, no lead time).
  IF p_kind = 'digital' AND (p_stock_count IS NOT NULL OR p_lead_time_days <> 0) THEN
    RAISE EXCEPTION 'digital_no_stock' USING ERRCODE = '22023', HINT = 'A download has no stock count and no wait.';
  END IF;
  -- SHO-108: a service is booked, never kept ready, so it has no stock count.
  IF p_kind = 'service' AND p_stock_count IS NOT NULL THEN
    RAISE EXCEPTION 'service_no_stock' USING ERRCODE = '22023', HINT = 'A service has no stock count.';
  END IF;
END;
$fn$;
REVOKE ALL ON FUNCTION public.shops_check_item_fields(text, text, text, text, integer, integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.shops_check_item_fields(text, text, text, text, integer, integer, integer) TO service_role;

-- 2. Restated from shops_set_item_stock (20261017061157_shops_items.sql).
CREATE OR REPLACE FUNCTION public.shops_set_item_stock(p_item_id uuid, p_stock_count integer, p_lead_time_days integer)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid;
  v_item public.shop_items%ROWTYPE;
BEGIN
  PERFORM public.require_feature('shops');
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  v_uid := public.shops_assert_owner_eligible();
  v_item := public.shops_lock_own_item(p_item_id, v_uid);
  IF v_item.status NOT IN ('draft', 'pending_review', 'live') THEN
    RAISE EXCEPTION 'item_not_editable' USING ERRCODE = '22023';
  END IF;
  IF p_stock_count IS NOT NULL AND p_stock_count NOT BETWEEN 0 AND 9999 THEN
    RAISE EXCEPTION 'invalid_stock' USING ERRCODE = '22023';
  END IF;
  -- SHO-108: a service has no stock count.
  IF v_item.kind = 'service' AND p_stock_count IS NOT NULL THEN
    RAISE EXCEPTION 'service_no_stock' USING ERRCODE = '22023', HINT = 'A service has no stock count.';
  END IF;
  IF p_lead_time_days IS NULL OR p_lead_time_days NOT BETWEEN 0 AND 60 THEN
    RAISE EXCEPTION 'invalid_lead_time' USING ERRCODE = '22023';
  END IF;
  UPDATE public.shop_items
     SET stock_count = p_stock_count, lead_time_days = p_lead_time_days, updated_at = now()
   WHERE id = p_item_id;
  RETURN p_stock_count;
END;
$fn$;
REVOKE ALL ON FUNCTION public.shops_set_item_stock(uuid, integer, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_set_item_stock(uuid, integer, integer) TO authenticated, service_role;

-- 3. A service drops a stock count it should never have had.
UPDATE public.shop_items
   SET stock_count = NULL, updated_at = now()
 WHERE kind = 'service' AND stock_count IS NOT NULL AND cardinality(option_names) = 0;
