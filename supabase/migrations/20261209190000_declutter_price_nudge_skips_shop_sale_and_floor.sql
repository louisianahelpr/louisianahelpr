-- DEC-354 (Declutter deep audit 12-03): the "Drop the price?" nudge pointed at listings that cannot be lowered.
-- declutter_price_nudge_sweep (20261030141656) told a seller to drop a listing that is in a running shop sale, and its
-- link opened Change price, which refuses "End your sale to change prices". declutter_selling_home (newest:
-- 20261209083513, FTU-1782) counted those too, and also listings already at their lowest price, so Selling's To do said "Drop
-- prices" for listings the editor could not lower, and its button kept reopening the same one.
--
-- Now both skip a listing with an open declutter_shop_sale_items row (restored_at IS NULL, the shop sale's own "this
-- price is the sale's" mark, 20261120014036), and selling_home's price_drops also requires
-- declutter_price_nudge_cents(current, floor) IS NOT NULL (the sweep's own CONTINUE WHEN v_cents IS NULL). It also
-- returns todo.price_drop_ids, the same listings, so the screen opens exactly what the count holds.
--
-- Bodies are restated verbatim from those migrations apart from the lines marked CHANGED 20261209190000; signatures,
-- return types, SECURITY DEFINER, search_path, grants and comments are unchanged. todo gains one key (additive).
-- REPLAY-SAFE: CREATE OR REPLACE with unchanged signatures; grants restated.
-- Proof: src/test/pglite/declutterPriceNudgeSkipsSale.pglite.mjs (applied 3x; NEW_MIGRATION=skip RED).

CREATE OR REPLACE FUNCTION public.declutter_price_nudge_sweep()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
SET lock_timeout TO '1s'
AS $fn$
DECLARE
  r record;
  v_cents integer;
  v_claimed uuid;
  v_told integer := 0;
  v_errors integer := 0;
  v_locked integer := 0;
BEGIN
  FOR r IN
    SELECT i.id, i.seller_id, i.title, i.current_price_cents, p.floor_price_cents
      FROM public.declutter_items i
      JOIN public.declutter_item_private p ON p.item_id = i.id
     WHERE i.status = 'live'
       AND i.current_price_cents > 0
       AND NOT COALESCE(i.is_seed, false)
       -- Owner rule: test stuff never shows. A test account's or a seed profile's listing is never nudged.
       AND NOT EXISTS (SELECT 1 FROM public.test_accounts t WHERE t.user_id = i.seller_id)
       AND NOT EXISTS (SELECT 1 FROM public.profiles pr WHERE pr.user_id = i.seller_id AND pr.is_seed)
       AND i.live_at IS NOT NULL
       AND i.live_at + interval '14 days' <= now()
       AND NOT (i.sale_mode = 'offers' AND i.drop_pct > 0 AND NOT COALESCE(p.drops_stopped, false))
       AND NOT EXISTS (SELECT 1 FROM public.declutter_offers o WHERE o.item_id = i.id AND o.status = 'accepted')
       AND NOT EXISTS (SELECT 1 FROM public.declutter_cart_items c
                        WHERE c.item_id = i.id AND c.status IN ('in_cart', 'paid'))
       -- CHANGED 20261209190000 (DEC-354): a listing in a running shop sale cannot have its price changed (Change price
       -- refuses "End your sale to change prices"), so it is never told to drop it.
       AND NOT EXISTS (SELECT 1 FROM public.declutter_shop_sale_items x WHERE x.item_id = i.id AND x.restored_at IS NULL)
       AND NOT EXISTS (SELECT 1 FROM public.declutter_price_nudges n
                        WHERE n.item_id = i.id AND n.notified_at > now() - interval '14 days')
       AND public.feature_enabled_for_user('declutter', i.seller_id)
       AND NOT public.declutter_member_out(i.seller_id)
     ORDER BY i.id
     LIMIT 500
  LOOP
    BEGIN
      v_cents := public.declutter_price_nudge_cents(r.current_price_cents, r.floor_price_cents);
      CONTINUE WHEN v_cents IS NULL;
      -- Claim first: a listing another run told in the last 14 days is never told twice.
      v_claimed := NULL;
      INSERT INTO public.declutter_price_nudges AS n (item_id, notified_at) VALUES (r.id, now())
        ON CONFLICT (item_id) DO UPDATE SET notified_at = now()
        WHERE n.notified_at <= now() - interval '14 days'
        RETURNING n.item_id INTO v_claimed;
      CONTINUE WHEN v_claimed IS NULL;
      PERFORM public.declutter_notify(r.seller_id, 'declutter_listings',
        format('%s hasn''t sold yet. Drop the price?', r.title),
        format('Try $%s, about 15%% less. Nothing changes until you save it.', v_cents / 100),
        '/declutter?tab=selling&manage=' || r.id::text || '&drop=1', r.seller_id);
      v_told := v_told + 1;
    EXCEPTION WHEN lock_not_available THEN
      v_locked := v_locked + 1;
    WHEN OTHERS THEN
      v_errors := v_errors + 1;
      PERFORM public.log_cron_defect('declutter_price_nudge_sweep', r.id::text,
        format('price nudge for listing %s failed: %s (%s)', r.id, SQLERRM, SQLSTATE));
    END;
  END LOOP;
  RETURN jsonb_build_object('told', v_told, 'skipped_locked', v_locked, 'errors', v_errors);
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_price_nudge_sweep() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.declutter_price_nudge_sweep() TO service_role;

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

  SELECT jsonb_build_object(
           'sales', count(*) FILTER (WHERE o.paid_at > v_now - interval '7 days'),
           'earnings_cents', COALESCE(sum(o.items_cents - o.bundle_discount_cents) FILTER (WHERE o.paid_at > v_now - interval '7 days'), 0)),
         jsonb_build_object(
           'sales', count(*) FILTER (WHERE o.paid_at <= v_now - interval '7 days'),
           'earnings_cents', COALESCE(sum(o.items_cents - o.bundle_discount_cents) FILTER (WHERE o.paid_at <= v_now - interval '7 days'), 0))
    INTO v_week, v_last
    FROM public.declutter_orders o
   WHERE o.seller_id = v_uid
     AND o.status IN ('paid', 'handed_over')
     AND o.paid_at > v_now - interval '14 days'
     -- CHANGED 20261209083513 (FTU-1782): a free item handed over is a giveaway, not a sale.
     AND o.items_cents > 0;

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
