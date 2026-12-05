-- shop_state_ok_for: a NULL viewer is refused (Q140 class check, train ftux-1203).
--
-- 20261203154420 added shop_state_ok_for(shop, viewer) as an allow check (every shop chat RPC does
-- IF NOT shop_state_ok_for(...) THEN refuse). The db-smoke class check (scripts/ci/null-arg-validators.sql)
-- requires an allow check to answer exactly FALSE when any argument is NULL. A NULL shop already did (COALESCE
-- over no row), but a NULL viewer answered TRUE for any ordinary shop. Every caller (shops_open_talk,
-- shops_send_talk_message, shops_talk_view, shops_open_order_talk, shops_open_request_talk) raises
-- not_authenticated on a NULL auth.uid() before it calls this, so no real call changes: the helper now just
-- fails closed on its own instead of leaning on its callers.
--
-- Body restated from 20261203154420 with only the CHANGED line different. Grants as that file left them.
-- Replay-safe: CREATE OR REPLACE only. Proof: src/test/pglite/nullArgNeverAllows.pglite.mjs (the class check).
CREATE OR REPLACE FUNCTION public.shop_state_ok_for(p_shop_id uuid, p_viewer uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
  -- CHANGED: a NULL viewer (no signed-in caller) is FALSE, never the public answer.
  SELECT p_viewer IS NOT NULL AND COALESCE((
    SELECT s.hidden_at IS NULL
       AND public.shop_owner_in_good_standing(s.owner_id)
       AND (NOT s.is_seed
            OR NOT public.seed_jobs_hidden_publicly()
            OR (p_viewer IS NOT NULL AND NOT public.seed_hidden_for(p_viewer)))
      FROM public.shops s WHERE s.id = p_shop_id), false);
$fn$;
REVOKE ALL ON FUNCTION public.shop_state_ok_for(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.shop_state_ok_for(uuid, uuid) TO service_role;
