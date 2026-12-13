-- DEC-604 (Declutter deep audit 12-03): the admin Problems card made, per open problem, its own
-- declutter_admin_problem_case and declutter_admin_problem_talk reads (plus one signed-link request per photo): with 10
-- problems about 21 reads on top of the list. declutter_admin_open_problems now carries both in the one list read
-- (case_facts, talk), built by calling the two existing admin reads per row, so their rules (admin check, the sides'
-- words only, no names or addresses) stay in one place. The card signs each bucket's photos in one batch.
-- Restated from 20261213072439 (DEC-236); only the lines marked CHANGED (DEC-604) are new. The return type grows, so
-- DROP + CREATE, with its grants again. CHANGED (DEC-604 review): a second argument, p_with_case (default true), so
-- the admin rail's count badge (adminRailBadges.ts) asks with false and runs neither per-problem read.

DROP FUNCTION IF EXISTS public.declutter_admin_open_problems(boolean);
CREATE OR REPLACE FUNCTION public.declutter_admin_open_problems(p_include_test boolean DEFAULT false, p_with_case boolean DEFAULT true)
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
  buyer_side_note text, buyer_side_photo_paths text[],
  -- CHANGED (DEC-604): each problem's case facts (declutter_admin_problem_case's one row) and its chat and questions
  -- (declutter_admin_problem_talk's rows, in its order), so the card makes one read, not two more per problem.
  case_facts jsonb, talk jsonb)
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
           p.buyer_side_note, p.buyer_side_photo_paths,
           -- CHANGED (DEC-604)
           CASE WHEN p_with_case THEN (SELECT to_jsonb(c) FROM public.declutter_admin_problem_case(p.id) c LIMIT 1) END,
           CASE WHEN p_with_case THEN (SELECT COALESCE(jsonb_agg(to_jsonb(t) - 'ordinality' ORDER BY t.ordinality), '[]'::jsonb)
              FROM public.declutter_admin_problem_talk(p.id) WITH ORDINALITY t) END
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
REVOKE ALL ON FUNCTION public.declutter_admin_open_problems(boolean, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_admin_open_problems(boolean, boolean) TO authenticated, service_role;
