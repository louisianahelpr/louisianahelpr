-- Fix queue 1203, packet Q4-46 (Declutter: problems, refunds and returns): DEC-233, DEC-234, DEC-243, DEC-246, DEC-256.
--
-- DEC-233: declutter_my_refunded_cents left out gift-only orders (no payment intent): it required one on the order and
--   matched refund rows on '='. A gift-only order refunded after the handover showed the whole price as spent.
--   Restated from 20261203191951 (newest CREATE).
-- DEC-234: declutter_full_refund_cents took the whole card fee off; the refund declutter_refund_after_handover really
--   sends prorates the fee for a delivery kept and caps it at the card part. Example: $60 total, $16 delivery kept,
--   $2.04 card fee: the screens said $41.96 and $42.50 was sent. It now computes the sent amount, step for step.
--   Restated from 20261026155251 (its only CREATE).
-- DEC-243: declutter_my_refund_todos returned only 'open' (seller) and 'offered' (buyer), so a return waiting on someone
--   was on Selling's "To answer" but not on Home or the badge. 'returning' rows are added, due at the backstop.
--   Restated from 20261102002217 (its only CREATE).
-- DEC-246: declutter_selling_home took the bundle discount off items_cents twice and counted sales refunded after the
--   handover as earned. Restated from 20261209083513 (newest CREATE, FTU-1782 free items are not sales; kept).
-- DEC-256: declutter_report_problem told a buyer about "your sale" and never said the other side can add theirs now.
--   Restated from 20261103222939 (newest CREATE); only the notice's title and words changed.
-- Only the lines marked CHANGED are new; everything else is verbatim.
-- MONEY: display reads only (no amount sent changes; DEC-234 makes the shown amount equal what is already sent).
-- AUTHZ: unchanged; each function's grants are restated as they were. REPLAY-SAFE: CREATE OR REPLACE, same signatures.
-- Proof: src/test/pglite/fixQueueQ446Reads.pglite.mjs (NEW_MIGRATION=skip red). Guard: src/test/fixQueue1203/q4-46.test.tsx.

-- declutter_my_refunded_cents
CREATE OR REPLACE FUNCTION public.declutter_my_refunded_cents(p_order_ids uuid[])
RETURNS TABLE (order_id uuid, refunded_cents integer)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := auth.uid();
BEGIN
  PERFORM public.require_feature('declutter');
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  IF coalesce(cardinality(p_order_ids), 0) > 200 THEN
    RAISE EXCEPTION 'too_many_orders' USING ERRCODE = '22023';
  END IF;
  RETURN QUERY
    SELECT o.id,
           (COALESCE((SELECT sum(r.refund_cents) FROM public.declutter_refunds r
                       WHERE r.order_id = o.id
                         -- CHANGED (DEC-233): a gift-only order's refund row has no payment intent, as the order has none.
                         AND r.stripe_payment_intent_id IS NOT DISTINCT FROM o.stripe_payment_intent_id
                         AND r.status = 'succeeded'
                         AND NOT EXISTS (SELECT 1 FROM public.declutter_hand_refunds h
                                          WHERE h.stripe_refund_id = r.stripe_refund_ref)), 0)
            + COALESCE((SELECT sum(h.amount_cents) FROM public.declutter_hand_refunds h
                         WHERE h.stripe_payment_intent_id = o.stripe_payment_intent_id
                           AND h.failed_at IS NULL), 0)
            + COALESCE((SELECT sum(d.refund_cents) FROM public.declutter_delivery_refunds d
                         WHERE d.order_id = o.id
                           AND d.stripe_payment_intent_id = o.stripe_payment_intent_id
                           AND d.status = 'succeeded'), 0))::integer
      FROM public.declutter_orders o
     WHERE o.id = ANY (p_order_ids)
       AND o.buyer_id = v_uid
       -- CHANGED (DEC-233): a gift-only order (no payment intent) is read here too; the hand-refund and delivery-refund
       -- terms match on '=' and stay card only. An expired order with no payment intent is the DEC-137 branch below.
       AND (o.stripe_payment_intent_id IS NOT NULL OR o.status <> 'expired')
    UNION ALL
    -- DEC-137: a payment recorded after the order had closed (late pay, seller called it off): refunded on the order.
    SELECT o.id, sum(r.refund_cents)::integer
      FROM public.declutter_orders o
      JOIN public.declutter_refunds r ON r.order_id = o.id
     WHERE o.id = ANY (p_order_ids)
       AND o.buyer_id = v_uid
       AND o.status = 'expired'
       AND o.stripe_payment_intent_id IS NULL
       AND r.status IN ('pending', 'succeeded', 'settled_by_hand')
     GROUP BY o.id;
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_my_refunded_cents(uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_my_refunded_cents(uuid[]) TO authenticated, service_role;

-- declutter_full_refund_cents
CREATE OR REPLACE FUNCTION public.declutter_full_refund_cents(p_order_id uuid)
RETURNS integer
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
  -- CHANGED (DEC-234): exactly what declutter_refund_after_handover('refund_request_full') sends. It passes
  -- declutter_card_fee_left(card fee, total, delivery kept) to declutter_record_refund's keep_card_fee arm, which caps
  -- the fee at the card part (none on a gift-only order), shares it with the one-time setup fee when the charge carried
  -- it, and always sends at least 1 cent. The whole card fee on the whole total was taken off before, so the form, the
  -- seller's "Refund in full" and the confirm said less than was sent on Helpr-delivery and gift orders.
  SELECT CASE WHEN y.paid <= 0 THEN 0 ELSE y.paid - least(y.fee, y.paid - 1) END
    FROM (SELECT x.paid,
                 CASE WHEN x.setup > 0 AND x.total > 0 AND x.setup_state IN ('claimed', 'refund_due', 'refunded')
                      THEN round(x.fee0::numeric * x.total / (x.total + x.setup))::integer
                      ELSE x.fee0 END AS fee
            FROM (SELECT w.paid, w.total, w.setup, w.setup_state,
                         CASE WHEN w.paid - w.gift <= 0 THEN 0
                              ELSE least(w.paid - w.gift, greatest(0, COALESCE(w.fee_left, public.declutter_card_fee_estimate(w.paid - w.gift)))) END AS fee0
                    FROM (SELECT o.total_cents - public.declutter_delivery_reserved_cents(o.id) AS paid,
                                 o.total_cents AS total,
                                 COALESCE(o.setup_fee_cents, 0) AS setup,
                                 o.setup_fee_state AS setup_state,
                                 public.declutter_card_fee_left(o.card_fee_cents, o.total_cents, public.declutter_delivery_reserved_cents(o.id)) AS fee_left,
                                 least(greatest(0, o.total_cents - public.declutter_delivery_reserved_cents(o.id)),
                                       greatest(0, COALESCE(public.declutter_order_gift_net_cents(o.id), 0))) AS gift
                            FROM public.declutter_orders o WHERE o.id = p_order_id) w) x) y;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_full_refund_cents(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.declutter_full_refund_cents(uuid) TO service_role;

-- declutter_my_refund_todos
CREATE OR REPLACE FUNCTION public.declutter_my_refund_todos()
 RETURNS TABLE(request_id uuid, order_id uuid, my_side text, status text, due_at timestamp with time zone,
               title text, item_count integer)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  IF NOT public.feature_enabled_for('declutter_refund_requests') THEN
    RETURN;
  END IF;
  RETURN QUERY
  SELECT r.id, o.id,
         CASE WHEN o.seller_id = v_uid THEN 'seller' ELSE 'buyer' END,
         r.status,
         CASE WHEN r.status = 'open' THEN r.answer_by
              -- CHANGED (DEC-243): a return is due at its backstop, when it goes to our team.
              WHEN r.status = 'returning' THEN public.declutter_return_backstop_at(r)
              ELSE r.offer_answer_by END,
         (SELECT COALESCE(i.title, c.item_title, 'An item')
            FROM public.declutter_cart_items c
            LEFT JOIN public.declutter_items i ON i.id = c.item_id
           WHERE c.order_id = o.id
           ORDER BY c.created_at, c.id
           LIMIT 1),
         (SELECT count(*)::integer FROM public.declutter_cart_items c WHERE c.order_id = o.id)
    FROM public.declutter_refund_requests r
    JOIN public.declutter_orders o ON o.id = r.order_id
   WHERE (r.status = 'open' AND o.seller_id = v_uid AND r.answer_by > now())
      OR (r.status = 'offered' AND o.buyer_id = v_uid AND r.offer_answer_by > now())
      -- CHANGED (DEC-243): an item coming back waits on someone. The seller: the buyer dropped it off and the seller
      -- hasn't tapped I got it back, or it is the seller's to collect within 12 hours. The buyer: a drop-off with no
      -- photo yet, or a collect with no address yet. Selling's "To answer" (refundAwaitsSeller) reads the same rule.
      OR (r.status = 'returning' AND r.returned_at IS NULL AND public.declutter_return_backstop_at(r) > now()
          AND ((o.seller_id = v_uid
                AND ((r.return_way = 'drop_off' AND r.return_dropped_off_at IS NOT NULL)
                  OR (r.return_way = 'collect' AND r.return_address IS NOT NULL AND r.return_at <= now() + interval '12 hours')))
            OR (o.buyer_id = v_uid
                AND ((r.return_way = 'drop_off' AND r.return_dropped_off_at IS NULL)
                  OR (r.return_way = 'collect' AND r.return_address IS NULL)))))
   ORDER BY 5
   LIMIT 50;
END;
$function$;
REVOKE ALL ON FUNCTION public.declutter_my_refund_todos() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_my_refund_todos() TO authenticated, service_role;

-- declutter_selling_home
CREATE OR REPLACE FUNCTION public.declutter_selling_home()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_now timestamptz := now();
  v_week jsonb;
  v_last jsonb;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;

  -- CHANGED (DEC-246): items_cents is already the bundle-discounted total (checkout sums the discounted line prices;
  -- bundle_discount_cents is kept for the record), so it is no longer taken off twice. A refund after the handover
  -- leaves the order 'handed_over'; what it took back is the payout's refunded_cents (declutter_rebook_payout), so it
  -- comes off the earnings, and a sale refunded in full (items and all) is no longer counted as a sale.
  SELECT jsonb_build_object(
           'sales', count(*) FILTER (WHERE o.paid_at > v_now - interval '7 days' AND NOT o.refunded_whole),
           'earnings_cents', COALESCE(sum(o.earned) FILTER (WHERE o.paid_at > v_now - interval '7 days'), 0)),
         jsonb_build_object(
           'sales', count(*) FILTER (WHERE o.paid_at <= v_now - interval '7 days' AND NOT o.refunded_whole),
           'earnings_cents', COALESCE(sum(o.earned) FILTER (WHERE o.paid_at <= v_now - interval '7 days'), 0))
    INTO v_week, v_last
    FROM (SELECT o2.paid_at,
                 greatest(0, o2.items_cents - least(COALESCE(p.refunded_cents, 0), o2.items_cents)) AS earned,
                 COALESCE(p.refunded_cents, 0) > 0 AND COALESCE(p.refunded_cents, 0) >= o2.items_cents AS refunded_whole
            FROM public.declutter_orders o2
            LEFT JOIN public.declutter_payouts p ON p.order_id = o2.id
           WHERE o2.seller_id = v_uid
             AND o2.status IN ('paid', 'handed_over')
             AND o2.paid_at > v_now - interval '14 days'
             -- CHANGED 20261209083513 (FTU-1782): a free item handed over is a giveaway, not a sale.
             AND o2.items_cents > 0) o;

  v_week := v_week || (
    SELECT jsonb_build_object(
             -- CHANGED 20261120121830: both columns are uuid (was viewer_id::text vs a uuid device_id, 42804).
             'views', count(DISTINCT (v.item_id, COALESCE(v.viewer_id, v.device_id))) FILTER (WHERE v.created_at > v_now - interval '7 days'))
      FROM public.declutter_item_views v
      JOIN public.declutter_items i ON i.id = v.item_id
     WHERE i.seller_id = v_uid
       AND v.created_at > v_now - interval '14 days');
  v_last := v_last || (
    SELECT jsonb_build_object(
             -- CHANGED 20261120121830: both columns are uuid (was viewer_id::text vs a uuid device_id, 42804).
             'views', count(DISTINCT (v.item_id, COALESCE(v.viewer_id, v.device_id))) FILTER (WHERE v.created_at <= v_now - interval '7 days'))
      FROM public.declutter_item_views v
      JOIN public.declutter_items i ON i.id = v.item_id
     WHERE i.seller_id = v_uid
       AND v.created_at > v_now - interval '14 days');

  v_week := v_week || (
    SELECT jsonb_build_object('saves', count(*) FILTER (WHERE w.created_at > v_now - interval '7 days'))
      FROM public.declutter_watchlist w
      JOIN public.declutter_items i ON i.id = w.item_id
     WHERE i.seller_id = v_uid AND w.user_id <> v_uid AND w.created_at > v_now - interval '14 days');
  v_last := v_last || (
    SELECT jsonb_build_object('saves', count(*) FILTER (WHERE w.created_at <= v_now - interval '7 days'))
      FROM public.declutter_watchlist w
      JOIN public.declutter_items i ON i.id = w.item_id
     WHERE i.seller_id = v_uid AND w.user_id <> v_uid AND w.created_at > v_now - interval '14 days');

  RETURN jsonb_build_object(
    'week', v_week,
    'last_week', v_last,
    'todo', jsonb_build_object(
      'to_relist', (SELECT count(*) FROM public.declutter_items i WHERE i.seller_id = v_uid AND i.status = 'paused'),
      'price_drops', (
        SELECT count(*)
          FROM public.declutter_items i
          JOIN public.declutter_item_private p ON p.item_id = i.id
         WHERE i.seller_id = v_uid
           AND i.status = 'live'
           AND i.current_price_cents > 0
           AND i.live_at IS NOT NULL
           AND i.live_at + interval '14 days' <= v_now
           AND NOT (i.sale_mode = 'offers' AND i.drop_pct > 0 AND NOT COALESCE(p.drops_stopped, false))),
      'savers_to_offer', (
        SELECT count(*)
          FROM public.declutter_items i
         WHERE i.seller_id = v_uid
           AND i.status = 'live'
           AND i.current_price_cents >= 200
           AND EXISTS (SELECT 1 FROM public.declutter_watchlist w WHERE w.item_id = i.id AND w.user_id <> v_uid)
           AND NOT EXISTS (SELECT 1 FROM public.declutter_saver_offer_sends s
                            WHERE s.item_id = i.id AND s.created_at > v_now - interval '24 hours'))),
    -- CHANGED 20261209083513 (FTU-1782): "items for sale, worth $X if they sell" counts priced listings only, so a
    -- free giveaway never reads as "1 item for sale, worth $0 if it sells".
    'live_count', (SELECT count(*) FROM public.declutter_items i WHERE i.seller_id = v_uid AND i.status = 'live'
                     AND i.current_price_cents > 0),
    'live_value_cents', (SELECT COALESCE(sum(i.current_price_cents), 0) FROM public.declutter_items i
                          WHERE i.seller_id = v_uid AND i.status = 'live' AND i.current_price_cents > 0));
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_selling_home() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_selling_home() TO authenticated, service_role;
COMMENT ON FUNCTION public.declutter_selling_home() IS
  'Declutter top 5 #2 (owner 11-19): the caller''s own Selling home: to-do counts and the last 7 days vs the 7 before.';

-- declutter_report_problem
CREATE OR REPLACE FUNCTION public.declutter_report_problem(p_order_id uuid, p_reason text, p_note text, p_photo_paths text[])
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  o public.declutter_orders;
  v_side text;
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
  IF o.status = 'handed_over' THEN
    -- 141d: the BUYER may still report a problem in the 24 hours after the handover (owner 2026-10-22 #2),
    -- while a refund request waits, and for 24 hours after the seller says no (#3). The payout waits.
    PERFORM 1 FROM public.declutter_payouts p WHERE p.order_id = o.id FOR UPDATE;
    IF v_side <> 'buyer' OR NOT public.declutter_problem_window_open(o.id) THEN
      RAISE EXCEPTION 'sale_final' USING ERRCODE = '55000', HINT = 'The time to report a problem is over, so this sale is final.';
    END IF;
  ELSIF o.status <> 'paid' THEN
    RAISE EXCEPTION 'order_not_paid' USING ERRCODE = '55000';
  END IF;
  -- D2-3 (audit 1b #3): a second report on a sale with an open problem was answered with the first report's id and
  -- its reason, note and photos were thrown away. Now: the same report sent again (a double tap) still answers the
  -- open problem's id; anything else is refused with words that say where to add it (declutter_problem_add_side for
  -- the other side; the reporter's own report is already with Louisiana Helpr).
  SELECT p.id INTO v_id FROM public.declutter_problems p WHERE p.order_id = o.id AND p.status = 'open';
  IF FOUND THEN
    IF EXISTS (SELECT 1 FROM public.declutter_problems p
                WHERE p.id = v_id AND p.reporter_id = v_uid AND p.reason = p_reason AND p.note = btrim(p_note)) THEN
      RETURN v_id;
    END IF;
    IF EXISTS (SELECT 1 FROM public.declutter_problems p WHERE p.id = v_id AND p.reporter_id = v_uid) THEN
      RAISE EXCEPTION 'problem_already_reported' USING ERRCODE = '55000',
        HINT = 'You already reported a problem on this sale. Louisiana Helpr is looking at it and will tell you both what it decides.';
    END IF;
    RAISE EXCEPTION 'problem_already_open' USING ERRCODE = '55000',
      HINT = 'A problem is already open on this sale. Add your side to it, with photos, and Louisiana Helpr reads both.';
  END IF;
  -- B100 (20261030134109): a member who took back their report on this sale cannot report it again.
  IF EXISTS (SELECT 1 FROM public.declutter_problems p
              WHERE p.order_id = o.id AND p.reporter_id = v_uid AND p.status = 'withdrawn') THEN
    RAISE EXCEPTION 'problem_taken_back' USING ERRCODE = '55000',
      HINT = 'You took back your report on this sale, so it can''t be reported again.';
  END IF;
  IF p_reason IS NULL OR p_reason NOT IN ('not_as_described', 'damaged', 'not_received', 'no_show', 'safety', 'other') THEN
    RAISE EXCEPTION 'invalid_reason' USING ERRCODE = '22023';
  END IF;
  IF p_note IS NULL OR char_length(btrim(p_note)) NOT BETWEEN 1 AND 1000 THEN
    RAISE EXCEPTION 'note_required' USING ERRCODE = '22023', HINT = 'Tell us what happened (up to 1,000 characters).';
  END IF;
  IF cardinality(COALESCE(p_photo_paths, '{}')) > 6 THEN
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
  INSERT INTO public.declutter_problems (order_id, reporter_id, reporter_side, reason, note, photo_paths)
  VALUES (o.id, v_uid, v_side, p_reason, btrim(p_note), COALESCE(p_photo_paths, '{}'))
  RETURNING id INTO v_id;
  -- 141d: a refund request still waiting (or one the seller said no to) now goes to the admin with this report.
  UPDATE public.declutter_refund_requests SET status = 'to_admin', problem_id = v_id
   WHERE order_id = o.id AND status IN ('open', 'offered', 'returning', 'declined');
  PERFORM public.declutter_notify(CASE WHEN v_side = 'buyer' THEN o.seller_id ELSE o.buyer_id END, 'warning',
    -- CHANGED (DEC-256): the buyer is told about their purchase, not "your sale", and the notice says they can add
    -- their side now (the order's "Add your side") and when we usually decide (decide_by, 48 h).
    CASE WHEN v_side = 'buyer' THEN 'A problem was reported on your sale' ELSE 'A problem was reported on your purchase' END,
    -- BUY-30: the notice names the item and opens the recipient's own tab (the retired ?view= links went).
    format('The %s reported a problem with %s. Add your side, with photos, from your order so we can read both. The money stays held until we decide, usually within 2 days.',
           v_side, public.declutter_order_items_named(o.id)),
    '/declutter?tab=' || CASE WHEN v_side = 'buyer' THEN 'selling' ELSE 'buying' END, v_uid);
  FOR a IN SELECT DISTINCT ur.user_id FROM public.user_roles ur WHERE ur.role = 'admin' LOOP
    PERFORM public.declutter_notify(a.user_id, 'warning', 'Declutter problem reported',
      'A buyer or seller reported a problem on a paid sale. The money is held until you decide it.', '/admin');
  END LOOP;
  RETURN v_id;
END;
$function$;
REVOKE ALL ON FUNCTION public.declutter_report_problem(uuid, text, text, text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_report_problem(uuid, text, text, text[]) TO authenticated, service_role;
