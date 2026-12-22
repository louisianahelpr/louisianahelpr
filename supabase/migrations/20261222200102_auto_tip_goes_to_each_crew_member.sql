-- JOB-392 (final audit 12-21; owner 12-22: "On a crew job the tip goes to each person, and the customer sees the full
-- total before agreeing").
--
-- THE GAP. auto_tip_candidates (newest 20261203200340) worked out ONE tip on the whole job and split it across the
-- crew. A fixed $5 on a crew of 2 was $2.50 each, under the $3 tip minimum, so nobody was tipped.
--
-- THE RULE. The poster's setting is read once per hired member, on that member's own pay: a fixed $5 is $5 to each, a
-- percent is that percent of each one's part. "Maximum per job" still means the JOB: each member gets at most the
-- maximum divided by the crew, so the crew's tips together never pass what the poster agreed to.
--
-- Only the crew arm changes. The one-Helpr arm, both tip_state CASEs and the JOB-363 clauses are the 20261203200340
-- text. Same return type, so CREATE OR REPLACE is enough (replay-safe). Grants as before.
-- Proof: src/test/pglite/autoTipEachCrewMember.pglite.mjs (3x replay; NEW_MIGRATION=skip RED).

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
  -- A crew (Q407): one candidate per hired member, the poster's own tip setting read on that member's pay
  -- (JOB-392), never one tip split into parts under the $3 minimum. A maximum is per job, so each gets at most their part.
  SELECT j.id, j.customer_id, g.helper_id,
         round(COALESCE(g.share_cents, 0) / 100.0, 2),
         member_tip.dollars,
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
  CROSS JOIN LATERAL (
    SELECT LEAST(
      public.resolve_auto_tip(j.customer_id, round(COALESCE(g.share_cents, 0) / 100.0, 2)),
      CASE WHEN p.auto_tip_mode = 'percent' AND p.auto_tip_cap IS NOT NULL
           THEN trunc(p.auto_tip_cap / GREATEST(COALESCE(j.helpers_needed, 1), 1), 2)
           ELSE 1e9 END
    ) AS dollars
  ) member_tip
  WHERE j.status = 'completed'::job_status
    AND j.is_group_job IS TRUE
    AND p.auto_tip_mode <> 'off'
    AND p.auto_tip_enabled_at IS NOT NULL
    AND j.completed_at >= p.auto_tip_enabled_at
    AND j.completed_at > now() - make_interval(hours => _since_hours)
    AND member_tip.dollars > 0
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
