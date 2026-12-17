-- JOB-577: Admin > Payouts lists job payout holds.
--
-- WHAT WAS BROKEN. stripe-webhook writes public.job_payout_holds for an underfunded gift difference payment (Q1491),
-- and every payout path then refuses that job. The dispute split's error tells the admin to "release it, then retry",
-- and admin_release_job_payout_hold exists (20261015022636), but the table is server-only (no client grant) and no
-- admin screen listed it: the only way to find or release a hold was the SQL editor.
--
-- THE FIX. admin_job_payout_holds(): admin only, read-only. One row per held job with what the card needs: the job's
-- title, budget, status, payment status and test flag (the card hides test jobs), the hold's reason, when it was placed and whether the system placed it.
-- The table stays server-only; release stays admin_release_job_payout_hold (unchanged, audited). No money moves here.
--
-- Replay-safe: CREATE OR REPLACE. Proof: src/test/pglite/adminJobPayoutHoldsList.pglite.mjs.

CREATE OR REPLACE FUNCTION public.admin_job_payout_holds()
RETURNS TABLE (
  job_id uuid,
  title text,
  budget numeric,
  status text,
  payment_status text,
  reason text,
  held_at timestamptz,
  held_by_system boolean,
  is_seed boolean
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  v_uid uuid := auth.uid();
BEGIN
  IF v_uid IS NULL OR NOT COALESCE(public.has_role(v_uid, 'admin'::public.app_role), false) THEN
    RAISE EXCEPTION 'admin_only' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
    SELECT h.job_id, j.title::text, j.budget::numeric, j.status::text, j.payment_status::text,
           h.reason, h.held_at, (h.held_by IS NULL), COALESCE(j.is_seed, false)
      FROM public.job_payout_holds h
      JOIN public.jobs j ON j.id = h.job_id
     ORDER BY h.held_at;
END;
$fn$;

REVOKE ALL ON FUNCTION public.admin_job_payout_holds() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_job_payout_holds() TO authenticated, service_role;
