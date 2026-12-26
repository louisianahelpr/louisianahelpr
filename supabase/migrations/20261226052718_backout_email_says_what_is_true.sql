-- MSG-01 and MSG-06 (audit 12-25): the back-out email.
--
-- MSG-01 BROKEN: when an offer ran out, expire_unanswered_offers wrote the right bell notice ("Your payment didn't go
-- through ... pay again", or "too late to hire someone else ... pick a new date"), but the same UPDATE fired
-- record_backout_notice, whose email (and its repeat push) always said "It's open to everyone again."
-- FIX: job_reopen_state(job) answers unpaid / late / open with expire_unanswered_offers' own two rules, and
-- backout_notice_text_now() picks the sentence from it. Used by the email, by its repeats (read again each time) and by
-- the bell notices of decline_job_offer and respond_to_direct_offer, which had the same line. The red banner on the job
-- card reads the same rule in src/lib/backoutBannerText.ts (jobReopenState). backout_notice_text() itself is unchanged, so an open job
-- reads as before.
--
-- MSG-06 BROKEN: poster_cancel_job's own 'Job cancelled' notice is emailed (trg_email_jobs_notice), and its UPDATE also
-- sent the back-out email: two "Job cancelled" emails in the same second. The ban and block settlements did the same
-- whenever the Helpr is paid for their time.
-- FIX: one email, the notice, which now says "Don't go." as well as the pay. The cancel names its job in the
-- transaction setting app.cancel_notice_emailed and record_backout_notice leaves the email out for that job only. The
-- banner row (backout_notices) and its repeats are written as before. A cancel that does not set it keeps its email.
-- The ban settlement's notice with no pay moves from 'warning' (never emailed) to 'job_updates' (emailed), so that
-- Helpr still gets one email.
--
-- MONEY: none (no amount, fee or status is touched; words, one notice type and a transaction setting). AUTHZ: the two new
-- functions are internal, revoked from every client role. REPLAY-SAFE: CREATE OR REPLACE, and rewrites that find their
-- own text on a replay.
-- Proof: src/test/pglite/auditMessages1225.pglite.mjs. Guard: src/test/auditMessages1225.test.ts.

CREATE OR REPLACE FUNCTION public.job_reopen_state(p_job uuid)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $fn$
  SELECT CASE
           WHEN j.payment_status = 'failed' THEN 'unpaid'
           -- accept_application's rule (Q1889): past it, nobody else can be hired for this start.
           WHEN public.job_offer_cutoff(j.date_needed, j.start_time) <= now() + interval '15 minutes' THEN 'late'
           ELSE 'open'
         END
    FROM public.jobs j
   WHERE j.id = p_job;
$fn$;
REVOKE ALL ON FUNCTION public.job_reopen_state(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.job_reopen_state(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.backout_notice_text_now(p_kind text, p_actor text, p_title text, p_visit_date date, p_state text)
RETURNS TABLE (title text, message text)
LANGUAGE sql
STABLE
SET search_path TO 'public'
AS $fn$
  SELECT t.title,
         CASE
           -- One visit of a series: only the "offer that date to someone new" line can be out of date.
           WHEN p_visit_date IS NOT NULL AND p_state = 'late'
             THEN replace(t.message, ' Offer that date to someone new.', ' It''s too late to find someone else for that day.')
           WHEN p_visit_date IS NOT NULL THEN t.message
           -- The same sentences as expire_unanswered_offers' bell notice.
           WHEN p_kind = 'offer_expired' AND p_state = 'unpaid'
             THEN 'Your payment for "' || COALESCE(p_title, 'your job') || '" didn''t go through before the offer ran out, so nobody was hired. Open the job to pay again.'
           WHEN p_kind = 'offer_expired' AND p_state = 'late'
             THEN 'Your Helpr didn''t answer in time for "' || COALESCE(p_title, 'your job') || '", and it''s too late to hire someone else for that time. Pick a new date to keep it.'
           WHEN p_state = 'unpaid'
             THEN replace(t.message, ' It''s open to everyone again.', ' Your payment for it didn''t go through, so nobody can be hired yet. Open the job to pay again.')
           WHEN p_state = 'late'
             THEN replace(t.message, ' It''s open to everyone again.', ' It''s too late to hire someone else for that time. Pick a new date to keep it.')
           ELSE t.message
         END
    FROM public.backout_notice_text(p_kind, p_actor, p_title, p_visit_date) AS t;
$fn$;
REVOKE ALL ON FUNCTION public.backout_notice_text_now(text, text, text, date, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.backout_notice_text_now(text, text, text, date, text) TO service_role;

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
      (10, 'record_backout_notice',
           $p$  SELECT \* INTO v_text FROM public\.backout_notice_text\(v_kind, v_actor_name, OLD\.title, v_visit\);
$p$,
           $q$  -- ADDED 20261226052718 (MSG-01): the words follow the job: pay again, or pick a new date, not always "open to everyone".
  SELECT * INTO v_text FROM public.backout_notice_text_now(v_kind, v_actor_name, OLD.title, v_visit, public.job_reopen_state(OLD.id));
$q$, 'g'),
      (20, 'record_backout_notice',
           $p$  PERFORM public\.send_backout_email\(v_recipient, OLD\.id, v_text\.title, v_text\.message, v_link\);
$p$,
           $q$  -- ADDED 20261226052718 (MSG-06): the cancel that set this emails its own notice, which says "Don't go." and the pay.
  IF v_kind = 'poster_cancelled' AND COALESCE(current_setting('app.cancel_notice_emailed', true), '') = OLD.id::text THEN
    RETURN NULL;
  END IF;
  PERFORM public.send_backout_email(v_recipient, OLD.id, v_text.title, v_text.message, v_link);
$q$, 'g'),
      (30, 'record_backout_notice',
           $p$      PERFORM public\.send_backout_email\(v_member, OLD\.id, v_text\.title, v_text\.message, '/jobs\?job=' \|\| OLD\.id::text\);
$p$,
           $q$      IF COALESCE(current_setting('app.cancel_notice_emailed', true), '') IS DISTINCT FROM OLD.id::text THEN -- MSG-06
        PERFORM public.send_backout_email(v_member, OLD.id, v_text.title, v_text.message, '/jobs?job=' || OLD.id::text);
      END IF;
$q$, 'g'),
      (40, 'sweep_backout_notice_reminders',
           $p$public\.backout_notice_text\(r\.backout_kind, r\.actor_name, r\.title, r\.visit_date\);$p$,
           $q$public.backout_notice_text_now(r.backout_kind, r.actor_name, r.title, r.visit_date, public.job_reopen_state(r.job_id));$q$, 'g'),
      (50, 'decline_job_offer',
           $p$      'Offer declined — job reopened',
      'Your Helpr turned down "' \|\| COALESCE\(v_job_title, 'your job'\)
        \|\| '"\. It''s open to everyone again, so you can pick somebody else\.',
$p$,
           $q$      CASE public.job_reopen_state(v_job_id)
        WHEN 'unpaid' THEN 'Offer declined: payment needed'
        -- Not 'Offer declined' alone: sms_kind_for never texts that title, and this is the decline that matters most.
        WHEN 'late' THEN 'Offer declined: pick a new date'
        ELSE 'Offer declined: job reopened' END,
      'Your Helpr turned down "' || COALESCE(v_job_title, 'your job') || '". '
        || CASE public.job_reopen_state(v_job_id)
             WHEN 'unpaid' THEN 'Your payment for it didn''t go through, so nobody can be hired yet. Open the job to pay again.'
             WHEN 'late' THEN 'It''s too late to hire someone else for that time. Pick a new date to keep it.'
             ELSE 'It''s open to everyone again, so you can pick somebody else.' END,
$q$, 'g'),
      -- A declined direct offer had the same line in the bell, beside an email that already said it was too late.
      (55, 'respond_to_direct_offer',
           $p$           'Your direct offer for "' \|\| title \|\| '" was declined\. The job is open to everyone again\.'
$p$,
           $q$           'Your direct offer for "' || title || '" was declined. '
             || CASE public.job_reopen_state(id)
                  WHEN 'late' THEN 'It''s too late to hire someone else for that time. Pick a new date to keep it.'
                  ELSE 'The job is open to everyone again.' END
$q$, 'g'),
      (60, 'poster_cancel_job',
           $p$  PERFORM set_config\('app\.sanctioned_cancel', 'on', true\);
$p$,
           $q$  PERFORM set_config('app.sanctioned_cancel', 'on', true);
  PERFORM set_config('app.cancel_notice_emailed', v_job.id::text, true); -- MSG-06: the notice below is the one email
$q$, 'g'),
      (70, 'poster_cancel_job',
           $p$was cancelled by the person who posted it\. $p$,
           $q$was cancelled by the person who posted it. Don''t go. $q$, 'g'),
      (80, 'poster_cancel_job',
           $p$before your ID was verified, so there is no payment for it\.'$p$,
           $q$before your ID was verified, so there is no payment for it. Don''t go.'$q$, 'g'),
      -- A crew member who DID confirm is out only because their ID check is outstanding (a frozen account has its own line
      -- above this one), so "before you confirmed your spot" was untrue for them, and it was their only email.
      (85, 'poster_cancel_job',
           $p$          WHEN NOT v_share\.committed THEN
            format\('"%s" was cancelled by the person who posted it before you confirmed your spot,$p$,
           $q$          WHEN NOT v_share.committed AND EXISTS (
                 SELECT 1 FROM public.group_job_helpers g
                  WHERE g.job_id = v_job.id AND g.helper_id = v_share.helper_id AND g.helper_confirmed_at IS NOT NULL) THEN
            format('"%s" was cancelled by the person who posted it before your ID was verified, so there is no payment for it. Don''t go.',
                   COALESCE(v_job.title, 'A job'))
          WHEN NOT v_share.committed THEN
            format('"%s" was cancelled by the person who posted it before you confirmed your spot,$q$, 'g'),
      (90, 'settle_one_off_jobs_for_banned_account',
           $p$      PERFORM set_config\('app\.sanctioned_cancel', 'on', true\);
$p$,
           $q$      PERFORM set_config('app.sanctioned_cancel', 'on', true);
      PERFORM set_config('app.cancel_notice_emailed', v_job.id::text, true); -- MSG-06: the notice below is the one email
$q$, 'g'),
      (100, 'settle_one_off_jobs_for_banned_account',
           $p$was cancelled because %s\. It was cancelled late,$p$,
           $q$was cancelled because %s. Don''t go. It was cancelled late,$q$, 'g'),
      (110, 'settle_one_off_jobs_for_banned_account',
           $p$was cancelled because %s\.', v_title, v_gone\) END,
            CASE WHEN v_cut > 0 THEN 'payment' ELSE 'warning' END,$p$,
           $q$was cancelled because %s. Don''t go.', v_title, v_gone) END,
            CASE WHEN v_cut > 0 THEN 'payment' ELSE 'job_updates' END,$q$, 'g'),
      (120, 'block_user_and_settle',
           $p$    PERFORM set_config\('app\.sanctioned_cancel', 'on', true\);
$p$,
           $q$    PERFORM set_config('app.sanctioned_cancel', 'on', true);
    -- MSG-06: with money for the Helpr's time the notice below is typed 'payment' and is the one email.
    PERFORM set_config('app.cancel_notice_emailed', CASE WHEN v_fee > 0 THEN v_job.id::text ELSE '' END, true);
$q$, 'g'),
      (130, 'block_user_and_settle',
           $p$was cancelled\. Because it was cancelled late, you''ll be paid$p$,
           $q$was cancelled. Don''t go. Because it was cancelled late, you''ll be paid$q$, 'g')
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
      RAISE WARNING 'back-out email %: public.% does not exist, skipped', r.ord, r.fn;
    ELSIF NOT v_done THEN
      -- Fail closed: a pattern that no longer matches means the function moved, and a silent skip would ship half.
      RAISE EXCEPTION 'back-out email %: the text to change is not in public.%', r.ord, r.fn;
    END IF;
  END LOOP;
END
$migrate$;
