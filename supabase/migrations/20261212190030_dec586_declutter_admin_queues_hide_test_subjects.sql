-- DEC-586 (Declutter deep audit 12-03): the admin Declutter queues hid test accounts by is_seed only.
-- declutter_admin_pending_items read profiles.is_seed and declutter_admin_open_problems read declutter_orders.is_seed,
-- while the admin alerts use public.is_test_subject(), which also counts test_accounts rows and fixture emails
-- (@mailinator.com, @helpr.test, .test/.invalid/example domains). A test account not marked is_seed showed on the
-- owner's queues ("i should never see test stuff in my admin panel").
-- Both are restated from 20261209205500 (newest CREATE), with the same return types (so CREATE OR REPLACE), and only the
-- lines marked CHANGED (DEC-586) are new (older CHANGED notes are carried over verbatim): the test filter is is_test_subject() on the seller (and on the buyer, for a problem),
-- with the order's own is_seed kept. "Show test accounts" (p_include_test) still shows them all.
-- MONEY: none (reads only). AUTHZ: unchanged; both still open with has_role admin, grants restated as they were.
-- REPLAY-SAFE: CREATE OR REPLACE with unchanged signatures and return types.
-- Proof: src/test/pglite/dec586AdminQueuesHideTestSubjects.pglite.mjs (applied 3x; NEW_MIGRATION=skip red).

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
       AND (COALESCE(p_include_test, false) OR NOT (o.is_seed OR public.is_test_subject(o.buyer_id) OR public.is_test_subject(o.seller_id))) -- CHANGED (DEC-586)
     -- CHANGED (DEC-257): safety reports first.
     ORDER BY (p.reason = 'safety') DESC, p.created_at, p.id;
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_admin_open_problems(boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_admin_open_problems(boolean) TO authenticated, service_role;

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
       AND (COALESCE(p_include_test, false) OR NOT public.is_test_subject(i.seller_id)) -- CHANGED (DEC-586)
     ORDER BY i.submitted_at NULLS LAST, i.id
     LIMIT 200;
END;
$function$;
REVOKE ALL ON FUNCTION public.declutter_admin_pending_items(boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_admin_pending_items(boolean) TO authenticated, service_role;
