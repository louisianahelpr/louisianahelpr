-- Fix queue 12-03 Q5-106 review follow-up (SHO-428): a chargeback closes reviews on EVERY Shops order, not only on
-- downloads.
--
-- shop_order_review_window_open (20261204071406) read only shop_orders.digital_access_revoked_at, which
-- shop_digital_dispute_event (20261108185110) sets only WHERE is_digital: nothing recorded a chargeback on a physical
-- order, so either side could still review a physical order with an open chargeback during its first 30 days.
--
-- 1. shop_orders.chargeback_at: set when a chargeback opens (or is lost) on the order's payment, cleared when it is
--    won. The same open-or-lost bar the download access uses.
-- 2. shop_digital_dispute_event: restated VERBATIM from its newest CREATE (20261108185110) plus one UPDATE that
--    records the chargeback on every Shops order with that payment, with no is_digital filter. It is already called
--    by stripe-webhook's chargeDisputeCreated ('opened', never on an inquiry) and chargeDisputeClosed ('lost'/'won'),
--    so no webhook change is needed. The return values are unchanged ('not_digital' / 'revoked' / 'restored').
-- 3. shop_order_review_window_open: restated VERBATIM from 20261204071406 plus AND o.chargeback_at IS NULL.
--
-- MONEY: none (no amount, fee, refund or payout changes; a flag is recorded). AUTHZ: same grants, both functions
-- service_role only.
-- REPLAY-SAFE: ADD COLUMN IF NOT EXISTS; CREATE OR REPLACE; REVOKE/GRANT restated.
-- Proof: src/test/pglite/shopsChargebackEveryOrder.pglite.mjs (3x; NEW_MIGRATION=skip red).

ALTER TABLE public.shop_orders ADD COLUMN IF NOT EXISTS chargeback_at timestamptz;
COMMENT ON COLUMN public.shop_orders.chargeback_at IS
  'SHO-428: when a chargeback opened on this order''s payment; stays set if it is lost, cleared when it is won (shop_digital_dispute_event). Closes reviews (shop_order_review_window_open).';

CREATE OR REPLACE FUNCTION public.shop_digital_dispute_event(p_payment_intent_id text, p_event text)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  o public.shop_orders;
BEGIN
  IF p_event IS NULL OR p_event NOT IN ('opened', 'lost', 'won') THEN
    RAISE EXCEPTION 'invalid_event' USING ERRCODE = '22023';
  END IF;
  -- NEW (SHO-428): every Shops order paid with this payment, download or not, records the chargeback.
  UPDATE public.shop_orders
     SET chargeback_at = CASE WHEN p_event = 'won' THEN NULL ELSE COALESCE(chargeback_at, now()) END
   WHERE stripe_payment_intent_id = p_payment_intent_id;
  SELECT * INTO o FROM public.shop_orders
   WHERE stripe_payment_intent_id = p_payment_intent_id AND is_digital FOR UPDATE;
  IF NOT FOUND THEN
    RETURN 'not_digital';
  END IF;
  IF p_event = 'won' THEN
    UPDATE public.shop_orders SET digital_access_revoked_at = NULL WHERE id = o.id;
    RETURN 'restored';
  END IF;
  UPDATE public.shop_orders SET digital_access_revoked_at = COALESCE(digital_access_revoked_at, now()) WHERE id = o.id;
  RETURN 'revoked';
END;
$fn$;
REVOKE ALL ON FUNCTION public.shop_digital_dispute_event(text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.shop_digital_dispute_event(text, text) TO service_role;

-- The order's review window: handed over, at most 30 days ago, no open problem report, no open or lost chargeback.
CREATE OR REPLACE FUNCTION public.shop_order_review_window_open(p_order_id uuid)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
BEGIN
  IF p_order_id IS NULL THEN
    RETURN false;
  END IF;
  RETURN COALESCE((
    SELECT o.handed_over_at IS NOT NULL
       AND o.handed_over_at >= now() - interval '30 days'
       AND o.digital_access_revoked_at IS NULL
       AND o.chargeback_at IS NULL
       AND NOT EXISTS (SELECT 1 FROM public.shop_handovers h
                        WHERE h.order_id = o.id AND h.problem_at IS NOT NULL AND h.confirmed_at IS NULL)
      FROM public.shop_orders o
     WHERE o.id = p_order_id), false);
END;
$fn$;
REVOKE ALL ON FUNCTION public.shop_order_review_window_open(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.shop_order_review_window_open(uuid) TO service_role;
