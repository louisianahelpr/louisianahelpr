-- Fix queue 12-03, packet Q1-06 (Declutter). Two findings from the 12-03 deep audit, both in the 5-minute pickup
-- reminder sweep, checked against the newest function bodies in this repo before this file was written.
--
-- DEC-159: a door-pickup seller with more than one pickup place was never told which place the buyer is coming to.
--   Checkout freezes the place the buyer picked for a door pickup (declutter_order_porch_places, 20261120184430), but
--   the seller's 1-hour reminder said only "The buyer comes for Lamp at 3:00 PM today. Have it ready at the door." A
--   seller waiting at the wrong address is a seller no-show. The door reminder now names the frozen place
--   ("..., at Office (412 Jefferson St). Have it ready at the door."); an order with no frozen place reads as before.
--   (The seller's order card names it too: OrderPorchPlace in DeclutterHandoverViews.tsx.)
-- DEC-160: the owner decided on 10-21 (Q2151 b, MASTER-LIST "porch no-photo 72h -> ALERT STAFF") that a paid porch
--   order with no "Left on porch" photo and no "I got it" alerts staff 72 hours after the booked time. It was never
--   built: the handover sweep only nudges both sides (24 h, then weekly) and goes to admin at 60 days (owner 10-30,
--   20261031004529). The sweep below now sends that staff alert once per order (porch_quiet_alerted_at), never for a
--   seed order or a test member's order, and never while a problem is open or a no-show report waits for its answer.
--   No money moves. Door and meetup orders keep the owner's 10-30 rule (held, nudged, admin at 60 days).
--
-- declutter_pickup_reminder_sweep is restated from its newest definition (20261027205028_declutter_pickup_reminders);
-- only the lines marked CHANGED (Q1-06) differ. Grants as before (service_role only). Replay-safe: ADD COLUMN IF NOT
-- EXISTS, CREATE OR REPLACE. The cron job (declutter-pickup-reminders, every 5 minutes) is unchanged.
-- Proof: src/test/pglite/declutterDoorPlaceAndQuietPorch.pglite.mjs (3x replay; NEW_MIGRATION=skip is red).
-- Guard: src/test/fixQueue1203/q1-06.test.tsx.

ALTER TABLE public.declutter_handovers ADD COLUMN IF NOT EXISTS porch_quiet_alerted_at timestamptz;
COMMENT ON COLUMN public.declutter_handovers.porch_quiet_alerted_at IS
  'DEC-160 (12-03, owner Q2151 b): when staff were alerted that this paid porch order is 72 hours past its time with no porch photo and no "I got it". Set once.';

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
  -- CHANGED (Q1-06, DEC-160): the quiet porch orders and the admins told.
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
      SELECT NULLIF(btrim(concat_ws(' ', NULLIF(btrim(pp.label), ''),
                                    CASE WHEN NULLIF(btrim(pp.address), '') IS NULL THEN NULL
                                         WHEN NULLIF(btrim(pp.label), '') IS NULL THEN btrim(pp.address)
                                         ELSE '(' || btrim(pp.address) || ')' END)), '')
        INTO v_place
        FROM public.declutter_order_porch_places pp WHERE pp.order_id = r.order_id;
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
    FOR a IN SELECT DISTINCT ur.user_id FROM public.user_roles ur WHERE ur.role = 'admin' LOOP
      PERFORM public.declutter_notify(a.user_id, 'warning', 'Porch pickup with no photo',
        'A paid porch pickup is 72 hours past its time with no porch photo and no "I got it". The money is held. Check the order.',
        '/admin');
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
