-- SHO-243 (Shops deep audit 12-03, Low): a closed order whose payment Stripe shows CAPTURED made declutter-money fail
-- every run forever. releaseShopHold pages ops and returns captured_needs_refund, but the row kept captured_at and
-- hold_released_at NULL, so shop_holds_to_release returned it on every 10-minute run; each run recorded a defect,
-- turned the run into a 500 and raised a cron-http ops alert, TEST-mode payments included.
-- Now:
--   1. shop_orders.hold_needs_hand_refund_at: stamped the first time a closed order's payment is found captured.
--   2. public.shop_hold_needs_hand_refund(order): stamps it (once; true only on the run that stamps). service_role only.
--   3. shop_holds_to_release (RESTATED from 20261018164442, its only definition; only the line marked CHANGED differs)
--      leaves a stamped row out, so it is paged and counted once, never retried.
-- MONEY: no money moves here. The payment still needs a refund by hand in Stripe (ops is paged, as before); an admin
-- tool to settle such a row is not part of this change (needs lh-money-escrow review).
-- REPLAY-SAFE: ADD COLUMN IF NOT EXISTS, CREATE OR REPLACE.
-- Proof: src/test/pglite/sho243ShopHoldNeedsHandRefund.pglite.mjs (applied 3x; NEW_MIGRATION=skip is red).

ALTER TABLE public.shop_orders ADD COLUMN IF NOT EXISTS hold_needs_hand_refund_at timestamptz;
COMMENT ON COLUMN public.shop_orders.hold_needs_hand_refund_at IS
  'SHO-243: when the hold release found this closed order''s payment captured (it needs a refund by hand); shop_holds_to_release then leaves it out.';

CREATE OR REPLACE FUNCTION public.shop_hold_needs_hand_refund(p_order_id uuid)
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
  WITH s AS (
    UPDATE public.shop_orders SET hold_needs_hand_refund_at = now()
     WHERE id = p_order_id AND hold_needs_hand_refund_at IS NULL AND hold_released_at IS NULL AND captured_at IS NULL
       AND status IN ('declined', 'expired', 'cancelled', 'superseded')
    RETURNING 1)
  SELECT EXISTS (SELECT 1 FROM s);
$fn$;
REVOKE ALL ON FUNCTION public.shop_hold_needs_hand_refund(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.shop_hold_needs_hand_refund(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.shop_holds_to_release(p_limit integer)
RETURNS TABLE (order_id uuid, buyer_id uuid, seller_id uuid, payment_intent_id text, livemode boolean,
               checkout_session_id text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
  SELECT o.id, o.buyer_id, o.seller_id, o.stripe_payment_intent_id, o.payment_livemode, o.stripe_checkout_session_id
    FROM public.shop_orders o
   WHERE o.status IN ('declined', 'expired', 'cancelled', 'superseded')
     AND o.stripe_payment_intent_id IS NOT NULL AND o.captured_at IS NULL AND o.hold_released_at IS NULL
     AND o.hold_needs_hand_refund_at IS NULL -- CHANGED (SHO-243): a captured one is paged once, never retried
   -- A row that keeps failing goes to the back, so it never blocks the others' cancels.
   ORDER BY o.hold_release_attempts, o.closed_at NULLS FIRST
   LIMIT least(greatest(COALESCE(p_limit, 20), 1), 100);
$fn$;
REVOKE ALL ON FUNCTION public.shop_holds_to_release(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.shop_holds_to_release(integer) TO service_role;
