-- FTU-0461 (first-time user audit 12-03, fix queue Q4-16).
--
-- Before: contact_leak_reason refused "dm me" and "hit me up" on their own as 'Off-platform payment intent
-- detected', so "hit me up when you're close" was hidden from the other person and the sender was flagged, with no
-- contact detail and no payment talk in it.
--
-- After, restated from the NEWEST definition (20261030150556_contact_leak_call_me_spanish) changing only:
--   1. "dm me" and "hit me up" leave the off-platform-intent alternation. Beside a phone number or email the phone
--      and email checks above still refuse the message ("dm me 504-555-0100"), the same rule "call me" follows.
-- The client scanner (src/lib/messageScanner.ts) changes in the same commit: those phrases warn only beside a
-- phone number or email, labelled "Looks like contact info".
-- Grants restated as before (authenticated and service_role, never anon or PUBLIC). Replay-safe: CREATE OR REPLACE.
-- Applied 3x in PGlite (src/test/pglite/contactLeakDmMeHitMeUp.pglite.mjs).
CREATE OR REPLACE FUNCTION public.contact_leak_reason(p_text text)
 RETURNS text
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
DECLARE
  v_norm text;
  v_tokens text;
BEGIN
  IF p_text IS NULL OR btrim(p_text) = '' THEN
    RETURN NULL;
  END IF;

  -- NFKC: math, fullwidth and other compatibility digits and letters become
  -- plain ASCII. The translate is kept for any form NFKC leaves alone.
  v_norm := translate(normalize(p_text, NFKC), '０１２３４５６７８９', '0123456789');

  -- App-generated location share ("📍 Location: lat,lng", both rounded to 6
  -- decimals). Checked first and exits early: a message that is exactly this
  -- shape can never also be a phone number, email, or off-platform-payment phrase.
  IF v_norm ~ '^📍 Location: -?[0-9]{1,3}\.[0-9]{6},-?[0-9]{1,3}\.[0-9]{6}$' THEN
    RETURN NULL;
  END IF;

  -- Number words read as their digit, for the spaced-digit rule only.
  v_tokens := regexp_replace(lower(v_norm), '\mzero\M|\moh\M', '0', 'g');
  v_tokens := regexp_replace(v_tokens, '\mone\M', '1', 'g');
  v_tokens := regexp_replace(v_tokens, '\mtwo\M', '2', 'g');
  v_tokens := regexp_replace(v_tokens, '\mthree\M', '3', 'g');
  v_tokens := regexp_replace(v_tokens, '\mfour\M', '4', 'g');
  v_tokens := regexp_replace(v_tokens, '\mfive\M', '5', 'g');
  v_tokens := regexp_replace(v_tokens, '\msix\M', '6', 'g');
  v_tokens := regexp_replace(v_tokens, '\mseven\M', '7', 'g');
  v_tokens := regexp_replace(v_tokens, '\meight\M', '8', 'g');
  v_tokens := regexp_replace(v_tokens, '\mnine\M', '9', 'g');
  -- Messages audit M3: the Spanish number words too.
  v_tokens := regexp_replace(v_tokens, '\mcero\M', '0', 'g');
  v_tokens := regexp_replace(v_tokens, '\muno\M', '1', 'g');
  v_tokens := regexp_replace(v_tokens, '\mdos\M', '2', 'g');
  v_tokens := regexp_replace(v_tokens, '\mtres\M', '3', 'g');
  v_tokens := regexp_replace(v_tokens, '\mcuatro\M', '4', 'g');
  v_tokens := regexp_replace(v_tokens, '\mcinco\M', '5', 'g');
  v_tokens := regexp_replace(v_tokens, '\mseis\M', '6', 'g');
  v_tokens := regexp_replace(v_tokens, '\msiete\M', '7', 'g');
  v_tokens := regexp_replace(v_tokens, '\mocho\M', '8', 'g');
  v_tokens := regexp_replace(v_tokens, '\mnueve\M', '9', 'g');

  IF v_norm ~* '(^|[^0-9])(1[^0-9a-zA-Z]{0,4})?[0-9]{3}[^0-9a-zA-Z]{0,4}[0-9]{3}[^0-9a-zA-Z]{0,4}[0-9]{4}(?![0-9])|[0-9]{3}[^0-9a-zA-Z]{1,4}[0-9]{3}[^0-9a-zA-Z]{1,4}[0-9]{4}' THEN
    RETURN 'Phone number detected';
  ELSIF v_tokens ~ '(^|[^0-9])[0-9]([^0-9a-z]{1,3}[0-9]){9}(?![0-9])' THEN
    RETURN 'Phone number detected';
  ELSIF v_norm ~* '(zero|one|two|three|four|five|six|seven|eight|nine|oh|cero|uno|dos|tres|cuatro|cinco|seis|siete|ocho|nueve)([^a-z0-9]+(zero|one|two|three|four|five|six|seven|eight|nine|oh|cero|uno|dos|tres|cuatro|cinco|seis|siete|ocho|nueve)){6,}' THEN
    RETURN 'Phone number detected';
  ELSIF v_norm ~* '[a-z0-9._]+@[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}' THEN
    RETURN 'Email address detected';
  ELSIF v_norm ~* '\mvenmo\M|\mcashapp\M|\mcash app\M|\mzelle\M|\mpaypal\M|\mapple\s*pay\M|\mgoogle\s*pay\M|\mcrypto\M|\mbitcoin\M|\mbtc\M|\meth\M' THEN
    RETURN 'Off-platform payment service mentioned';
  ELSIF v_norm ~* '\mpay me direct\M|\moff the app\M|\moutside the app\M|\mskip the fee\M|\mavoid the fee\M|\mcash only\M|\min cash\M|\mwhatsapp\M|\mtelegram\M|\mcontact me at\M|\mreach me at\M|\msend money to\M|\mpay outside\M' THEN
    RETURN 'Off-platform payment intent detected';
  END IF;

  RETURN NULL;
END;
$function$;

REVOKE ALL ON FUNCTION public.contact_leak_reason(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.contact_leak_reason(text) TO authenticated, service_role;
