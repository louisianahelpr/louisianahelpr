-- DEC-569 (fix queue 12-03, packet Q1-05): a sold Declutter listing that fails its check (or never gets one) puts a
-- payout hold on the seller and tells every admin "lift the hold to pay them, or refund the buyer"
-- (declutter_record_ai_check and declutter_hold_unchecked_listings, 20261109224952). The hold can now be seen and
-- lifted on Payouts ("Other payout holds"), but no admin screen could refund the buyer for that order: an admin can
-- only decide a problem, and only members open problems. Nothing listed the sale itself either.
--
-- Admin > Declutter gets a "Sales waiting on a check" card fed by three admin-only functions:
--   declutter_admin_flagged_sales(p_include_test)  read: every reserved, sold or completed listing whose check flagged
--       it (or never finished) with no admin approval since, on a paid or handed-over order. Test data left out by
--       default. 'completed' (DEC-569 review): declutter_complete_handover (20261120184430) moves the order to
--       'handed_over' and its items from 'sold' to 'completed', and nothing stops the handover while the check's hold
--       is on, so a handed-over sale is the usual case. All three functions accept the same three item states.
--   declutter_admin_flagged_sale_looks_fine(p_item_id)  "Looks fine: pay the seller": marks the listing approved
--       (admin_approved_at, the same column the held-listing review sets) and, when the seller's hold is this
--       check's hold and no other flagged sale of theirs is waiting, lifts it through admin_release_payout_hold
--       (audited there; the app then tells Stripe, as every Release does). An admin's own hold is never lifted here.
--   declutter_admin_flagged_sale_to_problem(p_item_id)  "Refund the buyer": opens a problem on the order
--       (reporter_side 'system', reason 'other', a note both sides may read: no flag in it) so the existing Problems card decides the
--       refund and whose fault it was, with every rule it already has. No new refund code.
-- Each refuses a non-admin (42501 not_admin) and a sale the admin is part of. Writes go in admin_audit_log.
-- Proof: src/test/pglite/declutterAdminSalesWaitingOnACheck.pglite.mjs (applied 3x; NEW_MIGRATION=skip is red).
-- Money/authz: needs lh-money-escrow and lh-authz-rls review.
-- REPLAY-SAFETY: three new functions, CREATE OR REPLACE, no DDL on tables.

CREATE OR REPLACE FUNCTION public.declutter_admin_flagged_sales(p_include_test boolean DEFAULT false)
RETURNS TABLE(item_id uuid, order_id uuid, title text, photo_path text, flag text, flagged_at timestamptz,
  order_status text, total_cents integer, paid_at timestamptz, buyer_name text, seller_id uuid, seller_name text,
  seller_on_hold boolean, problem_open boolean)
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
    SELECT i.id, o.id, i.title,
           (SELECT ph.storage_path FROM public.declutter_item_photos ph WHERE ph.item_id = i.id ORDER BY ph.position LIMIT 1),
           pv.ai_flag_reason, pv.ai_checked_at, o.status, o.total_cents, o.paid_at,
           CASE WHEN o.buyer_id IS NULL THEN NULL ELSE public.member_display_name(bp.full_name) END,
           i.seller_id,
           CASE WHEN i.seller_id IS NULL THEN NULL ELSE public.member_display_name(sp.full_name) END,
           EXISTS (SELECT 1 FROM public.payout_holds h WHERE h.helper_id = i.seller_id),
           EXISTS (SELECT 1 FROM public.declutter_problems p WHERE p.order_id = o.id AND p.status = 'open')
      FROM public.declutter_items i
      JOIN public.declutter_item_private pv ON pv.item_id = i.id
      JOIN LATERAL (
        SELECT c.order_id FROM public.declutter_cart_items c
         WHERE c.item_id = i.id AND c.status IN ('in_cart', 'paid') AND c.order_id IS NOT NULL
         ORDER BY c.created_at DESC LIMIT 1
      ) line ON true
      JOIN public.declutter_orders o ON o.id = line.order_id
      LEFT JOIN public.profiles bp ON bp.user_id = o.buyer_id
      LEFT JOIN public.profiles sp ON sp.user_id = i.seller_id
     WHERE i.status IN ('reserved', 'sold', 'completed')
       AND pv.ai_flag_reason IS NOT NULL
       AND (i.admin_approved_at IS NULL OR i.admin_approved_at < pv.ai_checked_at)
       AND o.status IN ('paid', 'handed_over')
       -- Owner rule: test data never shows on a real admin screen unless the admin asks for it.
       AND (COALESCE(p_include_test, false)
            OR (o.is_seed IS NOT TRUE AND NOT public.is_test_subject(o.buyer_id) AND NOT public.is_test_subject(i.seller_id)))
     ORDER BY pv.ai_checked_at, i.id
     LIMIT 500;
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_admin_flagged_sales(boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_admin_flagged_sales(boolean) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.declutter_admin_flagged_sale_looks_fine(p_item_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_item record;
  v_order public.declutter_orders;
  v_hold text;
  v_others integer;
  v_released boolean := false;
BEGIN
  IF v_uid IS NULL OR NOT public.has_role(v_uid, 'admin'::public.app_role) THEN
    RAISE EXCEPTION 'not_admin' USING ERRCODE = '42501';
  END IF;
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  SELECT i.id, i.seller_id, i.status, i.title, i.admin_approved_at, pv.ai_flag_reason, pv.ai_checked_at INTO v_item
    FROM public.declutter_items i JOIN public.declutter_item_private pv ON pv.item_id = i.id
   WHERE i.id = p_item_id FOR UPDATE OF i;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'item_not_found' USING ERRCODE = 'PT404';
  END IF;
  SELECT o.* INTO v_order FROM public.declutter_cart_items c JOIN public.declutter_orders o ON o.id = c.order_id
   WHERE c.item_id = p_item_id AND c.status IN ('in_cart', 'paid') ORDER BY c.created_at DESC LIMIT 1;
  IF v_uid IN (v_item.seller_id, v_order.buyer_id) THEN
    RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501', HINT = 'Another admin must decide a sale you are part of.';
  END IF;
  -- Already cleared (another admin, or a second tap): the end state is the one asked for.
  IF v_item.ai_flag_reason IS NULL OR v_item.status NOT IN ('reserved', 'sold', 'completed')
     OR (v_item.admin_approved_at IS NOT NULL AND v_item.admin_approved_at >= v_item.ai_checked_at) THEN
    RETURN jsonb_build_object('result', 'not_waiting', 'released', false, 'seller_id', v_item.seller_id);
  END IF;
  -- An open problem on the order decides the money: it is decided there first.
  IF EXISTS (SELECT 1 FROM public.declutter_problems p WHERE p.order_id = v_order.id AND p.status = 'open') THEN
    RAISE EXCEPTION 'problem_open' USING ERRCODE = '55000', HINT = 'This order has an open problem. Decide it in Problems.';
  END IF;
  UPDATE public.declutter_items SET admin_approved_at = now(), updated_at = now() WHERE id = p_item_id;
  INSERT INTO public.admin_audit_log (admin_id, action, target_type, target_id, details)
  VALUES (v_uid, 'declutter_flagged_sale_cleared', 'declutter_item', p_item_id::text,
          jsonb_build_object('order_id', v_order.id, 'flag', v_item.ai_flag_reason));
  -- The seller's other flagged sales still waiting (the same rows the list shows) keep the hold on.
  SELECT count(*) INTO v_others
    FROM public.declutter_items i JOIN public.declutter_item_private pv ON pv.item_id = i.id
    JOIN LATERAL (
      SELECT c.order_id FROM public.declutter_cart_items c
       WHERE c.item_id = i.id AND c.status IN ('in_cart', 'paid') AND c.order_id IS NOT NULL
       ORDER BY c.created_at DESC LIMIT 1
    ) line ON true
    JOIN public.declutter_orders o ON o.id = line.order_id
   WHERE i.seller_id = v_item.seller_id AND i.id <> p_item_id AND i.status IN ('reserved', 'sold', 'completed')
     AND pv.ai_flag_reason IS NOT NULL AND (i.admin_approved_at IS NULL OR i.admin_approved_at < pv.ai_checked_at)
     AND o.status IN ('paid', 'handed_over');
  SELECT h.reason INTO v_hold FROM public.payout_holds h WHERE h.helper_id = v_item.seller_id;
  -- Only the hold a check put on (its reason starts "Declutter: the automatic check"); an admin's own hold stays.
  IF v_others = 0 AND v_hold LIKE 'Declutter: the automatic check%' THEN
    v_released := COALESCE(public.admin_release_payout_hold(v_item.seller_id), false);
  END IF;
  RETURN jsonb_build_object('result', 'cleared', 'released', v_released, 'seller_id', v_item.seller_id,
                            'still_on_hold', EXISTS (SELECT 1 FROM public.payout_holds h WHERE h.helper_id = v_item.seller_id));
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_admin_flagged_sale_looks_fine(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_admin_flagged_sale_looks_fine(uuid) TO authenticated, service_role;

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
          'Louisiana Helpr is taking a second look at this item before the sale goes ahead. The money stays held until we decide.',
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
    format('Our team is looking at "%s" before this sale goes ahead. The money stays held until we decide. You can add your side on the order.', v_item.title),
    '/declutter?tab=buying', o.seller_id);
  PERFORM public.declutter_notify(o.seller_id, 'declutter_refunds', 'Louisiana Helpr is looking at this order',
    format('Our team is looking at "%s" before this sale goes ahead. The money stays held until we decide. You can add your side on the order.', v_item.title),
    '/declutter?tab=selling', o.buyer_id);
  RETURN v_problem;
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_admin_flagged_sale_to_problem(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_admin_flagged_sale_to_problem(uuid) TO authenticated, service_role;
