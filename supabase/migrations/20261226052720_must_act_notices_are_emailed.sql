-- MSG-04, MSG-05 and MSG-13 (audit 12-25): notices that ask for something, or say how a dispute or a suspension went,
-- reached only the bell and push. 12 of 287 members have a device that can get a push, so most never heard.
--
-- FIX: jobs_notice_email_type (the one list trg_email_jobs_notice reads) names them too. Nothing new sends: the same
-- trigger posts the notice to send-notification-email, which reads the member's switch for that type and the email
-- master switch, skips suppressed addresses, and refuses test, seed and deleted accounts. One notice row is one email.
-- MSG-06: the paid cancel notice follows "Changes to my jobs", as the email it replaces did (20261226052718).
-- MON-05: 'Payout sent' is emailed, because a crew member paid early no longer gets the second notice that was
-- (20261226052723).
--
-- 'Dispute decided' is emailed only when nothing else will say how it went (email_jobs_notice, at the end of this file).
--
-- MONEY: none. AUTHZ: none (same signature and grants). REPLAY-SAFE: a replay finds its own text.
-- Proof: src/test/pglite/auditMessages1225.pglite.mjs. Guard: src/test/mustActNoticesAreEmailed.test.ts (every
-- failure, dispute-outcome and suspension title a sender writes is emailed or on a reasoned list).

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
      (10, 'jobs_notice_email_type',
           $p$    WHEN p_type IN \('payment', 'job_updates'\) AND p_title IN \('Job cancelled', 'Job cancelled: you''re paid for your time'\) THEN p_type
$p$,
           $q$    -- CHANGED 20261226052720 (MSG-06): this is the one cancel email now ("Don't go."), so both follow Changes to my jobs.
    WHEN p_type IN ('payment', 'job_updates') AND p_title IN ('Job cancelled', 'Job cancelled: you''re paid for your time') THEN 'job_updates'
$q$, 'g'),
      (20, 'jobs_notice_email_type',
           $p$    ELSE NULL
  END;
$p$,
           $q$    -- CHANGED 20261226052720 (MSG-04): a payment that failed, a card to confirm or a payout that is stuck. Each asks the
    -- member to act (or not to head out), on the switch its own type already follows. Two are
    -- not here: "We couldn't send your payout" (_payoutFailedNotice.ts emails it itself) and "Payout account required"
    -- (written every day; payout-setup-reminders already emails the same ask on its own schedule).
    WHEN p_type IN ('payment', 'warning') AND p_title IN ('Payment failed', 'Your bank payment failed') THEN p_type
    WHEN p_type = 'payment' AND p_title IN ('Bank payment failed, job cancelled', 'A refund didn''t go through',
      'Your automatic tip didn''t go through') THEN p_type
    WHEN p_type = 'warning' AND p_title IN ('Payout account needs attention', 'Your payout didn''t go through',
      'Your payout wasn''t approved') THEN p_type
    WHEN p_type = 'financial_alerts' AND p_title IN ('Your card hold didn''t go through', 'Your payment didn''t go through',
      'Confirm your card', 'Confirm your card to keep your job listed') THEN p_type
    WHEN p_type = 'job_updates' AND p_title IN ('Job payment failed', 'We couldn''t charge for your next visit',
      'Tap to pay for your next visit', 'Your next visit isn''t booked', 'Your next visit isn''t booked yet',
      'Your visit payment couldn''t be refunded', 'Your visit charge couldn''t be refunded', 'Booking didn''t go through',
      'Your booking didn''t go through', 'Crew offer expired: payment needed') THEN 'job_updates'
    -- CHANGED 20261226052720 (MON-05): a member paid before the rest of the crew is told once, by this notice.
    WHEN p_type = 'financial_alerts' AND p_title = 'Payout sent' THEN p_type
    -- CHANGED 20261226052720 (MSG-05): how a dispute was decided and what moved. A card refund to the poster is its own
    -- notice and email (_shared/refundNotice.ts), under another title.
    WHEN p_type IN ('payment', 'info', 'warning') AND (p_title IN ('Dispute decided', 'Our team will decide this dispute')
      OR p_title LIKE 'Dispute resolved%' OR p_title LIKE 'Dispute settled%' OR p_title LIKE 'Dispute closed%'
      OR p_title LIKE 'Settled as agreed%')
      THEN CASE WHEN p_type = 'payment' THEN 'payment' ELSE 'job_updates' END
    -- CHANGED 20261226052720 (MSG-13): an account suspended or restricted by the strike rules, under Account and safety
    -- alerts. report_helper_no_show's title leads with a sign.
    WHEN p_type IN ('warning', 'system_alert') AND (p_title LIKE 'Account suspended for % days'
      OR p_title LIKE '%Account restricted for % days') THEN p_type
    ELSE NULL
  END;
$q$, 'g')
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
      RAISE WARNING 'must-act email list %: public.% does not exist, skipped', r.ord, r.fn;
    ELSIF NOT v_done THEN
      -- Fail closed: a pattern that no longer matches means the function moved, and a silent skip would ship half.
      RAISE EXCEPTION 'must-act email list %: the text to change is not in public.%', r.ord, r.fn;
    END IF;
  END LOOP;
END
$migrate$;

-- MSG-05: one email per dispute outcome. Admin decides a one-Helpr dispute and settles it in the same tap, and
-- execute-dispute-split then tells each side what moved, so "Dispute decided" beside it was a second email seconds later.
-- It is still emailed for a crew (the payout run settles it a day later and only pays) and for a job in any other payment
-- state: a settlement starts only from escrow or payout_pending (EXECUTABLE_PAYMENT_STATES), so nothing else will tell
-- them. A job that cannot be read is emailed.
-- The bell and the push are unchanged. Restated from 20261108214605 with that one test added.
CREATE OR REPLACE FUNCTION public.email_jobs_notice()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $fn$
BEGIN
  IF NEW.title = 'Dispute decided' AND EXISTS (
       SELECT 1 FROM public.jobs j
        WHERE j.id = NEW.job_id
          AND j.is_group_job IS NOT TRUE
          AND j.payment_status IN ('escrow', 'payout_pending')) THEN
    RETURN NULL;
  END IF;
  PERFORM public.send_notice_email(NEW.user_id, NEW.title, NEW.message, public.jobs_notice_email_type(NEW.type, NEW.title),
                                   NEW.link, NEW.job_id);
  RETURN NULL;
END;
$fn$;
REVOKE ALL ON FUNCTION public.email_jobs_notice() FROM PUBLIC, anon, authenticated;
