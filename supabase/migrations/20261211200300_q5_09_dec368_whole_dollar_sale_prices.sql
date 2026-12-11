-- Q5-09 DEC-368: a bulk % off and a shop sale wrote odd-cent prices ($39 at 15% = $33.15) while the nightly drop and the
-- price nudge land on whole dollars (garage-sale prices). Both now floor the cut to the dollar; a listing whose whole-dollar
-- result is not lower is skipped (CONTINUE WHEN v_cents >= current). Restated VERBATIM from 20261120015456 (bulk) and
-- 20261120014036 (shop sale apply), the newest definitions; the one change is marked CHANGED 20261211200000.
-- REPLAY-SAFE: CREATE OR REPLACE only. Proof: src/test/pglite/declutterWholeDollarSales.pglite.mjs (3x; NEW_MIGRATION=skip red).

CREATE OR REPLACE FUNCTION public.declutter_bulk_discount(p_item_ids uuid[], p_percent_off integer)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid;
  r record;
  v_cents integer;
  v_n integer := 0;
BEGIN
  PERFORM public.require_feature('declutter');
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  v_uid := public.declutter_assert_member(true);
  IF p_percent_off IS NULL OR p_percent_off < 5 OR p_percent_off > 50 THEN
    RAISE EXCEPTION 'invalid_input' USING ERRCODE = '22023', HINT = 'Pick between 5% and 50% off.';
  END IF;
  IF p_item_ids IS NULL OR cardinality(p_item_ids) = 0 OR cardinality(p_item_ids) > 100 THEN
    RAISE EXCEPTION 'invalid_input' USING ERRCODE = '22023', HINT = 'Pick 1 to 100 listings.';
  END IF;
  -- Review 11-19 #3: never on top of a running shop sale (the cut would stack on the sale price and stay after it).
  IF EXISTS (SELECT 1 FROM public.declutter_shop_sale_items x
               JOIN public.declutter_shop_sales s ON s.id = x.sale_id AND s.status = 'on'
               JOIN public.declutter_items i ON i.id = x.item_id AND i.seller_id = v_uid
              WHERE x.item_id = ANY (p_item_ids) AND x.restored_at IS NULL) THEN
    RAISE EXCEPTION 'sale_running' USING ERRCODE = '55000', HINT = 'End your sale to change prices.';
  END IF;
  FOR r IN
    SELECT i.id, i.current_price_cents, p.floor_price_cents
      FROM public.declutter_items i
      LEFT JOIN public.declutter_item_private p ON p.item_id = i.id
     WHERE i.id = ANY (p_item_ids)
       AND i.seller_id = v_uid
       AND i.status IN ('live', 'paused')
       AND i.current_price_cents >= 200
     ORDER BY i.id
     FOR UPDATE OF i
  LOOP
    -- CHANGED 20261211200000 (DEC-368): whole dollars like the nightly drop and the price nudge. Floor the cut to the dollar,
    -- and never under the lowest price (rounded up to the dollar) or $1.
    v_cents := greatest(100, (ceil(COALESCE(r.floor_price_cents, 100) / 100.0) * 100)::integer,
                        (floor(r.current_price_cents * (100 - p_percent_off) / 10000.0) * 100)::integer);
    CONTINUE WHEN v_cents >= r.current_price_cents;
    UPDATE public.declutter_items SET current_price_cents = v_cents, updated_at = now() WHERE id = r.id;
    v_n := v_n + 1;
  END LOOP;
  RETURN v_n;
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_bulk_discount(uuid[], integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_bulk_discount(uuid[], integer) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.declutter_shop_sale_apply(p_sale_id uuid)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_sale public.declutter_shop_sales%ROWTYPE;
  r record;
  v_cents integer;
  v_n integer := 0;
BEGIN
  SELECT * INTO v_sale FROM public.declutter_shop_sales WHERE id = p_sale_id AND status = 'on';
  IF NOT FOUND THEN
    RETURN 0;
  END IF;
  PERFORM set_config('declutter.shop_sale_engine', 'on', true);
  FOR r IN
    SELECT i.id, i.current_price_cents, p.floor_price_cents
      FROM public.declutter_items i
      LEFT JOIN public.declutter_item_private p ON p.item_id = i.id
     WHERE i.seller_id = v_sale.seller_id
       AND i.status = 'live'
       AND i.current_price_cents >= 200
       AND NOT EXISTS (SELECT 1 FROM public.declutter_shop_sale_items x
                        WHERE x.item_id = i.id AND (x.sale_id = p_sale_id OR x.restored_at IS NULL))
     ORDER BY i.id
     FOR UPDATE OF i SKIP LOCKED
  LOOP
    -- CHANGED 20261211200000 (DEC-368): whole dollars like the nightly drop and the price nudge. Floor the cut to the dollar,
    -- and never under the lowest price (rounded up to the dollar) or $1.
    v_cents := greatest(100, (ceil(COALESCE(r.floor_price_cents, 100) / 100.0) * 100)::integer,
                        (floor(r.current_price_cents * (100 - v_sale.percent_off) / 10000.0) * 100)::integer);
    CONTINUE WHEN v_cents >= r.current_price_cents;
    UPDATE public.declutter_items SET current_price_cents = v_cents, updated_at = now()
     WHERE id = r.id AND status = 'live' AND current_price_cents = r.current_price_cents;
    CONTINUE WHEN NOT FOUND;
    INSERT INTO public.declutter_shop_sale_items (sale_id, item_id, before_cents, sale_cents)
    VALUES (p_sale_id, r.id, r.current_price_cents, v_cents);
    v_n := v_n + 1;
  END LOOP;
  PERFORM set_config('declutter.shop_sale_engine', '', true);
  RETURN v_n;
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_shop_sale_apply(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.declutter_shop_sale_apply(uuid) TO service_role;
