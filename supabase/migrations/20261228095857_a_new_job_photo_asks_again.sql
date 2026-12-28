-- PRO-01 follow-up (review of 20261228061016, 2026-12-28): a customer's yes covered photos they had never seen. After the
-- yes, a Helpr could add another after photo through the API, pick it, and it was public at once.
--
-- 1. An after photo ADDED to a job, by its one Helpr or by anyone on its crew, clears the yes. The customer is told once
--    and asked again. Taking a photo off, or saving the same ones, changes nothing.
-- 2. A repair posted for a tenant (maintenance_requests points at the job) shows no photos at all and asks nobody: it is
--    the tenant's home, and the landlord who posted the job cannot say yes for them.
-- 3. Answering the question is not a change to the job, so it leaves jobs.updated_at alone. owner_daily_summary_stats
--    counts finished jobs by that column, and an old job counted again.
--
-- The trigger on jobs is named zzz_ on purpose: it runs after trg_helper_jobs_column_whitelist, which refuses a Helpr's
-- save that changes any column but their own, and after update_jobs_updated_at.
-- REPLAY-SAFE: CREATE OR REPLACE, triggers dropped and made again, grants restated. MONEY: none.
-- Proof: src/test/pglite/jobPhotosWaitForCustomer.pglite.mjs (3x; NEW_MIGRATION=first shows the hole this closes).

CREATE OR REPLACE FUNCTION public.job_photos_withheld(p_job_id uuid)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO public, pg_temp
AS $fn$
DECLARE
  v_poster uuid;
  v_ok timestamptz;
  v_helprs uuid[];
BEGIN
  SELECT j.customer_id, j.job_photos_ok_at INTO v_poster, v_ok FROM public.jobs j WHERE j.id = p_job_id;
  -- No job, a customer who deleted their account, or a customer who has not said yes for this job.
  IF v_poster IS NULL OR v_ok IS NULL THEN
    RETURN true;
  END IF;
  -- A repair in a tenant's home: the tenant was never asked.
  IF EXISTS (SELECT 1 FROM public.maintenance_requests m WHERE m.job_id = p_job_id OR m.visit_job_id = p_job_id) THEN
    RETURN true;
  END IF;
  v_helprs := public.job_booked_helpr_ids(p_job_id);
  IF v_helprs IS NULL OR cardinality(v_helprs) = 0 THEN
    RETURN true;
  END IF;
  RETURN (SELECT count(*) FROM public.profiles p
           WHERE p.user_id = ANY (v_helprs || v_poster) AND p.share_job_photos)
         <> cardinality(ARRAY(SELECT DISTINCT u FROM unnest(v_helprs || v_poster) u));
END;
$fn$;
REVOKE ALL ON FUNCTION public.job_photos_withheld(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.job_photos_withheld(uuid) TO service_role;

-- The customer's own answer for one job. NULL = nothing to ask (not their job, no after photo yet, or a tenant's repair).
CREATE OR REPLACE FUNCTION public.my_job_photo_choice(p_job_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO public, pg_temp
AS $fn$
  SELECT j.job_photos_ok_at IS NOT NULL
    FROM public.jobs j
   WHERE j.id = p_job_id
     AND j.customer_id = auth.uid()
     AND NOT EXISTS (SELECT 1 FROM public.maintenance_requests m WHERE m.job_id = j.id OR m.visit_job_id = j.id)
     AND (cardinality(coalesce(j.proof_after_urls, ARRAY[]::text[])) > 0
          OR EXISTS (SELECT 1 FROM public.group_job_helpers g
                      WHERE g.job_id = j.id AND cardinality(coalesce(g.proof_after_urls, ARRAY[]::text[])) > 0));
$fn$;
REVOKE ALL ON FUNCTION public.my_job_photo_choice(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_job_photo_choice(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.jobs_new_photo_asks_again()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO public, pg_temp
AS $fn$
DECLARE
  v_es boolean;
  -- Added: the new list holds a photo the old one did not.
  v_added boolean := NOT (coalesce(OLD.proof_after_urls, ARRAY[]::text[]) @> array_remove(coalesce(NEW.proof_after_urls, ARRAY[]::text[]), NULL));
BEGIN
  IF v_added THEN
    NEW.job_photos_ok_at := NULL;
  END IF;

  -- A standing yes was cleared by a photo, on this row or on the crew's (group_job_helpers_new_photo_asks_again): say so.
  IF OLD.job_photos_ok_at IS NOT NULL AND NEW.job_photos_ok_at IS NULL AND NEW.customer_id IS NOT NULL
     AND (v_added OR current_setting('app.crew_photo_added', true) = NEW.id::text) THEN
    SELECT p.language::text = 'es' INTO v_es FROM public.profiles p WHERE p.user_id = NEW.customer_id;
    INSERT INTO public.notifications (user_id, job_id, title, message, type, link)
    VALUES (NEW.customer_id, NEW.id,
      CASE WHEN v_es THEN 'Hay una foto nueva de su trabajo' ELSE 'There''s a new photo from your job' END,
      CASE WHEN v_es
           THEN format('Se agregó una foto a "%s" después de que usted dijo que sí. Ninguna foto se muestra ahora. Mírelas y elija otra vez.', coalesce(nullif(btrim(NEW.title), ''), 'su trabajo'))
           ELSE format('A photo was added to "%s" after you said yes, so none of them show now. Have a look and choose again.', coalesce(nullif(btrim(NEW.title), ''), 'your job')) END,
      'job_updates', '/jobs/' || NEW.id::text);
  END IF;

  -- Only the answer changed: not a change to the job.
  IF NEW.job_photos_ok_at IS DISTINCT FROM OLD.job_photos_ok_at
     AND to_jsonb(NEW) - ARRAY['job_photos_ok_at', 'updated_at'] = to_jsonb(OLD) - ARRAY['job_photos_ok_at', 'updated_at'] THEN
    NEW.updated_at := OLD.updated_at;
  END IF;
  RETURN NEW;
END;
$fn$;
REVOKE ALL ON FUNCTION public.jobs_new_photo_asks_again() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS zzz_jobs_new_photo_asks_again ON public.jobs;
CREATE TRIGGER zzz_jobs_new_photo_asks_again
  BEFORE UPDATE ON public.jobs
  FOR EACH ROW
  WHEN (OLD.job_photos_ok_at IS NOT NULL OR NEW.job_photos_ok_at IS NOT NULL)
  EXECUTE FUNCTION public.jobs_new_photo_asks_again();

-- The crew's photos sit on their own rows. Definer: a crew member cannot write the job row themselves.
CREATE OR REPLACE FUNCTION public.group_job_helpers_new_photo_asks_again()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO public, pg_temp
AS $fn$
DECLARE
  v_before text[] := CASE WHEN TG_OP = 'UPDATE' THEN OLD.proof_after_urls END;
BEGIN
  IF NOT (coalesce(v_before, ARRAY[]::text[]) @> array_remove(coalesce(NEW.proof_after_urls, ARRAY[]::text[]), NULL)) THEN
    PERFORM set_config('app.crew_photo_added', NEW.job_id::text, true);
    UPDATE public.jobs j SET job_photos_ok_at = NULL
     WHERE j.id = NEW.job_id AND j.job_photos_ok_at IS NOT NULL;
    PERFORM set_config('app.crew_photo_added', '', true);
  END IF;
  RETURN NULL;
END;
$fn$;
REVOKE ALL ON FUNCTION public.group_job_helpers_new_photo_asks_again() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS zzz_group_job_helpers_new_photo_asks_again ON public.group_job_helpers;
CREATE TRIGGER zzz_group_job_helpers_new_photo_asks_again
  AFTER INSERT OR UPDATE OF proof_after_urls ON public.group_job_helpers
  FOR EACH ROW EXECUTE FUNCTION public.group_job_helpers_new_photo_asks_again();
