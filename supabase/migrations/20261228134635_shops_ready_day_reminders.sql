-- Shops audit 2026-12-27.
--   SMA-19  nobody was reminded that an order is due: neither side heard anything between "Order accepted" and the day
--           after the ready day, and an order can be placed 90 days ahead. shop_ready_day_sweep tells the shop (all its
--           orders for that day in one notice) and each buyer the evening before (5 to 9 PM) and that morning (8 to noon).
--   SMA-17  a left-out order with no photo: the notice names the last day and what happens after it, and one more goes
--           out on that last day. A preorder that is not ready reads its own clock (7 days after ready-by).
-- Both run inside shop_handover_sweep, which the money job already calls, so there is no new schedule.
-- No amount, fee, strike or time limit changes. Replay-safe. Proof: src/test/pglite/shopsAudit1227.pglite.mjs.
ALTER TABLE public.shop_handovers ADD COLUMN IF NOT EXISTS due_eve_at timestamptz;
ALTER TABLE public.shop_handovers ADD COLUMN IF NOT EXISTS due_day_at timestamptz;
ALTER TABLE public.shop_handovers ADD COLUMN IF NOT EXISTS photo_last_call_at timestamptz;
COMMENT ON COLUMN public.shop_handovers.due_eve_at IS 'When both sides were told the order is for tomorrow (shop_ready_day_sweep).';
COMMENT ON COLUMN public.shop_handovers.due_day_at IS 'When both sides were told the order is for today (shop_ready_day_sweep).';
COMMENT ON COLUMN public.shop_handovers.photo_last_call_at IS 'When the shop was told it is the last day for a left-out order''s ready photo (shop_handover_sweep).';

CREATE OR REPLACE FUNCTION public.shop_ready_day_sweep(p_now timestamptz DEFAULT now())
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_today date := (p_now AT TIME ZONE 'America/Chicago')::date;
  v_hour integer := extract(hour FROM (p_now AT TIME ZONE 'America/Chicago'))::integer;
  v_eve boolean;
  v_day date;
  v_when text;
  v_on text;
  v_hours text;
  s record;
  r record;
  v_sent integer := 0;
BEGIN
  IF v_hour BETWEEN 17 AND 20 THEN
    v_eve := true;
  ELSIF v_hour BETWEEN 8 AND 11 THEN
    v_eve := false;
  ELSE
    RETURN 0;
  END IF;
  v_day := v_today + CASE WHEN v_eve THEN 1 ELSE 0 END;
  v_when := CASE WHEN v_eve THEN 'tomorrow' ELSE 'today' END;
  v_on := to_char(v_day, 'FMDay, FMMonth FMDD');
  -- One shop at a time, so its orders for the day come in one notice and one bad row never stops another shop's.
  FOR s IN
    SELECT o.seller_id, o.shop_id, array_agg(o.id ORDER BY o.accepted_at, o.id) AS ids
      FROM public.shop_orders o
      LEFT JOIN public.shop_handovers h ON h.order_id = o.id
     WHERE o.status = 'accepted' AND o.captured_at IS NOT NULL AND NOT o.is_digital AND o.ready_date = v_day
       AND o.seller_id IS NOT NULL
       AND CASE WHEN v_eve THEN h.due_eve_at ELSE h.due_day_at END IS NULL
       AND h.problem_at IS NULL AND h.confirmed_at IS NULL AND h.shop_confirmed_at IS NULL AND h.no_show_at IS NULL
       -- "Order accepted" was just read: not told the same thing again within 3 hours.
       AND o.accepted_at < p_now - interval '3 hours'
       -- A preorder already marked ready needs no reminder (its buyer was told then).
       AND NOT (o.preorder_item_id IS NOT NULL AND h.ready_at IS NOT NULL)
       -- A test buyer's order never reaches a real shop, nor the other way round.
       AND public.is_test_subject(o.buyer_id) = public.is_test_subject(o.seller_id)
     GROUP BY o.seller_id, o.shop_id
     ORDER BY o.shop_id LIMIT 200
  LOOP
    BEGIN
      -- Stamped first, and only the rows this run stamps are told about: two runs at once never tell anyone twice.
      INSERT INTO public.shop_handovers (order_id) SELECT unnest(s.ids) ON CONFLICT (order_id) DO NOTHING;
      IF v_eve THEN
        WITH won AS (UPDATE public.shop_handovers SET due_eve_at = p_now WHERE order_id = ANY (s.ids) AND due_eve_at IS NULL RETURNING order_id)
        SELECT array_agg(order_id) INTO s.ids FROM won;
      ELSE
        WITH won AS (UPDATE public.shop_handovers SET due_day_at = p_now WHERE order_id = ANY (s.ids) AND due_day_at IS NULL RETURNING order_id)
        SELECT array_agg(order_id) INTO s.ids FROM won;
      END IF;
      IF s.ids IS NULL THEN CONTINUE; END IF;

      IF cardinality(s.ids) = 1 THEN
        SELECT o.id, o.buyer_id, o.preorder_item_id IS NOT NULL AS is_preorder, h.ready_at IS NOT NULL AS is_ready,
               public.shop_order_is_service(o.id) AS is_service, o.handover_mode, o.fulfillment, o.helpr_unfilled_at,
               EXISTS (SELECT 1 FROM public.shop_order_lines l WHERE l.order_id = o.id AND l.at_buyer) AS at_home
          INTO r FROM public.shop_orders o JOIN public.shop_handovers h ON h.order_id = o.id WHERE o.id = s.ids[1];
        PERFORM public.declutter_notify(s.seller_id, 'payment', 'Order due ' || v_when,
          CASE WHEN r.is_preorder
            THEN format('%s preordered %s, due by %s, %s. Mark it ready when it''s done, so the buyer knows.',
                        public.job_visit_first_name(r.buyer_id, 'A buyer'), public.shop_order_item_words(r.id), v_when, v_on)
            ELSE format('%s ordered %s for %s, %s.', public.job_visit_first_name(r.buyer_id, 'A buyer'),
                        public.shop_order_item_words(r.id), v_when, v_on)
                 || CASE WHEN r.at_home THEN ' You go to them for it.'
                         WHEN r.is_service THEN ' Tap "Mark complete" once the work is done.'
                         WHEN r.handover_mode = 'porch' THEN ' Leave it out that day and take the ready photo.'
                         ELSE CASE WHEN r.fulfillment = 'shop_delivers' THEN ' You deliver it.'
                                   WHEN r.fulfillment = 'helpr_delivers' AND r.helpr_unfilled_at IS NULL THEN ' A Helpr picks it up from you.'
                                   ELSE ' They pick it up from you.' END
                              || CASE WHEN r.is_ready THEN '' ELSE ' Mark it ready when it''s done, so the buyer knows.' END END END,
          '/shops/dashboard?order=' || r.id::text, r.buyer_id);
      ELSE
        PERFORM public.declutter_notify(s.seller_id, 'payment', 'Orders due ' || v_when,
          format('You have %s orders due %s, %s. Open your shop to see each one, and mark them ready as you finish.',
                 cardinality(s.ids), v_when, v_on),
          '/shops/dashboard', NULL);
      END IF;
      v_sent := v_sent + 1;

      -- "between 9:00 AM and 5:00 PM", for a buyer who comes to the shop.
      SELECT format(' between %s and %s', to_char(min(h.opens_local), 'FMHH12:MI AM'), to_char(max(h.closes_local), 'FMHH12:MI AM')) INTO v_hours
        FROM public.shop_hours h WHERE h.shop_id = s.shop_id AND h.weekday = extract(dow FROM v_day)::int HAVING count(*) > 0;
      FOR r IN
        SELECT o.id, o.buyer_id, o.seller_id, public.shop_order_is_service(o.id) AS is_service, o.handover_mode, o.fulfillment, o.helpr_unfilled_at,
               EXISTS (SELECT 1 FROM public.shop_order_lines l WHERE l.order_id = o.id AND l.at_buyer) AS at_home
          FROM public.shop_orders o
         -- A preorder's date is the day it must be ready BY: its buyer comes once the shop marks it ready, not before.
         WHERE o.id = ANY (s.ids) AND o.buyer_id IS NOT NULL AND o.preorder_item_id IS NULL
      LOOP
        PERFORM public.declutter_notify(r.buyer_id, 'payment', 'Your order is for ' || v_when,
          format('%s: your order of %s is for %s, %s.', public.shop_order_shop_words(r.id), public.shop_order_item_words(r.id), v_when, v_on)
            || CASE WHEN r.at_home THEN ' The shop comes to you.'
                    WHEN r.is_service THEN format(' It''s done at the shop%s. The address is on your order.', COALESCE(v_hours, ''))
                    WHEN r.fulfillment = 'shop_delivers' THEN ' The shop brings it to you.'
                    WHEN r.fulfillment = 'helpr_delivers' AND r.helpr_unfilled_at IS NULL THEN ' A Helpr brings it to you. Follow it on your order.'
                    WHEN r.handover_mode = 'porch' THEN ' The shop leaves it out for you and tells you when it''s there. The address is on your order.'
                    ELSE format(' Pick it up at the shop%s. The address is on your order.', COALESCE(v_hours, '')) END,
          '/shops/orders?order=' || r.id::text, r.seller_id);
        v_sent := v_sent + 1;
      END LOOP;
    EXCEPTION WHEN OTHERS THEN
      PERFORM public.log_cron_defect('shop_ready_day_sweep', s.shop_id::text, SQLERRM);
    END;
  END LOOP;
  RETURN v_sent;
END;
$fn$;
REVOKE ALL ON FUNCTION public.shop_ready_day_sweep(timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.shop_ready_day_sweep(timestamptz) TO service_role;

-- Restated from 20261222200302_sho263_300_364_problem_windows.sql.
CREATE OR REPLACE FUNCTION public.shop_handover_sweep()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  r record;
  a record;
  v_auto integer := 0;
  v_nudged integer := 0;
  v_to_admin integer := 0;
  v_no_show integer := 0;
  v_last_calls integer := 0;
  v_due integer := 0;
  v_test boolean;
  v_last text;
BEGIN
  -- (a) The shop said it is done and the buyer said nothing for 48 hours: the shop is paid. In person: the
  -- "Handed over" tap. Left out: the ready photo, counted from the later of the photo and the ready date's start.
  -- CHANGED (digital, owner 11-08): a download paid 72 hours ago with no problem reported is final and its shop is
  -- paid; a shop's "handed over" tap never shortens those 72 hours. A download has no handover row until it is
  -- finished, so the join is a LEFT JOIN (a made order still needs the shop's tap, which needs the row).
  FOR r IN
    SELECT o.id FROM public.shop_orders o
      LEFT JOIN public.shop_handovers h ON h.order_id = o.id
     WHERE o.status = 'accepted' AND o.captured_at IS NOT NULL
       AND h.problem_at IS NULL AND h.confirmed_at IS NULL AND h.no_show_at IS NULL
       AND ((NOT o.is_digital
             AND ((o.handover_mode = 'in_person' AND h.shop_confirmed_at IS NOT NULL
             AND h.shop_confirmed_at + interval '48 hours' <= now())
         OR (o.handover_mode = 'porch' AND h.ready_photo_path IS NOT NULL
             AND greatest(h.ready_at, (o.ready_date::timestamp AT TIME ZONE 'America/Chicago')) + interval '48 hours' <= now())))
         OR (o.is_digital AND o.captured_at + interval '72 hours' <= now()))
       -- NEW (SHO-251 review, 20261203155644): a Helpr delivery is finished by helpr_task_sweep alone, 24 hours after
       -- the Helpr's drop-off, the way declutter_handover_sweep leaves delivery orders out. The shop's ready photo is
       -- not the buyer having it.
       AND NOT (o.fulfillment = 'helpr_delivers' AND o.helpr_unfilled_at IS NULL)
     ORDER BY o.ready_date, o.id LIMIT 200
  LOOP
    BEGIN
      -- shop_complete_handover re-reads the row under its lock and refuses an open problem.
      IF (public.shop_complete_handover(r.id, 'auto') ->> 'result') = 'handed_over' THEN
        v_auto := v_auto + 1;
      END IF;
    EXCEPTION WHEN OTHERS THEN
      -- One bad order never stops the rest; it is logged and retried next run.
      PERFORM public.log_cron_defect('shop_handover_sweep', r.id::text, SQLERRM);
    END;
  END LOOP;
  -- (b) Nobody has said anything 24 hours after the ready date: the money stays held. Both sides are nudged, then
  -- weekly; at 60 days every admin is told once. No money moves here.
  FOR r IN
    SELECT o.id, o.buyer_id, o.seller_id, o.handover_mode, o.ready_date, o.is_seed, o.fulfillment,
           o.preorder_item_id IS NOT NULL AS is_preorder,
           -- CHANGED (SHO-264): a service is "Mark complete" / "It's done", never "Handed over" / "I got it".
           public.shop_order_is_service(o.id) AS is_service,
           h.ready_at, h.held_nudged_at, h.held_admin_at,
           ((o.ready_date + 1)::timestamp AT TIME ZONE 'America/Chicago') AS held_from
      FROM public.shop_orders o
      LEFT JOIN public.shop_handovers h ON h.order_id = o.id
     WHERE o.status = 'accepted' AND o.captured_at IS NOT NULL
       AND h.problem_at IS NULL AND h.confirmed_at IS NULL AND h.no_show_at IS NULL
       AND ((o.handover_mode = 'in_person' AND h.shop_confirmed_at IS NULL)
         OR (o.handover_mode = 'porch' AND h.ready_photo_path IS NULL))
       -- CHANGED (digital): nobody hands a download over, so nobody is nudged about it.
       AND NOT o.is_digital
       -- CHANGED (SHO-264): a Helpr delivery is the Helpr sweep's (helpr_task_sweep): the shop has no "Handed over"
       -- (helpr_delivers_handover refuses it) and the Helpr is still inside its pickup window, so neither side is told
       -- to tap or report anything here. One that fell back to pickup (helpr_unfilled_at set) is nudged as a pickup.
       AND NOT (o.fulfillment = 'helpr_delivers' AND o.helpr_unfilled_at IS NULL) -- (b) SHO-264
       AND ((o.ready_date + 1)::timestamp AT TIME ZONE 'America/Chicago') + interval '24 hours' <= now()
       AND (h.held_nudged_at IS NULL OR h.held_nudged_at + interval '7 days' <= now()
            OR (h.held_admin_at IS NULL
                AND ((o.ready_date + 1)::timestamp AT TIME ZONE 'America/Chicago') + interval '60 days' <= now()))
       -- Owner rule: test data never reaches a member or admin.
       AND o.is_seed IS NOT TRUE
       AND NOT EXISTS (SELECT 1 FROM public.test_accounts t WHERE t.user_id IN (o.buyer_id, o.seller_id))
       AND NOT EXISTS (SELECT 1 FROM public.profiles pr WHERE pr.user_id IN (o.buyer_id, o.seller_id) AND pr.is_seed)
     ORDER BY o.ready_date, o.id LIMIT 200
  LOOP
    BEGIN
      INSERT INTO public.shop_handovers (order_id) VALUES (r.id) ON CONFLICT (order_id) DO NOTHING;
      IF r.held_admin_at IS NULL AND r.held_from + interval '60 days' <= now() THEN
        -- H5 review note: like Declutter's system problem (20261102084222), the order gets an open problem, so it
        -- sits in admin > Shops orders' problems with the reason, and no tap pays or refunds it until an admin decides.
        UPDATE public.shop_handovers
           SET held_admin_at = now(), held_nudged_at = now(),
               problem_at = COALESCE(problem_at, now()),
               problem_note = COALESCE(problem_note,
                 'Nobody has said anything about this handover for 60 days, so the money is still held. Neither side confirmed it or reported a problem. Decide who gets the money.')
         WHERE order_id = r.id;
        PERFORM public.declutter_notify(r.buyer_id, 'payment', 'Louisiana Helpr is looking at this order',
          'Nobody has confirmed this handover for 60 days. The money stays held until our team decides. To tell our team your side, contact Louisiana Helpr support.',
          '/shops/orders?order=' || r.id::text, r.seller_id);
        PERFORM public.declutter_notify(r.seller_id, 'payment', 'Louisiana Helpr is looking at this order',
          'Nobody has confirmed this handover for 60 days. The money stays held until our team decides. To tell our team your side, contact Louisiana Helpr support.',
          '/shops/dashboard?order=' || r.id::text, r.buyer_id);
        v_test := public.is_test_subject(r.buyer_id) OR public.is_test_subject(r.seller_id);
        IF NOT v_test THEN
          FOR a IN SELECT DISTINCT ur.user_id FROM public.user_roles ur WHERE ur.role = 'admin' LOOP
            PERFORM public.declutter_notify(a.user_id, 'warning', 'Shops order held 60 days',
              'Nobody has confirmed a paid Shops handover for 60 days. The money is held until you decide it: pay the shop or refund the buyer.', '/admin?view=shops');  -- CHANGED (SHO-449)
          END LOOP;
        END IF;
        v_to_admin := v_to_admin + 1;
      ELSE
        UPDATE public.shop_handovers SET held_nudged_at = now() WHERE order_id = r.id;
        -- NEW (SMA-17): the last day the shop has, when the buyer is refunded on the clock: 7 days after a preorder's
        -- ready-by (shop_preorder_sweep), 3 days after a left-out order's ready day (shop_refund_sweep). Else NULL.
        v_last := CASE WHEN r.is_preorder AND r.ready_at IS NULL THEN to_char(r.ready_date + 7, 'FMDay, FMMonth FMDD')
                       WHEN r.handover_mode = 'porch' AND NOT r.is_preorder THEN to_char(r.ready_date + 3, 'FMDay, FMMonth FMDD') END;
        -- CHANGED (SHO-264): each side is told the button it actually has.
        PERFORM public.declutter_notify(r.buyer_id, 'payment', CASE WHEN v_last IS NULL THEN 'Did you get your order?' ELSE 'Your order isn''t ready yet' END,
          CASE WHEN r.is_service
            THEN 'If the work is done, tap "It''s done" on the order in Shops. If not, report it there. Your money stays held until one of you says.'
            WHEN v_last IS NOT NULL
            THEN format('The shop hasn''t marked your order for %s ready. If it still hasn''t by the end of %s, your card is refunded in full. You don''t need to do anything.',
                        to_char(r.ready_date, 'FMMonth FMDD'), v_last)
            ELSE 'If you have it, tap "I got it" on the order in Shops. If not, report it there. Your money stays held until one of you says.' END,
          '/shops/orders?order=' || r.id::text, r.seller_id);
        PERFORM public.declutter_notify(r.seller_id, 'payment', CASE WHEN v_last IS NULL THEN 'Did the buyer get this order?' ELSE 'This order isn''t marked ready' END,
          CASE WHEN r.is_service
            THEN 'If the work is done, tap "Mark complete" on the order. You aren''t paid until one of you says.'
            WHEN r.is_preorder AND v_last IS NOT NULL
            THEN format('This preorder was due by %s. Mark it ready by the end of %s, or the buyer is refunded in full and the card processing cost comes out of your next payout.',
                        to_char(r.ready_date, 'FMMonth FMDD'), v_last)
                 || CASE WHEN r.handover_mode = 'porch' THEN '' ELSE ' If they already have it, tap "Handed over".' END
            WHEN r.handover_mode = 'porch'
            THEN format('Take the ready photo of the order for %s by the end of %s. With no photo, the buyer is refunded in full, the card processing cost comes out of your next payout, and it counts as a Shops strike.',
                        to_char(r.ready_date, 'FMMonth FMDD'), v_last)
            WHEN r.fulfillment = 'shop_delivers'
            THEN 'If it''s delivered, tap "Delivered" on the order. You aren''t paid until one of you says.'
            ELSE 'If they have it, tap "Handed over" on the order. You aren''t paid until one of you says.' END,
          '/shops/dashboard?order=' || r.id::text, r.buyer_id);
        v_nudged := v_nudged + 1;
      END IF;
    EXCEPTION WHEN OTHERS THEN
      PERFORM public.log_cron_defect('shop_handover_sweep', r.id::text, SQLERRM);
    END;
  END LOOP;
  -- (b2) NEW (SMA-17): the last day for a left-out order's ready photo, once, from 8 AM.
  FOR r IN
    SELECT o.id, o.buyer_id, o.seller_id, o.ready_date
      FROM public.shop_orders o
      LEFT JOIN public.shop_handovers h ON h.order_id = o.id
     WHERE o.status = 'accepted' AND o.captured_at IS NOT NULL AND o.handover_mode = 'porch' AND o.preorder_item_id IS NULL
       AND h.ready_photo_path IS NULL AND h.problem_at IS NULL AND h.photo_last_call_at IS NULL
       AND now() >= ((o.ready_date + 3) + time '08:00') AT TIME ZONE 'America/Chicago'
       AND now() < (o.ready_date + 4)::timestamp AT TIME ZONE 'America/Chicago'
     ORDER BY o.id LIMIT 200
  LOOP
    BEGIN
      INSERT INTO public.shop_handovers (order_id, photo_last_call_at) VALUES (r.id, now())
      ON CONFLICT (order_id) DO UPDATE SET photo_last_call_at = now() WHERE public.shop_handovers.photo_last_call_at IS NULL;
      IF NOT FOUND THEN CONTINUE; END IF;
      PERFORM public.declutter_notify(r.seller_id, 'warning', 'Last day for the ready photo',
        format('Take the ready photo of the order for %s today. With no photo by midnight, the buyer is refunded in full, the card processing cost comes out of your next payout, and it counts as a Shops strike.',
               to_char(r.ready_date, 'FMMonth FMDD')),
        '/shops/dashboard?order=' || r.id::text, r.buyer_id);
      v_last_calls := v_last_calls + 1;
    EXCEPTION WHEN OTHERS THEN
      PERFORM public.log_cron_defect('shop_handover_sweep', r.id::text, SQLERRM);
    END;
  END LOOP;
  -- (c) NEW (SHO-300/SHO-364): a no-show the buyer did not answer in 48 hours is final: the shop is paid, the buyer
  -- gets the strike.
  FOR r IN
    SELECT o.id FROM public.shop_orders o
      JOIN public.shop_handovers h ON h.order_id = o.id
     WHERE o.status = 'accepted' AND o.captured_at IS NOT NULL
       AND h.no_show_at + interval '48 hours' <= now()
       AND h.problem_at IS NULL AND h.confirmed_at IS NULL AND h.shop_confirmed_at IS NULL
     ORDER BY h.no_show_at, o.id LIMIT 200
  LOOP
    BEGIN
      PERFORM public.shop_settle_no_show(r.id);
      v_no_show := v_no_show + 1;
    EXCEPTION WHEN OTHERS THEN
      PERFORM public.log_cron_defect('shop_handover_sweep', r.id::text, SQLERRM);
    END;
  END LOOP;
  -- (d) NEW (SMA-19): the evening-before and same-morning reminders. A failure here never undoes the money steps above.
  BEGIN
    v_due := public.shop_ready_day_sweep();
  EXCEPTION WHEN OTHERS THEN
    PERFORM public.log_cron_defect('shop_ready_day_sweep', 'sweep', SQLERRM);
  END;
  RETURN jsonb_build_object('auto_handed_over', v_auto, 'held_nudged', v_nudged, 'held_to_admin', v_to_admin, 'no_show_settled', v_no_show,
                            'photo_last_calls', v_last_calls, 'due_reminders', v_due);
END;
$function$;
REVOKE ALL ON FUNCTION public.shop_handover_sweep() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.shop_handover_sweep() TO service_role;

-- The emails: the evening-before reminder to each side, the two "not ready yet" notices and the last call for a photo.
-- Restated from 20261222200308_sho284_shop_order_deadline_emails.sql, with those titles added.
DROP TRIGGER IF EXISTS trg_email_shop_order_notice ON public.notifications;
CREATE TRIGGER trg_email_shop_order_notice
  AFTER INSERT ON public.notifications
  FOR EACH ROW
  WHEN (NEW.type = 'shops_orders' AND (
        (NEW.title IN ('New order', 'New preorder', 'Payment sent') AND NEW.link LIKE '/shops/dashboard%')
     OR (NEW.title IN ('Order accepted', 'Your order is ready', 'Order refunded', 'Order cancelled by the shop',
                       'Your download is ready', 'Order paid in full')
         AND NEW.link LIKE '/shops/orders%')
     -- SHO-235 (fix/audit-ml-1215-sho-06): the buyer hears by email that the order ended and the hold came off.
     OR (NEW.title IN ('Order declined', 'Order not answered', 'Order could not go through')
         AND NEW.link LIKE '/shops/orders%')
     -- SHO-235 + CHANGED (SHO-306): the shop hears by email that an order it may be making ended or was refunded.
     OR (NEW.title IN ('Order dropped', 'Order withdrawn', 'Order cancelled', 'Order cancelled late', 'No-show recorded',
                       'Order refunded', 'Preorder cancelled')
         AND NEW.link LIKE '/shops/dashboard%')
     -- NEW (SHO-284, owner 2026-12-22 "shop buyers get order emails"): a notice with a deadline on the buyer's money.
     OR (NEW.title IN ('The shop says you have your order', 'The shop says the work is done', 'Did you get your order?',
                       'The shop says you missed your pickup', 'The shop says you missed your delivery',
                       'The shop says you missed your appointment', 'Part of your order refunded')
         AND NEW.link LIKE '/shops/orders%')
     -- NEW (SHO-284): the shop's side of the same things, which hold or change its pay, and the January home-kitchen
     -- pause (SHO-070).
     OR (NEW.title IN ('Pickup problem reported', 'Delivery problem reported', 'Problem reported', 'No-show reported',
                       'Did the buyer get this order?', 'Part of an order refunded', 'An order was refunded',
                       'Confirm your home-kitchen sales')
         AND NEW.link LIKE '/shops/dashboard%')
     -- NEW (SMA-17, SMA-19).
     OR (NEW.title IN ('Your order is for tomorrow', 'Your order isn''t ready yet') AND NEW.link LIKE '/shops/orders%')
     OR (NEW.title IN ('Order due tomorrow', 'Orders due tomorrow', 'This order isn''t marked ready', 'Last day for the ready photo')
         AND NEW.link LIKE '/shops/dashboard%')
     OR (NEW.link LIKE '/shops/orders%'
         AND NEW.title NOT IN ('Missed pickup', 'Missed delivery', 'Missed appointment')
         AND (NEW.message ILIKE '%refund%' OR NEW.message ILIKE '%back to your card%' OR NEW.message ILIKE '%coming back%'))))
  EXECUTE FUNCTION public.email_shop_order_notice();
