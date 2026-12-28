-- DBU-09: when a porch item changed hands with no porch photo, the weekly reminder told the buyer to tap "I got it" and the
-- seller to post the photo. The server refuses both by then (porch_photo_not_in, porch_day_over). The order card now has
-- "I have it" / "The buyer has it", which goes to our team to finish, and these two reminders name them.
-- The money rules do not change: no porch photo, no automatic payment (owner 10-18); "I got it" waits for the photo
-- (owner 11-03). The 60-day notices leave the money out on a free item or a trade (DBU-15).
-- Restated from 20261215210440_dec175_buyer_answers_seller_no_show.sql. Words only. Safe to apply again.
-- PGlite: node src/test/pglite/declutterHandoverBothConfirm.pglite.mjs
CREATE OR REPLACE FUNCTION public.declutter_handover_sweep()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  r record;
  o public.declutter_orders;
  v_auto integer := 0;
  v_noshow integer := 0;
  v_sd_auto integer := 0;
  v_sd_unbooked integer := 0;
  v_reminders integer := 0;
  v_unanswered integer := 0;
  v_nudged integer := 0;
  v_to_admin integer := 0;
  -- CHANGED (Q1-06, DEC-158): unbooked orders closed because no pickup time was ever open.
  v_no_times integer := 0;
  v_delivery boolean;
  v_closed boolean;
  a record;
  v_rules jsonb := public.declutter_seller_delivery_rules();
  v_h integer;
  -- CHANGED (DEC-175): the seller's "missed it again" closed after the buyer's 24 hours with no answer.
  v_buyer_unanswered integer := 0;
BEGIN
  -- Shipping S2: a shipped order is never finished or closed here; it finishes on the USPS
  -- delivered scan + 48 h (S7), and never books a slot (declutter_bookings_not_delivery).
  FOR r IN
    SELECT o2.id FROM public.declutter_orders o2
      JOIN public.declutter_bookings b ON b.order_id = o2.id
     WHERE o2.status = 'paid' AND o2.handover NOT IN ('delivery', 'seller_delivery', 'ship') AND b.slot_start IS NOT NULL AND public.declutter_pickup_anchor(b.slot_start, b.pickup_day) + interval '24 hours' <= now()
       AND NOT EXISTS (SELECT 1 FROM public.declutter_problems p WHERE p.order_id = o2.id AND p.status = 'open')
       -- CHANGED (review of 7496d29c8b #3): a porch sale waits 24 hours from the later of the pickup time and the photo.
       AND (o2.handover <> 'porch' OR EXISTS (SELECT 1 FROM public.declutter_handovers h
                                               WHERE h.order_id = o2.id AND h.set_out_photo_path IS NOT NULL
                                                 AND h.set_out_at + interval '24 hours' <= now()))
       -- CHANGED (owner 10-30): never while the seller's 24 hours to answer run. A door or meeting-spot sale needs the
       -- seller's "Picked up", 24 hours old (declutter_sale_final's 24 hours follow: paid about 48 hours after it). If
       -- neither side says anything the money is held until someone does: no auto-pay, refund, strike or admin problem.
       AND NOT EXISTS (SELECT 1 FROM public.declutter_handovers h WHERE h.order_id = o2.id AND h.no_show_reported_at IS NOT NULL)
       -- CHANGED (DEC-175): nor while the seller says the buyer missed it again (the buyer's 24 hours, then (g)).
       AND NOT EXISTS (SELECT 1 FROM public.declutter_handovers h WHERE h.order_id = o2.id
                        AND h.buyer_no_show_reported_at IS NOT NULL AND h.seller_confirmed_at IS NULL)
       AND (o2.handover = 'porch' OR EXISTS (SELECT 1 FROM public.declutter_handovers h WHERE h.order_id = o2.id
                                              AND h.seller_confirmed_at + interval '24 hours' <= now()))
       -- Seed rows (20261117): a seed order is never swept. Its money is not real (no PaymentIntent), so a step
       -- fails every run and fills error_logs with noise about test data (owner rule).
       AND o2.is_seed IS NOT TRUE
     ORDER BY o2.id LIMIT 200
  LOOP
    -- CHANGED 20261213071506 (DEC-482): each row's notices see only the order this row itself writes or locks.
    PERFORM public.declutter_notice_about(NULL);
    BEGIN
      o := public.declutter_lock_order(r.id);
      IF o.status = 'paid' AND o.handover NOT IN ('delivery', 'seller_delivery', 'ship')
         AND NOT EXISTS (SELECT 1 FROM public.declutter_problems p WHERE p.order_id = o.id AND p.status = 'open')
         AND EXISTS (SELECT 1 FROM public.declutter_bookings b WHERE b.order_id = o.id AND b.slot_start IS NOT NULL
                       AND public.declutter_pickup_anchor(b.slot_start, b.pickup_day) + interval '24 hours' <= now())
         AND NOT EXISTS (SELECT 1 FROM public.declutter_handovers h WHERE h.order_id = o.id AND h.no_show_reported_at IS NOT NULL)
         AND NOT EXISTS (SELECT 1 FROM public.declutter_handovers h WHERE h.order_id = o.id
                          AND h.buyer_no_show_reported_at IS NOT NULL AND h.seller_confirmed_at IS NULL)
         AND (o.handover = 'porch' OR EXISTS (SELECT 1 FROM public.declutter_handovers h WHERE h.order_id = o.id
                                               AND h.seller_confirmed_at + interval '24 hours' <= now()))
         -- Porch (owner 2026-10-18): no "Left on porch" photo, no auto-pay.
         AND (o.handover <> 'porch' OR EXISTS (SELECT 1 FROM public.declutter_handovers h
                                                WHERE h.order_id = o.id AND h.set_out_photo_path IS NOT NULL
                                                  AND h.set_out_at + interval '24 hours' <= now())) THEN
        PERFORM public.declutter_complete_handover(o.id, 'auto');
        v_auto := v_auto + 1;
      END IF;
    EXCEPTION WHEN OTHERS THEN
      -- One bad order never stops the rest; it is logged and retried next run.
      PERFORM public.log_cron_defect('declutter_handover_sweep', r.id::text, SQLERRM);
    END;
  END LOOP;
  FOR r IN
    SELECT o2.id FROM public.declutter_orders o2
      LEFT JOIN public.declutter_bookings b ON b.order_id = o2.id
     WHERE o2.status = 'paid' AND o2.handover NOT IN ('delivery', 'seller_delivery', 'ship') AND o2.paid_at + interval '7 days' <= now()
       AND (b.order_id IS NULL OR b.slot_start IS NULL)
       AND NOT EXISTS (SELECT 1 FROM public.declutter_problems p WHERE p.order_id = o2.id AND p.status = 'open')
       -- Seed rows (20261117): a seed order is never swept. Its money is not real (no PaymentIntent), so a step
       -- fails every run and fills error_logs with noise about test data (owner rule).
       AND o2.is_seed IS NOT TRUE
     ORDER BY o2.id LIMIT 200
  LOOP
    -- CHANGED 20261213071506 (DEC-482): each row's notices see only the order this row itself writes or locks.
    PERFORM public.declutter_notice_about(NULL);
    BEGIN
      o := public.declutter_lock_order(r.id);
      IF o.status = 'paid' AND o.handover NOT IN ('delivery', 'seller_delivery', 'ship')
         AND NOT EXISTS (SELECT 1 FROM public.declutter_problems p WHERE p.order_id = o.id AND p.status = 'open')
         AND NOT EXISTS (SELECT 1 FROM public.declutter_bookings b WHERE b.order_id = o.id AND b.slot_start IS NOT NULL) THEN
        -- CHANGED (Q1-06, DEC-158): the buyer could only book inside the seller's pickup times. When none was open
        -- between payment and the pickup deadline, the buyer had nothing to book, so it is nobody's fault: no strike
        -- for either side, closed as admin_no_fault, and both are told why.
        IF public.declutter_order_had_open_slot(o.id) THEN
          PERFORM public.declutter_close_paid_order(o.id, 'buyer_no_show', 'buyer', 'not_picked_up',
            'You did not pick up a paid Declutter item within 7 days. The item price was refunded.');
          v_noshow := v_noshow + 1;
        ELSE
          PERFORM public.declutter_close_paid_order(o.id, 'admin_no_fault', NULL, NULL, NULL);
          PERFORM public.declutter_notify(o.buyer_id, 'warning', 'No pickup time was open',
            'None of the seller''s pickup times were open before your pickup deadline, so the order is cancelled. You get no strike.',
            '/declutter?tab=buying', o.seller_id);
          IF o.seller_id IS NOT NULL THEN
            PERFORM public.declutter_notify(o.seller_id, 'warning', 'No pickup time was open',
              'None of your pickup times were open before the buyer''s pickup deadline, so the order is cancelled. Add more pickup times in your selling settings.',
              '/declutter?tab=selling', o.buyer_id);
          END IF;
          v_no_times := v_no_times + 1;
        END IF;
      END IF;
    EXCEPTION WHEN OTHERS THEN
      PERFORM public.log_cron_defect('declutter_handover_sweep', r.id::text, SQLERRM);
    END;
  END LOOP;
  -- (b2) CHANGED (A3-72, lead 11-01 5:34 PM + 9:05 PM): a seller-delivered order whose delivery lost its time
  -- (needs_time: the slot went to another buyer at payment) and still has none at book_by (paid + 7 days) is closed
  -- and the buyer's full payment refunded (reason delivery_never_booked: full_platform_absorbs, no seller debt).
  -- No strike for either side (p_strike_side NULL): neither set a time. An open problem holds it, as in (b).
  FOR r IN
    SELECT o2.id FROM public.declutter_orders o2
      JOIN public.declutter_seller_deliveries d ON d.order_id = o2.id
     WHERE o2.status = 'paid' AND o2.handover = 'seller_delivery' AND d.status = 'needs_time'
       AND o2.book_by IS NOT NULL AND o2.book_by <= now()
       AND NOT EXISTS (SELECT 1 FROM public.declutter_problems p WHERE p.order_id = o2.id AND p.status = 'open')
       -- Seed rows (20261117): a seed order is never swept. Its money is not real (no PaymentIntent), so a step
       -- fails every run and fills error_logs with noise about test data (owner rule).
       AND o2.is_seed IS NOT TRUE
     ORDER BY o2.id LIMIT 200
  LOOP
    -- CHANGED 20261213071506 (DEC-482): each row's notices see only the order this row itself writes or locks.
    PERFORM public.declutter_notice_about(NULL);
    BEGIN
      o := public.declutter_lock_order(r.id);
      IF o.status = 'paid' AND o.handover = 'seller_delivery' AND o.book_by <= now()
         AND NOT EXISTS (SELECT 1 FROM public.declutter_problems p WHERE p.order_id = o.id AND p.status = 'open')
         AND EXISTS (SELECT 1 FROM public.declutter_seller_deliveries d WHERE d.order_id = o.id AND d.status = 'needs_time') THEN
        PERFORM public.declutter_close_paid_order(o.id, 'delivery_never_booked', NULL, NULL, NULL);
        v_sd_unbooked := v_sd_unbooked + 1;
      END IF;
    EXCEPTION WHEN OTHERS THEN
      PERFORM public.log_cron_defect('declutter_handover_sweep', r.id::text, SQLERRM);
    END;
  END LOOP;
  -- (c) Seller delivery: 24 h after the seller's "Delivered" (a photo, when left at the
  -- door) or "Handed over", unless a problem is open.
  FOR r IN
    SELECT o2.id FROM public.declutter_orders o2
      JOIN public.declutter_seller_deliveries d ON d.order_id = o2.id
      JOIN public.declutter_handovers h ON h.order_id = o2.id
     WHERE o2.status = 'paid' AND o2.handover = 'seller_delivery' AND d.status = 'booked'
       AND d.delivered_at IS NOT NULL AND (d.handoff = 'hand' OR h.set_out_photo_path IS NOT NULL)
       AND d.delivered_at + make_interval(hours => (v_rules ->> 'auto_confirm_hours')::integer) <= now()
       AND NOT EXISTS (SELECT 1 FROM public.declutter_problems p WHERE p.order_id = o2.id AND p.status = 'open')
       -- Seed rows (20261117): a seed order is never swept. Its money is not real (no PaymentIntent), so a step
       -- fails every run and fills error_logs with noise about test data (owner rule).
       AND o2.is_seed IS NOT TRUE
     ORDER BY o2.id LIMIT 200
  LOOP
    -- CHANGED 20261213071506 (DEC-482): each row's notices see only the order this row itself writes or locks.
    PERFORM public.declutter_notice_about(NULL);
    BEGIN
      o := public.declutter_lock_order(r.id);
      IF o.status = 'paid' AND o.handover = 'seller_delivery'
         AND NOT EXISTS (SELECT 1 FROM public.declutter_problems p WHERE p.order_id = o.id AND p.status = 'open')
         AND EXISTS (SELECT 1 FROM public.declutter_handovers h JOIN public.declutter_seller_deliveries d ON d.order_id = h.order_id
                      WHERE h.order_id = o.id AND d.delivered_at IS NOT NULL AND (d.handoff = 'hand' OR h.set_out_photo_path IS NOT NULL)
                        AND d.delivered_at + make_interval(hours => (v_rules ->> 'auto_confirm_hours')::integer) <= now()) THEN
        PERFORM public.declutter_complete_handover(o.id, 'auto');
        v_sd_auto := v_sd_auto + 1;
      END IF;
    EXCEPTION WHEN OTHERS THEN
      PERFORM public.log_cron_defect('declutter_handover_sweep', r.id::text, SQLERRM);
    END;
  END LOOP;
  -- (d) Reminders before a booked delivery (24 h and 1 h, from the rules). One
  -- per run per order: the nearest one due; any earlier one not sent yet is
  -- marked sent too, so a late booking never gets "tomorrow" after "soon".
  FOR r IN
    SELECT d.order_id, d.buyer_id, d.seller_id, d.slot_start, d.dropoff_area, d.reminded_hours
      FROM public.declutter_seller_deliveries d
      JOIN public.declutter_orders o2 ON o2.id = d.order_id
     WHERE d.status = 'booked' AND o2.status = 'paid' AND d.slot_start > now()
       AND d.slot_start <= now() + make_interval(hours => (SELECT max(x::integer) FROM jsonb_array_elements_text(v_rules -> 'reminder_hours') x))
       -- Seed rows (20261117): a seed order is never swept. Its money is not real (no PaymentIntent), so a step
       -- fails every run and fills error_logs with noise about test data (owner rule).
       AND o2.is_seed IS NOT TRUE
     ORDER BY d.slot_start LIMIT 500
  LOOP
    -- CHANGED 20261213071506 (DEC-482): each row's notices see only the order this row itself writes or locks.
    PERFORM public.declutter_notice_about(NULL);
    BEGIN
      -- CHANGED (20261031181404): lock the order first, as every other loop here does. The lock records this order
      -- for the notices below (declutter_notice_about), so "Delivery coming up" names THIS order's item; without it
      -- the setting still held the previous order the sweep locked (another order's item for the same pair, or none).
      -- The booking is re-read under the lock: a reminder another run already sent is not sent twice.
      o := public.declutter_lock_order(r.order_id);
      SELECT d.slot_start, d.reminded_hours INTO r.slot_start, r.reminded_hours
        FROM public.declutter_seller_deliveries d
       WHERE d.order_id = r.order_id AND d.status = 'booked' AND d.slot_start > now();
      IF o.status <> 'paid' OR NOT FOUND THEN
        v_h := NULL;
      ELSE
        SELECT min(x::integer) INTO v_h FROM jsonb_array_elements_text(v_rules -> 'reminder_hours') x
         WHERE r.slot_start <= now() + make_interval(hours => x::integer)
           AND NOT x::integer = ANY (r.reminded_hours);
      END IF;
      IF v_h IS NOT NULL THEN
        UPDATE public.declutter_seller_deliveries d
           SET reminded_hours = (SELECT array_agg(DISTINCT y ORDER BY y)
                                   FROM unnest(d.reminded_hours || ARRAY(SELECT x::integer FROM jsonb_array_elements_text(v_rules -> 'reminder_hours') x
                                                                         WHERE x::integer >= v_h)) y),
               updated_at = now()
         WHERE d.order_id = r.order_id;
        -- Q2465: strict, so a reminder that cannot be written rolls this block back (the reminded_hours mark with it)
        -- and the next run retries it.
        PERFORM public.declutter_notify_strict(r.seller_id, 'payment', 'Delivery coming up',
          format('You deliver to %s on %s.', r.dropoff_area, public.declutter_delivery_when(r.slot_start)),
          '/declutter?tab=selling', r.buyer_id);
        PERFORM public.declutter_notify_strict(r.buyer_id, 'payment', 'Delivery coming up',
          format('The seller delivers on %s.', public.declutter_delivery_when(r.slot_start)),
          '/declutter?view=cart', r.seller_id);
        v_reminders := v_reminders + 1;
      END IF;
    EXCEPTION WHEN OTHERS THEN
      PERFORM public.log_cron_defect('declutter_handover_sweep', r.order_id::text, SQLERRM);
    END;
  END LOOP;
  -- (e) CHANGED (owner 10-30): the buyer's no-show report, 24 hours on with no answer: refund + strike, as the one tap did.
  -- An open problem (the seller's answer, or either side's report) holds it; a problem taken back lets it run again.
  FOR r IN
    SELECT o2.id FROM public.declutter_orders o2
      JOIN public.declutter_handovers h ON h.order_id = o2.id
     WHERE o2.status = 'paid' AND h.no_show_reported_at IS NOT NULL AND h.no_show_answer_by <= now()
       AND NOT EXISTS (SELECT 1 FROM public.declutter_problems p WHERE p.order_id = o2.id AND p.status = 'open')
       -- Seed rows (20261117): a seed order is never swept. Its money is not real (no PaymentIntent), so a step
       -- fails every run and fills error_logs with noise about test data (owner rule).
       AND o2.is_seed IS NOT TRUE
     ORDER BY o2.id LIMIT 200
  LOOP
    -- CHANGED 20261213071506 (DEC-482): each row's notices see only the order this row itself writes or locks.
    PERFORM public.declutter_notice_about(NULL);
    BEGIN
      o := public.declutter_lock_order(r.id);
      IF o.status = 'paid'
         AND NOT EXISTS (SELECT 1 FROM public.declutter_problems p WHERE p.order_id = o.id AND p.status = 'open')
         AND EXISTS (SELECT 1 FROM public.declutter_handovers h WHERE h.order_id = o.id AND h.no_show_answer_by <= now()) THEN
        PERFORM public.declutter_close_paid_order(o.id, 'seller_no_show', 'seller', 'seller_no_show',
          CASE WHEN o.handover = 'seller_delivery'
               THEN 'You did not deliver a booked Declutter order. The buyer got everything back, delivery included; the cost of that refund comes out of your next Declutter payout.'
               ELSE 'You did not show up for a booked Declutter pickup. The buyer got everything back; the cost of that refund comes out of your next Declutter payout.' END);
        v_unanswered := v_unanswered + 1;
      END IF;
    EXCEPTION WHEN OTHERS THEN
      PERFORM public.log_cron_defect('declutter_handover_sweep', r.id::text, SQLERRM);
    END;
  END LOOP;
  -- (g) CHANGED (DEC-175, owner 2026-12-15 Q14 "A"): the seller's "the buyer missed it again", 24 hours on with no
  -- answer from the buyer: closed as the seller's second tap used to close it at once (item price back, a buyer strike,
  -- the item back on sale; a free pickup's 30-day pause). The buyer's answer opens a problem, which holds it; the
  -- seller's "Picked up" since then holds it too.
  FOR r IN
    SELECT o2.id FROM public.declutter_orders o2
      JOIN public.declutter_handovers h ON h.order_id = o2.id
     WHERE o2.status = 'paid' AND h.buyer_no_show_reported_at IS NOT NULL AND h.buyer_no_show_answer_by <= now()
       AND h.seller_confirmed_at IS NULL
       AND NOT EXISTS (SELECT 1 FROM public.declutter_problems p WHERE p.order_id = o2.id AND p.status = 'open')
       -- Seed rows (20261117): a seed order is never swept.
       AND o2.is_seed IS NOT TRUE
     ORDER BY o2.id LIMIT 200
  LOOP
    PERFORM public.declutter_notice_about(NULL);
    BEGIN
      o := public.declutter_lock_order(r.id);
      IF o.status = 'paid'
         AND NOT EXISTS (SELECT 1 FROM public.declutter_problems p WHERE p.order_id = o.id AND p.status = 'open')
         AND EXISTS (SELECT 1 FROM public.declutter_handovers h WHERE h.order_id = o.id AND h.seller_confirmed_at IS NULL
                       AND h.buyer_no_show_reported_at IS NOT NULL AND h.buyer_no_show_answer_by <= now()) THEN
        PERFORM public.declutter_close_paid_order(o.id, 'buyer_no_show', 'buyer', 'not_picked_up',
          'You missed a booked Declutter pickup again. The item price was refunded.');
        v_buyer_unanswered := v_buyer_unanswered + 1;
      END IF;
    EXCEPTION WHEN OTHERS THEN
      PERFORM public.log_cron_defect('declutter_handover_sweep', r.id::text, SQLERRM);
    END;
  END LOOP;
  -- (f) CHANGED (lead and owner 10-30): a sale whose time has passed with nobody having said anything. The money stays
  -- held. Both are nudged 24 hours after the time, then weekly; at 60 days it goes to admin to decide, and no money moves.
  FOR r IN
    SELECT o2.id, o2.buyer_id, o2.seller_id, o2.handover, h.held_nudged_at,
           COALESCE(public.declutter_pickup_anchor(b.slot_start, b.pickup_day), d.slot_end) AS held_from
      FROM public.declutter_orders o2
      LEFT JOIN public.declutter_bookings b ON b.order_id = o2.id AND o2.handover IN ('pickup_home', 'meetup', 'porch')
      LEFT JOIN public.declutter_seller_deliveries d ON d.order_id = o2.id AND o2.handover = 'seller_delivery'
                                                     AND d.status = 'booked' AND d.delivered_at IS NULL
      LEFT JOIN public.declutter_handovers h ON h.order_id = o2.id
     WHERE o2.status = 'paid' AND o2.handover IN ('pickup_home', 'meetup', 'porch', 'seller_delivery')
       AND COALESCE(public.declutter_pickup_anchor(b.slot_start, b.pickup_day), d.slot_end) + interval '24 hours' <= now()
       AND h.seller_confirmed_at IS NULL AND h.no_show_reported_at IS NULL AND h.set_out_at IS NULL
       -- CHANGED (DEC-175): the seller's "missed it again" has its own 24 hours and close ((g)); no nudge over it.
       AND h.buyer_no_show_reported_at IS NULL
       AND (h.held_nudged_at IS NULL OR h.held_nudged_at + interval '7 days' <= now()
            OR COALESCE(public.declutter_pickup_anchor(b.slot_start, b.pickup_day), d.slot_end) + interval '60 days' <= now())
       AND NOT EXISTS (SELECT 1 FROM public.declutter_problems p WHERE p.order_id = o2.id AND p.status = 'open')
       -- Owner rule: test data never reaches a member or admin.
       AND o2.is_seed IS NOT TRUE
       AND NOT EXISTS (SELECT 1 FROM public.test_accounts t WHERE t.user_id IN (o2.buyer_id, o2.seller_id))
       AND NOT EXISTS (SELECT 1 FROM public.profiles pr WHERE pr.user_id IN (o2.buyer_id, o2.seller_id) AND pr.is_seed)
     ORDER BY o2.id LIMIT 200
  LOOP
    -- CHANGED 20261213071506 (DEC-482): each row's notices see only the order this row itself writes or locks.
    PERFORM public.declutter_notice_about(NULL);
    BEGIN
      o := public.declutter_lock_order(r.id);
      CONTINUE WHEN o.status <> 'paid';
      v_delivery := r.handover = 'seller_delivery';
      IF r.held_from + interval '60 days' <= now() THEN
        -- Once: if an admin's problem was ever opened here, someone has already looked.
        CONTINUE WHEN EXISTS (SELECT 1 FROM public.declutter_problems p WHERE p.order_id = o.id AND p.reporter_side = 'system');
        INSERT INTO public.declutter_problems (order_id, reporter_id, reporter_side, reason, note, photo_paths)
        VALUES (o.id, NULL, 'system', 'other',
                -- CHANGED (DBU-15 review): no money changed hands on a free item or a trade, here and in the three notices below.
                CASE WHEN o.paid_with = 'free' THEN 'Nobody has said anything about this handover for 60 days. Neither side confirmed it or reported a problem. No money changed hands. Decide how it ends.'
                     ELSE 'Nobody has said anything about this handover for 60 days, so the money is still held. Neither side confirmed it or reported a problem. Decide who gets the money.' END,
                '{}');
        PERFORM public.declutter_notify(o.buyer_id, 'declutter_refunds', 'Louisiana Helpr is looking at this order',
          CASE WHEN o.paid_with = 'free' THEN 'Nobody has confirmed this handover for 60 days, so our team decides how it ends. You can add your side on the order.'
               ELSE 'Nobody has confirmed this handover for 60 days. The money stays held until our team decides. You can add your side on the order.' END,
          '/declutter?tab=buying', o.seller_id);
        PERFORM public.declutter_notify(o.seller_id, 'declutter_refunds', 'Louisiana Helpr is looking at this order',
          CASE WHEN o.paid_with = 'free' THEN 'Nobody has confirmed this handover for 60 days, so our team decides how it ends. You can add your side on the order.'
               ELSE 'Nobody has confirmed this handover for 60 days. The money stays held until our team decides. You can add your side on the order.' END,
          '/declutter?tab=selling', o.buyer_id);
        -- A cron has no caller for the gate to read, so test data is skipped here too (20261030150104's rule).
        IF NOT (o.is_seed OR public.is_test_subject(o.buyer_id) OR public.is_test_subject(o.seller_id)) THEN
          FOR a IN SELECT DISTINCT ur.user_id FROM public.user_roles ur WHERE ur.role = 'admin' LOOP
            PERFORM public.declutter_notify(a.user_id, 'warning', CASE WHEN o.paid_with = 'free' THEN 'Declutter handover quiet 60 days' ELSE 'Declutter sale held 60 days' END,
              CASE WHEN o.paid_with = 'free' THEN 'Nobody has confirmed a free item or a trade for 60 days. No money changed hands. It waits for you to decide it.'
                   ELSE 'Nobody has confirmed a paid handover for 60 days. The money is held until you decide it.' END, '/admin?view=declutter');
          END LOOP;
        END IF;
        v_to_admin := v_to_admin + 1;
      ELSE
        UPDATE public.declutter_handovers SET held_nudged_at = now() WHERE order_id = o.id;
        IF NOT FOUND THEN
          INSERT INTO public.declutter_handovers (order_id, code, held_nudged_at)
          VALUES (o.id, public.declutter_new_handover_code(), now());
        END IF;
        v_closed := public.declutter_held_address_closed(o.id);
        -- The member's own Pickups switch: off means none of this.
        IF NOT EXISTS (SELECT 1 FROM public.notification_preferences np WHERE np.user_id = o.buyer_id AND np.declutter_pickups IS FALSE) THEN
          PERFORM public.declutter_pickup_remind(o.buyer_id,
            CASE WHEN v_delivery THEN 'Did your delivery come?' ELSE 'Did you get your item?' END,
            -- CHANGED (DBU-09): a porch order gets here only with no porch photo, and "I got it" waits for that photo (owner
            -- 11-03). The step the buyer can take is "I have it" on the order, which our team finishes.
            CASE WHEN r.handover = 'porch' THEN 'If you have it, open the order in Buying and tap "I have it". If it was never put out, say so there.'
                 ELSE 'If you have it, tap "I got it" in Buying. If not, report it there.' END
              || CASE WHEN o.paid_with = 'free' THEN '' ELSE ' Your money stays held until one of you says.' END
              || CASE WHEN v_closed THEN ' The pickup address has closed, so ask the seller in your messages.' ELSE '' END,
            '/declutter?tab=buying', o.seller_id);
        END IF;
        IF NOT EXISTS (SELECT 1 FROM public.notification_preferences np WHERE np.user_id = o.seller_id AND np.declutter_pickups IS FALSE) THEN
          PERFORM public.declutter_pickup_remind(o.seller_id,
            CASE WHEN v_delivery THEN 'Did you make this delivery?' ELSE 'Did the buyer get this item?' END,
            CASE WHEN v_delivery THEN 'If you delivered it, mark it delivered in Selling.'
                 -- CHANGED (DBU-09): the server takes no porch photo after the pickup day (porch_day_over).
                 WHEN r.handover = 'porch' THEN 'If the buyer has it, open the sale in Selling and tap "The buyer has it". If not, message the buyer about a new time.'
                 ELSE 'If they have it, tap "Picked up" in Selling.' END
              || CASE WHEN o.paid_with = 'free' THEN '' ELSE ' You aren''t paid until one of you says.' END,
            '/declutter?tab=selling', o.buyer_id);
        END IF;
        v_nudged := v_nudged + 1;
      END IF;
    EXCEPTION WHEN OTHERS THEN
      PERFORM public.log_cron_defect('declutter_handover_sweep', r.id::text, SQLERRM);
    END;
  END LOOP;
  RETURN jsonb_build_object('auto_paid', v_auto, 'not_picked_up', v_noshow,
                            'delivery_auto_paid', v_sd_auto, 'delivery_reminders', v_reminders,
                            'no_show_unanswered', v_unanswered, 'buyer_no_show_unanswered', v_buyer_unanswered, 'held_nudged', v_nudged, 'held_to_admin', v_to_admin,
                            -- CHANGED (Q1-06, DEC-158)
                            'no_open_times', v_no_times,
                            'delivery_never_booked', v_sd_unbooked);
END;
$function$;
REVOKE ALL ON FUNCTION public.declutter_handover_sweep() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.declutter_handover_sweep() TO service_role;
