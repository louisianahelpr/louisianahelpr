-- FTU-0442 (first-time-user audit 12-03): review-nag-cron's reminders name the person and the job instead of the
-- generic 'How was your experience?' / 'Last reminder — how was your experience?' (reviews stay open 30 days, so the
-- 72-hour one was not the last). jobs_notice_email_type emails a notification only when its title is on the list, so
-- the new titles join the 'review' line; the old two stay for rows already written.
--
-- Restates 20261217110430_review_notices_emailed.sql's jobs_notice_email_type (JOB-377, with JOB-180's offer endings)
-- verbatim but for the one added 'review' line, and keeps the hire offer 20261221202007 (JOB-171) added and the
-- lines 20261221203040 added (JOB-172 refund titles, JOB-276 arrival and start, JOB-296 guarantee steps, JOB-462
-- deadline reminders). This is the last definition, so it carries every lane's change.
-- Replay-safe: CREATE OR REPLACE of a self-contained IMMUTABLE sql function.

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
    -- CHANGED 20261221212002 (FTU-0442): the reminders now name the person and the job (review-nag-cron, reviewNagCopy.ts):
    -- 'How did <name> do on "<job>"?' and 'How was working for <name>?' (or 'How was working on "<job>"?').
    WHEN p_type = 'review' AND (p_title LIKE 'How did % do on "%"?' OR p_title LIKE 'How was working for %?'
                                OR p_title LIKE 'How was working on "%"?') THEN 'review'
    -- CHANGED 20261217110430 (JOB-377): the review notices themselves, held and revealed, under the Reviews switch.
    WHEN p_type = 'review' AND (p_title IN ('You have a new review') OR p_title LIKE 'New review from %') THEN 'review'
    -- CHANGED 20261203220649 (JOB-169): a direct offer (notify_helper_on_direct_offer), under the Job offers switch.
    -- 20261221202007 (JOB-171): the hire offer too, now that the database writes it (create-notification emailed
    -- it before).
    WHEN p_type = 'new_offers' AND p_title IN ('You got a direct job offer!', 'New job offer') THEN 'new_offers'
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
    -- CHANGED (JOB-172): a job refund request and its answers (Declutter's own refund notices are other types).
    WHEN p_type IN ('payment', 'job_updates') AND p_title IN ('Refund request', 'Refund agreed', 'Your refund request goes to our team', 'Offer to come back and finish', 'Refund request withdrawn') THEN 'job_updates'
    -- CHANGED (JOB-276): these two are written by the database now (20261221203130); create-notification emailed them.
    WHEN p_type = 'success' AND p_title = 'Arrival confirmed' THEN p_type
    WHEN p_type = 'info' AND p_title LIKE '% started work' THEN p_type
    -- CHANGED (JOB-296): every step of a Helpr Guarantee request.
    WHEN p_type IN ('job_update', 'job_updates') AND p_title IN ('The person who posted the job says it wasn''t done right', 'Your Helpr says they can''t fix it', 'Your Helpr will come back to fix it', 'Your Helpr says it''s fixed', 'They say it''s fixed', 'They say it''s still not right', 'Your Helpr Guarantee request is now a dispute', 'The Helpr Guarantee request is now a dispute', 'The Helpr Guarantee request is closed', 'Your Helpr Guarantee request is closed') THEN 'job_updates'
    -- CHANGED (JOB-462, JOB-172, JOB-296): the deadline reminders sweep_jobs_needs_you_reminders sends.
    WHEN p_type = 'new_offers' AND p_title IN ('Answer your job offer', 'Job offer closes soon') THEN 'new_offers'
    WHEN p_type = 'job_updates' AND p_title IN ('Answer the Helpr Guarantee request', 'Did your Helpr fix it?', 'Guarantee answer due soon', 'Today is your fix day', 'Your fix is overdue', 'Fix still owed', 'Your fix is due soon', 'Check the fix', 'Answer the job refund request', 'Job refund request closes soon') THEN 'job_updates'
    ELSE NULL
  END;
$fn$;
REVOKE ALL ON FUNCTION public.jobs_notice_email_type(text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.jobs_notice_email_type(text, text) TO service_role;
