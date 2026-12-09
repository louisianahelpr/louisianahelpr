-- FTU-0567 (first-time user audit 12-03, fix queue Q3-16): a hired Helpr's notice and email were titled 'Job funded'
-- (Spanish 'Trabajo pagado', "job paid"), payments words for the "you're hired" moment, and the Spanish read as if the
-- money had already reached them. The Helpr row is now titled 'You''re booked' and says Louisiana Helpr holds the pay
-- and releases it after the job is done. Wording only: no amount, status, timing, transfer or refund changes. The
-- poster's 'Payment secured' row, the payout and the crew payout rows are unchanged.
--
-- Both functions are restated VERBATIM from their newest definitions, checked by name, changing only the lines marked
-- CHANGED 20261207154035:
--   notify_on_payment_escrowed() from 20261203210000_q5_154_notice_wording.sql (the F479 payout-amount lines keep);
--   jobs_notice_email_type(text, text) from 20261203220649_day_of_and_direct_offer_notices_email.sql, so the email
--     still goes: 'You''re booked' replaces 'Job funded' in the financial_alerts title list.
-- sms_kind_for does not read this title (checked in 20261206172242), so texts are unchanged.
--
-- Replay-safe: CREATE OR REPLACE only; grants restated as live.
-- Proof: src/test/pglite/helprBookedNoticeTitle.pglite.mjs (3x; red with NEW_MIGRATION=skip).

-- ── notify_on_payment_escrowed: from 20261203210000_q5_154_notice_wording.sql ──
CREATE OR REPLACE FUNCTION public.notify_on_payment_escrowed()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_pref boolean;
  v_title text;
  v_msg text;
  v_member uuid;
  v_confirm_by timestamptz;
BEGIN
  -- Q1995: a cancelled (or completed) job promoted to escrow by a late bank settlement is refunded within the hour
  -- (void-cancelled-payments Part A); nobody is told their money is held for a job that is over.
  IF NEW.payment_status = 'escrow' AND (OLD.payment_status IS DISTINCT FROM 'escrow')
     AND OLD.payment_status IS DISTINCT FROM 'chargeback'
     AND OLD.payment_status IS DISTINCT FROM 'cancelling'
     AND COALESCE(NEW.status::text, '') NOT IN ('cancelled', 'completed') THEN
    v_title := 'Payment secured';
    v_msg := 'Your payment for "' || NEW.title || '" is safely held and will be released after the job is completed.';

    IF true THEN -- CHANGED 20261108201000 (audit 11-08 #6): the row is always written; the switch gates push
      INSERT INTO public.notifications (user_id, title, message, type, link)
      VALUES (NEW.customer_id, v_title, v_msg, 'financial_alerts', '/posts?job=' || NEW.id::text);
      PERFORM public.log_notification(NEW.customer_id, 'financial_alerts', 'in_app', 'sent', v_title, NEW.id);
    END IF;

    -- Also notify helper their job is funded
    IF NEW.helper_id IS NOT NULL THEN
      IF true THEN -- CHANGED 20261108201000 (audit 11-08 #6): the row is always written; the switch gates push
        -- A3-38: the Helpr's next step is the day-before confirm, owed until CONFIRM_DEADLINE_HOURS_BEFORE_START
        -- before the start (confirmDeadlineMs; a start with no time is midnight, as the sweep reads it). Not
        -- "Get to work!": the work may be days away. Already confirmed, or that instant passed: no next step.
        IF NEW.date_needed IS NOT NULL THEN
          v_confirm_by := ((NEW.date_needed + COALESCE(NEW.start_time, '00:00'::time)) AT TIME ZONE 'America/Chicago')
                          - interval '2 hours';
        END IF;
        -- CHANGED 20261203210000 (FTU-0546): plain words; 'is held' read like a problem.
        -- CHANGED 20261207154035 (FTU-0567): the hired moment says "You're booked", not payments words.
        v_msg := 'You''re booked for "' || NEW.title || '". Louisiana Helpr holds the pay safely and releases it to you after the job is done.'
          || CASE WHEN NEW.helper_confirmed_at IS NULL AND v_confirm_by > now()
                  THEN ' Next: confirm you''ll be there by '
                       || to_char(v_confirm_by AT TIME ZONE 'America/Chicago', 'Dy, Mon FMDD "at" FMHH12:MI AM') || '.'
                  ELSE '' END;
        INSERT INTO public.notifications (user_id, title, message, type, link)
        VALUES (NEW.helper_id, 'You''re booked', v_msg, 'financial_alerts', '/jobs?job=' || NEW.id::text); -- CHANGED 20261207154035 (FTU-0567)
        PERFORM public.log_notification(NEW.helper_id, 'financial_alerts', 'in_app', 'sent', 'You''re booked', NEW.id);
      END IF;
    END IF;
  END IF;

  -- Payout released
  IF NEW.payment_status = 'released' AND OLD.payment_status IS DISTINCT FROM 'released' AND NEW.helper_id IS NOT NULL
     AND OLD.payment_status IS DISTINCT FROM 'chargeback'
     AND OLD.payment_status IS DISTINCT FROM 'cancelling' THEN
    IF true THEN -- CHANGED 20261108201000 (audit 11-08 #6): the row is always written; the switch gates push
      INSERT INTO public.notifications (user_id, title, message, type, link, job_id)
      -- CHANGED 20261111200206 (F479): the amount from this Helpr's live payout_transfers row; none -> the old words.
      VALUES (NEW.helper_id, 'Payout released',
        'Your ' || COALESCE((SELECT '$' || to_char(t.amount_cents / 100.0, 'FM999990.00') || ' ' FROM public.payout_transfers t
                              WHERE t.job_id = NEW.id AND t.helper_id = NEW.helper_id AND t.status IN ('pending', 'paid')
                              ORDER BY t.created_at DESC LIMIT 1), '')
          || 'pay for "' || NEW.title || '" is on its way to your bank. It lands on your usual payout schedule.', -- CHANGED 20261203210000 (FTU-0586)
        'financial_alerts', '/profile?tab=earnings', NEW.id);
      PERFORM public.log_notification(NEW.helper_id, 'financial_alerts', 'in_app', 'sent', 'Payout released', NEW.id);
    END IF;
  END IF;

  -- A crew (Q407): the payout fan-out releases the job once EVERY member is
  -- paid, so every member hears it, each on their own preference.
  IF NEW.is_group_job IS TRUE
     AND NEW.payment_status = 'released' AND OLD.payment_status IS DISTINCT FROM 'released'
     AND OLD.payment_status IS DISTINCT FROM 'chargeback'
     AND OLD.payment_status IS DISTINCT FROM 'cancelling' THEN
    FOR v_member IN
      SELECT g.helper_id FROM public.group_job_helpers g
       WHERE g.job_id = NEW.id AND g.helper_id IS NOT NULL
    LOOP
      IF true THEN -- CHANGED 20261108201000 (audit 11-08 #6): the row is always written; the switch gates push
        INSERT INTO public.notifications (user_id, title, message, type, link, job_id)
        -- CHANGED 20261111200206 (F479): each member's own live payout_transfers row; none -> the old words.
        VALUES (v_member, 'Payout released',
          'Your ' || COALESCE((SELECT '$' || to_char(t.amount_cents / 100.0, 'FM999990.00') || ' ' FROM public.payout_transfers t
                                WHERE t.job_id = NEW.id AND t.helper_id = v_member AND t.status IN ('pending', 'paid')
                                ORDER BY t.created_at DESC LIMIT 1), '')
            || 'pay for "' || NEW.title || '" is on its way to your bank. It lands on your usual payout schedule.', -- CHANGED 20261203210000 (FTU-0586)
          'financial_alerts', '/profile?tab=earnings', NEW.id);
        PERFORM public.log_notification(v_member, 'financial_alerts', 'in_app', 'sent', 'Payout released', NEW.id);
      END IF;
    END LOOP;
  END IF;

  RETURN NEW;
END;
$function$
;

REVOKE ALL ON FUNCTION public.notify_on_payment_escrowed() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.notify_on_payment_escrowed() TO service_role;

-- ── jobs_notice_email_type: from 20261203220649_day_of_and_direct_offer_notices_email.sql ──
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
