-- JOB-379 for delivery tips (owner 2026-12-22: "A tip the bank takes back comes back from the Helpr.").
-- 20261222200101 did this for job tips (public.tips). A delivery tip (public.helpr_task_tips) had only
-- 'pending' and 'paid', so a chargeback on one could not be recorded.
--
-- 1. payment_status gains 'disputed' (the customer's bank took it back) and 'refunded'. Every reader that pays or
--    counts a tip asks for 'paid' (helpr_task_payouts_due, helpr_task_tips_stranded, the earnings page), so both
--    leave the queue and the totals. The two table rules treat the three paid states alike.
-- 2. helpr_task_tip_paid: restated from 20261222070202. A replayed payment event answers 'already' for them.
-- 3. helpr_task_tip_payout_sent: restated from 20261028014848. A transfer that left in the same moment as the
--    dispute is still recorded on the tip; only a 'paid' tip is announced.
-- Replay-safe: constraints dropped and re-added by shape or name, CREATE OR REPLACE.

DO $$
DECLARE
  v_name text;
BEGIN
  -- The status CHECK, found by what it is (its name was generated).
  FOR v_name IN
    SELECT c.conname FROM pg_constraint c
     WHERE c.conrelid = 'public.helpr_task_tips'::regclass AND c.contype = 'c'
       AND c.conkey = ARRAY[(SELECT a.attnum FROM pg_attribute a
                              WHERE a.attrelid = 'public.helpr_task_tips'::regclass AND a.attname = 'payment_status')]::smallint[]
  LOOP
    EXECUTE format('ALTER TABLE public.helpr_task_tips DROP CONSTRAINT %I', v_name);
  END LOOP;
END
$$;
ALTER TABLE public.helpr_task_tips ADD CONSTRAINT helpr_task_tips_payment_status_check
  CHECK (payment_status IN ('pending', 'paid', 'disputed', 'refunded'));

ALTER TABLE public.helpr_task_tips DROP CONSTRAINT IF EXISTS helpr_task_tips_paid;
ALTER TABLE public.helpr_task_tips ADD CONSTRAINT helpr_task_tips_paid
  CHECK ((payment_status <> 'pending') = (paid_at IS NOT NULL)
         AND (payment_status <> 'pending') <= (charged_cents IS NOT NULL));

ALTER TABLE public.helpr_task_tips DROP CONSTRAINT IF EXISTS helpr_task_tips_paid_out;
ALTER TABLE public.helpr_task_tips ADD CONSTRAINT helpr_task_tips_paid_out
  CHECK ((payout_transfer_id IS NULL) = (paid_out_at IS NULL)
         AND (payout_transfer_id IS NULL OR (held AND payment_status <> 'pending')));

CREATE OR REPLACE FUNCTION public.helpr_task_tip_paid(p_tip_id uuid, p_session_id text, p_payment_intent_id text, p_charged_cents integer)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  r public.helpr_task_tips;
  v_name text;
  v_attached boolean;
  v_has_account boolean;
BEGIN
  SELECT * INTO r FROM public.helpr_task_tips WHERE id = p_tip_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('result', 'unknown');
  END IF;
  IF r.stripe_session_id IS NOT NULL AND r.stripe_session_id IS DISTINCT FROM p_session_id THEN
    RETURN jsonb_build_object('result', 'session_mismatch', 'tip_id', r.id);
  END IF;
  v_attached := NOT r.held OR EXISTS (SELECT 1 FROM public.helpr_task_payouts p
                                        WHERE p.task_id = r.task_id AND p.status IN ('pending', 'failed', 'held_for_review'));
  -- A replay after the bank or a refund took it back must not turn it 'paid' again.
  IF r.payment_status IN ('paid', 'disputed', 'refunded') THEN
    RETURN jsonb_build_object('result', 'already', 'tip_id', r.id, 'helpr_id', r.helpr_id, 'tip_cents', r.tip_cents,
      'held', r.held, 'attached', v_attached OR r.payout_transfer_id IS NOT NULL);
  END IF;
  UPDATE public.helpr_task_tips
     SET payment_status = 'paid', paid_at = now(), stripe_session_id = p_session_id,
         stripe_payment_intent_id = p_payment_intent_id, charged_cents = p_charged_cents
   WHERE id = r.id;
  -- Owner 2026-10-21: say who, as "First L."; the Helpr receives the whole tip.
  SELECT public.member_display_name(p.full_name, 'Someone') INTO v_name FROM public.profiles p WHERE p.user_id = r.tipper_id;
  v_has_account := EXISTS (SELECT 1 FROM public.profiles pr WHERE pr.user_id = r.helpr_id AND pr.stripe_account_id IS NOT NULL);
  PERFORM public.declutter_notify(r.helpr_id, 'payment', 'You received a tip!',
    CASE WHEN NOT r.held
         THEN format('%s tipped you $%s for a delivery. Thanks for the great work!', COALESCE(v_name, 'Someone'), to_char(r.tip_cents / 100.0, 'FM999990.00'))
         WHEN NOT v_attached
         THEN format('%s tipped you $%s for a delivery. We will send it to you.', COALESCE(v_name, 'Someone'), to_char(r.tip_cents / 100.0, 'FM999990.00'))
         WHEN NOT v_has_account
         THEN format('%s tipped you $%s for a delivery. Add your bank in Settings to get it with your delivery pay.', COALESCE(v_name, 'Someone'), to_char(r.tip_cents / 100.0, 'FM999990.00'))
         ELSE format('%s tipped you $%s for a delivery. It comes with your delivery pay.', COALESCE(v_name, 'Someone'), to_char(r.tip_cents / 100.0, 'FM999990.00')) END,
    '/declutter?view=deliver', r.tipper_id);
  RETURN jsonb_build_object('result', 'paid', 'tip_id', r.id, 'helpr_id', r.helpr_id, 'tip_cents', r.tip_cents,
    'held', r.held, 'attached', v_attached);
END;
$fn$;

REVOKE ALL ON FUNCTION public.helpr_task_tip_paid(uuid, text, text, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.helpr_task_tip_paid(uuid, text, text, integer) TO service_role;

CREATE OR REPLACE FUNCTION public.helpr_task_tip_payout_sent(p_tip_id uuid, p_transfer_id text)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  r public.helpr_task_tips;
BEGIN
  IF p_tip_id IS NULL OR p_transfer_id IS NULL OR p_transfer_id !~ '^tr_' THEN
    RETURN 'mismatch';
  END IF;
  SELECT * INTO r FROM public.helpr_task_tips WHERE id = p_tip_id FOR UPDATE;
  IF NOT FOUND OR NOT r.held OR r.payment_status = 'pending' THEN
    RETURN 'mismatch';
  END IF;
  IF r.payout_transfer_id IS NOT NULL THEN
    RETURN CASE WHEN r.payout_transfer_id = p_transfer_id THEN 'already' ELSE 'mismatch' END;
  END IF;
  UPDATE public.helpr_task_tips SET payout_transfer_id = p_transfer_id, paid_out_at = now() WHERE id = r.id;
  -- Sent in the moment the bank took the tip back: recorded, so the webhook can take it back. Not announced.
  IF r.payment_status = 'paid' THEN
    PERFORM public.declutter_notify(r.helpr_id, 'payment', 'Your tip is on its way',
      format('Your $%s delivery tip is on its way to your payout account.', to_char(r.tip_cents / 100.0, 'FM999990.00')),
      '/declutter?view=deliver', NULL);
  END IF;
  RETURN 'recorded';
END;
$fn$;

REVOKE ALL ON FUNCTION public.helpr_task_tip_payout_sent(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.helpr_task_tip_payout_sent(uuid, text) TO service_role;
