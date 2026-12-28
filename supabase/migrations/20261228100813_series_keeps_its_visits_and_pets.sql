-- JPO-10 and JPO-25 (audit 2026-12-27): a repeating job.
--
-- JPO-10: every visit date is counted from the first visit (series_visit_dates, and charge-recurring-visits' own copy):
-- N weeks from it, on the picked weekdays. A Mon and Thu job for 2 weeks is 4 visits. Moved in Edit job to a Tuesday, it
-- became the Tuesday PLUS the 4 Mondays and Thursdays after it: 5 paid visits, ending later than the poster agreed to,
-- with the old end date still on the job. Now the first visit of an open series is always one of its own days, and its
-- end date follows its first visit, whoever writes the change. The app moves the picked day to the next repeat day; an
-- older app gets a refusal in words. A series somebody is hired on was already locked (enforce_series_columns_client_lock).
--
-- JPO-25: the poster attaches a pet's care sheet to the first visit only, and every later visit is a job row of its own,
-- so the Helpr of visit 2 saw no pet at all: no feeding times, no medicine, no vet. The trigger that already copies the
-- access notes to each new visit now copies the pets too. Who may read them does not change: get_job_pets and the
-- job_pets policy ask can_read_job_access_notes for THAT visit, so its own Helpr reads them after accepting it, until it
-- is completed or cancelled.
--
-- Production, SELECT on 2026-12-28: 0 repeating jobs, so there is nothing to repair.
-- Base text of jobs_visit_inherits_access_notes: production's on 2026-12-28 (md5 33218f42a486683650f8ec491d9e4c29).
-- Replay-safe: CREATE OR REPLACE, DROP TRIGGER IF EXISTS. Proof: src/test/pglite/seriesKeepsVisitsAndPets.pglite.mjs.

CREATE OR REPLACE FUNCTION public.jobs_series_keeps_its_visits()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public'
AS $fn$
BEGIN
  IF NEW.date_needed IS NOT DISTINCT FROM OLD.date_needed
     AND NEW.recurrence_days IS NOT DISTINCT FROM OLD.recurrence_days
     AND NEW.recurrence_weeks IS NOT DISTINCT FROM OLD.recurrence_weeks THEN
    RETURN NEW;
  END IF;
  IF (EXTRACT(DOW FROM NEW.date_needed)::int = ANY (NEW.recurrence_days::int[])) IS NOT TRUE THEN
    RAISE EXCEPTION 'series_first_visit_not_a_repeat_day' USING ERRCODE = '22023',
      HINT = 'Pick one of the days this job repeats on for its first visit.';
  END IF;
  NEW.recurrence_end_date := (SELECT max(d) FROM public.series_visit_dates(NEW.date_needed, NEW.recurrence_days, NEW.recurrence_weeks) AS d);
  RETURN NEW;
END;
$fn$;
REVOKE ALL ON FUNCTION public.jobs_series_keeps_its_visits() FROM PUBLIC, anon, authenticated;

-- Named to run after trg_enforce_series_columns_client_lock, which judges the client's own values.
DROP TRIGGER IF EXISTS zz_jobs_series_keeps_its_visits ON public.jobs;
CREATE TRIGGER zz_jobs_series_keeps_its_visits
  BEFORE UPDATE OF date_needed, recurrence_days, recurrence_weeks ON public.jobs
  FOR EACH ROW
  WHEN (NEW.parent_job_id IS NULL AND NEW.date_needed IS NOT NULL AND NEW.recurrence_weeks IS NOT NULL
        AND cardinality(NEW.recurrence_days) > 0)
  EXECUTE FUNCTION public.jobs_series_keeps_its_visits();

CREATE OR REPLACE FUNCTION public.jobs_visit_inherits_access_notes()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  PERFORM set_config('app.access_notes_server_write', '1', true);
  INSERT INTO public.job_access_notes (job_id, notes)
  SELECT NEW.id, a.notes
    FROM public.job_access_notes a
   WHERE a.job_id = NEW.parent_job_id
  ON CONFLICT (job_id) DO NOTHING;
  PERFORM set_config('app.access_notes_server_write', '', true);
  -- JPO-25: the pets this job is for, so the Helpr of every visit has their care sheet.
  INSERT INTO public.job_pets (job_id, pet_id)
  SELECT NEW.id, p.pet_id
    FROM public.job_pets p
   WHERE p.job_id = NEW.parent_job_id
  ON CONFLICT DO NOTHING;
  RETURN NULL;
END;
$function$;
REVOKE ALL ON FUNCTION public.jobs_visit_inherits_access_notes() FROM PUBLIC, anon, authenticated;
