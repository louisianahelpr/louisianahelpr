-- PRO-03 (audit 2026-12-27): a Helpr whose finished job was a crew job never got the $5 referral bonus, and neither did
-- the friend who invited them. Both functions read only jobs.helper_id and jobs.customer_id, and a crew job has no
-- helper_id: its people are on group_job_helpers.
--
-- Now every member of the crew counts as having finished the job, and each is settled when it completes. The rest of the
-- rule is unchanged: both friends must have finished one, $5 each, once per pair (referral_settle_for).
-- Nobody is owed anything for the past: no crew job has finished yet (0 on 2026-12-28).
--
-- REPLAY-SAFE: CREATE OR REPLACE, grants restated. MONEY: referral credits, by the existing rule, for more people.
-- Proof: src/test/pglite/profileRules1227.pglite.mjs (3x; NEW_MIGRATION=skip red).

CREATE OR REPLACE FUNCTION public.referral_member_has_completed_job(p_user uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
  SELECT p_user IS NOT NULL AND (
    EXISTS (
      SELECT 1 FROM public.jobs j
       WHERE j.status = 'completed' AND (j.helper_id = p_user OR j.customer_id = p_user))
    -- CHANGED (PRO-03): a crew has no single Helpr (jobs.helper_id is null); each person on its roster did the job, except
    -- one whose whole share a dispute gave back to the customer (rpc_decide_crew_dispute writes that, then completes the job).
    OR EXISTS (
      SELECT 1 FROM public.group_job_helpers g
        JOIN public.jobs j ON j.id = g.job_id
       WHERE g.helper_id = p_user AND j.status = 'completed'
         AND NOT EXISTS (SELECT 1 FROM public.crew_dispute_member_outcomes o
                          WHERE o.job_id = g.job_id AND o.helper_id = g.helper_id AND o.member_outcome = 'refund'))
    OR EXISTS (
      SELECT 1 FROM public.declutter_orders o
       WHERE o.status = 'handed_over' AND o.items_cents > 0 AND NOT o.is_seed
         AND o.buyer_id IS DISTINCT FROM o.seller_id
         AND (o.buyer_id = p_user OR o.seller_id = p_user)
         -- CHANGED 20261130030445 (Q2838): a sale refunded in full is not a sale.
         AND NOT EXISTS (SELECT 1 FROM public.declutter_refunds r
                          WHERE r.order_id = o.id AND r.reason IS DISTINCT FROM 'refund_request_part'
                            AND r.stripe_payment_intent_id IS NOT DISTINCT FROM o.stripe_payment_intent_id)));
$fn$;
REVOKE ALL ON FUNCTION public.referral_member_has_completed_job(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.referral_member_has_completed_job(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.check_referral_bonus()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_member uuid;
BEGIN
  IF NOT (TG_OP = 'UPDATE' AND NEW.status = 'completed' AND OLD.status != 'completed') THEN
    RETURN NEW;
  END IF;
  -- Each person on the job once: the Helpr, every crew member (PRO-03) and the customer. A deleted account (NULL) is
  -- skipped. In id order, so two jobs that finish together never wait on each other's rows.
  FOR v_member IN
    SELECT DISTINCT x.u FROM unnest(public.job_booked_helpr_ids(NEW.id) || NEW.customer_id) AS x(u)
     WHERE x.u IS NOT NULL ORDER BY x.u
  LOOP
    PERFORM public.referral_settle_for(v_member, NEW.id);
  END LOOP;
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION public.check_referral_bonus() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.check_referral_bonus() TO service_role;
