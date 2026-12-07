-- DEC-570 (fix queue 12-03, packet Q1-05): no admin screen could look up a Declutter order, so "where's my refund?" or
-- "where's my payout?" had no answer. Admin Declutter showed only held listings and open problems, the problem card
-- showed "Order 3f2a9c1d" with nothing behind it, and the shipping-claim and return-label forms asked the admin to
-- paste the order's full id, which no admin screen showed.
--
-- declutter_admin_orders(p_query, p_include_test) (new, read-only): up to 50 orders, newest first, matching the
-- buyer's or seller's name or email, an item title, or the start of the order id (4+ characters). Each row has the
-- full order id, its items, status, how it is handed over, both people (ids for the People link, names as the app
-- shows them), what was paid, what was refunded (total, the newest refund's status and date), the payout (status,
-- amount, sent date, Stripe transfer id) and the newest problem (status, decision). A blank or 1-character search
-- returns nothing. Test orders and test accounts are left out unless the admin asks.
-- Admins only (has_role 'admin', 42501 'not_admin'). STABLE SECURITY DEFINER, search_path pinned; REVOKE FROM PUBLIC,
-- anon. Admin-only personal data (names, emails searched, never returned): needs lh-authz-rls review.
-- Proof: src/test/pglite/declutterAdminOrderLookup.pglite.mjs (applied 3x; NEW_MIGRATION=skip is red).
-- REPLAY-SAFETY: one new function, CREATE OR REPLACE, no DDL on tables.

CREATE OR REPLACE FUNCTION public.declutter_admin_orders(p_query text, p_include_test boolean DEFAULT false)
RETURNS TABLE(order_id uuid, created_at timestamptz, paid_at timestamptz, status text, handover text, items text,
  buyer_id uuid, buyer_name text, seller_id uuid, seller_name text, total_cents integer,
  refunded_cents integer, refund_status text, refunded_at timestamptz,
  payout_status text, payout_cents integer, payout_sent_at timestamptz, payout_transfer_id text,
  problem_status text, problem_decision text)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_q text := lower(btrim(COALESCE(p_query, '')));
  v_like text;
  v_id_prefix boolean;
BEGIN
  IF NOT public.has_role((SELECT auth.uid()), 'admin'::public.app_role) THEN
    RAISE EXCEPTION 'not_admin' USING ERRCODE = '42501';
  END IF;
  IF char_length(v_q) < 2 THEN
    RETURN;
  END IF;
  v_like := '%' || replace(replace(replace(v_q, '\', '\\'), '%', '\%'), '_', '\_') || '%';
  v_id_prefix := v_q ~ '^[0-9a-f-]{4,36}$';
  RETURN QUERY
    SELECT o.id, o.created_at, o.paid_at, o.status, o.handover, public.declutter_order_items_named(o.id),
           o.buyer_id,
           CASE WHEN o.buyer_id IS NULL THEN NULL ELSE public.member_display_name(bp.full_name) END,
           o.seller_id,
           CASE WHEN o.seller_id IS NULL THEN NULL ELSE public.member_display_name(sp.full_name) END,
           o.total_cents,
           rf.cents, rf.status, rf.at,
           py.status, py.amount_cents, py.executed_at, py.stripe_transfer_id,
           pr.status, pr.decision
      FROM public.declutter_orders o
      LEFT JOIN public.profiles bp ON bp.user_id = o.buyer_id
      LEFT JOIN public.profiles sp ON sp.user_id = o.seller_id
      LEFT JOIN public.declutter_payouts py ON py.order_id = o.id
      LEFT JOIN LATERAL (
        SELECT sum(r.refund_cents)::integer AS cents,
               (array_agg(r.status ORDER BY r.created_at DESC, r.id DESC))[1] AS status,
               max(COALESCE(r.executed_at, r.created_at)) AS at
          FROM public.declutter_refunds r WHERE r.order_id = o.id
      ) rf ON true
      LEFT JOIN LATERAL (
        SELECT p.status, p.decision FROM public.declutter_problems p WHERE p.order_id = o.id
         ORDER BY p.created_at DESC, p.id DESC LIMIT 1
      ) pr ON true
     WHERE o.status <> 'awaiting_payment'
       AND ((v_id_prefix AND o.id::text LIKE v_q || '%')
            OR lower(COALESCE(bp.full_name, '')) LIKE v_like
            OR lower(COALESCE(sp.full_name, '')) LIKE v_like
            OR EXISTS (SELECT 1 FROM auth.users u WHERE u.id IN (o.buyer_id, o.seller_id) AND lower(COALESCE(u.email, '')) LIKE v_like)
            OR EXISTS (SELECT 1 FROM public.declutter_cart_items c JOIN public.declutter_items i ON i.id = c.item_id
                        WHERE c.order_id = o.id AND lower(COALESCE(i.title, '')) LIKE v_like))
       -- Owner rule: test data never shows on a real admin screen unless the admin asks for it.
       AND (COALESCE(p_include_test, false)
            OR (o.is_seed IS NOT TRUE AND NOT public.is_test_subject(o.buyer_id) AND NOT public.is_test_subject(o.seller_id)))
     ORDER BY o.created_at DESC, o.id
     LIMIT 50;
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_admin_orders(text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_admin_orders(text, boolean) TO authenticated, service_role;
