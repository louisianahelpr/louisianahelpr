-- SHO-298 (fix queue 1203, Q2-05): Admin > Shops orders' "Refund..." dialog shows, beside each fault choice, the
-- amount that choice would send back to the buyer ("Buyer gets $20.12 back"), so the admin picks knowing the money.
--
-- shops_admin_refund_preview(p_order_id) is READ ONLY: it asks shop_refund_amounts (the same function
-- shop_write_refund records a refund from, newest 20261118060158) for each of the three reasons the dialog offers
-- and answers { reason: refund_cents }. It writes nothing and sends nothing. Admin only (has_role 'admin', else
-- admin_only 42501); an unknown order is order_not_found (PT404). SECURITY DEFINER because shop_refund_amounts reads
-- order money columns an ordinary member may not; the admin check is the first statement.
--
-- REPLAY-SAFETY: CREATE OR REPLACE of a new signature; grants restated after it.

CREATE OR REPLACE FUNCTION public.shops_admin_refund_preview(p_order_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
BEGIN
  IF v_uid IS NULL OR NOT public.has_role(v_uid, 'admin') THEN
    RAISE EXCEPTION 'admin_only' USING ERRCODE = '42501';
  END IF;
  IF p_order_id IS NULL OR NOT EXISTS (SELECT 1 FROM public.shop_orders WHERE id = p_order_id) THEN
    RAISE EXCEPTION 'order_not_found' USING ERRCODE = 'PT404';
  END IF;
  RETURN (
    SELECT jsonb_object_agg(r.reason, (SELECT a.refund_cents FROM public.shop_refund_amounts(p_order_id, r.reason) a LIMIT 1))
      FROM unnest(ARRAY['problem_shop_fault', 'problem_no_fault', 'problem_our_mistake']) AS r(reason));
END;
$fn$;

REVOKE ALL ON FUNCTION public.shops_admin_refund_preview(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_admin_refund_preview(uuid) TO authenticated, service_role;
