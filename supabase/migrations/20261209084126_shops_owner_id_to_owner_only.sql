-- SHO-047 (fix queue 12-03, Q1-08): every member who opened a shop got its owner's user id.
--
-- shops_get_shop answered 'owner_id' and the exact pin to every signed-in viewer, and each photo came back as its
-- storage path, which starts with the owner's user id (<uid>/shops/..., <uid>/shop-items/...). shops_browse and
-- shops_shop_items handed out the same paths. The tables said it too: authenticated could SELECT shops.owner_id,
-- pin_lat and pin_lng for every visible shop, shop_items.owner_id for every live item, and every row of shop_photos
-- and shop_item_photos (owner_id and storage_path). With a user id, get_safe_profiles names the person behind a
-- home kitchen, which the public link page was built never to do (shops_public_shop, 20261019042744; Q2207).
--
-- Now:
--   * shops_get_shop: owner_id, pin_lat, pin_lng and each photo's storage_path only for the owner (v_mine). Anyone
--     else gets the photo ids, and the page shows them through the shop-photo function (publicPhotoUrl), as the
--     link page already does.
--   * shops_shop_items: an item photo's storage_path only for the owner; anyone else gets its id.
--   * shops_browse: logo_path and cover_path only on the member's own shop. Two columns at the END, logo_id and
--     cover_id, carry the ids for every card. A RETURNS TABLE shape cannot change under CREATE OR REPLACE, so it is
--     dropped and created again in this transaction with its grants (as 20261207124247 did). Order 8 is still miles.
--   * REVOKE SELECT (owner_id, pin_lat, pin_lng) ON shops and SELECT (owner_id) ON shop_items FROM authenticated. No
--     client reads them (the shop page, Browse and search read RPCs; the other REST reads of shops select one setting
--     by id). The one that filtered on owner_id, fetchOwnShopIdWhilePaused, now calls shops_own_open_shop_id below.
--   * shop_photos and shop_item_photos: a member reads only their OWN rows by REST (the owner-folder storage delete
--     policies read these tables for the caller's own files only, so they still see every attached photo of the
--     caller). Every other photo is read through the RPCs above.
--   * NEW shops_own_open_shop_id(): the caller's own open shop id with no Shops switch check, for the dashboard that
--     finishes open orders while Shops is off for the member (SHO-004). It reads only auth.uid()'s own row.
--
-- Every function is restated whole from its newest definition (named above each), with the change marked CHANGED.
-- REPLAY-SAFE: CREATE OR REPLACE, DROP FUNCTION IF EXISTS + CREATE, DROP POLICY IF EXISTS + CREATE, REVOKE of a column
-- grant is a no-op the second time. PGlite proof: src/test/pglite/shopsOwnerIdOwnerOnly.pglite.mjs (applied 3x;
-- NEW_MIGRATION=skip RED).

-- Newest: 20261207111018_shops_closed_left_out_for_owner.sql.
CREATE OR REPLACE FUNCTION public.shops_get_shop(p_shop_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_s public.shops%ROWTYPE;
  v_mine boolean;
  v_rating numeric;
  v_count integer;
BEGIN
  PERFORM public.require_feature('shops');
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  IF NOT public.shop_visible_to(p_shop_id, v_uid) THEN
    RAISE EXCEPTION 'shop_not_found' USING ERRCODE = 'PT404';
  END IF;
  SELECT * INTO v_s FROM public.shops WHERE id = p_shop_id;
  -- CHANGED (SHO-036): a closed shop is not found, for its owner too. shops_my_shop_id answers NULL for it ("Open a
  -- shop"), so the owner must not land on its setup card and owner controls.
  IF v_s.closed_at IS NOT NULL THEN
    RAISE EXCEPTION 'shop_not_found' USING ERRCODE = 'PT404';
  END IF;
  v_mine := v_s.owner_id = v_uid;
  SELECT r.rating, r.review_count INTO v_rating, v_count FROM public.shop_owner_rating(v_s.owner_id) r;
  RETURN jsonb_build_object(
    'id', v_s.id,
    -- CHANGED (SHO-047): the owner's user id, to the owner only.
    'owner_id', CASE WHEN v_mine THEN v_s.owner_id END,
    'name', v_s.name,
    'about', v_s.about,
    'category', v_s.category,
    -- SHO-156 (20261206213619): the category's words, so the page paints from this one read (shops_public_shop's line).
    'category_label', (SELECT c.label FROM public.shop_categories c WHERE c.slug = v_s.category),
    'parishes_served', to_jsonb(v_s.parishes_served),
    'area_label', v_s.area_label,
    'storefront', v_s.storefront,
    -- CHANGED (SHO-047): the exact pin, to the owner only (the edit screen keeps it; no visitor screen reads it).
    'pin_lat', CASE WHEN v_mine THEN v_s.pin_lat END,
    'pin_lng', CASE WHEN v_mine THEN v_s.pin_lng END,
    'offers_selling', v_s.offers_selling,
    'offers_quotes', v_s.offers_quotes,
    -- SHO-322 (12-03): buyers can ask for a custom order (switch on, pickup address and an open day).
    'takes_custom', public.shop_takes_custom(v_s.id),
    -- SHO-038 (12-03): the shop can take an order at all. The same rule as trg_shop_orders_need_pickup_address,
    -- which refuses every shop_orders insert (downloads too) while the shop has no pickup address.
    -- CHANGED 20261204072422: the trigger's rule through the service-only helper (no table read in this body).
    'takes_orders', public.shop_takes_orders(v_s.id),
    'paused', v_s.paused,
    'badges', public.shop_badges(v_s.id),
    'rating', v_rating,
    'review_count', COALESCE(v_count, 0),
    'follower_count', (SELECT count(*) FROM public.shop_follows f WHERE f.shop_id = v_s.id),
    'following', EXISTS (SELECT 1 FROM public.shop_follows f WHERE f.shop_id = v_s.id AND f.user_id = v_uid),
    'mine', v_mine,
    'sos_number', CASE WHEN v_mine THEN v_s.sos_number END,
    -- NEW (SHO-037): where the owner's own number stands, for the line under the field: 'waiting' (not checked yet),
    -- 'registered' (checked and found) or 'not_found' (checked, not on the Secretary of State site). NULL to anyone
    -- else and with no number.
    'sos_status', CASE WHEN v_mine AND v_s.sos_number IS NOT NULL THEN
                    CASE WHEN v_s.sos_verified_at IS NOT NULL THEN 'registered'
                         WHEN v_s.sos_check_result = 'not_found' THEN 'not_found'
                         ELSE 'waiting' END END,
    'hidden', CASE WHEN v_mine THEN v_s.hidden_at IS NOT NULL END,
    'hidden_reason', CASE WHEN v_mine THEN v_s.hidden_reason END,
    -- NEW (Social pages, 12-03): the shop's Instagram, Facebook and TikTok links (no website: owner Q3 no).
    'links', CASE WHEN v_mine OR (NOT v_s.paused AND v_s.hidden_at IS NULL)
                  THEN jsonb_build_object('instagram', v_s.instagram_url, 'facebook', v_s.facebook_url,
                                          'tiktok', v_s.tiktok_url) END,
    'hours', COALESCE((SELECT jsonb_agg(jsonb_build_object(
                 'weekday', h.weekday, 'opens', to_char(h.opens_local, 'HH24:MI'), 'closes', to_char(h.closes_local, 'HH24:MI'))
               ORDER BY h.weekday, h.opens_local) FROM public.shop_hours h WHERE h.shop_id = v_s.id), '[]'::jsonb),
    -- CHANGED (SHO-047): a storage path starts with the owner's user id, so only the owner gets it. Anyone else gets
    -- the photo id, and the page shows it through the shop-photo function (publicPhotoUrl), as the link page does.
    'photos', COALESCE((SELECT jsonb_agg(jsonb_build_object(
                 'id', ph.id, 'kind', ph.photo_kind, 'position', ph.position)
                 || CASE WHEN v_mine THEN jsonb_build_object('storage_path', ph.storage_path) ELSE '{}'::jsonb END
               ORDER BY ph.photo_kind, ph.position) FROM public.shop_photos ph WHERE ph.shop_id = v_s.id), '[]'::jsonb),
    'created_at', v_s.created_at);
END;
$fn$;
REVOKE ALL ON FUNCTION public.shops_get_shop(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_get_shop(uuid) TO authenticated, service_role;
-- Newest: 20261207114756_shops_service_at_buyer_every_service.sql.
CREATE OR REPLACE FUNCTION public.shops_shop_items(p_shop_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_mine boolean;
BEGIN
  PERFORM public.require_feature('shops');
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  IF NOT public.shop_visible_to(p_shop_id, v_uid) THEN
    RAISE EXCEPTION 'shop_not_found' USING ERRCODE = 'PT404';
  END IF;
  v_mine := EXISTS (SELECT 1 FROM public.shops s WHERE s.id = p_shop_id AND s.owner_id = v_uid);
  RETURN COALESCE((
    SELECT jsonb_agg(jsonb_build_object(
             'id', i.id,
             'kind', i.kind,
             'subtype', i.subtype,
             'status', CASE WHEN v_mine THEN i.status ELSE 'live' END,
             'title', i.title,
             'description', i.description,
             'price_cents', i.price_cents,
             'lead_time_days', i.lead_time_days,
             'stock_count', i.stock_count,
             'home_kitchen', i.kind = 'home_food',
             -- CHANGED (SHO-353): done at the buyer's place, for any service (was carpet or furniture cleaning only).
             'at_buyer', i.at_buyer AND i.kind = 'service',
             -- CHANGED (SHO-047): the storage path (it starts with the owner's user id) to the owner only; anyone else
             -- gets the photo id, shown through the shop-photo function.
             'photos', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', ph.id, 'position', ph.position)
                                            || CASE WHEN v_mine THEN jsonb_build_object('storage_path', ph.storage_path)
                                                    ELSE '{}'::jsonb END
                                          ORDER BY ph.position)
                                   FROM public.shop_item_photos ph WHERE ph.item_id = i.id), '[]'::jsonb))
           ORDER BY i.live_at DESC NULLS FIRST, i.created_at DESC, i.id)
      FROM public.shop_items i
     WHERE i.shop_id = p_shop_id
       AND (CASE WHEN v_mine THEN i.status <> 'withdrawn'
                 -- D12: a shop that turned selling off shows visitors no items.
                 ELSE i.status = 'live' AND EXISTS (SELECT 1 FROM public.shops s WHERE s.id = p_shop_id AND s.offers_selling) END)), '[]'::jsonb);
END;
$fn$;
REVOKE ALL ON FUNCTION public.shops_shop_items(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_shop_items(uuid) TO authenticated, service_role;
-- Newest: 20261207124247_shops_browse_returns_card_hours_and_cover.sql.
DROP FUNCTION IF EXISTS public.shops_browse(numeric, numeric, text, text, integer, integer, text);

CREATE OR REPLACE FUNCTION public.shops_browse(
  p_lat numeric,
  p_lng numeric,
  p_category text DEFAULT NULL,
  p_group text DEFAULT NULL,
  p_limit integer DEFAULT 30,
  p_offset integer DEFAULT 0,
  p_query text DEFAULT NULL
)
RETURNS TABLE (
  id uuid,
  name text,
  category text,
  area_label text,
  pin_lat numeric,
  pin_lng numeric,
  paused boolean,
  miles numeric,
  rating numeric,
  review_count integer,
  badges jsonb,
  logo_path text,
  cover_path text,
  hours jsonb,
  category_label text,
  group_slug text,
  -- NEW (SHO-047): the logo's and cover's photo ids, for the shop-photo function.
  logo_id uuid,
  cover_id uuid
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_words text[];
BEGIN
  PERFORM public.require_feature('shops');
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  -- S043: the search words, lowercased, at most 6 of an 80-character query; none means no search.
  SELECT array_agg(w) INTO v_words
    FROM (SELECT DISTINCT w
            FROM regexp_split_to_table(lower(left(btrim(COALESCE(p_query, '')), 80)), '\s+') AS w
           WHERE w <> ''
           LIMIT 6) q;
  RETURN QUERY
  SELECT s.id, s.name, s.category, s.area_label,
         -- The list never needs a storefront's exact pin: always 2 decimals.
         round(s.pin_lat, 2), round(s.pin_lng, 2), s.paused,
         CASE WHEN p_lat IS NULL OR p_lng IS NULL THEN NULL
              ELSE round((3958.8 * 2 * asin(sqrt(
                     power(sin(radians((s.pin_lat - p_lat) / 2)), 2)
                     + cos(radians(p_lat)) * cos(radians(s.pin_lat))
                       * power(sin(radians((s.pin_lng - p_lng) / 2)), 2))))::numeric, 1)
         END AS miles,
         r.rating, COALESCE(r.review_count, 0),
         public.shop_badges(s.id),
         -- CHANGED (SHO-047): the logo's and cover's storage paths (they start with the owner's user id) for the
         -- member's own shop only. Every card gets the photo ids (logo_id, cover_id, the last two columns).
         CASE WHEN s.owner_id = v_uid THEN
           (SELECT ph.storage_path FROM public.shop_photos ph WHERE ph.shop_id = s.id AND ph.photo_kind = 'logo' LIMIT 1) END,
         -- SHO-011: what the card draws beyond the row. Read here (the shop already passed shop_visible_to), never
         -- through the tables' row policies, which hide a test shop's photos and hours from the test accounts.
         CASE WHEN s.owner_id = v_uid THEN
           (SELECT ph.storage_path FROM public.shop_photos ph WHERE ph.shop_id = s.id AND ph.photo_kind = 'cover' LIMIT 1) END,
         COALESCE((SELECT jsonb_agg(jsonb_build_object('weekday', h.weekday,
                                                       'opens', to_char(h.opens_local, 'HH24:MI'),
                                                       'closes', to_char(h.closes_local, 'HH24:MI'))
                                    ORDER BY h.weekday, h.opens_local)
                     FROM public.shop_hours h WHERE h.shop_id = s.id), '[]'::jsonb),
         c.label, c.group_slug,
         (SELECT ph.id FROM public.shop_photos ph WHERE ph.shop_id = s.id AND ph.photo_kind = 'logo' LIMIT 1),
         (SELECT ph.id FROM public.shop_photos ph WHERE ph.shop_id = s.id AND ph.photo_kind = 'cover' LIMIT 1)
    FROM public.shops s
    JOIN public.shop_categories c ON c.slug = s.category
    LEFT JOIN LATERAL public.shop_owner_rating(s.owner_id) r ON true
   WHERE public.shop_visible_to(s.id, v_uid)
     -- SHO-036 (20261207111018): a closed shop is left out for everyone, its owner too (shop_visible_to still lets the
     -- owner read their own row, so the closed shop sat in the owner's own list, shown as paused).
     AND s.closed_at IS NULL
     AND (p_category IS NULL OR s.category = p_category)
     AND (p_group IS NULL OR c.group_slug = p_group)
     AND (v_words IS NULL OR NOT EXISTS (
           SELECT 1 FROM unnest(v_words) AS qw(w)
            WHERE strpos(lower(COALESCE(s.name, '') || ' ' || COALESCE(c.label, '') || ' ' || COALESCE(s.area_label, '')), qw.w) = 0
              AND NOT EXISTS (SELECT 1 FROM public.shop_items i
                               WHERE s.offers_selling AND NOT s.paused
                                 AND i.shop_id = s.id AND i.status = 'live' AND strpos(lower(i.title), qw.w) > 0)))
   ORDER BY 8 ASC NULLS LAST, r.rating DESC NULLS LAST, s.created_at DESC, s.id
   LIMIT LEAST(GREATEST(COALESCE(p_limit, 30), 1), 60)
  OFFSET GREATEST(COALESCE(p_offset, 0), 0);
END;
$fn$;
REVOKE ALL ON FUNCTION public.shops_browse(numeric, numeric, text, text, integer, integer, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_browse(numeric, numeric, text, text, integer, integer, text) TO authenticated, service_role;
-- NEW: the caller's own open shop id, with no Shops switch check (fetchOwnShopIdWhilePaused read it by REST, filtered
-- on shops.owner_id, which members can no longer select). NULL when signed out or with no open shop.
CREATE OR REPLACE FUNCTION public.shops_own_open_shop_id()
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
  SELECT s.id FROM public.shops s
   WHERE s.owner_id = (SELECT auth.uid()) AND s.closed_at IS NULL;
$fn$;
REVOKE ALL ON FUNCTION public.shops_own_open_shop_id() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_own_open_shop_id() TO authenticated, service_role;

-- The tables: the owner's user id and the pin are no longer member-readable.
REVOKE SELECT (owner_id, pin_lat, pin_lng) ON TABLE public.shops FROM authenticated;
REVOKE SELECT (owner_id) ON TABLE public.shop_items FROM authenticated;

-- Photos: a member reads their own rows only (newest policies: 20261017061155, 20261017061157).
DROP POLICY IF EXISTS "shop photos: readable with their shop" ON public.shop_photos;
DROP POLICY IF EXISTS "shop photos: the owner reads their own" ON public.shop_photos;
CREATE POLICY "shop photos: the owner reads their own" ON public.shop_photos
  FOR SELECT TO authenticated
  USING (owner_id = (SELECT auth.uid()));
DROP POLICY IF EXISTS "shop item photos: readable with their item" ON public.shop_item_photos;
DROP POLICY IF EXISTS "shop item photos: the owner reads their own" ON public.shop_item_photos;
CREATE POLICY "shop item photos: the owner reads their own" ON public.shop_item_photos
  FOR SELECT TO authenticated
  USING (owner_id = (SELECT auth.uid()));
