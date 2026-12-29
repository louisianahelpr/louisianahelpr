-- The Earnings file (get_helper_earnings_export) only reads: it is one RETURN QUERY over jobs, group_job_helpers and
-- payout_transfers, and every version of it has been. It was never declared so, and Postgres takes silence as "may
-- write". STABLE makes Postgres refuse a write inside it, and lets the nightly control press (nightly-red #2353) tell
-- the Earnings page's own file buttons from a control that changes something.
-- Body, owner, grants and SECURITY DEFINER are unchanged. Safe to run again.
DO $do$
BEGIN
  IF to_regprocedure('public.get_helper_earnings_export(uuid, date, date)') IS NOT NULL THEN
    ALTER FUNCTION public.get_helper_earnings_export(uuid, date, date) STABLE;
  END IF;
END
$do$;
