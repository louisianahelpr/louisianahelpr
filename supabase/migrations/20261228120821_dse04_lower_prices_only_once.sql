-- DSE-04 review: "Lower prices" tapped again after a lost connection cut every price twice (10% became 19%), because the
-- first tap had gone through and nothing said so. The app now sends the price it shows with each listing, and only a
-- listing still at that price is lowered. A second send of the same tap changes nothing.
-- The cut itself is declutter_bulk_discount, whichever version is in place; its rules are not repeated here.
-- Safe to apply again. PGlite: node src/test/pglite/dse04LowerPricesOnce.pglite.mjs
CREATE OR REPLACE FUNCTION public.declutter_bulk_discount_once(p_item_ids uuid[], p_seen_cents integer[], p_percent_off integer)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_ids uuid[];
BEGIN
  PERFORM public.require_feature('declutter');
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  PERFORM public.declutter_assert_member(true);
  IF p_item_ids IS NULL OR p_seen_cents IS NULL OR cardinality(p_item_ids) = 0 OR cardinality(p_item_ids) > 100
     OR cardinality(p_item_ids) <> cardinality(p_seen_cents) THEN
    RAISE EXCEPTION 'invalid_input' USING ERRCODE = '22023', HINT = 'Pick 1 to 100 listings.';
  END IF;
  -- Locked first, in the order the cut locks them. A second send waits here, then reads the lowered price and finds nothing.
  SELECT array_agg(x.id) INTO v_ids FROM (
    SELECT i.id
      FROM public.declutter_items i
      JOIN unnest(p_item_ids, p_seen_cents) AS s(id, cents) ON s.id = i.id
     WHERE i.seller_id = (SELECT auth.uid()) AND i.current_price_cents = s.cents
     ORDER BY i.id
       FOR UPDATE OF i) x;
  IF v_ids IS NULL THEN
    RETURN 0;
  END IF;
  RETURN public.declutter_bulk_discount(v_ids, p_percent_off);
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_bulk_discount_once(uuid[], integer[], integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_bulk_discount_once(uuid[], integer[], integer) TO authenticated, service_role;
