-- Fix queue 12-03, packet Q1-06, review follow-up for DEC-155 (Declutter porch: the photo from a missed pickup).
--
-- What was wrong: 20261203175522 fixed the money bug. When the porch seller reports that the buyer missed the pickup,
-- set_out_* is cleared so the rebooked pickup needs a new porch photo, and the old photo path is kept in
-- declutter_handovers.missed_set_out_photo_path. But the admin's problem case reads the seller's porch photo from
-- declutter_admin_open_problems, which returned only set_out_photo_path, now NULL. So if the buyer later reports a
-- problem on that order, admin no longer sees the porch photo from the missed day: evidence the fix had removed from
-- the dispute screen.
--
-- What this does: declutter_admin_open_problems is restated from its newest definition (20261029231235) with one more
-- result column, h.missed_set_out_photo_path (marked "Q1-06 review"). Everything else is the same: admin only
-- (not_admin), test orders only with p_include_test, the same grants. The admin's problem case
-- (DeclutterProblemCase.tsx) shows it in the seller's column as "Porch photo (missed pickup)".
-- The file itself stays readable by admin: declutter_handover_photo_access gives an admin read on every
-- <uid>/declutter/handover/<order>/<file> path (newest: 20261112060000), and declutter_handover_photo_unattached counts
-- missed_set_out_photo_path (20261203175522), so the seller cannot delete it.
-- Replay-safe: DROP FUNCTION IF EXISTS + CREATE. Proof: src/test/pglite/declutterAdminMissedPorchPhoto.pglite.mjs.

-- DESTRUCTIVE-DDL-ACK: DROP FUNCTION public.declutter_admin_open_problems(boolean)
-- ACK-REASON: re-created right below with the same argument and one more result column, missed_set_out_photo_path (a
-- new return type cannot be made with CREATE OR REPLACE).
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
  missed_set_out_photo_path text)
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
           h.missed_set_out_photo_path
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
     ORDER BY p.created_at, p.id;
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_admin_open_problems(boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_admin_open_problems(boolean) TO authenticated, service_role;
