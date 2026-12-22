-- FTU-1356 + FTU-0674 + JOB-336: the earnings statement listed jobs only, so a member who sells or gets tips downloaded a tax file
-- missing part of what they were paid. get_helper_earnings_export (jobs) is unchanged; this second read returns everything
-- else that was paid to the member in the range, one row per payment:
--   sale      a Declutter sale payout, a manager's share of one, or a Shop order payout
--   delivery  a delivery task payout
--   cancellation_fee  what the Helpr was sent when a booked job was cancelled (single Helpr or a crew share)
--   crew_block_fee    pay sent for a crew block that was called off
--   tip       a paid tip on a finished job, or on a delivery task
--   referral  a referral credit cashed out to the bank (credits spent in the app are not a payment)
-- A fee counts once it is 'paid', and only the Helpr's part (helper_amount / share_amount) is read: the charged fee and
-- the platform's part of it stay unreadable, as 20261103021753 decided.
-- The counting rule for the four payout tables is the Money page's (salesEarnedIn): a sent payout, by the day it was sent;
-- the hand-settled amount instead of the row's when an admin settled it. Days are Louisiana days (JOB-356).
-- Same caller rule as the jobs export: the member or an admin. Read only; no amount is computed, only summed as recorded.
-- New function: CREATE OR REPLACE, grants restated, replay-safe.

CREATE OR REPLACE FUNCTION public.get_other_earnings_export(
  _member_id uuid,
  _start_date date,
  _end_date date
)
RETURNS TABLE (
  kind text,
  date_paid date,
  title text,
  amount numeric
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $fn$
BEGIN
  IF auth.uid() IS NULL
     OR (auth.uid() IS DISTINCT FROM _member_id AND NOT COALESCE(has_role(auth.uid(), 'admin'::app_role), false)) THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;

  RETURN QUERY
  WITH paid AS (
    -- Declutter sales.
    SELECT 'sale'::text AS k, p.executed_at AS at,
           (SELECT CASE WHEN count(*) > 1 THEN (array_agg(c.item_title ORDER BY c.created_at, c.id))[1] || ' + ' || (count(*) - 1)::text
                        ELSE min(c.item_title) END
              FROM public.declutter_cart_items c
             WHERE c.order_id = p.order_id AND c.seller_id = p.seller_id AND c.item_title IS NOT NULL) AS what,
           CASE WHEN p.status = 'succeeded' THEN COALESCE(p.settled_by_hand_cents, p.amount_cents) ELSE p.settled_by_hand_cents END AS cents
      FROM public.declutter_payouts p
     WHERE p.seller_id = _member_id AND p.status IN ('succeeded', 'settled_by_hand')
    UNION ALL
    -- A manager's share of someone else's sale.
    SELECT 'sale', m.executed_at, NULL,
           CASE WHEN m.status = 'succeeded' THEN COALESCE(m.settled_by_hand_cents, m.amount_cents) ELSE m.settled_by_hand_cents END
      FROM public.declutter_manager_payouts m
     WHERE m.manager_id = _member_id AND m.status IN ('succeeded', 'settled_by_hand')
    UNION ALL
    -- Shop orders.
    SELECT 'sale', s.executed_at,
           (SELECT CASE WHEN count(*) > 1 THEN (array_agg(l.title ORDER BY l.created_at, l.id))[1] || ' + ' || (count(*) - 1)::text
                        ELSE min(l.title) END
              FROM public.shop_order_lines l WHERE l.order_id = s.order_id),
           CASE WHEN s.status = 'succeeded' THEN COALESCE(s.settled_by_hand_cents, s.amount_cents) ELSE s.settled_by_hand_cents END
      FROM public.shop_payouts s
      JOIN public.shop_orders o ON o.id = s.order_id
     WHERE o.seller_id = _member_id AND s.status IN ('succeeded', 'settled_by_hand')
    UNION ALL
    -- Delivery tasks.
    SELECT 'delivery', d.executed_at, (SELECT k2.title FROM public.helpr_tasks k2 WHERE k2.id = d.task_id),
           CASE WHEN d.status = 'succeeded' THEN COALESCE(d.settled_by_hand_cents, d.amount_cents) ELSE d.settled_by_hand_cents END
      FROM public.helpr_task_payouts d
     WHERE d.helpr_id = _member_id AND d.status IN ('succeeded', 'settled_by_hand')
    UNION ALL
    -- Cancellation fees sent to a Helpr, and each crew member's share of one (dollars).
    SELECT 'cancellation_fee', COALESCE(cf.paid_at, cf.created_at), (SELECT j1.title FROM public.jobs j1 WHERE j1.id = cf.job_id),
           round(cf.helper_amount * 100)::integer
      FROM public.cancellation_fee_transfers cf
     WHERE cf.helper_id = _member_id AND cf.status = 'paid'
    UNION ALL
    SELECT 'cancellation_fee', COALESCE(cs.paid_at, cs.created_at), (SELECT j2.title FROM public.jobs j2 WHERE j2.id = cs.job_id),
           round(cs.share_amount * 100)::integer
      FROM public.crew_cancellation_fee_shares cs
     WHERE cs.helper_id = _member_id AND cs.status = 'paid'
    UNION ALL
    -- Crew block fees.
    SELECT 'crew_block_fee', COALESCE(cb.paid_at, cb.created_at), (SELECT j3.title FROM public.jobs j3 WHERE j3.id = cb.job_id),
           cb.fee_cents
      FROM public.crew_block_fees cb
     WHERE cb.helper_id = _member_id AND cb.status = 'paid'
    UNION ALL
    -- Tips on finished jobs (tips.amount is in dollars).
    SELECT 'tip', tp.created_at, j.title, round(tp.amount * 100)::integer
      FROM public.tips tp
      JOIN public.jobs j ON j.id = tp.job_id
     WHERE tp.helper_id = _member_id AND tp.payment_status = 'paid' AND j.status::text = 'completed'
    UNION ALL
    -- Tips on delivery tasks.
    SELECT 'tip', tt.paid_at, (SELECT k3.title FROM public.helpr_tasks k3 WHERE k3.id = tt.task_id), tt.tip_cents
      FROM public.helpr_task_tips tt
     WHERE tt.helpr_id = _member_id AND tt.payment_status = 'paid'
    UNION ALL
    -- Referral credits sent to the bank (cash-out-credits stamps the transfer).
    SELECT 'referral', r.redeemed_at, NULL, round(r.amount * 100)::integer
      FROM public.referral_credits r
     WHERE r.user_id = _member_id AND r.redeemed AND r.stripe_transfer_id IS NOT NULL
  )
  SELECT p.k, (p.at AT TIME ZONE 'America/Chicago')::date, p.what::text, round(p.cents / 100.0, 2)
    FROM paid p
   WHERE p.at IS NOT NULL
     AND p.cents > 0
     AND (p.at AT TIME ZONE 'America/Chicago')::date BETWEEN _start_date AND _end_date
   ORDER BY 1, 2, 3;
END;
$fn$;

REVOKE ALL ON FUNCTION public.get_other_earnings_export(uuid, date, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_other_earnings_export(uuid, date, date) TO authenticated, service_role;
COMMENT ON FUNCTION public.get_other_earnings_export(uuid, date, date) IS
  'FTU-1356 / FTU-0674 / JOB-336: sales, deliveries, cancellation pay, tips and referral cash-outs paid to the member in a range of Louisiana days, for the earnings statement. Member or admin only.';
