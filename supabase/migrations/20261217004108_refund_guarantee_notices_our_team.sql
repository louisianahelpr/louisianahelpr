-- JOB-458 (audit 12-03): the Jobs refund-request and Helpr Guarantee notices still named the decider
-- three ways. "Your refund request goes to Helpr" reads as the member's own Helpr (the confusion F193
-- fixed elsewhere), and "A real person at Helpr" / "An admin" don't match the house wording "our team".
--
-- rpc_answer_refund_request differs between LIVE and the repo (20261109224952 skipped it for that
-- reason), so this uses the 20261025203540 mechanism: take pg_get_functiondef() (what Postgres has),
-- substitute the named string literal, EXECUTE the result. Only these literals change; no logic,
-- argument, grant or money figure moves. Replay-safe: a missing function or a pattern that no longer
-- matches raises a WARNING and changes nothing.
--
-- Guard: src/test/refundGuaranteeNoticesOurTeam.test.ts

DO $migrate$
DECLARE
  r        record;
  v_oid    oid;
  v_def    text;
  v_new    text;
  v_any    boolean;
  v_hit    boolean;
BEGIN
  FOR r IN
    SELECT * FROM (VALUES
      (10, 'rpc_answer_refund_request',
           $p$Your refund request goes to Helpr$p$,
           $q$Your refund request goes to our team$q$, 'g'),
      (20, 'rpc_answer_refund_request',
           $p$A real person at Helpr will decide\.$p$,
           $q$Our team will decide.$q$, 'g'),
      (30, 'rpc_answer_refund_request',
           $p$or decline it and a real person at Helpr will decide\.$p$,
           $q$or decline it and our team will decide.$q$, 'g'),
      (40, 'refund_agreements_due',
           $p$Your refund is waiting on Helpr$p$,
           $q$Your refund is waiting on our team$q$, 'g'),
      (60, 'guarantee_escalate',
           $p$An admin will look at your photos and note and decide\.$p$,
           $q$Our team will look at your photos and note and decide.$q$, 'g'),
      (70, 'guarantee_escalate',
           $p$An admin will decide\.$p$,
           $q$Our team will decide.$q$, 'g'),
      (80, 'rpc_guarantee_helpr_answer',
           $p$An admin will look at your photos and note and decide\.$p$,
           $q$Our team will look at your photos and note and decide.$q$, 'g'),
      (90, 'rpc_guarantee_poster_answer',
           $p$An admin will decide\.$p$,
           $q$Our team will decide.$q$, 'g')
    ) AS t(ord, fn, pat, rep, flags)
    ORDER BY ord
  LOOP
    v_any := false;
    v_hit := false;

    FOR v_oid IN
      SELECT p.oid
        FROM pg_proc p
        JOIN pg_namespace n ON n.oid = p.pronamespace
       WHERE n.nspname = 'public'
         AND p.proname = r.fn
         AND p.prokind IN ('f', 'p')
    LOOP
      v_any := true;
      v_def := pg_get_functiondef(v_oid);
      v_new := regexp_replace(v_def, r.pat, r.rep, r.flags);
      IF v_new IS DISTINCT FROM v_def THEN
        EXECUTE v_new;
        v_hit := true;
      END IF;
    END LOOP;

    IF NOT v_any THEN
      RAISE WARNING 'our-team notice copy %: public.% does not exist, skipped', r.ord, r.fn;
    ELSIF NOT v_hit THEN
      RAISE WARNING 'our-team notice copy %: pattern did not match in public.%, nothing changed', r.ord, r.fn;
    END IF;
  END LOOP;
END
$migrate$;
