-- FTUD-61 / FTUD-62 / FTUD-63 (first-time-user Declutter audit 12-11, admin side). Four admin-only reads and one
-- admin write, so a new admin can work shipped orders and seller managers from Admin > Declutter and Users:
--   declutter_admin_order_extras(p_order_ids)    read: for the orders an admin screen already shows (Problems, Find an
--       order), the shipment (carrier USPS, service, tracking code, tracking status, label state, handed to the
--       carrier, delivered, last tracking update), the ship-by time, and the manager who had a share in the sale with
--       that share in cents. Admins only. Nothing about the buyer's address.
--   declutter_admin_shipping_trouble(p_include_test)  read: shipped orders in trouble: the label failed, the ship-by
--       time passed with no carrier scan, or no tracking update for 5 days while in the mail. Test data left out.
--   declutter_admin_claimable_orders(p_include_test)  read: shipped orders refunded as lost or damaged (the same rule
--       declutter_admin_record_ship_claim applies) with no claim recorded yet, so the claims card lists them.
--   declutter_admin_member_managers(p_user_id)   read: every manager grant where the member is the seller or the
--       manager, newest first, with the other person's name, the share and its dates.
--   declutter_admin_end_manager_grant(p_grant_id, p_reason)  write: an admin ends an offered or active grant (an admin
--       who is one of the two people is refused), audited in admin_audit_log, both people told. Sales already paid
--       keep their locked share (declutter_order_manager_shares), as when either person ends it.
-- Each refuses a non-admin (42501 not_admin). No money moves here. No shipping edge function is touched.
-- Proof: src/test/pglite/declutterAdminShippingAndManagersFtudH8.pglite.mjs (applied 3x; NEW_MIGRATION=skip is red).
-- REPLAY-SAFETY: five new functions, CREATE OR REPLACE, no DDL on tables.

CREATE OR REPLACE FUNCTION public.declutter_admin_order_extras(p_order_ids uuid[])
RETURNS TABLE(order_id uuid, service text, tracking_code text, tracking_status text, label_state text,
  accepted_at timestamptz, delivered_at timestamptz, last_update_at timestamptz, ship_by timestamptz,
  manager_id uuid, manager_name text, manager_share_cents integer)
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
    SELECT o.id, s.service, s.tracking_code, s.tracking_status, s.label_state, s.accepted_at, s.delivered_at, s.updated_at,
           CASE WHEN o.handover = 'ship' AND o.paid_at IS NOT NULL THEN public.declutter_ship_by(o.paid_at) END,
           ms.manager_id,
           CASE WHEN ms.manager_id IS NULL THEN NULL ELSE public.member_display_name(mp.full_name) END,
           CASE WHEN ms.order_id IS NULL THEN NULL ELSE public.declutter_manager_share_cents(o.id) END
      FROM public.declutter_orders o
      LEFT JOIN LATERAL (
        SELECT x.* FROM public.shipments x WHERE x.declutter_order_id = o.id ORDER BY x.created_at DESC, x.id LIMIT 1
      ) s ON true
      LEFT JOIN public.declutter_order_manager_shares ms ON ms.order_id = o.id
      LEFT JOIN public.profiles mp ON mp.user_id = ms.manager_id
     WHERE o.id = ANY ((COALESCE(p_order_ids, '{}'::uuid[]))[1:200]);
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_admin_order_extras(uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_admin_order_extras(uuid[]) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.declutter_admin_shipping_trouble(p_include_test boolean DEFAULT false)
RETURNS TABLE(order_id uuid, trouble text, since timestamptz, items text, seller_id uuid, seller_name text,
  tracking_code text, tracking_status text)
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
    SELECT t.id, t.trouble, t.since, public.declutter_order_items_named(t.id), t.seller_id,
           CASE WHEN t.seller_id IS NULL THEN NULL ELSE public.member_display_name(sp.full_name) END,
           t.tracking_code, t.tracking_status
      FROM (
        SELECT o.id, o.seller_id, s.tracking_code, s.tracking_status,
               CASE WHEN s.label_state = 'failed' THEN 'label_failed'
                    WHEN s.accepted_at IS NULL AND now() >= public.declutter_ship_by(o.paid_at) THEN 'ship_by_missed'
                    WHEN s.accepted_at IS NOT NULL AND s.delivered_at IS NULL
                         AND s.tracking_status IS DISTINCT FROM 'delivered'
                         AND s.updated_at < now() - interval '5 days' THEN 'no_scan'
               END AS trouble,
               CASE WHEN s.label_state = 'failed' THEN s.updated_at
                    WHEN s.accepted_at IS NULL THEN public.declutter_ship_by(o.paid_at)
                    ELSE s.updated_at END AS since
          FROM public.declutter_orders o
          LEFT JOIN LATERAL (
            SELECT x.* FROM public.shipments x WHERE x.declutter_order_id = o.id ORDER BY x.created_at DESC, x.id LIMIT 1
          ) s ON true
         WHERE o.handover = 'ship' AND o.status = 'paid' AND o.paid_at IS NOT NULL
           -- Owner rule: test data never shows on a real admin screen unless the admin asks for it.
           AND (COALESCE(p_include_test, false)
                OR (o.is_seed IS NOT TRUE AND NOT public.is_test_subject(o.buyer_id) AND NOT public.is_test_subject(o.seller_id)))
      ) t
      LEFT JOIN public.profiles sp ON sp.user_id = t.seller_id
     WHERE t.trouble IS NOT NULL
     ORDER BY t.since, t.id
     LIMIT 200;
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_admin_shipping_trouble(boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_admin_shipping_trouble(boolean) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.declutter_admin_claimable_orders(p_include_test boolean DEFAULT false)
RETURNS TABLE(order_id uuid, items text, seller_id uuid, seller_name text, total_cents integer, refunded_at timestamptz,
  problem_reason text, tracking_code text)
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
    SELECT o.id, public.declutter_order_items_named(o.id), o.seller_id,
           CASE WHEN o.seller_id IS NULL THEN NULL ELSE public.member_display_name(sp.full_name) END,
           o.total_cents,
           (SELECT max(COALESCE(r.executed_at, r.created_at)) FROM public.declutter_refunds r WHERE r.order_id = o.id),
           (SELECT p.reason FROM public.declutter_problems p WHERE p.order_id = o.id ORDER BY p.created_at DESC, p.id DESC LIMIT 1),
           s.tracking_code
      FROM public.declutter_orders o
      JOIN LATERAL (
        SELECT x.tracking_code FROM public.shipments x WHERE x.declutter_order_id = o.id ORDER BY x.created_at DESC, x.id LIMIT 1
      ) s ON true
      LEFT JOIN public.profiles sp ON sp.user_id = o.seller_id
     WHERE o.handover = 'ship'
       -- The rule declutter_admin_record_ship_claim applies: refunded, or handed over with a not-as-described refund.
       AND (o.status = 'refunded' OR (o.status = 'handed_over' AND EXISTS (
             SELECT 1 FROM public.declutter_refunds r WHERE r.order_id = o.id AND r.reason = 'not_as_described')))
       AND NOT EXISTS (SELECT 1 FROM public.shipping_claim_payouts c WHERE c.order_id = o.id)
       AND (COALESCE(p_include_test, false)
            OR (o.is_seed IS NOT TRUE AND NOT public.is_test_subject(o.buyer_id) AND NOT public.is_test_subject(o.seller_id)))
     ORDER BY 6 DESC NULLS LAST, o.id
     LIMIT 100;
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_admin_claimable_orders(boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_admin_claimable_orders(boolean) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.declutter_admin_member_managers(p_user_id uuid)
RETURNS TABLE(grant_id uuid, role text, other_id uuid, other_name text, status text, share_type text,
  share_pct integer, share_cents integer, since timestamptz, ended_at timestamptz)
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
    SELECT g.id,
           CASE WHEN g.seller_id = p_user_id THEN 'managed_by' ELSE 'manages' END,
           CASE WHEN g.seller_id = p_user_id THEN g.manager_id ELSE g.seller_id END,
           public.member_display_name(op.full_name),
           g.status, g.share_type, g.share_pct, g.share_cents,
           COALESCE(g.responded_at, g.created_at), g.ended_at
      FROM public.declutter_manager_grants g
      LEFT JOIN public.profiles op ON op.user_id = CASE WHEN g.seller_id = p_user_id THEN g.manager_id ELSE g.seller_id END
     WHERE p_user_id IN (g.seller_id, g.manager_id)
     ORDER BY (g.status IN ('offered', 'active')) DESC, g.created_at DESC, g.id
     LIMIT 50;
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_admin_member_managers(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_admin_member_managers(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.declutter_admin_end_manager_grant(p_grant_id uuid, p_reason text)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_reason text := btrim(COALESCE(p_reason, ''));
  v_g public.declutter_manager_grants%ROWTYPE;
BEGIN
  IF v_uid IS NULL OR NOT public.has_role(v_uid, 'admin'::public.app_role) THEN
    RAISE EXCEPTION 'not_admin' USING ERRCODE = '42501';
  END IF;
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  IF char_length(v_reason) NOT BETWEEN 1 AND 500 THEN
    RAISE EXCEPTION 'invalid_note' USING ERRCODE = '22023', HINT = 'Say why you are ending it, in under 500 characters.';
  END IF;
  SELECT * INTO v_g FROM public.declutter_manager_grants WHERE id = p_grant_id FOR UPDATE;
  IF v_g.id IS NULL THEN
    RAISE EXCEPTION 'not_found' USING ERRCODE = 'PT404';
  END IF;
  IF v_uid IN (v_g.seller_id, v_g.manager_id) THEN
    RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501', HINT = 'Another admin must end a grant you are part of.';
  END IF;
  -- A second tap, or one of the two people ended it first: the end state is the one asked for.
  IF v_g.status NOT IN ('offered', 'active') THEN
    RETURN v_g.status;
  END IF;
  UPDATE public.declutter_manager_grants
     SET status = 'ended', ended_at = now(), ended_by = v_uid, updated_at = now()
   WHERE id = p_grant_id;
  INSERT INTO public.admin_audit_log (admin_id, action, target_type, target_id, details)
  VALUES (v_uid, 'declutter_manager_grant_ended', 'declutter_manager_grant', p_grant_id::text,
          jsonb_build_object('seller_id', v_g.seller_id, 'manager_id', v_g.manager_id, 'was', v_g.status, 'reason', v_reason));
  PERFORM public.declutter_notify(v_g.seller_id, 'declutter_listings', 'Louisiana Helpr ended a Declutter manager',
    format('Our team ended %s''s access to manage your Declutter. Sales already paid for still go through. Questions? Reply from Help.',
           public.declutter_manager_first_name(v_g.manager_id)),
    '/declutter?tab=selling', NULL);
  PERFORM public.declutter_notify(v_g.manager_id, 'declutter_listings', 'Louisiana Helpr ended your Declutter access',
    format('Our team ended your access to manage %s''s Declutter. Shares on sales already paid for still go through. Questions? Reply from Help.',
           public.declutter_manager_first_name(v_g.seller_id)),
    '/declutter?tab=selling', NULL);
  RETURN 'ended';
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_admin_end_manager_grant(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_admin_end_manager_grant(uuid, text) TO authenticated, service_role;
