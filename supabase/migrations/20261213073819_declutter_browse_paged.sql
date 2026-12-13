-- DEC-014 (Declutter deep audit 12-03): Browse, search, filters and the map worked over the NEWEST 500 listings only.
-- fetchLiveItems read `status IN (live, reserved) ORDER BY live_at DESC LIMIT 500`, the guest's entry read the same
-- 500, and declutter_map_pins() kept `LIMIT 500`. Past 500 live listings (prod had 387 on 12-13 and climbing) an older
-- couch two miles away could no longer be found by search, a filter or the map, and the count stopped at 500.
--
-- 1. public.declutter_browse: ONE read that does visibility, search, category, price, condition, free, trades,
--    distance, sort and paging on the server, with the total count. SECURITY INVOKER, so the declutter_items row
--    policies decide exactly as the table read did: a guest sees live/reserved, not seller-hidden, never a seed
--    (declutter items: guests read live); a member sees what their switch, blocks and seed setting allow. It names only
--    columns anon is granted, and returns only those (never pickup_address, is_seed, seller_hidden, paused_at). Paused,
--    draft, sold and removed listings never come back (status IN live, reserved). The viewer's own listings are left
--    out unless p_exclude_own is false (Browse counts them for its "N of yours are under Selling" note).
--    Order matches browseFilters.ts: running bumps first (never an on-hold item), items on hold last, then the sort;
--    ties by live_at then id, so offset pages never repeat or skip a row while nothing changes.
-- 2. public.declutter_browse_pins(uuid[]): the same rough-area pins as declutter_map_pins() for exactly the ids Browse
--    shows, with no 500 cap. The no-argument version stays for an app built before this (its LIMIT is unchanged).
-- 3. The pure helpers declutter_browse calls run as the caller (INVOKER), so anon and authenticated get EXECUTE on
--    them: declutter_search_stem/declutter_search_matches (text only), declutter_miles (math only),
--    declutter_buyer_fee_cents/declutter_buyer_total_cents (the checkout fee formula, already public in the app). None
--    reads a table.
-- 4. A partial index for the newest-first page order.

CREATE INDEX IF NOT EXISTS declutter_items_live_newest_idx
  ON public.declutter_items (live_at DESC NULLS LAST, id)
  WHERE status IN ('live', 'reserved');

GRANT EXECUTE ON FUNCTION public.declutter_search_stem(text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.declutter_search_matches(text, text, text, text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.declutter_miles(numeric, numeric, numeric, numeric) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.declutter_buyer_fee_cents(integer) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.declutter_buyer_total_cents(integer) TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.declutter_browse(
  p_query text DEFAULT NULL,
  p_category text DEFAULT NULL,
  p_min_cents integer DEFAULT NULL,
  p_max_cents integer DEFAULT NULL,
  p_conditions integer[] DEFAULT NULL,
  p_free_only boolean DEFAULT false,
  p_trades_only boolean DEFAULT false,
  p_lat double precision DEFAULT NULL,
  p_lng double precision DEFAULT NULL,
  p_max_miles double precision DEFAULT NULL,
  p_sort text DEFAULT 'closest',
  p_offset integer DEFAULT 0,
  p_limit integer DEFAULT 48,
  p_exclude_own boolean DEFAULT true,
  p_with_photos boolean DEFAULT true
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path TO 'public', 'pg_temp'
AS $browse$
DECLARE
  v_me uuid := (SELECT auth.uid());
  v_limit integer := least(greatest(COALESCE(p_limit, 48), 1), 250);
  v_offset integer := least(greatest(COALESCE(p_offset, 0), 0), 100000);
  v_sort text := CASE WHEN p_sort IN ('closest', 'newest', 'price_low', 'price_high') THEN p_sort ELSE 'closest' END;
  -- At most 100 characters of search (lh-authz-rls review: a 22 KB query ran 3 s per call, once per row).
  v_query text := NULLIF(btrim(left(COALESCE(p_query, ''), 100)), '');
  -- Conditions are 1..5 stars; more than five values is never a real ask.
  v_conditions integer[] := p_conditions[1:5];
  v_has_origin boolean := p_lat IS NOT NULL AND p_lng IS NOT NULL AND abs(p_lat) <= 90 AND abs(p_lng) <= 180;
  -- A min above the max is the range the member meant (browseFilters.ts priceBounds).
  v_lo integer := CASE WHEN p_min_cents IS NOT NULL AND p_max_cents IS NOT NULL AND p_min_cents > p_max_cents THEN p_max_cents ELSE p_min_cents END;
  v_hi integer := CASE WHEN p_min_cents IS NOT NULL AND p_max_cents IS NOT NULL AND p_min_cents > p_max_cents THEN p_min_cents ELSE p_max_cents END;
  v_total integer;
  v_items jsonb;
  v_photos jsonb := '[]'::jsonb;
BEGIN
  WITH matched AS (
    SELECT i.id, i.seller_id, i.status, i.title, i.description, i.category, i.condition_stars, i.delivery_size,
           i.price_cents, i.current_price_cents, i.area_label, i.area_lat, i.area_lng, i.created_at, i.live_at,
           i.porch_ok, i.accepts_offers, i.accepts_trades, i.bumped_until,
           CASE WHEN v_has_origin
                THEN public.declutter_miles(p_lat::numeric, p_lng::numeric, i.area_lat, i.area_lng) END AS miles
      FROM public.declutter_items i
     WHERE i.status IN ('live', 'reserved')
       AND (NOT COALESCE(p_exclude_own, true) OR v_me IS NULL OR i.seller_id IS DISTINCT FROM v_me)
       AND (p_category IS NULL OR i.category = p_category)
       AND (v_lo IS NULL OR public.declutter_buyer_total_cents(i.current_price_cents) >= v_lo)
       AND (v_hi IS NULL OR public.declutter_buyer_total_cents(i.current_price_cents) <= v_hi)
       AND (v_conditions IS NULL OR cardinality(v_conditions) = 0 OR i.condition_stars = ANY (v_conditions))
       AND (NOT COALESCE(p_free_only, false) OR i.current_price_cents = 0)
       AND (NOT COALESCE(p_trades_only, false) OR i.accepts_trades IS TRUE)
       AND (v_query IS NULL OR public.declutter_search_matches(v_query, i.title, i.description, i.category::text))
  ), near AS (
    SELECT m.*,
           (m.status <> 'reserved' AND m.bumped_until IS NOT NULL AND m.bumped_until > now()) AS bumped
      FROM matched m
     WHERE NOT v_has_origin OR p_max_miles IS NULL OR m.miles <= p_max_miles
  ), ranked AS (
    SELECT n.*, count(*) OVER () AS total_n,
           row_number() OVER (ORDER BY
             n.bumped DESC,
             (n.status = 'reserved') ASC,
             CASE WHEN v_sort = 'closest' AND v_has_origin THEN n.miles END ASC NULLS LAST,
             CASE WHEN v_sort = 'price_low' THEN n.current_price_cents END ASC,
             CASE WHEN v_sort = 'price_high' THEN n.current_price_cents END DESC,
             CASE WHEN v_sort = 'newest' THEN COALESCE(n.live_at, n.created_at) END DESC,
             n.live_at DESC NULLS LAST,
             n.id
           ) AS place
      FROM near n
  ), page AS (
    SELECT r.* FROM ranked r WHERE r.place > v_offset AND r.place <= v_offset + v_limit
  )
  SELECT (SELECT max(r.total_n) FROM ranked r),
         COALESCE((SELECT jsonb_agg(jsonb_build_object(
             'id', p.id, 'seller_id', p.seller_id, 'status', p.status, 'title', p.title, 'description', p.description,
             'category', p.category, 'condition_stars', p.condition_stars, 'delivery_size', p.delivery_size,
             'price_cents', p.price_cents, 'current_price_cents', p.current_price_cents, 'area_label', p.area_label,
             'area_lat', p.area_lat, 'area_lng', p.area_lng, 'created_at', p.created_at, 'live_at', p.live_at,
             'porch_ok', p.porch_ok, 'accepts_offers', p.accepts_offers, 'accepts_trades', p.accepts_trades,
             'bumped_until', p.bumped_until, 'miles', p.miles) ORDER BY p.place) FROM page p), '[]'::jsonb)
    INTO v_total, v_items;

  IF COALESCE(p_with_photos, true) AND jsonb_array_length(v_items) > 0 THEN
    -- The cover photo (lowest position) of each item on the page; the photo row policies decide as the table read does.
    SELECT COALESCE(jsonb_agg(jsonb_build_object('id', c.id, 'item_id', c.item_id, 'storage_path', c.storage_path, 'position', c.position)), '[]'::jsonb)
      INTO v_photos
      FROM (
        SELECT DISTINCT ON (ph.item_id) ph.id, ph.item_id, ph.storage_path, ph.position
          FROM public.declutter_item_photos ph
         WHERE ph.item_id IN (SELECT (e->>'id')::uuid FROM jsonb_array_elements(v_items) e)
         ORDER BY ph.item_id, ph.position, ph.id
      ) c;
  END IF;

  RETURN jsonb_build_object(
    'items', v_items,
    'photos', v_photos,
    'total', COALESCE(v_total, 0),
    'more', COALESCE(v_total, 0) > v_offset + v_limit
  );
END;
$browse$;

REVOKE ALL ON FUNCTION public.declutter_browse(text, text, integer, integer, integer[], boolean, boolean, double precision, double precision, double precision, text, integer, integer, boolean, boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.declutter_browse(text, text, integer, integer, integer[], boolean, boolean, double precision, double precision, double precision, text, integer, integer, boolean, boolean) TO anon, authenticated, service_role;

-- The map's pins for exactly the listings Browse shows (no 500 cap). Same rough-area rule as declutter_map_pins():
-- the area point moved up to 300 m by a salted, stable offset; the pickup point is never read.
CREATE OR REPLACE FUNCTION public.declutter_browse_pins(p_item_ids uuid[])
RETURNS TABLE(item_id uuid, pin_lat numeric, pin_lng numeric)
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $pins$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_salt text;
BEGIN
  PERFORM public.require_feature('declutter');
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  IF p_item_ids IS NULL OR cardinality(p_item_ids) = 0 THEN
    RETURN;
  END IF;
  IF cardinality(p_item_ids) > 5000 THEN
    RAISE EXCEPTION 'too_many_items' USING ERRCODE = '22023';
  END IF;
  SELECT s.salt INTO v_salt FROM public.declutter_pin_secret s WHERE s.id = 1;
  IF v_salt IS NULL THEN
    -- No salt, no pins: never fall back to an unsalted offset.
    RAISE EXCEPTION 'declutter_pin_secret_missing' USING ERRCODE = 'P0001';
  END IF;
  RETURN QUERY
    WITH visible AS (
      SELECT i.id, i.seller_id, i.area_lat, i.area_lng
        FROM public.declutter_items i
       WHERE i.id = ANY (p_item_ids)
         AND i.status IN ('live', 'reserved')
         AND NOT i.seller_hidden
         AND (NOT i.is_seed OR NOT public.seed_hidden_in_discovery())
         AND i.seller_id <> v_uid
         AND NOT (i.seller_id = ANY (coalesce((SELECT public.declutter_my_block_partners()), '{}'::uuid[])))
    ), seeded AS (
      SELECT v.id, v.area_lat, v.area_lng,
             sha256(convert_to(v_salt || '|' || v.seller_id::text || '|' || v.area_lat::text || '|' || v.area_lng::text, 'UTF8')) AS d
        FROM visible v
    ), drawn AS (
      SELECT s.id, s.area_lat, s.area_lng,
             ((get_byte(s.d, 0)::bigint << 24) | (get_byte(s.d, 1)::bigint << 16) | (get_byte(s.d, 2)::bigint << 8) | get_byte(s.d, 3)::bigint)::double precision / 4294967296.0 AS u_angle,
             ((get_byte(s.d, 4)::bigint << 24) | (get_byte(s.d, 5)::bigint << 16) | (get_byte(s.d, 6)::bigint << 8) | get_byte(s.d, 7)::bigint)::double precision / 4294967296.0 AS u_radius
        FROM seeded s
    ), moved AS (
      SELECT d.id, d.area_lat, d.area_lng,
             2 * pi() * d.u_angle AS theta,
             300.0 * sqrt(d.u_radius) AS r_m
        FROM drawn d
    )
    SELECT m.id,
           round((m.area_lat::double precision + m.r_m * cos(m.theta) / 111320.0)::numeric, 4),
           round((m.area_lng::double precision + m.r_m * sin(m.theta) / (111320.0 * cos(radians(m.area_lat::double precision))))::numeric, 4)
      FROM moved m;
END;
$pins$;

REVOKE ALL ON FUNCTION public.declutter_browse_pins(uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_browse_pins(uuid[]) TO authenticated, service_role;
