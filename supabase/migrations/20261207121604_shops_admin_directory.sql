-- SHO-444 (fix queue 1203, Q2-05; deep audit Shops 14#10, folds 14#36 and the Recent orders part of 14#30):
-- an admin could not find a shop or an order, see which shops are hidden, or show a hidden shop again.
-- shops_admin_set_hidden takes p_hidden = false, but nothing in the app could reach it, hide was only offered on a
-- member's report, and the "New Shops order" bell (/admin?view=shops) opened a screen that could not show that order.
--
-- shops_admin_directory(p_search, p_hidden_only) is READ ONLY: it backs Admin > Shops orders' "Find a shop or order"
-- card. It returns
--   shops   up to 50 shops (newest first) whose name or owner's name has p_search in it, or that have an order whose
--           id starts with it; with no search, the 50 newest (or, with p_hidden_only, every hidden shop up to 50).
--           Each: open / paused / closed / hidden, the hide reason, date and who hid it, the owner's active Shops
--           strikes and the full ids of its open orders (waiting for the shop or accepted).
--   orders  up to 50 orders, newest first, matching the same search (order id prefix, shop name or buyer name); with
--           no search these are the last 50 orders: the list the "New Shops order" bell lands on.
-- Test rows never show (owner 2026-10-27): a shop or order marked is_seed, or whose owner or buyer is a test
-- (is_seed) member, is left out here, and each row still carries is_seed so the screen drops it too.
-- Admin only (has_role 'admin' is the first statement, else admin_only 42501). SECURITY DEFINER because admins can't
-- read the shops or shop_orders tables (RLS). STABLE; no INSERT/UPDATE/DELETE. Hide and Show again stay
-- shops_admin_set_hidden's (20261206204013: it tells the owner both ways and writes admin_audit_log).
-- p_search is matched as plain text: LIKE's % and _ and \ are escaped.
--
-- REPLAY-SAFETY: CREATE OR REPLACE of a new signature; grants restated after it.
-- Proof: src/test/pglite/shopsAdminDirectory.pglite.mjs (migration 3x; NEW_MIGRATION=skip red).

CREATE OR REPLACE FUNCTION public.shops_admin_directory(p_search text DEFAULT NULL, p_hidden_only boolean DEFAULT false)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_q text := nullif(btrim(coalesce(p_search, '')), '');
  v_like text;
  v_id_prefix text;
BEGIN
  IF v_uid IS NULL OR NOT public.has_role(v_uid, 'admin') THEN
    RAISE EXCEPTION 'admin_only' USING ERRCODE = '42501';
  END IF;
  IF v_q IS NOT NULL THEN
    v_q := left(v_q, 100);
    v_like := '%' || replace(replace(replace(v_q, '\', '\\'), '%', '\%'), '_', '\_') || '%';
    -- An order id or the start of one (4+ hex characters and dashes); anything else is never compared to an id.
    IF lower(v_q) ~ '^[0-9a-f-]{4,36}$' THEN
      v_id_prefix := lower(v_q);
    END IF;
  END IF;
  RETURN jsonb_build_object(
    'shops', (SELECT COALESCE(jsonb_agg(x ORDER BY x.created_at DESC, x.shop_id), '[]'::jsonb) FROM (
      SELECT s.id AS shop_id, s.name AS shop_name, s.owner_id, s.created_at,
             (SELECT pr.full_name FROM public.profiles pr WHERE pr.user_id = s.owner_id) AS owner_name,
             CASE WHEN s.hidden_at IS NOT NULL THEN 'hidden' WHEN s.closed_at IS NOT NULL THEN 'closed'
                  WHEN s.paused THEN 'paused' ELSE 'open' END AS status,
             s.hidden_at, s.hidden_reason,
             (SELECT pr.full_name FROM public.profiles pr WHERE pr.user_id = s.hidden_by) AS hidden_by_name,
             public.shop_active_strike_count(s.owner_id) AS active_strikes,
             COALESCE((SELECT jsonb_agg(o.id::text ORDER BY o.created_at)
                         FROM public.shop_orders o
                        WHERE o.shop_id = s.id AND o.status IN ('held', 'accepted') AND NOT coalesce(o.is_seed, false)
                          AND NOT EXISTS (SELECT 1 FROM public.profiles tp WHERE tp.user_id = o.buyer_id AND tp.is_seed)),
                      '[]'::jsonb) AS open_order_ids,
             s.is_seed
        FROM public.shops s
       WHERE NOT coalesce(s.is_seed, false)
         AND NOT EXISTS (SELECT 1 FROM public.profiles op WHERE op.user_id = s.owner_id AND op.is_seed)
         AND (NOT coalesce(p_hidden_only, false) OR s.hidden_at IS NOT NULL)
         AND (v_q IS NULL
              OR s.name ILIKE v_like
              OR EXISTS (SELECT 1 FROM public.profiles op WHERE op.user_id = s.owner_id AND op.full_name ILIKE v_like)
              OR (v_id_prefix IS NOT NULL
                  AND EXISTS (SELECT 1 FROM public.shop_orders so WHERE so.shop_id = s.id AND so.id::text LIKE v_id_prefix || '%')))
       ORDER BY s.created_at DESC, s.id
       LIMIT 50) x),
    'orders', (SELECT COALESCE(jsonb_agg(x ORDER BY x.created_at DESC, x.order_id), '[]'::jsonb) FROM (
      SELECT o.id AS order_id, o.shop_id, s.name AS shop_name, o.buyer_id,
             (SELECT pr.full_name FROM public.profiles pr WHERE pr.user_id = o.buyer_id) AS buyer_name,
             o.status, o.close_reason, o.captured_at, o.total_cents, o.ready_date, o.fulfillment, o.is_digital,
             o.created_at, (s.hidden_at IS NOT NULL) AS shop_hidden,
             COALESCE((SELECT jsonb_agg(jsonb_build_object('title', l.title, 'quantity', l.quantity) ORDER BY l.title, l.id)
                         FROM public.shop_order_lines l WHERE l.order_id = o.id), '[]'::jsonb) AS lines,
             o.is_seed
        FROM public.shop_orders o
        LEFT JOIN public.shops s ON s.id = o.shop_id
       WHERE NOT coalesce(o.is_seed, false)
         AND NOT EXISTS (SELECT 1 FROM public.profiles tp
                          WHERE tp.user_id IN (o.buyer_id, o.seller_id) AND tp.is_seed)
         AND (v_q IS NULL
              OR s.name ILIKE v_like
              OR EXISTS (SELECT 1 FROM public.profiles bp WHERE bp.user_id = o.buyer_id AND bp.full_name ILIKE v_like)
              OR (v_id_prefix IS NOT NULL AND o.id::text LIKE v_id_prefix || '%'))
       ORDER BY o.created_at DESC, o.id
       LIMIT 50) x));
END;
$fn$;

REVOKE ALL ON FUNCTION public.shops_admin_directory(text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_admin_directory(text, boolean) TO authenticated, service_role;
