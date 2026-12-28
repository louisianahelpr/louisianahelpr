-- A later visit of a repeating job keeps the pets the poster attached (audit 12-27, MOQ-03).
--
-- The poster attaches pets once, to the first job (job_pets). Each later visit is a job of its own
-- (charge-recurring-visits), and trg_jobs_visit_inherits_access_notes copied only the access note, so from the second
-- visit on the Helpr of a pet care series had no care sheet: no feeding, medical or vet notes. The same trigger now
-- copies the pet links too. The photo choice, the scope video and the credential tier are columns of the job, copied
-- by the insert itself.
--
-- No data fix: prod holds 0 repeating jobs and 0 visits (read 2026-12-28), so this touches 0 rows.
--
-- Restated from its only CREATE, 20261006204113, with the second INSERT added. job_pets keeps its own rules: the ban
-- and unconfirmed-email gates judge auth.uid(), which is null for the cron's service role, as for the note.
-- REPLAY-SAFETY: CREATE OR REPLACE, same signature; grants restated.
-- Proof: src/test/pglite/moneyDeep1227.pglite.mjs.

SET lock_timeout = '3s';

CREATE OR REPLACE FUNCTION public.jobs_visit_inherits_access_notes()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $fn$
BEGIN
  PERFORM set_config('app.access_notes_server_write', '1', true);
  INSERT INTO public.job_access_notes (job_id, notes)
  SELECT NEW.id, a.notes
    FROM public.job_access_notes a
   WHERE a.job_id = NEW.parent_job_id
  ON CONFLICT (job_id) DO NOTHING;
  PERFORM set_config('app.access_notes_server_write', '', true);

  INSERT INTO public.job_pets (job_id, pet_id)
  SELECT NEW.id, p.pet_id
    FROM public.job_pets p
   WHERE p.job_id = NEW.parent_job_id
  ON CONFLICT (job_id, pet_id) DO NOTHING;
  RETURN NULL;
END;
$fn$;

REVOKE ALL ON FUNCTION public.jobs_visit_inherits_access_notes() FROM PUBLIC, anon, authenticated;
