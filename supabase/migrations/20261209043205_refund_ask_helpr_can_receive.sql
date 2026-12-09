-- JOB-454 (Jobs audit 12-03, fix queue 1203 packet Q1-11): "Ask for a refund" showed for a poster whose Helpr the
-- refund_requests switch is off for. The card checks only the poster's own switch (RefundsSwitchProvider), so the
-- poster filled in the whole form, pressed Send, and rpc_open_refund_request refused it with
-- refund_request_helpr_not_enabled, whose words send them to a "Something's not right" control an in-progress card
-- does not have.
--
-- This adds one read the chip asks before it shows: refund_request_helpr_can_receive(job) answers TRUE only for the
-- job's own poster, only when the switch is on for the caller (require_feature, the same gate every refund RPC
-- opens with) and on for the job's hired Helpr (feature_enabled_for_user, the exact check
-- rpc_open_refund_request makes). It is a display read and nothing more: rpc_open_refund_request keeps its own
-- refusal, so this grants nothing. A NULL job, a job the caller did not post, or a job with no hired Helpr answers
-- FALSE. It tells the poster one bit about their own hired Helpr (whether the switch is on for them), the same bit
-- the refusal already told them.
--
-- The switch itself stays where an admin set it: going live is the owner's flip in Admin -> Settings
-- (docs/AGENT-BRIEF "How to ship a hidden feature"), not this migration.
--
-- Classified 'classify' in scripts/ci/null-arg-validators.sql (display read; the RPC is the gate), like
-- declutter_seller_can_ship. Proof: src/test/pglite/refundAskHelprCanReceive.pglite.mjs.
-- REPLAY-SAFETY: CREATE OR REPLACE only; the grants are restated after it; it reads tables the chain already has.

CREATE OR REPLACE FUNCTION public.refund_request_helpr_can_receive(p_job_id uuid)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_helper uuid;
BEGIN
  IF p_job_id IS NULL THEN RETURN false; END IF;
  PERFORM public.require_feature('refund_requests');
  SELECT j.helper_id INTO v_helper
    FROM public.jobs j
   WHERE j.id = p_job_id
     AND j.customer_id = (SELECT auth.uid());
  IF v_helper IS NULL THEN
    RETURN false;
  END IF;
  RETURN COALESCE(public.feature_enabled_for_user('refund_requests', v_helper), false);
END;
$fn$;
REVOKE ALL ON FUNCTION public.refund_request_helpr_can_receive(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.refund_request_helpr_can_receive(uuid) TO authenticated, service_role;
