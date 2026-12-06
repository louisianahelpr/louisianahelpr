-- JOB-169 and JOB-237 (Jobs deep audit 12-03, High): notices that were push-only, while push reaches 7 members.
--
-- JOB-169: notify_helper_on_direct_offer writes 'You got a direct job offer!' (type new_offers) straight from SQL, and
-- trg_email_jobs_notice emails only the titles jobs_notice_email_type lists. This one was not listed, so a direct offer
-- (Hire me, the Book page, Find Helprs, a saved Helpr) was never emailed and often ran out unseen.
--
-- JOB-237: measured on prod 12-03, jobs_notice_email_type returned NULL for the day-before confirm ('Still on for
-- tomorrow?'), 'Confirm you''ll be there', the Nudge ('Please confirm'), the Helpr's 'Job reposted' ("Don't go"), the
-- poster's 'Your Helpr hasn''t confirmed yet', and every start reminder. push_tokens = 0 and push_subscriptions = 7 on
-- prod, so outside the app these reached almost nobody.
--
-- FIX: jobs_notice_email_type lists them. Types: the confirm set is written as 'job_update' (singular); 'Job reposted'
-- stays 'warning' (job_reminder_types matches it there); 'Your Helpr hasn''t confirmed yet' is refiled to job_updates
-- by aa_notifications_job_notice_type. The start reminders are 'job_update'. send-notification-email reads the
-- member's email switch for the returned type (new_offers -> email_new_offers, job_updates -> email_job_updates,
-- work_status -> email_work_status), the email master switch, and refuses test and seed recipients. A switchable
-- reminder turned off in Settings > Job reminders is dropped before insert, so it gets no email either.
--
-- RESTATED VERBATIM from the newest definition, checked by name: jobs_notice_email_type(text, text) from
-- 20261203183925 (JOB-371, review-nag-cron's two reminders; it restated 20261110205345), adding only the branches
-- marked CHANGED 20261203220649. The trigger and email_jobs_notice are unchanged.
--
-- TRAIN NOTE (review 12-03): packet Q4-03 (fq/Q4-03-1203, 20261203183925_review_nag_emails_by_trigger.sql) also
-- restates this function, adding two 'review' lines for review-nag-cron. This file's timestamp is later, so if both
-- land it wins and would drop them. Whichever lands second carries the other's lines word for word (Q4-03's 'review'
-- WHEN line into this file, or this file's CHANGED lines into a newer Q4-03 restatement) and adds them to the PGlite
-- "unchanged" checks. Not copied here ahead of time: without Q4-03's cron change the cron still sends its own email,
-- so the trigger would send a second one.
--
-- Replay-safe: CREATE OR REPLACE only; grants restated as live. Proof: src/test/pglite/dayOfAndDirectOfferNoticesEmail.pglite.mjs
-- (3x, red with NEW_MIGRATION=skip). Guard: src/test/fixQueue1203/q1-13.test.tsx.

CREATE OR REPLACE FUNCTION public.jobs_notice_email_type(p_type text, p_title text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path TO 'public'
AS $fn$
  SELECT CASE
    -- Hired and paid (Payments / Financial alerts: the row's own type).
    WHEN p_type = 'financial_alerts' AND p_title IN ('Job funded', 'Payout released', 'You received a tip!') THEN p_type
    WHEN p_type = 'financial_alerts' AND p_title LIKE '% tipped you %' THEN p_type
    WHEN p_type IN ('payment', 'info') AND p_title IN ('Job approved!', 'Job complete', 'Helpr support approved your job', 'Job completed!') THEN p_type
    -- The poster cancelled (poster_cancel_job: 'payment' when the Helpr is paid for their time, else 'job_updates').
    WHEN p_type IN ('payment', 'job_updates') AND p_title IN ('Job cancelled', 'Job cancelled — you''ll be compensated') THEN p_type
    -- A dispute opened (the parties' copies; 'A dispute was opened' is filed under job_updates before insert).
    WHEN p_type IN ('warning', 'job_updates') AND p_title IN ('A dispute was opened', 'Revision deadline passed: dispute opened') THEN 'job_updates'
    -- Reschedule asked, answered, withdrawn, not applied, unanswered.
    WHEN p_type IN ('warning', 'job_updates') AND p_title IN ('New date or time requested', 'New date or time accepted',
      'New date or time declined', 'New date or time not possible', 'Offer to come back not answered in time',
      'Date or time request withdrawn', 'New date or time not applied', 'Your new time wasn''t answered') THEN 'job_updates'
    -- The start passed with no check-in; the last chance to approve.
    WHEN p_type = 'work_status' AND p_title IN ('Start time passed', 'Job day ended', 'Please review the work') THEN 'work_status'
    -- Continue-day check-ins (continue_day_check_in: the Helpr's first name leads the title).
    WHEN p_type = 'job_updates' AND (p_title LIKE '% is on the way back' OR p_title LIKE '% is back at the job'
                                     OR p_title LIKE '% started working again') THEN 'job_updates'
    -- CHANGED 20261108214605 (owner #4): a missed continue day, told to the other side.
    WHEN p_type = 'job_updates' AND p_title IN ('Reported: didn''t come back', 'Your Helpr can''t come back') THEN 'job_updates'
    -- CHANGED 20261203183925 (JOB-371): review-nag-cron's two reminders, emailed under the Reviews switch.
    WHEN p_type = 'review' AND p_title IN ('How was your experience?', 'Last reminder — how was your experience?') THEN 'review'
    -- CHANGED 20261203220649 (JOB-169): a direct offer (notify_helper_on_direct_offer), under the Job offers switch.
    WHEN p_type = 'new_offers' AND p_title IN ('You got a direct job offer!') THEN 'new_offers'
    -- CHANGED 20261203220649 (JOB-237): the day-before confirm, the confirm reminder, the Nudge, the Helpr's
    -- "Job reposted ... Don't go" and the poster's T-12h alert, under Job updates. Matched on the type each row
    -- carries once the BEFORE INSERT triggers ran ('Your Helpr hasn''t confirmed yet' is refiled to job_updates).
    WHEN p_type IN ('job_update', 'job_updates', 'warning') AND p_title IN ('Still on for tomorrow?',
      'Confirm you''ll be there', 'Please confirm', 'Job reposted', 'Your Helpr hasn''t confirmed yet') THEN 'job_updates'
    -- CHANGED 20261203220649 (JOB-237): the start reminders (sweep_helpr_start_reminders, Starting soon), under Work
    -- status. A switchable reminder the member turned off is never written (trg_notifications_reminder_choice), so
    -- it is never emailed either.
    WHEN p_type = 'job_update' AND p_title IN ('Starting soon', 'Your job starts in 2 hours', 'You have a job today',
      'Time to head out') THEN 'work_status'
    ELSE NULL
  END;
$fn$;
REVOKE ALL ON FUNCTION public.jobs_notice_email_type(text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.jobs_notice_email_type(text, text) TO service_role;
