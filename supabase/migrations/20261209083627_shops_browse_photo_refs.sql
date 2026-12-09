-- SHO-020 (fix queue 1203, Q1-04): a Shops Browse card no longer hands every member the shop owner's user id.
--
-- shops_browse answered each card's logo_path and cover_path, the storage paths in the public job-photos bucket,
-- '<owner uid>/shops/<nonce>.jpg', and the card loaded them straight from storage (getPublicUrl). So every member who
-- opened Browse (or Search, or Declutter's "Sell it for me" list) got each shop owner's account id, and a URL that kept
-- serving after an admin hid the shop. The public shop page was moved off paths for exactly this reason (lh-authz-rls
-- must-fix 1, 20261019042744: shops_public_photo_path, served by id through the shop-photo function).
--
-- Browse cannot use that public by-id rule: shop_link_visible leaves out paused shops (Browse shows them, with
-- "Paused") and the test shop (Browse shows it to the enrolled test accounts). So Browse gets SIGNED REFS instead, as
-- Homes listing photos do (20261019071203, Q2211): '<photo id>.<exp>.<sig>', minted here for a member who already
-- passed shop_visible_to, valid to the end of the next whole hour, and served by the shop-photo function (?r=<ref>).
-- shops_browse_photo_path (service_role only) checks the signature and the expiry and, on EVERY fetch, that the shop is
-- still not hidden, not closed, its owner in good standing and the Shops switch not off. Anything else is NULL (404).
--
-- The signature reuses the Homes serve key (rentals_photo_sig, no client can call it or read the key) over a message
-- that starts 'shop.', which no Homes ref message does (they start with a photo uuid), and the two ref shapes differ
-- (a Homes ref carries a p/m/o scope), so a ref of one kind is never accepted by the other.
--
-- shops_browse: logo_path and cover_path become logo_ref and cover_ref, in the same places (miles stays the 8th
-- column for the ORDER BY). Everything else is restated verbatim from the newest definition, 20261207124247 (SHO-011).
-- An installed app that still reads logo_path finds none and draws the shop's letter and the category's icon.
--
-- REPLAY-SAFE: CREATE OR REPLACE, and DROP FUNCTION IF EXISTS + CREATE for the new answer shape (a RETURNS TABLE cannot
-- change under CREATE OR REPLACE), grants restated. Run 3x in src/test/pglite/shopsBrowsePhotoRefs.pglite.mjs.

-- One Browse photo's ref: valid until the end of the next whole hour (1-2 h), like a Homes ref.
CREATE OR REPLACE FUNCTION public.shops_browse_photo_ref(p_photo_id uuid)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
  SELECT m.body || '.' || public.rentals_photo_sig('shop.' || m.body)
    FROM (SELECT p_photo_id::text || '.'
                 || ((floor(extract(epoch FROM now()) / 3600)::bigint + 2) * 3600)::text AS body) m
   WHERE p_photo_id IS NOT NULL;
$fn$;
REVOKE ALL ON FUNCTION public.shops_browse_photo_ref(uuid) FROM PUBLIC, anon, authenticated, service_role;

-- The shop-photo function's lookup for ?r= (server only): the object path for a valid, unexpired ref whose shop is
-- still showable, else NULL. One answer for every refusal.
CREATE OR REPLACE FUNCTION public.shops_browse_photo_path(p_ref text)
RETURNS text
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_parts text[];
  v_exp bigint;
  v_path text;
BEGIN
  v_parts := regexp_match(coalesce(p_ref, ''),
    '^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.([0-9]{10})\.([0-9a-f]{32})$');
  IF v_parts IS NULL THEN
    RETURN NULL;
  END IF;
  v_exp := v_parts[2]::bigint;
  -- Expired, or further out than any ref this database mints (2 h + a minute of clock slack).
  IF v_exp <= extract(epoch FROM now()) OR v_exp > extract(epoch FROM now()) + 7260 THEN
    RETURN NULL;
  END IF;
  IF public.rentals_photo_sig('shop.' || v_parts[1] || '.' || v_parts[2]) IS DISTINCT FROM v_parts[3] THEN
    RETURN NULL;
  END IF;
  -- The Shops switch is a kill switch for every ref: switched off, nothing is served.
  IF NOT EXISTS (SELECT 1 FROM public.feature_switches fs WHERE fs.key = 'shops' AND fs.audience <> 'off') THEN
    RETURN NULL;
  END IF;
  SELECT ph.storage_path INTO v_path
    FROM public.shop_photos ph
    JOIN public.shops s ON s.id = ph.shop_id
   WHERE ph.id = v_parts[1]::uuid
     AND s.hidden_at IS NULL
     AND s.closed_at IS NULL
     AND public.shop_owner_in_good_standing(s.owner_id);
  RETURN v_path;
END;
$fn$;
REVOKE ALL ON FUNCTION public.shops_browse_photo_path(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.shops_browse_photo_path(text) TO service_role;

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
