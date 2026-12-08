-- Fix queue 12-03, packet Q4-18 (Declutter: after payment, order status and handover). Checked against the newest
-- function bodies in this repo before this file was written.
--
-- DEC-162: a booked safe-spot meetup got no 1-hour reminder. declutter_pickup_reminder_sweep picked only
--   handover IN ('pickup_home', 'porch'), while the booking panel tells the buyer "We'll remind you 1 hour before" and
--   a missed meeting leads to a no-show report, a refund and a strike. The sweep now reminds both sides of a meetup,
--   naming the spot (declutter_order_meetups.spot_name): "Meetup in 1 hour" (or "Meetup at <time>" when booked less
--   than 50 minutes ahead).
-- DEC-163: the 1-hour reminder and the book-by reminders opened the bare Buying or Selling tab. declutter_notify_strict
--   adds &order=<id> only when declutter.notice_order is set (declutter_notice_about), and neither sweep set it. Both
--   sweeps now call declutter_notice_about(<order>) before an order's reminders and clear it after. The reminder EMAIL
--   (declutter_pickup_remind) built its link with declutter_notice_link only; it now uses declutter_notice_order_link
--   the same as the bell row, so the email opens the order too.
-- DEC-164: the book-by reminder said only "or the order is cancelled and the item price refunded". At book_by the
--   handover sweep's step (b) closes it as a buyer no-show: the item price back, the buyer fee kept, and a strike. The
--   words now say all three (a free claim: only the strike), and a meetup's title says "Book a time to meet", not
--   "Pick a pickup time".
--
-- Restated (each from its newest definition; only the lines marked CHANGED (Q4-18) differ):
--   declutter_door_place_line, declutter_pickup_reminder_sweep  20261203201745_declutter_quiet_porch_alert_names_the_order
--   declutter_book_by_reminder_sweep                             20261102031000_declutter_seller_delivery_book_by
--   declutter_pickup_remind                                      20261031181404_declutter_notices_name_the_item_sweep_remind_task
-- No money moves differently and no rule changes: only who is reminded, what the words say and where the link opens.
-- Grants: as before (service_role only). Replay-safe: CREATE OR REPLACE only.
-- Proof: src/test/pglite/declutterRemindersMeetupOpenOrder.pglite.mjs (3x replay; NEW_MIGRATION=skip is red).
-- Guard: src/test/fixQueue1203/q4-18.test.tsx.

CREATE OR REPLACE FUNCTION public.declutter_door_place_line(p_order_id uuid, p_to uuid)
RETURNS text
LANGUAGE plpgsql
STABLE
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  -- The side of the person the line is for (the recipient), not the caller.
  v_side text;
  v_label text;
  v_address text;
BEGIN
  SELECT CASE WHEN p_to IS NULL THEN NULL WHEN o.buyer_id = p_to THEN 'buyer' WHEN o.seller_id = p_to THEN 'seller' END INTO v_side
    FROM public.declutter_orders o WHERE o.id = p_order_id;
  IF v_side IS DISTINCT FROM 'seller' THEN
    RETURN NULL;
  END IF;
  SELECT NULLIF(btrim(CASE WHEN v_side = 'seller' THEN pp.label END), ''), NULLIF(btrim(pp.address), '')
    INTO v_label, v_address
    FROM public.declutter_order_porch_places pp WHERE pp.order_id = p_order_id;
  RETURN NULLIF(btrim(concat_ws(' ', v_label, CASE WHEN v_address IS NULL THEN NULL
                                                   WHEN v_label IS NULL THEN v_address
                                                   ELSE '(' || v_address || ')' END)), '');
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_door_place_line(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.declutter_door_place_line(uuid, uuid) TO service_role;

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
BEGIN
  FOR r IN
    SELECT b.order_id, b.buyer_id, b.seller_id, b.slot_start, b.porch_mode, o.handover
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
        format('You meet the seller for %s at %s %s, at %s. Tap I''m here when you get there. If you can''t make it, move the time now in your order.',
               v_what, v_at, v_day, COALESCE(v_spot, 'the safe spot you picked')),
        '/declutter?view=cart', r.seller_id);
      PERFORM public.declutter_pickup_remind(r.seller_id, v_seller_title,
        format('You meet the buyer to hand over %s at %s %s, at %s. Tap I''m here when you get there.',
               v_what, v_at, v_day, COALESCE(v_spot, 'the safe spot the buyer picked')),
        '/declutter?view=selling', r.buyer_id);
    ELSIF r.handover = 'porch' OR r.porch_mode IS NOT NULL THEN
      PERFORM public.declutter_pickup_remind(r.buyer_id, v_buyer_title,
        format('Your porch pickup of %s is at %s %s. If you can''t make it, move the time now in your order.', v_what, v_at, v_day),
        '/declutter?view=cart', r.seller_id);
      PERFORM public.declutter_pickup_remind(r.seller_id, v_seller_title,
        format('The buyer picks up %s from your porch at %s %s. Set it out before then and post the porch photo.', v_what, v_at, v_day),
        '/declutter?view=selling', r.buyer_id);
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



CREATE OR REPLACE FUNCTION public.declutter_book_by_reminder_sweep(p_now timestamptz DEFAULT now())
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  r record;
  v_sent integer := 0;
  v_last boolean;
  v_what text;
  v_more integer;
  v_by text;
  v_step text;
BEGIN
  -- Quiet hours (9 PM-8 AM Central): nothing is sent; a 24-hour reminder still due at 8 AM goes then.
  IF extract(hour FROM (p_now AT TIME ZONE 'America/Chicago')) >= 21
     OR extract(hour FROM (p_now AT TIME ZONE 'America/Chicago')) < 8 THEN
    RETURN 0;
  END IF;
  FOR r IN
    -- CHANGED (Q4-18, DEC-164): what the buyer paid, so the words say what comes back.
    SELECT o.id, o.buyer_id, o.seller_id, o.handover, o.book_by, o.paid_with, o.premium_cents
      FROM public.declutter_orders o
     WHERE o.status = 'paid'
       -- CHANGED (A3-72): a seller-delivered order whose delivery has no time (needs_time) is reminded too.
       AND (   (o.handover IN ('porch', 'pickup_home', 'meetup')
                AND NOT EXISTS (SELECT 1 FROM public.declutter_bookings b WHERE b.order_id = o.id AND b.slot_start IS NOT NULL))
            OR (o.handover = 'seller_delivery'
                AND EXISTS (SELECT 1 FROM public.declutter_seller_deliveries d WHERE d.order_id = o.id AND d.status = 'needs_time')))
       AND o.book_by IS NOT NULL
       AND o.book_by > p_now
       AND o.book_by <= p_now + interval '24 hours'
       AND ((o.book_by > p_now + interval '2 hours' AND o.book_by_reminded_24_at IS NULL)
            OR (o.book_by <= p_now + interval '2 hours' AND o.book_by_reminded_2_at IS NULL))
     ORDER BY o.book_by
       FOR UPDATE OF o SKIP LOCKED
  LOOP
   BEGIN
    v_last := r.book_by <= p_now + interval '2 hours';
    -- Claim first: one reminder per edge, even if two sweeps overlap. Inside the 2-hour edge both marks are set,
    -- so a 24-hour reminder missed in quiet hours is never sent after the 2-hour one.
    IF v_last THEN
      UPDATE public.declutter_orders SET book_by_reminded_2_at = p_now, book_by_reminded_24_at = COALESCE(book_by_reminded_24_at, p_now)
       WHERE id = r.id AND book_by_reminded_2_at IS NULL;
    ELSE
      UPDATE public.declutter_orders SET book_by_reminded_24_at = p_now
       WHERE id = r.id AND book_by_reminded_24_at IS NULL;
    END IF;
    CONTINUE WHEN NOT FOUND;
    -- CHANGED (Q4-18, DEC-163): the reminders below are about this order, so the bell row and the email open it.
    PERFORM public.declutter_notice_about(r.id);

    SELECT (array_agg(i.title ORDER BY c.created_at, c.id))[1], count(*) - 1
      INTO v_what, v_more
      FROM public.declutter_cart_items c
      JOIN public.declutter_items i ON i.id = c.item_id
     WHERE c.order_id = r.id;
    v_what := COALESCE(NULLIF(btrim(v_what), ''), 'your Declutter item')
              || CASE WHEN COALESCE(v_more, 0) > 0 THEN format(' and %s more', v_more) ELSE '' END;
    v_by := to_char(r.book_by AT TIME ZONE 'America/Chicago', 'Dy FMMM/FMDD, FMHH12:MI AM');
    IF r.handover = 'seller_delivery' THEN
      -- CHANGED (A3-72, lead 11-01 5:34 PM + 9:05 PM): BOTH sides, and what happens at the mark: the handover sweep
      -- closes the order and refunds the buyer's full payment (item, delivery, fee and tax). Nobody gets a strike.
      PERFORM public.declutter_pickup_remind(r.buyer_id,
        CASE WHEN v_last THEN 'Pick a delivery time: 2 hours left'
             ELSE 'Pick a delivery time by ' || to_char(r.book_by AT TIME ZONE 'America/Chicago', 'Dy FMHH12:MI AM') END,
        format('Pick a delivery time for %s by %s, or the order is cancelled and your full payment is refunded. Open your order in Buying.',
               v_what, v_by),
        '/declutter?tab=buying', r.seller_id);
      PERFORM public.declutter_pickup_remind(r.seller_id,
        CASE WHEN v_last THEN 'No delivery time yet: 2 hours left' ELSE 'The buyer hasn''t picked a delivery time' END,
        format('The buyer has until %s to pick a delivery time for %s, or the order is cancelled and their full payment is refunded. Message them from the order in Selling.',
               v_by, v_what),
        '/declutter?tab=selling', r.buyer_id);
    ELSE
      v_step := CASE r.handover WHEN 'meetup' THEN 'book a time to meet' WHEN 'porch' THEN 'pick a pickup time'
                                ELSE 'book a pickup time' END;
      -- CHANGED (Q4-18, DEC-164): a meetup's title says meet, not pickup; and the words say all that happens at the mark:
      -- the handover sweep's step (b) closes it as a buyer no-show (declutter_close_paid_order 'buyer_no_show', strike
      -- side 'buyer'), refunds the item price but keeps the buyer fee (keep_buyer_fee), and gives the buyer a strike.
      -- A free claim had no charge, so it says only the strike.
      PERFORM public.declutter_pickup_remind(r.buyer_id,
        CASE WHEN v_last THEN CASE WHEN r.handover = 'meetup' THEN 'Book a time to meet: 2 hours left' ELSE 'Pick a pickup time: 2 hours left' END
             ELSE CASE WHEN r.handover = 'meetup' THEN 'Book a time to meet by ' ELSE 'Pick a pickup time by ' END
                  || to_char(r.book_by AT TIME ZONE 'America/Chicago', 'Dy FMHH12:MI AM') END,
        format('%s for %s by %s. If you don''t, the order is cancelled%s and it counts as a strike on your account. Open your order in Buying.',
               upper(left(v_step, 1)) || substr(v_step, 2), v_what, v_by,
               CASE WHEN r.paid_with = 'free' THEN ''
                    WHEN COALESCE(r.premium_cents, 0) > 0 THEN ', you get the item price back (not the fee),'
                    ELSE ', you get the item price back,' END),
        '/declutter?tab=buying', r.seller_id);
    END IF;
    PERFORM public.declutter_notice_about(NULL);
    v_sent := v_sent + 1;
   EXCEPTION WHEN OTHERS THEN
    -- This order's claim rolls back with the block's savepoint, so the next run tries it again; the others go on.
    INSERT INTO public.error_logs (severity, message, tags, context)
    VALUES ('error', 'declutter book-by reminder failed for one order',
            jsonb_build_object('source', 'declutter_book_by_reminder_sweep', 'order_id', r.id::text),
            jsonb_build_object('error', SQLERRM));
   END;
  END LOOP;
  RETURN v_sent;
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_book_by_reminder_sweep(timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.declutter_book_by_reminder_sweep(timestamptz) TO service_role;


CREATE OR REPLACE FUNCTION public.declutter_pickup_remind(p_user uuid, p_title text, p_message text, p_link text, p_other uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
BEGIN
  IF p_user IS NULL THEN
    RETURN;
  END IF;
  -- Strict: the reminder is this step; a failure rolls the booking's claim back
  -- in declutter_pickup_reminder_sweep and the next run retries it.
  PERFORM public.declutter_notify_strict(p_user, 'declutter_pickups', p_title, p_message, p_link, p_other);
  IF EXISTS (SELECT 1 FROM public.profiles o WHERE o.user_id = p_other AND o.is_seed)
     AND NOT EXISTS (SELECT 1 FROM public.profiles r WHERE r.user_id = p_user AND r.is_seed) THEN
    RETURN;
  END IF;
  BEGIN
    PERFORM net.http_post(
      url := (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'supabase_url' LIMIT 1) || '/functions/v1/send-notification-email',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'Authorization', 'Bearer ' || (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'service_role_key' LIMIT 1)
      ),
      -- CHANGED (20261031181404): the email says what the bell says: the item named (declutter_notice_names_item, the
      -- order the reminder sweep locked) and the price words, as declutter_notify_strict writes the bell row.
      body := jsonb_build_object('user_id', p_user, 'title', p_title,
        'message', public.declutter_price_words(public.declutter_notice_names_item(p_user, p_other, p_link, p_message)),
        -- CHANGED (Q4-18, DEC-163): the email opens the order, the same link as the bell row (declutter_notify_strict).
        'type', 'declutter_pickups', 'link', public.declutter_notice_order_link(p_user, p_other, public.declutter_notice_link(p_link)))
    );
  EXCEPTION WHEN OTHERS THEN
    -- The bell row above already landed; an email that could not be queued is
    -- recorded where the alerting reads (error_logs), not only the Postgres log.
    INSERT INTO public.error_logs (severity, message, tags, context)
    VALUES ('error', 'declutter pickup reminder email could not be queued',
            jsonb_build_object('source', 'declutter_pickup_remind'),
            jsonb_build_object('user_id', p_user::text, 'error', SQLERRM));
  END;
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_pickup_remind(uuid, text, text, text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.declutter_pickup_remind(uuid, text, text, text, uuid) TO service_role;

