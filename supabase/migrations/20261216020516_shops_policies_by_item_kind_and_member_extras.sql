-- Shops deep audit 12-03, Medium/Low lane ml-sho-04 (owner 12-15).
--
-- SHO-160: the "Shop policies" card always said "Your card is held, not charged ... the shop has 24 hours to accept"
--   and the dated-order cancel rule, even for a shop that sells only preorders (paid in full at once) or downloads
--   (paid at Stripe checkout). shops_shop_policies now also says which kinds of order the shop's LIVE items make:
--     has_dated_items  a live item that is neither a download nor a preorder, or custom orders switched on
--                      (both go through the held-card flow the hold and cancel lines describe)
--     has_preorders    a live item with a preorder set (preorder_ready_by)
--     has_downloads    a live download (kind 'digital')
--   The page (shopPolicyLines) shows the hold and cancel lines only with dated items, and its own line for each of
--   the other two. Nothing else changes: same visibility (shop_extras_readable), same two settings.
--
-- SHO-175: shop_extras_readable fell back to shop_link_visible, which requires NOT paused, so a signed-in member on a
--   paused shop's page (which still shows the shop, its items and Message, L48) lost the FAQs and policies exactly
--   when they had questions. A signed-in caller now reads them whenever the shop's page itself is visible to them
--   (shop_visible_to, the rule shops_get_shop uses); a signed-out caller keeps shop_link_visible.
--
-- Restated from their newest (and only) bodies, 20261019072541_shops_faqs.sql. Replay-safe: CREATE OR REPLACE only.
-- PGlite proof: src/test/pglite/shopsPoliciesByItemKind.pglite.mjs.

CREATE OR REPLACE FUNCTION public.shop_extras_readable(p_shop_id uuid)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
BEGIN
  IF p_shop_id IS NULL THEN
    RETURN false;
  END IF;
  IF v_uid IS NOT NULL AND (
       EXISTS (SELECT 1 FROM public.shops s WHERE s.id = p_shop_id AND s.owner_id = v_uid)
       OR COALESCE(public.has_role(v_uid, 'admin'::app_role), false)) THEN
    RETURN EXISTS (SELECT 1 FROM public.shops s WHERE s.id = p_shop_id);
  END IF;
  -- SHO-175: a member reads them wherever the shop's page is shown to them (a paused shop included).
  IF v_uid IS NOT NULL AND COALESCE(public.shop_visible_to(p_shop_id, v_uid), false) THEN
    RETURN true;
  END IF;
  RETURN COALESCE(public.shop_link_visible(p_shop_id), false);
END;
$fn$;
REVOKE ALL ON FUNCTION public.shop_extras_readable(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.shop_extras_readable(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.shops_shop_policies(p_shop_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
BEGIN
  IF NOT public.shop_extras_readable(p_shop_id) THEN
    RETURN NULL;
  END IF;
  RETURN (SELECT jsonb_build_object(
            'cancel_policy', s.cancel_policy,
            'ready_tap_cancel', s.ready_tap_cancel,
            -- SHO-160: which kinds of order the shop's live items make.
            'has_dated_items', COALESCE(s.custom_orders, 'off') <> 'off' OR EXISTS (
               SELECT 1 FROM public.shop_items i
                WHERE i.shop_id = s.id AND i.status = 'live' AND i.kind <> 'digital' AND i.preorder_ready_by IS NULL),
            'has_preorders', EXISTS (
               SELECT 1 FROM public.shop_items i
                WHERE i.shop_id = s.id AND i.status = 'live' AND i.kind <> 'digital' AND i.preorder_ready_by IS NOT NULL),
            'has_downloads', EXISTS (
               SELECT 1 FROM public.shop_items i
                WHERE i.shop_id = s.id AND i.status = 'live' AND i.kind = 'digital'))
            FROM public.shops s WHERE s.id = p_shop_id);
END;
$fn$;
REVOKE ALL ON FUNCTION public.shops_shop_policies(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.shops_shop_policies(uuid) TO anon, authenticated, service_role;
