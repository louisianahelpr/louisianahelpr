-- FTU-0486 (first-time user audit 12-03, fix queue Q3-16): every member hears about every new job (owner 10-09,
-- unchanged here), and those "New job posted" notices stayed unread after the job closed. Measured on prod 12-03
-- (read-only SQL): 730 of 1,147 unread job_match notices pointed at jobs no longer open, so the Inbox badge counted
-- strangers' jobs nobody could apply to.
--
-- When a job leaves 'open' (hired, cancelled, expired, removed), its unread job_match notices are marked read. Only
-- job_match rows: a poster's or a Helpr's own notices about that job (applications, offers, updates) are not touched.
-- Who is notified and what is sent do not change.
--
-- New trigger function, no earlier definition. Replay-safe: CREATE OR REPLACE, DROP TRIGGER IF EXISTS.
-- Proof: src/test/pglite/jobMatchReadWhenJobCloses.pglite.mjs (applied 3x; RED with NEW_MIGRATION=skip).

CREATE OR REPLACE FUNCTION public.jobs_closed_reads_job_match_notices()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $fn$
BEGIN
  UPDATE public.notifications n
     SET read = true
   WHERE n.job_id = NEW.id
     AND n.type = 'job_match'
     AND n.read = false;
  RETURN NULL;
END;
$fn$;

REVOKE ALL ON FUNCTION public.jobs_closed_reads_job_match_notices() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_jobs_closed_reads_job_match_notices ON public.jobs;
CREATE TRIGGER trg_jobs_closed_reads_job_match_notices
  AFTER UPDATE OF status ON public.jobs
  FOR EACH ROW
  WHEN (OLD.status::text = 'open' AND NEW.status::text IS DISTINCT FROM 'open')
  EXECUTE FUNCTION public.jobs_closed_reads_job_match_notices();
