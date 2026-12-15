-- JOB-496 (audit 12-03, owner Q7 answer A): a crew job never enters
-- revision_requested.
--
-- "Something's not right" on a crew job wrote job_revisions and set
-- jobs.status = 'revision_requested', then told jobs.helper_id, which is NULL
-- on every crew (trg_group_job_has_no_lead). No member was told, and
-- create-payment's resolve_revision refuses anyone but helper_id, so no member
-- could mark the fix done. The crew's pay sat held until the undelivered-
-- revision sweep turned the job into a dispute.
--
-- Owner pick A (launch): a crew poster reports a problem instead (a dispute,
-- which already reaches every member and holds their pay: group_crew_disputes).
-- The app routes the tap there; create-payment's request_revision refuses a
-- crew; this trigger refuses the move from any other writer (the sheet's
-- direct jobs update included). Prod read 2026-12-15: 0 crew jobs in
-- revision_requested, so nothing existing is caught.

CREATE OR REPLACE FUNCTION public.jobs_crew_never_revision_requested()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $fn$
BEGIN
  IF NEW.status::text = 'revision_requested'
     AND COALESCE(NEW.is_group_job, false)
     AND OLD.status::text IS DISTINCT FROM 'revision_requested' THEN
    RAISE EXCEPTION 'crew_job_no_revision'
      USING ERRCODE = '22023',
            HINT = 'On a crew job, use Report a problem. It reaches everyone on the crew.';
  END IF;
  RETURN NEW;
END;
$fn$;

REVOKE ALL ON FUNCTION public.jobs_crew_never_revision_requested() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_jobs_crew_never_revision_requested ON public.jobs;
CREATE TRIGGER trg_jobs_crew_never_revision_requested
  BEFORE UPDATE OF status ON public.jobs
  FOR EACH ROW
  WHEN (NEW.status IS DISTINCT FROM OLD.status)
  EXECUTE FUNCTION public.jobs_crew_never_revision_requested();
