-- Fix queue 12-03, packet Q4-98, DEC-465 (review 12-11): the Selling dot, the dock badge and Home's To-do count what a
-- buyer asked the seller (a question on a live or paused listing, an open trade offer, an open bundle request), as
-- Selling's "To answer" chip does. Those three were first read as four more requests on every page load. They are now
-- one more section of the badge's ONE read: 'seller_asks'.
--
-- Restates 20261206201702 verbatim plus the 'seller_asks' section: a jsonb array of {kind, id, item_id, title, due,
-- count}. 'question' = an unanswered, unremoved question on the caller's live/paused listing (title = the listing's);
-- 'trade' = the caller's open swap offer before respond_by (title = the wanted listing's, due = respond_by);
-- 'bundle' = the caller's open bundle request before respond_by (count = its items, due = respond_by). The same
-- conditions the client reads use (fetchUnansweredQuestions, fetchMyTrades seller, fetchBundleRequests seller).
-- READ ONLY, no money, no write, still SECURITY INVOKER under the tables' own RLS (the seller_id filters are the
-- caller's own rows). A section that cannot be read comes back null and the client falls back to the four old reads.
--
-- REPLAY-SAFETY: CREATE OR REPLACE of the same signature; grants restated after it.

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

  -- 20261211190000 (DEC-465): what buyers asked this seller and is still waiting on them (see the header).
  IF 'seller_asks' = ANY (p_keys) THEN
    BEGIN
      SELECT COALESCE(jsonb_agg(x.r ORDER BY x.sort_at), '[]'::jsonb)
        INTO v_part
        FROM (
          SELECT q.created_at AS sort_at,
                 jsonb_build_object('kind', 'question', 'id', q.id, 'item_id', i.id, 'title', i.title, 'due', NULL, 'count', NULL) AS r
            FROM public.declutter_questions q
            JOIN public.declutter_items i ON i.id = q.item_id
           WHERE i.seller_id = v_uid AND i.status IN ('live', 'paused') AND q.answer IS NULL AND q.removed_at IS NULL
          UNION ALL
          SELECT t.created_at,
                 jsonb_build_object('kind', 'trade', 'id', t.id, 'item_id', t.item_id, 'title', wi.title, 'due', t.respond_by, 'count', NULL)
            FROM public.declutter_swap_offers t
            LEFT JOIN public.declutter_items wi ON wi.id = t.item_id
           WHERE t.seller_id = v_uid AND t.status = 'open' AND t.respond_by > now()
          UNION ALL
          SELECT b.created_at,
                 jsonb_build_object('kind', 'bundle', 'id', b.id, 'item_id', NULL, 'title', NULL, 'due', b.respond_by,
                   'count', (SELECT count(*) FROM public.declutter_bundle_request_items bi WHERE bi.request_id = b.id))
            FROM public.declutter_bundle_requests b
           WHERE b.seller_id = v_uid AND b.status = 'open' AND b.respond_by > now()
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
