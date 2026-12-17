-- SHO-281 (Shops audit 12-03, privacy): the shop read the buyer's home address for at-home work forever after the
-- work was finished (status 'handed_over' had no end). The shop now reads it only while the order is accepted, as the
-- delivery address rule already does ("never after the handover"). The buyer still reads it on every status.
--
-- RESTATED from 20261207102228_shops_paused_order_reads.sql (the newest CREATE); one line changed (marked CHANGED).
-- Proof: node src/test/pglite/shopsServiceAddressEndsAtHandover.pglite.mjs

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
  -- The shop sees it only after it said yes, and (CHANGED, SHO-281) only until the work is handed over: the buyer's
  -- home address is never the shop's to keep (as shops_order_delivery_address, "never after the handover").
  IF o.buyer_id IS DISTINCT FROM v_uid AND o.status <> 'accepted' THEN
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
