-- SHO-004 review (fix queue 12-03, packet Q1-04): with Shops switched off, an order that is still open could not be
-- finished. ShopsGate lets the buyer and the shop back onto their order screens (Orders tab, shop dashboard) while an
-- order is held or accepted, but two reads those screens make still refused with feature_disabled:
--   - shops_order_service_address (20261106164313): an at-home service order showed the shop an error where the work
--     address should be, so the shop could not go do the work it was already paid for;
--   - shops_order_helpr_task (20261107164311): a Helpr delivery showed "couldn't load the Helpr time".
-- Both are restated verbatim from their newest CREATE, except the bare PERFORM require_feature('shops'): it now runs
-- only when Shops is off for the caller AND the caller is not the buyer or the shop owner (seller) of an order that is
-- held, accepted or handed_over. A stranger, a closed order and a signed-out caller still get feature_disabled while
-- Shops is off, and every other check after it (sign-in, banned, party, the shop sees the address only after it said
-- yes, Helpr delivery only) is unchanged. Order chat while paused is tracked separately (SHO-404).
-- Replay-safe: CREATE OR REPLACE only; grants restated.

-- RESTATED from 20261106164313_shops_service_at_buyer.sql (newest CREATE), paused-order carve-out added.
CREATE OR REPLACE FUNCTION public.shops_order_service_address(p_order_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  o public.shop_orders%ROWTYPE;
  a public.shop_order_service_addresses%ROWTYPE;
BEGIN
  -- SHO-004: Shops off still lets the buyer or the shop of an open order read it, so the order can be finished.
  IF NOT public.feature_enabled_for('shops') AND NOT EXISTS (
       SELECT 1 FROM public.shop_orders so
        WHERE so.id = p_order_id AND v_uid IS NOT NULL
          AND (so.buyer_id = v_uid OR so.seller_id = v_uid)
          AND so.status IN ('held', 'accepted', 'handed_over')) THEN
    PERFORM public.require_feature('shops');
  END IF;
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO o FROM public.shop_orders WHERE id = p_order_id;
  -- The same answer for no order and an order that is not the caller's.
  IF o.id IS NULL OR (o.buyer_id IS DISTINCT FROM v_uid AND o.seller_id IS DISTINCT FROM v_uid) THEN
    RAISE EXCEPTION 'order_not_found' USING ERRCODE = 'PT404';
  END IF;
  -- The shop sees it only after it said yes.
  IF o.buyer_id IS DISTINCT FROM v_uid AND o.status NOT IN ('accepted', 'handed_over') THEN
    RETURN NULL;
  END IF;
  SELECT * INTO a FROM public.shop_order_service_addresses WHERE order_id = o.id;
  IF a.order_id IS NULL THEN
    RETURN NULL;
  END IF;
  RETURN jsonb_build_object('line1', a.line1, 'city', a.city, 'state', a.state, 'postal_code', a.postal_code);
END;
$fn$;
REVOKE ALL ON FUNCTION public.shops_order_service_address(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_order_service_address(uuid) TO authenticated, service_role;

-- RESTATED from 20261107164311_shops_order_helpr_task.sql (newest CREATE), paused-order carve-out added.
CREATE OR REPLACE FUNCTION public.shops_order_helpr_task(p_order_id uuid)
RETURNS uuid
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  o public.shop_orders;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  -- SHO-004: Shops off still lets the buyer or the shop of an open order read it, so the order can be finished.
  IF NOT public.feature_enabled_for('shops') AND NOT EXISTS (
       SELECT 1 FROM public.shop_orders so
        WHERE so.id = p_order_id
          AND (so.buyer_id = v_uid OR so.seller_id = v_uid)
          AND so.status IN ('held', 'accepted', 'handed_over')) THEN
    PERFORM public.require_feature('shops');
  END IF;
  SELECT * INTO o FROM public.shop_orders WHERE id = p_order_id;
  IF NOT FOUND OR (o.seller_id IS DISTINCT FROM v_uid AND o.buyer_id IS DISTINCT FROM v_uid) THEN
    RAISE EXCEPTION 'order_not_found' USING ERRCODE = 'PT404';
  END IF;
  IF o.fulfillment IS DISTINCT FROM 'helpr_delivers' THEN
    RETURN NULL;
  END IF;
  RETURN (SELECT t.id FROM public.helpr_tasks t WHERE t.source_kind = 'shop_delivery' AND t.source_id = o.id LIMIT 1);
END;
$fn$;
REVOKE ALL ON FUNCTION public.shops_order_helpr_task(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_order_helpr_task(uuid) TO authenticated, service_role;
