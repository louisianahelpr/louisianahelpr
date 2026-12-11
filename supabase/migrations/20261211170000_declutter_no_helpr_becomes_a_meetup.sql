-- DEC-195 part 2 (owner 2026-12-11): when no Helpr takes a delivery and the seller only offers meetups, the order becomes a
-- meetup. The buyer gets the delivery fee back exactly as today (declutter_delivery_refund, 'no_helpr'), the order stays
-- paid, both sides are told to set the meetup up in their order chat, and the seller's home address is never shown.
--
-- Before: declutter_delivery_on_task_event('unfilled') always made the order 'pickup_home', whatever the listing allowed,
-- and declutter_address_access / declutter_item_address then gave the buyer the address. Part 1 (20261203175650) closed
-- that read for a 'delivery' order and it was already closed for a 'meetup' one.
-- Found while tracing it: declutter_order_place gave the buyer the porch place frozen on the order for ANY paid order, and
-- checkout freezes one for every Helpr delivery from a seller with saved places. Closed here (5).
--
-- Unchanged: a listing that allows porch or door pickup (or an older one with no ticks) falls back to a pickup as before,
-- the under-48-hours close, every amount, every refund policy, every other notice.
-- Each function is restated from its newest definition with only the lines marked CHANGED (DEC-195).
--
-- REPLAY-SAFE: CREATE OR REPLACE only; grants restated as they were.
-- Proof: src/test/pglite/own1NoHelprMeetup.pglite.mjs (applied 3x; NEW_MIGRATION=skip red; MUTANT=<name> red).

-- 1. The freeze lets a paid delivery become a meetup too.
CREATE OR REPLACE FUNCTION public.declutter_orders_fee_rule_frozen()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public', 'pg_temp'
AS $fn$
BEGIN
  IF NEW.fee_rule IS DISTINCT FROM OLD.fee_rule OR NEW.premium_cents IS DISTINCT FROM OLD.premium_cents
     OR NEW.items_cents IS DISTINCT FROM OLD.items_cents OR NEW.total_cents IS DISTINCT FROM OLD.total_cents
     -- tax_cents too (money review 1.1): the total CHECK already ties it to the three frozen
     -- amounts, but the freeze names every amount the buyer was shown, so no later CHECK
     -- change can make the tax line the one number a writer may move.
     OR NEW.tax_cents IS DISTINCT FROM OLD.tax_cents
     -- Slice 5: the delivery fee the buyer was shown.
     OR NEW.delivery_cents IS DISTINCT FROM OLD.delivery_cents
     -- Shipping S1: the shipping the buyer was shown.
     OR NEW.shipping_cents IS DISTINCT FROM OLD.shipping_cents
     -- Q2352: the one-time account setup fee the buyer was shown.
     OR NEW.setup_fee_cents IS DISTINCT FROM OLD.setup_fee_cents THEN
    RAISE EXCEPTION 'order_amounts_frozen' USING ERRCODE = '55000';
  END IF;
  -- Slice 5: the only handover change ever allowed is the no-Helpr fallback
  -- (row 40), delivery -> pickup at the seller's home, on a paid order.
  -- CHANGED (DEC-195): or delivery -> meetup, when the listing allows no pickup at the seller's.
  IF NEW.handover IS DISTINCT FROM OLD.handover
     AND NOT (OLD.handover = 'delivery' AND NEW.handover IN ('pickup_home', 'meetup') AND OLD.status = 'paid') THEN
    RAISE EXCEPTION 'order_handover_frozen' USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_orders_fee_rule_frozen() FROM PUBLIC, anon, authenticated;

-- 2. No Helpr in 48 hours: a meetup when the listing allows no pickup at the seller's.
CREATE OR REPLACE FUNCTION public.declutter_delivery_on_task_event(p_order_id uuid, p_task uuid, p_event text, p_by text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  o public.declutter_orders;
  t public.helpr_tasks;
  v_out jsonb;
  v_refund uuid;
  v_problem uuid;
  -- CHANGED (DEC-195): the listing lets a buyer come to the seller (porch or door).
  v_home boolean;
BEGIN
  SELECT * INTO o FROM public.declutter_orders WHERE id = p_order_id;
  SELECT * INTO t FROM public.helpr_tasks WHERE id = p_task;
  IF p_event = 'accepted' THEN
    PERFORM public.declutter_notify(o.buyer_id, 'payment', 'A Helpr took your delivery',
      format('A Helpr picks up %s from the seller %s. They leave it at your door with a photo.',
             public.declutter_order_items_named(o.id),
             to_char(t.pickup_slot_start AT TIME ZONE 'America/Chicago', 'Dy Mon FMDD at FMHH12:MI AM')),
      '/declutter?tab=buying', t.helpr_id);
    PERFORM public.declutter_notify(o.seller_id, 'payment', 'Helpr pickup booked',
      format('A Helpr picks up %s %s. Have it ready.', public.declutter_order_items_named(o.id),
             to_char(t.pickup_slot_start AT TIME ZONE 'America/Chicago', 'Dy Mon FMDD at FMHH12:MI AM')),
      '/declutter?tab=selling', t.helpr_id);
  ELSIF p_event = 'released' THEN
    PERFORM public.declutter_notify(o.buyer_id, 'info', 'Finding another Helpr',
      format('Your Helpr can''t make it. The delivery of %s is back up for another Helpr.', public.declutter_order_items_named(o.id)),
      '/declutter?tab=buying', NULL);
    PERFORM public.declutter_notify(o.seller_id, 'info', 'Pickup time cancelled',
      format('The Helpr can''t make it to pick up %s. You''ll be told the new pickup time.', public.declutter_order_items_named(o.id)),
      '/declutter?tab=selling', NULL);
  ELSIF p_event = 'picked_up' THEN
    PERFORM public.declutter_notify(o.buyer_id, 'payment', 'Your item is on its way',
      format('The Helpr picked up %s. They leave it at your door with a photo; tap "I got it" when you have it.',
             public.declutter_order_items_named(o.id)),
      '/declutter?tab=buying', t.helpr_id);
    PERFORM public.declutter_notify(o.seller_id, 'payment', 'Picked up',
      -- CHANGED (DEC-212, fix queue Q4-11): the seller's payout words are the rule for a Helpr delivery
      -- (src/lib/declutter/sellerPayoutRule.ts, "delivery"), the same as the delivery card and the 'Delivered' notice.
      format('The Helpr picked up %s. You''re paid 24 hours after the buyer taps "I got it", unless they ask for a refund. If the Helpr leaves it and the buyer says nothing, you''re paid about 48 hours after the drop-off.', public.declutter_order_items_named(o.id)),
      '/declutter?tab=selling', t.helpr_id);
  ELSIF p_event = 'delivered' THEN
    PERFORM public.declutter_notify(o.buyer_id, 'payment', 'Delivered',
      format('The Helpr left %s at the drop-off address. Tap "I got it", or report a problem within 24 hours.',
             public.declutter_order_items_named(o.id)),
      '/declutter?tab=buying', t.helpr_id);
    -- CHANGED (LEAD-BUY44, buying audit #44): the seller was told "Picked up" and then nothing until the payout. The
    -- payout words are the seller's rule for a Helpr delivery (src/lib/declutter/sellerPayoutRule.ts, "delivery").
    PERFORM public.declutter_notify(o.seller_id, 'payment', 'Delivered',
      format('The Helpr left %s at the buyer''s address. You''re paid 24 hours after the buyer taps "I got it", or about 48 hours after the drop-off if they say nothing.',
             public.declutter_order_items_named(o.id)),
      '/declutter?tab=selling', t.helpr_id);
  ELSIF p_event = 'confirmed' THEN
    -- The handover IS the delivery: the seller is paid (and the Helpr, below).
    v_out := public.declutter_complete_handover(o.id,
      CASE p_by WHEN 'code' THEN 'code' WHEN 'customer' THEN 'buyer' WHEN 'admin' THEN 'admin' ELSE 'auto' END);
    RETURN v_out;
  ELSIF p_event = 'unfilled' THEN
    -- Row 40: no Helpr in 48 h. The delivery fee goes back in full; the order
    -- becomes a pickup at the seller's home; the 7-day clock keeps running.
    IF o.status = 'paid' AND o.handover = 'delivery' THEN
      v_refund := public.declutter_delivery_refund(o.id, 'no_helpr');
      -- B76: a Helpr who backed out or never came late in the week can leave
      -- the buyer too little time to book a pickup, and the handover sweep
      -- would then close it as the BUYER's no-show (strike, fee kept). With
      -- under 48 h to the 7-day deadline the sale is closed instead as no one's
      -- fault: the delivery fee back in full (above), the rest under the
      -- no-fault policy (row 100: the card fee is kept), no strike, the item
      -- back on sale.
      IF o.paid_at + interval '7 days' < now() + interval '48 hours' THEN
        -- CHANGED (FTU-1164, fix queue Q4-02): the notice said "most of the rest of your payment". It now names both
        -- amounts: the delivery fee (declutter_delivery_refund gives back o.delivery_cents, above) and the item refund
        -- the close records (its refund row's refund_cents, from declutter_refund_answer). The close runs first so the
        -- amount is the one recorded, never a second guess. "(less the card cost)" only when the card cost is kept
        -- (fee_policy keep_card_fee); a seller who can no longer sell pays it (seller_out), so then nothing is held back.
        v_out := public.declutter_close_paid_order(o.id, 'admin_no_fault', NULL, NULL, NULL);
        PERFORM public.declutter_notify(o.buyer_id, 'payment', 'Your delivery fell through',
          format('No Helpr could deliver %s in time, so this sale is cancelled. $%s for delivery comes back in full, and $%s for the item%s.',
                 public.declutter_order_items_named(o.id),
                 to_char(o.delivery_cents / 100.0, 'FM999990.00'),
                 to_char(COALESCE((v_out->>'refund_cents')::integer, 0) / 100.0, 'FM999990.00'),
                 CASE WHEN v_out->>'fee_policy' = 'keep_card_fee' THEN ' (less the card cost)' ELSE '' END),
          '/declutter?tab=buying', o.seller_id);
        RETURN jsonb_build_object('result', 'unfilled', 'delivery_refund_id', v_refund, 'closed', v_out);
      END IF;
      -- CHANGED (DEC-195, owner 2026-12-11): a pickup at the seller's only when every item's listing allows one (porch or
      -- door; an older listing with no ticks allows every way). Any other sale becomes a meetup the two set up in their
      -- order chat, and the seller's address is never shown. A porch place frozen on the order is NOT a yes: checkout
      -- freezes one for every Helpr delivery, as the Helpr's pickup point, whatever the seller ticked.
      v_home := EXISTS (SELECT 1 FROM public.declutter_cart_items c WHERE c.order_id = o.id)
        AND NOT EXISTS (SELECT 1 FROM public.declutter_cart_items c
                          LEFT JOIN public.declutter_items i ON i.id = c.item_id
                         WHERE c.order_id = o.id
                           AND (i.id IS NULL
                                OR (i.handovers IS NOT NULL AND NOT (i.handovers && ARRAY['porch', 'pickup_home']::text[]))));
      IF NOT v_home THEN
        -- book_by is the 7-day mark the handover sweep closes at, so the card and the book-by reminders say it.
        UPDATE public.declutter_orders SET handover = 'meetup', book_by = COALESCE(book_by, paid_at + interval '7 days')
         WHERE id = o.id AND status = 'paid';
        PERFORM public.declutter_notify(o.buyer_id, 'payment', 'No Helpr took your delivery',
          format('No Helpr took the delivery of %s. The $%s you paid for delivery is coming back to you. You and the seller can meet up instead. Message them to agree on a public place and a time, then book that time in Buying before your 7-day deadline. Or cancel the sale for a refund. Buying shows how much comes back before you choose.',
                 public.declutter_order_items_named(o.id), to_char(o.delivery_cents / 100.0, 'FM999990.00')),
          '/declutter?tab=buying', o.seller_id);
        -- 'declutter_pickups', like the buyer's notice, so the seller's pickup switch covers it.
        PERFORM public.declutter_notify(o.seller_id, 'declutter_pickups', 'Set up a meetup with the buyer',
          format('No Helpr took the delivery of %s, so you and the buyer can meet up instead. Message them to agree on a public place and a time. The buyer books the time, or cancels the sale. We don''t show them your home address. If they cancel, your item goes back on sale.',
                 public.declutter_order_items_named(o.id)),
          '/declutter?tab=selling', o.buyer_id);
        RETURN jsonb_build_object('result', 'unfilled', 'delivery_refund_id', v_refund);
      END IF;
      UPDATE public.declutter_orders SET handover = 'pickup_home' WHERE id = o.id AND status = 'paid';
      PERFORM public.declutter_notify(o.buyer_id, 'payment', 'No Helpr took your delivery',
        -- LEAD-NOHELPR-NOTICE: and the buyer's other choice, BUY-2's cancel. No fee named (membersSeeNoFeeWords, owner
        -- 2026-10-25): Buying shows the amount (declutter_no_helpr_choice.refund_cents).
        format('No Helpr took the delivery of %s. The $%s you paid for delivery is coming back to your card. Book a time to pick up at the seller''s home before your 7-day deadline, or cancel the sale for a refund. Buying shows how much comes back before you choose.',
               public.declutter_order_items_named(o.id), to_char(o.delivery_cents / 100.0, 'FM999990.00')),
        '/declutter?tab=buying', o.seller_id);
      PERFORM public.declutter_notify(o.seller_id, 'payment', 'The buyer will pick it up',
        -- LEAD-NOHELPR-NOTICE: the buyer may cancel instead (BUY-2), and the item goes back on sale then.
        format('No Helpr took the delivery of %s. The buyer can book a pickup at your home or cancel the sale. If they cancel, your item goes back on sale.', public.declutter_order_items_named(o.id)),
        '/declutter?tab=selling', o.buyer_id);
    END IF;
    RETURN jsonb_build_object('result', 'unfilled', 'delivery_refund_id', v_refund);
  ELSIF p_event = 'pickup_no_show' THEN
    -- B67 (revised 2026-10-16 after lh-authz-rls #3): the Helpr's report, with
    -- a photo at the pickup point, opens a problem on the order. The money
    -- waits (the problem holds it; the task stays taken, so the Helpr is not
    -- counted a no-show) and an admin decides: a seller no-show = refund the
    -- buyer, the seller's fault (row 19: everything back, card fee to the
    -- seller's debt, a strike); or pay the seller (the delivery fee goes
    -- back, B70).
    -- The Helpr's photo goes on the problem so the admin sees the evidence
    -- (lh-silent-failure re-review #1); p_by carries "<metres> m|<photo path>".
    INSERT INTO public.declutter_problems (order_id, reporter_id, reporter_side, reason, note, photo_paths, is_seed)
    VALUES (o.id, t.helpr_id, 'helpr', 'no_show',
            format('The Helpr says the seller wasn''t there for the pickup at %s. Their photo at the pickup address (%s m away) is on the delivery.',
                   to_char(t.pickup_slot_start AT TIME ZONE 'America/Chicago', 'Dy Mon FMDD FMHH12:MI AM'), COALESCE(split_part(p_by, '|', 1), '?')),
            CASE WHEN NULLIF(split_part(p_by, '|', 2), '') IS NULL THEN '{}'::text[] ELSE ARRAY[split_part(p_by, '|', 2)] END,
            o.is_seed)
    RETURNING id INTO v_problem;
    PERFORM public.declutter_notify(o.seller_id, 'info', 'The Helpr couldn''t pick up',
      format('The Helpr says you weren''t there to hand over %s. Louisiana Helpr will look at it and decide; the money waits until then.',
             public.declutter_order_items_named(o.id)),
      '/declutter?tab=selling', t.helpr_id);
    PERFORM public.declutter_notify(o.buyer_id, 'info', 'Your delivery is on hold',
      format('The Helpr couldn''t pick up %s from the seller. Louisiana Helpr will look at it and decide; you''ll be told.',
             public.declutter_order_items_named(o.id)),
      '/declutter?tab=buying', t.helpr_id);
    RETURN jsonb_build_object('result', 'reported', 'problem_id', v_problem);
  END IF;
  RETURN jsonb_build_object('result', p_event);
END;
$function$;
REVOKE ALL ON FUNCTION public.declutter_delivery_on_task_event(uuid, uuid, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.declutter_delivery_on_task_event(uuid, uuid, text, text) TO service_role;

-- 3. The buyer's cancel after no Helpr works on the meetup fallback too.
CREATE OR REPLACE FUNCTION public.declutter_no_helpr_refusal(p_order_id uuid)
 RETURNS text
 LANGUAGE plpgsql
 STABLE
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  o public.declutter_orders;
BEGIN
  SELECT * INTO o FROM public.declutter_orders WHERE id = p_order_id;
  IF o.id IS NULL THEN
    RETURN 'item_not_found';
  END IF;
  -- CHANGED (Q?giftclose): a gift-only paid order (no payment intent, gift_cents > 0) can be refused too.
  IF o.status IS DISTINCT FROM 'paid' OR o.paid_with = 'free'
     OR (o.stripe_payment_intent_id IS NULL AND COALESCE(o.gift_cents, 0) <= 0) THEN
    RETURN 'order_not_paid';
  END IF;
  -- CHANGED (DEC-195): the meetup fallback too, so the cancel the notice offers works there.
  IF COALESCE(o.handover, '') NOT IN ('pickup_home', 'meetup')
     OR NOT EXISTS (SELECT 1 FROM public.declutter_delivery_refunds d WHERE d.order_id = o.id AND d.reason = 'no_helpr') THEN
    RETURN 'not_a_no_helpr_order';
  END IF;
  IF EXISTS (SELECT 1 FROM public.declutter_problems p WHERE p.order_id = o.id AND p.status = 'open') THEN
    RETURN 'problem_open';
  END IF;
  IF EXISTS (SELECT 1 FROM public.declutter_bookings b WHERE b.order_id = o.id AND b.slot_start IS NOT NULL) THEN
    RETURN 'pickup_booked';
  END IF;
  IF EXISTS (SELECT 1 FROM public.declutter_handovers h WHERE h.order_id = o.id
              AND (h.seller_confirmed_at IS NOT NULL OR h.picked_up_at IS NOT NULL OR h.confirmed_at IS NOT NULL)) THEN
    RETURN 'already_handed_over';
  END IF;
  IF EXISTS (SELECT 1 FROM public.declutter_payouts p WHERE p.order_id = o.id) THEN
    RETURN 'already_paid_out';
  END IF;
  RETURN NULL;
END;
$function$;
REVOKE ALL ON FUNCTION public.declutter_no_helpr_refusal(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.declutter_no_helpr_refusal(uuid) TO service_role;

-- 4. The time they agree on can be booked, any day from 8 AM to 8 PM: the check,
CREATE OR REPLACE FUNCTION public.declutter_order_slot_in_windows(p_order_id uuid, p_seller uuid, p_start timestamptz)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_hours jsonb;
  v_local timestamp := p_start AT TIME ZONE 'America/Chicago';
BEGIN
  -- Q140: a NULL argument never says yes (a NULL order would fall through to the seller's usual times).
  IF p_order_id IS NULL OR p_seller IS NULL OR p_start IS NULL THEN
    RETURN false;
  END IF;
  -- CHANGED (DEC-195): a meetup with no spot on the order (the no-Helpr fallback; a meetup chosen at checkout always has
  -- one) is at the time the two agree on in chat: any day, 8 AM to 8 PM, whatever the seller's pickup times are.
  IF EXISTS (SELECT 1 FROM public.declutter_orders o WHERE o.id = p_order_id AND o.handover = 'meetup')
     AND NOT EXISTS (SELECT 1 FROM public.declutter_order_meetups m WHERE m.order_id = p_order_id) THEN
    RETURN v_local::time BETWEEN time '08:00' AND time '19:30';
  END IF;
  SELECT op.windows INTO v_hours FROM public.declutter_order_porch_places op WHERE op.order_id = p_order_id;
  -- B110: a meetup at a seller's own spot with days and times keeps to THOSE.
  IF v_hours IS NULL THEN
    SELECT s.windows INTO v_hours
      FROM public.declutter_orders o
      JOIN public.declutter_order_meetups m ON m.order_id = o.id
      JOIN public.declutter_meetup_spots s ON s.id = m.spot_id
     WHERE o.id = p_order_id AND o.handover = 'meetup' AND s.seller_id IS NOT NULL;
  END IF;
  IF v_hours IS NULL THEN
    -- Review 2026-10-31 #2: a porch order with no frozen place keeps to the seller's porch days.
    IF EXISTS (SELECT 1 FROM public.declutter_orders o WHERE o.id = p_order_id AND o.handover = 'porch')
       AND NOT public.declutter_order_is_porch_day(p_order_id, extract(dow FROM v_local)::smallint) THEN
      RETURN false;
    END IF;
    RETURN public.declutter_slot_in_windows(p_seller, p_start);
  END IF;
  RETURN EXISTS (
    SELECT 1 FROM jsonb_array_elements(v_hours) e
     WHERE (e ->> 'weekday')::int = extract(dow FROM v_local)::int
       AND v_local::time >= (e ->> 'starts')::time
       AND (e ->> 'ends')::time >= (e ->> 'starts')::time + interval '30 minutes'
       AND v_local::time <= (e ->> 'ends')::time - interval '30 minutes');
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_order_slot_in_windows(uuid, uuid, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.declutter_order_slot_in_windows(uuid, uuid, timestamptz) TO service_role;

--    and the chips the card offers (the same hours).
CREATE OR REPLACE FUNCTION public.declutter_order_pickup_windows(p_order_id uuid)
RETURNS TABLE(weekday smallint, starts time, ends time, latest_pickup_at timestamptz)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  o public.declutter_orders;
  v_hours jsonb;
BEGIN
  PERFORM public.require_feature('declutter');
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO o FROM public.declutter_orders WHERE id = p_order_id;
  IF o.id IS NULL
     OR NOT (
          (o.buyer_id = v_uid AND o.status = 'paid')
       OR o.seller_id = v_uid
       OR EXISTS (SELECT 1 FROM public.helpr_tasks t
                   WHERE t.source_kind = 'declutter_delivery' AND t.source_id = o.id AND t.helpr_id = v_uid
                     AND t.status IN ('accepted', 'picked_up', 'delivered', 'confirmed'))) THEN
    RAISE EXCEPTION 'item_not_found' USING ERRCODE = 'PT404';
  END IF;
  -- CHANGED (DEC-195): a meetup with no spot on the order (the no-Helpr fallback): the same hours
  -- declutter_order_slot_in_windows takes, any day, 8 AM to 8 PM.
  IF o.handover = 'meetup' AND NOT EXISTS (SELECT 1 FROM public.declutter_order_meetups m WHERE m.order_id = o.id) THEN
    RETURN QUERY
      SELECT g.d::smallint, time '08:00', time '20:00', o.paid_at + interval '7 days'
        FROM generate_series(0, 6) AS g(d)
       ORDER BY 1;
    RETURN;
  END IF;
  SELECT op.windows INTO v_hours FROM public.declutter_order_porch_places op WHERE op.order_id = o.id;
  -- DEC-161: a meetup at a seller's own spot with days and times offers THOSE, as declutter_order_slot_in_windows
  -- accepts them (B110).
  IF v_hours IS NULL THEN
    SELECT s.windows INTO v_hours
      FROM public.declutter_order_meetups m
      JOIN public.declutter_meetup_spots s ON s.id = m.spot_id
     WHERE m.order_id = o.id AND o.handover = 'meetup' AND s.seller_id IS NOT NULL;
  END IF;
  IF v_hours IS NOT NULL THEN
    RETURN QUERY
      SELECT (e ->> 'weekday')::smallint, (e ->> 'starts')::time, (e ->> 'ends')::time, o.paid_at + interval '7 days'
        FROM jsonb_array_elements(v_hours) e
       ORDER BY 1, 2;
    RETURN;
  END IF;
  RETURN QUERY
    SELECT w.weekday, w.starts_local, w.ends_local, o.paid_at + interval '7 days'
      FROM public.declutter_pickup_windows w
     WHERE w.seller_id = o.seller_id
       -- Review 2026-10-31 #2: a porch order with no frozen place keeps to the seller's porch days.
       AND (o.handover IS DISTINCT FROM 'porch' OR public.declutter_order_is_porch_day(o.id, w.weekday))
     ORDER BY w.weekday, w.starts_local;
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_order_pickup_windows(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_order_pickup_windows(uuid) TO authenticated, service_role;

-- 5. The frozen pickup place's address: never to the buyer of a Helpr delivery or a meetup.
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
  -- CHANGED (DEC-195): the buyer's only while they come to the seller. Checkout freezes a place on every Helpr delivery too
  -- (where the Helpr picks up), and this read handed it to the buyer, during the delivery and after it became a meetup.
  v_open := v_open AND (v_side = 'seller' OR COALESCE(o.handover, '') IN ('porch', 'pickup_home'));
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
REVOKE ALL ON FUNCTION public.declutter_order_place(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_order_place(uuid) TO authenticated, service_role;

-- 6. The one-hour reminder says the place they agreed on, and no "I'm here" (there is no spot to check in at).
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
