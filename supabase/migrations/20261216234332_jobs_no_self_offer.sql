-- JOB-079 (Jobs deep audit 12-03): a job could be posted and paid as a direct offer to its own poster.
-- Nothing compared offered_to_helper_id with customer_id at insert (the INSERT policy checks only are_users_blocked,
-- enforce_jobs_insert_column_lock keeps the offer, there is no CHECK), so a crafted /post-job?offerTo=<own id> link
-- posted a job held for nobody: direct_accept_block_reason refuses the accept ('offer_not_active') and the job sat
-- locked until the window ran out.
--
-- jobs_no_self_offer (trigger trg_jobs_no_self_offer, BEFORE INSERT): an offer naming the poster is dropped, so the
-- job posts as an ordinary open job (the offer's status and window go with it). Named to fire after
-- trg_jobs_insert_column_lock. Nothing else is touched; an offer to anyone else is unchanged.
-- Replay-safe: CREATE OR REPLACE, DROP TRIGGER IF EXISTS. Guard: src/test/jobsAuditMl1216Job02.test.tsx.

CREATE OR REPLACE FUNCTION public.jobs_no_self_offer()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $fn$
BEGIN
  IF NEW.offered_to_helper_id IS NOT NULL AND NEW.offered_to_helper_id = NEW.customer_id THEN
    NEW.offered_to_helper_id := NULL;
    NEW.direct_offer_status := NULL;
    NEW.direct_offer_expires_at := NULL;
  END IF;
  RETURN NEW;
END;
$fn$;

REVOKE ALL ON FUNCTION public.jobs_no_self_offer() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_jobs_no_self_offer ON public.jobs;
CREATE TRIGGER trg_jobs_no_self_offer
  BEFORE INSERT ON public.jobs
  FOR EACH ROW EXECUTE FUNCTION public.jobs_no_self_offer();
