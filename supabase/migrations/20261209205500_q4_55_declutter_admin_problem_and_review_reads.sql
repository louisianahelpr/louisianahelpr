-- Fix queue 1203, packet Q4-55 (Declutter: admin and moderation): DEC-244, DEC-257, DEC-577, DEC-578, DEC-580, DEC-575.
--
-- DEC-244 / DEC-257 / DEC-577: declutter_admin_open_problems read the refund request only for offer_cents, never the
--   buyer's own words and photos from it, its state, the return proof (way, drop-off time and photo, the seller's
--   "it's back" photo) or the seller's answer. It never read buyer_wants ("Refund me" / "Swap / fix it", which the
--   seller sees) or either side's active Declutter strikes. Restated from 20261203201746 (newest CREATE) with those
--   columns added at the end, and safety reports first.
-- DEC-580: declutter_admin_problem_case gains helpr_stuck_at (helpr_tasks.stuck_at), so the card can hide "Refund the
--   buyer" on a stuck delivery, which declutter_admin_decide_problem refuses. Restated from 20261103052255 (newest).
-- DEC-578: declutter_admin_pending_items gains seller_name and was_live (the listing was live before this review), so
--   the card can say who the seller is and that an edit was flagged. Restated from 20261028194414 (newest).
-- DEC-257: declutter_report_problem titles the admin notice "Declutter SAFETY report" for a safety report. Restated
--   from 20261209171446 (newest); only the admin notice changed.
-- DEC-575: declutter_admin_remove_question and declutter_admin_remove_review tell the author what was removed and the
--   admin's reason. Test subjects (a test listing's question, a test review) are never told. Restated from
--   20261103055505 and 20261103052255 (newest).
-- Only the lines marked CHANGED are new; everything else is verbatim.
-- MONEY: none (reads and notices only). AUTHZ: unchanged; every admin read still opens with has_role admin, grants
--   restated as they were. REPLAY-SAFE: DROP FUNCTION IF EXISTS + CREATE for the three new return types; CREATE OR
--   REPLACE for the rest.
-- Proof: src/test/pglite/fixQueueQ455.pglite.mjs (NEW_MIGRATION=skip red). Guard: src/test/fixQueue1203/q4-55.test.tsx.

-- DESTRUCTIVE-DDL-ACK: DROP FUNCTION public.declutter_admin_open_problems(boolean)
-- ACK-REASON: re-created right below with the same argument and more result columns (a new return type cannot be made
-- with CREATE OR REPLACE).
-- ACK-DATA-LOSS: No data: this drops a function definition, not rows.
DROP FUNCTION IF EXISTS public.declutter_admin_open_problems(boolean);

CREATE OR REPLACE FUNCTION public.declutter_admin_open_problems(p_include_test boolean DEFAULT false)
RETURNS TABLE(problem_id uuid, order_id uuid, reporter_side text, reason text, note text, problem_photo_paths text[],
  reported_at timestamptz, handover text, order_status text, items_cents integer, bundle_discount_cents integer,
  delivery_cents integer, premium_cents integer, tax_cents integer, total_cents integer, paid_at timestamptz,
  item_titles text[], item_photo_paths text[], buyer_id uuid, buyer_name text, seller_id uuid, seller_name text,
  set_out_photo_path text, set_out_at timestamptz, picked_up_photo_path text, picked_up_at timestamptz,
  picked_up_distance_m integer, confirmed_at timestamptz, confirmed_by text, helpr_delivery boolean,
  other_side_note text, other_side_photo_paths text[], refund_offer_cents integer,
  -- CHANGED (Q1-06 review, DEC-155): the porch photo from a missed pickup, kept when the seller's report cleared it.
  missed_set_out_photo_path text,
  -- CHANGED (DEC-257): what the buyer asked for ('refund' | 'swap_fix'), as the seller sees it.
  buyer_wants text,
  -- CHANGED (DEC-244): the refund request behind the problem: the buyer's words and photos, its state, the proof the
  -- item went back, and the seller's answer.
  refund_reason text, refund_note text, refund_photo_paths text[], refund_status text, return_way text,
  return_dropped_off_at timestamptz, return_photo_path text, returned_photo_path text, refund_seller_note text,
  -- CHANGED (DEC-577): each side's active Declutter strikes (declutter_active_strike_count).
  buyer_strikes integer, seller_strikes integer)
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
    SELECT p.id, p.order_id, p.reporter_side, p.reason, p.note, p.photo_paths, p.created_at,
           o.handover, o.status, o.items_cents, o.bundle_discount_cents, o.delivery_cents, o.premium_cents,
           o.tax_cents, o.total_cents, o.paid_at,
           li.titles, li.photos,
           o.buyer_id, CASE WHEN o.buyer_id IS NULL THEN NULL ELSE public.member_display_name(bp.full_name) END,
           o.seller_id, CASE WHEN o.seller_id IS NULL THEN NULL ELSE public.member_display_name(sp.full_name) END,
           h.set_out_photo_path, h.set_out_at, h.picked_up_photo_path, h.picked_up_at, h.picked_up_distance_m,
           h.confirmed_at, h.confirmed_by,
           o.handover = 'delivery',
           -- D2-3 / D2-14: the other side's words and photos, and the seller's last part offer on the refund request.
           p.other_side_note, p.other_side_photo_paths, rr.offer_cents,
           -- CHANGED (Q1-06 review, DEC-155)
           h.missed_set_out_photo_path,
           -- CHANGED (DEC-257)
           p.buyer_wants,
           -- CHANGED (DEC-244)
           rr.reason, rr.note, rr.photo_paths, rr.status, rr.return_way,
           rr.return_dropped_off_at, rr.return_photo_path, rr.returned_photo_path, rr.seller_note,
           -- CHANGED (DEC-577)
           CASE WHEN o.buyer_id IS NULL THEN NULL ELSE public.declutter_active_strike_count(o.buyer_id) END,
           CASE WHEN o.seller_id IS NULL THEN NULL ELSE public.declutter_active_strike_count(o.seller_id) END
      FROM public.declutter_problems p
      JOIN public.declutter_orders o ON o.id = p.order_id
      LEFT JOIN public.profiles bp ON bp.user_id = o.buyer_id
      LEFT JOIN public.profiles sp ON sp.user_id = o.seller_id
      LEFT JOIN public.declutter_handovers h ON h.order_id = o.id
      LEFT JOIN public.declutter_refund_requests rr ON rr.order_id = o.id
      LEFT JOIN LATERAL (
        SELECT COALESCE(array_agg(i.title ORDER BY c.created_at, c.id), ARRAY[]::text[]) AS titles,
               COALESCE(array_agg((SELECT ph.storage_path FROM public.declutter_item_photos ph
                                    WHERE ph.item_id = c.item_id ORDER BY ph.position LIMIT 1)
                                  ORDER BY c.created_at, c.id), ARRAY[]::text[]) AS photos
          FROM public.declutter_cart_items c
          LEFT JOIN public.declutter_items i ON i.id = c.item_id
         WHERE c.order_id = o.id
      ) li ON true
     WHERE p.status = 'open'
       AND (COALESCE(p_include_test, false) OR NOT o.is_seed)
     -- CHANGED (DEC-257): safety reports first.
     ORDER BY (p.reason = 'safety') DESC, p.created_at, p.id;
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_admin_open_problems(boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_admin_open_problems(boolean) TO authenticated, service_role;

-- DESTRUCTIVE-DDL-ACK: DROP FUNCTION public.declutter_admin_problem_case(uuid)
-- ACK-REASON: re-created right below with the same argument and one more result column, helpr_stuck_at.
-- ACK-DATA-LOSS: No data: this drops a function definition, not rows.
DROP FUNCTION IF EXISTS public.declutter_admin_problem_case(uuid);

CREATE OR REPLACE FUNCTION public.declutter_admin_problem_case(p_problem_id uuid)
RETURNS TABLE(handover text, order_status text, slot_start timestamptz, pickup_day date,
  seller_delivery_status text, seller_delivery_slot_start timestamptz, seller_delivered_at timestamptz,
  helpr_accepted_at timestamptz, helpr_picked_up_at timestamptz, helpr_pickup_photo_path text,
  helpr_delivered_at timestamptz, helpr_dropoff_photo_path text, helpr_dropoff_distance_m integer,
  helpr_has_delivery_strike boolean,
  -- CHANGED (DEC-580): the Helpr reported they can't finish (the server then refuses a plain refund).
  helpr_stuck_at timestamptz)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
BEGIN
  IF NOT public.has_role((SELECT auth.uid()), 'admin'::public.app_role) THEN
    RAISE EXCEPTION 'not_admin' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.declutter_problems p WHERE p.id = p_problem_id) THEN
    RAISE EXCEPTION 'problem_not_found' USING ERRCODE = 'PT404';
  END IF;
  RETURN QUERY
    SELECT o.handover, o.status, b.slot_start, b.pickup_day,
           sd.status, sd.slot_start, sd.delivered_at,
           t.accepted_at, t.picked_up_at, t.pickup_photo_path,
           t.delivered_at, t.dropoff_photo_path, t.dropoff_distance_m,
           -- CHANGED (B48): the same test helpr_task_give_job_strike uses to refuse a second one.
           (t.id IS NOT NULL AND EXISTS (
              SELECT 1 FROM public.user_violations v
               WHERE v.user_id = COALESCE(t.helpr_id, t.released_helpr_id)
                 AND v.violation_type = 'delivery_no_show'
                 AND v.description LIKE '%(task ' || t.id::text || ')')),
           -- CHANGED (DEC-580)
           t.stuck_at
      FROM public.declutter_problems p
      JOIN public.declutter_orders o ON o.id = p.order_id
      LEFT JOIN public.declutter_bookings b ON b.order_id = o.id
      LEFT JOIN public.declutter_seller_deliveries sd ON sd.order_id = o.id
      LEFT JOIN public.declutter_order_deliveries od ON od.order_id = o.id
      LEFT JOIN public.helpr_tasks t ON t.id = od.task_id
     WHERE p.id = p_problem_id;
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_admin_problem_case(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_admin_problem_case(uuid) TO authenticated, service_role;

-- DESTRUCTIVE-DDL-ACK: DROP FUNCTION public.declutter_admin_pending_items(boolean)
-- ACK-REASON: re-created right below with the same argument and two more result columns, seller_name and was_live.
-- ACK-DATA-LOSS: No data: this drops a function definition, not rows.
DROP FUNCTION IF EXISTS public.declutter_admin_pending_items(boolean);

CREATE OR REPLACE FUNCTION public.declutter_admin_pending_items(p_include_test boolean DEFAULT false)
 RETURNS TABLE(item_id uuid, seller_id uuid, title text, description text, category text, condition_stars smallint, delivery_size text, price_cents integer, area_label text, submitted_at timestamp with time zone, ai_checked_at timestamp with time zone, ai_flag_reason text, approved_listings integer, photo_paths text[],
   -- CHANGED (DEC-578): who the seller is, and whether the listing was live before (an edit was flagged).
   seller_name text, was_live boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  PERFORM public.require_feature('declutter');
  IF NOT public.has_role((SELECT auth.uid()), 'admin'::public.app_role) THEN
    RAISE EXCEPTION 'not_admin' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
    SELECT i.id, i.seller_id, i.title, i.description, i.category, i.condition_stars, i.delivery_size,
           i.price_cents, i.area_label, i.submitted_at, p.ai_checked_at, p.ai_flag_reason,
           (SELECT count(*)::integer FROM public.declutter_items a
             WHERE a.seller_id = i.seller_id AND a.admin_approved_at IS NOT NULL),
           (SELECT COALESCE(array_agg(ph.storage_path ORDER BY ph.position), ARRAY[]::text[])
              FROM public.declutter_item_photos ph WHERE ph.item_id = i.id),
           -- CHANGED (DEC-578)
           (SELECT public.member_display_name(sp.full_name) FROM public.profiles sp WHERE sp.user_id = i.seller_id),
           i.live_at IS NOT NULL
      FROM public.declutter_items i
      JOIN public.declutter_item_private p ON p.item_id = i.id
     WHERE i.status = 'pending_review'
       -- Test listings reach the admin card only when the admin asks (p_include_test); never by default.
       AND (COALESCE(p_include_test, false) OR NOT EXISTS (SELECT 1 FROM public.profiles sp WHERE sp.user_id = i.seller_id AND sp.is_seed))
     ORDER BY i.submitted_at NULLS LAST, i.id
     LIMIT 200;
END;
$function$;
REVOKE ALL ON FUNCTION public.declutter_admin_pending_items(boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_admin_pending_items(boolean) TO authenticated, service_role;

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
    -- CHANGED (DEC-257): a safety report gets its own title, so it stands out from every other problem.
    PERFORM public.declutter_notify(a.user_id, 'warning',
      CASE WHEN p_reason = 'safety' THEN 'Declutter SAFETY report' ELSE 'Declutter problem reported' END,
      CASE WHEN p_reason = 'safety' THEN 'A buyer or seller reported a safety problem on a paid sale. Read it first. The money is held until you decide it.'
           ELSE 'A buyer or seller reported a problem on a paid sale. The money is held until you decide it.' END, '/admin');
  END LOOP;
  RETURN v_id;
END;
$function$;
REVOKE ALL ON FUNCTION public.declutter_report_problem(uuid, text, text, text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_report_problem(uuid, text, text, text[]) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.declutter_admin_remove_question(p_question_id uuid, p_part text, p_note text, p_report_id uuid)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_note text := btrim(COALESCE(p_note, ''));
  q public.declutter_questions%ROWTYPE;
  -- CHANGED (DEC-575)
  v_item public.declutter_items%ROWTYPE;
BEGIN
  PERFORM public.require_feature('declutter');
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  IF v_uid IS NULL OR NOT public.has_role(v_uid, 'admin'::public.app_role) THEN
    RAISE EXCEPTION 'not_admin' USING ERRCODE = '42501';
  END IF;
  IF p_part IS NULL OR p_part NOT IN ('question', 'answer') THEN
    RAISE EXCEPTION 'invalid_part' USING ERRCODE = '22023';
  END IF;
  IF char_length(v_note) > 500 THEN
    RAISE EXCEPTION 'review_note_too_long' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO q FROM public.declutter_questions WHERE id = p_question_id FOR UPDATE;
  IF NOT FOUND OR q.removed_at IS NOT NULL OR (p_part = 'answer' AND q.answer IS NULL) THEN
    RAISE EXCEPTION 'question_not_found' USING ERRCODE = 'PT404';
  END IF;
  IF q.asker_id = v_uid OR EXISTS (SELECT 1 FROM public.declutter_items i WHERE i.id = q.item_id AND i.seller_id = v_uid) THEN
    RAISE EXCEPTION 'own_question' USING ERRCODE = '42501';
  END IF;
  IF p_report_id IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM public.reports rp
        WHERE rp.id = p_report_id AND rp.reported_type IN ('declutter_question', 'declutter_answer') AND rp.reported_id = p_question_id) THEN
    RAISE EXCEPTION 'report_not_for_question' USING ERRCODE = '22023';
  END IF;
  IF p_part = 'question' THEN
    UPDATE public.declutter_questions SET removed_at = now() WHERE id = p_question_id;
  ELSE
    UPDATE public.declutter_questions SET answer = NULL, answered_at = NULL WHERE id = p_question_id;
  END IF;
  IF p_report_id IS NOT NULL THEN
    UPDATE public.reports SET status = 'resolved' WHERE id = p_report_id;
  END IF;
  INSERT INTO public.admin_audit_log (admin_id, action, target_type, target_id, details)
  VALUES (v_uid, CASE p_part WHEN 'question' THEN 'declutter_question_removed' ELSE 'declutter_answer_removed' END,
          'declutter_question', p_question_id::text,
          jsonb_build_object('note', NULLIF(v_note, ''), 'report_id', p_report_id, 'item_id', q.item_id,
                             'answer', CASE WHEN p_part = 'answer' THEN q.answer END));
  -- CHANGED (DEC-575): the author is told what was removed and why (the asker for a question, the seller for an
  -- answer). A test listing's question or answer tells nobody. Typed declutter_questions, the switch the question and
  -- its answer were sent under ('warning' fell back to declutter_refunds: declutterNoticeKinds.test.ts).
  SELECT * INTO v_item FROM public.declutter_items i WHERE i.id = q.item_id;
  IF FOUND AND NOT COALESCE(v_item.is_seed, false) THEN
    PERFORM public.declutter_notify(CASE p_part WHEN 'question' THEN q.asker_id ELSE v_item.seller_id END, 'declutter_questions',
      CASE p_part WHEN 'question' THEN 'Your question was removed' ELSE 'Your answer was removed' END,
      format('Louisiana Helpr removed your %s on "%s".', p_part, v_item.title)
        || CASE WHEN v_note <> '' THEN ' Why: ' || v_note ELSE '' END,
      '/declutter/item/' || q.item_id::text);
  END IF;
  RETURN 'removed';
END;
$function$;

REVOKE ALL ON FUNCTION public.declutter_admin_remove_question(uuid, text, text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_admin_remove_question(uuid, text, text, uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.declutter_admin_remove_review(p_review_id uuid, p_note text, p_report_id uuid)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_note text := btrim(COALESCE(p_note, ''));
  r public.declutter_reviews%ROWTYPE;
BEGIN
  PERFORM public.require_feature('declutter');
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  IF v_uid IS NULL OR NOT public.has_role(v_uid, 'admin'::public.app_role) THEN
    RAISE EXCEPTION 'not_admin' USING ERRCODE = '42501';
  END IF;
  IF char_length(v_note) > 500 THEN
    RAISE EXCEPTION 'review_note_too_long' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO r FROM public.declutter_reviews WHERE id = p_review_id FOR UPDATE;
  IF NOT FOUND OR r.removed_at IS NOT NULL THEN
    RAISE EXCEPTION 'review_not_found' USING ERRCODE = 'PT404';
  END IF;
  IF r.reviewer_id = v_uid OR r.reviewee_id = v_uid THEN
    RAISE EXCEPTION 'own_review' USING ERRCODE = '42501';
  END IF;
  IF p_report_id IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM public.reports rp
        WHERE rp.id = p_report_id AND rp.reported_type = 'declutter_review' AND rp.reported_id = p_review_id) THEN
    RAISE EXCEPTION 'report_not_for_review' USING ERRCODE = '22023';
  END IF;
  UPDATE public.declutter_reviews SET removed_at = now() WHERE id = p_review_id;
  IF p_report_id IS NOT NULL THEN
    UPDATE public.reports SET status = 'resolved' WHERE id = p_report_id;
  END IF;
  INSERT INTO public.admin_audit_log (admin_id, action, target_type, target_id, details)
  VALUES (v_uid, 'declutter_review_removed', 'declutter_review', p_review_id::text,
          jsonb_build_object('note', NULLIF(v_note, ''), 'report_id', p_report_id, 'order_id', r.order_id,
                             'stars', r.stars, 'comment', r.comment));
  -- CHANGED (DEC-575): the reviewer is told their review was removed and why. A test review tells nobody. Typed
  -- declutter_sales, the switch a Declutter review notice is sent under ('warning' fell back to declutter_refunds).
  IF r.reviewer_id IS NOT NULL AND NOT COALESCE(r.is_seed, false) THEN
    PERFORM public.declutter_notify(r.reviewer_id, 'declutter_sales', 'Your review was removed',
      format('Louisiana Helpr removed your review on %s.', public.declutter_order_items_named(r.order_id))
        || CASE WHEN v_note <> '' THEN ' Why: ' || v_note ELSE '' END,
      '/declutter?tab=' || CASE WHEN r.reviewer_side = 'seller' THEN 'selling' ELSE 'buying' END);
  END IF;
  RETURN 'removed';
END;
$function$;

REVOKE ALL ON FUNCTION public.declutter_admin_remove_review(p_review_id uuid, p_note text, p_report_id uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_admin_remove_review(p_review_id uuid, p_note text, p_report_id uuid) TO authenticated, service_role;
