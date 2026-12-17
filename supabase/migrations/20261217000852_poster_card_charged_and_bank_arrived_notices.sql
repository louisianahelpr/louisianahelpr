-- JOB-115 + JOB-120 (Jobs deep audit 12-03): two moments the poster's money changes hands said only "Payment secured".
--
--   JOB-115: with card_hold_at_post on for everyone, the poster is told "You're only charged when you hire someone".
--   When a Helpr accepts and cardHold.ts captures the hold (jobs held -> escrow), the poster heard only
--   'Payment secured: ... is safely held', never that the card was charged or for how much. That row is now
--   'Your card was charged': '<Helpr> accepted "<title>", so your card was charged $X[, including the one-time $2
--   setup fee]. We hold it until you approve the work.' The amount is the capture's own (job_card_holds
--   .capture_amount_cents); no second notice is added.
--   JOB-120: a bank payment settling (unpaid + stored PaymentIntent -> escrow) is when the job is posted; the row is
--   now 'Your bank payment arrived' and says the job is posted and Helprs can see it (an open job offered to nobody).
--
-- Every other path keeps 'Payment secured' word for word; the Helpr, payout and crew rows are unchanged. Wording
-- only: no amount, status, timing, transfer or refund changes, and the same single poster row (same type and link).
--
-- notify_on_payment_escrowed() is restated VERBATIM from its newest definition (20261207154035_helpr_booked_notice_
-- title.sql), changing only the lines marked CHANGED 20261217000852. jobs_notice_email_type is not touched: the
-- poster's escrow row was never emailed and still is not (in-app + push, as before).
--
-- Replay-safe: CREATE OR REPLACE only; job_card_holds (20261027185146), member_display_name and
-- jobs.offered_to_helper_id all exist long before this file. Grants restated as live.
-- Proof: src/test/pglite/posterChargedNotice.pglite.mjs (3x; red with NEW_MIGRATION=skip).

-- ── notify_on_payment_escrowed: from 20261207154035_helpr_booked_notice_title.sql ──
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
  v_charged_cents integer; -- CHANGED 20261217000852 (JOB-115)
  v_fee_cents integer;     -- CHANGED 20261217000852 (JOB-115)
  v_helpr_name text;       -- CHANGED 20261217000852 (JOB-115)
BEGIN
  -- Q1995: a cancelled (or completed) job promoted to escrow by a late bank settlement is refunded within the hour
  -- (void-cancelled-payments Part A); nobody is told their money is held for a job that is over.
  IF NEW.payment_status = 'escrow' AND (OLD.payment_status IS DISTINCT FROM 'escrow')
     AND OLD.payment_status IS DISTINCT FROM 'chargeback'
     AND OLD.payment_status IS DISTINCT FROM 'cancelling'
     AND COALESCE(NEW.status::text, '') NOT IN ('cancelled', 'completed') THEN
    v_title := 'Payment secured';
    v_msg := 'Your payment for "' || NEW.title || '" is safely held and will be released after the job is completed.';
    -- CHANGED 20261217000852 (JOB-115, audit 12-03): a card HOLD captured at the hire (held -> escrow) is the moment
    -- the poster's card is charged; they were told "You're only charged when you hire someone" and then heard only
    -- "Payment secured". The row says the card was charged and for how much: the ONE amount the capture claimed
    -- (job_card_holds.capture_amount_cents, still on the 'capturing' row when cardHold.ts moves the job), naming the
    -- setup fee when this capture carried it (cardHold.ts stamps onboarding_fee_amount in the same update). No
    -- amount can be read: the sentence names none.
    IF OLD.payment_status = 'held' THEN
      SELECT h.capture_amount_cents INTO v_charged_cents FROM public.job_card_holds h WHERE h.job_id = NEW.id;
      v_fee_cents := CASE WHEN COALESCE(NEW.onboarding_fee_amount, 0) > 0
                            AND OLD.onboarding_fee_amount IS DISTINCT FROM NEW.onboarding_fee_amount
                          THEN round(NEW.onboarding_fee_amount * 100)::integer ELSE 0 END;
      IF NEW.helper_id IS NOT NULL THEN
        SELECT public.member_display_name(p.full_name, NULL) INTO v_helpr_name FROM public.profiles p WHERE p.user_id = NEW.helper_id;
      END IF;
      v_title := 'Your card was charged';
      v_msg := COALESCE(NULLIF(v_helpr_name, '') || ' accepted', 'Your Helpr accepted') || ' "' || NEW.title || '", so your card was charged'
        || CASE WHEN v_charged_cents > 0
                THEN ' $' || to_char(v_charged_cents / 100.0, 'FM999990.00')
                     || CASE WHEN v_fee_cents > 0 THEN ', including the one-time $' || to_char(v_fee_cents / 100.0, 'FM999990.00') || ' setup fee' ELSE '' END
                ELSE '' END
        || '. We hold it until you approve the work.';
    -- CHANGED 20261217000852 (JOB-120, audit 12-03): a bank (ACH) payment settling (unpaid with its PaymentIntent
    -- stored -> escrow, the same signal as pendingBankPayment.ts) is when the job is posted; the poster was promised
    -- "your job posts when it arrives" and heard only "Payment secured". An open job offered to nobody says Helprs can
    -- see it now; any other job says only that the payment arrived.
    ELSIF COALESCE(OLD.payment_status, 'unpaid') = 'unpaid' AND OLD.stripe_payment_intent_id IS NOT NULL THEN
      v_title := 'Your bank payment arrived';
      v_msg := 'Your bank payment for "' || NEW.title || '" arrived'
        || CASE WHEN NEW.status::text = 'open' AND NEW.helper_id IS NULL AND NEW.offered_to_helper_id IS NULL
                THEN ', so your job is posted. Nearby Helprs can see it now.'
                ELSE '. We hold it until you approve the work.' END;
    END IF;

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
