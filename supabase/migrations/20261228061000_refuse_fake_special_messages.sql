-- SEQ-04 (security audit 12-27): a chat message that starts like the app's own location or photo message must BE one.
-- "📍 Location: https://any-site.example/login" was drawn as "View location on map" and opened that site; "📷 https://..."
-- made the reader's phone fetch the sender's picture. The app now draws only the real ones; this stops the fake ones
-- reaching an older app build too. 0 rows used either form on 2026-12-28.
-- What a message starts like is read with every space and unseen character taken out: an address parser drops a tab or
-- a line break wherever it stands ("ht<tab>tps:"), and trims a no-break space or a byte order mark.
-- Same patterns as src/lib/chatSpecialMessages.ts (src/lib/chatSpecialMessages.test.ts holds the two together).
CREATE OR REPLACE FUNCTION public.is_fake_special_message(p_content text)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
SET search_path TO ''
AS $function$
  SELECT CASE
    WHEN regexp_replace(p_content, '[^[:alnum:]:/.📍]+', '', 'g') ~* '^📍location:' THEN
      btrim(p_content, E' \t\r\n') !~ '^📍 Location: (https://maps\.google\.com/\?q=)?-?[0-9]{1,3}\.[0-9]{1,8},-?[0-9]{1,3}\.[0-9]{1,8}$'
    WHEN regexp_replace(p_content, '[^[:alnum:]:/.📷]+', '', 'g') ~* '^📷https?:' THEN
      btrim(p_content, E' \t\r\n') !~ '^📷 https://fncmgoasalhdgfwzhsqa\.supabase\.co/storage/v1/object/[^[:space:]]+([[:space:]]|$)'
    ELSE false
  END
$function$;

REVOKE ALL ON FUNCTION public.is_fake_special_message(text) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.refuse_fake_special_message()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF public.is_fake_special_message(NEW.content) THEN
    RAISE EXCEPTION 'To share a place or a photo, use the buttons beside the message box.'
      USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.refuse_fake_special_message() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS refuse_fake_special_message_trg ON public.messages;
CREATE TRIGGER refuse_fake_special_message_trg
  BEFORE INSERT OR UPDATE OF content ON public.messages
  FOR EACH ROW EXECUTE FUNCTION public.refuse_fake_special_message();
