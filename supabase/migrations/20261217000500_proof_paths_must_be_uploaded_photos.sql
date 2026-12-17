-- JOB-263 (Jobs deep audit 12-03): the before/after photo gates counted array_length only, and the Helpr's column
-- whitelist admits proof_before_urls / proof_after_urls, so a direct PATCH of proof_before_urls = '{x}' passed
-- "before photo required", marked the job done and showed the poster broken tiles as proof.
--
-- A client write (the invoking role is authenticated / anon) may only ADD a path that:
--   * is this job's own photo of the right kind: '<job id>/before-...' in proof_before_urls, '<job id>/after-...' in
--     proof_after_urls (PhotoProof.tsx writes exactly `${jobId}/${type}-<time>-<rand>.<ext>`), and
--   * is an object in the proof-photos bucket (PhotoProof uploads first, then writes the path).
-- Paths already on the row are not re-checked (legacy full URLs stay). The service role, SECURITY DEFINER RPCs (they
-- run as their owner) and the crew's own arrays are untouched.
--
-- NOT SECURITY DEFINER, on purpose (as enforce_jobs_proof_arrays_only_grow): current_user is the caller, and the
-- storage lookup runs under the caller's own RLS. The Helpr can see the object ("Users can read proof photos for
-- their jobs": uploader folder or is_party_to_job_folder), which is the same read createSignedUrl needs to show it.
-- REPLAY-SAFETY: CREATE OR REPLACE + DROP TRIGGER IF EXISTS.

CREATE OR REPLACE FUNCTION public.enforce_jobs_proof_paths_uploaded()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public'
AS $fn$
DECLARE
  v_path text;
  v_kind text;
  v_new text[];
  v_old text[];
BEGIN
  IF current_user::text NOT IN ('authenticated', 'anon') THEN
    RETURN NEW;
  END IF;

  FOREACH v_kind IN ARRAY ARRAY['before', 'after'] LOOP
    IF v_kind = 'before' THEN
      v_new := COALESCE(NEW.proof_before_urls, '{}'::text[]);
      v_old := COALESCE(OLD.proof_before_urls, '{}'::text[]);
    ELSE
      v_new := COALESCE(NEW.proof_after_urls, '{}'::text[]);
      v_old := COALESCE(OLD.proof_after_urls, '{}'::text[]);
    END IF;

    FOREACH v_path IN ARRAY v_new LOOP
      CONTINUE WHEN v_path IS NOT NULL AND v_path = ANY (v_old);
      IF (v_path IS NOT NULL
          AND v_path ~ ('^' || OLD.id::text || '/' || v_kind || '-[A-Za-z0-9._-]+$')
          AND EXISTS (SELECT 1 FROM storage.objects o WHERE o.bucket_id = 'proof-photos' AND o.name = v_path)) IS NOT TRUE THEN
        RAISE EXCEPTION 'proof_photo_not_uploaded'
          USING ERRCODE = '23514',
                HINT = 'That photo did not finish uploading. Try adding it again.';
      END IF;
    END LOOP;
  END LOOP;

  RETURN NEW;
END;
$fn$;

DROP TRIGGER IF EXISTS trg_jobs_proof_paths_uploaded ON public.jobs;
CREATE TRIGGER trg_jobs_proof_paths_uploaded
  BEFORE UPDATE OF proof_before_urls, proof_after_urls ON public.jobs
  FOR EACH ROW EXECUTE FUNCTION public.enforce_jobs_proof_paths_uploaded();
