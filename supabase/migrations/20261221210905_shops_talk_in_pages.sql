-- SHO-414 (Shops audit): an open shop chat asked for its whole history again every 15 seconds. This reads one part of it:
--   no argument      the newest 100 messages, with has_earlier when there are more
--   p_before (id)    the 100 messages before that one ("Show earlier")
--   p_after (time)   only the messages after the newest one the screen already holds (the 15 second check)
-- It adds nothing to who may read a chat: shops_talk_view (called as the caller, SECURITY INVOKER) still decides that,
-- the Shops switch and its open-order exception included, and still writes every line of the answer. So a later change to
-- what a message carries reaches this read with no edit here. Read only; safe to run again.
CREATE OR REPLACE FUNCTION public.shops_talk_page(p_talk_id uuid, p_before uuid DEFAULT NULL, p_after timestamptz DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  c_page constant int := 100;
  v_view jsonb := public.shops_talk_view(p_talk_id);
  v_all jsonb := COALESCE(v_view -> 'messages', '[]'::jsonb);
  v_end int := jsonb_array_length(v_all);   -- how many messages lie before the end of the asked part
  v_part jsonb;
BEGIN
  IF p_after IS NOT NULL THEN
    -- One minute of overlap: a message is stamped when its send starts, so one that finished late can carry an earlier
    -- time than the newest one held. The screen joins the parts by message id, so the overlap never shows twice.
    SELECT COALESCE(jsonb_agg(e.m ORDER BY e.n), '[]'::jsonb) INTO v_part
      FROM jsonb_array_elements(v_all) WITH ORDINALITY AS e(m, n)
     WHERE (e.m ->> 'created_at')::timestamptz > p_after - interval '1 minute';
    -- has_earlier stays null: this part says nothing about what lies before what the screen holds.
    RETURN v_view || jsonb_build_object('messages', v_part, 'has_earlier', NULL);
  END IF;
  IF p_before IS NOT NULL THEN
    -- A message that is not in this chat gives an empty part, never a refusal that says whether it exists.
    v_end := COALESCE((SELECT e.n::int - 1 FROM jsonb_array_elements(v_all) WITH ORDINALITY AS e(m, n)
                        WHERE e.m ->> 'id' = p_before::text), 0);
  END IF;
  SELECT COALESCE(jsonb_agg(e.m ORDER BY e.n), '[]'::jsonb) INTO v_part
    FROM jsonb_array_elements(v_all) WITH ORDINALITY AS e(m, n)
   WHERE e.n <= v_end AND e.n > v_end - c_page;
  RETURN v_view || jsonb_build_object('messages', v_part, 'has_earlier', v_end > c_page);
END;
$fn$;
REVOKE ALL ON FUNCTION public.shops_talk_page(uuid, uuid, timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_talk_page(uuid, uuid, timestamptz) TO authenticated, service_role;
