-- FTU-1147 (fix queue 12-03 Q3-15, review; merged under DEC-167): the order chat says "Only you two can read this",
-- but a seller's manager reads it too.
--
-- Manager mode (20261101181005) lets a seller give one person the 'messages' part (can_messages). That person reads
-- and writes every order chat of the seller (declutter_manage 'order_talk_view' / 'send_order_message'), and the
-- buyer sees their messages labelled "Dana (helping Kaci)" (declutter_manager_message_labels). Nothing told the
-- buyer before that, so the chat's "Only you two can read this" line was false for a managed seller. No read
-- answered "does this order's seller have someone who can read the chat": the labels only cover messages a manager
-- already wrote.
--
-- Fix: declutter_order_talk_helper(p_order_id) returns the first name of the seller's ACTIVE manager with the
-- 'messages' part on (at most one open grant per seller: declutter_manager_grants_one_open), or NULL. The order chat
-- adds "{name} helps the seller and can read it." under its rule line.
--   * Only the order's buyer or seller gets an answer; anyone else (and a signed-out caller) gets NULL, the same as
--     "no manager", so it says nothing about orders that are not the caller's.
--   * Behind 'declutter' and 'declutter_manager' (require_feature first), like every manager-mode read; the client
--     asks only while the switch is on for the viewer (useFeature, as useManagerLabels does).
--   * The name goes through declutter_manager_first_name (the masked first word), as the labels do.
--   * STABLE, writes nothing.
--   * A NULL uid is refused by the buyer/seller match itself (NULL = x is never true), not by an early
--     `IF v_uid IS NULL ... RETURN NULL`, which the null-uid trust check (shape A) flags.
--
-- REPLAY-SAFETY: a new function; it reads tables created by 20261101181005 and earlier, and calls functions created
-- there. Nothing here depends on a later migration.
-- Proof: src/test/pglite/declutterOrderTalkHelper.pglite.mjs (applied 3x; refusal for an ordinary account shown).

CREATE OR REPLACE FUNCTION public.declutter_order_talk_helper(p_order_id uuid)
 RETURNS text
 LANGUAGE plpgsql
 STABLE
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_seller uuid;
BEGIN
  PERFORM public.require_feature('declutter');
  PERFORM public.require_feature('declutter_manager');
  -- No bare `v_uid IS NULL` early return (scripts/ci/null-uid-trust.sql, shape A): a signed-out caller's NULL
  -- uid matches neither buyer_id nor seller_id below, so v_seller stays NULL and the caller gets NULL anyway.
  IF p_order_id IS NULL THEN
    RETURN NULL;
  END IF;
  SELECT o.seller_id INTO v_seller
    FROM public.declutter_orders o
   WHERE o.id = p_order_id AND (o.buyer_id = v_uid OR o.seller_id = v_uid);
  IF v_seller IS NULL THEN
    RETURN NULL;
  END IF;
  RETURN (SELECT public.declutter_manager_first_name(g.manager_id)
            FROM public.declutter_manager_grants g
           WHERE g.seller_id = v_seller AND g.status = 'active' AND g.can_messages
           ORDER BY g.created_at DESC
           LIMIT 1);
END;
$function$;

REVOKE ALL ON FUNCTION public.declutter_order_talk_helper(p_order_id uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_order_talk_helper(p_order_id uuid) TO authenticated, service_role;
