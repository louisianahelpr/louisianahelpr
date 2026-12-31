-- Q2912, first half: a crash report had no size limit. Anyone, signed in or not, may add a row to error_logs, and the
-- limit was on the number of rows a minute only, so one visitor could fill the table with very large rows that stay 30 days.
--
-- A row written by a browser or the app is now shortened as it is saved. It is never dropped and never refused: a long
-- crash is still a crash. Prod, read 2026-12-31 (428 rows): the longest message was 1,000 characters (the app's own cut),
-- stack 909, url 82, user agent 276; tags 250 bytes, context 1,553. Every limit below is above those and above what
-- src/lib/errorLogger.ts sends (1,000 / 4,000 / 500 / 500), so an ordinary report is saved exactly as before.
--   message 2,000 characters, stack 8,000, url 1,000, user agent 1,000; context 8,000 bytes, tags 4,000 bytes.
-- url, user agent and tags are included because the large text would otherwise just move there.
--   context over its limit: { shortened, bytes, start }, where start is the first 4,000 characters of what was sent.
--   tags over their limit: at most 20 are kept, those the alerts read first, each value cut to 200 characters.
-- tags.shortened names what was cut, so a reader never takes a cut report for a whole one.
--
-- Rows our own servers and database functions write are left alone (as throttle_client_error_log does): some are read
-- back by a value inside context to avoid telling twice, and a cut there would repeat the alert.
-- There is still no 24-hour limit on the number of rows: that is the second half of Q2912.
--
-- REPLAY-SAFETY: CREATE OR REPLACE, DROP TRIGGER IF EXISTS. No row already saved is changed.
-- Proof: src/test/pglite/errorLogRowSize.pglite.mjs. Guard: src/test/errorLogRowSize.test.ts.

-- Give up after 3s rather than queue every report behind a long query; the deploy fails and can be re-run.
SET lock_timeout = '3s';

CREATE OR REPLACE FUNCTION public.shorten_client_error_log()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $fn$
DECLARE
  v_message_chars    CONSTANT int := 2000;
  v_stack_chars      CONSTANT int := 8000;
  v_url_chars        CONSTANT int := 1000;
  v_user_agent_chars CONSTANT int := 1000;
  v_context_bytes    CONSTANT int := 8000;
  v_context_start    CONSTANT int := 4000;
  v_tags_bytes       CONSTANT int := 4000;
  v_tag_count        CONSTANT int := 20;
  v_tag_key_chars    CONSTANT int := 60;
  v_tag_value_chars  CONSTANT int := 200;
  v_cut text[] := '{}';
BEGIN
  -- Stamped by trg_error_logs_00_stamp_origin, which runs just before this; a client cannot claim 'server'.
  IF coalesce(NEW.tags ->> 'origin', '') <> 'client' THEN
    RETURN NEW;
  END IF;

  IF length(NEW.message) > v_message_chars THEN
    NEW.message := left(NEW.message, v_message_chars);
    v_cut := v_cut || 'message'::text;
  END IF;
  IF length(NEW.stack) > v_stack_chars THEN
    NEW.stack := left(NEW.stack, v_stack_chars);
    v_cut := v_cut || 'stack'::text;
  END IF;
  IF length(NEW.url) > v_url_chars THEN
    NEW.url := left(NEW.url, v_url_chars);
    v_cut := v_cut || 'url'::text;
  END IF;
  IF length(NEW.user_agent) > v_user_agent_chars THEN
    NEW.user_agent := left(NEW.user_agent, v_user_agent_chars);
    v_cut := v_cut || 'user_agent'::text;
  END IF;

  IF octet_length(NEW.context::text) > v_context_bytes THEN
    NEW.context := jsonb_build_object(
      'shortened', true,
      'bytes', octet_length(NEW.context::text),
      'start', left(NEW.context::text, v_context_start));
    v_cut := v_cut || 'context'::text;
  END IF;

  IF octet_length(NEW.tags::text) > v_tags_bytes THEN
    SELECT jsonb_object_agg(k.key, k.value) INTO NEW.tags FROM (
      SELECT t.key,
             CASE WHEN length(t.value::text) <= v_tag_value_chars THEN t.value
                  ELSE to_jsonb(left(t.value #>> '{}', v_tag_value_chars)) END AS value
        FROM jsonb_each(NEW.tags) t
       WHERE length(t.key) <= v_tag_key_chars
       ORDER BY array_position(ARRAY['origin', 'source', 'area', 'screen', 'automated', 'seed', 'kind', 'job', 'job_id',
                                     'queue', 'claimed_source', 'claimed_severity', 'claimed_tags'], t.key) NULLS LAST, t.key
       LIMIT v_tag_count) k;
    v_cut := v_cut || 'tags'::text;
  END IF;

  IF cardinality(v_cut) > 0 THEN
    NEW.tags := jsonb_set(NEW.tags, '{shortened}', to_jsonb(array_to_string(v_cut, ',')), true);
  END IF;
  RETURN NEW;
END;
$fn$;

COMMENT ON FUNCTION public.shorten_client_error_log() IS
  'Q2912: BEFORE INSERT on error_logs. Shortens an oversized client-origin row (message, stack, url, user_agent, context, tags) to a fixed size and names what was cut in tags.shortened. Never drops or refuses a row; server rows are untouched.';

REVOKE ALL ON FUNCTION public.shorten_client_error_log() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.shorten_client_error_log() TO service_role;

-- Same-timing triggers fire in name order: after 00_stamp_origin (it says whose row this is), before the triggers that
-- read or search the text (00_z_retired_relation, 01_throttle, zz_redact_links) and the alerts that copy it.
DROP TRIGGER IF EXISTS trg_error_logs_00_stamp_size ON public.error_logs;
CREATE TRIGGER trg_error_logs_00_stamp_size
  BEFORE INSERT ON public.error_logs
  FOR EACH ROW EXECUTE FUNCTION public.shorten_client_error_log();

RESET lock_timeout;
