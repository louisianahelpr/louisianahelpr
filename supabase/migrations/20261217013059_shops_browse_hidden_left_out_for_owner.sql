-- SHO-027 (Shops deep audit 12-03): an owner's admin-hidden shop still showed in their own Browse as a normal, open card.
-- shop_visible_to (20261207103734) is true for the owner whatever hidden_at says, so shops_browse listed the hidden
-- shop to its owner, and the card (which marks only paused shops) looked live while every buyer could not see it.
--
-- Now: shops_browse leaves a hidden shop out for everyone, its owner too, the same way SHO-036 (20261207111018) leaves
-- out a closed shop. The owner keeps their dashboard and shop page, which say the shop is hidden (shv.hidden).
--
-- Restated from its NEWEST CREATE: shops_browse (20261209083627_shops_browse_photo_refs.sql); only the lines marked
-- "NEW (SHO-027)" change. Same signature and answer shape, so CREATE OR REPLACE.
-- MONEY: none. AUTHZ: narrows what the owner's own Browse lists (never widens); grants restated as before.
-- REPLAY-SAFE: CREATE OR REPLACE; REVOKE/GRANT idempotent.
-- Proof: src/test/pglite/shopsBrowseHiddenLeftOut.pglite.mjs (migration 3x; NEW_MIGRATION=skip red).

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
  logo_ref text,
  cover_ref text,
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
         -- SHO-020: a signed ref, never the storage path (which starts with the owner's user id).
         public.shops_browse_photo_ref((SELECT ph.id FROM public.shop_photos ph WHERE ph.shop_id = s.id AND ph.photo_kind = 'logo' LIMIT 1)),
         -- SHO-011: what the card draws beyond the row. Read here (the shop already passed shop_visible_to), never
         -- through the tables' row policies, which hide a test shop's photos and hours from the test accounts.
         public.shops_browse_photo_ref((SELECT ph.id FROM public.shop_photos ph WHERE ph.shop_id = s.id AND ph.photo_kind = 'cover' LIMIT 1)),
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
     -- NEW (SHO-027, 20261216): a shop Louisiana Helpr hid is left out for everyone, its owner too. shop_visible_to
     -- still lets the owner read their own row (their dashboard and shop page say it is hidden), so the hidden shop sat
     -- in the owner's own Browse as a normal, open card while no buyer could see it.
     AND s.hidden_at IS NULL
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
