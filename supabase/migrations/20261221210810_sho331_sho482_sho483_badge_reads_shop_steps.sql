-- SHO-331 + SHO-482 + SHO-483 (Shops audits, Medium): the badge read's Shops parts, the missing half.
-- SHO-331 / SHO-482: a buyer's price to order (it stands 7 days), the rest of a deposit order whose charge failed (the
--   order is cancelled and the deposit kept 7 days after the ready date) and a shop's ready photo not posted (refunded
--   in full, plus a strike, 3 days after the ready date) reached the member as one notification only: no Home to-do,
--   no Shops badge. (A shop's new custom request is already there: SHO-241, 20261216120300.)
-- SHO-483: Coming up called every accepted order a pickup, because the shop_orders part left out what says otherwise.
-- Now:
--   1. public.shop_steps_awaiting_me(): the caller's own steps of those three kinds, each with when it runs out by the
--      sweep's own rule (shop_custom_request_sweep expires_at; shop_balance_lapse_sweep 20261107170121 ready_date + 8;
--      shop_refund_sweep 20261112200351 ready_date + 1, plus 3 days). STABLE sql, SECURITY DEFINER
--      (shop_custom_requests is not granted to members), the caller read as (SELECT auth.uid()).
--   2. my_badge_reads (RESTATED from 20261216120300, its newest definition; only the lines marked CHANGED
--      20261221210810 differ; it keeps the 'schedule_asks' section 20261221202006 (JOB-206) added): a 'shop_steps' section; is_digital, helpr_unfilled_at and each line's at_buyer.
-- MONEY: none moves; no amount is returned. AUTHZ: one new definer helper, granted to authenticated, returning only the
-- caller's own rows (needs lh-authz-rls review); allowlisted in scripts/ci/definer-exec-allowlist.json.
-- REPLAY-SAFE: CREATE OR REPLACE only.
-- Proof: src/test/pglite/sho482BadgeShopSteps.pglite.mjs (applied 3x; NEW_MIGRATION=skip is red).

CREATE OR REPLACE FUNCTION public.shop_steps_awaiting_me()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $fn$
  SELECT COALESCE(jsonb_agg(jsonb_build_object('kind', x.kind, 'id', x.id, 'title', x.title, 'due', x.due)
                            ORDER BY x.due, x.id), '[]'::jsonb)
    FROM (
      -- A price a shop sent me, still standing.
      (SELECT 'price' AS kind, r.id, s.name AS title, r.expires_at AS due
         FROM public.shop_custom_requests r
         JOIN public.shops s ON s.id = r.shop_id
        WHERE r.buyer_id = (SELECT auth.uid()) AND r.status = 'quoted' AND r.expires_at > now()
          AND NOT public.are_users_blocked(r.buyer_id, s.owner_id)
        ORDER BY r.expires_at LIMIT 50)
      UNION ALL
      -- The rest of my deposit order: its charge failed, and it is not paid yet.
      (SELECT 'balance', o.id,
              (SELECT l.title FROM public.shop_order_lines l WHERE l.order_id = o.id ORDER BY l.id LIMIT 1),
              (o.ready_date + 8)::timestamp AT TIME ZONE 'America/Chicago'
         FROM public.shop_orders o
        WHERE o.buyer_id = (SELECT auth.uid()) AND o.status = 'accepted' AND o.payment_plan = 'deposit_50'
          AND o.balance_failed_at IS NOT NULL AND o.balance_captured_at IS NULL
        ORDER BY o.ready_date LIMIT 50)
      UNION ALL
      -- My shop's paid, left-out order on or past its ready day with no ready photo.
      (SELECT 'ready_photo', o.id,
              (SELECT l.title FROM public.shop_order_lines l WHERE l.order_id = o.id ORDER BY l.id LIMIT 1),
              ((o.ready_date + 1)::timestamp AT TIME ZONE 'America/Chicago') + interval '3 days'
         FROM public.shop_orders o
         LEFT JOIN public.shop_handovers h ON h.order_id = o.id
        WHERE o.seller_id = (SELECT auth.uid()) AND o.status = 'accepted' AND o.captured_at IS NOT NULL
          AND o.handover_mode = 'porch' AND o.preorder_item_id IS NULL
          AND h.ready_photo_path IS NULL AND h.problem_at IS NULL
          AND o.ready_date <= public.shop_local_today()
        ORDER BY o.ready_date LIMIT 50)) x;
$fn$;
REVOKE ALL ON FUNCTION public.shop_steps_awaiting_me() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shop_steps_awaiting_me() TO authenticated, service_role;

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
                   -- CHANGED 20261221210810 (SHO-483): Coming up says "Deliver", "Appointment" or nothing (a download).
                   'is_digital', so.is_digital, 'helpr_unfilled_at', so.helpr_unfilled_at,
                   'shop_order_lines', COALESCE((
                     SELECT jsonb_agg(jsonb_build_object(
                              'id', l.id, 'item_id', l.item_id, 'title', l.title, 'kind', l.kind,
                              'unit_cents', l.unit_cents, 'quantity', l.quantity, 'line_cents', l.line_cents,
                              'at_buyer', l.at_buyer))
                       FROM public.shop_order_lines l WHERE l.order_id = so.id), '[]'::jsonb)
                 ) AS o
            FROM public.shop_orders so
           -- CHANGED 20261216120300 (SHO-230): every open order (waiting or still to make) is read, never cut by the
           -- newest-100 window; the finished ones are the newest 100, as before. 1000 is a safety bound far above any
           -- one shop's open orders.
           WHERE so.id IN (
                   (SELECT o1.id FROM public.shop_orders o1
                     WHERE o1.seller_id = v_uid AND o1.status IN ('held', 'accepted')
                     ORDER BY o1.created_at DESC LIMIT 1000)
                   UNION ALL
                   (SELECT o2.id FROM public.shop_orders o2
                     WHERE o2.seller_id = v_uid AND o2.status NOT IN ('awaiting_hold', 'superseded', 'held', 'accepted')
                     ORDER BY o2.created_at DESC LIMIT 100))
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

  -- CHANGED 20261216120300 (SHO-241): a shop's custom requests still waiting for its answer (they end after 7 days or
  -- on the wanted date), so the dock badge and Home's To-do count what the dashboard's "Needs you" counts. The table is
  -- not granted to members; the definer helper returns only the caller's own shop's rows, a few fields each.
  IF 'shop_requests' = ANY (p_keys) THEN
    BEGIN
      v_part := public.shop_requests_awaiting_me();
    EXCEPTION WHEN OTHERS THEN
      v_part := NULL;
    END;
    v_out := v_out || jsonb_build_object('shop_requests', v_part);
  END IF;

  -- 20261221202006 (JOB-206): the jobs whose new date or time waits on the caller's answer, so the dock badge and
  -- Home's To-do count what the Posted / Working "Needs you" counts. The table's RLS ('The two parties read a change
  -- request') AND responder_id = the caller; a request past its expiry is not my move.
  IF 'schedule_asks' = ANY (p_keys) THEN
    BEGIN
      SELECT COALESCE(jsonb_agg(DISTINCT r.job_id), '[]'::jsonb)
        INTO v_part
        FROM public.job_schedule_change_requests r
       WHERE r.responder_id = v_uid AND r.status = 'pending' AND r.expires_at > now();
    EXCEPTION WHEN OTHERS THEN
      v_part := NULL;
    END;
    v_out := v_out || jsonb_build_object('schedule_asks', v_part);
  END IF;

  -- CHANGED 20261221210810 (SHO-331, SHO-482): the Shops steps with a deadline beyond an order or a request to answer:
  -- a price a shop sent the caller, the rest of a deposit order whose charge failed, and a ready photo not posted yet.
  IF 'shop_steps' = ANY (p_keys) THEN
    BEGIN
      v_part := public.shop_steps_awaiting_me();
    EXCEPTION WHEN OTHERS THEN
      v_part := NULL;
    END;
    v_out := v_out || jsonb_build_object('shop_steps', v_part);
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
