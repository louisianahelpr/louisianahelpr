-- JWO-23 (second review): when an admin changes a crew decision, the case is opened again as a new dispute, and what was
-- said about the member stayed on the old one. The admin's card then found nobody reported and picked Pay for the very
-- member the report was about, and that member lost what they had written.
--
-- Now crew_dispute_sides follows the case: the poster's words, and each member's own side, with the time they wrote it.
--
-- Changed in place; a replay changes nothing. MONEY: none (an admin still chooses every share). AUTHZ: none (grants kept;
-- the function stays admin only, and the new rows are read by the same people as the old).
-- Proof: src/test/pglite/crewReportsAreFair.pglite.mjs. Guard: src/test/crewReportsAreFair.test.tsx.
DO $migrate$
DECLARE
  r        record;
  v_oid    oid;
  v_def    text;
  v_new    text;
  v_any    boolean;
  v_done   boolean;
BEGIN
  FOR r IN
    SELECT * FROM (VALUES
      (1, 'rpc_supersede_dispute_decision',
           $p$  RETURNING id INTO _new_id;$p$,
           $q$  RETURNING id INTO _new_id;

  -- ADDED 20261228175206 (JWO-23): a crew's words follow the case, so the card still knows who the report is about.
  INSERT INTO public.crew_dispute_sides (dispute_id, job_id, helper_id, report_words, answer, answered_at, created_at)
  SELECT _new_id, s.job_id, s.helper_id, s.report_words, s.answer, s.answered_at, s.created_at
    FROM public.crew_dispute_sides s
   WHERE s.dispute_id = _d.id;$q$, '')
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
      RAISE WARNING 'crew words %: public.% does not exist, skipped', r.ord, r.fn;
    ELSIF NOT v_done THEN
      -- Fail closed: a pattern that no longer matches means the function moved, and a silent skip would ship half.
      RAISE EXCEPTION 'crew words %: the text to change is not in public.%', r.ord, r.fn;
    END IF;
  END LOOP;
END
$migrate$;
