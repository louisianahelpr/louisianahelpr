-- Q2870 (audit 11-30 High #8 follow-up; lead decision 11-30: "record Spanish opt-ins as their own consent version"):
-- a text-alerts opt-in made from the Spanish consent box was stamped 'sms-v2', the version that names the ENGLISH
-- sentence, so the stored record did not say which words the member agreed to.
--
-- What this does:
--   1. sms_consent gains pending_consent_version: the version of the consent text shown when the member asked
--      (the request and the confirming YES / in-app code are separate calls, so the version rides on the request row).
--   2. set_sms_consent(p_opt_in, p_phone, p_lang DEFAULT 'en') (restated from 20261023181442, the newest body):
--      p_lang = 'es' stamps 'sms-v2-es' (the Spanish sentence, src/lib/smsConsent.ts SMS_CONSENT_TEXT_BEFORE_LINKS_ES),
--      anything else 'sms-v2'. The server picks the version name; the client only says which language it showed.
--      The old two-argument signature is dropped (an overload with a default would make every 2-argument call
--      ambiguous).
--   3. sms_inbound_keyword and confirm_sms_code (restated from 20261102084156, the newest bodies) stamp the request's
--      version on the opted-in row and the opt_in event (COALESCE to 'sms-v2' for a request made before this
--      migration), and every place that drops a waiting request (STOP, another account confirming the number)
--      drops its version too. Nothing else in either body changes.
-- src/test/smsAlerts.test.ts keeps the stamped versions equal to the client's; behaviour proof:
-- src/test/pglite/smsConsentSpanishVersion.pglite.mjs.
--
-- REPLAY-SAFETY: ADD COLUMN IF NOT EXISTS; DROP FUNCTION IF EXISTS on the old signature; CREATE OR REPLACE; grants re-run.

ALTER TABLE public.sms_consent ADD COLUMN IF NOT EXISTS pending_consent_version text;

DROP FUNCTION IF EXISTS public.set_sms_consent(boolean, text);

-- 2. ------------------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.set_sms_consent(p_opt_in boolean, p_phone text, p_lang text DEFAULT 'en')
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $fn$
DECLARE
  v_uid uuid := auth.uid();
  v_phone text;
  v_existing public.sms_consent;
  v_version text := CASE WHEN p_lang = 'es' THEN 'sms-v2-es' ELSE 'sms-v2' END;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_existing FROM public.sms_consent WHERE user_id = v_uid FOR UPDATE;

  IF p_opt_in IS TRUE THEN
    -- Asking for texts is behind the switch; turning them off never is.
    IF NOT public.feature_enabled_for_user('sms_alerts', v_uid) THEN
      RAISE EXCEPTION 'feature_disabled' USING ERRCODE = '42501';
    END IF;
    -- Q281: a banned account cannot START texts. Turning them OFF stays open
    -- to every account, banned or not: an opt-out must always work.
    IF public.is_caller_banned() THEN
      RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
    END IF;
    v_phone := public.sms_normalize_phone(p_phone);
    IF v_phone IS NULL THEN
      RAISE EXCEPTION 'invalid_phone' USING ERRCODE = '22023';
    END IF;
    IF v_existing.sms_opt_in AND v_existing.phone_e164 = v_phone THEN
      RETURN public.get_my_sms_consent();
    END IF;

    INSERT INTO public.sms_consent AS s (user_id, pending_phone, pending_since, pending_consent_version, updated_at)
    VALUES (v_uid, v_phone, now(), v_version, now())
    ON CONFLICT (user_id) DO UPDATE
      SET pending_phone = EXCLUDED.pending_phone,
          pending_since = now(),
          pending_consent_version = EXCLUDED.pending_consent_version,
          -- a new request makes any earlier confirmation code useless
          confirm_code = NULL, confirm_phone = NULL, confirm_sent_at = NULL,
          updated_at = now();

    INSERT INTO public.sms_consent_events (user_id, event, phone_e164, source, consent_text_version)
    VALUES (v_uid, 'opt_in_requested', v_phone, 'settings', v_version);

    PERFORM public.sms_post_to_edge(jsonb_build_object('confirm_user_id', v_uid));
  ELSE
    IF v_existing.user_id IS NOT NULL AND v_existing.sms_opt_in THEN
      INSERT INTO public.sms_consent_events (user_id, event, phone_e164, source)
      VALUES (v_uid, 'opt_out', v_existing.phone_e164, 'settings');
    END IF;
    UPDATE public.sms_consent
       SET sms_opt_in = false,
           opted_out_at = CASE WHEN sms_opt_in THEN now() ELSE opted_out_at END,
           opt_out_source = CASE WHEN sms_opt_in THEN 'settings' ELSE opt_out_source END,
           pending_phone = NULL, pending_since = NULL, pending_consent_version = NULL,
           confirm_code = NULL, confirm_phone = NULL, confirm_sent_at = NULL, updated_at = now()
     WHERE user_id = v_uid;
    -- Nothing already waiting goes out after an opt-out.
    UPDATE public.sms_messages SET status = 'skipped', reason = 'no_consent'
     WHERE user_id = v_uid AND status = 'pending';
  END IF;

  RETURN public.get_my_sms_consent();
END;
$fn$;
REVOKE ALL ON FUNCTION public.set_sms_consent(boolean, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_sms_consent(boolean, text, text) TO authenticated;

-- 3a. -----------------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.sms_inbound_keyword(p_phone text, p_action text, p_code text DEFAULT NULL)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $fn$
DECLARE
  v_phone text := public.sms_normalize_phone(p_phone);
  v_count integer := 0;
  v_user uuid;
  v_version text;
BEGIN
  IF v_phone IS NULL THEN
    RETURN 0;
  END IF;
  IF p_action = 'stop' THEN
    INSERT INTO public.sms_consent_events (user_id, event, phone_e164, source)
    SELECT user_id, 'opt_out', phone_e164, 'sms_stop'
      FROM public.sms_consent WHERE phone_e164 = v_phone AND sms_opt_in;
    UPDATE public.sms_consent
       SET sms_opt_in = false, opted_out_at = now(), opt_out_source = 'sms_stop', updated_at = now()
     WHERE phone_e164 = v_phone AND sms_opt_in;
    GET DIAGNOSTICS v_count = ROW_COUNT;
    -- A STOP also cancels any pending request for this number, and any text
    -- still waiting for it.
    UPDATE public.sms_consent SET pending_phone = NULL, pending_since = NULL, pending_consent_version = NULL, updated_at = now()
     WHERE pending_phone = v_phone;
    UPDATE public.sms_messages m SET status = 'skipped', reason = 'no_consent'
      FROM public.sms_consent s
     WHERE m.user_id = s.user_id AND s.phone_e164 = v_phone AND m.status = 'pending';
  ELSIF p_action = 'start' THEN
    IF EXISTS (SELECT 1 FROM public.sms_consent WHERE phone_e164 = v_phone AND sms_opt_in) THEN
      RETURN 0;
    END IF;
    -- The account whose confirmation text carried this code to this number,
    -- and ONLY when it is the one live confirmation for this number (Q2337).
    -- Two live confirmations to one number read the same apart from the code,
    -- so the phone's owner can answer the wrong one: when more than one
    -- account holds a live confirmation for this number, a YES confirms
    -- nobody, whatever its code. Each account can still confirm in the app
    -- with the code from its own text (confirm_sms_code below).
    IF p_code IS NOT NULL AND p_code ~ '^[0-9]{4}$'
       AND (SELECT count(*) FROM public.sms_consent
             WHERE pending_phone = v_phone AND confirm_phone = v_phone AND confirm_code IS NOT NULL
               AND confirm_sent_at > now() - interval '24 hours') = 1
       AND (SELECT count(*) FROM public.sms_consent
             WHERE pending_phone = v_phone AND confirm_phone = v_phone AND confirm_code = p_code
               AND confirm_sent_at > now() - interval '24 hours') = 1 THEN
      SELECT user_id, COALESCE(pending_consent_version, 'sms-v2') INTO v_user, v_version FROM public.sms_consent
       WHERE pending_phone = v_phone AND confirm_phone = v_phone AND confirm_code = p_code
         AND confirm_sent_at > now() - interval '24 hours';
    END IF;
    IF v_user IS NOT NULL THEN
      UPDATE public.sms_consent
         SET phone_e164 = v_phone, sms_opt_in = true, opted_in_at = now(),
             opt_in_source = 'sms_confirm', consent_text_version = v_version,
             opted_out_at = NULL, opt_out_source = NULL,
             pending_phone = NULL, pending_since = NULL, pending_consent_version = NULL,
             confirm_code = NULL, confirm_phone = NULL, confirm_sent_at = NULL, updated_at = now()
       WHERE user_id = v_user;
      INSERT INTO public.sms_consent_events (user_id, event, phone_e164, source, consent_text_version)
      VALUES (v_user, 'opt_in', v_phone, 'sms_confirm', v_version);
      -- Other accounts that asked for the same number lose their request.
      UPDATE public.sms_consent SET pending_phone = NULL, pending_since = NULL, pending_consent_version = NULL, updated_at = now()
       WHERE pending_phone = v_phone;
      RETURN 1;
    END IF;
    SELECT user_id INTO v_user FROM public.sms_consent
     WHERE phone_e164 = v_phone AND opt_out_source IN ('sms_stop', 'carrier_21610')
       AND opted_out_at > now() - interval '30 days'
     ORDER BY opted_out_at DESC LIMIT 1;
    IF v_user IS NOT NULL THEN
      UPDATE public.sms_consent
         SET sms_opt_in = true, opted_in_at = now(), opt_in_source = 'sms_start',
             opted_out_at = NULL, opt_out_source = NULL, updated_at = now()
       WHERE user_id = v_user;
      INSERT INTO public.sms_consent_events (user_id, event, phone_e164, source, consent_text_version)
      SELECT user_id, 'opt_in', phone_e164, 'sms_start', consent_text_version
        FROM public.sms_consent WHERE user_id = v_user;
      v_count := 1;
    END IF;
  ELSE
    RAISE EXCEPTION 'invalid_action %', p_action USING ERRCODE = '22023';
  END IF;
  RETURN v_count;
END;
$fn$;
REVOKE ALL ON FUNCTION public.sms_inbound_keyword(text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sms_inbound_keyword(text, text, text) TO service_role;

-- 3b. -----------------------------------------------------------------------------------------------------------
-- Answers: {status: 'confirmed'} (with the consent read), 'wrong_code', 'too_many_tries', 'phone_in_use'.
CREATE OR REPLACE FUNCTION public.confirm_sms_code(p_code text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $fn$
DECLARE
  v_uid uuid := auth.uid();
  c public.sms_consent;
  v_tries integer;
  v_version text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  IF NOT public.feature_enabled_for_user('sms_alerts', v_uid) THEN
    RAISE EXCEPTION 'feature_disabled' USING ERRCODE = '42501';
  END IF;
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  -- Same lock as sms_claim_confirmation: a code being stamped and a code being checked never interleave.
  PERFORM pg_advisory_xact_lock(hashtextextended('sms:' || v_uid::text, 0));
  SELECT * INTO c FROM public.sms_consent WHERE user_id = v_uid FOR UPDATE;
  IF c.user_id IS NULL THEN
    RETURN jsonb_build_object('status', 'wrong_code');
  END IF;

  v_tries := CASE WHEN c.confirm_tries_since > now() - interval '24 hours' THEN c.confirm_tries ELSE 0 END;
  IF v_tries >= 5 THEN
    RETURN jsonb_build_object('status', 'too_many_tries');
  END IF;

  IF p_code IS NULL OR btrim(p_code) !~ '^[0-9]{4}$'
     OR c.confirm_code IS NULL OR c.confirm_code <> btrim(p_code)
     OR c.pending_phone IS NULL OR c.confirm_phone IS DISTINCT FROM c.pending_phone
     OR c.confirm_sent_at IS NULL OR c.confirm_sent_at <= now() - interval '24 hours' THEN
    UPDATE public.sms_consent
       SET confirm_tries = v_tries + 1,
           confirm_tries_since = CASE WHEN v_tries = 0 THEN now() ELSE confirm_tries_since END
     WHERE user_id = v_uid;
    RETURN jsonb_build_object('status', 'wrong_code');
  END IF;

  IF EXISTS (SELECT 1 FROM public.sms_consent o
              WHERE o.phone_e164 = c.pending_phone AND o.sms_opt_in AND o.user_id <> v_uid) THEN
    RETURN jsonb_build_object('status', 'phone_in_use');
  END IF;

  v_version := COALESCE(c.pending_consent_version, 'sms-v2');
  UPDATE public.sms_consent
     SET phone_e164 = c.pending_phone, sms_opt_in = true, opted_in_at = now(),
         opt_in_source = 'app_code', consent_text_version = v_version,
         opted_out_at = NULL, opt_out_source = NULL,
         pending_phone = NULL, pending_since = NULL, pending_consent_version = NULL,
         confirm_code = NULL, confirm_phone = NULL, confirm_sent_at = NULL,
         confirm_tries = 0, confirm_tries_since = NULL, updated_at = now()
   WHERE user_id = v_uid;
  INSERT INTO public.sms_consent_events (user_id, event, phone_e164, source, consent_text_version)
  VALUES (v_uid, 'opt_in', c.pending_phone, 'app_code', v_version);
  -- Other accounts that asked for the same number lose their request (as a confirmed YES does).
  UPDATE public.sms_consent SET pending_phone = NULL, pending_since = NULL, pending_consent_version = NULL, updated_at = now()
   WHERE pending_phone = c.pending_phone AND user_id <> v_uid;
  RETURN jsonb_build_object('status', 'confirmed', 'consent', public.get_my_sms_consent());
END;
$fn$;
REVOKE ALL ON FUNCTION public.confirm_sms_code(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.confirm_sms_code(text) TO authenticated;
