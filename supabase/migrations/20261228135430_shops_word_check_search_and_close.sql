-- Shops audit 2026-12-27.
--   SMA-05  the word check held ordinary Louisiana items (a king cake that mentions the baby, a plant stand, cookies in
--           crawfish shapes, a seasoning "great on chicken"), and each waited for our team. Those phrases now come out
--           before the check, as the safe phrases before them do. Every rule of what is not allowed stays.
--   SSH-15  searching Shops for "cookies" did not find a shop that sells a "cookie". Plural and singular now match both
--           ways, and accents are ignored, as in Declutter.
--   SMA-09  a shop closed and opened again kept taking custom orders its owner had not ticked: closing now resets it.
-- Replay-safe. Proof: src/test/pglite/shopsAudit1227.pglite.mjs.

-- Restated from 20261206180247_shops_items_q2_01.sql.
CREATE OR REPLACE FUNCTION public.shop_item_text_flag(p_kind text, p_title text, p_description text)
RETURNS text
LANGUAGE plpgsql
IMMUTABLE
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v text := lower(COALESCE(p_title, '') || ' ' || COALESCE(p_description, ''));
  v_used_thing boolean;
BEGIN
  -- SHO-113: used-goods phrases are read on the text as typed, before any strip below can remove them
  -- ("Only used once", "It was used for 2 years", "This dresser is used"). "is used to make" stays a verb.
  v_used_thing := v ~ '\m(gently|lightly|barely|hardly|slightly) used\M'
    OR v ~ '\mused (once|twice|a few times|\d+ (times|years?|months?))\M'
    OR v ~ '\m(is|was|been) used\M(?! (to|for|as|in|with) (make|making|hold|holding|decorate|decorating|display))';
  -- SHO-113: known safe phrases come out before any match, so a word inside them never holds an item.
  v := regexp_replace(v, '\m\w+[- ]shaped\M', ' ', 'g');
  v := regexp_replace(v, '\m(bourbon street|bourbon vanilla|(bourbon|whiskey|wine|beer|rum)[- ]scented|(wine|beer) (glass|glasses|tumblers?|koozies?|corks?|charms?))\M', ' ', 'g');
  IF p_kind = 'made' THEN
    v := regexp_replace(v, '\mwine bottles?\M', ' ', 'g');
  END IF;
  v := regexp_replace(v, '\m(crab ?apples?|swedish fish|plant[- ]based|plant hangers?|nursery (art|decor|signs?|prints?)|glue guns?|baby shower|gender reveal|scrub caps?|kid[- ]friendly)\M', ' ', 'g');
  v := regexp_replace(v, '\m(kids|children) (and adults |and grown-ups )?(love|like|enjoy)\M', ' ', 'g');
  v := regexp_replace(v, '\m(crawfish|crab|shrimp|fish|turkey|chicken|pig|gator|alligator) (sugar )?(cookies?|cake ?pops?|cupcakes?|candy|candies|chocolates?)\M', ' ', 'g');
  -- NEW (SMA-05, 12-28): things FOR plants, pets, soap and bottles; made bouquets; people of every age.
  v := regexp_replace(v, '\m(plant (stands?|holders?|pots?|shelf|shelves|labels?|markers?|tags?|mom|lady|lover)|(dog|cat|pet|puppy|kitten|chew) toys?|soap (dish|dishes|holders?|trays?|dispensers?|savers?)|wine (racks?|holders?|caddy|caddies|totes?|bags?|stoppers?|openers?)|beer (openers?|caddy|caddies|holders?))\M', ' ', 'g');
  v := regexp_replace(v, '\m(cookie|candy|cupcake|cake ?pop|paper|felt|yarn|crochet|crocheted|knit|knitted|wood|wooden|ribbon|fabric)( flower| rose| tulip)? bouquets?\M', ' ', 'g');
  v := regexp_replace(v, '\m((kids|children) and (adults|grown[- ]?ups)|(adults|grown[- ]?ups) and (kids|children))\M', ' ', 'g');
  -- NEW (SMA-05): the baby in a king cake. A bib, a onesie or a toy still holds.
  IF v ~ '\m(king cakes?|rosca)\M' THEN
    v := regexp_replace(v, '\m(plastic |little |tiny |porcelain )?(baby|babies)\M(?! (onesies?|bibs?|clothes|toys?|blankets?|teethers?|rattles?))', ' ', 'g');
  END IF;
  -- NEW (SMA-05): produce and food that comes off a plant is not a plant.
  IF p_kind IN ('farm', 'home_food') THEN
    v := regexp_replace(v, '\m(from|off|on|of) (our|my|the) (own )?(\w+ )?plants?\M', ' ', 'g');
  END IF;
  IF p_kind = 'home_food' THEN
    -- NEW (SMA-05): the shape of a cookie, and what a seasoning is good on, are not in the food.
    v := regexp_replace(v, '\m(crawfish|crab|shrimp|fish|turkey|chicken|pig|gator|alligator|oyster)(?=((,| and| or| &)+ [\w-]+){0,3} shapes?\M)', ' ', 'g');
    -- "Good with chicken" can mean chicken inside, so with and for count only after "goes well" or "pairs well".
    v := regexp_replace(v, '\m((great|good|perfect|delicious|wonderful|tasty|amazing|try it|use it|sprinkle|sprinkle it) (on|over)|(goes well|pairs well) (on|over|with|for)) (your |grilled |fried |boiled |roasted )?(meats?|beef|pork|chicken|turkey|sausage|ham|crawfish|shrimp|crab|fish|seafood|oysters?|gumbo|jambalaya)((, and |, or |, | and | or | & )\w+){0,5}', ' ', 'g');
    v := regexp_replace(v, '\mhome[- ]canned (dill |sweet |spicy |hot |bread and butter )?(pickles?|pickled (okra|beans|beets|onions|peppers|cucumbers|vegetables)|jams?|jelly|jellies|pepper jelly|preserves|marmalades?|relish|relishes)\M', ' ', 'g');
  END IF;
  -- "used" the verb ("I used soy wax", "can be used as") is not a used thing. Only a person doing the using is
  -- stripped: "is used", "was used", "only used", "I've used it" stay and are held below.
  v := regexp_replace(v, '\m(i|we|you|they) used\M', ' ', 'g');
  v := regexp_replace(v, '\mused (to|as)\M', ' ', 'g');
  IF v ~ '\m(beer|wine|liquor|whiskey|whisky|vodka|moonshine|alcohol|alcoholic|rum|bourbon|tequila|daiquiri|spirits)\M' THEN
    RETURN 'Mentions alcohol (not allowed in Shops).';
  END IF;
  IF v ~ '\m(cbd|thc|delta[- ]?8|delta[- ]?9|hemp|cannabis|marijuana|kratom)\M' THEN
    RETURN 'Mentions CBD, THC or hemp (not allowed in Shops).';
  END IF;
  IF v ~ '\m(vape|vapes|vaping|e-cig|e-cigarette|nicotine|tobacco|cigars?)\M' THEN
    RETURN 'Mentions vapes or tobacco (not allowed in Shops).';
  END IF;
  IF v ~ '\m(raw milk|unpasteurized)\M' THEN
    RETURN 'Mentions raw or unpasteurized milk (not allowed in Shops).';
  END IF;
  IF v ~ '\m(supplements?|vitamins?|medicine|medicinal|remedy|remedies|cures?|tinctures?)\M' THEN
    RETURN 'Mentions medicines or supplements (not allowed in Shops).';
  END IF;
  IF p_kind NOT IN ('service', 'rental', 'digital') AND v ~ '\m(puppy|puppies|kitten|kittens|chicks|ducklings|live animals?|piglets?)\M' THEN
    RETURN 'Mentions live animals (not allowed in Shops).';
  END IF;
  IF v ~ '\m(gun|guns|firearms?|ammo|ammunition|rifle|pistol|knives)\M' THEN
    RETURN 'Mentions weapons (not allowed in Shops).';
  END IF;
  IF p_kind NOT IN ('service', 'rental', 'digital') AND (v_used_thing OR v ~ '\m(used|pre-owned|preowned|secondhand|second-hand|gently worn|thrifted)\M') THEN
    RETURN 'Sounds used. Shops sell new things the maker made; used things go in Declutter.';
  END IF;
  IF p_kind NOT IN ('service', 'rental', 'digital') AND v ~ '\m(baby|babies|infant|toddler|kids|children''?s|toy|toys|crib|bib|onesie)\M' THEN
    RETURN 'Sounds like a children''s item (not at launch: federal safety testing).';
  END IF;
  IF p_kind NOT IN ('service', 'rental', 'digital') AND v ~ '\m(soap|soaps|lotion|lotions|balm|balms|salve|salves|cosmetics?|skincare|skin care|lip gloss|scrub)\M' THEN
    RETURN 'Sounds like a skin product (soap, lotion and balms are not at launch).';
  END IF;
  IF p_kind NOT IN ('service', 'rental', 'digital') AND v ~ '\m(seedlings?|plants?|succulents?|cut flowers|bouquets?|nursery)\M' THEN
    RETURN 'Sounds like plants or flowers (not at launch: plant dealer permit).';
  END IF;
  IF p_kind = 'home_food' AND v ~ '\m(meat|beef|pork|chicken|turkey|sausage|boudin|andouille|jerky|bacon|ham|crawfish|shrimp|crab|fish|seafood|oysters?|gumbo|jambalaya|tamales?|meat pies?|cracklins?|plate lunch)\M' THEN
    RETURN 'Home-kitchen food cannot contain meat or fish (needs a health permit).';
  END IF;
  IF p_kind = 'home_food' AND v ~ '\m(canned (vegetables|beans|corn|green beans|okra|tomatoes|meat)|home-canned)\M' THEN
    RETURN 'Home-canned vegetables or meat are not allowed (pickles and acidified foods are).';
  END IF;
  IF p_kind = 'rental' AND v ~ '\m(bounce houses?|bouncy castles?|bouncers?|inflatables?|moonwalks?|water slides?)\M' THEN
    RETURN 'Sounds like an inflatable (bounce houses need state inspection paperwork, coming later).';
  END IF;
  RETURN NULL;
END;
$fn$;
REVOKE ALL ON FUNCTION public.shop_item_text_flag(text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.shop_item_text_flag(text, text, text) TO service_role;

-- SSH-15: one search word against a shop's or item's words. As typed, or as its singular (declutter_search_stem), read
-- against the words as written and as their singulars. "cookies" stems to "cooky", so "cookie" is tried too.
CREATE OR REPLACE FUNCTION public.shop_search_hit(p_text text, p_word text)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
SET search_path TO 'public', 'pg_temp'
AS $fn$
  WITH said AS (
    SELECT translate(lower(COALESCE(p_text, '')), 'áàâäãåéèêëíìîïóòôöõúùûüýÿñç', 'aaaaaaeeeeiiiiooooouuuuyync') AS words,
           translate(lower(COALESCE(p_word, '')), 'áàâäãåéèêëíìîïóòôöõúùûüýÿñç', 'aaaaaaeeeeiiiiooooouuuuyync') AS w
  ), both_ways AS (
    SELECT w, words || ' ' || COALESCE((SELECT string_agg(public.declutter_search_stem(x), ' ')
                                          FROM regexp_split_to_table(words, '[^a-z0-9]+') AS x WHERE x <> ''), '') AS words
      FROM said
  )
  SELECT w = '' OR strpos(words, w) > 0 OR strpos(words, public.declutter_search_stem(w)) > 0
         OR (length(w) > 4 AND right(w, 3) = 'ies' AND strpos(words, left(w, -1)) > 0)
    FROM both_ways
$fn$;
REVOKE ALL ON FUNCTION public.shop_search_hit(text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.shop_search_hit(text, text) TO service_role;

-- Restated from 20261217013059_shops_browse_hidden_left_out_for_owner.sql.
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
     -- CHANGED (SSH-15): each word as typed or as its singular, in the shop's words or a listed item's title.
     AND (v_words IS NULL OR NOT EXISTS (
           SELECT 1 FROM unnest(v_words) AS qw(w)
            WHERE NOT public.shop_search_hit(COALESCE(s.name, '') || ' ' || COALESCE(c.label, '') || ' ' || COALESCE(s.area_label, ''), qw.w)
              AND NOT EXISTS (SELECT 1 FROM public.shop_items i
                               WHERE s.offers_selling AND NOT s.paused
                                 AND i.shop_id = s.id AND i.status = 'live' AND public.shop_search_hit(i.title, qw.w))))
   ORDER BY 8 ASC NULLS LAST, r.rating DESC NULLS LAST, s.created_at DESC, s.id
   LIMIT LEAST(GREATEST(COALESCE(p_limit, 30), 1), 60)
  OFFSET GREATEST(COALESCE(p_offset, 0), 0);
END;
$fn$;
REVOKE ALL ON FUNCTION public.shops_browse(numeric, numeric, text, text, integer, integer, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_browse(numeric, numeric, text, text, integer, integer, text) TO authenticated, service_role;

-- SMA-09. Restated from 20261207112408_shops_close_request_reason.sql.
CREATE OR REPLACE FUNCTION public.shops_close_my_shop()
RETURNS text[]
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_shop public.shops%ROWTYPE;
  v_paths text[];
  r record;
BEGIN
  PERFORM public.require_feature('shops');
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  -- Review finding 1 (slice 1): a shop an admin hid cannot be closed and
  -- reopened clean (that would undo L75). Account deletion still cascades it away.
  IF EXISTS (SELECT 1 FROM public.shops WHERE owner_id = v_uid AND hidden_at IS NOT NULL) THEN
    RAISE EXCEPTION 'shop_hidden' USING ERRCODE = '42501',
      HINT = 'Louisiana Helpr hid this shop. Contact support.';
  END IF;
  -- An already closed shop is no shop: closing twice reads as not found.
  SELECT * INTO v_shop FROM public.shops WHERE owner_id = v_uid AND closed_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'shop_not_found' USING ERRCODE = 'PT404';
  END IF;
  -- The delete trigger's rule and words (trg_shops_refuse_delete_with_open_orders), checked here now that nothing is
  -- deleted.
  IF EXISTS (SELECT 1 FROM public.shop_orders o
              WHERE o.shop_id = v_shop.id AND o.status IN ('awaiting_hold', 'held', 'accepted')) THEN
    RAISE EXCEPTION 'shop_has_open_orders' USING ERRCODE = '55000',
      HINT = 'Finish or decline your open orders before closing your shop.';
  END IF;
  -- A buyer's problem report still open, or a payout still on its way: the shop stays until it is settled.
  IF EXISTS (SELECT 1 FROM public.shop_orders o JOIN public.shop_handovers h ON h.order_id = o.id
              WHERE o.shop_id = v_shop.id AND h.problem_at IS NOT NULL AND h.confirmed_at IS NULL
                AND o.status NOT IN ('refunded', 'partially_refunded'))
     OR EXISTS (SELECT 1 FROM public.shop_orders o JOIN public.shop_payouts p ON p.order_id = o.id
                 WHERE o.shop_id = v_shop.id AND p.status IN ('pending', 'failed')) THEN
    RAISE EXCEPTION 'shop_has_unsettled_orders' USING ERRCODE = '55000',
      HINT = 'A buyer''s problem report or a payout is still open. You can close your shop once it is settled.';
  END IF;

  SELECT COALESCE(array_agg(p), '{}') INTO v_paths FROM (
    SELECT ph.storage_path AS p FROM public.shop_photos ph WHERE ph.owner_id = v_uid
    UNION ALL
    SELECT ip.storage_path FROM public.shop_item_photos ip WHERE ip.owner_id = v_uid) x;
  DELETE FROM public.shop_photos WHERE owner_id = v_uid;
  DELETE FROM public.shop_item_photos WHERE owner_id = v_uid;
  -- CHANGED (SHO-036 review): live_at clears too, as shops_withdraw_item does.
  UPDATE public.shop_items SET status = 'withdrawn', live_at = NULL, updated_at = now()
   WHERE shop_id = v_shop.id AND status IN ('live', 'pending_review');
  DELETE FROM public.shop_follows WHERE shop_id = v_shop.id;
  -- Open custom requests close, and each buyer hears why. Each row is closed once (RETURNING picks only rows still
  -- open), so nobody is told twice.
  FOR r IN
    UPDATE public.shop_custom_requests
       -- CHANGED (SHO-036 review): closed_reason says the shop closed it, so neither side reads "withdrew".
       SET status = 'withdrawn', closed_reason = 'shop_closed', closed_at = now(), updated_at = now()
     WHERE shop_id = v_shop.id AND status IN ('requested', 'quoted')
    RETURNING buyer_id
  LOOP
    CONTINUE WHEN r.buyer_id IS NULL OR public.are_users_blocked(r.buyer_id, v_uid);
    PERFORM public.declutter_notify(r.buyer_id, 'info', 'Custom order request closed',
      format('%s closed its shop, so your custom order request is closed. Nothing was charged.', v_shop.name),
      '/shops/orders', v_uid);
  END LOOP;
  -- CHANGED (SMA-09): opening again starts with custom orders off, as the open form shows it.
  UPDATE public.shops SET closed_at = now(), paused = true, custom_orders = 'off', updated_at = now() WHERE id = v_shop.id;
  RETURN v_paths;
END;
$fn$;
REVOKE ALL ON FUNCTION public.shops_close_my_shop() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_close_my_shop() TO authenticated, service_role;
