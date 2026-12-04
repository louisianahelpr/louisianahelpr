-- Fix queue 12-03, packet Q1-06 (Declutter: free items and porch no-shows). Three findings from the 12-03 deep audit,
-- each checked against the newest function bodies in this repo before this file was written.
--
-- DEC-156: a porch seller could tap "They didn't pick it up" without ever posting the porch photo. On a porch pickup
--   the buyer can't take the item, tap "I got it" or take a pickup photo until that photo is in (porch_photo_not_in),
--   so a seller who never put the item out could still mark the buyer as the one who missed, use up the buyer's one
--   rebook and, on a second report, close the sale with a buyer strike. declutter_report_no_show's porch seller branch
--   now refuses with porch_photo_first until set_out_at is set.
-- DEC-155: after the seller reported a missed porch pickup, the old porch photo (set_out_at / set_out_photo_path) stayed
--   on the handover row. The buyer's rebooked pickup then counted as already out: the sweep paid the seller 24 hours
--   after the new time though nobody put the item out again, the buyer's "They didn't show" was refused
--   (seller_set_out), and a legacy porch DAY could not be rebooked at all. The seller's report now clears the porch
--   state (set_out_at, set_out_photo_path, set_out_note, set_out_distance_m) on the same row and keeps the old photo
--   as evidence in the new column missed_set_out_photo_path. declutter_handover_photo_unattached counts that column
--   as attached, so the seller's DELETE policy can't remove the evidence. A second report needs a new photo (DEC-156).
-- DEC-381: the 30-day pause from free items after a missed free pickup never happened. Its only writer was the trigger
--   trg_declutter_orders_free_pause_on_no_show, which fires on close_reason = 'buyer_no_show', a value nothing writes
--   and CHECK declutter_orders_close_reason does not allow (a free close writes 'refunded'). declutter_close_paid_order's
--   free branch now writes the pause row itself when p_reason = 'buyer_no_show' (strike kept: the current rule,
--   20261118002340 "the strike rules still apply") and tells the asker the date they can ask again. The dead trigger
--   and its function are dropped. declutter_report_no_show's first-miss notice to a free asker now speaks of the free
--   pickup, the giver and the pause (it said "the seller" and "the sale is cancelled with a strike").
--
-- Each function is restated from its newest definition; only the lines marked CHANGED (Q1-06) differ:
--   declutter_report_no_show            20261103221614_q2390_review_refund_withdraw_no_show_cancel_book_not_found_is_404
--   declutter_handover_photo_unattached 20261112060000_declutter_order_talk_photos
--   declutter_close_paid_order          20261118002340_declutter_gift_only_close_and_refund
-- Grants are as before. Replay-safe: ADD COLUMN IF NOT EXISTS, CREATE OR REPLACE, DROP ... IF EXISTS.
-- Proof: src/test/pglite/declutterPorchNoShowAndFreePause.pglite.mjs (3x replay; NEW_MIGRATION=skip is red).
-- Guard: src/test/fixQueue1203/q1-06.test.tsx.

ALTER TABLE public.declutter_handovers ADD COLUMN IF NOT EXISTS missed_set_out_photo_path text;
COMMENT ON COLUMN public.declutter_handovers.missed_set_out_photo_path IS
  'DEC-155 (12-03): the porch photo from a pickup the seller reported as missed, kept as evidence after set_out_* is cleared for the rebooked pickup.';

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
    v_from := COALESCE(b.porch_until,
      ((b.slot_start AT TIME ZONE 'America/Chicago')::date + 1)::timestamp AT TIME ZONE 'America/Chicago');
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
        format('The giver says you didn''t come for "%s". You can pick one new time. Miss again and it goes back up, you get a strike, and you can''t ask for free items for 30 days.',
               COALESCE(v_title, 'your free item')),
        '/declutter?view=cart', o.seller_id);
    ELSE
      PERFORM public.declutter_notify(o.buyer_id, 'warning', 'You missed your pickup',
        'The seller says you did not show up. You can book one new time before your 7-day pickup deadline. Miss again and the sale is cancelled with a strike.',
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

CREATE OR REPLACE FUNCTION public.declutter_handover_photo_unattached(p_name text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
  SELECT COALESCE(
    p_name IS NOT NULL
    AND (SELECT auth.uid()) IS NOT NULL
    AND array_length(string_to_array(p_name, '/'), 1) = 5
    AND split_part(p_name, '/', 1) = (SELECT auth.uid())::text
    AND split_part(p_name, '/', 2) = 'declutter'
    AND ((split_part(p_name, '/', 3) = 'handover'
          AND NOT EXISTS (SELECT 1 FROM public.declutter_handovers h
                           -- CHANGED (Q1-06, DEC-155): a missed pickup's porch photo is kept as evidence, so it is attached.
                           WHERE h.set_out_photo_path = p_name OR h.picked_up_photo_path = p_name
                              OR h.missed_set_out_photo_path = p_name))
         -- CHANGED 20261112060000 (F389): an order-chat photo that no message holds.
         OR (split_part(p_name, '/', 3) = 'talk'
             AND NOT EXISTS (SELECT 1 FROM public.declutter_order_talk_messages m WHERE m.photo_path = p_name))),
    false);
$fn$;
REVOKE ALL ON FUNCTION public.declutter_handover_photo_unattached(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_handover_photo_unattached(text) TO authenticated, service_role;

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
  -- (less a Helpr's delivery reserve) and the fee is the seller's debt. Strikes and the item's status are unchanged.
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
    -- One strike per order, recorded against its first line.
    IF p_strike_side IS NOT NULL AND NOT v_struck THEN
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

-- CHANGED (Q1-06, DEC-381): the dead trigger. It fired only on close_reason = 'buyer_no_show', which nothing writes and
-- the CHECK refuses; declutter_close_paid_order writes the pause itself now.
DROP TRIGGER IF EXISTS trg_declutter_orders_free_pause_on_no_show ON public.declutter_orders;
DROP FUNCTION IF EXISTS public.declutter_free_pause_on_no_show();
