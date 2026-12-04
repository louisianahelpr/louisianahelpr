-- DEC-206 (fix queue 1203, Q4-11): a Helpr's finished delivery on Declutter > Deliver showed "$X for you" from
-- take_home_cents (the rounded-down pay less the job fee) even once the payout row existed. The row's amount_cents is
-- what is really sent: it also takes off the Helpr's fee debt (debt_cents) and the one-time setup fee taken from the
-- first delivery payout (setup_fee_cents), so the take-home could read higher than the money that arrives
-- (helpr_task_payouts_amount: amount_cents = round_down(pay - fee) - debt_cents - setup_fee_cents, 20261031231150).
--
-- Fix: helpr_my_tasks() gains one column, amount_cents: helpr_task_payouts.amount_cents for the task, NULL until
-- the payout row exists. Everything else is the newest body unchanged (20261031202929_helpr_my_tasks_ended_at, the
-- only CREATE since 20261021181118; same on origin/main ed844d774d): the caller's own tasks only, the same 30-day
-- window, order and limit, the same take-home and ended_at. It reads only the caller's rows, as before.
--
-- A RETURNS TABLE shape cannot change under CREATE OR REPLACE, so the function is dropped and created again in this
-- one transaction, with its grants restated (REVOKE ... FROM PUBLIC, anon; authenticated + service_role). An app that
-- does not know the column yet ignores it; the new app shows it only when it is there.
--
-- REPLAY-SAFETY: DROP FUNCTION IF EXISTS + CREATE, run 3x in PGlite (src/test/pglite/helprMyTasksPayoutAmount.pglite.mjs).
-- No later migration defines helpr_my_tasks.

DROP FUNCTION IF EXISTS public.helpr_my_tasks();

CREATE FUNCTION public.helpr_my_tasks()
RETURNS TABLE (task_id uuid, status text, size text, title text, pickup_area text, dropoff_area text,
               trip_miles integer, take_home_cents integer, pickup_slot_start timestamptz, payout_status text,
               ended_at timestamptz, amount_cents integer)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
  SELECT t.id, t.status, t.size, t.title, t.pickup_area, t.dropoff_area, t.trip_miles, public.helpr_payout_round_down_cents(t.pay_cents - t.fee_cents),
         t.pickup_slot_start, p.status,
         CASE WHEN t.status IN ('open', 'accepted', 'picked_up', 'delivered') THEN NULL
              ELSE COALESCE(t.confirmed_at, t.closed_at, t.updated_at) END,
         p.amount_cents
    FROM public.helpr_tasks t
    LEFT JOIN public.helpr_task_payouts p ON p.task_id = t.id
   WHERE t.helpr_id = v_uid
     AND (t.status IN ('accepted', 'picked_up', 'delivered') OR t.updated_at > now() - interval '30 days')
   ORDER BY (t.status IN ('accepted', 'picked_up', 'delivered')) DESC, t.pickup_slot_start
   LIMIT 100;
END;
$fn$;

REVOKE ALL ON FUNCTION public.helpr_my_tasks() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.helpr_my_tasks() TO authenticated, service_role;
