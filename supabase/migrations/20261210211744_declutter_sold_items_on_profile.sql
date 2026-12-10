-- Owner 12-10: "on my helpr account all my sold things should show on my profile."
--
-- Before this, a member's profile showed only "N sold", and that number counted Declutter sales handed over in the app.
-- Items the seller closed with "Sold elsewhere" (status 'sold_elsewhere', e.g. sold on another app) were on the profile
-- nowhere: measured on prod 12-10, 36 such items from one seller, 0 counted.
--
-- 1. declutter_seller_sold_count: restated from 20261208040000_declutter_reviews_badges_close_and_notify.sql with only
--    its RETURN changed (CHANGED below): the Declutter-sale lines it counted, PLUS the seller's items marked sold
--    elsewhere (not test data, priced above $0). Its gates (switch, signed in, test seller, ban, under 13, block) are
--    unchanged.
-- 2. declutter_seller_sold_items(seller, limit) (NEW, client): the SAME rows, newest first, at most p_limit (1..200,
--    default 12), for the profile's "Sold" grid: the count's gates word for word, then the count's two WHERE clauses
--    word for word (src/test/declutterSoldItemsOnProfile.test.ts holds them equal, so the number and the grid agree).
--    Each row carries ONLY what a stranger already saw on the listing: item id, title, the LISTED price (never what the
--    buyer paid), the sold date and the cover photo's path. Never the buyer, the order, an address or an amount paid.
--    Not links: a sold listing's page stays closed to buyers.
-- A sold-elsewhere item the automatic check flagged (declutter_item_private.ai_flag_reason) is left out unless an admin
-- approved it after that check, so held content never reaches the profile (security review 12-10).
-- Proof: src/test/pglite/declutterSoldItemsOnProfile.pglite.mjs (RED with NEW_MIGRATION=skip, GREEN applied 3x).
-- MONEY: none (reads only). AUTHZ: one new client read (definer-exec-allowlist.json), public-safe columns only.
-- REPLAY-SAFE: CREATE OR REPLACE; grants restated.

CREATE OR REPLACE FUNCTION public.declutter_seller_sold_count(p_seller_id uuid)
RETURNS integer
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
BEGIN
  PERFORM public.require_feature('declutter');
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  IF p_seller_id IS NULL THEN
    RETURN 0;
  END IF;
  IF COALESCE((SELECT p.is_seed FROM public.profiles p WHERE p.user_id = p_seller_id), false)
     AND public.seed_hidden_for(v_uid) THEN
    RETURN 0;
  END IF;
  -- 11-07: a seller the caller has a block with (either way), or who is suspended or removed, reads 0.
  IF NOT EXISTS (SELECT 1 FROM public.profiles p
                  WHERE p.user_id = p_seller_id
                    AND NOT (COALESCE(p.ban_status, 'active') IN ('banned', 'permanently_banned')
                             OR (COALESCE(p.ban_status, 'active') = 'temp_banned' AND (p.auto_suspended_until IS NULL OR p.auto_suspended_until > now())))
                    AND p.under_13_blocked_at IS NULL)
     OR EXISTS (SELECT 1 FROM public.user_blocks b
                 WHERE (b.blocker_id = v_uid AND b.blocked_id = p_seller_id)
                    OR (b.blocker_id = p_seller_id AND b.blocked_id = v_uid)) THEN
    RETURN 0;
  END IF;
  RETURN (SELECT count(*)::integer
            FROM public.declutter_orders o
            JOIN public.declutter_cart_items c ON c.order_id = o.id
           WHERE o.seller_id = p_seller_id AND o.status = 'handed_over' AND c.price_cents > 0
             -- DEC-499: not test data, not a test buyer, not the seller's own second account
             -- (the pickup count's rule, declutter_seller_pickup_count), and not a sale refunded in full.
             AND o.is_seed IS NOT TRUE
             AND o.buyer_id IS NOT NULL
             AND NOT public.is_test_member(o.buyer_id)
             AND NOT public.profile_review_same_person(o.buyer_id, o.seller_id)
             AND NOT EXISTS (SELECT 1 FROM public.declutter_refund_requests rr
                        JOIN public.declutter_refunds rf ON rf.id = rr.refund_id
                       WHERE rr.order_id = o.id AND rr.status = 'agreed'
                         AND rf.refund_cents >= public.declutter_full_refund_cents(o.id)))
       -- CHANGED (owner 12-10): plus the items the seller marked sold elsewhere, as the profile's Sold grid lists them.
       + (SELECT count(*)::integer
            FROM public.declutter_items i
           WHERE i.seller_id = p_seller_id AND i.status = 'sold_elsewhere' AND i.current_price_cents > 0
             AND i.is_seed IS NOT TRUE
             AND NOT EXISTS (SELECT 1 FROM public.declutter_item_private pv WHERE pv.item_id = i.id AND pv.ai_flag_reason IS NOT NULL
                  AND (i.admin_approved_at IS NULL OR pv.ai_checked_at IS NULL OR i.admin_approved_at < pv.ai_checked_at)));
END;
$fn$;

REVOKE ALL ON FUNCTION public.declutter_seller_sold_count(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_seller_sold_count(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.declutter_seller_sold_items(p_seller_id uuid, p_limit integer DEFAULT 12)
RETURNS TABLE (item_id uuid, title text, price_cents integer, sold_at timestamptz, cover_path text)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
#variable_conflict use_column
DECLARE
  v_uid uuid := (SELECT auth.uid());
BEGIN
  PERFORM public.require_feature('declutter');
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  IF p_seller_id IS NULL THEN
    RETURN;
  END IF;
  -- declutter_seller_sold_count's gates, word for word: where it reads 0, this lists nothing.
  IF COALESCE((SELECT p.is_seed FROM public.profiles p WHERE p.user_id = p_seller_id), false)
     AND public.seed_hidden_for(v_uid) THEN
    RETURN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.profiles p
                  WHERE p.user_id = p_seller_id
                    AND NOT (COALESCE(p.ban_status, 'active') IN ('banned', 'permanently_banned')
                             OR (COALESCE(p.ban_status, 'active') = 'temp_banned' AND (p.auto_suspended_until IS NULL OR p.auto_suspended_until > now())))
                    AND p.under_13_blocked_at IS NULL)
     OR EXISTS (SELECT 1 FROM public.user_blocks b
                 WHERE (b.blocker_id = v_uid AND b.blocked_id = p_seller_id)
                    OR (b.blocker_id = p_seller_id AND b.blocked_id = v_uid)) THEN
    RETURN;
  END IF;
  RETURN QUERY
    SELECT s.item_id, s.title, s.price_cents, s.sold_at,
           (SELECT ph.storage_path FROM public.declutter_item_photos ph
             WHERE ph.item_id = s.item_id ORDER BY ph.position, ph.id LIMIT 1) AS cover_path
      FROM (
        -- One row per line the count counts. The price is the one the listing showed, never what the buyer paid.
        -- A line whose listing was deleted (item_id SET NULL, 20261021204947) keeps its own id and its saved title.
        SELECT COALESCE(c.item_id, c.id) AS item_id, COALESCE(i.title, c.item_title) AS title,
               COALESCE(i.current_price_cents, c.list_price_cents) AS price_cents,
               COALESCE(o.handed_over_at, o.closed_at, o.created_at) AS sold_at
          FROM public.declutter_orders o
          JOIN public.declutter_cart_items c ON c.order_id = o.id
          LEFT JOIN public.declutter_items i ON i.id = c.item_id
           WHERE o.seller_id = p_seller_id AND o.status = 'handed_over' AND c.price_cents > 0
             AND o.is_seed IS NOT TRUE
             AND o.buyer_id IS NOT NULL
             AND NOT public.is_test_member(o.buyer_id)
             AND NOT public.profile_review_same_person(o.buyer_id, o.seller_id)
             AND NOT EXISTS (SELECT 1 FROM public.declutter_refund_requests rr
                        JOIN public.declutter_refunds rf ON rf.id = rr.refund_id
                       WHERE rr.order_id = o.id AND rr.status = 'agreed'
                         AND rf.refund_cents >= public.declutter_full_refund_cents(o.id))
        UNION ALL
        SELECT i.id, i.title, i.current_price_cents, i.updated_at
          FROM public.declutter_items i
           WHERE i.seller_id = p_seller_id AND i.status = 'sold_elsewhere' AND i.current_price_cents > 0
             AND i.is_seed IS NOT TRUE
             AND NOT EXISTS (SELECT 1 FROM public.declutter_item_private pv WHERE pv.item_id = i.id AND pv.ai_flag_reason IS NOT NULL
                  AND (i.admin_approved_at IS NULL OR pv.ai_checked_at IS NULL OR i.admin_approved_at < pv.ai_checked_at))
      ) s
     ORDER BY s.sold_at DESC NULLS LAST, s.item_id
     LIMIT LEAST(GREATEST(COALESCE(p_limit, 12), 1), 200);
END;
$fn$;

REVOKE ALL ON FUNCTION public.declutter_seller_sold_items(uuid, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_seller_sold_items(uuid, integer) TO authenticated, service_role;
