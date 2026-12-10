-- Fix queue 12-03, packet Q4-18, finding DEC-168 (Declutter: admin problem case).
--
-- What was wrong: since 20261112060000 an order-chat message can be a photo with no words. The 'order_chat' branch of
-- declutter_admin_problem_talk returned om.body only, so the admin's case showed a photo-only message as an empty row
-- and never the photo, although the storage policy already lets an admin read a talk photo on an order with a problem.
--
-- What this does: declutter_admin_problem_talk also returns photo_path (the order-chat message's photo; NULL for the
-- handover chat, the questions, and a message with no photo). Restated from its newest definition
-- (20261103061500_homes_declutter_helpr_reads_not_found_is_404); only the lines marked CHANGED (Q4-18) differ. The
-- RETURNS TABLE shape changes, which CREATE OR REPLACE cannot do, so it is DROP FUNCTION IF EXISTS then CREATE; no SQL
-- calls it (grep of supabase/migrations: only its own definitions). The admin check stays its first statement; grants
-- restated as before (authenticated, service_role; never anon). Read only.
-- Replay-safe: DROP IF EXISTS + CREATE. Proof: src/test/pglite/declutterAdminProblemTalkPhoto.pglite.mjs (3x replay;
-- NEW_MIGRATION=skip is red). Guard: src/test/fixQueue1203/q4-18.test.tsx.

DROP FUNCTION IF EXISTS public.declutter_admin_problem_talk(uuid);
CREATE FUNCTION public.declutter_admin_problem_talk(p_problem_id uuid)
 RETURNS TABLE(kind text, side text, body text, said_at timestamp with time zone, answer text, answered_at timestamp with time zone, removed boolean, photo_path text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_order public.declutter_orders%ROWTYPE;
  v_from timestamptz;
BEGIN
  IF NOT public.has_role((SELECT auth.uid()), 'admin'::public.app_role) THEN
    RAISE EXCEPTION 'not_admin' USING ERRCODE = '42501';
  END IF;
  SELECT o.* INTO v_order
    FROM public.declutter_problems p JOIN public.declutter_orders o ON o.id = p.order_id
   WHERE p.id = p_problem_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'problem_not_found' USING ERRCODE = 'PT404';
  END IF;
  -- The order's own window: from its first line entering the cart to the payment (a talk opens only while a line is
  -- in the cart, so a chat about an earlier or later sale between the same two is not this order's).
  SELECT min(c.created_at) INTO v_from FROM public.declutter_cart_items c WHERE c.order_id = v_order.id;
  RETURN QUERY
    SELECT x.kind, x.side, x.body, x.said_at, x.answer, x.answered_at, x.removed, x.photo_path
      FROM (
        SELECT 'chat'::text AS kind,
               CASE WHEN m.sender_id = t.buyer_id THEN 'buyer' ELSE 'seller' END AS side,
               m.body, m.created_at AS said_at, NULL::text AS answer, NULL::timestamptz AS answered_at, false AS removed,
               m.id AS sort_id, NULL::text AS photo_path
          FROM public.declutter_handover_talks t
          JOIN public.declutter_handover_talk_messages m ON m.talk_id = t.id
         WHERE t.buyer_id = v_order.buyer_id AND t.seller_id = v_order.seller_id
           AND t.opened_at >= COALESCE(v_from, v_order.created_at)
           AND t.opened_at <= COALESCE(v_order.paid_at, now())
        UNION ALL
        SELECT 'question'::text,
               CASE WHEN q.asker_id = v_order.buyer_id THEN 'buyer' ELSE 'another_member' END,
               q.question, q.created_at, q.answer, q.answered_at, q.removed_at IS NOT NULL,
               q.id, NULL::text
          FROM public.declutter_questions q
         WHERE q.item_id IN (SELECT c.item_id FROM public.declutter_cart_items c WHERE c.order_id = v_order.id)
        UNION ALL
        -- D2-1: the chat after payment, this order's only (one chat per order). The side is the message's own.
        SELECT 'order_chat'::text,
               om.sender_side,
               om.body, om.created_at, NULL::text, NULL::timestamptz, false,
               -- CHANGED (Q4-18, DEC-168): the message's photo (20261112060000), so a photo-only line is not blank.
               om.id, om.photo_path
          FROM public.declutter_order_talks ot
          JOIN public.declutter_order_talk_messages om ON om.talk_id = ot.id
         WHERE ot.order_id = v_order.id
      ) x
     ORDER BY x.said_at, x.sort_id;
END;
$fn$;

REVOKE ALL ON FUNCTION public.declutter_admin_problem_talk(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_admin_problem_talk(uuid) TO authenticated, service_role;
