-- SHO-047 follow-up (fix queue 12-03, Q1-08): a paused shop's photos went blank for every member but its owner.
--
-- 20261209084126 stopped handing a member the storage path of another member's shop photo (the path starts with the
-- owner's user id). The app now asks the shop-photo function for those photos by id, and that function asks
-- shops_public_photo_path, which served a photo only while shop_link_visible was true. shop_link_visible requires
-- NOT paused. But a switched-on member still sees a paused shop (shop_visible_to, 20261207103734): Browse lists it
-- with its paused label, shops_get_shop opens the page with its paused notice, and shops_shop_items returns its live
-- items. So every logo, cover, gallery and item photo of a paused shop answered 404 and showed as a placeholder.
--
-- Now shops_public_photo_path serves a photo by id while:
--   * the Shops switch is on for anyone (audience 'testers' or 'everyone'), and
--   * the shop passes shop_state_ok (not hidden, not closed, owner in good standing, no test shop while seeds are
--     hidden), OR it is a test shop that passes the same rule apart from the seed clause, and
--   * for an item photo, the item is live and the shop sells (unchanged).
-- Paused no longer matters here. A paused shop's photo ids reach only members who can already see that shop:
-- shops_public_shop (the signed-out link page) answers NULL for a paused shop through shop_link_visible, which is
-- left as it is, so the link page and its preview card still never show a paused shop.
--
-- Test shops: a test shop's photo ids reach only the accounts that see test shops (and its owner), so a photo of
-- one is served by id too. Without that, test accounts saw placeholders on every test shop while the launch switch
-- hides seed data. The shop-photo function has no signed-in viewer to ask, and the id is a random uuid that the
-- public page never hands out, so this shows no test shop to the public.
--
-- Restated whole from its newest definition (20261019042744_shops_public_page.sql), changes marked CHANGED. Grants
-- restated as they were (service_role only). REPLAY-SAFE: CREATE OR REPLACE; REVOKE/GRANT are idempotent. PGlite
-- proof: src/test/pglite/shopsOwnerIdOwnerOnly.pglite.mjs (PHOTO_MIGRATION=skip RED on the paused case).

-- Newest: 20261019042744_shops_public_page.sql.
CREATE OR REPLACE FUNCTION public.shops_public_photo_path(p_photo_id uuid, p_kind text)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
  SELECT CASE p_kind
    WHEN 'shop' THEN (
      SELECT ph.storage_path FROM public.shop_photos ph
        JOIN public.shops s ON s.id = ph.shop_id
       -- CHANGED: the member rule, not shop_link_visible (which also refuses a paused shop).
       WHERE ph.id = p_photo_id
         AND EXISTS (SELECT 1 FROM public.feature_switches f
                      WHERE f.key = 'shops' AND f.audience IN ('testers', 'everyone'))
         AND (public.shop_state_ok(s.id)
              OR (s.is_seed AND s.hidden_at IS NULL AND s.closed_at IS NULL
                  AND public.shop_owner_in_good_standing(s.owner_id))))
    WHEN 'item' THEN (
      SELECT ph.storage_path FROM public.shop_item_photos ph
        JOIN public.shop_items i ON i.id = ph.item_id
        JOIN public.shops s ON s.id = i.shop_id
       WHERE ph.id = p_photo_id AND i.status = 'live' AND s.offers_selling
         -- CHANGED: the same member rule as a shop photo above.
         AND EXISTS (SELECT 1 FROM public.feature_switches f
                      WHERE f.key = 'shops' AND f.audience IN ('testers', 'everyone'))
         AND (public.shop_state_ok(s.id)
              OR (s.is_seed AND s.hidden_at IS NULL AND s.closed_at IS NULL
                  AND public.shop_owner_in_good_standing(s.owner_id))))
  END;
$fn$;
REVOKE ALL ON FUNCTION public.shops_public_photo_path(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.shops_public_photo_path(uuid, text) TO service_role;
COMMENT ON FUNCTION public.shops_public_photo_path(uuid, text) IS
  'SH2b + SHO-047: storage path of one photo, by id, while its shop is one a member may see (Shops on for anyone, '
  'shop_state_ok or a test shop passing it apart from the seed clause; an item photo only while live on a selling '
  'shop). Paused shops included: their ids reach only members who see the shop. For the shop-photo edge function '
  '(service_role only). Clients never get it: the path names the owner''s user id.';
