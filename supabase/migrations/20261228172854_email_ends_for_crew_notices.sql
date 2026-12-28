-- JWO-19: the job notices that are emailed from now on (20261228101502) say when their email stops helping.
--
-- email_queue_rule (20261228115053) keeps an email that could not go out, and drops one that has become old news, by its
-- title. "Is Eli R. at the door?" had no place there, so after a stop at our email sender it could arrive 3 days later.
--   the start   "Your crew comes today"
--   3 hours     "Is <name> at the door?"
--   12 hours    "Back on your job today", "Your Helpr is back today", "Your crew is starting", "Your crew job is going ahead"
--               (the last two go out around the start itself, so they can't end with it)
--   24 hours    "<name> finished their part", "Your crew finished": the day the poster has to look at the work
-- The rest keep the 3 or 7 days of their kind (src/test/fixtures/emailTitlesWithoutAnEnd.json).
--
-- Changed in place, a replay changes nothing. MONEY: none. AUTHZ: none (grants kept).
-- Guard: src/test/emailTitlesHaveAnEnd.test.ts. Proof: src/test/pglite/jobDayNoticesOneRule.pglite.mjs.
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
      (1, 'email_queue_rule',
           $p$'Your job expires soon', 'Your crew comes tomorrow',$p$,
           $q$'Your job expires soon', 'Your crew comes today', 'Your crew comes tomorrow',$q$, ''),
      (2, 'email_queue_rule',
           $p$ OR v_title LIKE '% has arrived'$p$,
           $q$ OR v_title LIKE '% has arrived' OR v_title LIKE '%Is % at the door?'$q$, ''),
      (3, 'email_queue_rule',
           $p$'Did you finish today\?', 'Not marked done yet',$p$,
           $q$'Did you finish today?', 'Not marked done yet', 'Back on your job today', 'Your Helpr is back today',
                       'Your crew is starting', 'Your crew job is going ahead',$q$, ''),
      (4, 'email_queue_rule',
           $p$'Job day ended', 'Please review the work',$p$,
           $q$'Job day ended', 'Please review the work', 'Your crew finished',$q$, ''),
      (5, 'email_queue_rule',
           $p$        OR v_title LIKE 'Pick a pickup time by %'$p$,
           $q$        OR v_title LIKE '% finished their part' OR v_title LIKE 'Pick a pickup time by %'$q$, '')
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
      RAISE WARNING 'email ends %: public.% does not exist, skipped', r.ord, r.fn;
    ELSIF NOT v_done THEN
      -- Fail closed: a pattern that no longer matches means the function moved, and a silent skip would ship half.
      RAISE EXCEPTION 'email ends %: the text to change is not in public.%', r.ord, r.fn;
    END IF;
  END LOOP;
END
$migrate$;
