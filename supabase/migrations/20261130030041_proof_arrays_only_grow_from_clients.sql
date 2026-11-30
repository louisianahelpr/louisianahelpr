-- Q2839 (finding: lh-authz-rls@b4dc7d2f47#6): a poster could wipe the Helpr's proof photos off a job.
--
-- WHAT WAS OPEN. 20261123090717 made an ATTACHED proof-photos object immutable in storage, but "attached" is read
-- from jobs.proof_before_urls / proof_after_urls, and nothing guarded a client's write to those two arrays:
-- "Customers can update their own jobs" has no column limit, authenticated holds TABLE-level UPDATE on jobs, and the
-- poster's locks (enforce_poster_jobs_money_lock and friends) do not name them. So a poster's
-- PATCH proof_after_urls = '{}' removed the Helpr's proof from the job (and unattached the photo, which its uploader
-- could then delete). The proof photos gate completion and payout and are what an admin reads in a dispute.
--
-- THE FIX, one BEFORE UPDATE trigger on jobs, the shape of enforce_jobs_dispute_evidence_append_only
-- (20260925154842). For a direct client write (current_user authenticated / anon) that REMOVES or replaces a path
-- already on either array (NEW must contain OLD):
--   * allowed only for the job's assigned Helpr, only while the job is accepted / in_progress with no Done from
--     either side (helper_completed_at, poster_completed_at), no dispute (disputed_at) and no refund request
--     (job_has_refund_request: a "coming back" answer resets helper_completed_at, lh-authz-rls review #1);
--   * so refused for the poster and anon at every stage, and for everyone once the job is done, completed,
--     cancelled, in revision or in question. Only the Helpr adds these photos, and the app never removes one
--     (PhotoProof.tsx appends to the row as it is now).
-- Adding paths is unchanged (the Helpr's PhotoProof upload), and so is every write that leaves both arrays alone.
--
-- WHY current_user, NOT is_server_context() (the 20260925154842 reasoning): the trigger is NOT SECURITY DEFINER, so
-- current_user is `authenticated` / `anon` only for a direct PostgREST write; every SECURITY DEFINER RPC runs as its
-- owner, edge functions and the e2e teardown run as service_role, cron and migrations as postgres. No SQL function
-- shrinks these arrays today (grep of every migration, 2026-11-29); a future server writer passes.
--
-- The e2e teardown (e2e/prod-lifecycle.spec.ts) detached its run's paths as the Helpr, which a completed job now
-- refuses; it detaches with the service role (e2e/serviceRoleFetch.ts serviceHeaders) in the same change.
--
-- Not covered here: group_job_helpers.proof_*_urls (a crew member's own row), written only through
-- rpc_group_member_set_proof (SECURITY DEFINER, appends).
--
-- REPLAY-SAFE: CREATE OR REPLACE; the trigger is created only when public.jobs exists, DROP TRIGGER IF EXISTS first.
-- Proof: src/test/pglite/proofArraysOnlyGrowFromClients.pglite.mjs (applied 3x; NEW_MIGRATION=skip is red).

-- Does the job have a refund request (any state)? SECURITY DEFINER so the answer does not depend on what the caller's
-- RLS lets them read (the proof_photo_object_attached reason, 20261123090717). Answers a yes/no only.
CREATE OR REPLACE FUNCTION public.job_has_refund_request(p_job_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT p_job_id IS NULL OR EXISTS (SELECT 1 FROM public.refund_requests r WHERE r.job_id = p_job_id);
$function$;
REVOKE ALL ON FUNCTION public.job_has_refund_request(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.job_has_refund_request(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.enforce_jobs_proof_arrays_only_grow()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
BEGIN
  -- NOT SECURITY DEFINER, on purpose: only a direct client write sees authenticated / anon here.
  IF current_user::text NOT IN ('authenticated', 'anon') THEN
    RETURN NEW;
  END IF;

  -- Nothing removed or replaced on either array: adding photos (or leaving them alone) is not this trigger's business.
  IF COALESCE(NEW.proof_before_urls, '{}'::text[]) @> array_remove(COALESCE(OLD.proof_before_urls, '{}'::text[]), NULL)
     AND COALESCE(NEW.proof_after_urls, '{}'::text[]) @> array_remove(COALESCE(OLD.proof_after_urls, '{}'::text[]), NULL) THEN
    RETURN NEW;
  END IF;

  -- Only the assigned Helpr, only while the job is being worked and nothing about it is in question. Written as
  -- "(allowed) IS NOT TRUE" so a NULL anywhere refuses (refusalsFailClosedOnNull).
  IF (current_user::text = 'authenticated'
      AND auth.uid() IS NOT NULL
      AND auth.uid() = OLD.helper_id
      AND OLD.status IN ('accepted', 'in_progress')
      AND OLD.helper_completed_at IS NULL
      AND OLD.poster_completed_at IS NULL
      AND OLD.disputed_at IS NULL
      AND NOT public.job_has_refund_request(OLD.id)) IS NOT TRUE THEN
    RAISE EXCEPTION 'proof_photos_locked'
      USING ERRCODE = '42501',
            HINT = 'Proof photos already on this job cannot be removed.';
  END IF;

  RETURN NEW;
END;
$function$;

COMMENT ON FUNCTION public.enforce_jobs_proof_arrays_only_grow() IS
  'Q2839: a direct client write may remove a path from jobs.proof_before_urls / proof_after_urls only as the assigned Helpr while the job is accepted/in_progress with no Done, dispute or refund request. Server writers (SECURITY DEFINER RPCs, service_role, cron) pass.';

REVOKE ALL ON FUNCTION public.enforce_jobs_proof_arrays_only_grow() FROM PUBLIC, anon, authenticated;

DO $do$
BEGIN
  IF to_regclass('public.jobs') IS NOT NULL THEN
    DROP TRIGGER IF EXISTS trg_jobs_proof_arrays_only_grow ON public.jobs;
    CREATE TRIGGER trg_jobs_proof_arrays_only_grow
      BEFORE UPDATE OF proof_before_urls, proof_after_urls ON public.jobs
      FOR EACH ROW EXECUTE FUNCTION public.enforce_jobs_proof_arrays_only_grow();
  END IF;
END;
$do$;
