-- SHO-386 (Shops audit 12-03, fix queue Q1-25): nobody could block anyone from a shop chat.
--
-- Before: the server honoured blocks (shops_send_talk_message and shops_open_* refuse talk_blocked, and
-- shops_talk_view shows the chat as closed), but no Shops screen could create one. A shop owner sees only the
-- shopper's first name and never their id, so they could not even reach a profile to block from. A harassed owner's
-- only tool was Report, while the shopper could keep sending (30 messages an hour, a push every 15 minutes).
--
-- Now: shops_block_talk_other(p_talk_id) blocks the OTHER side of the caller's own chat. The buyer's other side is the
-- shop's owner (shops.owner_id); the shop's other side is the chat's buyer (shop_talks.buyer_id). It resolves both on
-- the server and never returns an id. The block goes through public.block_user_and_settle, exactly as
-- declutter_block_wanted_poster does (20261103050349), so shared jobs and their fees follow the one block rule; when
-- the two share a job it refuses with talk_block_shared_job and nothing changes (the job's own Block shows any fee
-- first). A stranger to the chat, or a chat id that does not exist, gets talk_not_found.
-- Behind the shops switch (require_feature). A banned caller may still block (block_user_and_settle keeps the block
-- and settles nothing, Q281/Q301).
-- MONEY: indirectly (block_user_and_settle's job settlement, unchanged here; lh-authz-rls). AUTHZ: SECURITY DEFINER,
--   EXECUTE for authenticated and service_role only.
-- REPLAY-SAFE: CREATE OR REPLACE; grants by role name.
-- Proof: src/test/pglite/shopsBlockFromTalk.pglite.mjs (applied 3x; NEW_MIGRATION=skip is red).

CREATE OR REPLACE FUNCTION public.shops_block_talk_other(p_talk_id uuid)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_side text;
  v_other uuid;
  v_result jsonb;
BEGIN
  PERFORM public.require_feature('shops');
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  v_side := public.shop_talk_side(p_talk_id, v_uid);
  IF v_side IS NULL THEN
    RAISE EXCEPTION 'talk_not_found' USING ERRCODE = 'PT404';
  END IF;
  SELECT CASE WHEN v_side = 'buyer' THEN s.owner_id ELSE t.buyer_id END INTO v_other
    FROM public.shop_talks t JOIN public.shops s ON s.id = t.shop_id
   WHERE t.id = p_talk_id;
  IF v_other IS NULL OR v_other = v_uid THEN
    RAISE EXCEPTION 'talk_not_found' USING ERRCODE = 'PT404';
  END IF;
  v_result := public.block_user_and_settle(v_other, 'Blocked from a shop chat');
  IF jsonb_array_length(COALESCE(v_result -> 'settled', '[]'::jsonb)) > 0 THEN
    RAISE EXCEPTION 'talk_block_shared_job' USING ERRCODE = 'P0001';
  END IF;
  RETURN 'blocked';
END;
$fn$;
REVOKE ALL ON FUNCTION public.shops_block_talk_other(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_block_talk_other(uuid) TO authenticated, service_role;
