-- SHO-011 (fix queue 1203, Q2-09): a Shops Browse card's cover photo, hours, category name and group come with
-- shops_browse itself.
--
-- The card read its cover and hours in a second trip, straight from shop_photos and shop_hours, after shops_browse had
-- answered. Those tables' row policies are "readable with their shop", and the shops policy has no test-account branch
-- (only shop_visible_to has it, 20261114233422). So an enrolled test account got the test shop's card from shops_browse
-- and then no hours and no cover for it, and every member waited for a second round trip (and, for the category's name,
-- the category list) before any card could be drawn.
--
-- Four columns are added at the END of the answer: cover_path, hours (jsonb list of {weekday, opens, closes}, 'HH24:MI',
-- '[]' when the shop set none), category_label and group_slug. Everything else is restated verbatim from the newest
-- definition, 20261207111018 (SHO-036: a closed shop is left out, for its owner too): the same 7 arguments, visibility
-- through shop_visible_to, AND s.closed_at IS NULL, the 2-decimal pins, the search, the order (8 = miles, still the 8th
-- column), the 60-row cap and paging.
--
-- No one sees a new fact: the cover, the hours and the category are what shops_get_shop already hands the same viewer
-- for the same shop (it also decides through shop_visible_to).
--
-- A RETURNS TABLE shape cannot change under CREATE OR REPLACE, so the function is dropped and created again in this one
-- transaction, with its grants restated. An installed app that does not know the new columns ignores them and keeps its
-- own second read; the new app shows a card without hours against an older database.
--
-- REPLAY-SAFE: DROP FUNCTION IF EXISTS + CREATE, run 3x in src/test/pglite/shopsBrowseSearch.pglite.mjs.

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
  group_slug text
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
         (SELECT ph.storage_path FROM public.shop_photos ph WHERE ph.shop_id = s.id AND ph.photo_kind = 'logo' LIMIT 1),
         -- SHO-011: what the card draws beyond the row. Read here (the shop already passed shop_visible_to), never
         -- through the tables' row policies, which hide a test shop's photos and hours from the test accounts.
         (SELECT ph.storage_path FROM public.shop_photos ph WHERE ph.shop_id = s.id AND ph.photo_kind = 'cover' LIMIT 1),
         COALESCE((SELECT jsonb_agg(jsonb_build_object('weekday', h.weekday,
                                                       'opens', to_char(h.opens_local, 'HH24:MI'),
                                                       'closes', to_char(h.closes_local, 'HH24:MI'))
                                    ORDER BY h.weekday, h.opens_local)
                     FROM public.shop_hours h WHERE h.shop_id = s.id), '[]'::jsonb),
         c.label, c.group_slug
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
