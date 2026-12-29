-- The photos in a report about ONE crew member (JWO-23, 20261228154153). The poster's words went to that member alone, but
-- the photos stayed on the shared dispute: every crew member read their paths, and the member being held to them could not
-- open them (the poster's own folder, which only the poster and admins may open).
--
--   1. crew_dispute_sides.report_photos: the photos sit beside the words, read by the same people (that member, the
--      poster, admins).
--   2. The member may open exactly those files (one more SELECT policy on proof-photos), nobody else on the crew.
--   3. rpc_report_crew_member_problem puts them there, with the same check as before (the poster's own uploads for this
--      job), and so does rpc_add_dispute_evidence when the poster adds more later. Photos a crew member adds to their own
--      side stay on the dispute, as before.
--   4. A case an admin opens again carries them, as it carries the words.
--
-- MONEY: none. No photo is deleted, moved in storage or copied. REPLAY-SAFE.
-- Proof: src/test/pglite/crewReportPhotos.pglite.mjs. Guard: src/test/crewReportPhotosReachThem.test.tsx.

ALTER TABLE public.crew_dispute_sides ADD COLUMN IF NOT EXISTS report_photos text[] NOT NULL DEFAULT '{}'::text[];
COMMENT ON COLUMN public.crew_dispute_sides.report_photos IS
  'The poster''s photos about this member (20261229040221): proof-photos paths, read by the same people as report_words.';

-- Is this file one of the photos in an open or settled report about the person asking?
CREATE OR REPLACE FUNCTION public.crew_report_photo_is_about_me(object_name text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT EXISTS (
    SELECT 1 FROM public.crew_dispute_sides s
     WHERE s.helper_id = auth.uid()
       AND object_name = ANY (s.report_photos)
  );
$function$;
REVOKE ALL ON FUNCTION public.crew_report_photo_is_about_me(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.crew_report_photo_is_about_me(text) TO authenticated, service_role;

DROP POLICY IF EXISTS "A reported crew member can open the photos about them" ON storage.objects;
CREATE POLICY "A reported crew member can open the photos about them" ON storage.objects
  FOR SELECT TO authenticated
  USING (bucket_id = 'proof-photos' AND public.crew_report_photo_is_about_me(name));

DO $migrate$
DECLARE
  r record;
  v_oid oid;
  v_def text;
  v_new text;
  v_any boolean;
  v_done boolean;
BEGIN
  FOR r IN
    SELECT * FROM (VALUES
      (1, 'rpc_report_crew_member_problem',
           $p$  PERFORM set_config\('app\.crew_report_words', v_reason, true\);$p$,
           $q$  -- ADDED 20261229040221: the photos go beside the words, so open_dispute_as never sees them; its check is made here.
  IF EXISTS (SELECT 1 FROM unnest(COALESCE(_evidence_urls, '{}'::text[])) AS e(u)
              WHERE NOT public.dispute_evidence_url_ok(e.u, v_uid, _job_id)) THEN
    RAISE EXCEPTION 'dispute_evidence_invalid_url'
      USING HINT = 'Only photos you uploaded to this dispute can be attached.';
  END IF;
  PERFORM set_config('app.crew_report_words', v_reason, true);$q$, ''),
      (2, 'rpc_report_crew_member_problem',
           $p$s part of this job\.', COALESCE\(_evidence_urls, '\{\}'::text\[\]\)\);$p$,
           $q$s part of this job.', '{}'::text[]); -- CHANGED 20261229040221: the whole crew reads the dispute$q$, ''),
      (3, 'rpc_report_crew_member_problem',
           $p$  RETURN v_dispute;$p$,
           $q$  UPDATE public.crew_dispute_sides s SET report_photos = COALESCE(_evidence_urls, '{}'::text[]) -- ADDED 20261229040221
   WHERE s.dispute_id = v_dispute AND s.helper_id = _member_id;
  RETURN v_dispute;$q$, ''),
      (4, 'rpc_supersede_dispute_decision',
           $p$   WHERE s\.dispute_id = _d\.id;$p$,
           $q$   WHERE s.dispute_id = _d.id;
  UPDATE public.crew_dispute_sides n SET report_photos = s.report_photos -- ADDED 20261229040221: and the photos with them
    FROM public.crew_dispute_sides s
   WHERE n.dispute_id = _new_id AND s.dispute_id = _d.id AND s.helper_id IS NOT DISTINCT FROM n.helper_id
     AND s.report_words IS NOT DISTINCT FROM n.report_words;$q$, ''),
      (5, 'rpc_add_dispute_evidence',
           $p$  -- A cap on the dispute's evidence as a whole, not only per call: ten at a time, fifty in all\.$p$,
           $q$  -- ADDED 20261229040221: a report about one crew member: what the poster adds is about them too, so it goes beside the
  -- words, where only that member, the poster and our team read it. The answer is what the poster's screen shows.
  IF _uid IS NOT DISTINCT FROM _customer AND EXISTS (
       SELECT 1 FROM public.crew_dispute_sides s WHERE s.dispute_id = _d.id AND s.report_words IS NOT NULL) THEN
    IF (SELECT count(DISTINCT u) FROM public.crew_dispute_sides s, unnest(s.report_photos || COALESCE(_d.evidence_urls, '{}'::text[]) || _evidence_urls) AS t(u)
         WHERE s.dispute_id = _d.id AND s.report_words IS NOT NULL) > 50 THEN
      RAISE EXCEPTION 'dispute_evidence_limit'
        USING HINT = 'This dispute already holds as much evidence as it can take.';
    END IF;
    UPDATE public.crew_dispute_sides s
       SET report_photos = (SELECT array_agg(u ORDER BY ord) FROM (
             SELECT u, min(ord) AS ord FROM unnest(s.report_photos || _evidence_urls) WITH ORDINALITY AS t(u, ord) GROUP BY u) x)
     WHERE s.dispute_id = _d.id AND s.report_words IS NOT NULL
    RETURNING COALESCE(_d.evidence_urls, '{}'::text[]) || s.report_photos INTO _merged;
    RETURN _merged;
  END IF;

  -- A cap on the dispute's evidence as a whole, not only per call: ten at a time, fifty in all.$q$, '')
    ) AS t(ord, fn, pat, rep, flags)
    ORDER BY ord
  LOOP
    v_any := false;
    v_done := false;
    FOR v_oid IN
      SELECT p.oid
        FROM pg_proc p
        JOIN pg_namespace n ON n.oid = p.pronamespace
       WHERE n.nspname = 'public'
         AND p.proname = r.fn
         AND p.prokind = 'f'
    LOOP
      v_any := true;
      v_def := pg_get_functiondef(v_oid);
      -- Already in (a replay): the new text is there, so nothing is written twice.
      IF position(r.rep in v_def) > 0 THEN
        v_done := true;
        CONTINUE;
      END IF;
      v_new := regexp_replace(v_def, r.pat, r.rep, r.flags);
      IF v_new IS DISTINCT FROM v_def THEN
        EXECUTE v_new;
        v_done := true;
      END IF;
    END LOOP;

    IF NOT v_any THEN
      RAISE WARNING 'crew report photos %: public.% does not exist, skipped', r.ord, r.fn;
    ELSIF NOT v_done THEN
      -- Fail closed: a pattern that no longer matches means the function moved, and a silent skip would ship half.
      RAISE EXCEPTION 'crew report photos %: the text to change is not in public.%', r.ord, r.fn;
    END IF;
  END LOOP;
END
$migrate$;

-- Reports already filed: the poster's own photos move beside the words. (None on production when this was written.)
UPDATE public.crew_dispute_sides s
   SET report_photos = ARRAY(SELECT u FROM unnest(d.evidence_urls) WITH ORDINALITY AS t(u, ord)
                              WHERE u LIKE d.opener_id::text || '/disputes/%' ORDER BY ord)
  FROM public.disputes d
 WHERE d.id = s.dispute_id AND s.report_words IS NOT NULL AND s.report_photos = '{}'::text[]
   AND EXISTS (SELECT 1 FROM unnest(d.evidence_urls) AS t(u) WHERE u LIKE d.opener_id::text || '/disputes/%');
UPDATE public.disputes d
   SET evidence_urls = ARRAY(SELECT u FROM unnest(d.evidence_urls) WITH ORDINALITY AS t(u, ord) WHERE u <> ALL (s.report_photos) ORDER BY ord)
  FROM public.crew_dispute_sides s
 WHERE s.dispute_id = d.id AND s.report_words IS NOT NULL AND d.evidence_urls && s.report_photos;
UPDATE public.jobs j
   SET dispute_evidence_urls = ARRAY(SELECT u FROM unnest(j.dispute_evidence_urls) WITH ORDINALITY AS t(u, ord) WHERE u <> ALL (s.report_photos) ORDER BY ord)
  FROM public.crew_dispute_sides s
 WHERE s.job_id = j.id AND s.report_words IS NOT NULL AND j.dispute_evidence_urls && s.report_photos;
