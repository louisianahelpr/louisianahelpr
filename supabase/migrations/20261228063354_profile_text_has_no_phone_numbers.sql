-- PRO-13 (audit 2026-12-27): "About you" refused a phone number, but "Something else you help with", Area, the business
-- name and the member's own name took one and showed it on their public page. The same check now covers all of them.
--
-- 0 members have contact details in any of these today (read 2026-12-28), so nobody's next save is blocked. On INSERT only
-- the bio is checked, as before: a sign-up must not fail over a name typed at another service.
--
-- REPLAY-SAFE: CREATE OR REPLACE, trigger dropped and made again. MONEY: none.
-- Proof: src/test/pglite/profileRules1227.pglite.mjs (3x; NEW_MIGRATION=skip red).

CREATE OR REPLACE FUNCTION public.reject_contact_leak_in_profile()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE
  v_reason text;
  v_field record;
BEGIN
  IF TG_OP = 'INSERT' OR NEW.bio IS DISTINCT FROM OLD.bio THEN
    v_reason := public.contact_leak_reason(NEW.bio);
    IF v_reason IS NOT NULL THEN
      RAISE EXCEPTION USING
        ERRCODE = 'check_violation',
        MESSAGE = v_reason || ' in your bio. Keep contact details and payment off your profile; hiring and payment happen in the app.';
    END IF;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    FOR v_field IN
      SELECT * FROM (VALUES
        (NEW.skills, OLD.skills, 'what you help with'),
        (NEW.location, OLD.location, 'your area'),
        (NEW.business_name, OLD.business_name, 'your business name'),
        (NEW.full_name, OLD.full_name, 'your name')
      ) AS f(now_text, was_text, label)
    LOOP
      IF v_field.now_text IS DISTINCT FROM v_field.was_text THEN
        v_reason := public.contact_leak_reason(v_field.now_text);
        -- A person can be called Zelle: in a name only a phone number or an email counts (contact_leak_reason looks for
        -- those two first).
        IF v_reason IS NOT NULL
           AND (v_field.label <> 'your name' OR v_reason IN ('Phone number detected', 'Email address detected')) THEN
          RAISE EXCEPTION USING
            ERRCODE = 'check_violation',
            MESSAGE = v_reason || ' in ' || v_field.label || '. Keep contact details and payment off your profile; hiring and payment happen in the app.';
        END IF;
      END IF;
    END LOOP;
  END IF;

  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION public.reject_contact_leak_in_profile() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_reject_contact_leak_in_profile ON public.profiles;
CREATE TRIGGER trg_reject_contact_leak_in_profile
  BEFORE INSERT OR UPDATE OF bio, skills, location, business_name, full_name ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.reject_contact_leak_in_profile();
