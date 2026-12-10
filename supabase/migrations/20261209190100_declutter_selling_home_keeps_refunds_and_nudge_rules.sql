-- Train merge (Q4-46 + DEC-354): two migrations restated declutter_selling_home from the same base (20261209083513,
-- FTU-1782). 20261209171446 (Q4-46, DEC-246) fixed the sales and earnings counts: no bundle discount taken off twice,
-- refunds after the handover come off the earnings, and a sale refunded in full is no longer a sale. 20261209190000
-- (DEC-354) made the price-drop to-do skip shop-sale and lowest-price listings and added todo.price_drop_ids. Being
-- newer, 20261209190000 replaced the Q4-46 body and dropped its fix. This restates the function with BOTH changes:
-- 20261209190000's body verbatim apart from the sales block, which is 20261209171446's verbatim.
-- Signature, return type, SECURITY DEFINER, search_path, grants and comment unchanged.
-- REPLAY-SAFE: CREATE OR REPLACE with an unchanged signature; grants restated.

CREATE OR REPLACE FUNCTION public.declutter_selling_home()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_now timestamptz := now();
  v_week jsonb;
  v_last jsonb;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;

  -- CHANGED 20261209171446 (DEC-246): items_cents is already the bundle-discounted total (checkout sums the discounted line prices;
  -- bundle_discount_cents is kept for the record), so it is no longer taken off twice. A refund after the handover
  -- leaves the order 'handed_over'; what it took back is the payout's refunded_cents (declutter_rebook_payout), so it
  -- comes off the earnings, and a sale refunded in full (items and all) is no longer counted as a sale.
  SELECT jsonb_build_object(
           'sales', count(*) FILTER (WHERE o.paid_at > v_now - interval '7 days' AND NOT o.refunded_whole),
           'earnings_cents', COALESCE(sum(o.earned) FILTER (WHERE o.paid_at > v_now - interval '7 days'), 0)),
         jsonb_build_object(
           'sales', count(*) FILTER (WHERE o.paid_at <= v_now - interval '7 days' AND NOT o.refunded_whole),
           'earnings_cents', COALESCE(sum(o.earned) FILTER (WHERE o.paid_at <= v_now - interval '7 days'), 0))
    INTO v_week, v_last
    FROM (SELECT o2.paid_at,
                 greatest(0, o2.items_cents - least(COALESCE(p.refunded_cents, 0), o2.items_cents)) AS earned,
                 COALESCE(p.refunded_cents, 0) > 0 AND COALESCE(p.refunded_cents, 0) >= o2.items_cents AS refunded_whole
            FROM public.declutter_orders o2
            LEFT JOIN public.declutter_payouts p ON p.order_id = o2.id
           WHERE o2.seller_id = v_uid
             AND o2.status IN ('paid', 'handed_over')
             AND o2.paid_at > v_now - interval '14 days'
             -- CHANGED 20261209083513 (FTU-1782): a free item handed over is a giveaway, not a sale.
             AND o2.items_cents > 0) o;

  v_week := v_week || (
    SELECT jsonb_build_object(
             -- CHANGED 20261120121830: both columns are uuid (was viewer_id::text vs a uuid device_id, 42804).
             'views', count(DISTINCT (v.item_id, COALESCE(v.viewer_id, v.device_id))) FILTER (WHERE v.created_at > v_now - interval '7 days'))
      FROM public.declutter_item_views v
      JOIN public.declutter_items i ON i.id = v.item_id
     WHERE i.seller_id = v_uid
       AND v.created_at > v_now - interval '14 days');
  v_last := v_last || (
    SELECT jsonb_build_object(
             -- CHANGED 20261120121830: both columns are uuid (was viewer_id::text vs a uuid device_id, 42804).
             'views', count(DISTINCT (v.item_id, COALESCE(v.viewer_id, v.device_id))) FILTER (WHERE v.created_at <= v_now - interval '7 days'))
      FROM public.declutter_item_views v
      JOIN public.declutter_items i ON i.id = v.item_id
     WHERE i.seller_id = v_uid
       AND v.created_at > v_now - interval '14 days');

  v_week := v_week || (
    SELECT jsonb_build_object('saves', count(*) FILTER (WHERE w.created_at > v_now - interval '7 days'))
      FROM public.declutter_watchlist w
      JOIN public.declutter_items i ON i.id = w.item_id
     WHERE i.seller_id = v_uid AND w.user_id <> v_uid AND w.created_at > v_now - interval '14 days');
  v_last := v_last || (
    SELECT jsonb_build_object('saves', count(*) FILTER (WHERE w.created_at <= v_now - interval '7 days'))
      FROM public.declutter_watchlist w
      JOIN public.declutter_items i ON i.id = w.item_id
     WHERE i.seller_id = v_uid AND w.user_id <> v_uid AND w.created_at > v_now - interval '14 days');

  RETURN jsonb_build_object(
    'week', v_week,
    'last_week', v_last,
    'todo', jsonb_build_object(
      'to_relist', (SELECT count(*) FROM public.declutter_items i WHERE i.seller_id = v_uid AND i.status = 'paused'),
      'price_drops', (
        SELECT count(*)
          FROM public.declutter_items i
          JOIN public.declutter_item_private p ON p.item_id = i.id
         WHERE i.seller_id = v_uid
           AND i.status = 'live'
           AND i.current_price_cents > 0
           AND i.live_at IS NOT NULL
           AND i.live_at + interval '14 days' <= v_now
           AND NOT (i.sale_mode = 'offers' AND i.drop_pct > 0 AND NOT COALESCE(p.drops_stopped, false))
           -- CHANGED 20261209190000 (DEC-354): the nudge sweep's own rule. Never a listing in a running shop sale (its
           -- price cannot be changed until the sale ends), and never one already at its lowest price (nothing lower).
           AND NOT EXISTS (SELECT 1 FROM public.declutter_shop_sale_items x WHERE x.item_id = i.id AND x.restored_at IS NULL)
           AND public.declutter_price_nudge_cents(i.current_price_cents, p.floor_price_cents) IS NOT NULL),
      -- CHANGED 20261209190000 (DEC-354): which listings those are, oldest live first, so Selling's "Drop prices" opens
      -- exactly the listings this count holds (the floor is private to this read; the screen cannot tell on its own).
      'price_drop_ids', (
        SELECT COALESCE(jsonb_agg(i.id ORDER BY i.live_at, i.id), '[]'::jsonb)
          FROM public.declutter_items i
          JOIN public.declutter_item_private p ON p.item_id = i.id
         WHERE i.seller_id = v_uid
           AND i.status = 'live'
           AND i.current_price_cents > 0
           AND i.live_at IS NOT NULL
           AND i.live_at + interval '14 days' <= v_now
           AND NOT (i.sale_mode = 'offers' AND i.drop_pct > 0 AND NOT COALESCE(p.drops_stopped, false))
           -- CHANGED 20261209190000 (DEC-354): the nudge sweep's own rule. Never a listing in a running shop sale (its
           -- price cannot be changed until the sale ends), and never one already at its lowest price (nothing lower).
           AND NOT EXISTS (SELECT 1 FROM public.declutter_shop_sale_items x WHERE x.item_id = i.id AND x.restored_at IS NULL)
           AND public.declutter_price_nudge_cents(i.current_price_cents, p.floor_price_cents) IS NOT NULL),
      'savers_to_offer', (
        SELECT count(*)
          FROM public.declutter_items i
         WHERE i.seller_id = v_uid
           AND i.status = 'live'
           AND i.current_price_cents >= 200
           AND EXISTS (SELECT 1 FROM public.declutter_watchlist w WHERE w.item_id = i.id AND w.user_id <> v_uid)
           AND NOT EXISTS (SELECT 1 FROM public.declutter_saver_offer_sends s
                            WHERE s.item_id = i.id AND s.created_at > v_now - interval '24 hours'))),
    -- CHANGED 20261209083513 (FTU-1782): "items for sale, worth $X if they sell" counts priced listings only, so a
    -- free giveaway never reads as "1 item for sale, worth $0 if it sells".
    'live_count', (SELECT count(*) FROM public.declutter_items i WHERE i.seller_id = v_uid AND i.status = 'live'
                     AND i.current_price_cents > 0),
    'live_value_cents', (SELECT COALESCE(sum(i.current_price_cents), 0) FROM public.declutter_items i
                          WHERE i.seller_id = v_uid AND i.status = 'live' AND i.current_price_cents > 0));
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_selling_home() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_selling_home() TO authenticated, service_role;
COMMENT ON FUNCTION public.declutter_selling_home() IS
  'Declutter top 5 #2 (owner 11-19): the caller''s own Selling home: to-do counts and the last 7 days vs the 7 before.';
