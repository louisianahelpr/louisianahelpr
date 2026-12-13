-- DEC-572 (Declutter deep audit 12-03): a reported listing that a buyer has reserved or paid for could not be acted on.
-- declutter_admin_take_down_item refuses anything but live/paused/pending_review (item_not_removable), its copy told
-- the admin to "handle it as a problem on the order", and admins cannot open one (declutter_report_problem is the
-- buyer's or the seller's). So a prohibited item sitting in a cart, or already paid for, could not be stopped.
--
-- declutter_admin_stop_sale(p_item_id, p_note, p_report_id), admin only, for a reserved or sold listing:
--   * not paid yet (the newest line is in a cart, its order awaiting payment or none): the line leaves the cart, the
--     order is closed 'not_payable' (as declutter_record_ai_check does: a payment that still lands on that page is
--     refunded in full), the listing comes down ('removed'), the buyer hears nothing was charged, the seller reads the
--     admin's reason, and the listing's open reports are resolved. Answers 'removed'.
--   * paid (order paid or handed over): a system problem opens on the order (the Problems card decides the refund;
--     the money stays held), both sides are told, the reports are resolved. Answers 'problem_opened'. The note the
--     buyer and seller read is the neutral DEC-569 sentence, never the admin's or the reporter's words.
--   * anything else (completed, refunded, no order line): sale_not_stoppable.

CREATE OR REPLACE FUNCTION public.declutter_admin_stop_sale(p_item_id uuid, p_note text, p_report_id uuid DEFAULT NULL)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_item public.declutter_items%ROWTYPE;
  v_note text := NULLIF(btrim(COALESCE(p_note, '')), '');
  v_line record;
  o public.declutter_orders;
  v_problem uuid;
  v_at timestamptz := now();
  r record;
BEGIN
  PERFORM public.require_feature('declutter');
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  IF v_uid IS NULL OR NOT public.has_role(v_uid, 'admin'::public.app_role) THEN
    RAISE EXCEPTION 'not_admin' USING ERRCODE = '42501';
  END IF;
  IF v_note IS NULL THEN
    RAISE EXCEPTION 'review_note_required' USING ERRCODE = '22023', HINT = 'Say why the sale is stopped.';
  END IF;
  IF char_length(v_note) > 500 THEN
    RAISE EXCEPTION 'review_note_too_long' USING ERRCODE = '22023';
  END IF;

  -- Lock order as everywhere in Declutter: items -> orders -> lines.
  SELECT * INTO v_item FROM public.declutter_items WHERE id = p_item_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'item_not_found' USING ERRCODE = 'PT404';
  END IF;
  IF v_item.seller_id = v_uid THEN
    RAISE EXCEPTION 'own_listing' USING ERRCODE = '42501', HINT = 'Another admin must decide on your own listing.';
  END IF;
  IF p_report_id IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM public.reports rp
        WHERE rp.id = p_report_id AND rp.reported_type = 'declutter_item' AND rp.reported_id = p_item_id) THEN
    RAISE EXCEPTION 'report_not_for_item' USING ERRCODE = '22023';
  END IF;
  IF v_item.status NOT IN ('reserved', 'sold') THEN
    RAISE EXCEPTION 'sale_not_stoppable' USING ERRCODE = '22023';
  END IF;

  SELECT c.id, c.status, c.buyer_id, c.order_id INTO v_line
    FROM public.declutter_cart_items c
   WHERE c.item_id = p_item_id AND c.status IN ('in_cart', 'paid')
   ORDER BY c.created_at DESC LIMIT 1;
  IF v_line.id IS NULL THEN
    RAISE EXCEPTION 'sale_not_stoppable' USING ERRCODE = '22023';
  END IF;
  IF v_line.order_id IS NOT NULL THEN
    o := public.declutter_lock_order(v_line.order_id);
  END IF;
  IF v_uid IN (v_line.buyer_id, o.buyer_id) THEN
    RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501', HINT = 'Another admin must decide a sale you are part of.';
  END IF;

  IF v_line.status = 'in_cart' AND COALESCE(o.status, 'awaiting_payment') = 'awaiting_payment' THEN
    UPDATE public.declutter_cart_items SET status = 'removed', closed_at = v_at
     WHERE id = v_line.id AND status = 'in_cart';
    IF v_line.order_id IS NOT NULL THEN
      -- 'not_payable', never 'superseded' (= the buyer restarted checkout, card fee kept): a payment that still lands
      -- on this checkout is refunded in full, the card fee ours, as the buyer's notice below promises.
      UPDATE public.declutter_orders SET status = 'superseded', close_reason = 'not_payable', closed_at = v_at
       WHERE id = v_line.order_id AND status = 'awaiting_payment';
      UPDATE public.declutter_cart_items SET order_id = NULL
       WHERE order_id = v_line.order_id AND status = 'in_cart';
    END IF;
    FOR r IN
      UPDATE public.declutter_offers
         SET status = 'voided', close_reason = 'came_down', closed_at = v_at, updated_at = v_at
       WHERE item_id = p_item_id AND status = 'open'
      RETURNING id, buyer_id
    LOOP
      INSERT INTO public.declutter_offer_events (offer_id, actor_side, action) VALUES (r.id, 'system', 'void');
      PERFORM public.declutter_notify(r.buyer_id, 'declutter_offers', 'Item taken down',
        format('"%s" was taken down, so your offer is closed. Nothing was charged.', v_item.title),
        '/declutter?tab=buying', v_uid);
    END LOOP;
    UPDATE public.declutter_items SET status = 'removed', updated_at = v_at WHERE id = p_item_id;
    UPDATE public.declutter_item_private SET review_note = v_note, updated_at = v_at WHERE item_id = p_item_id;
    PERFORM public.declutter_notify(v_line.buyer_id, 'declutter_offers', 'Item taken down',
      format('"%s" was taken down, so it left your cart. Nothing was charged.', v_item.title),
      '/declutter?tab=buying', v_uid);
    PERFORM public.declutter_notify(v_item.seller_id, 'declutter_listings', 'Your listing was taken down',
      format('"%s" was taken down: %s', COALESCE(v_item.title, 'Your item'), v_note),
      '/declutter/item/' || p_item_id::text, v_uid);
    UPDATE public.reports SET status = 'resolved'
     WHERE (id = p_report_id
            OR (reported_type = 'declutter_item' AND reported_id = p_item_id AND status IN ('pending', 'new', 'investigating')))
       AND status IS DISTINCT FROM 'resolved';
    INSERT INTO public.admin_audit_log (admin_id, action, target_type, target_id, details)
    VALUES (v_uid, 'declutter_sale_stopped', 'declutter_item', p_item_id::text,
            jsonb_build_object('note', v_note, 'report_id', p_report_id, 'was', v_item.status, 'order_id', v_line.order_id, 'paid', false));
    RETURN 'removed';
  END IF;

  IF o.id IS NULL OR o.status NOT IN ('paid', 'handed_over') THEN
    RAISE EXCEPTION 'sale_not_stoppable' USING ERRCODE = '22023';
  END IF;
  -- Paid: the money stays held and the Problems card decides it. A problem already open on the order is that case.
  SELECT p.id INTO v_problem FROM public.declutter_problems p WHERE p.order_id = o.id AND p.status = 'open';
  IF v_problem IS NULL THEN
    INSERT INTO public.declutter_problems (order_id, reporter_id, reporter_side, reason, note, photo_paths, is_seed)
    VALUES (o.id, NULL, 'system', 'other',
            -- Both sides read this note (declutter_order_problem): never the admin's or the reporter's words.
            'Louisiana Helpr is taking a second look at this item before the sale goes ahead. The money stays held until we decide.',
            '{}', COALESCE(o.is_seed, false))
    ON CONFLICT (order_id) WHERE status = 'open' DO NOTHING
    RETURNING id INTO v_problem;
    IF v_problem IS NOT NULL THEN
      PERFORM public.declutter_notify(o.buyer_id, 'declutter_refunds', 'Louisiana Helpr is looking at this order',
        format('Our team is looking at "%s" before this sale goes ahead. The money stays held until we decide. You can add your side on the order.', v_item.title),
        '/declutter?tab=buying', o.seller_id);
      PERFORM public.declutter_notify(o.seller_id, 'declutter_refunds', 'Louisiana Helpr is looking at this order',
        format('Our team is looking at "%s" before this sale goes ahead. The money stays held until we decide. You can add your side on the order.', v_item.title),
        '/declutter?tab=selling', o.buyer_id);
    END IF;
  END IF;
  UPDATE public.declutter_item_private SET review_note = v_note, updated_at = v_at WHERE item_id = p_item_id;
  UPDATE public.reports SET status = 'resolved'
   WHERE (id = p_report_id
          OR (reported_type = 'declutter_item' AND reported_id = p_item_id AND status IN ('pending', 'new', 'investigating')))
     AND status IS DISTINCT FROM 'resolved';
  INSERT INTO public.admin_audit_log (admin_id, action, target_type, target_id, details)
  VALUES (v_uid, 'declutter_sale_stopped', 'declutter_order', o.id::text,
          jsonb_build_object('note', v_note, 'report_id', p_report_id, 'item_id', p_item_id, 'problem_id', v_problem, 'paid', true));
  RETURN 'problem_opened';
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_admin_stop_sale(uuid, text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_admin_stop_sale(uuid, text, uuid) TO authenticated, service_role;
