-- SEQ-01 follow-up (security review 12-28): a Homes invite or Secret Santa link carries its token in the path, and
-- error_logs.tags and analytics_events.properties stored that path as it was. The app now redacts every row it sends
-- (src/lib/restInsert.ts). This does the same at the door, for older app builds and the boot page's own report, and cleans
-- what is already there. 0 of 447 error_logs and 0 of 33,104 analytics_events rows held one on 2026-12-28.
-- Same patterns as src/lib/redactInviteToken.ts. A match never spans a quote or a backslash, so jsonb text stays valid.
CREATE OR REPLACE FUNCTION public.redact_link_tokens(p_text text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path TO ''
AS $function$
  SELECT regexp_replace(
    regexp_replace(p_text,
      '((?:/|%2F)(?:rentals(?:/|%2F)invite|gift-guides(?:/|%2F)secret-santa(?:/|%2F)[a-f0-9]{10})(?:/|%2F))(?!\[redacted)[^/?#&%\s"''\\]+',
      '\1[redacted]', 'gi'),
    '((?:[?&#]|%(?:25)*(?:3F|26|23))(?:\w*token\w*|code|claim|e|sig)(?:=|%(?:25)*3D))(?!\[redacted)(?:(?!%(?:25)*2[36])[^&#\s"''<>\\])+',
    '\1[redacted]', 'gi')
$function$;
REVOKE ALL ON FUNCTION public.redact_link_tokens(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.redact_link_tokens(text) TO service_role;

CREATE OR REPLACE FUNCTION public.redact_error_log_links()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  NEW.message := public.redact_link_tokens(NEW.message);
  NEW.stack   := public.redact_link_tokens(NEW.stack);
  NEW.url     := public.redact_link_tokens(NEW.url);
  NEW.tags    := public.redact_link_tokens(NEW.tags::text)::jsonb;
  NEW.context := public.redact_link_tokens(NEW.context::text)::jsonb;
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION public.redact_error_log_links() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.redact_analytics_event_links()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  NEW.url        := public.redact_link_tokens(NEW.url);
  NEW.referrer   := public.redact_link_tokens(NEW.referrer);
  NEW.properties := public.redact_link_tokens(NEW.properties::text)::jsonb;
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION public.redact_analytics_event_links() FROM PUBLIC, anon, authenticated;

-- After the stamps and throttles (names sort last), before the alerts that copy a row elsewhere (those are AFTER INSERT).
DROP TRIGGER IF EXISTS zz_redact_links ON public.error_logs;
CREATE TRIGGER zz_redact_links BEFORE INSERT ON public.error_logs
  FOR EACH ROW EXECUTE FUNCTION public.redact_error_log_links();
DROP TRIGGER IF EXISTS zz_redact_links ON public.analytics_events;
CREATE TRIGGER zz_redact_links BEFORE INSERT ON public.analytics_events
  FOR EACH ROW EXECUTE FUNCTION public.redact_analytics_event_links();

UPDATE public.error_logs
   SET message = public.redact_link_tokens(message), stack = public.redact_link_tokens(stack), url = public.redact_link_tokens(url),
       tags = public.redact_link_tokens(tags::text)::jsonb, context = public.redact_link_tokens(context::text)::jsonb
 WHERE concat_ws(' ', message, stack, url, tags::text, context::text)
       IS DISTINCT FROM public.redact_link_tokens(concat_ws(' ', message, stack, url, tags::text, context::text));
UPDATE public.analytics_events
   SET url = public.redact_link_tokens(url), referrer = public.redact_link_tokens(referrer),
       properties = public.redact_link_tokens(properties::text)::jsonb
 WHERE concat_ws(' ', url, referrer, properties::text)
       IS DISTINCT FROM public.redact_link_tokens(concat_ws(' ', url, referrer, properties::text));
