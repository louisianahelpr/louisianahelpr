-- JOB-336 (Jobs deep audit 12-03, final pass 12-21): the earnings statement and Money > Earned left out money that
-- reaches the Helpr's balance and is not a job payout: tips, cancellation fees (single and crew), crew block fees and
-- Declutter delivery pay. A Helpr filing from the statement read less than Stripe deposited.
--
-- A NEW function beside get_helper_earnings_export, not a change to it: installed app builds print "Net payout does not
-- include tips" over that function's rows, so adding rows there would make their statement wrong.
--
-- Read-only. The caller reads their OWN rows (an admin reads anyone's), PAID money only: a pending, failed, waived or
-- reversed row is not income. A cancellation fee is what the Helpr was sent (helper_amount / share_amount); the charged
-- fee and the platform's part of it stay unreadable, as 20261103021753 decided. Days are Louisiana days (JOB-356).
-- Proof: src/test/pglite/helperOtherEarnings.pglite.mjs.
CREATE OR REPLACE FUNCTION public.get_helper_other_earnings(
  _helper_id uuid,
  _start_date date,
  _end_date date
)
RETURNS TABLE (
  kind text,
  source_id uuid,
  job_id uuid,
  date_completed date,
  job_title text,
  category text,
  parish text,
  gross_budget numeric,
  platform_fee numeric,
  net_payout numeric
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $fn$
BEGIN
  IF auth.uid() IS NULL
     OR (auth.uid() IS DISTINCT FROM _helper_id AND NOT COALESCE(has_role(auth.uid(), 'admin'::app_role), false)) THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;

  RETURN QUERY
  SELECT x.* FROM (
    -- The whole tip is the Helpr's (the tipper pays the card fee on top, ME-006).
    SELECT 'tip'::text AS kind, t.id AS source_id, t.job_id AS job_id,
           (t.created_at AT TIME ZONE 'America/Chicago')::date AS date_completed,
           j.title AS job_title, j.category::text AS category, COALESCE(j.parish, 'Unknown') AS parish,
           ROUND(t.amount::numeric, 2) AS gross_budget, 0::numeric AS platform_fee, ROUND(t.amount::numeric, 2) AS net_payout
      FROM public.tips t
      LEFT JOIN public.jobs j ON j.id = t.job_id
     WHERE t.helper_id = _helper_id AND t.payment_status = 'paid'
    UNION ALL
    SELECT 'cancellation_fee', c.id, c.job_id,
           (COALESCE(c.paid_at, c.created_at) AT TIME ZONE 'America/Chicago')::date,
           j.title, j.category::text, COALESCE(j.parish, 'Unknown'),
           ROUND(c.helper_amount::numeric, 2), 0::numeric, ROUND(c.helper_amount::numeric, 2)
      FROM public.cancellation_fee_transfers c
      LEFT JOIN public.jobs j ON j.id = c.job_id
     WHERE c.helper_id = _helper_id AND c.status = 'paid' AND c.helper_amount > 0
    UNION ALL
    SELECT 'cancellation_fee', s.id, s.job_id,
           (COALESCE(s.paid_at, s.created_at) AT TIME ZONE 'America/Chicago')::date,
           j.title, j.category::text, COALESCE(j.parish, 'Unknown'),
           ROUND(s.share_amount::numeric, 2), 0::numeric, ROUND(s.share_amount::numeric, 2)
      FROM public.crew_cancellation_fee_shares s
      LEFT JOIN public.jobs j ON j.id = s.job_id
     WHERE s.helper_id = _helper_id AND s.status = 'paid' AND s.share_amount > 0
    UNION ALL
    SELECT 'crew_block_fee', b.id, b.job_id,
           (COALESCE(b.paid_at, b.created_at) AT TIME ZONE 'America/Chicago')::date,
           j.title, j.category::text, COALESCE(j.parish, 'Unknown'),
           ROUND(b.fee_cents / 100.0, 2), 0::numeric, ROUND(b.fee_cents / 100.0, 2)
      FROM public.crew_block_fees b
      LEFT JOIN public.jobs j ON j.id = b.job_id
     WHERE b.helper_id = _helper_id AND b.status = 'paid' AND b.fee_cents > 0
    UNION ALL
    SELECT 'delivery_pay', p.id, NULL::uuid,
           (COALESCE(p.executed_at, p.created_at) AT TIME ZONE 'America/Chicago')::date,
           k.title, 'delivery'::text, ''::text,
           ROUND(p.pay_cents / 100.0, 2), ROUND(p.fee_cents / 100.0, 2), ROUND(p.amount_cents / 100.0, 2)
      FROM public.helpr_task_payouts p
      LEFT JOIN public.helpr_tasks k ON k.id = p.task_id
     WHERE p.helpr_id = _helper_id AND p.status = 'succeeded' AND p.amount_cents > 0
  ) x
  WHERE x.date_completed BETWEEN _start_date AND _end_date
  ORDER BY x.date_completed DESC, x.kind;
END;
$fn$;

REVOKE ALL ON FUNCTION public.get_helper_other_earnings(uuid, date, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_helper_other_earnings(uuid, date, date) TO authenticated, service_role;
