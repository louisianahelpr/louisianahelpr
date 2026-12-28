-- A setting nobody set reads as NULL, and NULL turned a refusal into "don't know" (jobs review 2026-12-28).
--
-- enforce_dispute_opener_column_whitelist: whoever filed a dispute could write the Helpr's archived answer
-- (disputes.helper_response, shown to admins as "Helpr's answer") with a direct update. The rule refuses unless
-- open_dispute_as raised app.dispute_archive_rpc, and NOT (NULL AND ...) is NULL, so the refusal never fired. It did once
-- the flag had been raised and dropped in that connection (then it reads ''), which is why nobody saw it.
--
-- IS NOT DISTINCT FROM never answers NULL: unset is simply "not raised". Nothing else in the function changes; it is
-- rewritten from its live text. The class is guarded by src/test/unsetSettingNeverOpensADoor.test.ts, which reads every
-- current_setting(..., true) comparison in the newest definition of every public function; this was the only real one.
--
-- REPLAY-SAFE: a replay finds its own text. MONEY: none. AUTHZ: tighter only; grants kept.
-- Proof: src/test/pglite/unsetSettingNeverOpensADoor.pglite.mjs.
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
      (1, 'enforce_dispute_opener_column_whitelist',
           $p$AND NOT \(current_setting\('app\.dispute_archive_rpc', true\) = '1'$p$,
           $q$AND NOT (current_setting('app.dispute_archive_rpc', true) IS NOT DISTINCT FROM '1'$q$, '')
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
      RAISE WARNING 'unset setting %: public.% does not exist, skipped', r.ord, r.fn;
    ELSIF NOT v_done THEN
      -- Fail closed: a pattern that no longer matches means the function moved, and a silent skip would ship half.
      RAISE EXCEPTION 'unset setting %: the text to change is not in public.%', r.ord, r.fn;
    END IF;
  END LOOP;
END
$migrate$;
