-- JOB-215: "Mark resolved and pay" is one step.
--
-- The app closed the dispute (rpc_withdraw_dispute), then asked create-payment to release. When the
-- release was refused after that (a refund request holding the money, a ban review, the 30-minute
-- floor, a lost connection) the case was already closed and nobody was paid.
--
-- This closes the dispute AND schedules the payout in one transaction, so any refusal rolls both back
-- and the dispute stays open. Service role only: create-payment calls it with the token's own user id,
-- after its usual release checks (the Helpr's done, the floor, held escrow, the Stripe charge).
--
-- Same rules as rpc_withdraw_dispute (20260915071502): lock order jobs then disputes, only the party
-- who opened it, never while an admin is settling it.
CREATE OR REPLACE FUNCTION public.resolve_dispute_and_release(p_job_id uuid, p_user_id uuid, p_payout_at timestamptz)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  _job public.jobs%ROWTYPE;
  _dispute_id uuid;
  _opener uuid;
  _paid_out boolean;
BEGIN
  SELECT * INTO _job FROM public.jobs j WHERE j.id = p_job_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'resolve_release_job_missing';
  END IF;

  SELECT d.id, d.opener_id INTO _dispute_id, _opener
    FROM public.disputes d
   WHERE d.job_id = p_job_id AND d.status = 'open'
   ORDER BY d.created_at DESC
   LIMIT 1
     FOR UPDATE;

  -- Somebody (another tab, an admin) closed it first: the caller re-reads the job and decides again.
  IF _dispute_id IS NULL OR _job.status::text IS DISTINCT FROM 'disputed' THEN
    RETURN 'not_disputed';
  END IF;

  IF p_user_id IS NULL OR _opener IS DISTINCT FROM p_user_id OR _job.customer_id IS DISTINCT FROM p_user_id THEN
    RAISE EXCEPTION 'resolve_release_not_opener';
  END IF;
  IF _job.helper_completed_at IS NULL THEN
    RAISE EXCEPTION 'resolve_release_before_helpr_done';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.dispute_settlement_claims c
     WHERE c.job_id = p_job_id
       AND NOT (c.claimed_at < now() - public.dispute_settlement_claim_ttl()
                AND (c.action = 'sweep' OR c.money_step_at IS NULL))
  ) THEN
    RAISE EXCEPTION 'dispute_settlement_in_progress';
  END IF;

  -- Already approved before the dispute: closing it lets the payout already scheduled go ahead.
  _paid_out := COALESCE(_job.payment_status, '') IN ('payout_pending', 'released');
  IF NOT _paid_out AND _job.payment_status IS DISTINCT FROM 'escrow' THEN
    RAISE EXCEPTION 'resolve_release_not_held';
  END IF;
  IF NOT _paid_out AND p_payout_at IS NULL THEN
    RAISE EXCEPTION 'resolve_release_no_payout_day';
  END IF;

  UPDATE public.disputes
     SET status = 'withdrawn',
         decided_at = now()
   WHERE id = _dispute_id;

  -- The two writes the app used to make in two requests: the close, then the ordinary approval.
  UPDATE public.jobs
     SET status = CASE WHEN _paid_out THEN 'completed' ELSE 'in_progress' END::public.job_status,
         dispute_status = 'resolved',
         dispute_resolved_at = now()
   WHERE id = p_job_id;

  IF _paid_out THEN
    RETURN 'already_released';
  END IF;

  UPDATE public.jobs
     SET status = 'completed',
         payment_status = 'payout_pending',
         poster_completed_at = now(),
         payout_scheduled_at = p_payout_at
   WHERE id = p_job_id
     AND payment_status = 'escrow';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'resolve_release_not_held';
  END IF;

  RETURN 'released';
END;
$function$;

REVOKE ALL ON FUNCTION public.resolve_dispute_and_release(uuid, uuid, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.resolve_dispute_and_release(uuid, uuid, timestamptz) TO service_role;
