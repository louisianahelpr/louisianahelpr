-- SHO-405 (Shops deep audit 12-03): the Messages badge read the member's whole shop chat list (shops_my_talks) on every
-- signed-in page, only to count the unread ones, on top of the badge read every page already makes (my_badge_reads).
--
--   1. public.shop_talks_unread_count(): how many of the caller's own shop chats (as the shopper or as the shop) have a
--      last message from the other side that the caller has not read. The same rule as shops_my_talks' `unread`, and the
--      same switch rule: with Shops off it counts only for a member who still has an open order.
--   2. public.my_badge_reads: a 'shop_talks_unread' section, [{"unread": n}]. Patched where it stands (whichever version
--      is live is kept), once.
--
-- Rollback: restate my_badge_reads without the section and drop the helper; the app then reads shops_my_talks again.
-- Replay-safe. PGlite proof: src/test/pglite/shopsUnreadInBadge.pglite.mjs. Guard: src/test/badgeReadsOneRequest.test.ts.

CREATE OR REPLACE FUNCTION public.shop_talks_unread_count()
 RETURNS integer
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $fn$
  SELECT CASE
    WHEN (SELECT auth.uid()) IS NULL THEN 0
    WHEN NOT public.feature_enabled_for('shops') AND NOT EXISTS (
           SELECT 1 FROM public.shop_orders so
            WHERE (so.buyer_id = (SELECT auth.uid()) OR so.seller_id = (SELECT auth.uid()))
              AND so.status IN ('held', 'accepted', 'handed_over')) THEN 0
    ELSE (
      SELECT count(*)::int
        FROM public.shop_talks t
        JOIN public.shops s ON s.id = t.shop_id
        CROSS JOIN LATERAL (
          SELECT m.created_at, m.sender_side FROM public.shop_talk_messages m
           WHERE m.talk_id = t.id ORDER BY m.created_at DESC, m.id DESC LIMIT 1) last
       WHERE (t.buyer_id = (SELECT auth.uid()) OR s.owner_id = (SELECT auth.uid()))
         AND last.sender_side <> CASE WHEN t.buyer_id = (SELECT auth.uid()) THEN 'buyer' ELSE 'shop' END
         AND last.created_at > COALESCE(
               CASE WHEN t.buyer_id = (SELECT auth.uid()) THEN t.buyer_read_at ELSE t.shop_read_at END, '-infinity'::timestamptz))
  END;
$fn$;
REVOKE ALL ON FUNCTION public.shop_talks_unread_count() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shop_talks_unread_count() TO authenticated, service_role;

DO $patch$
DECLARE
  v_def text;
  v_section text := $section$  -- CHANGED 20261221209006 (SHO-405): how many of the caller's shop chats are unread, for the Messages badge.
  IF 'shop_talks_unread' = ANY (p_keys) THEN
    BEGIN
      v_part := jsonb_build_array(jsonb_build_object('unread', public.shop_talks_unread_count()));
    EXCEPTION WHEN OTHERS THEN
      v_part := NULL;
    END;
    v_out := v_out || jsonb_build_object('shop_talks_unread', v_part);
  END IF;

$section$;
BEGIN
  SELECT pg_get_functiondef('public.my_badge_reads(text[])'::regprocedure) INTO v_def;
  IF strpos(v_def, 'shop_talks_unread') > 0 THEN
    RETURN;
  END IF;
  IF strpos(v_def, '  RETURN v_out;') = 0 THEN
    RAISE EXCEPTION 'my_badge_reads: no final RETURN v_out to add shop_talks_unread before';
  END IF;
  EXECUTE replace(v_def, '  RETURN v_out;', v_section || '  RETURN v_out;');
END
$patch$;
