-- BDQ-05 (backend audit 12-27), the texts: a member's text got one try. When Twilio answered "too many" (429) or was down
-- (5xx) at that moment, the text was marked failed and never sent.
--
-- Now such a text goes back in line and is tried again 5 and 10 minutes later, three tries in all. Only when Twilio
-- ANSWERED that it did not take it: a call that broke off with no answer may have gone out, so it still ends there and
-- nobody gets the same text twice. Each new try passes every check in sms_claim_due again (read meanwhile, opted out,
-- quiet hours, too old), and the confirmation and owner texts are never put back (they have no notice behind them).
--
-- sms_record_result is restated from its only definition (20261021193738). New: p_status 'retry', the tries column.
-- Grants restated unchanged. Replay-safe. MONEY: at most two more tries of a text that was not sent. AUTHZ: none changes.
-- Proof: src/test/pglite/smsSecondTry.pglite.mjs. Guard: src/test/edge/sms-alerts.test.ts.
ALTER TABLE public.sms_messages ADD COLUMN IF NOT EXISTS tries smallint NOT NULL DEFAULT 0;

CREATE OR REPLACE FUNCTION public.sms_record_result(
  p_sms_id uuid, p_status text, p_provider_sid text, p_error_code text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $fn$
DECLARE
  v_user uuid;
BEGIN
  IF p_status NOT IN ('sent', 'failed', 'retry') THEN
    RAISE EXCEPTION 'invalid_status %', p_status USING ERRCODE = '22023';
  END IF;
  -- ADDED 20261230003210 (BDQ-05): back in line, twice at most. The third failure is final, below.
  IF p_status = 'retry' THEN
    UPDATE public.sms_messages
       SET status = 'pending', reason = 'provider_busy', provider_error_code = left(p_error_code, 32),
           tries = tries + 1, due_at = now() + make_interval(mins => 5 * (tries + 1))
     WHERE id = p_sms_id AND status = 'queued' AND notification_id IS NOT NULL AND tries < 2
    RETURNING user_id INTO v_user;
    IF v_user IS NOT NULL THEN
      RETURN true;
    END IF;
    p_status := 'failed';
  END IF;
  UPDATE public.sms_messages
     SET status = p_status,
         provider_sid = left(p_provider_sid, 64),
         provider_error_code = left(p_error_code, 32),
         sent_at = CASE WHEN p_status = 'sent' THEN now() ELSE NULL END
   WHERE id = p_sms_id AND status = 'queued'
  RETURNING user_id INTO v_user;
  IF v_user IS NULL THEN
    RETURN false;
  END IF;
  IF p_error_code = '21610' THEN
    INSERT INTO public.sms_consent_events (user_id, event, phone_e164, source)
    SELECT user_id, 'opt_out', phone_e164, 'carrier_21610'
      FROM public.sms_consent WHERE user_id = v_user AND sms_opt_in;
    UPDATE public.sms_consent
       SET sms_opt_in = false, opted_out_at = now(), opt_out_source = 'carrier_21610', updated_at = now()
     WHERE user_id = v_user AND sms_opt_in;
  END IF;
  RETURN true;
END;
$fn$;
REVOKE ALL ON FUNCTION public.sms_record_result(uuid, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sms_record_result(uuid, text, text, text) TO service_role;
