-- JFI-26 (Jobs find audit 12-27): open_jobs_browse leaves a "Licensed pros only" job out for anyone without the license, so
-- its shared link said "This job isn't open anymore" though it is open. This answers one question for a job the caller
-- cannot see: is it open, and hidden from them ONLY by its license rule? 2 = license, 3 = license and insurance, NULL =
-- anything else (closed, unpaid, test data, a block, early access, no such job), so nothing else about it is told.
-- Every other line mirrors open_jobs_browse (20261221211101). New function. Replay-safe.
-- PROOF: src/test/pglite/jobsFind1227.pglite.mjs.

CREATE OR REPLACE FUNCTION public.get_open_job_license_need(p_job_id uuid)
 RETURNS integer
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT j.credential_tier::integer
    FROM public.jobs j
   WHERE j.id = p_job_id
     AND COALESCE(j.credential_tier, 0) > 0
     AND COALESCE(public.get_user_credential_tier((SELECT auth.uid())), 0) < j.credential_tier
     AND (j.status = 'open' OR (j.status = 'accepted' AND j.is_group_job IS TRUE AND public.crew_spots_open(j.id) > 0))
     AND j.parent_job_id IS NULL
     AND j.customer_id IS NOT NULL
     AND j.customer_id IS DISTINCT FROM (SELECT auth.uid())
     AND j.payment_status = ANY (ARRAY['escrow'::text, 'payout_pending'::text, 'released'::text, 'held'::text])
     AND (j.expires_at IS NULL OR j.expires_at > now())
     AND (j.date_needed IS NULL OR public.job_offer_cutoff(COALESCE(j.date_window_end, j.date_needed), j.start_time) > now())
     AND (j.offered_to_helper_id IS NULL OR j.direct_offer_status IN ('declined', 'expired'))
     AND j.created_at <= public.early_access_cutoff()
     AND (NOT j.is_seed OR NOT public.seed_hidden_in_discovery())
     AND NOT EXISTS (SELECT 1 FROM public.ban_settlement_queue q WHERE q.user_id = j.customer_id AND q.review_state = 'open')
     AND NOT EXISTS (
       SELECT 1 FROM public.user_blocks b
        WHERE (b.blocker_id = (SELECT auth.uid()) AND b.blocked_id = j.customer_id)
           OR (b.blocker_id = j.customer_id AND b.blocked_id = (SELECT auth.uid()))
     )
$function$;

REVOKE ALL ON FUNCTION public.get_open_job_license_need(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_open_job_license_need(uuid) TO anon, authenticated, service_role;
