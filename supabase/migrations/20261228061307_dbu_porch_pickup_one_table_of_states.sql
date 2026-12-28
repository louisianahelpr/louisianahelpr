-- DBU-02, DBU-03, DBU-04, DBU-12: a porch pickup follows one table of states (docs/specs/declutter-porch-pickup.md), and
-- the clock is the window the buyer picked (declutter_orders.pickup_slot_end), not the 30 minutes kept on the booking.
--   declutter_report_no_show          the buyer's "It wasn't put out" opens when that window ends, not 15 minutes in.
--                                     After the seller moved a pickup that was already out, that report goes to our team.
--   declutter_book_pickup             a seller's move to another day clears the old porch photo, so they are asked again. The
--                                     buyer can't move it to another day once it is out (seller_set_out).
--   declutter_pickup_reminder_sweep   says the window and "don't go before it's out"; asks nothing of a seller already done.
--   declutter_my_cart                 a window that ended with no photo counts as the buyer's move (buyer_state.late_from).
-- No fee, refund or payout rule changes. Each is restated from its newest definition:
--   20261215210440_dec175_buyer_answers_seller_no_show.sql, 20261207174354_declutter_booked_notice_names_the_item.sql,
--   20261211170000_declutter_no_helpr_becomes_a_meetup.sql, 20261228061101_dbu01_open_orders_never_leave_the_list.sql. Safe to apply again.
-- PGlite: node src/test/pglite/dbuPorchPickupStates.pglite.mjs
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
  -- CHANGED (DEC-175): the seller said the buyer missed it again; the buyer answers that, and can't report back.
  IF v_side = 'buyer' AND h.buyer_no_show_reported_at IS NOT NULL THEN
    RAISE EXCEPTION 'buyer_no_show_reported' USING ERRCODE = '55000',
      HINT = 'The seller says you didn''t come. Answer that on this order.';
  END IF;
  -- CHANGED (DEC-175): the seller's report again (a double tap) answers the same 24 hours.
  IF v_side = 'seller' AND h.buyer_no_show_reported_at IS NOT NULL THEN
    RETURN jsonb_build_object('result', 'buyer_told', 'answer_by', h.buyer_no_show_answer_by);
  END IF;
  IF v_side = 'seller' AND h.no_show_reported_at IS NOT NULL THEN
    RAISE EXCEPTION 'no_show_reported' USING ERRCODE = '55000',
      HINT = 'The buyer says you didn''t show. Answer that report on this order.';
  END IF;
  -- A porch DAY (20261028225038): the seller has all day to put it out, so the buyer's report opens when the day
  -- ends (declutter_pickup_anchor); a booked time keeps its 15 minutes.
  v_from := CASE WHEN b.pickup_day IS NOT NULL THEN public.declutter_pickup_anchor(b.slot_start, b.pickup_day)
                 -- CHANGED (DBU-03): the porch buyer waits for the end of the window they booked (or the seller's later "out
                 -- until"): until then the seller still has time to put it out. It opened 15 minutes in.
                 WHEN o.handover = 'porch' AND v_side = 'buyer' THEN GREATEST(COALESCE(CASE WHEN o.pickup_slot_start = b.slot_start THEN o.pickup_slot_end END, b.slot_start + interval '30 minutes'), b.porch_until)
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
      HINT = CASE WHEN b.pickup_day IS NOT NULL THEN 'Wait until the pickup day is over.'
                  WHEN o.handover = 'porch' AND v_side = 'buyer' THEN 'The seller has until the end of your pickup time to put it out.' ELSE 'Wait 15 minutes after the booked time.' END;
  END IF;
  -- CHANGED (DBU-04 review): it was out once, and the seller then moved the day, which cleared that photo. The buyer may
  -- have it already, so a quiet seller is not an answer here: no refund by itself, our team looks at both sides.
  IF v_side = 'buyer' AND o.handover = 'porch' AND h.missed_set_out_photo_path IS NOT NULL AND b.seller_reschedules >= 1 THEN
    PERFORM public.declutter_report_problem(o.id, 'not_received', 'It wasn''t put out at the new pickup time.', '{}'::text[]);
    RETURN jsonb_build_object('result', 'team_told');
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
  -- CHANGED (DEC-175, owner 2026-12-15 Q14 "A"): the second miss no longer closes the sale on one tap. The buyer gets
  -- the same 24 hours to answer that a seller gets (declutter_start_no_show_answer). No answer: the sweep closes it as
  -- this did (declutter_handover_sweep (g): item price back, a buyer strike, the item back on sale). An answer: a
  -- problem for Louisiana Helpr, with the money held (declutter_answer_buyer_no_show).
  INSERT INTO public.declutter_handovers (order_id, code) VALUES (o.id, public.declutter_new_handover_code())
  ON CONFLICT (order_id) DO NOTHING;
  UPDATE public.declutter_handovers
     SET buyer_no_show_reported_at = now(), buyer_no_show_answer_by = now() + interval '24 hours'
   WHERE order_id = o.id
  RETURNING * INTO h;
  PERFORM public.declutter_notify(o.buyer_id, 'declutter_pickups',
    CASE WHEN o.paid_with = 'free' THEN 'The giver says you missed your pickup again' ELSE 'The seller says you missed your pickup again' END,
    format('About %s. If you were there, answer within 24 hours on your order. If you don''t, %s',
           public.declutter_order_items_named(o.id),
           CASE WHEN o.paid_with = 'free' THEN 'the pickup is cancelled, you get a strike, and you can''t ask for free items for 30 days.'
                ELSE 'the sale is cancelled with a strike and the item price is refunded.' END),
    '/declutter?tab=buying', o.seller_id);
  RETURN jsonb_build_object('result', 'buyer_told', 'answer_by', h.buyer_no_show_answer_by);
END;
$function$;
REVOKE ALL ON FUNCTION public.declutter_report_no_show(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_report_no_show(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.declutter_book_pickup(p_order_id uuid, p_slot_start timestamptz)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  o public.declutter_orders;
  b public.declutter_bookings;
  v_side text;
  v_kind text;
  -- CHANGED (Q1-06 review, DEC-159): the door pickup's frozen place, for the seller's notice.
  v_place text;
  -- CHANGED (DBU-04): the porch photo counts for the new time (taken the same Louisiana day).
  v_out boolean := false;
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
  IF p_slot_start IS NULL OR p_slot_start <= now() OR p_slot_start + interval '30 minutes' > o.paid_at + interval '7 days' THEN
    RAISE EXCEPTION 'invalid_slot' USING ERRCODE = '22023',
      HINT = 'Pick a time in the future, before the 7-day pickup deadline.';
  END IF;
  SELECT * INTO b FROM public.declutter_bookings WHERE order_id = o.id FOR UPDATE;
  IF v_side = 'buyer' THEN
    IF NOT public.declutter_order_slot_in_windows(o.id, o.seller_id, p_slot_start) THEN
      RAISE EXCEPTION 'invalid_slot' USING ERRCODE = '22023', HINT = 'Pick a time inside the seller''s pickup times.';
    END IF;
    -- CHANGED (DBU-04 review): it is out on the porch, so the buyer may have it already. A move to another day would clear
    -- the photo, and "It wasn't put out" would then refund them. Refused, as declutter_book_porch_day does; the seller can
    -- still move it. Another time the same day keeps the photo.
    IF o.handover = 'porch' AND EXISTS (SELECT 1 FROM public.declutter_handovers h WHERE h.order_id = o.id AND h.set_out_at IS NOT NULL
         AND (h.set_out_at AT TIME ZONE 'America/Chicago')::date <> (p_slot_start AT TIME ZONE 'America/Chicago')::date) THEN
      RAISE EXCEPTION 'seller_set_out' USING ERRCODE = '55000',
        HINT = 'It is already out on the porch, so you can''t pick another day. Message the seller: they can move it.';
    END IF;
    IF b.order_id IS NULL THEN
      v_kind := 'booked';
    ELSIF b.slot_start IS NULL THEN
      IF b.buyer_rebooked THEN
        RAISE EXCEPTION 'reschedule_used' USING ERRCODE = '55000';
      END IF;
      v_kind := 'rebooked';
    ELSE
      IF b.buyer_reschedules >= 1 THEN
        RAISE EXCEPTION 'reschedule_used' USING ERRCODE = '55000', HINT = 'You already moved this pickup once.';
      END IF;
      v_kind := 'rescheduled';
    END IF;
  ELSE
    IF b.order_id IS NULL OR b.slot_start IS NULL THEN
      RAISE EXCEPTION 'not_booked_yet' USING ERRCODE = '55000', HINT = 'The buyer books the pickup first.';
    END IF;
    IF b.seller_reschedules >= 1 THEN
      RAISE EXCEPTION 'reschedule_used' USING ERRCODE = '55000', HINT = 'You already moved this pickup once.';
    END IF;
    v_kind := 'seller_rescheduled';
  END IF;
  IF b.order_id IS NULL THEN
    INSERT INTO public.declutter_bookings (order_id, buyer_id, seller_id, slot_start, slot_end)
    VALUES (o.id, o.buyer_id, o.seller_id, p_slot_start, p_slot_start + interval '30 minutes');
    INSERT INTO public.declutter_handovers (order_id, code) VALUES (o.id, public.declutter_new_handover_code())
    ON CONFLICT (order_id) DO NOTHING;
  ELSE
    UPDATE public.declutter_bookings
       SET slot_start = p_slot_start, slot_end = p_slot_start + interval '30 minutes', updated_at = now(),
           -- a moved porch slot asks the seller again (row 97)
           porch_mode = NULL, porch_until = NULL,
           buyer_reschedules = buyer_reschedules + CASE WHEN v_kind = 'rescheduled' THEN 1 ELSE 0 END,
           seller_reschedules = seller_reschedules + CASE WHEN v_kind = 'seller_rescheduled' THEN 1 ELSE 0 END,
           buyer_rebooked = buyer_rebooked OR v_kind = 'rebooked'
     WHERE order_id = o.id;
  END IF;
  -- CHANGED (DBU-04): a porch pickup the seller moved to another day starts over: the item has to be put out again, so the old photo no
  -- longer counts (kept as evidence, as declutter_report_no_show keeps a missed day's). Left in place, the buyer was sent to
  -- the porch at once, could not say it wasn't put out, and the sale paid by itself a day after the new time.
  IF o.handover = 'porch' THEN
    UPDATE public.declutter_handovers
       SET missed_set_out_photo_path = COALESCE(set_out_photo_path, missed_set_out_photo_path),
           set_out_at = NULL, set_out_photo_path = NULL, set_out_note = NULL, set_out_distance_m = NULL
     WHERE order_id = o.id AND set_out_at IS NOT NULL
       AND (set_out_at AT TIME ZONE 'America/Chicago')::date <> (p_slot_start AT TIME ZONE 'America/Chicago')::date;
    v_out := EXISTS (SELECT 1 FROM public.declutter_handovers h WHERE h.order_id = o.id AND h.set_out_at IS NOT NULL);
  END IF;
  -- A3-63 follow-up (lead 11-01): the order's chosen time follows the booking, so a moved (or later-booked) pickup
  -- keeps the checkout's shape: a porch pickup is the 2-hour window the seller leaves it out for, cut at the end of
  -- the seller's hours (declutter_checkout_pickup_end, 20261101191500); a door pickup or a meetup is the 30-minute
  -- time. A start outside every window (the seller's free-typed move) keeps 30 minutes.
  IF o.handover IN ('porch', 'pickup_home', 'meetup') THEN
    UPDATE public.declutter_orders
       SET pickup_slot_start = p_slot_start,
           pickup_slot_end = COALESCE(public.declutter_checkout_pickup_end(o.id, o.seller_id, o.handover, p_slot_start),
                                      p_slot_start + interval '30 minutes')
     WHERE id = o.id;
  END IF;
  -- CHANGED (Q1-06 review, DEC-159): a door pickup tells the SELLER which of their places the buyer picked at checkout
  -- (declutter_order_porch_places), built as the 1-hour reminder builds it (20261203175523): the seller's label with its
  -- address, the address alone when there is no label. No frozen place, or the buyer's own notice: reads as before.
  IF v_side = 'buyer' AND o.handover = 'pickup_home' THEN
    v_place := public.declutter_door_place_line(o.id, o.seller_id);
  END IF;
  -- CHANGED 20261207174354 (FTU-0813, fix queue 12-03 Q3-22): a meetup is a meeting, not a "Pickup"; the seller of a
  -- porch order is told to put it out and post the porch photo; the link opens the order itself (&order=,
  -- useLinkedOrder), on the buyer's cart link too (declutter_notice_order_link adds it only to a bare ?tab= link). The
  -- item is named in front by the writer, as on every order notice (declutter_notice_names_item: "Lamp: Pickup is ...").
  PERFORM public.declutter_notify(CASE WHEN v_side = 'buyer' THEN o.seller_id ELSE o.buyer_id END, 'payment',
    CASE WHEN o.handover = 'meetup' THEN CASE v_kind WHEN 'booked' THEN 'Meeting booked' ELSE 'Meeting time changed' END
         ELSE CASE v_kind WHEN 'booked' THEN 'Pickup booked' ELSE 'Pickup time changed' END END,
    -- A porch pickup says its window ("Sat 11/7, 3–5 PM", declutter_pickup_when); the others say the time as before.
    format('%s is %s%s.%s', CASE WHEN o.handover = 'meetup' THEN 'The meeting' ELSE 'Pickup' END,
           CASE WHEN o.handover = 'porch' THEN COALESCE(public.declutter_pickup_when(o.id),
                                   to_char(p_slot_start AT TIME ZONE 'America/Chicago', 'Dy Mon FMDD at FMHH12:MI AM'))
                                 ELSE to_char(p_slot_start AT TIME ZONE 'America/Chicago', 'Dy Mon FMDD at FMHH12:MI AM') END,
           CASE WHEN v_place IS NULL THEN '' ELSE ', at ' || v_place END,
           -- CHANGED (DBU-04): each side is told what the new time asks of them, unless the item is already out that day.
           CASE WHEN o.handover <> 'porch' OR v_out THEN ''
                WHEN v_side = 'buyer' THEN ' Put it out by then and post the porch photo.'
                ELSE ' We''ll tell you when it''s out. Don''t go before then.' END),
    '/declutter?view=' || CASE WHEN v_side = 'buyer' THEN 'sales' ELSE 'cart' END || '&order=' || o.id::text,
    v_uid);
  RETURN jsonb_build_object('result', v_kind, 'slot_start', p_slot_start);
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_book_pickup(uuid, timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_book_pickup(uuid, timestamptz) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.declutter_pickup_reminder_sweep()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  r record;
  v_sent integer := 0;
  v_at text;
  v_what text;
  v_more integer;
  v_day text;
  v_buyer_title text;
  v_seller_title text;
  -- CHANGED (Q1-06, DEC-159): the door pickup's frozen place, for the seller.
  v_place text;
  -- CHANGED (Q1-06, DEC-160): the quiet porch orders and the admins told (Q1-06 review: v_what names the order too).
  q record;
  a record;
  -- CHANGED (Q4-18, DEC-162): the meetup's safe spot, frozen on the order.
  v_spot text;
  -- CHANGED (DBU-12): the porch window in words (declutter_pickup_when), as every other notice says it.
  v_when text;
BEGIN
  FOR r IN
    SELECT b.order_id, b.buyer_id, b.seller_id, b.slot_start, b.porch_mode, o.handover,
           -- CHANGED (DBU-12): the window's end, whether the item is out already and whether the buyer's one move is left.
           GREATEST(COALESCE(CASE WHEN o.pickup_slot_start = b.slot_start THEN o.pickup_slot_end END, b.slot_start + interval '30 minutes'), b.porch_until) AS window_end,
           o.pickup_slot_start IS NOT DISTINCT FROM b.slot_start AS window_known, b.buyer_reschedules,
           EXISTS (SELECT 1 FROM public.declutter_handovers h WHERE h.order_id = b.order_id AND h.set_out_at IS NOT NULL) AS is_out
      FROM public.declutter_bookings b
      JOIN public.declutter_orders o ON o.id = b.order_id
     WHERE b.slot_start IS NOT NULL
       AND b.slot_start > now()
       AND b.slot_start <= now() + interval '60 minutes'
       AND b.reminded_slot_start IS DISTINCT FROM b.slot_start
       AND o.status = 'paid'
       -- CHANGED (Q4-18, DEC-162): a booked safe-spot meetup is reminded too.
       AND o.handover IN ('pickup_home', 'porch', 'meetup')
     ORDER BY b.slot_start
       FOR UPDATE OF b SKIP LOCKED
  LOOP
   BEGIN
    UPDATE public.declutter_bookings
       SET reminded_slot_start = r.slot_start
     WHERE order_id = r.order_id
       AND reminded_slot_start IS DISTINCT FROM r.slot_start;
    CONTINUE WHEN NOT FOUND;
    -- CHANGED (Q4-18, DEC-163): the reminders below are about this order, so the bell row (declutter_notify_strict ->
    -- declutter_notice_order_link) and the email open it (&order=<id>), not the bare Buying or Selling tab.
    PERFORM public.declutter_notice_about(r.order_id);

    v_at := to_char(r.slot_start AT TIME ZONE 'America/Chicago', 'FMHH12:MI AM');
    v_day := CASE WHEN (r.slot_start AT TIME ZONE 'America/Chicago')::date = (now() AT TIME ZONE 'America/Chicago')::date
                  THEN 'today' ELSE 'tomorrow' END;
    -- Booked less than 50 minutes ahead: the reminder names the time, never "in 1 hour".
    -- CHANGED (Q4-18, DEC-162): a meetup reads "Meetup in 1 hour" / "Meetup at <time>".
    IF r.slot_start - now() >= interval '50 minutes' THEN
      v_buyer_title := CASE WHEN r.handover = 'meetup' THEN 'Meetup in 1 hour'
                            WHEN r.handover = 'porch' OR r.porch_mode IS NOT NULL THEN 'Porch pickup in 1 hour' ELSE 'Pickup in 1 hour' END;
    ELSE
      v_buyer_title := CASE WHEN r.handover = 'meetup' THEN 'Meetup at '
                            WHEN r.handover = 'porch' OR r.porch_mode IS NOT NULL THEN 'Porch pickup at ' ELSE 'Pickup at ' END || v_at;
    END IF;
    v_seller_title := v_buyer_title;
    SELECT (array_agg(i.title ORDER BY c.created_at, c.id))[1], count(*) - 1
      INTO v_what, v_more
      FROM public.declutter_cart_items c
      JOIN public.declutter_items i ON i.id = c.item_id
     WHERE c.order_id = r.order_id;
    v_what := COALESCE(NULLIF(btrim(v_what), ''), 'your Declutter item')
              || CASE WHEN COALESCE(v_more, 0) > 0 THEN format(' and %s more', v_more) ELSE '' END;

    IF r.handover = 'meetup' THEN
      -- CHANGED (Q4-18, DEC-162): both sides of a booked safe-spot meetup, with the spot's name (declutter_order_meetups).
      SELECT NULLIF(btrim(m.spot_name), '') INTO v_spot FROM public.declutter_order_meetups m WHERE m.order_id = r.order_id;
      PERFORM public.declutter_pickup_remind(r.buyer_id, v_buyer_title,
        -- CHANGED (DEC-195): no spot on the order (the no-Helpr fallback): the place is the one they agreed on in chat.
        CASE WHEN v_spot IS NULL
             THEN format('You meet the seller for %s at %s %s, at the place you agreed on in chat. If you can''t make it, move the time now in your order.',
                         v_what, v_at, v_day)
             ELSE format('You meet the seller for %s at %s %s, at %s. Tap I''m here when you get there. If you can''t make it, move the time now in your order.',
                         v_what, v_at, v_day, v_spot) END,
        '/declutter?view=cart', r.seller_id);
      PERFORM public.declutter_pickup_remind(r.seller_id, v_seller_title,
        CASE WHEN v_spot IS NULL
             THEN format('You meet the buyer to hand over %s at %s %s, at the place you agreed on in chat.', v_what, v_at, v_day)
             ELSE format('You meet the buyer to hand over %s at %s %s, at %s. Tap I''m here when you get there.', v_what, v_at, v_day, v_spot) END,
        '/declutter?view=selling', r.buyer_id);
    ELSIF r.handover = 'porch' OR r.porch_mode IS NOT NULL THEN
      v_when := COALESCE(CASE WHEN r.handover = 'porch' AND r.window_known THEN public.declutter_pickup_when(r.order_id) END, format('at %s %s', v_at, v_day));
      PERFORM public.declutter_pickup_remind(r.buyer_id, v_buyer_title,
        -- CHANGED (DBU-12): it said "is at 9:00 AM", the start of a window the seller has until 11 to use, and the buyer
        -- drove to an empty porch. It says the window, and not to go before the porch photo.
        format('Your porch pickup of %s is %s. ', v_what, v_when)
          || CASE WHEN r.is_out THEN 'It''s out. Pick it up, then tap I got it in Buying.'
                  ELSE 'We''ll tell you when it''s out. Don''t go before then.'
                       || CASE WHEN r.buyer_reschedules >= 1 THEN '' ELSE ' If you can''t make it, move the time now in your order.' END END,
        '/declutter?view=cart', r.seller_id);
      -- CHANGED (DBU-12): nothing to ask of a seller whose porch photo is in.
      IF NOT r.is_out THEN
        PERFORM public.declutter_pickup_remind(r.seller_id, v_seller_title,
          format('The buyer picks up %s from your porch %s. Put it out and post the porch photo by %s.', v_what, v_when,
                 to_char(r.window_end AT TIME ZONE 'America/Chicago', 'FMHH12:MI AM')),
          '/declutter?view=selling', r.buyer_id);
      END IF;
    ELSE
      PERFORM public.declutter_pickup_remind(r.buyer_id, v_buyer_title,
        format('Your pickup of %s is at %s %s. If you can''t make it, move the time now in your order.', v_what, v_at, v_day),
        '/declutter?view=cart', r.seller_id);
      -- CHANGED (Q1-06, DEC-159): the place the buyer picked at checkout, so a seller with more than one place waits at
      -- the right one. The seller's own label with its address; an order with no frozen place reads as before.
      v_place := public.declutter_door_place_line(r.order_id, r.seller_id);
      PERFORM public.declutter_pickup_remind(r.seller_id, v_seller_title,
        CASE WHEN v_place IS NULL
             THEN format('The buyer comes for %s at %s %s. Have it ready at the door.', v_what, v_at, v_day)
             ELSE format('The buyer comes for %s at %s %s, at %s. Have it ready at the door.', v_what, v_at, v_day, v_place) END,
        '/declutter?view=selling', r.buyer_id);
    END IF;
    -- CHANGED (Q4-18, DEC-163): nothing after this booking is about its order.
    PERFORM public.declutter_notice_about(NULL);
    v_sent := v_sent + 1;
   EXCEPTION WHEN OTHERS THEN
    -- This booking's claim and any rows it wrote roll back with it (the
    -- block's own savepoint), so the next run tries it again; the others go on.
    INSERT INTO public.error_logs (severity, message, tags, context)
    VALUES ('error', 'declutter pickup reminder failed for one booking',
            jsonb_build_object('source', 'declutter_pickup_reminder_sweep', 'order_id', r.order_id::text),
            jsonb_build_object('error', SQLERRM));
   END;
  END LOOP;
  -- CHANGED (Q1-06, DEC-160; owner 10-21 Q2151 b): a paid porch order 72 hours past its booked time with no porch photo
  -- and no "I got it" alerts staff, once. The money stays held; the handover sweep's own nudges and 60-day admin
  -- problem are unchanged. Claimed (porch_quiet_alerted_at) before anything is sent, under SKIP LOCKED, so two runs
  -- never alert twice. Test data never reaches an admin (owner rule): seed orders and test members' orders are left out.
  FOR q IN
    SELECT o.id
      FROM public.declutter_orders o
      JOIN public.declutter_bookings b ON b.order_id = o.id
      JOIN public.declutter_handovers h ON h.order_id = o.id
     WHERE o.status = 'paid' AND o.handover = 'porch'
       AND b.slot_start IS NOT NULL
       AND public.declutter_pickup_anchor(b.slot_start, b.pickup_day) + interval '72 hours' <= now()
       AND h.set_out_at IS NULL AND h.picked_up_at IS NULL AND h.confirmed_at IS NULL
       AND h.no_show_reported_at IS NULL AND h.porch_quiet_alerted_at IS NULL
       AND NOT EXISTS (SELECT 1 FROM public.declutter_problems p WHERE p.order_id = o.id AND p.status = 'open')
       AND o.is_seed IS NOT TRUE
       AND NOT public.is_test_subject(o.buyer_id) AND NOT public.is_test_subject(o.seller_id)
     ORDER BY o.id LIMIT 200
       FOR UPDATE OF h SKIP LOCKED
  LOOP
   BEGIN
    UPDATE public.declutter_handovers SET porch_quiet_alerted_at = now()
     WHERE order_id = q.id AND porch_quiet_alerted_at IS NULL;
    CONTINUE WHEN NOT FOUND;
    -- CHANGED (Q1-06 review, DEC-160): the alert names the order. It says the item(s) and the order's short id, carries
    -- the order as its declutter_ref (declutter_notice_ref, so the bell row retires when the order moves on), and opens
    -- Admin > Declutter at this order in the Waiting orders list (declutter_admin_waiting_orders, below).
    v_what := public.declutter_order_items_named(q.id);
    FOR a IN SELECT DISTINCT ur.user_id FROM public.user_roles ur WHERE ur.role = 'admin' LOOP
      PERFORM public.declutter_notice_ref(q.id);
      PERFORM public.declutter_notify(a.user_id, 'warning', 'Porch pickup with no photo',
        format('The porch pickup of %s (order %s) is 72 hours past its time with no porch photo and no "I got it". The money is held. See Waiting orders in Admin, Declutter.',
               v_what, left(q.id::text, 8)),
        '/admin?view=declutter&order=' || q.id::text);
    END LOOP;
    v_sent := v_sent + 1;
   EXCEPTION WHEN OTHERS THEN
    INSERT INTO public.error_logs (severity, message, tags, context)
    VALUES ('error', 'declutter quiet porch alert failed for one order',
            jsonb_build_object('source', 'declutter_pickup_reminder_sweep', 'order_id', q.id::text),
            jsonb_build_object('error', SQLERRM));
   END;
  END LOOP;
  RETURN v_sent;
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_pickup_reminder_sweep() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.declutter_pickup_reminder_sweep() TO service_role;

CREATE OR REPLACE FUNCTION public.declutter_my_cart(p_older boolean DEFAULT false)
 RETURNS TABLE(line_id uuid, item_id uuid, item_title text, my_side text, seller_id uuid, price_cents integer, status text, checkout_by timestamp with time zone, order_id uuid, order_status text, handover text, premium_cents integer, total_cents integer, porch_ok boolean, delivery_cents integer, delivery_task_id uuid, handovers text[], closed_at timestamp with time zone, source text, photo_path text, pay_until timestamp with time zone, pickup_booked boolean, book_by timestamp with time zone, pickup_at timestamp with time zone, seller_name text, buyer_state jsonb, seller_state jsonb)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_open integer;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  -- CHANGED (DBU-01): the 200-row cap is for finished lines; every line of an order still being worked out comes on top.
  SELECT count(*) INTO v_open FROM public.declutter_cart_items c JOIN public.declutter_orders o ON o.id = c.order_id
   WHERE (c.buyer_id = v_uid OR c.seller_id = v_uid)
     AND (o.status = 'paid' OR EXISTS (SELECT 1 FROM public.declutter_problems p WHERE p.order_id = o.id AND p.status = 'open')
           OR EXISTS (SELECT 1 FROM public.declutter_refund_requests rr WHERE rr.order_id = o.id AND rr.status IN ('open', 'offered', 'returning', 'to_admin')));
  RETURN QUERY
  SELECT c.id, c.item_id,
         -- DC-18: the title kept on the line once the listing is gone; "former member" only when the seller's account is.
         COALESCE(i.title, c.item_title,
                  CASE WHEN c.seller_id IS NULL THEN 'An item from a former member' ELSE 'A listing that was taken down' END),
         CASE WHEN c.seller_id = v_uid THEN 'seller' ELSE 'buyer' END,
         -- Q2427: a line still in the cart shows its original price (a bundle discount is applied at checkout).
         c.seller_id, CASE WHEN c.status = 'in_cart' THEN COALESCE(c.list_price_cents, c.price_cents) ELSE c.price_cents END,
         c.status, c.checkout_by, c.order_id,
         o.status, o.handover, o.premium_cents, o.total_cents,
         COALESCE(i.porch_ok, false), o.delivery_cents, od.task_id, i.handovers,
         c.closed_at,  -- DC-18: when an ended line ended
         CASE WHEN c.swap_id IS NOT NULL THEN 'swap' ELSE c.source END,  -- DB-5; CHANGED (trades #2): 'swap' = a trade line
         -- CHANGED 20261112054500 (F372): the item's first photo (storage path, the public job-photos bucket),
         -- for the line's own two sides only (the WHERE below); NULL once the listing or its photos are gone.
         (SELECT ph.storage_path FROM public.declutter_item_photos ph
           WHERE ph.item_id = c.item_id ORDER BY ph.position LIMIT 1),
         -- CHANGED 20261203181503 (DEC-122): until when Pay works for a line still in the cart. On an open order with a
         -- page: the hold (declutter_start_checkout hands that page back). Otherwise no new page starts after the
         -- line's own hold plus 10 minutes, so that, or the hold if it ends first. NULL once the line left the cart.
         CASE WHEN c.status <> 'in_cart' THEN NULL
              WHEN o.status = 'awaiting_payment' AND o.stripe_checkout_session_id IS NOT NULL THEN c.checkout_by
              ELSE LEAST(c.checkout_by,
                         c.created_at + public.declutter_hold_length(c.price_cents, c.source) + interval '10 minutes') END,
         -- CHANGED (Q4-98 DEC-475): whether a paid pickup, porch or meetup order has its time booked, the time the buyer
         -- must book by, and the booked time. NULL for any other handover (Helpr delivery, seller delivery, shipping)
         -- and for a line with no paid order, so the to-dos can tell "choose a time" from "pick it up".
         CASE WHEN o.status = 'paid' AND o.handover IN ('pickup_home', 'porch', 'meetup') THEN bk.slot_start IS NOT NULL END,
         CASE WHEN o.status = 'paid' AND o.handover IN ('pickup_home', 'porch', 'meetup') THEN o.book_by END,
         CASE WHEN o.status = 'paid' AND o.handover IN ('pickup_home', 'porch', 'meetup') THEN bk.slot_start END,
         -- CHANGED (FTUD-13): the seller as "Ann S." on the BUYER's own lines, so each checkout card says who it pays.
         -- NULL on the seller's side, for a deleted seller, and across a block or a ban (declutter_names_hidden).
         CASE WHEN c.seller_id IS NOT NULL AND c.seller_id <> v_uid AND NOT public.declutter_names_hidden(v_uid, c.seller_id)
              THEN (SELECT public.member_display_name(sp.full_name, NULL) FROM public.profiles sp WHERE sp.user_id = c.seller_id) END,
         -- CHANGED (FTU-1150): the facts that decide whether a paid order waits on its BUYER (the rule on their order card,
         -- orderWaitsOnYou): the porch photo, both sides' handover taps, and the seller's own drop-off. Dates and one
         -- yes/no only, all of which the buyer already reads from declutter_my_handover and
         -- declutter_seller_delivery_booking. NULL on the seller's side and for a line with no paid order.
         CASE WHEN o.status = 'paid' AND c.buyer_id = v_uid THEN jsonb_build_object(
           'set_out_at', h.set_out_at, 'picked_up_at', h.picked_up_at, 'confirmed_at', h.confirmed_at,
           'seller_confirmed_at', h.seller_confirmed_at, 'no_show_reported_at', h.no_show_reported_at,
           'buyer_no_show_answer_by', CASE WHEN h.buyer_no_show_reported_at IS NOT NULL THEN h.buyer_no_show_answer_by END,
           'needs_time', COALESCE(sd.status = 'needs_time', false),
           'move_asked', COALESCE(sd.proposed_start IS NOT NULL AND sd.proposed_by = 'seller', false),
           'delivered_at', sd.delivered_at,
           'late_from', CASE WHEN sd.status = 'booked' AND sd.delivered_at IS NULL THEN sd.slot_end
             + make_interval(mins => (public.declutter_seller_delivery_rules() ->> 'not_delivered_after_minutes')::integer)
             -- CHANGED (DBU-02): a porch window that ended with no photo is the buyer's move ("It wasn't put out").
             WHEN o.handover = 'porch' AND bk.slot_start IS NOT NULL AND h.set_out_at IS NULL AND h.picked_up_at IS NULL
               THEN CASE WHEN bk.pickup_day IS NOT NULL THEN public.declutter_pickup_anchor(bk.slot_start, bk.pickup_day)
                         ELSE GREATEST(COALESCE(CASE WHEN o.pickup_slot_start = bk.slot_start THEN o.pickup_slot_end END, bk.slot_start + interval '30 minutes'), bk.porch_until) END END) END,
         -- CHANGED (SELL-01): the facts that decide whether a paid sale waits on its SELLER: the porch photo, both sides'
         -- handover taps, the seller's own drop-off, the carrier's first scan and an open problem (then it is on hold).
         -- The seller already reads all of them on their order card. NULL on the buyer's side and for a line with no
         -- paid order.
         CASE WHEN o.status = 'paid' AND c.seller_id = v_uid THEN jsonb_build_object(
           'set_out_at', h.set_out_at, 'picked_up_at', h.picked_up_at, 'confirmed_at', h.confirmed_at,
           'seller_confirmed_at', h.seller_confirmed_at,
           'no_show_reported_at', h.no_show_reported_at, 'no_show_answer_by', h.no_show_answer_by,
           'buyer_no_show_reported_at', h.buyer_no_show_reported_at,
           'needs_time', COALESCE(sd.status = 'needs_time', false),
           'move_asked', COALESCE(sd.proposed_start IS NOT NULL AND sd.proposed_by = 'buyer', false),
           'delivered_at', sd.delivered_at,
           'shipped_at', (SELECT max(sh.accepted_at) FROM public.shipments sh WHERE sh.declutter_order_id = o.id),
           'problem_open', EXISTS (SELECT 1 FROM public.declutter_problems p WHERE p.order_id = o.id AND p.status = 'open')) END
    FROM public.declutter_cart_items c
    LEFT JOIN public.declutter_items i ON i.id = c.item_id
    LEFT JOIN public.declutter_orders o ON o.id = c.order_id
    LEFT JOIN public.declutter_order_deliveries od ON od.order_id = o.id
    LEFT JOIN public.declutter_bookings bk ON bk.order_id = o.id  -- CHANGED (Q4-98 DEC-475)
    LEFT JOIN public.declutter_handovers h ON h.order_id = o.id  -- CHANGED (FTU-1150)
    LEFT JOIN public.declutter_seller_deliveries sd ON sd.order_id = o.id  -- CHANGED (FTU-1150)
   WHERE (c.buyer_id = v_uid OR c.seller_id = v_uid)
     -- CHANGED (DBU-01): the 30 days are for what is finished. An order that is still paid and not handed over, or that has
     -- an open problem or refund request, never leaves the list, whatever its age; one that finished in the last 30 days
     -- stays too, however long ago it was bought. p_older: the finished orders this leaves out, and nothing else.
     AND CASE WHEN c.status = 'in_cart' THEN NOT COALESCE(p_older, false)
              WHEN c.created_at > now() - interval '30 days' OR c.closed_at > now() - interval '30 days'
                OR h.confirmed_at > now() - interval '30 days' OR o.status = 'paid' OR EXISTS (SELECT 1 FROM public.declutter_problems p WHERE p.order_id = o.id AND p.status = 'open')
           OR EXISTS (SELECT 1 FROM public.declutter_refund_requests rr WHERE rr.order_id = o.id AND rr.status IN ('open', 'offered', 'returning', 'to_admin'))
              THEN NOT COALESCE(p_older, false)
              ELSE COALESCE(p_older, false) AND o.status IN ('handed_over', 'refunded') END
     -- A test item stays out of a non-test viewer's cart (the items read policy's rule; its seller still sees it).
     AND (i.id IS NULL OR NOT i.is_seed OR c.seller_id = v_uid OR NOT public.seed_hidden_in_discovery())
   -- CHANGED (DBU-01): what is open first, soonest first; then the finished, newest first (so the cap drops the oldest).
   ORDER BY (c.status = 'in_cart') DESC, (o.status = 'paid' OR EXISTS (SELECT 1 FROM public.declutter_problems p WHERE p.order_id = o.id AND p.status = 'open')
           OR EXISTS (SELECT 1 FROM public.declutter_refund_requests rr WHERE rr.order_id = o.id AND rr.status IN ('open', 'offered', 'returning', 'to_admin'))) DESC NULLS LAST,
            CASE WHEN c.status = 'in_cart' OR o.status = 'paid' THEN c.checkout_by END, c.checkout_by DESC
   LIMIT 200 + v_open;
END;
$function$;
REVOKE ALL ON FUNCTION public.declutter_my_cart(boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_my_cart(boolean) TO authenticated, service_role;
