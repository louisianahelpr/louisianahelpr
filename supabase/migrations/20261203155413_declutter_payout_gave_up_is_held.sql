-- A SELLER OR MANAGER PAYOUT THAT GAVE UP AFTER 12 TRIES CAN BE SETTLED IN THE APP (fix queue 12-03, DEC-274).
--
-- What was broken: after the 12th failed transfer a declutter_payouts (or declutter_manager_payouts) row stayed
-- status 'failed' with attempts 12. declutter_payouts_due stops offering it (attempts < 12), its payee wait is pruned
-- and payout_held_check never raises it again. Ops got one Slack page ("Pay it by hand"), but
-- admin_payouts_held_for_review lists only held_for_review rows for these two kinds and admin_payout_settle_by_hand
-- refuses anything else (not_held_for_review). Staff could pay by hand in Stripe and never record it; the seller's
-- card said "we've stopped trying" forever and Money never counted it.
--
-- The fix: declutter_payout_executed and declutter_manager_payout_executed (newest definitions
-- 20261103111244_money_webhooks_not_found_is_404.sql) verbatim, except that the failure that makes attempts reach 12
-- moves the row to 'held_for_review' (review_held_at = now(), review_reason = 'gave_up: ' || the last error) instead
-- of leaving it 'failed'. It then shows in Admin > Payouts > Held for review, payout_held_check tells the payee once,
-- "Release to automatic" resets the tries (20261101234732) and "Mark settled by hand" works. The admin words for a
-- gave_up whose last error is "charge is not whole" say not to pay it by hand (heldReason.ts). Rows already stuck the
-- same way are moved the same way, once.
--
-- Replay-safe: CREATE OR REPLACE of the same signatures; the UPDATEs only touch rows still 'failed' at 12+ tries.
-- Grants restated as 20261103111244 left them (service_role only).

CREATE OR REPLACE FUNCTION public.declutter_payout_executed(p_payout_id uuid, p_transfer_id text, p_succeeded boolean,
  p_error text)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_status text;
BEGIN
  IF p_succeeded AND (p_transfer_id IS NULL OR p_transfer_id !~ '^tr_') THEN
    RAISE EXCEPTION 'invalid_transfer' USING ERRCODE = '22023';
  END IF;
  UPDATE public.declutter_payouts
     -- CHANGED (DEC-274): the failure that uses the 12th try holds the row for review instead of leaving it 'failed'.
     SET status = CASE WHEN p_succeeded THEN 'succeeded' WHEN attempts + 1 >= 12 THEN 'held_for_review' ELSE 'failed' END,
         review_held_at = CASE WHEN NOT p_succeeded AND attempts + 1 >= 12 THEN now() ELSE review_held_at END,
         review_reason = CASE WHEN NOT p_succeeded AND attempts + 1 >= 12 THEN left('gave_up: ' || COALESCE(p_error, 'no reason recorded'), 500)
                              ELSE review_reason END,
         stripe_transfer_id = CASE WHEN p_succeeded THEN p_transfer_id ELSE stripe_transfer_id END,
         executed_at = now(),
         last_error = CASE WHEN p_succeeded THEN NULL ELSE left(p_error, 500) END,
         attempts = CASE WHEN p_succeeded THEN attempts ELSE least(attempts + 1, 100) END,
         next_attempt_at = CASE WHEN p_succeeded THEN next_attempt_at
                                ELSE now() + least(interval '10 minutes' * power(2, least(attempts, 8)), interval '1 day') END
   WHERE id = p_payout_id AND status IN ('pending', 'failed')
  RETURNING status INTO v_status;
  IF NOT FOUND THEN
    SELECT status INTO v_status FROM public.declutter_payouts WHERE id = p_payout_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'payout_not_found' USING ERRCODE = 'PT404';
    END IF;
  END IF;
  RETURN v_status;
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_payout_executed(uuid, text, boolean, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.declutter_payout_executed(uuid, text, boolean, text) TO service_role;

CREATE OR REPLACE FUNCTION public.declutter_manager_payout_executed(p_payout_id uuid, p_transfer_id text, p_succeeded boolean,
  p_error text)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_status text;
BEGIN
  IF p_succeeded AND (p_transfer_id IS NULL OR p_transfer_id !~ '^tr_') THEN
    RAISE EXCEPTION 'invalid_transfer' USING ERRCODE = '22023';
  END IF;
  UPDATE public.declutter_manager_payouts
     -- CHANGED (DEC-274): the failure that uses the 12th try holds the row for review instead of leaving it 'failed'.
     SET status = CASE WHEN p_succeeded THEN 'succeeded' WHEN attempts + 1 >= 12 THEN 'held_for_review' ELSE 'failed' END,
         review_held_at = CASE WHEN NOT p_succeeded AND attempts + 1 >= 12 THEN now() ELSE review_held_at END,
         review_reason = CASE WHEN NOT p_succeeded AND attempts + 1 >= 12 THEN left('gave_up: ' || COALESCE(p_error, 'no reason recorded'), 500)
                              ELSE review_reason END,
         stripe_transfer_id = CASE WHEN p_succeeded THEN p_transfer_id ELSE stripe_transfer_id END,
         executed_at = now(),
         last_error = CASE WHEN p_succeeded THEN NULL ELSE left(p_error, 500) END,
         attempts = CASE WHEN p_succeeded THEN attempts ELSE least(attempts + 1, 100) END,
         next_attempt_at = CASE WHEN p_succeeded THEN next_attempt_at
                                ELSE now() + least(interval '10 minutes' * power(2, least(attempts, 8)), interval '1 day') END
   WHERE id = p_payout_id AND status IN ('pending', 'failed')
  RETURNING status INTO v_status;
  IF NOT FOUND THEN
    SELECT status INTO v_status FROM public.declutter_manager_payouts WHERE id = p_payout_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'payout_not_found' USING ERRCODE = 'PT404';
    END IF;
  END IF;
  RETURN v_status;
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_manager_payout_executed(uuid, text, boolean, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.declutter_manager_payout_executed(uuid, text, boolean, text) TO service_role;

-- Rows that already gave up the old way: held the same way, once.
UPDATE public.declutter_payouts
   SET status = 'held_for_review', review_held_at = now(),
       review_reason = left('gave_up: ' || COALESCE(last_error, 'no reason recorded'), 500)
 WHERE status = 'failed' AND attempts >= 12;

-- Rows that already gave up the old way: held the same way, once.
UPDATE public.declutter_manager_payouts
   SET status = 'held_for_review', review_held_at = now(),
       review_reason = left('gave_up: ' || COALESCE(last_error, 'no reason recorded'), 500)
 WHERE status = 'failed' AND attempts >= 12;
