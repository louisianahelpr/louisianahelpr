-- JOB-371 (Jobs deep audit 12-03): review reminder emails go out through the notifications trigger, not one
-- function call per email from inside review-nag-cron.
--
-- The problem. review-nag-cron wrote each reminder's in-app row, then called send-notification-email itself, once per
-- reminder, inside its own invocation. Supabase limits function calls per trace: on 2026-11-04 the run threw "Rate
-- limit exceeded for trace ... Retry after 55 s" after about 60 calls, a third of the emails failed and the cron
-- answered 500 (Q2734). Q2734 only took test accounts out of the scan. At launch volume (about 30 real completions a
-- day, two people per job, two reminder windows) one run passes that limit again.
--
-- The fix. The two reminder titles join jobs_notice_email_type under 'review', so the AFTER INSERT trigger on
-- notifications (trg_email_jobs_notice, 20261108201000) emails each one through send_notice_email (pg_net, outside the
-- cron's trace), the way every other Jobs notice already does since 11-08. send-notification-email still reads the
-- member's Reviews email switch and refuses test and seed inboxes, as it did for the cron's own calls. review-nag-cron
-- stops calling the function in the same change.
--
-- Restated from the newest definition (20261110205345_push_titles_fit_lock_screen.sql); the only change is the
-- marked 'review' line. Replay-safe: CREATE OR REPLACE of a self-contained IMMUTABLE sql function.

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
    ELSE NULL
  END;
$fn$;
REVOKE ALL ON FUNCTION public.jobs_notice_email_type(text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.jobs_notice_email_type(text, text) TO service_role;
