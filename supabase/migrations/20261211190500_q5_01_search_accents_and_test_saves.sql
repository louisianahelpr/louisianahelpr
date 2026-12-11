-- Q5-01 (Declutter browse/search, fix queue 1203).
--
-- DEC-022: a search typed without the accent ("cafe", "nino") never matched an accented listing ("Café", "niño"),
-- and an accented query matched unrelated fragments ("niño" -> "ni", "o"), because declutter_search_matches split on
-- anything outside a-z0-9. Browse's TypeScript rule (src/lib/declutter/searchMatch.ts) now drops accents first; this
-- restates the SQL twin with the same step: both the item text and the query go through translate() (always
-- available, unlike the unaccent extension) before the split. The body is otherwise verbatim from
-- 20261030071817_declutter_search_words.sql; signature, return type, IMMUTABLE, search_path and grants unchanged.
--
-- DEC-025: the public heart count (declutter_item_demand, and its fallback declutter_item_save_counts) counted saves
-- by test accounts and seed members on real listings, while offers and views in the same function already skip them.
-- Both now skip a saver for whom public.is_test_member(w.user_id) is true. Bodies restated verbatim from
-- 20261122134941_declutter_demand_offers_off.sql and 20261107232700_declutter_item_save_counts.sql apart from the
-- lines marked CHANGED 20261211190500.
-- REPLAY-SAFE: CREATE OR REPLACE with unchanged signatures and return types; grants restated as they were.
-- Proof: src/test/pglite/q5-01SearchAccentsTestSaves.pglite.mjs (applied 3x).

CREATE OR REPLACE FUNCTION public.declutter_search_matches(p_query text, p_title text, p_description text, p_category text)
RETURNS boolean
LANGUAGE sql
IMMUTABLE PARALLEL SAFE
SET search_path TO 'public', 'pg_temp'
AS $function$
  WITH item AS (
    SELECT COALESCE(string_agg(public.declutter_search_stem(w), ' '), '') AS words
      FROM regexp_split_to_table(
             -- CHANGED 20261211190500: accents dropped first, as searchMatch.ts does.
             translate(lower(COALESCE(p_title, '') || ' ' || COALESCE(p_description, '') || ' ' || replace(COALESCE(p_category::text, ''), '_', ' ')),
                       'áàâäãåéèêëíìîïóòôöõúùûüýÿñç', 'aaaaaaeeeeiiiiooooouuuuyync'),
             '[^a-z0-9]+') AS w
     WHERE w <> ''
  )
  SELECT NOT EXISTS (
    SELECT 1
      FROM regexp_split_to_table(translate(lower(COALESCE(p_query, '')), 'áàâäãåéèêëíìîïóòôöõúùûüýÿñç', 'aaaaaaeeeeiiiiooooouuuuyync'), '[^a-z0-9]+') AS q, item
     WHERE q <> ''
       AND strpos(item.words, public.declutter_search_stem(q)) = 0
  )
$function$;

REVOKE ALL ON FUNCTION public.declutter_search_matches(text, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.declutter_search_matches(text, text, text, text) TO service_role;

CREATE OR REPLACE FUNCTION public.declutter_item_demand(p_item_ids uuid[])
RETURNS TABLE(item_id uuid, saves integer, offers_week integer, views_today integer, sale_pct integer, sale_ends_at timestamptz)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_today timestamptz := (date_trunc('day', now() AT TIME ZONE 'America/Chicago')) AT TIME ZONE 'America/Chicago';
  v_ids uuid[];
BEGIN
  IF p_item_ids IS NULL OR cardinality(p_item_ids) = 0 THEN
    RETURN;
  END IF;
  IF cardinality(p_item_ids) > 200 THEN
    RAISE EXCEPTION 'invalid_request' USING ERRCODE = '22023', HINT = 'Ask about at most 200 items at a time.';
  END IF;
  IF v_uid IS NULL THEN
    IF NOT public.declutter_open_to_guests() THEN
      RETURN;
    END IF;
    SELECT array_agg(i.id) INTO v_ids
      FROM public.declutter_items i
     WHERE i.id = ANY (p_item_ids)
       AND i.status IN ('live', 'reserved')
       AND NOT i.seller_hidden
       AND NOT i.is_seed;
  ELSE
    SELECT array_agg(i.id) INTO v_ids
      FROM public.declutter_items i
     WHERE i.id = ANY (p_item_ids)
       AND i.status IN ('live', 'reserved')
       AND (
         i.seller_id = v_uid
         OR (
           (SELECT public.feature_enabled_for('declutter'))
           AND NOT i.seller_hidden
           AND (NOT i.is_seed OR NOT (SELECT public.seed_hidden_in_discovery()))
           AND NOT (i.seller_id = ANY (COALESCE((SELECT public.declutter_my_block_partners()), '{}'::uuid[])))
         )
       );
  END IF;
  IF v_ids IS NULL THEN
    RETURN;
  END IF;

  RETURN QUERY
    SELECT i.id,
           -- CHANGED 20261211190500 (DEC-025): a test account's or seed member's save is not a real save.
           (SELECT count(*)::integer FROM public.declutter_watchlist w
             WHERE w.item_id = i.id AND w.user_id <> i.seller_id
               AND NOT public.is_test_member(w.user_id)),
           -- CHANGED 20261122134941 (deep audit 11-22 #56): a listing with offers turned off never reports offers.
           CASE WHEN i.accepts_offers THEN
           (SELECT count(DISTINCT o.buyer_id)::integer FROM public.declutter_offers o
             WHERE o.item_id = i.id AND o.created_at > now() - interval '7 days'
               AND NOT EXISTS (SELECT 1 FROM public.profiles bp WHERE bp.user_id = o.buyer_id AND bp.is_seed)
               AND NOT EXISTS (SELECT 1 FROM public.test_accounts t WHERE t.user_id = o.buyer_id))
           ELSE 0 END,
           -- CHANGED 20261120121830: both columns are uuid (was viewer_id::text vs a uuid device_id, 42804).
           (SELECT count(DISTINCT COALESCE(v.viewer_id, v.device_id))::integer FROM public.declutter_item_views v
             WHERE v.item_id = i.id AND v.created_at >= v_today
               AND (v.viewer_id IS NULL OR v.viewer_id <> i.seller_id)
               AND NOT EXISTS (SELECT 1 FROM public.profiles vp WHERE vp.user_id = v.viewer_id AND vp.is_seed)
               AND NOT EXISTS (SELECT 1 FROM public.test_accounts t WHERE t.user_id = v.viewer_id)),
           -- CHANGED 20261120014036: the running shop sale, only while this listing's price is its sale price.
           s.percent_off::integer,
           s.ends_at
      FROM public.declutter_items i
      LEFT JOIN LATERAL (
        SELECT ss.percent_off, ss.ends_at
          FROM public.declutter_shop_sale_items x
          JOIN public.declutter_shop_sales ss ON ss.id = x.sale_id AND ss.status = 'on'
         WHERE x.item_id = i.id AND x.restored_at IS NULL AND x.sale_cents = i.current_price_cents
         LIMIT 1
      ) s ON true
     WHERE i.id = ANY (v_ids);
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_item_demand(uuid[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.declutter_item_demand(uuid[]) TO anon, authenticated, service_role;
COMMENT ON FUNCTION public.declutter_item_demand(uuid[]) IS
  'Declutter top 5 #3/#4 (owner 11-19): saves, offers this week, views today and the running shop sale per visible item; numbers only.';

CREATE OR REPLACE FUNCTION public.declutter_item_save_counts(p_item_ids uuid[])
RETURNS TABLE(item_id uuid, saves integer)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
BEGIN
  IF p_item_ids IS NULL OR cardinality(p_item_ids) = 0 THEN
    RETURN;
  END IF;
  IF cardinality(p_item_ids) > 200 THEN
    RAISE EXCEPTION 'invalid_request' USING ERRCODE = '22023', HINT = 'Ask about at most 200 items at a time.';
  END IF;
  IF v_uid IS NULL THEN
    IF NOT public.declutter_open_to_guests() THEN
      RETURN;
    END IF;
    RETURN QUERY
      SELECT w.item_id, count(*)::integer
        FROM public.declutter_watchlist w
        JOIN public.declutter_items i ON i.id = w.item_id
       WHERE w.item_id = ANY (p_item_ids)
         AND i.status IN ('live', 'reserved')
         AND NOT i.seller_hidden
         AND NOT i.is_seed
         -- CHANGED 20261211190500 (DEC-025)
         AND NOT public.is_test_member(w.user_id)
       GROUP BY w.item_id;
    RETURN;
  END IF;
  RETURN QUERY
    SELECT w.item_id, count(*)::integer
      FROM public.declutter_watchlist w
      JOIN public.declutter_items i ON i.id = w.item_id
     WHERE w.item_id = ANY (p_item_ids)
       AND i.status IN ('live', 'reserved')
       -- CHANGED 20261211190500 (DEC-025)
       AND NOT public.is_test_member(w.user_id)
       AND (
         i.seller_id = v_uid
         OR (
           (SELECT public.feature_enabled_for('declutter'))
           AND NOT i.seller_hidden
           AND (NOT i.is_seed OR NOT (SELECT public.seed_hidden_in_discovery()))
           AND NOT (i.seller_id = ANY (COALESCE((SELECT public.declutter_my_block_partners()), '{}'::uuid[])))
         )
       )
     GROUP BY w.item_id;
END;
$fn$;

REVOKE ALL ON FUNCTION public.declutter_item_save_counts(uuid[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.declutter_item_save_counts(uuid[]) TO anon, authenticated, service_role;
COMMENT ON FUNCTION public.declutter_item_save_counts(uuid[]) IS
  'Owner 11-07: how many members saved each passed item (Browse hearts), only for items the caller can see; a number, never who.';
