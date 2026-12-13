-- Owner 2026-12-12 (pop-up, DEC-490, owner question S4): a Messages -> Declutter row's second line read
-- "[Paid] You bought this · The seller wrote last", so a member with several order chats could not tell who a chat was
-- with or what was said without opening each one. The owner chose: the second line is the other person's name, in the
-- same "Eli H." form the seller notices use, then the first 60 characters of the last message ("Sent a photo" for a
-- photo). The row could not draw that: declutter_my_order_talks() (newest body: 20261124192812) returned no name and
-- no message words, by design at the time (20261030004216; the lead's note on #138).
--
-- FIX. declutter_my_order_talks() now also returns, per row:
--   other_name  the OTHER side's name through declutter_talk_who (20261211190100), the same words the chat notices
--               use: member_display_name (first name + last initial, never the full name), or "The seller" / "The
--               buyer" when either side blocked the other or either is banned (declutter_names_hidden, as every other
--               Declutter card and notice; money/authz review of this change) or their profile has no name; and NULL
--               when the other side deleted their account (declutter_orders.buyer_id / seller_id are set NULL then,
--               20261021204947): the app says "Former member".
--   last_text   the last message's first 60 characters, runs of whitespace folded to one space; NULL for a photo
--               message (its body is '', 20261112060000).
--   last_photo  true when the last message is a photo with no words.
-- Nothing else changes: still the caller's own orders only (buyer or seller = auth.uid()), still no person's id, the
-- same 50-row cap and order, the same columns as before. No new table access for any role: the function was already
-- SECURITY DEFINER and reads profiles.full_name only through declutter_talk_who. Grants restated unchanged.
-- Replay-safe: CREATE OR REPLACE, same signature and return type (jsonb). Proof (applied 3x):
-- src/test/pglite/declutterOrderTalksNamePreview.pglite.mjs. Guard: src/test/declutterOwnerDecisions1212.test.tsx.
CREATE OR REPLACE FUNCTION public.declutter_my_order_talks()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  RETURN COALESCE((
    SELECT jsonb_agg(row_to_json(x)::jsonb ORDER BY x.last_at DESC, x.order_id)
      FROM (
        SELECT o.id AS order_id,
               s.side AS side,
               first_item.title AS title,
               (SELECT p.storage_path FROM public.declutter_item_photos p
                 WHERE p.item_id = first_item.id ORDER BY p.position, p.id LIMIT 1) AS photo_path,
               last.created_at AS last_at,
               last.sender_side = s.side AS last_mine,
               (public.declutter_order_talk_until(o.id) > now() AND o.buyer_id IS NOT NULL AND o.seller_id IS NOT NULL
                AND NOT public.are_users_blocked(o.buyer_id, o.seller_id)) AS open,
               (last.sender_side IS DISTINCT FROM s.side
                AND (s.my_read_at IS NULL OR last.created_at > s.my_read_at)) AS unread,
               o.status AS stage,
               -- CHANGED (owner 2026-12-12): the other side's name, first name + last initial, hidden across a block
               -- or a ban ("The seller" / "The buyer"); NULL once they left.
               CASE WHEN s.other_id IS NULL THEN NULL
                    ELSE public.declutter_talk_who(s.other_id, v_uid, CASE WHEN s.side = 'buyer' THEN 'seller' ELSE 'buyer' END)
               END AS other_name,
               -- CHANGED (owner 2026-12-12): the last message's first 60 characters; a photo has none.
               CASE WHEN btrim(last.body) = '' THEN NULL
                    ELSE left(btrim(regexp_replace(last.body, '\s+', ' ', 'g')), 60)
               END AS last_text,
               (btrim(last.body) = '' AND last.photo_path IS NOT NULL) AS last_photo
          FROM public.declutter_order_talks t
          JOIN public.declutter_orders o ON o.id = t.order_id
          CROSS JOIN LATERAL (
            SELECT d.side,
                   CASE WHEN d.side = 'buyer' THEN t.buyer_read_at ELSE t.seller_read_at END AS my_read_at,
                   CASE WHEN d.side = 'buyer' THEN o.seller_id ELSE o.buyer_id END AS other_id
              FROM (SELECT public.declutter_order_side(o.buyer_id, o.seller_id, v_uid) AS side) d) s
          CROSS JOIN LATERAL (
            SELECT m.created_at, m.sender_side, m.body, m.photo_path FROM public.declutter_order_talk_messages m
             WHERE m.talk_id = t.id ORDER BY m.created_at DESC, m.id DESC LIMIT 1) last
          LEFT JOIN LATERAL (
            SELECT i.id, i.title FROM public.declutter_cart_items c JOIN public.declutter_items i ON i.id = c.item_id
             WHERE c.order_id = o.id ORDER BY c.created_at, c.id LIMIT 1) first_item ON true
         WHERE o.buyer_id = v_uid OR o.seller_id = v_uid
         ORDER BY last.created_at DESC
         LIMIT 50) x), '[]'::jsonb);
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_my_order_talks() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_my_order_talks() TO authenticated, service_role;
