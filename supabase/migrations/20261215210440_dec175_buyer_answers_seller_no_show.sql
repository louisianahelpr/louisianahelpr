-- DEC-175 (deep audit 12-03, Declutter; owner 2026-12-15 Q14 "A": "Give the buyer the same 24 hours to answer. No
-- answer: it closes as today. If they answer, the team decides and the money stays held.")
--
-- The seller's second "They didn't show" called declutter_close_paid_order('buyer_no_show') at once: the sale cancelled,
-- a buyer strike, the item back on sale, with no proof and no way for the buyer to say "I was there". A buyer's report
-- against the seller already gives the seller 24 hours to answer (owner 10-30). Now the buyer gets the same:
--
--   declutter_report_no_show (restated from 20261210231722): the seller's second report sets
--     declutter_handovers.buyer_no_show_reported_at / buyer_no_show_answer_by (+24 h) and tells the buyer. Sent again it
--     answers the same. The buyer can't report the seller back while it runs (buyer_no_show_reported). The first miss
--     (rebook once) is unchanged.
--   declutter_answer_buyer_no_show (new): the buyer's answer, with up to 3 photos, opens a problem for Louisiana Helpr
--     (the seller's report, the buyer's words as the other side), so the money stays held and nothing closes until an
--     admin decides (declutter_admin_decide_problem: fault buyer closes it as before, fault seller refunds with no buyer
--     strike).
--   declutter_handover_sweep (restated from 20261213071506): (g) closes an unanswered one after the 24 hours exactly as
--     the one tap did; the auto-pay (a) and the held nudges (f) wait while it runs.
--   declutter_withdraw_problem (restated from 20261211210100): a seller taking back a problem ends that clock too, as
--     the buyer's taking back ends theirs (T9).
--   declutter_my_handover (restated from 20261210231722): returns the two new times for the order cards.
--
-- No fee, refund amount or strike rule changes: an unanswered report closes through the same call with the same words.
-- Proof: src/test/pglite/dec175BuyerAnswersSellerNoShow.pglite.mjs. Guard: src/test/dec175BuyerAnswersSellerNoShow.test.ts.

ALTER TABLE public.declutter_handovers
  ADD COLUMN IF NOT EXISTS buyer_no_show_reported_at timestamptz,
  ADD COLUMN IF NOT EXISTS buyer_no_show_answer_by timestamptz;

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

CREATE OR REPLACE FUNCTION public.declutter_answer_buyer_no_show(p_order_id uuid, p_note text, p_photo_paths text[] DEFAULT '{}'::text[])
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  o public.declutter_orders;
  h public.declutter_handovers;
  v_side text;
  v_open public.declutter_problems;
  v_id uuid;
  v_path text;
  a record;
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
  IF v_side <> 'buyer' THEN
    RAISE EXCEPTION 'wrong_side' USING ERRCODE = '42501';
  END IF;
  IF o.status <> 'paid' THEN
    RAISE EXCEPTION 'order_not_paid' USING ERRCODE = '55000';
  END IF;
  SELECT * INTO h FROM public.declutter_handovers WHERE order_id = o.id;
  IF h.buyer_no_show_reported_at IS NULL THEN
    RAISE EXCEPTION 'no_show_not_reported' USING ERRCODE = '55000';
  END IF;
  IF now() >= h.buyer_no_show_answer_by THEN
    RAISE EXCEPTION 'no_show_answer_late' USING ERRCODE = '55000',
      HINT = 'The 24 hours to answer are over.';
  END IF;
  IF p_note IS NULL OR char_length(btrim(p_note)) NOT BETWEEN 1 AND 1000 THEN
    RAISE EXCEPTION 'note_required' USING ERRCODE = '22023', HINT = 'Tell us what happened (up to 1,000 characters).';
  END IF;
  IF cardinality(COALESCE(p_photo_paths, '{}')) > 3 THEN
    RAISE EXCEPTION 'too_many_photos' USING ERRCODE = '22023';
  END IF;
  FOREACH v_path IN ARRAY COALESCE(p_photo_paths, '{}') LOOP
    IF v_path IS NULL
       OR split_part(v_path, '/', 1) IS DISTINCT FROM v_uid::text
       OR split_part(v_path, '/', 2) IS DISTINCT FROM 'declutter'
       OR split_part(v_path, '/', 3) IS DISTINCT FROM 'problem'
       OR split_part(v_path, '/', 4) IS DISTINCT FROM o.id::text
       OR split_part(v_path, '/', 5) = ''
       OR split_part(v_path, '/', 6) <> ''
       OR NOT EXISTS (SELECT 1 FROM storage.objects so WHERE so.bucket_id = 'declutter-handover' AND so.name = v_path) THEN
      RAISE EXCEPTION 'photo_not_uploaded' USING ERRCODE = '22023';
    END IF;
  END LOOP;
  SELECT p.* INTO v_open FROM public.declutter_problems p WHERE p.order_id = o.id AND p.status = 'open';
  IF FOUND THEN
    -- The same answer sent again (a double tap) answers the same.
    IF v_open.reporter_side = 'seller' AND v_open.other_side_note = btrim(p_note) THEN
      RETURN v_open.id;
    END IF;
    -- The seller's other open problem on this sale: this answer is the buyer's side of it, never refused into a dead end.
    IF v_open.reporter_side = 'seller' AND v_open.other_side_note IS NULL THEN
      UPDATE public.declutter_problems
         SET other_side_note = btrim(p_note), other_side_photo_paths = COALESCE(p_photo_paths, '{}'), other_side_at = now()
       WHERE id = v_open.id;
      v_id := v_open.id;
    ELSE
      RAISE EXCEPTION 'problem_already_open' USING ERRCODE = '55000',
        HINT = 'A problem is already open on this sale. Add your side to it, with photos, and Louisiana Helpr reads both.';
    END IF;
  ELSE
    -- The report is the seller's; the buyer is answering it. The problem names the seller as its reporter and carries
    -- the buyer's words as the other side (declutter_answer_no_show's rule, the other way round).
    INSERT INTO public.declutter_problems (order_id, reporter_id, reporter_side, reason, note, photo_paths,
                                           other_side_note, other_side_photo_paths, other_side_at)
    VALUES (o.id, o.seller_id, 'seller', 'no_show', 'The buyer didn''t come at the pickup time again.',
            '{}', btrim(p_note), COALESCE(p_photo_paths, '{}'), now())
    RETURNING id INTO v_id;
  END IF;
  PERFORM public.declutter_notify(o.seller_id, 'declutter_refunds', 'The buyer answered your report',
    format('About %s. Louisiana Helpr looks at both sides and tells you what it decides. The money stays held until then.',
           public.declutter_order_items_named(o.id)),
    '/declutter?tab=selling', v_uid);
  -- Owner rule: test data never reaches an admin.
  IF NOT (o.is_seed OR public.is_test_subject(o.buyer_id) OR public.is_test_subject(o.seller_id)) THEN
    FOR a IN SELECT DISTINCT ur.user_id FROM public.user_roles ur WHERE ur.role = 'admin' LOOP
      PERFORM public.declutter_notify(a.user_id, 'warning', 'Declutter problem reported',
        'A seller said the buyer missed a pickup again, and the buyer answered. The money is held until you decide it.', '/admin?view=declutter');
    END LOOP;
  END IF;
  RETURN v_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.declutter_answer_buyer_no_show(uuid, text, text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_answer_buyer_no_show(uuid, text, text[]) TO authenticated, service_role;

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
                'Nobody has said anything about this handover for 60 days, so the money is still held. Neither side confirmed it or reported a problem. Decide who gets the money.',
                '{}');
        PERFORM public.declutter_notify(o.buyer_id, 'declutter_refunds', 'Louisiana Helpr is looking at this order',
          'Nobody has confirmed this handover for 60 days. The money stays held until our team decides. You can add your side on the order.',
          '/declutter?tab=buying', o.seller_id);
        PERFORM public.declutter_notify(o.seller_id, 'declutter_refunds', 'Louisiana Helpr is looking at this order',
          'Nobody has confirmed this handover for 60 days. The money stays held until our team decides. You can add your side on the order.',
          '/declutter?tab=selling', o.buyer_id);
        -- A cron has no caller for the gate to read, so test data is skipped here too (20261030150104's rule).
        IF NOT (o.is_seed OR public.is_test_subject(o.buyer_id) OR public.is_test_subject(o.seller_id)) THEN
          FOR a IN SELECT DISTINCT ur.user_id FROM public.user_roles ur WHERE ur.role = 'admin' LOOP
            PERFORM public.declutter_notify(a.user_id, 'warning', 'Declutter sale held 60 days',
              'Nobody has confirmed a paid handover for 60 days. The money is held until you decide it.', '/admin?view=declutter');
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
            'If you have it, tap "I got it" in Buying. If not, report it there.'
              || CASE WHEN o.paid_with = 'free' THEN '' ELSE ' Your money stays held until one of you says.' END
              || CASE WHEN v_closed THEN ' The pickup address has closed, so ask the seller in your messages.' ELSE '' END,
            '/declutter?tab=buying', o.seller_id);
        END IF;
        IF NOT EXISTS (SELECT 1 FROM public.notification_preferences np WHERE np.user_id = o.seller_id AND np.declutter_pickups IS FALSE) THEN
          PERFORM public.declutter_pickup_remind(o.seller_id,
            CASE WHEN v_delivery THEN 'Did you make this delivery?' ELSE 'Did the buyer get this item?' END,
            CASE WHEN v_delivery THEN 'If you delivered it, mark it delivered in Selling.'
                 WHEN r.handover = 'porch' THEN 'If it''s out, post the porch photo in Selling.'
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

CREATE OR REPLACE FUNCTION public.declutter_withdraw_problem(p_problem_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_order uuid;
  o public.declutter_orders;
  p public.declutter_problems;
  v_side text;
  v_withdrawn integer := 0;
  a record;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  SELECT x.order_id INTO v_order FROM public.declutter_problems x WHERE x.id = p_problem_id;
  IF v_order IS NULL THEN
    RAISE EXCEPTION 'problem_not_found' USING ERRCODE = 'PT404';
  END IF;
  -- Lock order: the order first, then the problem, as the decision does.
  o := public.declutter_lock_order(v_order);
  v_side := public.declutter_order_side(o.buyer_id, o.seller_id, v_uid);
  SELECT * INTO p FROM public.declutter_problems WHERE id = p_problem_id FOR UPDATE;
  -- Only the member who reported it, still that side of the sale; anyone else is not told it exists.
  IF v_side IS NULL OR v_side NOT IN ('buyer', 'seller')
     OR p.reporter_id IS DISTINCT FROM v_uid OR p.reporter_side IS DISTINCT FROM v_side THEN
    RAISE EXCEPTION 'problem_not_found' USING ERRCODE = 'PT404';
  END IF;
  IF p.status = 'withdrawn' THEN
    RETURN jsonb_build_object('result', 'already', 'problem_id', p.id);
  END IF;
  IF p.status <> 'open' THEN
    RAISE EXCEPTION 'problem_already_decided' USING ERRCODE = '55000';
  END IF;
  -- A refund request that went to Louisiana Helpr with this report.
  IF EXISTS (SELECT 1 FROM public.declutter_refund_requests r
              WHERE r.problem_id = p.id AND r.status = 'to_admin' AND r.return_agreed_at IS NOT NULL) THEN
    RAISE EXCEPTION 'problem_has_return' USING ERRCODE = '55000',
      HINT = 'A return was agreed on this sale, so our team decides it.';
  END IF;
  IF v_side = 'seller' AND EXISTS (SELECT 1 FROM public.declutter_refund_requests r
                                    WHERE r.problem_id = p.id AND r.status = 'to_admin') THEN
    RAISE EXCEPTION 'problem_has_refund_request' USING ERRCODE = '55000',
      HINT = 'The buyer''s refund request went to Louisiana Helpr with your report, so it stays with them.';
  END IF;
  UPDATE public.declutter_refund_requests SET status = 'withdrawn'
   WHERE problem_id = p.id AND status = 'to_admin' AND v_side = 'buyer';
  GET DIAGNOSTICS v_withdrawn = ROW_COUNT;
  UPDATE public.declutter_problems SET status = 'withdrawn', withdrawn_at = now() WHERE id = p.id;
  -- CHANGED (T9, review of 7496d29c8b #1): whatever problem the buyer takes back, the no-show clock ends with it: the seller
  -- may have answered on it. Left set, the sweep would read the passed 24 hours as no answer and refund, with a strike, a
  -- seller who did answer, and the buyer could force that past Louisiana Helpr. The seller taking back their OWN response
  -- doesn't touch the buyer's report: the clock runs on.
  IF v_side = 'buyer' THEN
    UPDATE public.declutter_handovers SET no_show_reported_at = NULL, no_show_answer_by = NULL WHERE order_id = o.id;
  END IF;
  -- CHANGED (DEC-175): the same for the seller's "the buyer missed it again": whatever problem the seller takes back
  -- (the buyer may have answered on it), that 24-hour clock ends with it, so the sweep never strikes a buyer who answered.
  IF v_side = 'seller' THEN
    UPDATE public.declutter_handovers SET buyer_no_show_reported_at = NULL, buyer_no_show_answer_by = NULL WHERE order_id = o.id;
  END IF;
  PERFORM public.declutter_notify(CASE WHEN v_side = 'buyer' THEN o.seller_id ELSE o.buyer_id END, 'declutter_refunds',
    'Problem report taken back',
    format('The %s took back their problem report on %s. Nothing is held for it any more.',
           v_side, public.declutter_order_items_named(o.id)),
    -- CHANGED (LEAD-TAKENBACK-LINK): the tab address, not the old ?view= one.
    '/declutter?tab=' || CASE WHEN v_side = 'buyer' THEN 'selling' ELSE 'buying' END, v_uid);
  FOR a IN SELECT DISTINCT ur.user_id FROM public.user_roles ur WHERE ur.role = 'admin' LOOP
    PERFORM public.declutter_notify(a.user_id, 'info', 'Declutter problem taken back',
      'A member took back a Declutter problem they reported. It has left the problems queue.', '/admin?view=declutter');
  END LOOP;
  RETURN jsonb_build_object('result', 'withdrawn', 'problem_id', p.id, 'refund_requests_withdrawn', v_withdrawn);
END;
$function$;
REVOKE ALL ON FUNCTION public.declutter_withdraw_problem(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_withdraw_problem(uuid) TO authenticated, service_role;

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
    -- CHANGED (DEC-175): the seller's "missed it again" and the buyer's 24 hours to answer it.
    'buyer_no_show_reported_at', h.buyer_no_show_reported_at, 'buyer_no_show_answer_by', h.buyer_no_show_answer_by,
    -- CHANGED (Q4-95 DEC-173): the buyer of a paid order hears that the seller can't sell right now (banned, paused,
    -- 3 strikes: declutter_seller_out), so the card can say the order ends with their money back and no strike. One
    -- yes/no, never why; the seller's own read is always false.
    'seller_out', v_side = 'buyer' AND o.status = 'paid' AND public.declutter_seller_out(o.seller_id));
END;
$function$;
REVOKE ALL ON FUNCTION public.declutter_my_handover(p_order_id uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_my_handover(p_order_id uuid) TO authenticated, service_role;
