-- JOB-180 (Jobs deep audit 12-03): four offer notices went by push only, which reached 1.8% of members on 11-08.
-- "<name> accepted your offer" (the poster's good news), "Offer withdrawn" and "You lost a job offer" (the Helpr's
-- endings) and "Two jobs booked at the same time" were not in jobs_notice_email_type, so trg_email_jobs_notice never
-- emailed them. They now email under the Job updates switch (send_notice_email honours it). Declutter's own
-- "accepted your offer" / "Offer withdrawn" rows link /declutter, which the trigger's WHEN already excludes, and
-- Declutter's "Offer withdrawn" is type 'new_offers', which these branches do not match.
--
-- jobs_notice_email_type is restated VERBATIM from its newest definition (20261209235000_job_visits.sql) with only
-- the JOB-180 branches added (marked CHANGED). Replay-safe: CREATE OR REPLACE; grants restated.

CREATE OR REPLACE FUNCTION public.jobs_notice_email_type(p_type text, p_title text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path TO 'public'
AS $fn$
  SELECT CASE
    -- Hired and paid (Payments / Financial alerts: the row's own type).
    -- CHANGED 20261207154035 (FTU-0567): the Helpr's hired notice is titled 'You''re booked' (was 'Job funded').
    WHEN p_type = 'financial_alerts' AND p_title IN ('You''re booked', 'Payout released', 'You received a tip!') THEN p_type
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
    -- CHANGED 20261209214119 (JOB-610): the Helpr is running late, with the new arrival time in the words.
    WHEN p_type = 'job_updates' AND p_title = 'Running late' THEN 'job_updates'
    -- CHANGED 20261209235000 (owner 12-09, job visits): every visit notice, both ways, and the 2-hour reminder.
    WHEN p_type = 'job_updates' AND p_title IN ('Visit request', 'Visit confirmed', 'New visit time suggested',
      'Visit request declined', 'Visit time declined', 'Visit cancelled', 'Visit called off', 'Visit in 2 hours') THEN 'job_updates'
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
    -- CHANGED (JOB-180): the offer's endings reach members outside the app too, under Job updates: the poster's
    -- "<name> accepted your offer" (complete_job_accept), the Helpr's "Offer withdrawn" (rpc_poster_withdraw_offer)
    -- and "You lost a job offer" (expire_unanswered_offers / expire_pending_direct_offers, type 'expired'), and the
    -- Helpr's "Two jobs booked at the same time" (notify_helpr_of_booking_clash).
    WHEN p_type = 'job_updates' AND p_title LIKE '% accepted your offer' THEN 'job_updates'
    WHEN p_type = 'job_updates' AND p_title IN ('Offer withdrawn', 'Two jobs booked at the same time') THEN 'job_updates'
    WHEN p_type = 'expired' AND p_title IN ('You lost a job offer') THEN 'job_updates'
    ELSE NULL
  END;
$fn$;
REVOKE ALL ON FUNCTION public.jobs_notice_email_type(text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.jobs_notice_email_type(text, text) TO service_role;
