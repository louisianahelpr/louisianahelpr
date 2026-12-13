-- DEC-465 (Declutter deep audit 12-03): the Selling dot, the dock Declutter badge and Home's To-do all come from the
-- Home To-do rows (declutterTodos), which knew offers, refunds, checkouts, handovers, free asks and seller-reported
-- problems only. A seller whose only waiting item was a buyer's question, a trade offer, a bundle ask or a buyer's
-- problem report saw no dot, no badge and no to-do, while Selling's "To answer" counted it.
-- my_badge_reads (restated from 20261206201702, its newest definition) gains one section, 'seller_asks', read in the
-- same one request as the other badge sections. Nothing else changes. Guard: src/test/dec465SellerAsksInTodos.test.tsx.

-- The one fact the section needs from a column members cannot read (declutter_problems.other_side_note is ungranted,
-- 20261103235037): whether the seller has added their side yet. A boolean, only for the caller's own sale.
CREATE OR REPLACE FUNCTION public.declutter_problem_awaits_seller(p_problem uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $fn$
  SELECT EXISTS (
    SELECT 1
      FROM public.declutter_problems p
      JOIN public.declutter_orders o ON o.id = p.order_id
     WHERE p.id = p_problem
       AND o.seller_id = (SELECT auth.uid())
       AND p.status = 'open'
       AND p.reporter_side <> 'seller'
       AND p.other_side_note IS NULL);
$fn$;
REVOKE ALL ON FUNCTION public.declutter_problem_awaits_seller(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_problem_awaits_seller(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.my_badge_reads(p_keys text[])
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY INVOKER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_out jsonb := '{}'::jsonb;
  v_part jsonb;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;

  IF 'cart' = ANY (p_keys) THEN
    BEGIN
      SELECT COALESCE(jsonb_agg(to_jsonb(c)), '[]'::jsonb) INTO v_part FROM public.declutter_my_cart() c;
    EXCEPTION WHEN OTHERS THEN
      v_part := NULL;
    END;
    v_out := v_out || jsonb_build_object('cart', v_part);
  END IF;

  IF 'offers' = ANY (p_keys) THEN
    BEGIN
      SELECT COALESCE(jsonb_agg(to_jsonb(o)), '[]'::jsonb) INTO v_part FROM public.declutter_my_offers() o;
    EXCEPTION WHEN OTHERS THEN
      v_part := NULL;
    END;
    v_out := v_out || jsonb_build_object('offers', v_part);
  END IF;

  IF 'refund_todos' = ANY (p_keys) THEN
    BEGIN
      SELECT COALESCE(jsonb_agg(to_jsonb(r)), '[]'::jsonb) INTO v_part FROM public.declutter_my_refund_todos() r;
    EXCEPTION WHEN OTHERS THEN
      v_part := NULL;
    END;
    v_out := v_out || jsonb_build_object('refund_todos', v_part);
  END IF;

  IF 'free_asks' = ANY (p_keys) THEN
    BEGIN
      SELECT COALESCE(jsonb_agg(jsonb_build_object(
               'item_id', f.item_id, 'created_at', f.created_at,
               'declutter_items', jsonb_build_object('title', i.title))
             ORDER BY f.created_at ASC), '[]'::jsonb)
        INTO v_part
        FROM public.declutter_free_requests f
        JOIN public.declutter_items i ON i.id = f.item_id
       WHERE f.seller_id = v_uid AND f.status = 'open';
    EXCEPTION WHEN OTHERS THEN
      v_part := NULL;
    END;
    v_out := v_out || jsonb_build_object('free_asks', v_part);
  END IF;

  IF 'backout' = ANY (p_keys) THEN
    BEGIN
      SELECT COALESCE(jsonb_agg(jsonb_build_object(
               'id', b.id, 'job_id', b.job_id, 'backout_kind', b.backout_kind, 'actor_name', b.actor_name)
             ORDER BY b.created_at DESC), '[]'::jsonb)
        INTO v_part
        FROM public.backout_notices b
       WHERE b.user_id = v_uid AND b.acknowledged_at IS NULL;
    EXCEPTION WHEN OTHERS THEN
      v_part := NULL;
    END;
    v_out := v_out || jsonb_build_object('backout', v_part);
  END IF;

  IF 'shop_orders' = ANY (p_keys) THEN
    BEGIN
      SELECT COALESCE(jsonb_agg(x.o ORDER BY x.created_at DESC), '[]'::jsonb)
        INTO v_part
        FROM (
          SELECT so.created_at,
                 jsonb_build_object(
                   'id', so.id, 'buyer_id', so.buyer_id, 'seller_id', so.seller_id, 'shop_id', so.shop_id,
                   'status', so.status, 'close_reason', so.close_reason, 'ready_date', so.ready_date,
                   'cancel_policy', so.cancel_policy, 'ready_tap_cancel', so.ready_tap_cancel, 'note', so.note,
                   'decline_reason', so.decline_reason, 'items_cents', so.items_cents,
                   'premium_cents', so.premium_cents, 'tax_cents', so.tax_cents, 'total_cents', so.total_cents,
                   'created_at', so.created_at, 'held_at', so.held_at, 'accept_by', so.accept_by,
                   'accepted_at', so.accepted_at, 'captured_at', so.captured_at, 'closed_at', so.closed_at,
                   'handover_mode', so.handover_mode, 'handed_over_at', so.handed_over_at,
                   'fulfillment', so.fulfillment, 'delivery_cents', so.delivery_cents,
                   'shop_order_lines', COALESCE((
                     SELECT jsonb_agg(jsonb_build_object(
                              'id', l.id, 'item_id', l.item_id, 'title', l.title, 'kind', l.kind,
                              'unit_cents', l.unit_cents, 'quantity', l.quantity, 'line_cents', l.line_cents))
                       FROM public.shop_order_lines l WHERE l.order_id = so.id), '[]'::jsonb)
                 ) AS o
            FROM public.shop_orders so
           WHERE so.seller_id = v_uid AND so.status NOT IN ('awaiting_hold', 'superseded')
           ORDER BY so.created_at DESC
           LIMIT 100
        ) x;
    EXCEPTION WHEN OTHERS THEN
      v_part := NULL;
    END;
    v_out := v_out || jsonb_build_object('shop_orders', v_part);
  END IF;

  -- CHANGED 20261213073237 (DEC-465): what waits on the member as a SELLER beyond offers, refunds and free asks, so the
  -- Selling dot, the dock badge and Home's To-do count what Selling's "To answer" counts: an unanswered question on a
  -- listing still on sale, an open trade offer or bundle ask inside its answer time, and an open problem a buyer
  -- reported that the seller has not added their side to. Read under the caller's RLS (INVOKER), each row the caller's
  -- own (seller_id / the order's seller = auth.uid()). A no-show report is not here: declutter_handovers has no read
  -- policy (its answer shows on the sale card, and Selling's chip still counts it).
  IF 'seller_asks' = ANY (p_keys) THEN
    BEGIN
      SELECT COALESCE(jsonb_agg(x.r ORDER BY x.due NULLS LAST, x.created_at), '[]'::jsonb)
        INTO v_part
        FROM (
          SELECT jsonb_build_object('kind', 'question', 'id', q.id, 'item_id', i.id, 'order_id', NULL,
                   'title', i.title, 'n', 1, 'due', NULL) AS r,
                 NULL::timestamptz AS due, q.created_at
            FROM public.declutter_questions q
            JOIN public.declutter_items i ON i.id = q.item_id
           WHERE i.seller_id = v_uid AND i.status IN ('live', 'paused', 'reserved')
             AND q.answer IS NULL AND q.removed_at IS NULL
          UNION ALL
          SELECT jsonb_build_object('kind', 'trade', 'id', s.id, 'item_id', s.item_id, 'order_id', NULL,
                   'title', i.title, 'n', 1, 'due', s.respond_by),
                 s.respond_by, s.created_at
            FROM public.declutter_swap_offers s
            JOIN public.declutter_items i ON i.id = s.item_id
           WHERE s.seller_id = v_uid AND s.status = 'open' AND s.respond_by > now()
          UNION ALL
          SELECT jsonb_build_object('kind', 'bundle', 'id', b.id, 'item_id', NULL, 'order_id', NULL,
                   'title', NULL, 'n', (SELECT count(*) FROM public.declutter_bundle_request_items bi WHERE bi.request_id = b.id),
                   'due', b.respond_by),
                 b.respond_by, b.created_at
            FROM public.declutter_bundle_requests b
           WHERE b.seller_id = v_uid AND b.status = 'open' AND b.respond_by > now()
          UNION ALL
          SELECT jsonb_build_object('kind', 'report', 'id', p.id, 'item_id', NULL, 'order_id', p.order_id,
                   'title', (SELECT i.title FROM public.declutter_cart_items c JOIN public.declutter_items i ON i.id = c.item_id
                             WHERE c.order_id = p.order_id ORDER BY c.created_at, c.id LIMIT 1),
                   'n', (SELECT count(*) FROM public.declutter_cart_items c WHERE c.order_id = p.order_id), 'due', NULL),
                 NULL::timestamptz, p.created_at
            FROM public.declutter_problems p
            JOIN public.declutter_orders o ON o.id = p.order_id
           WHERE o.seller_id = v_uid AND p.status = 'open' AND p.reporter_side <> 'seller'
             -- other_side_note is not granted to members (20261103235037): asked through the definer helper.
             AND public.declutter_problem_awaits_seller(p.id)
          LIMIT 200
        ) x;
    EXCEPTION WHEN OTHERS THEN
      v_part := NULL;
    END;
    v_out := v_out || jsonb_build_object('seller_asks', v_part);
  END IF;

  -- 20261106053703: the "Online for deliveries" pill's row (it was its own helpr_delivery_online read on every
  -- signed-in page load). The caller's own row only: the table's RLS ('owner reads own', user_id = auth.uid()) AND
  -- the user_id filter. Only the two columns the pill reads, never the ~1 km point.
  IF 'delivery_online' = ANY (p_keys) THEN
    BEGIN
      SELECT COALESCE(jsonb_agg(jsonb_build_object('online_until', d.online_until, 'radius_miles', d.radius_miles)), '[]'::jsonb)
        INTO v_part
        FROM public.helpr_delivery_online d
       WHERE d.user_id = v_uid;
    EXCEPTION WHEN OTHERS THEN
      v_part := NULL;
    END;
    v_out := v_out || jsonb_build_object('delivery_online', v_part);
  END IF;

  RETURN v_out;
END;
$function$;

REVOKE ALL ON FUNCTION public.my_badge_reads(text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_badge_reads(text[]) TO authenticated;
