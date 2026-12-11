-- Fix queue 12-03, packet Q4-95 (Declutter: after payment, order status and handover).
--
-- DEC-169  declutter_order_place gave the BUYER of a handed-over porch order the seller's exact address, lat and lng
--          with no end date (status IN ('paid', 'handed_over'); declutter_held_address_closed only closes paid orders).
--          The address now ends at the handover, as declutter_item_address's does.
-- DEC-170  declutter_set_porch_time checked "out until" against the booking's slot_end (start + 30 minutes), not the
--          2-hour window the buyer booked (declutter_orders.pickup_slot_end), so "out until 3:30" on a 3-5 PM window
--          was taken, and declutter_report_no_show then let the seller report the buyer at 3:30. Both now use the
--          window's end.
-- DEC-173  (small call S1) declutter_close_paid_order turned a buyer no-show close into seller_out (full refund) when
--          the seller can no longer sell, but still gave the buyer a strike. It no longer does, and
--          declutter_my_handover tells the buyer of a paid order that the seller can't sell right now (one yes/no).
-- FTU-0810 A seller told "the buyer says you didn't show" could only answer "I was there". declutter_seller_missed_it
--          lets them say they missed it: the order closes now exactly as the sweep's step (e) closes it 24 hours later
--          with no answer (seller_no_show: the buyer gets everything back, the seller gets the strike). Same money, same
--          strike, only sooner; nothing about refunds or fees changes.
--
-- Every body below is restated from its newest definition with only the CHANGED (Q4-95 ...) lines changed:
--   declutter_order_place, declutter_set_porch_time, declutter_my_handover  20261103050349
--   declutter_report_no_show                                                20261209200500
--   declutter_close_paid_order                                              20261203175522
-- Replay-safe (CREATE OR REPLACE only). Proof: src/test/pglite/q495NoShowAndHandover.pglite.mjs (applied 3x; RED on
-- the old bodies with NEW_MIGRATION=skip).

CREATE OR REPLACE FUNCTION public.declutter_order_place(p_order_id uuid)
 RETURNS TABLE(label text, area text, address text, lat numeric, lng numeric, weekdays smallint[])
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  o public.declutter_orders;
  v_side text;
  v_open boolean;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO o FROM public.declutter_orders WHERE id = p_order_id;
  v_side := public.declutter_order_side(o.buyer_id, o.seller_id, v_uid);
  IF o.id IS NULL OR v_side IS NULL THEN
    RAISE EXCEPTION 'item_not_found' USING ERRCODE = 'PT404';
  END IF;
  -- CHANGED (lead 10-30): closed on a held sale, for the buyer.
  -- CHANGED (Q4-95 DEC-169): the buyer's exact address (and lat/lng) ends at the handover, as declutter_item_address's
  -- does: a handed-over order gives the buyer only the area and the weekdays. It read status IN ('paid', 'handed_over'),
  -- and declutter_held_address_closed only ever closes a PAID order, so a handed-over buyer kept it with no end date.
  v_open := v_side = 'seller' OR o.status = 'paid';
  v_open := v_open AND (v_side = 'seller' OR NOT public.declutter_held_address_closed(o.id));
  RETURN QUERY
    SELECT CASE WHEN v_side = 'seller' THEN pp.label END, pp.area,
           CASE WHEN v_open THEN pp.address END,
           CASE WHEN v_open THEN pp.lat::numeric END,
           CASE WHEN v_open THEN pp.lng::numeric END,
           pp.weekdays
      FROM public.declutter_order_porch_places pp
     WHERE pp.order_id = o.id;
END;
$function$;

REVOKE ALL ON FUNCTION public.declutter_order_place(p_order_id uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_order_place(p_order_id uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.declutter_set_porch_time(p_order_id uuid, p_mode text, p_until timestamptz)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  o public.declutter_orders;
  b public.declutter_bookings;
  -- CHANGED (Q4-95 DEC-170): the end of the pickup the buyer booked.
  v_window_end timestamptz;
BEGIN
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  o := public.declutter_lock_order(p_order_id);
  IF public.declutter_order_side(o.buyer_id, o.seller_id, v_uid) IS DISTINCT FROM 'seller' THEN
    RAISE EXCEPTION 'item_not_found' USING ERRCODE = 'PT404';
  END IF;
  IF o.status <> 'paid' OR o.handover <> 'porch' THEN
    RAISE EXCEPTION 'not_a_porch_pickup' USING ERRCODE = '55000';
  END IF;
  SELECT * INTO b FROM public.declutter_bookings WHERE order_id = o.id FOR UPDATE;
  IF b.order_id IS NULL OR b.slot_start IS NULL THEN
    RAISE EXCEPTION 'not_booked_yet' USING ERRCODE = '55000';
  END IF;
  -- CHANGED (Q4-95 DEC-170): a porch booking's slot_end is always its start + 30 minutes (declutter_book_pickup), but
  -- the buyer booked the order's window (pickup_slot_end, A3-63: e.g. 3-5 PM). "Out until 3:30 PM" ended the window
  -- early, and declutter_report_no_show then let the seller say the buyer missed it inside it. The window counts while
  -- the order's time is this booking's (book_pickup moves both together).
  v_window_end := CASE WHEN o.pickup_slot_start = b.slot_start THEN GREATEST(b.slot_end, o.pickup_slot_end) ELSE b.slot_end END;
  IF p_mode = 'all_day' THEN
    p_until := NULL;
  ELSIF p_mode = 'until' THEN
    IF p_until IS NULL OR p_until < v_window_end  -- CHANGED (Q4-95 DEC-170): was b.slot_end
       OR (p_until AT TIME ZONE 'America/Chicago')::date <> (b.slot_start AT TIME ZONE 'America/Chicago')::date THEN
      RAISE EXCEPTION 'invalid_porch_time' USING ERRCODE = '22023',
        HINT = 'Pick a time after the booked pickup, on the same day.';
    END IF;
  ELSE
    RAISE EXCEPTION 'invalid_porch_time' USING ERRCODE = '22023';
  END IF;
  UPDATE public.declutter_bookings SET porch_mode = p_mode, porch_until = p_until, updated_at = now() WHERE order_id = o.id;
END;
$fn$;

REVOKE ALL ON FUNCTION public.declutter_set_porch_time(p_order_id uuid, p_mode text, p_until timestamp with time zone) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_set_porch_time(p_order_id uuid, p_mode text, p_until timestamp with time zone) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.declutter_report_no_show(p_order_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  o public.declutter_orders;
  b public.declutter_bookings;
  h public.declutter_handovers;
  v_side text;
  v_from timestamptz;
  -- CHANGED (Q1-06, DEC-381): the item, for the free asker's first-miss notice.
  v_title text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  o := public.declutter_lock_order(p_order_id);
  v_side := public.declutter_order_side(o.buyer_id, o.seller_id, v_uid);
  IF v_side IS NULL THEN
    RAISE EXCEPTION 'item_not_found' USING ERRCODE = 'PT404';
  END IF;
  IF o.status <> 'paid' THEN
    RAISE EXCEPTION 'order_not_paid' USING ERRCODE = '55000';
  END IF;
  IF EXISTS (SELECT 1 FROM public.declutter_problems p WHERE p.order_id = o.id AND p.status = 'open') THEN
    RAISE EXCEPTION 'problem_open' USING ERRCODE = '55000';
  END IF;
  SELECT * INTO b FROM public.declutter_bookings WHERE order_id = o.id FOR UPDATE;
  IF b.order_id IS NULL OR b.slot_start IS NULL THEN
    RAISE EXCEPTION 'not_booked_yet' USING ERRCODE = '55000';
  END IF;
  SELECT * INTO h FROM public.declutter_handovers WHERE order_id = o.id;
  -- CHANGED (owner 10-30): one side's word against the other's goes to Louisiana Helpr. The seller said it was handed
  -- over: the buyer reports a problem. The buyer reported the seller: the seller answers that, and can't report back.
  IF v_side = 'buyer' AND h.seller_confirmed_at IS NOT NULL THEN
    RAISE EXCEPTION 'seller_confirmed' USING ERRCODE = '55000',
      HINT = 'The seller says it was handed over. If you don''t have it, report a problem.';
  END IF;
  IF v_side = 'seller' AND h.seller_confirmed_at IS NOT NULL THEN
    RAISE EXCEPTION 'already_confirmed' USING ERRCODE = '55000',
      HINT = 'You said it was handed over. If that''s wrong, report a problem.';
  END IF;
  IF v_side = 'seller' AND h.no_show_reported_at IS NOT NULL THEN
    RAISE EXCEPTION 'no_show_reported' USING ERRCODE = '55000',
      HINT = 'The buyer says you didn''t show. Answer that report on this order.';
  END IF;
  -- A porch DAY (20261028225038): the seller has all day to put it out, so the buyer's report opens when the day
  -- ends (declutter_pickup_anchor); a booked time keeps its 15 minutes.
  v_from := CASE WHEN b.pickup_day IS NOT NULL THEN public.declutter_pickup_anchor(b.slot_start, b.pickup_day)
                 ELSE b.slot_start + interval '15 minutes' END;
  IF o.handover = 'porch' AND v_side = 'seller' THEN
    IF h.picked_up_at IS NOT NULL THEN
      RAISE EXCEPTION 'already_picked_up' USING ERRCODE = '55000';
    END IF;
    -- CHANGED (Q1-06, DEC-156): the buyer could not pick it up before the porch photo was in (porch_photo_not_in), so a
    -- seller who never posted it can't say the buyer missed it.
    IF h.set_out_at IS NULL THEN
      RAISE EXCEPTION 'porch_photo_first' USING ERRCODE = '55000',
        HINT = 'Post the porch photo when you put it out. Without it the buyer could not pick it up.';
    END IF;
    -- CHANGED (Q4-95 DEC-170): never before the end of the window the buyer booked (the order's pickup_slot_end while
    -- the order's time is this booking's), even when an older "out until" ends sooner. GREATEST skips the NULL.
    v_from := GREATEST(COALESCE(b.porch_until,
      ((b.slot_start AT TIME ZONE 'America/Chicago')::date + 1)::timestamp AT TIME ZONE 'America/Chicago'),
      CASE WHEN o.pickup_slot_start = b.slot_start THEN o.pickup_slot_end END);
  ELSIF o.handover = 'porch' AND v_side = 'buyer' AND h.set_out_at IS NOT NULL THEN
    RAISE EXCEPTION 'seller_set_out' USING ERRCODE = '55000',
      HINT = 'The seller set the item out. If it is not there, report a problem.';
  END IF;
  IF now() < v_from THEN
    RAISE EXCEPTION 'too_early' USING ERRCODE = '55000',
      HINT = CASE WHEN b.pickup_day IS NOT NULL THEN 'Wait until the pickup day is over.' ELSE 'Wait 15 minutes after the booked time.' END;
  END IF;
  IF v_side = 'buyer' THEN
    -- CHANGED (owner 10-30): no refund and no strike on one tap. The sweep closes it if the seller doesn't answer.
    RETURN public.declutter_start_no_show_answer(o.id);
  END IF;
  IF b.buyer_missed_at IS NULL AND now() + interval '30 minutes' <= o.paid_at + interval '7 days' THEN
    UPDATE public.declutter_bookings
       SET buyer_missed_at = now(), slot_start = NULL, slot_end = NULL, porch_mode = NULL, porch_until = NULL, updated_at = now()
     WHERE order_id = o.id;
    -- CHANGED (Q1-06, DEC-155): the missed day's porch photo no longer counts for the rebooked pickup. It is kept as
    -- evidence (missed_set_out_photo_path, still attached for declutter_handover_photo_unattached) and the seller posts
    -- a new one when they put it out again.
    IF o.handover = 'porch' THEN
      UPDATE public.declutter_handovers
         SET missed_set_out_photo_path = COALESCE(set_out_photo_path, missed_set_out_photo_path),
             set_out_at = NULL, set_out_photo_path = NULL, set_out_note = NULL, set_out_distance_m = NULL
       WHERE order_id = o.id;
    END IF;
    -- CHANGED (Q1-06, DEC-381): a free asker hears about the giver, the free pickup and the 30-day pause.
    IF o.paid_with = 'free' THEN
      SELECT string_agg(i.title, ', ' ORDER BY i.title) INTO v_title
        FROM public.declutter_cart_items c JOIN public.declutter_items i ON i.id = c.item_id WHERE c.order_id = o.id;
      PERFORM public.declutter_notify(o.buyer_id, 'warning', 'You missed your free pickup',
        format('The giver says you didn''t come for "%s". You can pick one new time. Miss again and it goes back up, you get a strike, and you can''t ask for free items for 30 days. If you were there, report it on your order.',  -- CHANGED (Q4-54 FTU-1160)
               COALESCE(v_title, 'your free item')),
        '/declutter?view=cart', o.seller_id);
    ELSE
      PERFORM public.declutter_notify(o.buyer_id, 'warning', 'You missed your pickup',
        'The seller says you did not show up. You can book one new time before your 7-day pickup deadline. Miss again and the sale is cancelled with a strike. If you were there, report it on your order.',  -- CHANGED (Q4-54 FTU-1160)
        '/declutter?view=cart', o.seller_id);
    END IF;
    RETURN jsonb_build_object('result', 'buyer_may_rebook');
  END IF;
  RETURN public.declutter_close_paid_order(o.id, 'buyer_no_show', 'buyer', 'not_picked_up',
    'You missed a booked Declutter pickup again. The item price was refunded.');
END;
$function$;

REVOKE ALL ON FUNCTION public.declutter_report_no_show(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_report_no_show(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.declutter_close_paid_order(p_order_id uuid, p_reason text, p_strike_side text,
  p_strike_reason text, p_why text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  o public.declutter_orders;
  v_refund uuid;
  v_seller_fault boolean := p_reason IN ('seller_no_show', 'not_as_described', 'seller_backed_out', 'ship_lost');
  r record;
  v_struck boolean := false;
  v_task public.helpr_tasks;
  v_reserved integer;
  -- Shipping S6 2d: the shipping held back from a buyer-fault refund until the label is voided.
  v_ship integer := 0;
  v_label record;
  -- CHANGED (Q1928 gap 3): the reason the refund is recorded under.
  v_fee_reason text := p_reason;
  -- CHANGED (Q1-06, DEC-381): a missed free pickup's 30-day pause, and the item it names.
  v_free_until timestamptz;
  v_title text;
BEGIN
  SELECT * INTO o FROM public.declutter_orders WHERE id = p_order_id;
  -- A free claim (20261027170717) has no payment to refund: it closes, the strike rules still apply.
  IF o.status IS NOT DISTINCT FROM 'paid' AND o.paid_with = 'free' THEN
    UPDATE public.declutter_orders SET status = 'refunded', close_reason = 'refunded', closed_at = now() WHERE id = o.id;
    SELECT string_agg(i.title, ', ' ORDER BY i.title) INTO v_title
      FROM public.declutter_cart_items c JOIN public.declutter_items i ON i.id = c.item_id WHERE c.order_id = o.id;
    FOR r IN
      UPDATE public.declutter_cart_items c
         SET status = CASE WHEN v_seller_fault THEN 'cancelled_by_seller' ELSE 'missed' END, closed_at = now()
       WHERE c.order_id = o.id AND c.status = 'paid'
      RETURNING c.item_id, c.id
    LOOP
      UPDATE public.declutter_items SET status = CASE WHEN v_seller_fault THEN 'withdrawn' ELSE 'live' END, updated_at = now()
       WHERE id = r.item_id AND status = 'sold';
      IF p_strike_side IS NOT NULL AND NOT v_struck THEN
        -- The callers' words speak of refunds and card fees; a free pickup has neither.
        PERFORM public.declutter_give_strike(CASE WHEN p_strike_side = 'seller' THEN o.seller_id ELSE o.buyer_id END,
          p_strike_side, p_strike_reason, r.item_id,
          CASE WHEN p_strike_side = 'seller' THEN 'You did not show up for a booked free Declutter pickup.'
               ELSE 'You missed a booked free Declutter pickup.' END, r.id);
        v_struck := true;
      END IF;
    END LOOP;
    -- CHANGED (Q1-06, DEC-381): a missed free pickup pauses asking for free items for 30 days (owner 2026-10-29). The
    -- pause row is written here: close_reason stays 'refunded' (CHECK declutter_orders_close_reason has no
    -- 'buyer_no_show'), so the old trigger on close_reason never fired. A pause already running is never shortened.
    -- Only a booked pickup that was missed pauses: a free claim closed at 7 days with no time ever picked keeps the
    -- plain "Free pickup cancelled" notice (it was never a missed pickup).
    IF p_reason = 'buyer_no_show' AND o.buyer_id IS NOT NULL
       AND EXISTS (SELECT 1 FROM public.declutter_bookings bk WHERE bk.order_id = o.id
                    AND (bk.slot_start IS NOT NULL OR bk.pickup_day IS NOT NULL OR bk.buyer_missed_at IS NOT NULL)) THEN
      v_free_until := now() + interval '30 days';
      INSERT INTO public.declutter_free_pauses (user_id, free_blocked_until, order_id)
      VALUES (o.buyer_id, v_free_until, o.id)
      ON CONFLICT (user_id) DO UPDATE
        SET free_blocked_until = GREATEST(public.declutter_free_pauses.free_blocked_until, EXCLUDED.free_blocked_until),
            order_id = EXCLUDED.order_id
      RETURNING free_blocked_until INTO v_free_until;
      PERFORM public.declutter_notify(o.buyer_id, 'payment', 'You missed your free pickup',
        format('"%s": you didn''t come at your pickup time, so it went back up for others. You can ask for free items again on %s.',
               COALESCE(v_title, 'Your free item'), to_char(v_free_until AT TIME ZONE 'America/Chicago', 'FMMonth FMDD')),
        '/declutter?view=cart', o.seller_id);
    ELSE
      PERFORM public.declutter_notify(o.buyer_id, 'payment', 'Free pickup cancelled',
        'This free pickup was cancelled. Nothing was charged.', '/declutter?view=cart', o.seller_id);
    END IF;
    PERFORM public.declutter_notify(o.seller_id, 'payment', 'Free pickup cancelled',
      CASE WHEN v_seller_fault THEN 'This free pickup was cancelled.'
           ELSE 'This free pickup was cancelled. Your item is back up.' END,
      '/declutter?view=sales', o.buyer_id);
    RETURN jsonb_build_object('result', 'cancelled', 'free', true);
  END IF;
  -- CHANGED (Q?giftclose): a gift-only order (the gift paid it all: no payment intent, gift_cents > 0) is paid too; its
  -- refund row is all gift with no payment intent (declutter_record_refund, 20261105042758). An order with neither is
  -- still refused.
  IF o.status IS DISTINCT FROM 'paid' OR (o.stripe_payment_intent_id IS NULL AND COALESCE(o.gift_cents, 0) <= 0) THEN
    RAISE EXCEPTION 'order_not_paid' USING ERRCODE = '55000';
  END IF;
  IF EXISTS (SELECT 1 FROM public.declutter_payouts p WHERE p.order_id = o.id) THEN
    RAISE EXCEPTION 'already_paid_out' USING ERRCODE = '55000';
  END IF;
  -- Slice 5: the order's Helpr task.
  SELECT t.* INTO v_task FROM public.declutter_order_deliveries od JOIN public.helpr_tasks t ON t.id = od.task_id
   WHERE od.order_id = o.id FOR UPDATE OF t;
  IF v_task.id IS NOT NULL THEN
    IF v_task.status IN ('picked_up', 'delivered') THEN
      PERFORM public.helpr_task_confirm(v_task.id, 'admin', NULL);
    ELSIF v_task.status IN ('open', 'accepted') THEN
      PERFORM public.helpr_task_close(v_task.id, 'cancelled', p_reason);
    END IF;
  END IF;
  v_reserved := public.declutter_delivery_reserved_cents(o.id);
  -- CHANGED (Q1928 gap 3, lead 11-02): a seller who can no longer sell (declutter_seller_out: banned, suspended, 3
  -- strikes, under 18, flagged business-like) when a paid sale is closed as the buyer's no-show or nobody's fault owes
  -- the card fee, as at payment (owner answer 7): the refund is recorded as seller_out, so the buyer gets every cent
  -- (less a Helpr's delivery reserve) and the fee is the seller's debt. The item's status is unchanged.
  -- CHANGED (Q4-95 DEC-173, small call S1): the buyer gets no strike then. A banned or paused seller can't answer, post a
  -- porch photo or tap Picked up, so a missed pickup is not the buyer's doing; the seller's own strikes are unchanged.
  IF p_reason IN ('buyer_no_show', 'admin_no_fault') AND public.declutter_seller_out(o.seller_id) THEN
    v_fee_reason := 'seller_out';
  END IF;
  -- CHANGED (Shipping S6 2d, spec 5.3 / section 11 fix 5): a buyer-fault close of a shipped order whose label was bought
  -- refunds everything else now and the SHIPPING only once the label is voided (declutter_ship_refund_after_void). A
  -- seller-fault close still refunds everything now (a rejected void is the seller's debt: 20261102045553).
  IF v_fee_reason IN ('buyer_no_show', 'admin_buyer_fault', 'buyer_cancelled', 'buyer_restarted_checkout') THEN  -- CHANGED (Q1928 gap 3)
    v_ship := COALESCE(public.declutter_shipping_reserved_cents(o.id), 0);
  END IF;
  -- CHANGED (Q1935, restored: 2d was restated from a base before 20261102040952): the card fee prorated to the part
  -- refunded. CHANGED (Q1928 gap 3): recorded under v_fee_reason.
  v_refund := public.declutter_record_refund(o.id, o.stripe_payment_intent_id, v_fee_reason, o.total_cents - v_reserved - v_ship,
    public.declutter_card_fee_left(o.card_fee_cents, o.total_cents, v_reserved));
  UPDATE public.declutter_orders SET status = 'refunded', close_reason = 'refunded', closed_at = now() WHERE id = o.id;
  FOR r IN
    UPDATE public.declutter_cart_items c
       SET status = CASE WHEN v_seller_fault THEN 'cancelled_by_seller' ELSE 'missed' END, closed_at = now()
     WHERE c.order_id = o.id AND c.status = 'paid'
    RETURNING c.item_id, c.id
  LOOP
    UPDATE public.declutter_items SET status = CASE WHEN v_seller_fault THEN 'withdrawn' ELSE 'live' END, updated_at = now()
     WHERE id = r.item_id AND status = 'sold';
    -- One strike per order, recorded against its first line. CHANGED (Q4-95 DEC-173): none for the buyer of an out seller.
    IF p_strike_side IS NOT NULL AND NOT v_struck AND NOT (p_strike_side = 'buyer' AND v_fee_reason = 'seller_out') THEN
      PERFORM public.declutter_give_strike(CASE WHEN p_strike_side = 'seller' THEN o.seller_id ELSE o.buyer_id END,
        p_strike_side, p_strike_reason, r.item_id, p_why, r.id);
      v_struck := true;
    END IF;
  END LOOP;
  -- S6 2d: the held-back shipping. A test label not yet handed to the carrier is sent to be voided (the label worker
  -- voids it; the same compare-and-set as requestShipVoid); a live one is paged, never voided by itself. A label
  -- already voided gives the shipping back at once. A rejected void or a parcel already scanned: the buyer keeps no
  -- shipping (spec 5.3).
  IF v_ship > 0 THEN
    SELECT s.id, s.label_state, s.label_mode, s.accepted_at INTO v_label
      FROM public.shipments s WHERE s.declutter_order_id = o.id FOR UPDATE;
    IF v_label.label_state = 'bought' AND v_label.accepted_at IS NULL THEN
      IF v_label.label_mode = 'test' THEN
        UPDATE public.shipments SET label_state = 'void_requested', last_error = NULL, next_attempt_at = now()
         WHERE id = v_label.id AND label_state = 'bought' AND accepted_at IS NULL;
      ELSE
        PERFORM public.log_cron_defect('declutter_close_paid_order-live-void', o.id::text,
          format('order %s was cancelled on the buyer (%s); its LIVE label must be voided by hand, then the shipping refunded', o.id, p_reason));
      END IF;
    ELSIF v_label.label_state = 'voided' THEN
      PERFORM public.declutter_ship_refund_after_void(o.id);
    END IF;
  END IF;
  -- CHANGED (Q2106 S3b step 5): the text is unchanged; declutter_refund_notice_names_gift names the gift balance
  -- for the refund row's gift share (a card-only refund's text comes back as is).
  PERFORM public.declutter_notify(o.buyer_id, 'payment', 'Refund on its way', public.declutter_refund_notice_names_gift(v_refund,
    CASE WHEN v_seller_fault AND v_reserved > 0
         THEN format('$%s is coming back to your card. What you paid for delivery went to the Helpr who made the trip.',
                     to_char((o.total_cents - v_reserved) / 100.0, 'FM999990.00'))
         WHEN v_seller_fault
         THEN format('All $%s is coming back to your card.', to_char(o.total_cents / 100.0, 'FM999990.00'))
         -- CHANGED (LEAD-ADMIN-HELPR-FAULT): the Helpr's fault refunds everything, delivery included (the task failed,
         -- so nothing is reserved); it said "The card fee is not refunded".
         WHEN p_reason = 'helpr_fault'
         THEN format('All $%s is coming back to your card, delivery included.', to_char((o.total_cents - v_reserved) / 100.0, 'FM999990.00'))
         -- S6 2d: the shipping is said apart: it comes back once the label is cancelled.
         -- CHANGED (Q1928 gap 3): an out seller's close gives every cent back (less a Helpr's delivery reserve).
         WHEN v_fee_reason = 'seller_out'
         THEN format('$%s is coming back to your card.', to_char((o.total_cents - v_reserved) / 100.0, 'FM999990.00'))
         WHEN p_reason IN ('buyer_no_show', 'admin_buyer_fault') AND v_ship > 0
         THEN format(CASE WHEN o.tax_cents > 0 THEN 'The item price and its tax, $%s, is coming back to your card. The $%s for shipping comes back once the shipping label is cancelled.'
                          ELSE 'The item price, $%s, is coming back to your card. The $%s for shipping comes back once the shipping label is cancelled.' END,
                     to_char((o.total_cents - v_reserved - v_ship - o.premium_cents) / 100.0, 'FM999990.00'), to_char(v_ship / 100.0, 'FM999990.00'))
         -- CHANGED (A3-72): a seller delivery nobody set a time for in 7 days: everything back.
         WHEN p_reason = 'delivery_never_booked'
         THEN format('No delivery time was picked within 7 days, so the order is cancelled. All $%s is coming back to your card.',
                     to_char((o.total_cents - v_reserved) / 100.0, 'FM999990.00'))
         WHEN p_reason IN ('buyer_no_show', 'admin_buyer_fault')
         THEN format(CASE WHEN o.tax_cents > 0 THEN 'The item price and its tax, $%s, is coming back to your card.'
                          ELSE 'The item price, $%s, is coming back to your card.' END,
                     to_char((o.total_cents - v_reserved - o.premium_cents) / 100.0, 'FM999990.00'))
         WHEN v_ship > 0
         THEN format('Your refund is on its way. The $%s for shipping comes back once the shipping label is cancelled.', to_char(v_ship / 100.0, 'FM999990.00'))
         ELSE 'Your refund is on its way.' END),
    '/declutter?view=cart', o.seller_id);
  PERFORM public.declutter_notify(o.seller_id, 'payment', 'Sale cancelled',
    CASE WHEN v_seller_fault THEN 'This sale was cancelled and the buyer refunded.'
         -- S6 2d: a shipped sale cancelled before the parcel left: the label is cancelled, so nothing goes in the mail.
         WHEN v_ship > 0 THEN 'This sale was cancelled and the buyer refunded. Don''t ship it: its label is being cancelled. Your item is back on sale.'
         -- CHANGED (A3-72)
         WHEN p_reason = 'delivery_never_booked'
         THEN 'No delivery time was picked within 7 days, so this sale was cancelled and the buyer refunded. Your item is back on sale.'
         ELSE 'This sale was cancelled and the buyer refunded. Your item is back on sale.' END,
    '/declutter?view=sales', o.buyer_id);
  RETURN public.declutter_refund_answer(v_refund);
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_close_paid_order(uuid, text, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.declutter_close_paid_order(uuid, text, text, text, text) TO service_role;

CREATE OR REPLACE FUNCTION public.declutter_my_handover(p_order_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  o public.declutter_orders;
  h public.declutter_handovers;
  v_side text;
BEGIN
  SELECT * INTO o FROM public.declutter_orders WHERE id = p_order_id;
  v_side := public.declutter_order_side(o.buyer_id, o.seller_id, v_uid);
  IF v_side IS NULL OR o.status NOT IN ('paid', 'handed_over') THEN
    RAISE EXCEPTION 'item_not_found' USING ERRCODE = 'PT404';
  END IF;
  SELECT * INTO h FROM public.declutter_handovers WHERE order_id = o.id;
  -- No code and no QR reach either side (owner 2026-10-18: porch pickup only).
  RETURN jsonb_build_object(
    'order_id', o.id, 'status', o.status, 'side', v_side,
    'confirmed_by', h.confirmed_by, 'confirmed_at', h.confirmed_at,
    'set_out_at', h.set_out_at, 'set_out_photo_path', h.set_out_photo_path,
    'set_out_note', h.set_out_note,
    'picked_up_at', h.picked_up_at, 'picked_up_photo_path', h.picked_up_photo_path,
    'seller_confirmed_at', h.seller_confirmed_at,
    'no_show_reported_at', h.no_show_reported_at, 'no_show_answer_by', h.no_show_answer_by,
    -- CHANGED (Q4-95 DEC-173): the buyer of a paid order hears that the seller can't sell right now (banned, paused,
    -- 3 strikes: declutter_seller_out), so the card can say the order ends with their money back and no strike. One
    -- yes/no, never why; the seller's own read is always false.
    'seller_out', v_side = 'buyer' AND o.status = 'paid' AND public.declutter_seller_out(o.seller_id));
END;
$function$;

REVOKE ALL ON FUNCTION public.declutter_my_handover(p_order_id uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_my_handover(p_order_id uuid) TO authenticated, service_role;

-- FTU-0810 (fix queue 12-03 Q4-95): the seller who really missed it says so, and the order closes now the way an
-- unanswered no-show report closes at its 24 hours (declutter_handover_sweep step (e), 20261203191532): seller_no_show,
-- the buyer gets everything back, the seller gets the strike and the refund's cost comes out of their next payout.
-- Only the seller of a PAID order the buyer reported as a no-show, while no problem is open (once they answered "I was
-- there" Louisiana Helpr decides). After the 24 hours it still closes the same way, as the sweep would.
CREATE OR REPLACE FUNCTION public.declutter_seller_missed_it(p_order_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  o public.declutter_orders;
  h public.declutter_handovers;
  v_side text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  o := public.declutter_lock_order(p_order_id);
  v_side := public.declutter_order_side(o.buyer_id, o.seller_id, v_uid);
  IF v_side IS NULL THEN
    RAISE EXCEPTION 'item_not_found' USING ERRCODE = 'PT404';
  END IF;
  IF v_side <> 'seller' THEN
    RAISE EXCEPTION 'wrong_side' USING ERRCODE = '42501';
  END IF;
  IF o.status <> 'paid' THEN
    RAISE EXCEPTION 'order_not_paid' USING ERRCODE = '55000';
  END IF;
  SELECT * INTO h FROM public.declutter_handovers WHERE order_id = o.id;
  IF h.no_show_reported_at IS NULL THEN
    RAISE EXCEPTION 'no_show_not_reported' USING ERRCODE = '55000';
  END IF;
  IF EXISTS (SELECT 1 FROM public.declutter_problems p WHERE p.order_id = o.id AND p.status = 'open') THEN
    RAISE EXCEPTION 'problem_open' USING ERRCODE = '55000';
  END IF;
  RETURN public.declutter_close_paid_order(o.id, 'seller_no_show', 'seller', 'seller_no_show',
    CASE WHEN o.handover = 'seller_delivery'
         THEN 'You did not deliver a booked Declutter order. The buyer got everything back, delivery included; the cost of that refund comes out of your next Declutter payout.'
         ELSE 'You did not show up for a booked Declutter pickup. The buyer got everything back; the cost of that refund comes out of your next Declutter payout.' END);
END;
$fn$;

REVOKE ALL ON FUNCTION public.declutter_seller_missed_it(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_seller_missed_it(uuid) TO authenticated, service_role;
