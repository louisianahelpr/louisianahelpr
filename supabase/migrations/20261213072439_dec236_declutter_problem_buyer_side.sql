-- DEC-236 (Declutter deep audit 12-03): on a problem a Helpr or the system reported, the buyer AND the seller could both
-- "add their side", and both wrote the one other_side_note / other_side_photo_paths slot: the second erased the first,
-- each saw the other's words labelled "Your side", and the admin card named it "The seller's side" whoever wrote it.
-- Now the buyer's side of such a problem has its own columns (buyer_side_*); the seller's stays in other_side_* (where
-- declutter_helpr_answer_no_show already writes the seller's words). Restated from their newest definitions, only the
-- lines marked CHANGED (DEC-236) are new:
--   declutter_problem_add_side      (20261211210100) writes the caller's own side; a Helpr reporter's notice opens Deliver.
--   declutter_order_problem         (20261103061500) returns each party's OWN side on a Helpr/system problem.
--   declutter_admin_open_problems   (20261212190030) also returns the buyer's side (return type grows: DROP + CREATE).
--   declutter_scrub_member          (20261102035139) clears a deleted buyer's side; the seller's only on their deletion.
-- Prod on 12-13 (read-only SQL): 2 open problems, both buyer-reported, none with a side, so nothing to move.

ALTER TABLE public.declutter_problems ADD COLUMN IF NOT EXISTS buyer_side_note text;
ALTER TABLE public.declutter_problems ADD COLUMN IF NOT EXISTS buyer_side_photo_paths text[] NOT NULL DEFAULT '{}';
ALTER TABLE public.declutter_problems ADD COLUMN IF NOT EXISTS buyer_side_at timestamptz;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'declutter_problems_buyer_side_note_check') THEN
    ALTER TABLE public.declutter_problems ADD CONSTRAINT declutter_problems_buyer_side_note_check
      CHECK (buyer_side_note IS NULL OR char_length(btrim(buyer_side_note)) BETWEEN 1 AND 1000);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'declutter_problems_buyer_side_photo_paths_check') THEN
    ALTER TABLE public.declutter_problems ADD CONSTRAINT declutter_problems_buyer_side_photo_paths_check
      CHECK (cardinality(buyer_side_photo_paths) <= 3);
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.declutter_problem_add_side(p_problem_id uuid, p_note text, p_photo_paths text[] DEFAULT '{}')
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_order uuid;
  o public.declutter_orders;
  p public.declutter_problems;
  v_side text;
  v_path text;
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
  -- Only the OTHER side of the sale (never the reporter, never a stranger, who is not told it exists).
  IF v_side IS NULL OR v_side NOT IN ('buyer', 'seller') THEN
    RAISE EXCEPTION 'problem_not_found' USING ERRCODE = 'PT404';
  END IF;
  IF p.reporter_id IS NOT DISTINCT FROM v_uid OR p.reporter_side = v_side THEN
    RAISE EXCEPTION 'problem_side_is_yours' USING ERRCODE = '55000',
      HINT = 'You reported this problem. Louisiana Helpr is looking at it.';
  END IF;
  IF p.status <> 'open' THEN
    RAISE EXCEPTION 'problem_already_decided' USING ERRCODE = '55000';
  END IF;
  IF p_note IS NULL OR char_length(btrim(p_note)) NOT BETWEEN 1 AND 1000 THEN
    RAISE EXCEPTION 'note_required' USING ERRCODE = '22023', HINT = 'Tell Louisiana Helpr your side (up to 1,000 characters).';
  END IF;
  IF cardinality(COALESCE(p_photo_paths, '{}')) > 3 THEN
    RAISE EXCEPTION 'too_many_problem_photos' USING ERRCODE = '22023', HINT = 'Add up to 3 photos.';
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
  -- One side per party; sent again before the decision, it replaces that party's earlier words and photos.
  -- CHANGED (DEC-236): a problem a Helpr or the system reported has TWO other sides. The buyer's goes in buyer_side_*;
  -- the seller's stays in other_side_* (where declutter_helpr_answer_no_show already puts the seller's words), so the
  -- buyer and the seller no longer overwrite each other. A buyer- or seller-reported problem is unchanged.
  IF p.reporter_side IN ('helpr', 'system') AND v_side = 'buyer' THEN
    UPDATE public.declutter_problems
       SET buyer_side_note = btrim(p_note), buyer_side_photo_paths = COALESCE(p_photo_paths, '{}'), buyer_side_at = now()
     WHERE id = p.id;
  ELSE
    UPDATE public.declutter_problems
       SET other_side_note = btrim(p_note), other_side_photo_paths = COALESCE(p_photo_paths, '{}'), other_side_at = now()
     WHERE id = p.id;
  END IF;
  IF p.reporter_id IS NOT NULL THEN
    PERFORM public.declutter_notify(p.reporter_id, 'declutter_refunds', 'The other side answered',
    format('The %s added their side to the problem with %s. Louisiana Helpr reads both before it decides.',
           v_side, public.declutter_order_items_named(o.id)),
    -- CHANGED (DEC-236): a Helpr reporter's notice opens their Deliver tab, not a buyer's or seller's view.
    CASE WHEN p.reporter_side = 'helpr' THEN '/declutter?tab=deliver'
         ELSE '/declutter?view=' || CASE WHEN v_side = 'seller' THEN 'cart' ELSE 'selling' END END, v_uid);
  END IF;
  FOR a IN SELECT DISTINCT ur.user_id FROM public.user_roles ur WHERE ur.role = 'admin' LOOP
    PERFORM public.declutter_notify(a.user_id, 'info', 'Declutter problem: the other side answered',
      'The other side of a reported Declutter problem added their side. It is in the problem case.', '/admin?view=declutter');
  END LOOP;
  RETURN jsonb_build_object('result', 'added', 'problem_id', p.id);
END;
$fn$;

CREATE OR REPLACE FUNCTION public.declutter_order_problem(p_order_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  o record;
  p record;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  SELECT x.id, x.buyer_id, x.seller_id INTO o FROM public.declutter_orders x WHERE x.id = p_order_id;
  -- The two sides of the sale and admins; a stranger is not told the order exists.
  IF o.id IS NULL
     OR NOT (o.buyer_id IS NOT DISTINCT FROM v_uid AND o.buyer_id IS NOT NULL
             OR o.seller_id IS NOT DISTINCT FROM v_uid AND o.seller_id IS NOT NULL
             OR public.has_role(v_uid, 'admin'::public.app_role)) THEN
    RAISE EXCEPTION 'problem_not_found' USING ERRCODE = 'PT404';
  END IF;
  SELECT x.id, x.reporter_side, x.reason, x.note, x.photo_paths, x.status, x.created_at,
         x.other_side_note, x.other_side_photo_paths, x.decision, x.decided_at,
         x.buyer_side_note, x.buyer_side_photo_paths
    INTO p
    FROM public.declutter_problems x
   WHERE x.order_id = o.id
   ORDER BY x.created_at DESC, x.id DESC
   LIMIT 1;
  IF p.id IS NULL THEN
    RETURN NULL;
  END IF;
  RETURN jsonb_build_object(
    'id', p.id,
    'reporter_side', p.reporter_side,
    'reason', p.reason,
    'note', p.note,
    'photo_paths', COALESCE(to_jsonb(p.photo_paths), '[]'::jsonb),
    'status', p.status,
    'created_at', p.created_at,
    -- CHANGED (DEC-236): on a Helpr- or system-reported problem the buyer and the seller each have their own side, and
    -- each reads their OWN here (the card labels it "Your side"): the buyer's from buyer_side_*, the seller's from
    -- other_side_*. A buyer- or seller-reported problem keeps its one other side.
    'other_side_note', CASE WHEN p.reporter_side IN ('helpr', 'system') AND o.buyer_id IS NOT DISTINCT FROM v_uid
                            THEN p.buyer_side_note ELSE p.other_side_note END,
    'other_side_photo_paths', COALESCE(to_jsonb(CASE WHEN p.reporter_side IN ('helpr', 'system') AND o.buyer_id IS NOT DISTINCT FROM v_uid
                                                     THEN p.buyer_side_photo_paths ELSE p.other_side_photo_paths END), '[]'::jsonb),
    -- DB-12: what Louisiana Helpr decided (refund_buyer, refund_part, pay_seller or delivery_damage) and when; NULL while open.
    'decision', p.decision,
    'decided_at', p.decided_at
  );
END;
$function$;
REVOKE ALL ON FUNCTION public.declutter_order_problem(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_order_problem(uuid) TO authenticated, service_role;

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
  buyer_strikes integer, seller_strikes integer,
  -- CHANGED (DEC-236): the buyer's own side of a Helpr- or system-reported problem (other_side_* is the seller's then).
  buyer_side_note text, buyer_side_photo_paths text[])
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
           CASE WHEN o.seller_id IS NULL THEN NULL ELSE public.declutter_active_strike_count(o.seller_id) END,
           -- CHANGED (DEC-236)
           p.buyer_side_note, p.buyer_side_photo_paths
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
       AND (COALESCE(p_include_test, false) OR NOT (o.is_seed OR public.is_test_subject(o.buyer_id) OR public.is_test_subject(o.seller_id))) -- CHANGED (DEC-586)
     -- CHANGED (DEC-257): safety reports first.
     ORDER BY (p.reason = 'safety') DESC, p.created_at, p.id;
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_admin_open_problems(boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_admin_open_problems(boolean) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.declutter_scrub_member(p_user_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_handovers integer := 0;
  v_problems integer := 0;
  v_deliveries integer := 0;
  v_tasks integer := 0;
  v_reviews integer := 0;
  v_requests integer := 0;
  v_other_side integer := 0;
  v_rows integer := 0;
BEGIN
  IF p_user_id IS NULL THEN
    RAISE EXCEPTION 'invalid_user' USING ERRCODE = '22023';
  END IF;
  -- The porch note is the seller's words; on a sale with someone who is leaving, it goes.
  UPDATE public.declutter_handovers h
     SET set_out_note = NULL
    FROM public.declutter_orders o
   WHERE h.order_id = o.id AND (o.buyer_id = p_user_id OR o.seller_id = p_user_id) AND h.set_out_note IS NOT NULL;
  GET DIAGNOSTICS v_handovers = ROW_COUNT;
  -- Their drop-off address on the delivery row of a sale they bought (NOT NULL columns: placeholders).
  UPDATE public.declutter_order_deliveries d
     SET dropoff_address = 'Removed: account deleted', dropoff_area = 'Removed', dropoff_lat = 0, dropoff_lng = 0
    FROM public.declutter_orders o
   WHERE d.order_id = o.id AND o.buyer_id = p_user_id AND d.dropoff_address IS DISTINCT FROM 'Removed: account deleted';
  GET DIAGNOSTICS v_deliveries = ROW_COUNT;
  -- Their home address on FINISHED Helpr delivery tasks (a task still running blocks the deletion first).
  UPDATE public.helpr_tasks t
     SET pickup_address = 'Removed: account deleted', pickup_area = 'Removed', pickup_lat = 0, pickup_lng = 0
   WHERE t.pickup_contact_id = p_user_id AND t.status IN ('confirmed', 'cancelled', 'failed', 'unfilled')
     AND t.pickup_address IS DISTINCT FROM 'Removed: account deleted';
  GET DIAGNOSTICS v_tasks = ROW_COUNT;
  UPDATE public.helpr_tasks t
     SET dropoff_address = 'Removed: account deleted', dropoff_area = 'Removed', dropoff_lat = 0, dropoff_lng = 0
   WHERE t.customer_id = p_user_id AND t.status IN ('confirmed', 'cancelled', 'failed', 'unfilled')
     AND t.dropoff_address IS DISTINCT FROM 'Removed: account deleted';
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  v_tasks := v_tasks + v_rows;
  -- The reviews they wrote keep the stars (the other side's rating), not their words or tags.
  UPDATE public.declutter_reviews r
     SET comment = NULL, tags = '{}'
   WHERE r.reviewer_id = p_user_id AND (r.comment IS NOT NULL OR cardinality(r.tags) > 0);
  GET DIAGNOSTICS v_reviews = ROW_COUNT;
  -- Their problem reports keep the decision (money and fault), not their words or photos (note is NOT NULL, 1..1000).
  UPDATE public.declutter_problems p
     SET note = 'Removed: this member deleted their account.', photo_paths = '{}'
   WHERE p.reporter_id = p_user_id
     AND (p.note IS DISTINCT FROM 'Removed: this member deleted their account.' OR cardinality(p.photo_paths) > 0);
  GET DIAGNOSTICS v_problems = ROW_COUNT;
  -- New (Q1933): their refund requests on sales they bought keep the outcome (status, money, dates), not their
  -- words, photos or the address they typed for the seller to collect a return (note is NOT NULL, 1..1000; the
  -- return address, lat and lng are all-or-nothing, so all three go).
  UPDATE public.declutter_refund_requests q
     SET note = 'Removed: this member deleted their account.', photo_paths = '{}',
         return_address = NULL, return_lat = NULL, return_lng = NULL
    FROM public.declutter_orders o
   WHERE q.order_id = o.id AND o.buyer_id = p_user_id
     AND (q.note IS DISTINCT FROM 'Removed: this member deleted their account.' OR cardinality(q.photo_paths) > 0
          OR q.return_address IS NOT NULL OR q.return_lat IS NOT NULL);
  GET DIAGNOSTICS v_requests = ROW_COUNT;
  -- New (Q1933): their side of a problem the OTHER party reported (other_side_note / photos, 20261029225634).
  UPDATE public.declutter_problems p
     SET other_side_note = NULL, other_side_photo_paths = '{}'
    FROM public.declutter_orders o
   WHERE p.order_id = o.id AND (o.buyer_id = p_user_id OR o.seller_id = p_user_id)
     AND p.reporter_id IS DISTINCT FROM p_user_id
     -- CHANGED (DEC-236): on a Helpr- or system-reported problem other_side_* is the SELLER's words, so only the seller's
     -- deletion clears it; the buyer's own side (buyer_side_*) is cleared just below.
     AND (p.reporter_side NOT IN ('helpr', 'system') OR o.seller_id = p_user_id)
     AND (p.other_side_note IS NOT NULL OR cardinality(p.other_side_photo_paths) > 0);
  GET DIAGNOSTICS v_other_side = ROW_COUNT;
  UPDATE public.declutter_problems p
     SET buyer_side_note = NULL, buyer_side_photo_paths = '{}'
    FROM public.declutter_orders o
   WHERE p.order_id = o.id AND o.buyer_id = p_user_id
     AND (p.buyer_side_note IS NOT NULL OR cardinality(p.buyer_side_photo_paths) > 0);
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  v_other_side := v_other_side + v_rows;
  RETURN jsonb_build_object('handovers_scrubbed', v_handovers, 'problem_reports_scrubbed', v_problems,
    'delivery_addresses_scrubbed', v_deliveries, 'task_addresses_scrubbed', v_tasks, 'reviews_scrubbed', v_reviews,
    'refund_requests_scrubbed', v_requests, 'problem_answers_scrubbed', v_other_side);
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_scrub_member(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.declutter_scrub_member(uuid) TO service_role;
