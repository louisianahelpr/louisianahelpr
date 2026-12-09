-- SHO-036 review (fix queue Q1-08): the owner still saw their own closed shop.
--
-- 20261207103734 left a closed shop out of shop_state_ok, shop_state_ok_for and shop_visible_to's member branch, but
-- shop_visible_to's owner branch (s.owner_id = p_viewer) still answers true. So shops_browse, which filters only on
-- shop_visible_to, kept the closed shop in its owner's own Shops list (shown as paused), and shops_get_shop opened it
-- with mine = true: ShopView showed the setup card and owner controls for a shop shops_my_shop_id calls NULL.
--
-- What changes (each function restated whole from its newest definition, the change marked CHANGED):
--   * shops_browse (newest 20261112203620): AND s.closed_at IS NULL.
--   * shops_get_shop (newest 20261206213619): a closed shop raises shop_not_found (PT404), for its owner too.
-- shop_visible_to is not changed here (its owner branch stays); these two owner-facing reads check closed_at themselves.
-- Read only. Same callers, same grants. REPLAY-SAFE: CREATE OR REPLACE, grants restated.
-- PGlite proof: src/test/pglite/shopsCloseKeepsReviews.pglite.mjs (owner as viewer).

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
  logo_path text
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
         (SELECT ph.storage_path FROM public.shop_photos ph WHERE ph.shop_id = s.id AND ph.photo_kind = 'logo' LIMIT 1)
    FROM public.shops s
    JOIN public.shop_categories c ON c.slug = s.category
    LEFT JOIN LATERAL public.shop_owner_rating(s.owner_id) r ON true
   WHERE public.shop_visible_to(s.id, v_uid)
     -- CHANGED (SHO-036): a closed shop is left out for everyone, its owner too (shop_visible_to still lets the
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
    'owner_id', v_s.owner_id,
    'name', v_s.name,
    'about', v_s.about,
    'category', v_s.category,
    -- SHO-156 (20261206213619): the category's words, so the page paints from this one read (shops_public_shop's line).
    'category_label', (SELECT c.label FROM public.shop_categories c WHERE c.slug = v_s.category),
    'parishes_served', to_jsonb(v_s.parishes_served),
    'area_label', v_s.area_label,
    'storefront', v_s.storefront,
    'pin_lat', v_s.pin_lat,
    'pin_lng', v_s.pin_lng,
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
    'photos', COALESCE((SELECT jsonb_agg(jsonb_build_object(
                 'id', ph.id, 'kind', ph.photo_kind, 'storage_path', ph.storage_path, 'position', ph.position)
               ORDER BY ph.photo_kind, ph.position) FROM public.shop_photos ph WHERE ph.shop_id = v_s.id), '[]'::jsonb),
    'created_at', v_s.created_at);
END;
$fn$;
REVOKE ALL ON FUNCTION public.shops_get_shop(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_get_shop(uuid) TO authenticated, service_role;
