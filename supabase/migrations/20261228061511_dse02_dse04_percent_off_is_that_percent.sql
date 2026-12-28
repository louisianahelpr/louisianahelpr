-- DSE-02: "Lower prices" on several listings refused every listing whose seller never set a lowest price ("already at their
-- lowest price"). DSE-04: "10% off" in both tools took more than 10%, because each price was cut down to a whole dollar.
-- Read only on production, 2026-12-28, over the 261 real live listings priced $2 or more ($2,970): bulk lowered 0 of them at any
-- percent, and the sale took $389 at "10% off". With this, both take 10% to the cent.
-- This replaces DEC-368's whole dollars in these two tools only; the nightly drop keeps its own. No price is changed by this
-- migration, and a sale already running keeps the prices it set.
-- Restated from 20261211200300_q5_09_dec368_whole_dollar_sale_prices.sql and
-- 20261212030000_ftud_h3_saver_floor_sale_preview_cart_seller_trades_pickup.sql. Safe to apply again.
-- PGlite: node src/test/pglite/dse02Dse04PercentOff.pglite.mjs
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
  v_floor integer;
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
    SELECT i.id, i.current_price_cents, p.floor_price_cents, i.drop_pct
      FROM public.declutter_items i
      LEFT JOIN public.declutter_item_private p ON p.item_id = i.id
     WHERE i.id = ANY (p_item_ids)
       AND i.seller_id = v_uid
       AND i.status IN ('live', 'paused')
       AND i.current_price_cents >= 200
     ORDER BY i.id
     FOR UPDATE OF i
  LOOP
    -- CHANGED (DSE-04): the percent picked, to the cent. The cut went down to a whole dollar (DEC-368), so "10% off" took 13%
    -- of a real shop's prices and turned $5 into $4. Never under the lowest price or $1.
    -- CHANGED (DSE-02): a lowest price the seller never chose (drops off, stored at the price) does not stop the cut, as in
    -- the shop sale (declutter_saver_floor). It refused every listing of a seller who never set one.
    v_floor := public.declutter_saver_floor(r.floor_price_cents, r.current_price_cents, r.drop_pct);
    v_cents := greatest(100, COALESCE(v_floor, 100), round(r.current_price_cents * (100 - p_percent_off) / 100.0)::integer);
    CONTINUE WHEN v_cents >= r.current_price_cents;
    UPDATE public.declutter_items SET current_price_cents = v_cents, updated_at = now() WHERE id = r.id;
    -- CHANGED (DSE-02): a lowest price nobody chose stays at the price, so it never ends up above it.
    IF v_floor IS NULL THEN
      UPDATE public.declutter_item_private SET floor_price_cents = v_cents WHERE item_id = r.id AND floor_price_cents > v_cents;
    END IF;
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
    SELECT i.id, i.current_price_cents, p.floor_price_cents, i.drop_pct  -- CHANGED (FTUD-16): drop_pct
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
    -- CHANGED (DSE-04): the percent picked, to the cent. The cut went down to a whole dollar (DEC-368), so "10% off" took 13%
    -- of a real shop's prices and turned $5 into $4. Never under the lowest price or $1.
    -- CHANGED (FTUD-16): a lowest price the seller never chose (declutter_saver_floor) does not stop the sale.
    v_cents := greatest(100, COALESCE(public.declutter_saver_floor(r.floor_price_cents, r.current_price_cents, r.drop_pct), 100),
                        round(r.current_price_cents * (100 - v_sale.percent_off) / 100.0)::integer);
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

CREATE OR REPLACE FUNCTION public.declutter_shop_sale_preview(p_percent_off integer)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid;
BEGIN
  PERFORM public.require_feature('declutter');
  v_uid := public.declutter_assert_member(true);
  IF p_percent_off IS NULL OR p_percent_off < 5 OR p_percent_off > 50 THEN
    RAISE EXCEPTION 'invalid_input' USING ERRCODE = '22023', HINT = 'Pick between 5% and 50% off.';
  END IF;
  RETURN (
    SELECT jsonb_build_object(
             'total', count(*),
             'lowered', count(*) FILTER (WHERE
               greatest(100, COALESCE(public.declutter_saver_floor(p.floor_price_cents, i.current_price_cents, i.drop_pct), 100),
                        round(i.current_price_cents * (100 - p_percent_off) / 100.0)::integer) < i.current_price_cents))
      FROM public.declutter_items i
      LEFT JOIN public.declutter_item_private p ON p.item_id = i.id
     WHERE i.seller_id = v_uid
       AND i.status = 'live'
       AND i.current_price_cents >= 200
       AND NOT EXISTS (SELECT 1 FROM public.declutter_shop_sale_items x WHERE x.item_id = i.id AND x.restored_at IS NULL));
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_shop_sale_preview(integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_shop_sale_preview(integer) TO authenticated, service_role;
