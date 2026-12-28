-- The yearly earnings file counts a job in the year its pay was sent (audit 12-27, MOQ-09).
--
-- get_helper_earnings_export dated each job by its approval, while everything else in the same file (tips, sales,
-- deliveries: get_other_earnings_export) and the payouts file are dated by the day the money was paid. Pay goes out 3
-- days after the approval, so a job approved Dec 29 to 31 was counted in the old year of "Everything paid to you", and
-- was missing altogether from a file made before the pay went out.
--
-- Each job is now one line per Louisiana day its pay was sent (payout_transfers.paid_at). Nearly always that is one
-- line. A payout that was reversed and sent again on another day is two, so each year holds what reached the Helpr in
-- it. A job's tax is once only, on the first day whose pay was kept. Every amount, and the sum over all time, is unchanged. The column keeps the
-- name date_completed: apps already installed read it.
--
-- Restated from its newest CREATE, 20261217110710.
-- REPLAY-SAFETY: CREATE OR REPLACE, same signature; grants restated.
-- Proof: src/test/pglite/moneyDeep1227.pglite.mjs.

SET lock_timeout = '3s';

CREATE OR REPLACE FUNCTION public.get_helper_earnings_export(
  _helper_id uuid,
  _start_date date,
  _end_date date
)
RETURNS TABLE (
  job_id uuid,
  date_completed date,
  job_title text,
  category text,
  parish text,
  tax_status text,
  gross_budget numeric,
  platform_fee numeric,
  parish_tax_collected numeric,
  net_payout numeric
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $fn$
BEGIN
  IF auth.uid() IS DISTINCT FROM _helper_id AND NOT COALESCE(has_role(auth.uid(), 'admin'::app_role), false) THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;

  RETURN QUERY
  SELECT x.* FROM (
    SELECT
      j.id AS job_id,
      -- The Louisiana day the pay was sent (MOQ-09), named date_completed for the apps already installed. A released job
      -- with no ledger row at all (before the ledger) falls back to the day its pay was due, then its approval.
      COALESCE(pt.paid_on, (COALESCE(j.payout_scheduled_at, j.poster_completed_at, j.helper_completed_at, j.updated_at) AT TIME ZONE 'America/Chicago')::date) AS date_completed,
      j.title AS job_title,
      j.category::text AS category,
      COALESCE(j.parish, 'Unknown') AS parish,
      CASE WHEN public.is_job_labor_taxable(j.category, j.tax_kind) THEN 'Taxable' ELSE 'Exempt' END AS tax_status,
      -- Q1840: a row with no ledger on a flat-model job (F3) is priced the
      -- way its payout is: 5% + 70c of budget + urgent bonus (the bonus is
      -- part of the job price, F3b). A legacy row is unchanged.
      CASE WHEN pt.ledger_rows > 0
           THEN ROUND((COALESCE(pt.paid_cents, 0) + COALESCE(pt.fee_cents, 0)) / 100.0, 2)
           WHEN j.helper_fee_flat_cents IS NOT NULL
           THEN ROUND(fl.gross_cents / 100.0, 2)
           ELSE j.budget END AS gross_budget,
      CASE WHEN pt.ledger_rows > 0
           THEN ROUND(COALESCE(pt.fee_cents, 0) / 100.0, 2)
           WHEN j.helper_fee_flat_cents IS NOT NULL
           THEN ROUND(fl.fee_cents / 100.0, 2)
           ELSE ROUND(j.budget * COALESCE(j.helper_fee_percent, 10) / 100.0, 2) END AS platform_fee,
      -- Once per job: on the first day whose pay was kept.
      CASE WHEN COALESCE(pt.day_no, 1) = 1 THEN COALESCE(j.sales_tax_amount, 0) ELSE 0 END AS parish_tax_collected,
      CASE WHEN pt.ledger_rows > 0
           THEN ROUND(COALESCE(pt.paid_cents, 0) / 100.0, 2)
           WHEN j.helper_fee_flat_cents IS NOT NULL
           THEN ROUND((fl.gross_cents - fl.fee_cents) / 100.0, 2)
           ELSE ROUND(j.budget - (j.budget * COALESCE(j.helper_fee_percent, 10) / 100.0), 2) END AS net_payout
    FROM public.jobs j
    LEFT JOIN LATERAL (
      SELECT
        -- What the Helpr KEPT: a paid row in full; a reversed row less the
        -- part Stripe took back (transferReversed.ts flips the whole row to
        -- 'reversed' even for a partial reversal and records the amount in
        -- metadata.amount_reversed_cents; a won dispute re-pays that part as
        -- its own 'paid' row). No recorded amount reads as fully reversed.
        SUM(CASE WHEN p.status = 'paid' THEN p.amount_cents
                 WHEN p.status = 'reversed' THEN GREATEST(0, p.amount_cents
                      - COALESCE((p.metadata->>'amount_reversed_cents')::bigint, p.amount_cents)) END) AS paid_cents,
        -- The fee on what was kept: a reversed row's fee pro-rated the same way.
        -- Plus what the payout WITHHELD and never sent (Q1520): a first
        -- payout's one-time onboarding fee and the sub-dollar remainder of
        -- rounding the payout down to whole dollars, recorded on the row's
        -- metadata by the payout paths. Counted in full on a reversed row
        -- too (see the header: a re-pay row carries none, so no double count).
        SUM(CASE WHEN p.status = 'paid' THEN COALESCE(p.platform_fee_cents, 0)
                 WHEN p.status = 'reversed' AND p.amount_cents > 0 THEN ROUND(COALESCE(p.platform_fee_cents, 0)::numeric
                      * GREATEST(0, p.amount_cents - COALESCE((p.metadata->>'amount_reversed_cents')::bigint, p.amount_cents))
                      / p.amount_cents) ELSE 0 END
            + CASE WHEN p.status IN ('paid', 'reversed')
                   THEN GREATEST(0, COALESCE((p.metadata->>'onboarding_fee_cents')::bigint, 0))
                        + GREATEST(0, COALESCE((p.metadata->>'rounding_remainder_cents')::bigint, 0))
                        -- Q2082 (b): the Helpr-fault card fee this payout kept back.
                        + GREATEST(0, COALESCE((p.metadata->>'helpr_fault_fee_cents')::bigint, 0))
                   ELSE 0 END) AS fee_cents,
        COUNT(*) AS ledger_rows,
        (COALESCE(p.paid_at, p.created_at) AT TIME ZONE 'America/Chicago')::date AS paid_on,
        -- Days with kept money first: a day whose pay was all taken back never carries the job's tax.
        row_number() OVER (ORDER BY (COALESCE(SUM(CASE WHEN p.status = 'paid' THEN p.amount_cents
                 WHEN p.status = 'reversed' THEN GREATEST(0, p.amount_cents
                      - COALESCE((p.metadata->>'amount_reversed_cents')::bigint, p.amount_cents)) END), 0) > 0) DESC,
                 (COALESCE(p.paid_at, p.created_at) AT TIME ZONE 'America/Chicago')::date) AS day_no,
        SUM(SUM(CASE WHEN p.status = 'paid' THEN p.amount_cents
                 WHEN p.status = 'reversed' THEN GREATEST(0, p.amount_cents
                      - COALESCE((p.metadata->>'amount_reversed_cents')::bigint, p.amount_cents)) END)) OVER () AS total_paid_cents
      FROM public.payout_transfers p
      WHERE p.job_id = j.id AND p.helper_id = _helper_id AND p.status IN ('paid', 'reversed')
      GROUP BY (COALESCE(p.paid_at, p.created_at) AT TIME ZONE 'America/Chicago')::date
    ) pt ON true
    CROSS JOIN LATERAL (
      SELECT g0.gross_cents,
             public.helpr_flat_fee_cents(g0.gross_cents, j.helper_fee_percent, j.helper_fee_flat_cents) AS fee_cents
        FROM (SELECT round(COALESCE(j.budget, 0) * 100)
                     + GREATEST(0, round(COALESCE(j.urgent_fee, 0) * 100)) AS gross_cents) g0
    ) fl
    WHERE j.helper_id = _helper_id
      -- A crew's members are the half below (a legacy crew lead in helper_id
      -- would otherwise be listed twice off the same ledger rows).
      AND j.is_group_job IS NOT TRUE
      AND j.status = 'completed'
      AND j.payment_status = 'released'
      -- Only what was really sent: a ledger with nothing paid yet (or a payout that failed) is not pay.
      AND (pt.paid_cents + pt.fee_cents > 0
           OR NOT EXISTS (SELECT 1 FROM public.payout_transfers p0 WHERE p0.job_id = j.id AND p0.helper_id = _helper_id))
    UNION ALL
    -- A crew member's share: only once the payout ledger shows it PAID to them
    -- (a crew pays member by member; a refunded member has no paid row).
    SELECT
      j.id,
      pt.paid_on,
      j.title,
      j.category::text,
      COALESCE(j.parish, 'Unknown'),
      CASE WHEN public.is_job_labor_taxable(j.category, j.tax_kind) THEN 'Taxable' ELSE 'Exempt' END,
      ROUND((pt.paid_cents + pt.fee_cents) / 100.0, 2),
      ROUND(pt.fee_cents / 100.0, 2),
      -- The job's tax, in the same proportion as this member's budget share.
      CASE WHEN pt.day_no = 1 THEN COALESCE(ROUND(COALESCE(j.sales_tax_amount, 0) * COALESCE(g.share_cents, 0)
            / NULLIF(ROUND(COALESCE(j.budget, 0) * 100), 0), 2), 0) ELSE 0 END,
      ROUND(pt.paid_cents / 100.0, 2)
    FROM public.group_job_helpers g
    JOIN public.jobs j ON j.id = g.job_id AND j.is_group_job IS TRUE AND j.status = 'completed'
    JOIN LATERAL (
      SELECT
        -- What the Helpr KEPT: a paid row in full; a reversed row less the
        -- part Stripe took back (transferReversed.ts flips the whole row to
        -- 'reversed' even for a partial reversal and records the amount in
        -- metadata.amount_reversed_cents; a won dispute re-pays that part as
        -- its own 'paid' row). No recorded amount reads as fully reversed.
        SUM(CASE WHEN p.status = 'paid' THEN p.amount_cents
                 WHEN p.status = 'reversed' THEN GREATEST(0, p.amount_cents
                      - COALESCE((p.metadata->>'amount_reversed_cents')::bigint, p.amount_cents)) END) AS paid_cents,
        -- The fee on what was kept: a reversed row's fee pro-rated the same way.
        -- Plus what the payout WITHHELD and never sent (Q1520): a first
        -- payout's one-time onboarding fee and the sub-dollar remainder of
        -- rounding the payout down to whole dollars, recorded on the row's
        -- metadata by the payout paths. Counted in full on a reversed row
        -- too (see the header: a re-pay row carries none, so no double count).
        SUM(CASE WHEN p.status = 'paid' THEN COALESCE(p.platform_fee_cents, 0)
                 WHEN p.status = 'reversed' AND p.amount_cents > 0 THEN ROUND(COALESCE(p.platform_fee_cents, 0)::numeric
                      * GREATEST(0, p.amount_cents - COALESCE((p.metadata->>'amount_reversed_cents')::bigint, p.amount_cents))
                      / p.amount_cents) ELSE 0 END
            + CASE WHEN p.status IN ('paid', 'reversed')
                   THEN GREATEST(0, COALESCE((p.metadata->>'onboarding_fee_cents')::bigint, 0))
                        + GREATEST(0, COALESCE((p.metadata->>'rounding_remainder_cents')::bigint, 0))
                        -- Q2082 (b): the Helpr-fault card fee this crew payout kept back.
                        + GREATEST(0, COALESCE((p.metadata->>'helpr_fault_fee_cents')::bigint, 0))
                   ELSE 0 END) AS fee_cents,
        COUNT(*) AS ledger_rows,
        (COALESCE(p.paid_at, p.created_at) AT TIME ZONE 'America/Chicago')::date AS paid_on,
        -- Days with kept money first: a day whose pay was all taken back never carries the job's tax.
        row_number() OVER (ORDER BY (COALESCE(SUM(CASE WHEN p.status = 'paid' THEN p.amount_cents
                 WHEN p.status = 'reversed' THEN GREATEST(0, p.amount_cents
                      - COALESCE((p.metadata->>'amount_reversed_cents')::bigint, p.amount_cents)) END), 0) > 0) DESC,
                 (COALESCE(p.paid_at, p.created_at) AT TIME ZONE 'America/Chicago')::date) AS day_no,
        SUM(SUM(CASE WHEN p.status = 'paid' THEN p.amount_cents
                 WHEN p.status = 'reversed' THEN GREATEST(0, p.amount_cents
                      - COALESCE((p.metadata->>'amount_reversed_cents')::bigint, p.amount_cents)) END)) OVER () AS total_paid_cents
      FROM public.payout_transfers p
      WHERE p.job_id = j.id AND p.helper_id = g.helper_id AND p.status IN ('paid', 'reversed')
      GROUP BY (COALESCE(p.paid_at, p.created_at) AT TIME ZONE 'America/Chicago')::date
    ) pt ON pt.total_paid_cents > 0 AND pt.paid_cents + pt.fee_cents > 0
    WHERE g.helper_id = _helper_id
  ) x
  WHERE x.date_completed BETWEEN _start_date AND _end_date
  ORDER BY x.date_completed DESC;
END;
$fn$;


REVOKE ALL ON FUNCTION public.get_helper_earnings_export(uuid, date, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_helper_earnings_export(uuid, date, date) TO authenticated, service_role;
