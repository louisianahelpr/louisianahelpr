-- Fix queue 12-03, packet Q1-06, review follow-up for DEC-160 (Declutter: a paid porch order 72 hours past its time
-- with no porch photo and no "I got it").
--
-- What was wrong: 20261203175523 built the owner's staff alert (10-21, Q2151 b) but the alert named no order. It read
-- 'A paid porch pickup is 72 hours past its time ... Check the order.', linked to bare '/admin', carried no
-- declutter_ref, and Admin > Declutter had no list of waiting orders. Staff could not find which order was meant, so
-- the held money sat until the 60-day admin problem (declutter_handover_sweep step (f)).
--
-- What this does:
--   1. declutter_pickup_reminder_sweep, restated from 20261203175523 (its newest definition); only the quiet porch
--      alert changes (marked "Q1-06 review"). Each admin's notice now names the item(s)
--      (declutter_order_items_named) and the order's short id, carries the order as declutter_ref
--      (declutter_notice_ref right before each notice; declutter_notify clears it after one), and links to
--      '/admin?view=declutter&order=<id>', which opens the Waiting orders list at that order.
--   2. declutter_admin_waiting_orders(p_include_test), new, admin only: the paid porch, door and meetup orders more
--      than 24 hours past their booked time where neither side has tapped anything (no porch photo, no "Picked up",
--      no "I got it", no no-show report) and no problem is open (those are in the Problems list). Each row names the
--      items, both people, the booked time, what was paid, when both sides were last nudged (held_nudged_at) and when
--      staff were alerted (porch_quiet_alerted_at). Seed orders and test members' orders only with the admin's
--      "Show test listings" switch. Read only: nothing here moves money or changes an order.
--   Scope: the 72-hour ALERT stays porch only (owner Q2151 b names porch); door and meetup keep the owner's 10-30 rule
--   (nudged 24 hours after the time, then weekly, admin problem at 60 days), and they show in the Waiting orders list.
--
-- Grants: the sweep stays service_role only; the new read is authenticated (it checks the admin role itself) and
-- service_role, never anon. Replay-safe: CREATE OR REPLACE only.
-- Proof: src/test/pglite/declutterDoorPlaceAndQuietPorch.pglite.mjs (3x replay; NEW_MIGRATION=skip is red).
-- Guard: src/test/fixQueue1203/q1-06.test.tsx.

-- The door place line, for the order's SELLER only (land #5144, placeLabelsSellerOnly): the seller's own label with its
-- address ("Office (412 Jefferson St)"), the address alone when there is no label, NULL when there is no frozen place.
-- p_to is the person the line is written for (the notice's recipient); anyone but the order's seller gets NULL, so a
-- buyer's notice can never carry the label or the address. Internal: callable only from the definer functions here.
-- Restated identically in 20261203201745 and 20261203201747 so each migration (and its PGlite proof) stands alone.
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

-- 1. The sweep, restated from 20261203175523.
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
       AND o.handover IN ('pickup_home', 'porch')
     ORDER BY b.slot_start
       FOR UPDATE OF b SKIP LOCKED
  LOOP
   BEGIN
    UPDATE public.declutter_bookings
       SET reminded_slot_start = r.slot_start
     WHERE order_id = r.order_id
       AND reminded_slot_start IS DISTINCT FROM r.slot_start;
    CONTINUE WHEN NOT FOUND;

    v_at := to_char(r.slot_start AT TIME ZONE 'America/Chicago', 'FMHH12:MI AM');
    v_day := CASE WHEN (r.slot_start AT TIME ZONE 'America/Chicago')::date = (now() AT TIME ZONE 'America/Chicago')::date
                  THEN 'today' ELSE 'tomorrow' END;
    -- Booked less than 50 minutes ahead: the reminder names the time, never "in 1 hour".
    IF r.slot_start - now() >= interval '50 minutes' THEN
      v_buyer_title := CASE WHEN r.handover = 'porch' OR r.porch_mode IS NOT NULL THEN 'Porch pickup in 1 hour' ELSE 'Pickup in 1 hour' END;
    ELSE
      v_buyer_title := CASE WHEN r.handover = 'porch' OR r.porch_mode IS NOT NULL THEN 'Porch pickup at ' ELSE 'Pickup at ' END || v_at;
    END IF;
    v_seller_title := v_buyer_title;
    SELECT (array_agg(i.title ORDER BY c.created_at, c.id))[1], count(*) - 1
      INTO v_what, v_more
      FROM public.declutter_cart_items c
      JOIN public.declutter_items i ON i.id = c.item_id
     WHERE c.order_id = r.order_id;
    v_what := COALESCE(NULLIF(btrim(v_what), ''), 'your Declutter item')
              || CASE WHEN COALESCE(v_more, 0) > 0 THEN format(' and %s more', v_more) ELSE '' END;

    IF r.handover = 'porch' OR r.porch_mode IS NOT NULL THEN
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


-- 2. Admin > Declutter "Waiting orders" (DEC-160): paid pickups past their time that nobody has said anything about.
CREATE OR REPLACE FUNCTION public.declutter_admin_waiting_orders(p_include_test boolean DEFAULT false)
RETURNS TABLE(order_id uuid, handover text, items text, buyer_name text, seller_name text, booked_for timestamptz,
  paid_at timestamptz, total_cents integer, held_nudged_at timestamptz, porch_quiet_alerted_at timestamptz)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
BEGIN
  IF NOT public.has_role((SELECT auth.uid()), 'admin'::public.app_role) THEN
    RAISE EXCEPTION 'not_admin' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
    SELECT o.id, o.handover, public.declutter_order_items_named(o.id),
           CASE WHEN o.buyer_id IS NULL THEN NULL ELSE public.member_display_name(bp.full_name) END,
           CASE WHEN o.seller_id IS NULL THEN NULL ELSE public.member_display_name(sp.full_name) END,
           public.declutter_pickup_anchor(b.slot_start, b.pickup_day), o.paid_at, o.total_cents,
           h.held_nudged_at, h.porch_quiet_alerted_at
      FROM public.declutter_orders o
      JOIN public.declutter_bookings b ON b.order_id = o.id
      LEFT JOIN public.declutter_handovers h ON h.order_id = o.id
      LEFT JOIN public.profiles bp ON bp.user_id = o.buyer_id
      LEFT JOIN public.profiles sp ON sp.user_id = o.seller_id
     WHERE o.status = 'paid' AND o.handover IN ('porch', 'pickup_home', 'meetup')
       AND b.slot_start IS NOT NULL
       AND public.declutter_pickup_anchor(b.slot_start, b.pickup_day) + interval '24 hours' <= now()
       AND h.set_out_at IS NULL AND h.picked_up_at IS NULL AND h.confirmed_at IS NULL
       AND h.seller_confirmed_at IS NULL AND h.no_show_reported_at IS NULL
       AND NOT EXISTS (SELECT 1 FROM public.declutter_problems p WHERE p.order_id = o.id AND p.status = 'open')
       -- Owner rule: test data never shows on a real admin screen unless the admin asks for it.
       AND (COALESCE(p_include_test, false)
            OR (o.is_seed IS NOT TRUE AND NOT public.is_test_subject(o.buyer_id) AND NOT public.is_test_subject(o.seller_id)))
     ORDER BY public.declutter_pickup_anchor(b.slot_start, b.pickup_day), o.id
     LIMIT 500;
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_admin_waiting_orders(boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_admin_waiting_orders(boolean) TO authenticated, service_role;
