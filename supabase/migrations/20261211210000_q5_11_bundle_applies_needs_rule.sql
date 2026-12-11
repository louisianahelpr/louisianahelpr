-- DEC-112 (deep audit Declutter, fix queue 1203 Q5-11): declutter_bundle_applies no longer tells a member whether a
-- seller left room below the asking price.
--
-- WHAT WAS WRONG: the read answered for any live item, so asking about an item of a seller with NO "Buy 2+" rule
-- still told the caller whether its price sat above the seller's private lowest price. That signal is private
-- (declutter_item_private has no read policy).
--
-- WHAT THIS CHANGES: only items whose seller has a bundle rule (declutter_bundle_rules) can be returned, the one case
-- the badge (useBundleSummary) needs. Everything else in the 20261028214524 definition is restated unchanged.
-- REPLAY-SAFETY: CREATE OR REPLACE. Proof: src/test/pglite/declutterBundleApplies.pglite.mjs. Guard: src/test/declutterBundleApplies.test.ts.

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
       AND i.current_price_cents > GREATEST(100, COALESCE(p.floor_price_cents, 100))
  ), '{}'::uuid[]);
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_bundle_applies(uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_bundle_applies(uuid[]) TO authenticated, service_role;
