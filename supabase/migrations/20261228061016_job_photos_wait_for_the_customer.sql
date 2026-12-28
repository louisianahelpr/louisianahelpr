-- PRO-01 (audit 2026-12-27): a photo taken on a job shows to nobody outside that job until THAT job's customer says yes.
--
-- BEFORE: job_photos_withheld read only profiles.share_job_photos, which is on for everyone unless they turn it off.
-- A Helpr could put a photo of a customer's house on their public page and the customer was never asked.
--
-- 1. jobs.job_photos_ok_at: when the job's customer said yes for this job. NULL = not asked, or no. No row has one
--    today, so every job photo already on a public page stops showing the moment this runs.
-- 2. job_photos_withheld (the one rule behind the public list AND the image lookup) also needs that yes. The member
--    switch keeps working on top: anyone on the job who turned sharing off still hides the photos.
-- 3. my_job_photo_choice / set_my_job_photo_choice: the customer reads and changes their own answer, at any time.
-- 4. job_photos_shareable (admin: may we use this job's photos in our posts and ads) answers false. The yes above is
--    for the Helpr's page only; no customer has been asked about ads.
-- 5. reviews.photo_urls: older app versions could attach photos of the job to a review, in the public bucket, and any
--    signed-in member could read their addresses off the review row. No screen has shown them since 2026-11. New ones are
--    dropped on the way in (the review itself still saves), and the addresses already stored are cleared (1 real review
--    on 2026-12-28). A column REVOKE would do the same but strands every older app that still names the column.
--
-- REPLAY-SAFE: ADD COLUMN IF NOT EXISTS, CREATE OR REPLACE, grants restated. MONEY: none.
-- Proof: src/test/pglite/jobPhotosWaitForCustomer.pglite.mjs (every migration replayed, 3x; NEW_MIGRATION=skip red).

ALTER TABLE public.jobs ADD COLUMN IF NOT EXISTS job_photos_ok_at timestamptz;
COMMENT ON COLUMN public.jobs.job_photos_ok_at IS
  'PRO-01: when this job''s customer said its photos may show on the Helpr''s public page. NULL = no. Written by set_my_job_photo_choice.';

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

-- The customer's own answer for one job. NULL = nothing to ask (not their job, or no after photo yet).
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
     AND (cardinality(coalesce(j.proof_after_urls, ARRAY[]::text[])) > 0
          OR EXISTS (SELECT 1 FROM public.group_job_helpers g
                      WHERE g.job_id = j.id AND cardinality(coalesce(g.proof_after_urls, ARRAY[]::text[])) > 0));
$fn$;
REVOKE ALL ON FUNCTION public.my_job_photo_choice(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_job_photo_choice(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.set_my_job_photo_choice(p_job_id uuid, p_ok boolean)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO public, pg_temp
AS $fn$
DECLARE
  v_uid uuid := auth.uid();
  v_rows integer;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_signed_in' USING ERRCODE = '42501';
  END IF;
  -- Taking a yes back is always open, for a suspended account too. Only a clear yes adds one.
  IF p_ok IS TRUE AND public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  IF p_ok IS TRUE THEN
    UPDATE public.jobs j SET job_photos_ok_at = coalesce(j.job_photos_ok_at, now())
     WHERE j.id = p_job_id AND j.customer_id = v_uid;
    GET DIAGNOSTICS v_rows = ROW_COUNT;
  ELSE
    -- enforce_ban_gate would refuse a suspended customer's own "no". It steps aside for the flag end_recurring_series
    -- uses for the same reason (a change that only takes something away), set around this one UPDATE and cleared after.
    PERFORM set_config('app.series_end_rpc', '1', true);
    UPDATE public.jobs j SET job_photos_ok_at = NULL
     WHERE j.id = p_job_id AND j.customer_id = v_uid;
    GET DIAGNOSTICS v_rows = ROW_COUNT;
    PERFORM set_config('app.series_end_rpc', '0', true);
  END IF;
  IF v_rows = 0 THEN
    RAISE EXCEPTION 'not_your_job' USING ERRCODE = '42501';
  END IF;
  RETURN p_ok IS TRUE;
END;
$fn$;
REVOKE ALL ON FUNCTION public.set_my_job_photo_choice(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_my_job_photo_choice(uuid, boolean) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.job_photos_shareable(p_job_id uuid)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO public, pg_temp
AS $fn$
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'admin_only' USING ERRCODE = '42501';
  END IF;
  -- Nobody has been asked whether their job's photos may be used in our posts or ads, so none may.
  RETURN false;
END;
$fn$;
REVOKE ALL ON FUNCTION public.job_photos_shareable(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.job_photos_shareable(uuid) TO authenticated, service_role;

COMMENT ON COLUMN public.profiles.share_job_photos IS
  'Member switch: false = no photo from any of this member''s jobs shows. true is not a yes on its own: each job''s customer is asked too (jobs.job_photos_ok_at).';

CREATE OR REPLACE FUNCTION public.reviews_carry_no_photos()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO public, pg_temp
AS $fn$
BEGIN
  NEW.photo_urls := NULL;
  RETURN NEW;
END;
$fn$;
REVOKE ALL ON FUNCTION public.reviews_carry_no_photos() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_reviews_carry_no_photos ON public.reviews;
CREATE TRIGGER trg_reviews_carry_no_photos
  BEFORE INSERT OR UPDATE OF photo_urls ON public.reviews
  FOR EACH ROW WHEN (NEW.photo_urls IS NOT NULL) EXECUTE FUNCTION public.reviews_carry_no_photos();
UPDATE public.reviews SET photo_urls = NULL WHERE photo_urls IS NOT NULL;

-- Columns are granted one by one on jobs: without this a read naming the new column fails (42501).
SELECT public.sync_jobs_select_grants();
