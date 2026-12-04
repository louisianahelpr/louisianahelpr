-- JOB-363 (Jobs deep audit 12-03, High, money): a poster with auto-tip on who tipped by hand at Done was then charged
-- the automatic tip as well (tips are final).
--
-- THE GAP. auto_tip_candidates (newest 20261019043709) excluded a (job, member) only when a tips row with
-- source = 'auto' existed. A manual tip (CompletionPrompts' tip step, the Done card, the 5-star review prompt) writes a
-- source = 'manual' row, so the job stayed a candidate and the next hourly auto-tip-charge tick charged the poster's
-- card off-session a second time.
--
-- THE RULE. A (job, member) is not a candidate once the poster has a PAID tip to that member on that job from any
-- source other than 'auto': `tipper_id = j.customer_id AND helper_id = <member> AND source <> 'auto' AND
-- payment_status = 'paid'`, in both arms (the one-Helpr arm matches j.helper_id, the crew arm g.helper_id). A manual
-- tip still being paid (pending) does not remove it; auto-tip-charge reads the same predicate again right before the
-- charge and records the claim as failed 'manual_tip_sent' (no notice: the poster did tip) when it finds one.
--
-- The body is the newest definition (20261019043709) with only the two NOT EXISTS clauses added; the tip_state CASE
-- in each arm is unchanged (cronJobNotificationsCheckJobStatus holds it equal to auto_tip_job_state). The return type
-- is unchanged, so CREATE OR REPLACE is enough (replay-safe). Grants as before: REVOKE FROM PUBLIC, anon,
-- authenticated; service_role.
-- Proof: src/test/pglite/autoTipSkipsManualTip.pglite.mjs (3x replay; NEW_MIGRATION=skip RED).

CREATE OR REPLACE FUNCTION public.auto_tip_candidates(_since_hours integer DEFAULT 336)
RETURNS TABLE (
  job_id uuid,
  customer_id uuid,
  helper_id uuid,
  budget numeric,
  tip_amount numeric,
  tip_state text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT j.id, j.customer_id, j.helper_id, j.budget,
         public.resolve_auto_tip(j.customer_id, j.budget),
         CASE
      WHEN j.status <> 'completed'::job_status
        OR NOT public.job_payment_is_funded(j.payment_status)
        OR EXISTS (
          SELECT 1 FROM public.payment_refunds r
           WHERE (r.job_id = j.id
                  OR (j.stripe_payment_intent_id IS NOT NULL AND r.stripe_payment_intent_id = j.stripe_payment_intent_id))
             AND r.source NOT IN ('duplicate_onboarding_fee', 'duplicate_funding', 'crew_unfilled_refund')
        )
        THEN 'closed'
      WHEN j.has_active_dispute IS TRUE
        OR COALESCE(j.dispute_status, '') IN ('open', 'escalated', 'stripe_chargeback', 'reversal_hold', 'dispute_lost')
        THEN 'held'
      ELSE 'chargeable'
    END
  FROM public.jobs j
  JOIN public.profiles p ON p.user_id = j.customer_id
  WHERE j.status = 'completed'::job_status
    AND j.helper_id IS NOT NULL
    AND p.auto_tip_mode <> 'off'
    AND p.auto_tip_enabled_at IS NOT NULL
    AND j.completed_at >= p.auto_tip_enabled_at
    AND j.completed_at > now() - make_interval(hours => _since_hours)
    AND public.resolve_auto_tip(j.customer_id, j.budget) > 0
    AND NOT EXISTS (
      SELECT 1 FROM public.tips t
      WHERE t.job_id = j.id AND t.source = 'auto'
    )
    -- JOB-363: the poster already tipped this Helpr by hand.
    AND NOT EXISTS (
      SELECT 1 FROM public.tips mt
      WHERE mt.job_id = j.id AND mt.helper_id = j.helper_id AND mt.tipper_id = j.customer_id
        AND mt.source <> 'auto' AND mt.payment_status = 'paid'
    )
  UNION ALL
  -- A crew (Q407): one candidate per hired member, their slot's part of the tip.
  SELECT j.id, j.customer_id, g.helper_id,
         round(COALESCE(g.share_cents, 0) / 100.0, 2),
         round(public.crew_slot_share_cents(
           round(public.resolve_auto_tip(j.customer_id, j.budget) * 100)::bigint,
           GREATEST(COALESCE(j.helpers_needed, 1), 1),
           COALESCE(g.slot_no, 0)) / 100.0, 2),
         CASE
      WHEN j.status <> 'completed'::job_status
        OR NOT public.job_payment_is_funded(j.payment_status)
        OR EXISTS (
          SELECT 1 FROM public.payment_refunds r
           WHERE (r.job_id = j.id
                  OR (j.stripe_payment_intent_id IS NOT NULL AND r.stripe_payment_intent_id = j.stripe_payment_intent_id))
             AND r.source NOT IN ('duplicate_onboarding_fee', 'duplicate_funding', 'crew_unfilled_refund')
        )
        THEN 'closed'
      WHEN j.has_active_dispute IS TRUE
        OR COALESCE(j.dispute_status, '') IN ('open', 'escalated', 'stripe_chargeback', 'reversal_hold', 'dispute_lost')
        THEN 'held'
      ELSE 'chargeable'
    END
  FROM public.jobs j
  JOIN public.profiles p ON p.user_id = j.customer_id
  JOIN public.group_job_helpers g ON g.job_id = j.id AND g.helper_id IS NOT NULL
  WHERE j.status = 'completed'::job_status
    AND j.is_group_job IS TRUE
    AND p.auto_tip_mode <> 'off'
    AND p.auto_tip_enabled_at IS NOT NULL
    AND j.completed_at >= p.auto_tip_enabled_at
    AND j.completed_at > now() - make_interval(hours => _since_hours)
    AND public.resolve_auto_tip(j.customer_id, j.budget) > 0
    AND NOT EXISTS (
      SELECT 1 FROM public.tips t
      WHERE t.job_id = j.id AND t.helper_id = g.helper_id AND t.source = 'auto'
    )
    -- JOB-363: the poster already tipped this crew member by hand.
    AND NOT EXISTS (
      SELECT 1 FROM public.tips mt
      WHERE mt.job_id = j.id AND mt.helper_id = g.helper_id AND mt.tipper_id = j.customer_id
        AND mt.source <> 'auto' AND mt.payment_status = 'paid'
    );
$$;

REVOKE ALL ON FUNCTION public.auto_tip_candidates(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.auto_tip_candidates(integer) TO service_role;
