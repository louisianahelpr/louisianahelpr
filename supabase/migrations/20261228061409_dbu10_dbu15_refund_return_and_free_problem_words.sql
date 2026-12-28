-- DBU-10: while a refund our team decided waits for the item to come back, the order said "<seller> agreed to refund you" and
-- that we decide at the deadline, though we had decided and the refund goes out by itself then. The refund view now says it
-- was our decision, and the amount that will really be sent (a decision against the buyer keeps the service fee).
-- DBU-15: a problem reported on a free item or a trade told the other side "The money stays held until we decide". No money
-- changed hands, so that sentence is left out there, in every notice about a problem that had it.
-- Words and one read only: no refund, fee or payout is figured differently. Restated from the newest definitions:
--   20261103061500_homes_declutter_helpr_reads_not_found_is_404.sql, 20261211210100_q5_16_declutter_admin_links_free_count_late_pay_notice.sql,
--   20261211210100_q5_16_declutter_admin_links_free_count_late_pay_notice.sql, 20261215210440_dec175_buyer_answers_seller_no_show.sql,
--   20261207102543_declutter_admin_sales_waiting_on_a_check.sql, 20261213071933_dec572_declutter_admin_stop_sale.sql. Safe to apply again.
-- PGlite: node src/test/pglite/dbu10Dbu15RefundAndFreeWords.pglite.mjs
CREATE OR REPLACE FUNCTION public.declutter_refund_request_view(p_order_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  o public.declutter_orders;
  r public.declutter_refund_requests;
  v_side text;
  v_refund public.declutter_refunds;
  v_show_address boolean;
  v_drop_address text;
BEGIN
  PERFORM public.require_feature('declutter_refund_requests');
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO o FROM public.declutter_orders WHERE id = p_order_id;
  v_side := public.declutter_order_side(o.buyer_id, o.seller_id, v_uid);
  IF o.id IS NULL OR v_side IS NULL THEN
    RAISE EXCEPTION 'item_not_found' USING ERRCODE = 'PT404';
  END IF;
  SELECT * INTO r FROM public.declutter_refund_requests WHERE order_id = o.id;
  IF r.refund_id IS NOT NULL THEN
    SELECT * INTO v_refund FROM public.declutter_refunds WHERE id = r.refund_id;
  END IF;
  v_show_address := COALESCE(r.status = 'returning' AND r.return_way = 'collect', false);
  -- CHANGED (BUY-23, owner 10-30): only while a drop-off is open, and only where the seller offered pickup: the same
  -- points the drop-off photo is measured from (declutter_return_dropped_off).
  IF r.status = 'returning' AND r.return_way = 'drop_off' AND o.handover IN ('pickup_home', 'porch') THEN
    SELECT string_agg(DISTINCT pt.address, '; ') INTO v_drop_address FROM public.declutter_order_pickup_points(o.id) pt;
  END IF;
  RETURN jsonb_build_object(
    'order_id', o.id,
    'side', v_side,
    'handed_over', o.status = 'handed_over',
    'window_ends_at', CASE WHEN o.status = 'handed_over' THEN o.handed_over_at + interval '24 hours' END,
    'can_ask', COALESCE(v_side = 'buyer' AND o.status = 'handed_over' AND r.id IS NULL
               AND now() < o.handed_over_at + interval '24 hours'
               AND NOT public.declutter_sale_decided(o.id) AND public.declutter_payout_unsent(o.id)
               AND NOT EXISTS (SELECT 1 FROM public.declutter_problems x WHERE x.order_id = o.id AND x.status = 'open'), false),
    'can_report', COALESCE(v_side = 'buyer' AND public.declutter_problem_window_open(o.id)
                  AND NOT EXISTS (SELECT 1 FROM public.declutter_problems x WHERE x.order_id = o.id AND x.status = 'open'), false),
    'items_cents', o.items_cents,
    'full_refund_cents', public.declutter_full_refund_cents(o.id),
    -- BUY-25: never got it, the seller refunds in full: everything back, less a delivery a Helpr already made.
    'never_got_it_refund_cents', o.total_cents - public.declutter_delivery_reserved_cents(o.id),
    'delivery_kept_cents', public.declutter_delivery_reserved_cents(o.id),
    'can_drop_off', o.handover IN ('pickup_home', 'porch'),
    'request', CASE WHEN r.id IS NULL THEN NULL ELSE jsonb_build_object(
      'id', r.id, 'status', r.status, 'reason', r.reason, 'note', r.note, 'answer_by', r.answer_by,
      -- D2-3: the buyer's photos (both sides read them through declutter-handover's read rule: the two parties and admins).
      'photo_paths', COALESCE(r.photo_paths, '{}'),
      'offer_cents', r.offer_cents, 'offer_answer_by', r.offer_answer_by, 'declined_at', r.declined_at,
      'return_by', r.return_by, 'returned_at', r.returned_at,
      'report_until', CASE WHEN r.status = 'declined' THEN greatest(r.declined_at, o.handed_over_at) + interval '24 hours' END,
      'refund_cents', v_refund.refund_cents, 'refund_status', v_refund.status, 'created_at', r.created_at,
      -- D2-5: the request ended with Louisiana Helpr's decision (not the seller's answer), so the panel says so.
      -- CHANGED (DBU-10): and while the item goes back: our team decided it, the seller did not agree to it.
      'admin_decided', (r.status = 'returning' AND r.admin_refund_reason IS NOT NULL)
                       OR r.status IN ('agreed', 'declined')
                       AND EXISTS (SELECT 1 FROM public.declutter_problems x WHERE x.id = r.problem_id AND x.status = 'decided'),
      -- CHANGED (DBU-10): what the buyer gets once the item is back. A decision against the buyer keeps the service fee
      -- (declutter_record_refund's keep_buyer_fee, over what declutter_refund_after_handover passes it); any other
      -- return sends declutter_full_refund_cents.
      'return_refund_cents', CASE WHEN r.status <> 'returning' THEN NULL
                                  WHEN r.admin_refund_reason = 'admin_buyer_fault'
                                    THEN o.total_cents - public.declutter_delivery_reserved_cents(o.id)
                                         - COALESCE(public.declutter_shipping_reserved_cents(o.id), 0) - o.premium_cents
                                  ELSE public.declutter_full_refund_cents(o.id) END,
      'return_keeps_fee', COALESCE(r.status = 'returning' AND r.admin_refund_reason = 'admin_buyer_fault', false),
      'return_keeps_delivery', COALESCE(r.status = 'returning'
        AND public.declutter_delivery_reserved_cents(o.id) + COALESCE(public.declutter_shipping_reserved_cents(o.id), 0) > 0, false),
      'return_way', r.return_way, 'return_day', r.return_day, 'return_at', r.return_at,
      'return_dropped_off_at', r.return_dropped_off_at,
      'return_deadline', CASE WHEN r.status = 'returning' THEN public.declutter_return_backstop_at(r) END,
      'return_address', CASE WHEN v_show_address THEN r.return_address END,
      'return_lat', CASE WHEN v_show_address THEN r.return_lat END,
      'return_lng', CASE WHEN v_show_address THEN r.return_lng END,
      'drop_off_address', v_drop_address,
      -- CHANGED (A3-74): the seller's side (both parties read it; the photos through declutter-handover's read rule),
      -- the problem Louisiana Helpr decides, and when it usually decides (display only; nothing happens on its own).
      'seller_note', r.seller_note, 'seller_photo_paths', COALESCE(r.seller_photo_paths, '{}'),
      'problem_id', r.problem_id,
      'decide_by', (SELECT x.decide_by FROM public.declutter_problems x WHERE x.id = r.problem_id AND x.status = 'open')) END);
END;
$function$;
REVOKE ALL ON FUNCTION public.declutter_refund_request_view(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_refund_request_view(uuid) TO authenticated, service_role;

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
    format('The %s reported a problem with %s. Add your side, with photos, from your order so we can read both. %s',
           v_side, public.declutter_order_items_named(o.id),
           -- CHANGED (DBU-15): no money changed hands on a free item or a trade.
           CASE WHEN o.paid_with = 'free' THEN 'We usually decide within 2 days.' ELSE 'The money stays held until we decide, usually within 2 days.' END),
    '/declutter?tab=' || CASE WHEN v_side = 'buyer' THEN 'selling' ELSE 'buying' END, v_uid);
  FOR a IN SELECT DISTINCT ur.user_id FROM public.user_roles ur WHERE ur.role = 'admin' LOOP
    -- CHANGED (DEC-257): a safety report gets its own title, so it stands out from every other problem.
    PERFORM public.declutter_notify(a.user_id, 'warning',
      CASE WHEN p_reason = 'safety' THEN 'Declutter SAFETY report' ELSE 'Declutter problem reported' END,
      CASE WHEN o.paid_with = 'free' THEN CASE WHEN p_reason = 'safety' THEN 'A safety problem was reported on a free item or a trade. Read it first. No money changed hands.'
                                          ELSE 'A problem was reported on a free item or a trade. No money changed hands. It waits for you to decide it.' END
           WHEN p_reason = 'safety' THEN 'A buyer or seller reported a safety problem on a paid sale. Read it first. The money is held until you decide it.'
           ELSE 'A buyer or seller reported a problem on a paid sale. The money is held until you decide it.' END, '/admin?view=declutter');
  END LOOP;
  RETURN v_id;
END;
$function$;
REVOKE ALL ON FUNCTION public.declutter_report_problem(uuid, text, text, text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_report_problem(uuid, text, text, text[]) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.declutter_answer_no_show(p_order_id uuid, p_note text, p_photo_paths text[] DEFAULT '{}'::text[])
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
  IF v_side <> 'seller' THEN
    RAISE EXCEPTION 'wrong_side' USING ERRCODE = '42501';
  END IF;
  IF o.status <> 'paid' THEN
    RAISE EXCEPTION 'order_not_paid' USING ERRCODE = '55000';
  END IF;
  SELECT * INTO h FROM public.declutter_handovers WHERE order_id = o.id;
  IF h.no_show_reported_at IS NULL THEN
    RAISE EXCEPTION 'no_show_not_reported' USING ERRCODE = '55000';
  END IF;
  IF now() >= h.no_show_answer_by THEN
    RAISE EXCEPTION 'no_show_answer_late' USING ERRCODE = '55000',
      HINT = 'The 24 hours to answer are over.';
  END IF;
  -- CHANGED (T9, 10-30): the report is the buyer's; the seller is answering it. So the problem names the buyer as its
  -- reporter and carries the seller's words as the other side. Going through declutter_report_problem recorded the seller
  -- as the reporter: their card said "reported by you", the buyer could not take it back, and a false-report decision
  -- would have gone against the wrong person.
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
    IF v_open.reporter_side = 'buyer' AND v_open.other_side_note = btrim(p_note) THEN
      RETURN v_open.id;
    END IF;
    -- Review of 7496d29c8b #1: the buyer's OTHER open problem: this answer is the seller's side of it, never refused into
    -- a dead end. Anything else (their own report, or a side already sent) goes through "Add your side".
    IF v_open.reporter_side = 'buyer' AND v_open.other_side_note IS NULL THEN
      UPDATE public.declutter_problems
         SET other_side_note = btrim(p_note), other_side_photo_paths = COALESCE(p_photo_paths, '{}'), other_side_at = now()
       WHERE id = v_open.id;
      PERFORM public.declutter_notify(o.buyer_id, 'declutter_refunds', 'The seller answered your report',
        format('About %s. Louisiana Helpr looks at both sides and tells you what it decides.%s',
               public.declutter_order_items_named(o.id), CASE WHEN o.paid_with = 'free' THEN '' ELSE ' The money stays held until then.' END),
        '/declutter?tab=buying', v_uid);
      -- Owner rule: test data never reaches an admin.
      IF NOT (o.is_seed OR public.is_test_subject(o.buyer_id) OR public.is_test_subject(o.seller_id)) THEN
        FOR a IN SELECT DISTINCT ur.user_id FROM public.user_roles ur WHERE ur.role = 'admin' LOOP
          PERFORM public.declutter_notify(a.user_id, 'info', 'Declutter problem: other side answered',
            'The other side of a reported Declutter problem added their side. It is in the problem case.', '/admin?view=declutter');
        END LOOP;
      END IF;
      RETURN v_open.id;
    END IF;
    RAISE EXCEPTION 'problem_already_open' USING ERRCODE = '55000',
      HINT = 'A problem is already open on this sale. Add your side to it, with photos, and Louisiana Helpr reads both.';
  END IF;
  INSERT INTO public.declutter_problems (order_id, reporter_id, reporter_side, reason, note, photo_paths,
                                         other_side_note, other_side_photo_paths, other_side_at)
  VALUES (o.id, o.buyer_id, 'buyer', 'no_show',
          CASE WHEN o.handover = 'seller_delivery' THEN 'It wasn''t delivered at the delivery time.' ELSE 'The seller didn''t show at the pickup time.' END,
          '{}', btrim(p_note), COALESCE(p_photo_paths, '{}'), now())
  RETURNING id INTO v_id;
  PERFORM public.declutter_notify(o.buyer_id, 'declutter_refunds', 'The seller answered your report',
    format('About %s. Louisiana Helpr looks at both sides and tells you what it decides.%s',
           public.declutter_order_items_named(o.id), CASE WHEN o.paid_with = 'free' THEN '' ELSE ' The money stays held until then.' END),
    '/declutter?tab=buying', v_uid);
  IF NOT (o.is_seed OR public.is_test_subject(o.buyer_id) OR public.is_test_subject(o.seller_id)) THEN
    FOR a IN SELECT DISTINCT ur.user_id FROM public.user_roles ur WHERE ur.role = 'admin' LOOP
      PERFORM public.declutter_notify(a.user_id, 'warning', 'Declutter problem reported',
        'A buyer reported that the seller didn''t show, and the seller answered. '
          || CASE WHEN o.paid_with = 'free' THEN 'No money changed hands. It waits for you to decide it.' ELSE 'The money is held until you decide it.' END, '/admin?view=declutter');
    END LOOP;
  END IF;
  RETURN v_id;
END;
$function$;
REVOKE ALL ON FUNCTION public.declutter_answer_no_show(uuid, text, text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_answer_no_show(uuid, text, text[]) TO authenticated, service_role;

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
    format('About %s. Louisiana Helpr looks at both sides and tells you what it decides.%s',
           public.declutter_order_items_named(o.id), CASE WHEN o.paid_with = 'free' THEN '' ELSE ' The money stays held until then.' END),
    '/declutter?tab=selling', v_uid);
  -- Owner rule: test data never reaches an admin.
  IF NOT (o.is_seed OR public.is_test_subject(o.buyer_id) OR public.is_test_subject(o.seller_id)) THEN
    FOR a IN SELECT DISTINCT ur.user_id FROM public.user_roles ur WHERE ur.role = 'admin' LOOP
      PERFORM public.declutter_notify(a.user_id, 'warning', 'Declutter problem reported',
        'A seller said the buyer missed a pickup again, and the buyer answered. '
          || CASE WHEN o.paid_with = 'free' THEN 'No money changed hands. It waits for you to decide it.' ELSE 'The money is held until you decide it.' END, '/admin?view=declutter');
    END LOOP;
  END IF;
  RETURN v_id;
END;
$function$;
REVOKE ALL ON FUNCTION public.declutter_answer_buyer_no_show(uuid, text, text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_answer_buyer_no_show(uuid, text, text[]) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.declutter_admin_flagged_sale_to_problem(p_item_id uuid)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_item record;
  v_order_id uuid;
  o public.declutter_orders;
  v_problem uuid;
BEGIN
  IF v_uid IS NULL OR NOT public.has_role(v_uid, 'admin'::public.app_role) THEN
    RAISE EXCEPTION 'not_admin' USING ERRCODE = '42501';
  END IF;
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  SELECT c.order_id INTO v_order_id FROM public.declutter_cart_items c
   WHERE c.item_id = p_item_id AND c.status IN ('in_cart', 'paid') AND c.order_id IS NOT NULL
   ORDER BY c.created_at DESC LIMIT 1;
  IF v_order_id IS NULL THEN
    RAISE EXCEPTION 'item_not_found' USING ERRCODE = 'PT404';
  END IF;
  -- The lock order every Declutter path uses: items, then the order.
  o := public.declutter_lock_order(v_order_id);
  SELECT i.id, i.seller_id, i.status, i.title, i.admin_approved_at, pv.ai_flag_reason, pv.ai_checked_at INTO v_item
    FROM public.declutter_items i JOIN public.declutter_item_private pv ON pv.item_id = i.id WHERE i.id = p_item_id;
  IF v_uid IN (o.buyer_id, o.seller_id, v_item.seller_id) THEN
    RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501', HINT = 'Another admin must decide a sale you are part of.';
  END IF;
  -- A second tap, or another admin got there first: the open problem is the answer.
  SELECT p.id INTO v_problem FROM public.declutter_problems p WHERE p.order_id = o.id AND p.status = 'open';
  IF v_problem IS NOT NULL THEN
    RETURN v_problem;
  END IF;
  IF o.status NOT IN ('paid', 'handed_over') OR v_item.ai_flag_reason IS NULL OR v_item.status NOT IN ('reserved', 'sold', 'completed')
     OR (v_item.admin_approved_at IS NOT NULL AND v_item.admin_approved_at >= v_item.ai_checked_at) THEN
    RAISE EXCEPTION 'not_waiting' USING ERRCODE = '55000', HINT = 'This sale is not waiting on a check anymore.';
  END IF;
  INSERT INTO public.declutter_problems (order_id, reporter_id, reporter_side, reason, note, photo_paths, is_seed)
  VALUES (o.id, NULL, 'system', 'other',
          -- DEC-569 review: the buyer and seller both read this note (declutter_order_problem, and the column grant),
          -- so it never carries the private check reason, an admin's choice or words meant for admins. The flag goes in
          -- admin_audit_log below and stays on the admin's "Sales waiting on a check" row. The Problems card heading
          -- and the order card (isCheckProblem, src/lib/declutter/handover.ts) read its opening words.
          'Louisiana Helpr is taking a second look at this item before the sale goes ahead.' || CASE WHEN o.paid_with = 'free' THEN '' ELSE ' The money stays held until we decide.' END,
          '{}', COALESCE(o.is_seed, false))
  ON CONFLICT (order_id) WHERE status = 'open' DO NOTHING
  RETURNING id INTO v_problem;
  IF v_problem IS NULL THEN
    SELECT p.id INTO v_problem FROM public.declutter_problems p WHERE p.order_id = o.id AND p.status = 'open';
    RETURN v_problem;
  END IF;
  INSERT INTO public.admin_audit_log (admin_id, action, target_type, target_id, details)
  VALUES (v_uid, 'declutter_flagged_sale_to_problem', 'declutter_order', o.id::text,
          jsonb_build_object('item_id', p_item_id, 'problem_id', v_problem, 'flag', v_item.ai_flag_reason));
  PERFORM public.declutter_notify(o.buyer_id, 'declutter_refunds', 'Louisiana Helpr is looking at this order',
    format('Our team is looking at "%s" before this sale goes ahead.%s You can add your side on the order.', v_item.title, CASE WHEN o.paid_with = 'free' THEN '' ELSE ' The money stays held until we decide.' END),
    '/declutter?tab=buying', o.seller_id);
  PERFORM public.declutter_notify(o.seller_id, 'declutter_refunds', 'Louisiana Helpr is looking at this order',
    format('Our team is looking at "%s" before this sale goes ahead.%s You can add your side on the order.', v_item.title, CASE WHEN o.paid_with = 'free' THEN '' ELSE ' The money stays held until we decide.' END),
    '/declutter?tab=selling', o.buyer_id);
  RETURN v_problem;
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_admin_flagged_sale_to_problem(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_admin_flagged_sale_to_problem(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.declutter_admin_stop_sale(p_item_id uuid, p_note text, p_report_id uuid DEFAULT NULL)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_item public.declutter_items%ROWTYPE;
  v_note text := NULLIF(btrim(COALESCE(p_note, '')), '');
  v_line record;
  o public.declutter_orders;
  v_problem uuid;
  v_at timestamptz := now();
  r record;
BEGIN
  PERFORM public.require_feature('declutter');
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  IF v_uid IS NULL OR NOT public.has_role(v_uid, 'admin'::public.app_role) THEN
    RAISE EXCEPTION 'not_admin' USING ERRCODE = '42501';
  END IF;
  IF v_note IS NULL THEN
    RAISE EXCEPTION 'review_note_required' USING ERRCODE = '22023', HINT = 'Say why the sale is stopped.';
  END IF;
  IF char_length(v_note) > 500 THEN
    RAISE EXCEPTION 'review_note_too_long' USING ERRCODE = '22023';
  END IF;

  -- Lock order as everywhere in Declutter: items -> orders -> lines.
  SELECT * INTO v_item FROM public.declutter_items WHERE id = p_item_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'item_not_found' USING ERRCODE = 'PT404';
  END IF;
  IF v_item.seller_id = v_uid THEN
    RAISE EXCEPTION 'own_listing' USING ERRCODE = '42501', HINT = 'Another admin must decide on your own listing.';
  END IF;
  IF p_report_id IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM public.reports rp
        WHERE rp.id = p_report_id AND rp.reported_type = 'declutter_item' AND rp.reported_id = p_item_id) THEN
    RAISE EXCEPTION 'report_not_for_item' USING ERRCODE = '22023';
  END IF;
  IF v_item.status NOT IN ('reserved', 'sold') THEN
    RAISE EXCEPTION 'sale_not_stoppable' USING ERRCODE = '22023';
  END IF;

  SELECT c.id, c.status, c.buyer_id, c.order_id INTO v_line
    FROM public.declutter_cart_items c
   WHERE c.item_id = p_item_id AND c.status IN ('in_cart', 'paid')
   ORDER BY c.created_at DESC LIMIT 1;
  IF v_line.id IS NULL THEN
    RAISE EXCEPTION 'sale_not_stoppable' USING ERRCODE = '22023';
  END IF;
  IF v_line.order_id IS NOT NULL THEN
    o := public.declutter_lock_order(v_line.order_id);
  END IF;
  IF v_uid IN (v_line.buyer_id, o.buyer_id) THEN
    RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501', HINT = 'Another admin must decide a sale you are part of.';
  END IF;

  IF v_line.status = 'in_cart' AND COALESCE(o.status, 'awaiting_payment') = 'awaiting_payment' THEN
    UPDATE public.declutter_cart_items SET status = 'removed', closed_at = v_at
     WHERE id = v_line.id AND status = 'in_cart';
    IF v_line.order_id IS NOT NULL THEN
      -- 'not_payable', never 'superseded' (= the buyer restarted checkout, card fee kept): a payment that still lands
      -- on this checkout is refunded in full, the card fee ours, as the buyer's notice below promises.
      UPDATE public.declutter_orders SET status = 'superseded', close_reason = 'not_payable', closed_at = v_at
       WHERE id = v_line.order_id AND status = 'awaiting_payment';
      UPDATE public.declutter_cart_items SET order_id = NULL
       WHERE order_id = v_line.order_id AND status = 'in_cart';
    END IF;
    FOR r IN
      UPDATE public.declutter_offers
         SET status = 'voided', close_reason = 'came_down', closed_at = v_at, updated_at = v_at
       WHERE item_id = p_item_id AND status = 'open'
      RETURNING id, buyer_id
    LOOP
      INSERT INTO public.declutter_offer_events (offer_id, actor_side, action) VALUES (r.id, 'system', 'void');
      PERFORM public.declutter_notify(r.buyer_id, 'declutter_offers', 'Item taken down',
        format('"%s" was taken down, so your offer is closed. Nothing was charged.', v_item.title),
        '/declutter?tab=buying', v_uid);
    END LOOP;
    UPDATE public.declutter_items SET status = 'removed', updated_at = v_at WHERE id = p_item_id;
    UPDATE public.declutter_item_private SET review_note = v_note, updated_at = v_at WHERE item_id = p_item_id;
    PERFORM public.declutter_notify(v_line.buyer_id, 'declutter_offers', 'Item taken down',
      format('"%s" was taken down, so it left your cart. Nothing was charged.', v_item.title),
      '/declutter?tab=buying', v_uid);
    PERFORM public.declutter_notify(v_item.seller_id, 'declutter_listings', 'Your listing was taken down',
      format('"%s" was taken down: %s', COALESCE(v_item.title, 'Your item'), v_note),
      '/declutter/item/' || p_item_id::text, v_uid);
    UPDATE public.reports SET status = 'resolved'
     WHERE (id = p_report_id
            OR (reported_type = 'declutter_item' AND reported_id = p_item_id AND status IN ('pending', 'new', 'investigating')))
       AND status IS DISTINCT FROM 'resolved';
    INSERT INTO public.admin_audit_log (admin_id, action, target_type, target_id, details)
    VALUES (v_uid, 'declutter_sale_stopped', 'declutter_item', p_item_id::text,
            jsonb_build_object('note', v_note, 'report_id', p_report_id, 'was', v_item.status, 'order_id', v_line.order_id, 'paid', false));
    RETURN 'removed';
  END IF;

  IF o.id IS NULL OR o.status NOT IN ('paid', 'handed_over') THEN
    RAISE EXCEPTION 'sale_not_stoppable' USING ERRCODE = '22023';
  END IF;
  -- Paid: the money stays held and the Problems card decides it. A problem already open on the order is that case.
  SELECT p.id INTO v_problem FROM public.declutter_problems p WHERE p.order_id = o.id AND p.status = 'open';
  IF v_problem IS NULL THEN
    INSERT INTO public.declutter_problems (order_id, reporter_id, reporter_side, reason, note, photo_paths, is_seed)
    VALUES (o.id, NULL, 'system', 'other',
            -- Both sides read this note (declutter_order_problem): never the admin's or the reporter's words.
            'Louisiana Helpr is taking a second look at this item before the sale goes ahead.' || CASE WHEN o.paid_with = 'free' THEN '' ELSE ' The money stays held until we decide.' END,
            '{}', COALESCE(o.is_seed, false))
    ON CONFLICT (order_id) WHERE status = 'open' DO NOTHING
    RETURNING id INTO v_problem;
    IF v_problem IS NOT NULL THEN
      PERFORM public.declutter_notify(o.buyer_id, 'declutter_refunds', 'Louisiana Helpr is looking at this order',
        format('Our team is looking at "%s" before this sale goes ahead.%s You can add your side on the order.', v_item.title, CASE WHEN o.paid_with = 'free' THEN '' ELSE ' The money stays held until we decide.' END),
        '/declutter?tab=buying', o.seller_id);
      PERFORM public.declutter_notify(o.seller_id, 'declutter_refunds', 'Louisiana Helpr is looking at this order',
        format('Our team is looking at "%s" before this sale goes ahead.%s You can add your side on the order.', v_item.title, CASE WHEN o.paid_with = 'free' THEN '' ELSE ' The money stays held until we decide.' END),
        '/declutter?tab=selling', o.buyer_id);
    END IF;
  END IF;
  UPDATE public.declutter_item_private SET review_note = v_note, updated_at = v_at WHERE item_id = p_item_id;
  UPDATE public.reports SET status = 'resolved'
   WHERE (id = p_report_id
          OR (reported_type = 'declutter_item' AND reported_id = p_item_id AND status IN ('pending', 'new', 'investigating')))
     AND status IS DISTINCT FROM 'resolved';
  INSERT INTO public.admin_audit_log (admin_id, action, target_type, target_id, details)
  VALUES (v_uid, 'declutter_sale_stopped', 'declutter_order', o.id::text,
          jsonb_build_object('note', v_note, 'report_id', p_report_id, 'item_id', p_item_id, 'problem_id', v_problem, 'paid', true));
  RETURN 'problem_opened';
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_admin_stop_sale(uuid, text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_admin_stop_sale(uuid, text, uuid) TO authenticated, service_role;
