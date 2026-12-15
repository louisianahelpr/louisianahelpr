-- JOB-045 (audit 12-03): crew size has a limit, and every crew share a floor.
--
-- The crew size field bounded only its +/- buttons. A typed 1, 50 or -3 went
-- to the database as typed (buildJobInsertPayload sent parseInt || 2), and
-- nothing on jobs checked helpers_needed: create-payment charges the Helpr fee
-- per share (job.helpers_needed shares), so 50 Helprs on a $10 job made every
-- share's payout negative, and a 1 made a one-seat "crew".
--
-- Owner Q18 (Jobs questions 12-03), recommendation A, taken under the owner's
-- 12-03 "go with the recommendation on all": each Helpr's share is at least the
-- job minimum, $10 (the budget is the whole price the crew splits).
--
--   jobs_helpers_needed_range  helpers_needed is 1..10, and 2..10 on a crew.
--   jobs_crew_share_floor      a crew's budget is at least $10 per Helpr.
--
-- The app checks both before checkout (crewSizeProblem, src/lib/groupJobs.ts)
-- and clamps the typed value (clampCrewSize). Prod read 2026-12-15: 0 rows
-- outside either rule (max helpers_needed 2, no NULLs), so both are added
-- VALID; on a database with bad rows they are added NOT VALID instead.
--
-- REPLAY-SAFE: guarded on to_regclass; DROP CONSTRAINT IF EXISTS before ADD.

DO $$
BEGIN
  IF to_regclass('public.jobs') IS NULL THEN
    RETURN;
  END IF;

  ALTER TABLE public.jobs DROP CONSTRAINT IF EXISTS jobs_helpers_needed_range;
  IF EXISTS (SELECT 1 FROM public.jobs
              WHERE helpers_needed < 1 OR helpers_needed > 10
                 OR (is_group_job IS TRUE AND helpers_needed < 2)) THEN
    ALTER TABLE public.jobs ADD CONSTRAINT jobs_helpers_needed_range
      CHECK (helpers_needed IS NULL OR (helpers_needed BETWEEN 1 AND 10
             AND (is_group_job IS NOT TRUE OR helpers_needed >= 2))) NOT VALID;
  ELSE
    ALTER TABLE public.jobs ADD CONSTRAINT jobs_helpers_needed_range
      CHECK (helpers_needed IS NULL OR (helpers_needed BETWEEN 1 AND 10
             AND (is_group_job IS NOT TRUE OR helpers_needed >= 2)));
  END IF;

  ALTER TABLE public.jobs DROP CONSTRAINT IF EXISTS jobs_crew_share_floor;
  IF EXISTS (SELECT 1 FROM public.jobs
              WHERE is_group_job IS TRUE AND budget < 10 * helpers_needed) THEN
    ALTER TABLE public.jobs ADD CONSTRAINT jobs_crew_share_floor
      CHECK (is_group_job IS NOT TRUE OR budget IS NULL OR helpers_needed IS NULL
             OR budget >= 10 * helpers_needed) NOT VALID;
  ELSE
    ALTER TABLE public.jobs ADD CONSTRAINT jobs_crew_share_floor
      CHECK (is_group_job IS NOT TRUE OR budget IS NULL OR helpers_needed IS NULL
             OR budget >= 10 * helpers_needed);
  END IF;
END $$;
