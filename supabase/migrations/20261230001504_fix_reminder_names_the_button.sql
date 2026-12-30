-- MNO-13 (messages audit 12-27): the "Fix still owed" and "Your fix is due soon" reminders said "Tap Mark fixed", but the
-- button on that step is "Mark fix done" (RevisionStep.tsx, hiredHelprFace.ts). "Mark fixed" is the Helpr Guarantee's
-- button, so the "Today is your fix day" and "Your fix is overdue" lines keep it.
--
-- PATCHED IN PLACE (the live text was read on 2026-12-29: the old words are there once). The words must be found or be
-- changed already; anything else stops the migration. Replay-safe. MONEY: none. AUTHZ: none (grants are untouched).
-- Proof: src/test/pglite/jobsDeadlineReminders.pglite.mjs. Guard: src/test/everyNoticeHasSpanish.test.ts.

DO $migrate$
DECLARE
  r     record;
  v_oid oid;
  v_def text;
BEGIN
  FOR r IN
    SELECT * FROM (VALUES
      (10, 'sweep_jobs_needs_you_reminders',
           $old$Tap Mark fixed by %s, or our team steps in and decides your pay.$old$,
           $new$Tap Mark fix done by %s, or our team steps in and decides your pay.$new$)
    ) AS t(ord, fn, old_text, new_text)
    ORDER BY ord
  LOOP
    SELECT p.oid INTO v_oid
      FROM pg_proc p JOIN pg_namespace ns ON ns.oid = p.pronamespace
     WHERE ns.nspname = 'public' AND p.proname = r.fn;
    IF v_oid IS NULL THEN
      RAISE WARNING 'fix reminder %: public.% does not exist, skipped', r.ord, r.fn;
      CONTINUE;
    END IF;
    v_def := pg_get_functiondef(v_oid);
    CONTINUE WHEN position(r.new_text in v_def) > 0; -- a replay
    IF position(r.old_text in v_def) = 0 THEN
      RAISE EXCEPTION 'fix reminder %: the text to change is not in public.%', r.ord, r.fn;
    END IF;
    EXECUTE replace(v_def, r.old_text, r.new_text);
  END LOOP;
END
$migrate$;
