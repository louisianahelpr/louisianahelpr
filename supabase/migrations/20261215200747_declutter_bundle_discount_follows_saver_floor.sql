-- DEC-080 (Declutter deep audit 12-03, P18; owner Q2 pick A, 2026-12-15 "fix all 35, use your picks"): the seller's
-- bundle discount takes money off, and Browse shows "Bundle deal" only where it would.
--
-- Before: declutter_bundle_targets (20261027211754) priced each line at LEAST(base, GREATEST(100, floor, base less N%)).
-- When drops are off the sell form saves the lowest price as today's price (a floor the seller never chose; on prod
-- 12-03, 236 of 237 live listings), so the discount was exactly $0 at checkout and in the cart preview, while
-- declutter_bundle_sellers (20261030135334) put the "Bundle deal" chip on every card of any seller with a rule.
--
-- After (owner Q2 A: "a lowest price saved this way doesn't block the seller's own discounts ... the bundle
-- discount"): every bundle read uses declutter_saver_floor (20261212030000, FTUD-15), the rule the seller's other own
-- tools already use (Send them an offer, Auto-offer new savers, the shop sale): a stored lowest equal to today's price
-- with drops off reads as none; a lowest the seller typed under the price, or any lowest with drops on, still counts.
--   * declutter_bundle_targets (restated from 20261027211754): the floor is the saver floor of the line's item.
--     Checkout (declutter_start_checkout) and the cart preview (declutter_bundle_preview) both read it, so they agree.
--   * declutter_bundle_applies (restated from 20261211210000): the item page's "Bundle" box uses the same floor.
--   * declutter_bundle_sellers (restated from 20261030135334): a seller is listed (the Browse chip, the first-screen
--     read's bundle_sellers) only with at least one live listing the discount can lower.
--   * declutter_bundle_coverage (new): the seller's own count, "Applies to N of your M listings", for Listing defaults.
-- MONEY: the price only follows the seller's own pick (never under $1, never under a lowest they chose); no fee, charge
-- or payout rule changes. Buyer offers, auto-accept and the nightly drop keep the stored floor. Replay-safe: CREATE OR
-- REPLACE. Proof: src/test/pglite/declutterBundleSaverFloor.pglite.mjs. Guard: src/test/declutterBundleSaverFloor.test.ts.

CREATE OR REPLACE FUNCTION public.declutter_bundle_targets(p_seller_id uuid, p_lines uuid[])
RETURNS TABLE (line_id uuid, base_cents integer, target_cents integer)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
  WITH b AS (
    -- CHANGED (DEC-080): the saver floor (a lowest nobody chose reads as none), not the stored lowest.
    SELECT c.id, COALESCE(c.list_price_cents, c.price_cents) AS base,
           public.declutter_saver_floor(p.floor_price_cents, i.current_price_cents, i.drop_pct) AS floor
      FROM public.declutter_cart_items c
      LEFT JOIN public.declutter_item_private p ON p.item_id = c.item_id
      LEFT JOIN public.declutter_items i ON i.id = c.item_id
     WHERE c.id = ANY (p_lines) AND c.seller_id = p_seller_id
  ), r AS (
    SELECT rr.percent FROM public.declutter_bundle_rules rr WHERE rr.seller_id = p_seller_id
  ), n AS (
    SELECT count(*) FILTER (WHERE b.base > 0) AS paid FROM b
  )
  SELECT b.id, b.base,
         CASE WHEN b.base > 0 AND (SELECT paid FROM n) >= 2 AND EXISTS (SELECT 1 FROM r)
              THEN LEAST(b.base, GREATEST(100, COALESCE(b.floor, 100),
                         round(b.base * (100 - (SELECT percent FROM r)) / 100.0)::integer))
              ELSE b.base END
    FROM b;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_bundle_targets(uuid, uuid[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.declutter_bundle_targets(uuid, uuid[]) TO service_role;

CREATE OR REPLACE FUNCTION public.declutter_bundle_applies(p_item_ids uuid[])
RETURNS uuid[]
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  PERFORM public.require_feature('declutter');
  IF p_item_ids IS NULL OR cardinality(p_item_ids) = 0 THEN
    RETURN '{}'::uuid[];
  END IF;
  IF cardinality(p_item_ids) > 200 THEN
    RAISE EXCEPTION 'invalid_request' USING ERRCODE = '22023', HINT = 'Ask about at most 200 items at a time.';
  END IF;
  RETURN COALESCE((
    SELECT array_agg(i.id ORDER BY i.id)
      FROM public.declutter_items i
      JOIN public.declutter_bundle_rules r ON r.seller_id = i.seller_id
      LEFT JOIN public.declutter_item_private p ON p.item_id = i.id
     WHERE i.id = ANY (p_item_ids)
       AND i.status = 'live'
       AND NOT (i.is_seed AND public.seed_hidden_for(v_uid))
       -- CHANGED (DEC-080): the saver floor, as declutter_bundle_targets.
       AND i.current_price_cents > GREATEST(100, COALESCE(public.declutter_saver_floor(p.floor_price_cents, i.current_price_cents, i.drop_pct), 100))
  ), '{}'::uuid[]);
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_bundle_applies(uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_bundle_applies(uuid[]) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.declutter_bundle_sellers(p_seller_ids uuid[])
RETURNS uuid[]
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  -- CHANGED (DEC-080): who is asking, for the seed rule declutter_bundle_applies uses.
  v_uid uuid := (SELECT auth.uid());
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  PERFORM public.require_feature('declutter');
  IF p_seller_ids IS NULL OR cardinality(p_seller_ids) = 0 THEN
    RETURN '{}'::uuid[];
  END IF;
  IF cardinality(p_seller_ids) > 200 THEN
    RAISE EXCEPTION 'invalid_request' USING ERRCODE = '22023', HINT = 'Ask about at most 200 sellers at a time.';
  END IF;
  -- CHANGED (DEC-080): only a seller with at least one live listing the discount can lower (declutter_bundle_applies'
  -- rule), so the Browse chip never promises a deal that takes nothing off.
  RETURN COALESCE((
    SELECT array_agg(DISTINCT r.seller_id ORDER BY r.seller_id)
      FROM public.declutter_bundle_rules r
     WHERE r.seller_id = ANY (p_seller_ids)
       AND EXISTS (
         SELECT 1 FROM public.declutter_items i
           LEFT JOIN public.declutter_item_private p ON p.item_id = i.id
          WHERE i.seller_id = r.seller_id
            AND i.status = 'live'
            AND NOT (i.is_seed AND public.seed_hidden_for(v_uid))
            AND i.current_price_cents > GREATEST(100, COALESCE(public.declutter_saver_floor(p.floor_price_cents, i.current_price_cents, i.drop_pct), 100)))
  ), '{}'::uuid[]);
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_bundle_sellers(uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_bundle_sellers(uuid[]) TO authenticated, service_role;

-- DEC-080: the caller's own count for Listing defaults: live listings, and how many of them the bundle discount can
-- lower (the same floor rule). Reads only the caller's own rows.
CREATE OR REPLACE FUNCTION public.declutter_bundle_coverage()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  PERFORM public.require_feature('declutter');
  RETURN (
    SELECT jsonb_build_object(
             'live', count(*),
             'applies', count(*) FILTER (WHERE i.current_price_cents > GREATEST(100,
                          COALESCE(public.declutter_saver_floor(p.floor_price_cents, i.current_price_cents, i.drop_pct), 100))))
      FROM public.declutter_items i
      LEFT JOIN public.declutter_item_private p ON p.item_id = i.id
     WHERE i.seller_id = v_uid AND i.status = 'live'
  );
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_bundle_coverage() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_bundle_coverage() TO authenticated, service_role;
