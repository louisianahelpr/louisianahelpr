-- Fix queue 1203 Q4-10 DEC-137: an ended Buying line said "Nothing was charged." when the card WAS charged and the
-- money is on its way back.
--
-- A payment that lands after the missed-checkout sweep closed the hold, or after the seller called the sale off, is
-- refunded by declutter_mark_order_paid (declutter_record_refund on the order), but the order stays 'expired' and never
-- gets a stripe_payment_intent_id: only the paid path sets it. declutter_my_refunded_cents (20261102033426) only summed
-- refunds on the order's own payment intent, so it returned no row for such an order, and the Buying tab had nothing to
-- tell the buyer their card was charged.
--
-- This restates declutter_my_refunded_cents from 20261102033426 with ONE added branch: for the caller's own EXPIRED
-- order that never had a payment intent, the sum of the refund rows recorded on that order that are on their way or
-- done (pending, succeeded, settled by hand). The first branch is unchanged, and the two never overlap (the new one
-- needs stripe_payment_intent_id IS NULL). Still read-only, still the caller's own orders, still at most 200 ids.
CREATE OR REPLACE FUNCTION public.declutter_my_refunded_cents(p_order_ids uuid[])
RETURNS TABLE (order_id uuid, refunded_cents integer)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := auth.uid();
BEGIN
  PERFORM public.require_feature('declutter');
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  IF coalesce(cardinality(p_order_ids), 0) > 200 THEN
    RAISE EXCEPTION 'too_many_orders' USING ERRCODE = '22023';
  END IF;
  RETURN QUERY
    SELECT o.id,
           (COALESCE((SELECT sum(r.refund_cents) FROM public.declutter_refunds r
                       WHERE r.order_id = o.id
                         AND r.stripe_payment_intent_id = o.stripe_payment_intent_id
                         AND r.status = 'succeeded'
                         AND NOT EXISTS (SELECT 1 FROM public.declutter_hand_refunds h
                                          WHERE h.stripe_refund_id = r.stripe_refund_ref)), 0)
            + COALESCE((SELECT sum(h.amount_cents) FROM public.declutter_hand_refunds h
                         WHERE h.stripe_payment_intent_id = o.stripe_payment_intent_id
                           AND h.failed_at IS NULL), 0)
            + COALESCE((SELECT sum(d.refund_cents) FROM public.declutter_delivery_refunds d
                         WHERE d.order_id = o.id
                           AND d.stripe_payment_intent_id = o.stripe_payment_intent_id
                           AND d.status = 'succeeded'), 0))::integer
      FROM public.declutter_orders o
     WHERE o.id = ANY (p_order_ids)
       AND o.buyer_id = v_uid
       AND o.stripe_payment_intent_id IS NOT NULL
    UNION ALL
    -- DEC-137: a payment recorded after the order had closed (late pay, seller called it off): refunded on the order.
    SELECT o.id, sum(r.refund_cents)::integer
      FROM public.declutter_orders o
      JOIN public.declutter_refunds r ON r.order_id = o.id
     WHERE o.id = ANY (p_order_ids)
       AND o.buyer_id = v_uid
       AND o.status = 'expired'
       AND o.stripe_payment_intent_id IS NULL
       AND r.status IN ('pending', 'succeeded', 'settled_by_hand')
     GROUP BY o.id;
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_my_refunded_cents(uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_my_refunded_cents(uuid[]) TO authenticated, service_role;
