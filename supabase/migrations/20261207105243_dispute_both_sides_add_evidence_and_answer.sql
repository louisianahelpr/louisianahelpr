-- Fix queue 12-03, packet Q1-11, finding JOB-456: the side that did not file a dispute can add photos, and a poster
-- who did not file can add their side in words.
--
-- Before this, rpc_add_dispute_evidence (newest body 20260915071502, section 7) took photos only on a dispute an admin
-- re-opened, and the opener-only UPDATE policy left the other side with nothing. The timeline, the card chips and the
-- open_dispute_as notices all told that side to "add your side and photos", and nothing on either card did it. When a
-- Helpr filed, the poster whose money is held had no way to give their side to our team at all.
--
--   1. disputes.poster_answer / poster_answered_at: the poster's own words on a dispute they did not file. Server-owned
--      (trg_dispute_poster_answer_server_owned): a direct client write can't set or change them, so the filer can't
--      write the other side's words through the opener UPDATE policy. The Helpr's words on a poster-filed dispute stay
--      in jobs.dispute_helper_response, unchanged.
--   2. rpc_add_dispute_evidence, restated from 20260915071502 with ONE change: any party to the job (the poster, the
--      hired Helpr, or a member of a crew's roster, group_job_helpers) may append photos to any OPEN dispute on it. The
--      re-opened-only branch is dropped. Kept as they were: dispute_evidence_url_ok on every URL (the caller's own
--      upload for this job), 1-10 per call, 50 in all, set-like append, the jobs.dispute_evidence_urls mirror, and the
--      jobs -> disputes lock order. Nothing is ever removed (trg_dispute_evidence_append_only still holds for parties).
--   3. rpc_answer_dispute(_job_id, _text): the poster writes or rewrites their side while the job's dispute is open and
--      they did not file it. 1-1000 characters after trimming.
--
-- PGlite proof: src/test/pglite/disputeBothSidesAddEvidence.pglite.mjs (applied 3x; NEW_MIGRATION=skip is RED).

-- ── 1. The poster's answer, server-owned ─────────────────────────────────────
ALTER TABLE public.disputes ADD COLUMN IF NOT EXISTS poster_answer text;
ALTER TABLE public.disputes ADD COLUMN IF NOT EXISTS poster_answered_at timestamptz;

DO $do$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'disputes_poster_answer_length') THEN
    ALTER TABLE public.disputes
      ADD CONSTRAINT disputes_poster_answer_length
      CHECK (poster_answer IS NULL OR char_length(poster_answer) BETWEEN 1 AND 1000);
  END IF;
END
$do$;

-- NOT SECURITY DEFINER, like enforce_dispute_agreement_columns_server_owned: current_user is the caller's role, so a
-- definer RPC (postgres) and the service key pass and only a direct client write (authenticated / anon) is judged.
CREATE OR REPLACE FUNCTION public.enforce_dispute_poster_answer_server_owned()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $fn$
BEGIN
  IF current_user::text NOT IN ('authenticated', 'anon') THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.poster_answer IS NOT NULL OR NEW.poster_answered_at IS NOT NULL THEN
      RAISE EXCEPTION 'dispute_poster_answer_server_owned' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.poster_answer IS DISTINCT FROM OLD.poster_answer
     OR NEW.poster_answered_at IS DISTINCT FROM OLD.poster_answered_at THEN
    RAISE EXCEPTION 'dispute_poster_answer_server_owned' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$fn$;
REVOKE ALL ON FUNCTION public.enforce_dispute_poster_answer_server_owned() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_dispute_poster_answer_server_owned ON public.disputes;
CREATE TRIGGER trg_dispute_poster_answer_server_owned
  BEFORE INSERT OR UPDATE ON public.disputes
  FOR EACH ROW EXECUTE FUNCTION public.enforce_dispute_poster_answer_server_owned();

-- ── 2. rpc_add_dispute_evidence: either side, on any open dispute ───────────
CREATE OR REPLACE FUNCTION public.rpc_add_dispute_evidence(_dispute_id uuid, _evidence_urls text[])
 RETURNS text[]
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  _uid uuid := auth.uid();
  _d record;
  _customer uuid;
  _helper uuid;
  _is_group boolean;
  _on_crew boolean := false;
  _url text;
  _merged text[];
  _job_id_lookup uuid;
BEGIN
  IF _uid IS NULL THEN
    RAISE EXCEPTION 'not authenticated' USING ERRCODE = '42501';
  END IF;
  IF _evidence_urls IS NULL OR cardinality(_evidence_urls) = 0 OR cardinality(_evidence_urls) > 10 THEN
    RAISE EXCEPTION 'dispute_evidence_empty'
      USING HINT = 'Attach between one and ten photos.';
  END IF;

  -- Lock order jobs -> disputes, like every other dispute RPC.
  SELECT job_id INTO _job_id_lookup FROM public.disputes WHERE id = _dispute_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'dispute not found';
  END IF;

  SELECT customer_id, helper_id, is_group_job INTO _customer, _helper, _is_group
    FROM public.jobs WHERE id = _job_id_lookup FOR UPDATE;

  SELECT id, job_id, opener_id, status, reason, evidence_urls INTO _d
    FROM public.disputes WHERE id = _dispute_id FOR UPDATE;

  -- A crew has no lead (Q407): jobs.helper_id is NULL on every group job, so the Helpr side of a crew is its roster,
  -- as in open_dispute_as. NULL-safe: IS DISTINCT FROM, never <> on a NULL helper.
  _on_crew := _is_group IS TRUE AND EXISTS (
    SELECT 1 FROM public.group_job_helpers g WHERE g.job_id = _d.job_id AND g.helper_id = _uid);
  IF _uid IS DISTINCT FROM _customer
     AND (_helper IS NULL OR _uid IS DISTINCT FROM _helper)
     AND NOT _on_crew THEN
    RAISE EXCEPTION 'not authorized for this job' USING ERRCODE = '42501';
  END IF;

  -- JOB-456: either side, while the dispute is open. Who filed it no longer matters.
  IF _d.status IS DISTINCT FROM 'open' THEN
    RAISE EXCEPTION 'dispute_evidence_not_allowed'
      USING HINT = 'Photos can be added only while the dispute is open.';
  END IF;

  -- One validator for every evidence writer (dispute_evidence_url_ok): the caller's own upload for this job.
  FOREACH _url IN ARRAY _evidence_urls LOOP
    IF NOT public.dispute_evidence_url_ok(_url, _uid, _d.job_id) THEN
      RAISE EXCEPTION 'dispute_evidence_invalid_url'
        USING HINT = 'Only photos you uploaded to this dispute can be attached.';
    END IF;
  END LOOP;

  -- A cap on the dispute's evidence as a whole, not only per call: ten at a time, fifty in all.
  IF (SELECT count(DISTINCT u) FROM unnest(COALESCE(_d.evidence_urls, '{}'::text[]) || _evidence_urls) AS t(u)) > 50 THEN
    RAISE EXCEPTION 'dispute_evidence_limit'
      USING HINT = 'This dispute already holds as much evidence as it can take.';
  END IF;

  UPDATE public.disputes
     SET evidence_urls = (
           SELECT COALESCE(array_agg(u ORDER BY ord), '{}'::text[])
             FROM (SELECT u, min(ord) AS ord
                     FROM unnest(COALESCE(evidence_urls, '{}'::text[]) || _evidence_urls) WITH ORDINALITY AS t(u, ord)
                    GROUP BY u) x)
   WHERE id = _d.id
  RETURNING evidence_urls INTO _merged;

  UPDATE public.jobs
     SET dispute_evidence_urls = (
           SELECT COALESCE(array_agg(u ORDER BY ord), '{}'::text[])
             FROM (SELECT u, min(ord) AS ord
                     FROM unnest(COALESCE(dispute_evidence_urls, '{}'::text[]) || _evidence_urls) WITH ORDINALITY AS t(u, ord)
                    GROUP BY u) x)
   WHERE id = _d.job_id;

  RETURN _merged;
END;
$function$;

REVOKE ALL ON FUNCTION public.rpc_add_dispute_evidence(uuid, text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_add_dispute_evidence(uuid, text[]) TO authenticated;

-- ── 3. rpc_answer_dispute: the poster's side on a dispute they did not file ──
CREATE OR REPLACE FUNCTION public.rpc_answer_dispute(_job_id uuid, _text text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  _uid uuid := auth.uid();
  _customer uuid;
  _d record;
  _answer text := btrim(COALESCE(_text, ''));
BEGIN
  IF _uid IS NULL THEN
    RAISE EXCEPTION 'not authenticated' USING ERRCODE = '42501';
  END IF;
  IF char_length(_answer) = 0 OR char_length(_answer) > 1000 THEN
    RAISE EXCEPTION 'dispute_answer_length'
      USING HINT = 'Write your side in 1000 characters or fewer.';
  END IF;

  -- Lock order jobs -> disputes.
  SELECT customer_id INTO _customer FROM public.jobs WHERE id = _job_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'job not found';
  END IF;
  IF _uid IS DISTINCT FROM _customer THEN
    RAISE EXCEPTION 'not authorized for this job' USING ERRCODE = '42501';
  END IF;

  SELECT id, opener_id INTO _d
    FROM public.disputes
   WHERE job_id = _job_id AND status = 'open'
   ORDER BY created_at DESC
   LIMIT 1
   FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'dispute_answer_not_open'
      USING HINT = 'This dispute is no longer open.';
  END IF;
  -- The filer's words are already the dispute's reason; this box is for the other side.
  IF _d.opener_id IS NOT DISTINCT FROM _uid THEN
    RAISE EXCEPTION 'dispute_answer_own_dispute'
      USING HINT = 'You opened this dispute. Your words are already on it.';
  END IF;

  UPDATE public.disputes
     SET poster_answer = _answer, poster_answered_at = now()
   WHERE id = _d.id;

  RETURN _answer;
END;
$function$;

REVOKE ALL ON FUNCTION public.rpc_answer_dispute(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_answer_dispute(uuid, text) TO authenticated;
