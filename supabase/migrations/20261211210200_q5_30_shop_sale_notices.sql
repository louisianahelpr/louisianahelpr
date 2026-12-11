-- DEC-370 (Q5-30): the seller is told when a shop sale starts and when it ends. declutter_shop_sale_sweep RESTATED
-- from 20261120014036 with one notice at each of those two points (declutter_notify never rolls the sweep back).
-- Proof: src/test/pglite/declutterShopSaleNotices.pglite.mjs.

CREATE OR REPLACE FUNCTION public.declutter_shop_sale_sweep()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
SET lock_timeout TO '1s'
AS $fn$
DECLARE
  r record;
  v_started integer := 0;
  v_ended integer := 0;
  v_items integer := 0;
  v_restored integer := 0;
  v_errors integer := 0;
  v_n integer;
  v_rows integer;
BEGIN
  -- Due to end (a sale whose end passed before it ever started ends too, having changed nothing).
  FOR r IN SELECT s.id, s.seller_id, s.status AS was FROM public.declutter_shop_sales s WHERE s.status IN ('scheduled', 'on') AND s.ends_at <= now() ORDER BY s.ends_at LIMIT 200 LOOP
    BEGIN
      UPDATE public.declutter_shop_sales SET status = 'ended', ended_at = now() WHERE id = r.id AND status IN ('scheduled', 'on');
      GET DIAGNOSTICS v_rows = ROW_COUNT;
      v_restored := v_restored + public.declutter_shop_sale_restore(r.id);
      v_ended := v_ended + 1;
      -- DEC-370: one notice when a sale that was running ends (a sale that never started changed nothing).
      IF v_rows > 0 AND r.was = 'on' THEN
        PERFORM public.declutter_notify(r.seller_id, 'declutter_listings', 'Your sale ended',
          'Your sale ended. Prices are back.', '/declutter?tab=selling', NULL);
      END IF;
    EXCEPTION WHEN OTHERS THEN
      v_errors := v_errors + 1;
      PERFORM public.log_cron_defect('declutter_shop_sale_sweep', r.id::text, format('ending shop sale %s failed: %s (%s)', r.id, SQLERRM, SQLSTATE));
    END;
  END LOOP;
  -- Review 11-19 #2: put-backs BEFORE any discount. Ended or cancelled sales with a listing still waiting (it was
  -- reserved or sold at the end): a listing that has reached a final status closes; one back on sale was already put
  -- back by trg_declutter_items_shop_sale_return; this catches anything else. No time limit (review #1: a sold
  -- listing can come back days later).
  FOR r IN SELECT DISTINCT s.id FROM public.declutter_shop_sales s
             JOIN public.declutter_shop_sale_items x ON x.sale_id = s.id AND x.restored_at IS NULL
            WHERE s.status IN ('ended', 'cancelled') LIMIT 500 LOOP
    BEGIN
      v_restored := v_restored + public.declutter_shop_sale_restore(r.id);
    EXCEPTION WHEN OTHERS THEN
      v_errors := v_errors + 1;
      PERFORM public.log_cron_defect('declutter_shop_sale_sweep', r.id::text, format('shop sale %s put-back failed: %s (%s)', r.id, SQLERRM, SQLSTATE));
    END;
  END LOOP;
  -- Due to start.
  FOR r IN SELECT s.id, s.seller_id, s.percent_off FROM public.declutter_shop_sales s WHERE s.status = 'scheduled' AND s.starts_at <= now() ORDER BY s.starts_at LIMIT 200 LOOP
    BEGIN
      UPDATE public.declutter_shop_sales SET status = 'on' WHERE id = r.id AND status = 'scheduled';
      GET DIAGNOSTICS v_rows = ROW_COUNT;
      v_n := public.declutter_shop_sale_apply(r.id);
      v_items := v_items + v_n;
      v_started := v_started + 1;
      -- DEC-370: one notice when the sale starts, with how many listings it lowered.
      IF v_rows > 0 THEN
        PERFORM public.declutter_notify(r.seller_id, 'declutter_listings', 'Your sale is on',
          format('Your %s%% sale is on: %s %s.', r.percent_off, v_n, CASE WHEN v_n = 1 THEN 'listing' ELSE 'listings' END),
          '/declutter?tab=selling', NULL);
      END IF;
    EXCEPTION WHEN OTHERS THEN
      v_errors := v_errors + 1;
      PERFORM public.log_cron_defect('declutter_shop_sale_sweep', r.id::text, format('starting shop sale %s failed: %s (%s)', r.id, SQLERRM, SQLSTATE));
    END;
  END LOOP;
  -- Running sales: listings that went live since (relisted, newly posted) get the discount too.
  FOR r IN SELECT s.id FROM public.declutter_shop_sales s WHERE s.status = 'on' ORDER BY s.id LIMIT 500 LOOP
    BEGIN
      v_items := v_items + public.declutter_shop_sale_apply(r.id);
    EXCEPTION WHEN OTHERS THEN
      v_errors := v_errors + 1;
      PERFORM public.log_cron_defect('declutter_shop_sale_sweep', r.id::text, format('shop sale %s new listings failed: %s (%s)', r.id, SQLERRM, SQLSTATE));
    END;
  END LOOP;
  RETURN jsonb_build_object('started', v_started, 'ended', v_ended, 'discounted', v_items, 'put_back', v_restored, 'errors', v_errors);
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_shop_sale_sweep() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.declutter_shop_sale_sweep() TO service_role;
