-- Q2838 (finding: lh-money-escrow@3c698d4a2#1): a referral bonus stayed paid when the Declutter order that earned
-- it was refunded after handover.
--
-- WHAT WAS OPEN. The $5 + $5 is credited when a Declutter order is handed over (check_referral_bonus_declutter,
-- 20261121035500), and declutter_refund_after_handover leaves the order 'handed_over' (it adds a declutter_refunds
-- row), so referral_member_has_completed_job kept counting the refunded sale and nothing took the credits back. A
-- referrer and a friend could trade a $1 item, collect $5 + $5, and refund it. And a bonus that failed only wrote a
-- RAISE WARNING, which nobody sees.
--
-- THE FIX:
--   1. referral_member_has_completed_job: a handed-over order that was refunded IN FULL (a declutter_refunds row for
--      the order's own payment, any reason but 'refund_request_part', the agreed part refund where the buyer keeps the
--      item) no longer qualifies. A refunded DUPLICATE payment (another PaymentIntent, recorded under the same order)
--      leaves the sale standing (lh-money-escrow review #1). Jobs are unchanged.
--   2. referral_unsettle_for(p_a, p_b) (the refunded order's buyer and seller): for each referral pair either is in
--      (each pair once) that this order DID earn (both sides qualify when the order counts) and that no longer
--      qualifies without it, each of the pair's two bonus credits is taken back (a pair the order never touched, or
--      one still earned another way, is left alone; review #2): an UNREDEEMED one is deleted (it was never paid out; the member gets a notice), a
--      REDEEMED one (already cashed out to the member's bank by cash-out-credits) cannot be pulled back by the
--      database, so it is written to error_logs for staff to settle by hand. If the pair qualifies again later,
--      referral_settle_for credits it again (the one-per-reason row is gone).
--   3. A trigger on declutter_refunds (AFTER INSERT) runs it for the order's buyer and seller when a full refund of
--      the order's own payment is recorded on a handed-over order that counted (items_cents > 0, not seeded, buyer
--      is not the seller), whatever path recorded it. A credit claimed by a cash-out still in flight (redeemed, no
--      transfer id yet) is logged as such, to re-check (review #3). A failure never undoes the refund: it is caught and
--      written to error_logs.
--   4. check_referral_bonus_declutter: a failed bonus now also writes error_logs (was a RAISE WARNING only).
-- Jobs have the same gap after completion (a job refunded after it was completed); not changed here.
--
-- REPLAY-SAFE: CREATE OR REPLACE; DROP TRIGGER IF EXISTS before CREATE; the trigger only when declutter_refunds exists.
-- Proof: src/test/pglite/referralBonusReversedOnRefund.pglite.mjs (applied 3x; NEW_MIGRATION=skip is red).

CREATE OR REPLACE FUNCTION public.referral_member_has_completed_job(p_user uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
  SELECT p_user IS NOT NULL AND (
    EXISTS (
      SELECT 1 FROM public.jobs j
       WHERE j.status = 'completed' AND (j.helper_id = p_user OR j.customer_id = p_user))
    OR EXISTS (
      SELECT 1 FROM public.declutter_orders o
       WHERE o.status = 'handed_over' AND o.items_cents > 0 AND NOT o.is_seed
         AND o.buyer_id IS DISTINCT FROM o.seller_id
         AND (o.buyer_id = p_user OR o.seller_id = p_user)
         -- CHANGED 20261130030445 (Q2838): a sale refunded in full is not a sale.
         AND NOT EXISTS (SELECT 1 FROM public.declutter_refunds r
                          WHERE r.order_id = o.id AND r.reason IS DISTINCT FROM 'refund_request_part'
                            AND r.stripe_payment_intent_id IS NOT DISTINCT FROM o.stripe_payment_intent_id)));
$fn$;
REVOKE ALL ON FUNCTION public.referral_member_has_completed_job(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.referral_member_has_completed_job(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.referral_unsettle_for(p_a uuid, p_b uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_ref RECORD;
  v_gone RECORD;
  v_paid RECORD;
BEGIN
  IF p_a IS NULL AND p_b IS NULL THEN RETURN; END IF;
  -- Each pair once, even when the buyer and the seller are the two members of it (the $1 trade).
  FOR v_ref IN
    SELECT DISTINCT r.referrer_id, r.referred_id, r.referral_code_id
      FROM public.referrals r
     WHERE (r.referred_id IN (p_a, p_b) OR r.referrer_id IN (p_a, p_b))
       AND r.referrer_id IS NOT NULL AND r.referred_id IS NOT NULL
  LOOP
    -- Still earned (another sale or a job keeps both sides qualified): nothing to take back.
    CONTINUE WHEN (public.referral_member_has_completed_job(v_ref.referrer_id)
                   AND public.referral_member_has_completed_job(v_ref.referred_id)) IS TRUE;
    -- Not earned by this order either (the other side never qualified: an older rule, a job since reopened): this
    -- refund is not why, so it takes nothing back.
    CONTINUE WHEN ((v_ref.referrer_id IN (p_a, p_b) OR public.referral_member_has_completed_job(v_ref.referrer_id))
                   AND (v_ref.referred_id IN (p_a, p_b) OR public.referral_member_has_completed_job(v_ref.referred_id))) IS NOT TRUE;
    -- Never paid out: taken back, and the member is told.
    FOR v_gone IN
      DELETE FROM public.referral_credits c
       WHERE c.redeemed = false
         AND c.referral_code_id IS NOT DISTINCT FROM v_ref.referral_code_id
         AND ((c.user_id = v_ref.referred_id AND c.referred_user_id = v_ref.referrer_id AND c.reason = 'first_job_bonus')
           OR (c.user_id = v_ref.referrer_id AND c.referred_user_id = v_ref.referred_id AND c.reason = 'referrer_bonus'))
      RETURNING c.user_id
    LOOP
      INSERT INTO public.notifications (user_id, title, message, type, link)
      VALUES (v_gone.user_id, 'Referral bonus removed',
              'The Declutter sale that earned your $5 referral credit was refunded, so the credit was removed. You can earn it again with another job or Declutter sale or purchase.',
              'payment', '/profile?tab=referral');
    END LOOP;
    -- Already cashed out: the database cannot pull money back from a bank. Staff settle it by hand.
    FOR v_paid IN
      SELECT c.id, c.user_id, c.amount, c.stripe_transfer_id
        FROM public.referral_credits c
       WHERE c.redeemed = true
         AND c.referral_code_id IS NOT DISTINCT FROM v_ref.referral_code_id
         AND ((c.user_id = v_ref.referred_id AND c.referred_user_id = v_ref.referrer_id AND c.reason = 'first_job_bonus')
           OR (c.user_id = v_ref.referrer_id AND c.referred_user_id = v_ref.referred_id AND c.reason = 'referrer_bonus'))
    LOOP
      INSERT INTO public.error_logs (severity, message, tags, context)
      VALUES ('error',
              CASE WHEN v_paid.stripe_transfer_id IS NULL
                   THEN format('A referral bonus being cashed out right now was earned by a Declutter sale that was refunded: re-check credit %s ($%s) once the cash-out finishes.', v_paid.id, v_paid.amount)
                   ELSE format('A referral bonus already cashed out was earned by a Declutter sale that was refunded: settle $%s by hand.', v_paid.amount) END,
              jsonb_build_object('source', 'referral_bonus_refunded_after_cashout', 'area', 'payouts', 'credit_id', v_paid.id::text),
              jsonb_build_object('user_id', v_paid.user_id::text, 'stripe_transfer_id', v_paid.stripe_transfer_id));
    END LOOP;
  END LOOP;
END;
$fn$;
REVOKE ALL ON FUNCTION public.referral_unsettle_for(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.referral_unsettle_for(uuid, uuid) TO service_role;

-- A full refund recorded on a handed-over order: take back a bonus it alone earned.
CREATE OR REPLACE FUNCTION public.referral_bonus_reverse_on_declutter_refund()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  o RECORD;
BEGIN
  IF NEW.reason IS NOT DISTINCT FROM 'refund_request_part' OR NEW.order_id IS NULL THEN
    RETURN NULL;
  END IF;
  SELECT d.id, d.buyer_id, d.seller_id, d.status, d.items_cents, d.is_seed, d.stripe_payment_intent_id INTO o
    FROM public.declutter_orders d WHERE d.id = NEW.order_id;
  -- Only a full refund of the order's OWN payment on a handed-over order that counted for the bonus (the same rule as
  -- check_referral_bonus_declutter); a refunded duplicate payment leaves the sale standing.
  IF NOT FOUND OR o.status IS DISTINCT FROM 'handed_over'
     OR NEW.stripe_payment_intent_id IS DISTINCT FROM o.stripe_payment_intent_id
     OR (o.items_cents > 0 AND NOT o.is_seed AND o.buyer_id IS DISTINCT FROM o.seller_id) IS NOT TRUE THEN
    RETURN NULL;
  END IF;
  BEGIN
    PERFORM public.referral_unsettle_for(o.buyer_id, o.seller_id);
  EXCEPTION WHEN OTHERS THEN
    -- The refund must stand; a bonus left in place is staff's to take back.
    INSERT INTO public.error_logs (severity, message, tags, context)
    VALUES ('error', 'referral bonus could not be taken back after a Declutter refund',
            jsonb_build_object('source', 'referral_bonus_reverse_on_declutter_refund', 'order_id', NEW.order_id::text),
            jsonb_build_object('error', SQLERRM));
  END;
  RETURN NULL;
END;
$fn$;
REVOKE ALL ON FUNCTION public.referral_bonus_reverse_on_declutter_refund() FROM PUBLIC, anon, authenticated;

DO $do$
BEGIN
  IF to_regclass('public.declutter_refunds') IS NOT NULL THEN
    DROP TRIGGER IF EXISTS trg_declutter_refunds_reverse_referral_bonus ON public.declutter_refunds;
    CREATE TRIGGER trg_declutter_refunds_reverse_referral_bonus AFTER INSERT ON public.declutter_refunds
      FOR EACH ROW EXECUTE FUNCTION public.referral_bonus_reverse_on_declutter_refund();
  END IF;
END;
$do$;

-- Same body as 20261121035500 apart from the handler (CHANGED 20261130030445): a failed bonus is written to
-- error_logs, so a member who missed their $5 is seen.
CREATE OR REPLACE FUNCTION public.check_referral_bonus_declutter()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
BEGIN
  IF NOT (NEW.status = 'handed_over' AND OLD.status IS DISTINCT FROM 'handed_over'
          AND NEW.items_cents > 0 AND NOT NEW.is_seed) THEN
    RETURN NEW;
  END IF;
  BEGIN
    PERFORM public.referral_settle_for(NEW.buyer_id, NULL);
    IF NEW.seller_id IS DISTINCT FROM NEW.buyer_id THEN
      PERFORM public.referral_settle_for(NEW.seller_id, NULL);
    END IF;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'referral settle after Declutter order % failed: %', NEW.id, SQLERRM;
    -- CHANGED 20261130030445 (Q2838): seen by staff, not only in the database log.
    INSERT INTO public.error_logs (severity, message, tags, context)
    VALUES ('error', 'referral bonus could not be credited after a Declutter handover',
            jsonb_build_object('source', 'check_referral_bonus_declutter', 'order_id', NEW.id::text),
            jsonb_build_object('error', SQLERRM));
  END;
  RETURN NEW;
END;
$fn$;
REVOKE ALL ON FUNCTION public.check_referral_bonus_declutter() FROM PUBLIC, anon, authenticated;
