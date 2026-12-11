-- FTU-0978 (fix queue 1203, Q4-78 review): the delivery Helpr's "Delivery done" notice with no payout account said "Set up
-- payouts in Earnings", a screen the app does not have: /profile?tab=payment is titled Money (You > Money). The same train
-- already says it that way (20261211001000, DEC-286: "Set up payouts in You › Money to get your $%s. We send it as soon as
-- you do."). The link (/profile?tab=payment) and the paid branch are unchanged. Words only: no amount, status or payout change.
--
-- Restated verbatim from the NEWEST CREATE of helpr_task_confirm (measured 2026-12-11 with grep over supabase/migrations on
-- origin/train/ftux-1203: 20261211004103_q4_78_delivery_done_points_to_earnings.sql, none newer). The ONLY change is the
-- marked line. REPLAY-SAFE: CREATE OR REPLACE; grants restated by role name.
-- Proof: src/test/pglite/q478DeliveryDoneSaysEarnings.pglite.mjs (3x; NEW_MIGRATION=skip is red).

CREATE OR REPLACE FUNCTION public.helpr_task_confirm(p_task uuid, p_by text, p_actor uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  t public.helpr_tasks;
  v_payout uuid;
  v_amount integer;
  v_debt integer := 0;
BEGIN
  SELECT * INTO t FROM public.helpr_tasks WHERE id = p_task;
  IF t.status = 'confirmed' THEN
    RETURN jsonb_build_object('result', 'already_confirmed');
  END IF;
  IF t.status NOT IN ('picked_up', 'delivered') THEN
    RAISE EXCEPTION 'delivery_not_done' USING ERRCODE = '55000',
      HINT = 'The Helpr has not picked the item up yet.';
  END IF;
  IF p_by IS NULL OR p_by NOT IN ('customer', 'auto', 'admin') THEN
    RAISE EXCEPTION 'invalid_method' USING ERRCODE = '22023';
  END IF;
  IF p_by <> 'admin' AND public.helpr_task_source_held(t.source_kind, t.source_id) THEN
    RAISE EXCEPTION 'problem_open' USING ERRCODE = '55000',
      HINT = 'A problem was reported. Our team decides before anyone is paid.';
  END IF;
  UPDATE public.helpr_tasks
     SET status = 'confirmed', confirmed_at = now(), confirmed_by = p_by, closed_at = now(), updated_at = now()
   WHERE id = t.id AND status IN ('picked_up', 'delivered');
  v_amount := public.helpr_payout_round_down_cents(t.pay_cents - t.fee_cents);
  -- CHANGED (BUY-36): a card fee the Helpr owes (declutter_seller_fee_debts, reason helpr_fault) comes off this payout.
  -- Capped (money review 10-31, the Jobs helprFaultFeeCapCents rule): the raises are sent whole from their own charges
  -- (helprPayoutParts throws when the order part goes below 0), so the take leaves the order part at $1 or more; the
  -- rest of the debt waits for the next payout.
  IF t.helpr_id IS NOT NULL AND v_amount > 0 THEN
    v_debt := public.declutter_consume_fee_debt(t.helpr_id, 'helpr_task_' || t.id::text,
      greatest(0, v_amount - COALESCE(t.raised_cents, 0) - 100));
  END IF;
  v_amount := v_amount - v_debt;
  INSERT INTO public.helpr_task_payouts (task_id, helpr_id, pay_cents, fee_cents, debt_cents, amount_cents, status)
  VALUES (t.id, t.helpr_id, t.pay_cents, t.fee_cents, v_debt, v_amount,
          CASE WHEN v_amount = 0 THEN 'nothing_due' ELSE 'pending' END)
  ON CONFLICT (task_id) DO NOTHING
  RETURNING id INTO v_payout;
  PERFORM public.helpr_task_log(t.id, 'confirmed', p_actor, p_by);
  PERFORM public.declutter_notify(t.helpr_id, 'payment', 'Delivery done',
    CASE WHEN NOT EXISTS (SELECT 1 FROM public.profiles pr WHERE pr.user_id = t.helpr_id AND pr.stripe_account_id IS NOT NULL)
         -- CHANGED (Q4-78 review, FTU-0978): the screen is named You > Money (DEC-286, 20261211001000), not Earnings.
         THEN format('"%s" is delivered. Set up payouts in You › Money to get your $%s. We send it as soon as you do.',
                     t.title, to_char(v_amount / 100.0, 'FM999990.00'))
         ELSE format('"%s" is delivered. $%s is on its way to your payout account.', t.title, to_char(v_amount / 100.0, 'FM999990.00')) END,
    -- CHANGED (FTU-0978): with no payout account the notice opens payout setup (You > Money); paid stays on Deliver.
    CASE WHEN NOT EXISTS (SELECT 1 FROM public.profiles pr WHERE pr.user_id = t.helpr_id AND pr.stripe_account_id IS NOT NULL)
         THEN '/profile?tab=payment' ELSE '/declutter?tab=deliver' END, t.customer_id);
  RETURN jsonb_build_object('result', 'confirmed', 'helpr_payout_id', v_payout, 'by', p_by);
END;
$function$;

REVOKE ALL ON FUNCTION public.helpr_task_confirm(uuid, text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.helpr_task_confirm(uuid, text, uuid) TO service_role;
