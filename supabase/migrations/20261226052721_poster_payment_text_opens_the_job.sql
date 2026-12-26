-- MSG-10 (audit 12-25): a poster texted about a failed payment was sent to their Earnings page.
--
-- BROKEN: sms_kind_for filed the poster's 'Payment failed' and 'Your bank payment failed' as money_problem, the kind a
-- Helpr's payout problem has, and smsLinkPath opens /profile?tab=earnings for every money_problem.
-- FIX: a kind of its own, payment_problem ("Your job payment didn't go through.", opens the job, which has the pay
-- button; words and link in _shared/smsPolicy.ts). It keeps money_problem's switch (Money texts) and its place outside
-- the daily cap. No text has been sent as money_problem yet, so no stored row changes meaning.
--
-- MONEY: none. AUTHZ: none. REPLAY-SAFE: a replay finds its own text.
-- Proof: src/test/pglite/auditMessages1225.pglite.mjs. Guard: src/test/auditMessages1225.test.ts.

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
      (10, 'sms_kind_for',
           $p$                                            'Payment failed', 'Your bank payment failed', 'Job payment failed'\)
      THEN 'money_problem'
$p$,
           $q$                                            'Job payment failed')
      THEN 'money_problem'
$q$, 'g'),
      (20, 'sms_kind_for',
           $p$    WHEN p_type = 'payment' AND p_title IN \('Payment failed', 'Your bank payment failed'\) THEN 'money_problem'
$p$,
           $q$    -- CHANGED 20261226052721 (MSG-10): the poster's own payment is its own kind, so the text opens the job to pay for.
    WHEN p_type IN ('payment', 'warning') AND p_title IN ('Payment failed', 'Your bank payment failed') THEN 'payment_problem'
$q$, 'g'),
      (30, 'sms_category_of',
           $p$WHEN p_kind = 'money_problem' THEN 'money'$p$,
           $q$WHEN p_kind IN ('money_problem', 'payment_problem') THEN 'money'$q$, 'g'),
      (40, 'sms_claim_due',
           $p$r\.kind <> 'money_problem'$p$,
           $q$r.kind NOT IN ('money_problem', 'payment_problem')$q$, 'g')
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
         AND p.prokind IN ('f', 'p')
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
      RAISE WARNING 'payment text kind %: public.% does not exist, skipped', r.ord, r.fn;
    ELSIF NOT v_done THEN
      -- Fail closed: a pattern that no longer matches means the function moved, and a silent skip would ship half.
      RAISE EXCEPTION 'payment text kind %: the text to change is not in public.%', r.ord, r.fn;
    END IF;
  END LOOP;
END
$migrate$;
