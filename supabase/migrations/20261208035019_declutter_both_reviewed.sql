-- Fix queue 12-03, packet Q4-34, DEC-505 (review follow-up). After a review is sent the card said "It shows on
-- <handover + 14 days>, or sooner if <name> reviews you too", even once the other person HAD reviewed, when both
-- reviews are already public (declutter_visible_reviews: both in, or 14 days after the handover). The card had no way
-- to know: declutter_reviews is service-role only and declutter_visible_reviews returns no order id.
--
-- NEW declutter_both_reviewed(order) answers ONE boolean for the caller: has the caller's side reviewed this order
-- (and that review was not removed) AND has the other side reviewed it too. It says nothing about the other review's
-- words or stars, and nothing at all until the caller has reviewed, so the blind rule holds (nobody learns the other
-- side reviewed before sending their own).
-- Proof: src/test/pglite/q434DeclutterBothReviewed.pglite.mjs (RED without this file, GREEN applied 3x).
-- MONEY: none. AUTHZ: authenticated, own orders only (not a party = false).
-- REPLAY-SAFE: CREATE OR REPLACE.

CREATE OR REPLACE FUNCTION public.declutter_both_reviewed(p_order_id uuid)
RETURNS boolean
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_side text;
BEGIN
  IF p_order_id IS NULL THEN
    RETURN false;
  END IF;
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  SELECT public.declutter_order_side(o.buyer_id, o.seller_id, v_uid) INTO v_side
    FROM public.declutter_orders o WHERE o.id = p_order_id;
  IF v_side IS NULL THEN
    RETURN false;
  END IF;
  RETURN EXISTS (SELECT 1 FROM public.declutter_reviews r
                  WHERE r.order_id = p_order_id AND r.reviewer_side = v_side AND r.removed_at IS NULL)
     AND EXISTS (SELECT 1 FROM public.declutter_reviews r
                  WHERE r.order_id = p_order_id AND r.reviewer_side <> v_side);
END
$fn$;

REVOKE ALL ON FUNCTION public.declutter_both_reviewed(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_both_reviewed(uuid) TO authenticated, service_role;
