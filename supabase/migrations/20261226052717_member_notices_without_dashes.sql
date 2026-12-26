-- MSG-11 (audit 12-25): notices members read still had em dashes in the title or the words ("Offer expired — job
-- reopened", "Job cancelled — you'll be compensated"). The owner's wording rule is none, and plain words.
--
-- FIX: each named string literal is reworded in place in the function Postgres has (the 20261217110440 mechanism:
-- pg_get_functiondef + regexp_replace). WORDS ONLY: no logic, argument, grant, type, link or money figure changes.
-- The two title readers that match word for word (jobs_notice_email_type, sms_kind_for) change with their senders.
-- Two more word changes ride along:
--   * the crew's unpaid offer notice is "Crew offer expired: payment needed", its own title, because the single-Helpr
--     one is emailed by the back-out email (20261226052718) and the crew one by its notice (20261226052720);
--   * the third reliability strike says how to answer if it is wrong, like the fourth already did (MSG-13).
-- Notices already written keep their old words; the app and noticeEs.ts still read both.
--
-- MONEY: none (words in poster_cancel_job, settle_one_off_jobs_for_banned_account and block_user_and_settle).
-- AUTHZ: none (CREATE OR REPLACE keeps the owner and the grants).
-- REPLAY-SAFE: a replay finds the new words and writes nothing; words that are neither old nor new stop the deploy.
-- Proof: src/test/pglite/auditMessages1225.pglite.mjs. Guard: src/test/memberMessagesNoDash.test.ts.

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
      (10, 'expire_unanswered_offers',
           $p$CASE WHEN v_cjob\.payment_status = 'failed'
             THEN 'Offer expired — payment needed'$p$,
           $q$CASE WHEN v_cjob.payment_status = 'failed'
             THEN 'Crew offer expired: payment needed'$q$, 'g'),
      (20, 'expire_unanswered_offers',
           $p$'Offer expired — payment needed'$p$,
           $q$'Offer expired: payment needed'$q$, 'g'),
      (30, 'expire_unanswered_offers',
           $p$'Offer expired — job reopened'$p$,
           $q$'Offer expired: job reopened'$q$, 'g'),
      (40, 'expire_unanswered_offers',
           $p$'Offer expired — spot reopened'$p$,
           $q$'Offer expired: spot reopened'$q$, 'g'),
      (50, 'poster_cancel_job',
           $p$'Job cancelled — you''ll be compensated'$p$,
           $q$'Job cancelled: you''re paid for your time'$q$, 'g'),
      (60, 'settle_one_off_jobs_for_banned_account',
           $p$'Job cancelled — you''ll be compensated'$p$,
           $q$'Job cancelled: you''re paid for your time'$q$, 'g'),
      (70, 'jobs_notice_email_type',
           $p$'Job cancelled — you''ll be compensated'$p$,
           $q$'Job cancelled: you''re paid for your time'$q$, 'g'),
      (80, 'sms_kind_for',
           $p$'Job cancelled — you''ll be compensated'$p$,
           $q$'Job cancelled: you''re paid for your time'$q$, 'g'),
      (90, 'message_violation_ladder',
           $p$'Warning — keep it on Helpr'$p$,
           $q$'Warning: keep it on Helpr'$q$, 'g'),
      (100, 'message_violation_ladder',
           $p$Third blocked message — your account$p$,
           $q$Third blocked message. Your account$q$, 'g'),
      (110, 'apply_cancellation_violation_consequence',
           $p$Third cancellation after a Helpr committed — your account$p$,
           $q$Third cancellation after a Helpr committed. Your account$q$, 'g'),
      (120, 'block_user_and_settle',
           $p$Third cancellation after a Helpr committed — your account$p$,
           $q$Third cancellation after a Helpr committed. Your account$q$, 'g'),
      (130, 'block_user_and_settle',
           $p$'" — their spot is open to everyone again\.'$p$,
           $q$'". Their spot is open to everyone again.'$q$, 'g'),
      (140, 'apply_job_denial_consequence',
           $p$One more — backing out of a job you accepted — and your account is suspended for 7 days\.$p$,
           $q$If you back out of one more job you accepted, your account is suspended for 7 days.$q$, 'g'),
      (150, 'apply_job_denial_consequence',
           $p$Third reliability strike — your account is suspended for 7 days\. A fourth strike restricts your account again while an admin decides whether to ban it permanently\.$p$,
           $q$Third reliability strike. Your account is suspended for 7 days. A fourth strike restricts your account again while an admin decides whether to ban it permanently. If you think this is wrong, email admin@louisianahelpr.com.$q$, 'g'),
      (160, 'apply_job_denial_consequence',
           $p$Fourth reliability strike — your account$p$,
           $q$Fourth reliability strike. Your account$q$, 'g'),
      (170, 'notify_poster_on_status_change',
           $p$' — check the work before approving\. '$p$,
           $q$'. Check the work before approving. '$q$, 'g'),
      (180, 'open_dispute_as',
           $p$Describe what happened — our team decides this from your words\.$p$,
           $q$Describe what happened. Our team decides this from your words.$q$, 'g'),
      (190, 'open_dispute_as',
           $p$our team will decide it — add your side\.$p$,
           $q$our team will decide it. Add your side.$q$, 'g'),
      (200, 'open_dispute_as',
           $p$Our team will decide the payment — add your side\.$p$,
           $q$Our team will decide the payment. Add your side.$q$, 'g'),
      (210, 'open_dispute_as',
           $p$ on hold while it is reviewed — add your side so$p$,
           $q$ on hold while it is reviewed. Add your side so$q$, 'g'),
      (220, 'rpc_escalate_dispute',
           $p$Our team will decide it — the payment stays on hold until then\.$p$,
           $q$Our team will decide it. The payment stays on hold until then.$q$, 'g'),
      (230, 'series_release_dates',
           $p$'A date opened up — pick it up'$p$,
           $q$'A date opened up: pick it up'$q$, 'g'),
      (240, 'helper_cancel_booking',
           $p$The scheduled start has passed — contact the person$p$,
           $q$The scheduled start has passed. Contact the person$q$, 'g'),
      (250, 'apply_to_job',
           $p$Too many applications — try again in a minute$p$,
           $q$Too many applications. Try again in a minute$q$, 'g'),
      (260, 'apply_to_job',
           $p$Hourly application limit reached — try again later$p$,
           $q$Hourly application limit reached. Try again later$q$, 'g'),
      (270, 'apply_to_job',
           $p$Daily application limit reached — try again tomorrow$p$,
           $q$Daily application limit reached. Try again tomorrow$q$, 'g'),
      (280, 'search_profiles_by_name',
           $p$Too many searches — try again in a minute$p$,
           $q$Too many searches. Try again in a minute$q$, 'g'),
      (290, 'search_profiles_by_name',
           $p$Daily search limit reached — try again tomorrow$p$,
           $q$Daily search limit reached. Try again tomorrow$q$, 'g')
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
      RAISE WARNING 'member notice words %: public.% does not exist, skipped', r.ord, r.fn;
    ELSIF NOT v_done THEN
      -- Fail closed: a pattern that no longer matches means the function moved, and a silent skip would ship half.
      RAISE EXCEPTION 'member notice words %: the text to change is not in public.%', r.ord, r.fn;
    END IF;
  END LOOP;
END
$migrate$;
