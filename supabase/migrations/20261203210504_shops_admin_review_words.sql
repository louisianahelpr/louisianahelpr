-- Shops deep audit 12-03, fix queue Q4-20 (admin screens that touch Shops). Three admin-side fixes.
--   SHO-446 shops_admin_pending_items: DROP + CREATE (one new output column, so the return type changes), VERBATIM from
--        20261112194629 plus hold_reason, the same CASE shops_publish_item (20261108182917) uses to hold an item:
--        ai_flag | text_flag | resent_after_rejection | recent_rejection | ai_not_run. Since the owner's 11-05 decision
--        (live at once when the checks pass) nothing sets admin_approved_at on publish, so approved_items is about 0
--        for every shop and the card read every unflagged held item as "New shop (0 of 3 approved items)", a hold
--        that no longer exists. The card now names the real reason.
--   SHO-451 admin_list_category_suggestions: DROP + CREATE (one new output column), VERBATIM from 20261030015205 plus
--        is_seed = is_test_subject(the suggester). The rows themselves were listed with the test account's name; the
--        card now drops them with withoutTestRows. Test data never shows to the owner (owner 10-25 / 10-27 / 11-04).
--   SHO-455 shop_give_strike: VERBATIM from 20261112083051 plus one rule: a member gets at most one active strike per
--        order. Refunding as "The shop's fault" (problem_shop_fault) and "Strike the shop" (admin_strike) both
--        succeeded on the old (order_id, user_id, reason) key, so one problem order gave the shop 2 of its 3 strikes
--        and two notices. A removed or ended strike does not count, so an admin can still give one after removing it.
--        shops_admin_give_strike already turns a skipped insert into 'strike_exists'.
-- MONEY: none (strike count only). AUTHZ: lh-authz-rls (two admin-only reads gain a column; no grant changes).
-- Proof: src/test/pglite/shopsAdminReviewWords.pglite.mjs (3x; NEW_MIGRATION=skip red).

DROP FUNCTION IF EXISTS public.shops_admin_pending_items();
CREATE OR REPLACE FUNCTION public.shops_admin_pending_items()
 RETURNS TABLE(item_id uuid, shop_id uuid, shop_name text, owner_id uuid, kind text, subtype text, title text, description text, price_cents integer, submitted_at timestamptz, ai_checked_at timestamptz, ai_flag_reason text, text_flag_reason text, approved_items integer, photo_paths text[], owner_last_rejected_at timestamptz, owner_last_rejection_note text, is_seed boolean, hold_reason text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  PERFORM public.require_feature('shops');
  IF NOT public.has_role((SELECT auth.uid()), 'admin'::public.app_role) THEN
    RAISE EXCEPTION 'not_admin' USING ERRCODE = '42501';
  END IF;
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  -- Test data never counts (b62): "approved items" drops test items. The
  -- pending list keeps every item and says which are test (is_seed, S007), so
  -- the owner's card drops them while a test admin's run can still see its own.
  RETURN QUERY
    SELECT i.id, i.shop_id, s.name, i.owner_id, i.kind, i.subtype, i.title, i.description, i.price_cents,
           i.submitted_at, p.ai_checked_at, p.ai_flag_reason, p.text_flag_reason,
           (SELECT count(*)::integer FROM public.shop_items a
             WHERE a.shop_id = i.shop_id AND a.admin_approved_at IS NOT NULL AND a.is_seed IS NOT TRUE),
           (SELECT COALESCE(array_agg(ph.storage_path ORDER BY ph.position), ARRAY[]::text[])
              FROM public.shop_item_photos ph WHERE ph.item_id = i.id),
           rj.created_at, rj.details->>'note',
           -- NEW (S007): a test item, a test shop or a test owner; the card drops it (withoutTestRows).
           (i.is_seed OR s.is_seed OR public.is_test_subject(i.owner_id)),
           -- NEW (SHO-446): why it waits, from the same facts shops_publish_item held it on.
           CASE
             WHEN p.ai_checked_at IS NOT NULL AND p.ai_flag_reason IS NOT NULL THEN 'ai_flag'
             WHEN p.text_flag_reason IS NOT NULL THEN 'text_flag'
             WHEN p.admin_rejected_at IS NOT NULL THEN 'resent_after_rejection'
             WHEN rj.created_at IS NOT NULL THEN 'recent_rejection'
             WHEN p.ai_checked_at IS NULL THEN 'ai_not_run'
           END
      FROM public.shop_items i
      JOIN public.shops s ON s.id = i.shop_id
      LEFT JOIN public.shop_item_private p ON p.item_id = i.id
      LEFT JOIN LATERAL (
        SELECT l.created_at, l.details FROM public.admin_audit_log l
         WHERE l.action = 'shop_item_rejected' AND l.details->>'owner_id' = i.owner_id::text
           AND l.created_at > now() - interval '30 days'
         ORDER BY l.created_at DESC LIMIT 1) rj ON true
     WHERE i.status = 'pending_review'
     ORDER BY i.submitted_at NULLS LAST, i.id
     LIMIT 200;
END;
$function$;
REVOKE ALL ON FUNCTION public.shops_admin_pending_items() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_admin_pending_items() TO authenticated, service_role;

DROP FUNCTION IF EXISTS public.admin_list_category_suggestions(text);
CREATE OR REPLACE FUNCTION public.admin_list_category_suggestions(p_status text DEFAULT 'pending'::text)
 RETURNS TABLE(id uuid, area text, suggestion text, status text, created_at timestamp with time zone, suggester_name text, same_count bigint, reviewed_at timestamp with time zone, admin_note text, is_seed boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  PERFORM public.require_feature('suggest_category');
  IF NOT COALESCE(public.has_role((SELECT auth.uid()), 'admin'::app_role), false) THEN
    RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501';
  END IF;
  IF p_status IS NULL OR p_status NOT IN ('pending', 'approved', 'declined') THEN
    RAISE EXCEPTION 'invalid_status' USING ERRCODE = '22023';
  END IF;
  -- Test data never counts (b62): "N people asked for this" drops test accounts.
  RETURN QUERY
    SELECT s.id, s.suggested_in, s.suggestion, s.status, s.created_at,
           p.full_name::text,
           (SELECT count(*) FROM public.category_suggestions o
             WHERE o.suggested_in = s.suggested_in AND o.normalized = s.normalized
               AND NOT public.is_test_member(o.user_id)),
           s.reviewed_at, s.admin_note,
           -- NEW (SHO-451): a test account's suggestion; the card drops it (withoutTestRows).
           COALESCE(public.is_test_subject(s.user_id), false)
      FROM public.category_suggestions s
      LEFT JOIN public.profiles p ON p.user_id = s.user_id
     WHERE s.status = p_status
     ORDER BY s.created_at DESC
     LIMIT 200;
END;
$function$;
REVOKE ALL ON FUNCTION public.admin_list_category_suggestions(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_list_category_suggestions(text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.shop_give_strike(p_user uuid, p_side text, p_reason text, p_order uuid)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_id uuid;
  v_count integer;
BEGIN
  IF p_user IS NULL THEN
    RETURN NULL;
  END IF;
  -- NEW (SHO-455): one active strike per member per order, whatever the reason.
  IF p_order IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.shop_strikes k
     WHERE k.order_id = p_order AND k.user_id = p_user
       AND k.removed_at IS NULL AND k.expires_at > now()) THEN
    RETURN NULL;
  END IF;
  INSERT INTO public.shop_strikes (user_id, offender_side, reason, order_id, expires_at, is_seed)
  VALUES (p_user, p_side, p_reason, p_order, now() + interval '1 year',
          COALESCE((SELECT o.is_seed FROM public.shop_orders o WHERE o.id = p_order), false))
  ON CONFLICT (order_id, user_id, reason) WHERE order_id IS NOT NULL DO NOTHING
  RETURNING id INTO v_id;
  IF v_id IS NOT NULL THEN
    v_count := public.shop_active_strike_count(p_user);
    -- S046 (Shops audit 11-12): never "4 of 3". Under the limit, the count toward it; at or past it, the count and that
    -- Shops opens again once enough of them end (ShopMyStrikes names the day).
    PERFORM public.declutter_notify(p_user, 'warning', 'Shops strike',
      CASE WHEN v_count < 3
        THEN format('You got a Shops strike (%s of 3). It ends in a year. At 3, Shops closes for you until one ends.', v_count)
        ELSE format('You got a Shops strike. You now have %s, so Shops is closed for you until you are back under 3. Each strike ends a year after it was given.', v_count)
      END
        || ' If this is wrong, contact Louisiana Helpr support.',
      '/shops/orders');
  END IF;
  RETURN v_id;
END;
$fn$;
