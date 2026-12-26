-- MON-05 (audit 12-25): a crew member paid before the last one was told twice that the same pay was on its way.
--
-- BROKEN: process-scheduled-payouts tells each member paid before the last "Payout sent". When the last member is paid
-- the job flips to released and notify_on_payment_escrowed wrote "Payout released: Your $X pay ... is on its way" to
-- EVERY roster member, without checking when they were paid, or that they were paid at all (a member whose share a
-- dispute refunded stays on the roster and would have been promised money).
-- FIX: that loop tells only a member with a live payout_transfers row and no payout notice for this job since that
-- transfer's row was made. The last member, paid by the run that flips the job, still hears it here. A member whose
-- "Payout sent" could not be written still hears it here too.
--
-- MSG-05 (same function): a dispute that pays one Helpr emailed them twice about the same money. The flip to released wrote
-- "Payout released", then the settling function wrote its own notice (the amount, and the link to the decision), and
-- both are emailed. FIX: no "Payout released" for the single Helpr while a dispute settlement holds the job
-- (dispute_settlement_claims, action 'release' or 'split'). Both holders write their own notice after that flip:
-- create-payment admin_release_dispute ("Dispute resolved: payment released") and execute-dispute-split, which reaches
-- 'released' only when the Helpr was paid ("... your share was sent"). transfer.created can make the flip first, under the
-- same claim. A 'refund' claim pays no Helpr, and a 'sweep' claim only queues an ordinary payout, so neither is listed. A
-- holder that dies after the transfer leaves its claim, which pages an admin (check_stale_dispute_settlement_claims).
--
-- MONEY: none moves; words only. AUTHZ: none. REPLAY-SAFE: a replay finds its own text.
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
      (10, 'notify_on_payment_escrowed',
           $p$       WHERE g\.job_id = NEW\.id AND g\.helper_id IS NOT NULL
    LOOP
$p$,
           $q$       WHERE g.job_id = NEW.id AND g.helper_id IS NOT NULL
         -- ADDED 20261226052723 (MON-05): only a member whose own pay was sent, and only if they have not been told.
         AND EXISTS (
           SELECT 1 FROM public.payout_transfers t
            WHERE t.job_id = NEW.id AND t.helper_id = g.helper_id AND t.status IN ('pending', 'paid')
              AND NOT EXISTS (
                SELECT 1 FROM public.notifications n
                 WHERE n.user_id = g.helper_id AND n.job_id = NEW.id
                   AND n.title IN ('Payout sent', 'Payout released')
                   AND n.created_at >= t.created_at))
    LOOP
$q$, 'g'),
      (20, 'notify_on_payment_escrowed',
           $p$OLD\.payment_status IS DISTINCT FROM 'released' AND NEW\.helper_id IS NOT NULL
     AND OLD\.payment_status IS DISTINCT FROM 'chargeback'
     AND OLD\.payment_status IS DISTINCT FROM 'cancelling' THEN$p$,
           $q$OLD.payment_status IS DISTINCT FROM 'released' AND NEW.helper_id IS NOT NULL
     AND OLD.payment_status IS DISTINCT FROM 'chargeback'
     AND OLD.payment_status IS DISTINCT FROM 'cancelling'
     -- ADDED 20261226052723 (MSG-05): a dispute settlement tells this Helpr itself, with the amount and the decision.
     AND NOT EXISTS (
       SELECT 1 FROM public.dispute_settlement_claims c
        WHERE c.job_id = NEW.id AND c.action IN ('release', 'split')) THEN$q$, 'g')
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
      RAISE WARNING 'crew payout notice %: public.% does not exist, skipped', r.ord, r.fn;
    ELSIF NOT v_done THEN
      -- Fail closed: a pattern that no longer matches means the function moved, and a silent skip would ship half.
      RAISE EXCEPTION 'crew payout notice %: the text to change is not in public.%', r.ord, r.fn;
    END IF;
  END LOOP;
END
$migrate$;
