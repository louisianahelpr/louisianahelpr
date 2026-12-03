-- THE MANAGER SEES WHERE EACH DRAFT THEY SENT STANDS, AND THE SELLER'S NOTE WHEN SHE SENDS ONE BACK (fix queue 12-03,
-- DEC-516 point b, partly).
--
-- What was broken: when the seller taps "Send back" with a note (declutter_manager_send_back), the note is saved on
-- declutter_manager_submissions and only goes out in one notification. declutter_managed_overview (newest
-- 20261101181005), the read behind the manager's "<Seller>'s" view, returned no submissions. So the manager's Drafts
-- list could not show that a draft was waiting for her OK, or that she sent it back and why.
--
-- The fix: declutter_managed_overview from 20261101181005 verbatim, plus one key:
--   'submissions': [{item_id, status ('waiting' | 'approved' | 'sent_back'), note, decided_at}]
-- for the drafts THIS manager sent THIS seller (manager_id = the caller, seller_id = p_seller), only while the 'list'
-- part is on, as every other part-gated key does. The note is the one the seller wrote to this manager, which the
-- table's own read policy already lets this manager read. Nothing about other managers or the seller's money is added.
-- Lines that differ are marked CHANGED.
--
-- Replay-safe: CREATE OR REPLACE of the same signature. Grants restated as 20261101181005 left them.

CREATE OR REPLACE FUNCTION public.declutter_managed_overview(p_seller uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_g public.declutter_manager_grants%ROWTYPE;
BEGIN
  PERFORM public.require_feature('declutter');
  PERFORM public.require_feature('declutter_manager');
  SELECT * INTO v_g FROM public.declutter_manager_grants
   WHERE seller_id = p_seller AND manager_id = (SELECT auth.uid()) AND status = 'active';
  IF v_g.id IS NULL THEN
    RAISE EXCEPTION 'not_your_seller' USING ERRCODE = '42501';
  END IF;
  RETURN jsonb_build_object(
    'grant_id', v_g.id,
    'seller_first_name', public.declutter_manager_first_name(p_seller),
    'parts', jsonb_build_object('list', v_g.can_list, 'prices', v_g.can_prices, 'offers', v_g.can_offers,
                                'messages', v_g.can_messages, 'pickups', v_g.can_pickups),
    'items', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('id', i.id, 'title', i.title, 'status', i.status,
               'price_cents', i.current_price_cents, 'updated_at', i.updated_at,
               'photo_path', (SELECT ph.storage_path FROM public.declutter_item_photos ph
                               WHERE ph.item_id = i.id ORDER BY ph.position LIMIT 1))
               ORDER BY i.updated_at DESC)
        FROM public.declutter_items i
       WHERE i.seller_id = p_seller AND i.status NOT IN ('withdrawn', 'removed')), '[]'::jsonb),
    'offers', CASE WHEN v_g.can_offers THEN COALESCE((
      SELECT jsonb_agg(jsonb_build_object('id', o.id, 'item_id', o.item_id, 'amount_cents', o.amount_cents,
               'awaiting', o.awaiting, 'respond_by', o.respond_by,
               'buyer_first_name', public.declutter_manager_first_name(o.buyer_id)) ORDER BY o.respond_by)
        FROM public.declutter_offers o
       WHERE o.seller_id = p_seller AND o.status = 'open'), '[]'::jsonb) ELSE '[]'::jsonb END,
    'questions', CASE WHEN v_g.can_messages THEN COALESCE((
      SELECT jsonb_agg(jsonb_build_object('id', q.id, 'item_id', q.item_id, 'question', q.question,
               'answer', q.answer, 'answered_at', q.answered_at, 'created_at', q.created_at) ORDER BY q.created_at DESC)
        FROM public.declutter_questions q JOIN public.declutter_items i ON i.id = q.item_id
       WHERE i.seller_id = p_seller AND q.removed_at IS NULL), '[]'::jsonb) ELSE '[]'::jsonb END,
    'orders', CASE WHEN v_g.can_messages OR v_g.can_pickups THEN COALESCE((
      SELECT jsonb_agg(jsonb_build_object('id', d.id, 'status', d.status, 'handover', d.handover,
               'items_cents', d.items_cents, 'paid_at', d.paid_at, 'closed_at', d.closed_at,
               'buyer_first_name', public.declutter_manager_first_name(d.buyer_id)) ORDER BY d.paid_at DESC)
        FROM public.declutter_orders d
       WHERE d.seller_id = p_seller AND d.status = 'paid'), '[]'::jsonb) ELSE '[]'::jsonb END,
    -- CHANGED (DEC-516 point b): where each draft this manager sent stands, with the seller's send-back note.
    'submissions', CASE WHEN v_g.can_list THEN COALESCE((
      SELECT jsonb_agg(jsonb_build_object('item_id', sub.item_id, 'status', sub.status, 'note', sub.note,
               'decided_at', sub.decided_at) ORDER BY sub.submitted_at DESC)
        FROM public.declutter_manager_submissions sub
       WHERE sub.seller_id = p_seller AND sub.manager_id = v_g.manager_id), '[]'::jsonb) ELSE '[]'::jsonb END
  );
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_managed_overview(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_managed_overview(uuid) TO authenticated, service_role;
