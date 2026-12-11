-- A SELLER (AND MANAGER) HEARS IN THE BELL WHEN THEIR PAYOUT IS SENT (fix queue 12-5, Q5-23, DEC-298).
--
-- What was missing: after a recorded transfer declutter-money only queued an email. declutter_payout_executed and
-- declutter_manager_payout_executed wrote no notification, so a seller who does not read email, or whose address
-- bounces, never heard the money went out, though every other Declutter money step rings the bell.
--
-- The fix: declutter_payout_executed and declutter_manager_payout_executed (newest definitions
-- 20261203155413_declutter_payout_gave_up_is_held.sql) verbatim, except the call that records a success also calls
-- declutter_notify(payee, 'declutter_sales', 'Your payout is on its way', ...). declutter_notify never raises, so a
-- lost notice cannot undo the payout. A repeated success result finds the row already 'succeeded' and rings nothing.
-- Replay-safe: CREATE OR REPLACE of the same signatures. Grants restated (service_role only).
-- Proof: src/test/pglite/payoutSentRingsTheBell.pglite.mjs.

CREATE OR REPLACE FUNCTION public.declutter_payout_executed(p_payout_id uuid, p_transfer_id text, p_succeeded boolean,
  p_error text)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_status text;
  v_seller uuid;
  v_amount integer;
  v_order uuid;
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
  RETURNING status, seller_id, amount_cents, order_id INTO v_status, v_seller, v_amount, v_order;
  IF NOT FOUND THEN
    SELECT status INTO v_status FROM public.declutter_payouts WHERE id = p_payout_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'payout_not_found' USING ERRCODE = 'PT404';
    END IF;
  ELSIF v_status = 'succeeded' AND v_seller IS NOT NULL THEN
    -- ADDED (DEC-298): the seller hears it in the bell and push, not only by email. Only this call that recorded the
    -- transfer notifies, so a repeated result for the same payout rings nothing twice.
    PERFORM public.declutter_notify(v_seller, 'declutter_sales', 'Your payout is on its way',
      format('We sent your $%s for %s. Banks usually show it in about 2 business days.',
             to_char(v_amount / 100.0, 'FM999990.00'), public.declutter_order_items_named(v_order)),
      '/declutter?tab=selling&order=' || v_order::text);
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
  v_manager uuid;
  v_amount integer;
  v_order uuid;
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
  RETURNING status, manager_id, amount_cents, order_id INTO v_status, v_manager, v_amount, v_order;
  IF NOT FOUND THEN
    SELECT status INTO v_status FROM public.declutter_manager_payouts WHERE id = p_payout_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'payout_not_found' USING ERRCODE = 'PT404';
    END IF;
  ELSIF v_status = 'succeeded' AND v_manager IS NOT NULL THEN
    -- ADDED (DEC-298): the manager's share going out rings the bell too.
    PERFORM public.declutter_notify(v_manager, 'declutter_sales', 'Your payout is on its way',
      format('We sent your $%s for %s. Banks usually show it in about 2 business days.',
             to_char(v_amount / 100.0, 'FM999990.00'), public.declutter_order_items_named(v_order)),
      '/profile?tab=earnings');
  END IF;
  RETURN v_status;
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_manager_payout_executed(uuid, text, boolean, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.declutter_manager_payout_executed(uuid, text, boolean, text) TO service_role;

