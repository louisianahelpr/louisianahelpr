-- JOB-389, JOB-379 (owner 2026-12-22):
--   "a tip is held until the Helpr adds a bank, the same way delivery tips already work. A tip the bank takes
--    back comes back from the Helpr."
--
-- 1. tip_hold_redrives.held_for: why the tip waits. 'payout_hold' is every row until now (its transfer was
--    made and reversed). 'no_bank' is a tip charged to the platform because the Helpr had no working bank: no
--    transfer was ever made, so transfer_id is empty. redriveHeldTips (hourly) pays both.
-- 2. status 'cancelled': the customer's bank (or a refund) took the tip back while it waited, so it is never paid.
-- 3. tips.payment_status gains 'disputed' (the customer's bank took it back) and 'refunded'. Every earnings read
--    keeps payment_status = 'paid', so both leave the Helpr's totals.
-- 4. notify_helper_on_tip: restated from 20261102045334. A waiting tip says to add a bank, and a dispute the
--    Helpr's side won ('disputed' back to 'paid') does not announce the tip a second time.
-- Replay-safe: column guards, constraints dropped and re-added by name or shape, CREATE OR REPLACE.

ALTER TABLE public.tip_hold_redrives ADD COLUMN IF NOT EXISTS held_for text NOT NULL DEFAULT 'payout_hold';
ALTER TABLE public.tip_hold_redrives ALTER COLUMN transfer_id DROP NOT NULL;

DO $$
DECLARE
  v_name text;
BEGIN
  -- The status CHECK, found by what it is (its name was generated).
  FOR v_name IN
    SELECT c.conname FROM pg_constraint c
     WHERE c.conrelid = 'public.tip_hold_redrives'::regclass AND c.contype = 'c'
       AND c.conkey = ARRAY[(SELECT a.attnum FROM pg_attribute a
                              WHERE a.attrelid = 'public.tip_hold_redrives'::regclass AND a.attname = 'status')]::smallint[]
  LOOP
    EXECUTE format('ALTER TABLE public.tip_hold_redrives DROP CONSTRAINT %I', v_name);
  END LOOP;
END
$$;
ALTER TABLE public.tip_hold_redrives ADD CONSTRAINT tip_hold_redrives_status_check
  CHECK (status IN ('owed', 'reversed', 'repaying', 'repaid', 'failed', 'not_reversed', 'kept', 'cancelled'));

ALTER TABLE public.tip_hold_redrives DROP CONSTRAINT IF EXISTS tip_hold_redrives_held_for_check;
ALTER TABLE public.tip_hold_redrives ADD CONSTRAINT tip_hold_redrives_held_for_check
  CHECK (held_for IN ('payout_hold', 'no_bank'));

ALTER TABLE public.tip_hold_redrives DROP CONSTRAINT IF EXISTS tip_hold_redrives_transfer_unless_no_bank;
ALTER TABLE public.tip_hold_redrives ADD CONSTRAINT tip_hold_redrives_transfer_unless_no_bank
  CHECK (transfer_id IS NOT NULL OR (held_for = 'no_bank' AND status <> 'owed'));

COMMENT ON COLUMN public.tip_hold_redrives.held_for IS
  'JOB-389: payout_hold = the tip was sent and pulled back; no_bank = it was never sent, the Helpr had no working bank (transfer_id is empty).';

-- NOT VALID, as 20260831160012 had it: only new writes are checked.
ALTER TABLE public.tips DROP CONSTRAINT IF EXISTS tips_payment_status_valid;
ALTER TABLE public.tips
  ADD CONSTRAINT tips_payment_status_valid
  CHECK (payment_status IN ('pending', 'paid', 'failed', 'disputed', 'refunded')) NOT VALID;

CREATE OR REPLACE FUNCTION public.notify_helper_on_tip()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_pref boolean;
  v_title text;
  v_msg text;
  v_job_title text;
  v_tipper text;
  v_amount text;
  v_link text;
BEGIN
  IF NEW.payment_status = 'paid' AND (TG_OP = 'INSERT' OR COALESCE(OLD.payment_status, '') NOT IN ('paid', 'disputed')) THEN
    SELECT title INTO v_job_title FROM public.jobs WHERE id = NEW.job_id;
    SELECT public.member_display_name(p.full_name, 'Someone') INTO v_tipper
      FROM public.profiles p WHERE p.user_id = NEW.tipper_id;
    v_amount := '$' || to_char(NEW.amount, 'FM999999990.00');
    v_title := COALESCE(v_tipper, 'Someone') || ' tipped you ' || v_amount;
    v_msg := 'All of it is yours, for "' || COALESCE(v_job_title, 'your work') || '".';
    v_link := '/tips/' || NEW.id;

    -- JOB-389 (owner 2026-12-22): a tip for a Helpr with no working bank is held until they add one. The
    -- profile decides, so it does not matter whether the hold row or this flip was written first.
    IF EXISTS (SELECT 1 FROM public.profiles hp WHERE hp.user_id = NEW.helper_id
                AND (hp.stripe_account_id IS NULL OR hp.stripe_payouts_enabled IS FALSE)) THEN
      v_msg := 'It is saved for you, for "' || COALESCE(v_job_title, 'your work') || '". Add your bank and we send it.';
      v_link := '/profile?tab=payment';
    END IF;

    -- Q2329: a Helpr on a payout hold is not told "All of it is yours": the webhook pulls the tip back
    -- (holdBackPaidTip) and heldTipRepay tells them when it reaches them.
    IF EXISTS (SELECT 1 FROM public.payout_holds h WHERE h.helper_id = NEW.helper_id) THEN
      PERFORM public.log_notification(NEW.helper_id, 'financial_alerts', 'in_app', 'skipped', v_title, NEW.job_id, 'payout_hold');
      RETURN NEW;
    END IF;

    SELECT COALESCE(financial_alerts, true) INTO v_pref
    FROM public.notification_preferences WHERE user_id = NEW.helper_id;

    IF COALESCE(v_pref, true) THEN
      INSERT INTO public.notifications (user_id, title, message, type, link, job_id)
      VALUES (NEW.helper_id, v_title, v_msg, 'financial_alerts', v_link, NEW.job_id);
      PERFORM public.log_notification(NEW.helper_id, 'financial_alerts', 'in_app', 'sent', v_title, NEW.job_id);
    END IF;
  END IF;
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.notify_helper_on_tip() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.notify_helper_on_tip() TO service_role;
