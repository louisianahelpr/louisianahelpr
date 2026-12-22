-- JOB-171: the Helpr's "New job offer" is written in the same transaction as the offer.
--
-- accept_application, accept_application_at_suggested_time and accept_group_application stamped the offer and its
-- answer-by, and the notice came only from the poster's browser afterwards (notifyJobParty 'job_offer'). A dropped
-- connection or a closed tab left the Helpr with a running clock and no word of it. These triggers write it whenever an
-- offer with an answer-by lands: a hire already confirmed (instant book, a series claim) or a direct offer being
-- accepted carries no answer-by, so neither is an offer to tell anyone about.
--
-- The words are create-notification's job_offer template; its title keys the text message (sms_kind_for) and the email
-- (jobs_notice_email_type, below).

CREATE OR REPLACE FUNCTION public.write_job_offer_notice(p_job_id uuid, p_helper_id uuid, p_deadline timestamptz)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path TO 'public'
AS $fn$
  INSERT INTO public.notifications (user_id, title, message, type, link, job_id)
  SELECT p_helper_id,
         'New job offer',
         COALESCE(NULLIF(split_part(public.member_display_name(p.full_name, ''), ' ', 1), ''), 'The person who posted this job')
           || ' picked you for "' || COALESCE(NULLIF(btrim(j.title), ''), 'their job') || '". Next: accept '
           || CASE WHEN p_deadline > now()
                THEN 'by ' || replace(to_char(p_deadline AT TIME ZONE 'America/Chicago', 'Dy FMHH12:MI AM'), ':00 ', ' ')
                ELSE 'soon' END
           || ', or the offer expires.',
         'new_offers',
         '/jobs/' || p_job_id::text,
         p_job_id
    FROM public.jobs j
    LEFT JOIN public.profiles p ON p.user_id = j.customer_id
   WHERE j.id = p_job_id;
$fn$;
REVOKE ALL ON FUNCTION public.write_job_offer_notice(uuid, uuid, timestamptz) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.notify_helper_on_job_offer()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $fn$
BEGIN
  PERFORM public.write_job_offer_notice(NEW.id, NEW.helper_id, NEW.response_deadline);
  RETURN NULL;
END;
$fn$;
REVOKE ALL ON FUNCTION public.notify_helper_on_job_offer() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_notify_helper_on_job_offer ON public.jobs;
CREATE TRIGGER trg_notify_helper_on_job_offer
  AFTER UPDATE OF helper_id ON public.jobs
  FOR EACH ROW
  WHEN (OLD.helper_id IS NULL AND NEW.helper_id IS NOT NULL
        AND NEW.status = 'accepted' AND NEW.helper_confirmed_at IS NULL AND NEW.response_deadline IS NOT NULL)
  EXECUTE FUNCTION public.notify_helper_on_job_offer();

-- A crew spot: accept_group_application inserts the spot, then stamps its answer-by. The stamp is the offer.
CREATE OR REPLACE FUNCTION public.notify_helper_on_crew_offer()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $fn$
BEGIN
  PERFORM public.write_job_offer_notice(NEW.job_id, NEW.helper_id, NEW.response_deadline);
  RETURN NULL;
END;
$fn$;
REVOKE ALL ON FUNCTION public.notify_helper_on_crew_offer() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_notify_helper_on_crew_offer ON public.group_job_helpers;
CREATE TRIGGER trg_notify_helper_on_crew_offer
  AFTER UPDATE OF response_deadline ON public.group_job_helpers
  FOR EACH ROW
  WHEN (OLD.response_deadline IS NULL AND NEW.response_deadline IS NOT NULL AND NEW.helper_confirmed_at IS NULL)
  EXECUTE FUNCTION public.notify_helper_on_crew_offer();

-- Restated from 20261217110430_review_notices_emailed.sql; the one changed line is marked.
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
    -- CHANGED 20261217110430 (JOB-377): the review notices themselves, held and revealed, under the Reviews switch.
    WHEN p_type = 'review' AND (p_title IN ('You have a new review') OR p_title LIKE 'New review from %') THEN 'review'
    -- CHANGED 20261203220649 (JOB-169): a direct offer (notify_helper_on_direct_offer), under the Job offers switch.
    -- CHANGED 20261221202007 (JOB-171): the hire offer too, now that the database writes it (create-notification emailed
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
    ELSE NULL
  END;
$fn$;
REVOKE ALL ON FUNCTION public.jobs_notice_email_type(text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.jobs_notice_email_type(text, text) TO service_role;
