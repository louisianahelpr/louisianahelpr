-- DBR-05 (audit 12-27): an alert for "sofa" never told anyone about a couch.
--
-- BROKEN: Declutter Browse finds "Couch" for "sofa" and "Bookshelf" for "shelves" (searchMatch.ts wordVariants), but
-- declutter_search_matches, the rule the saved-search alerts, the "N new" counts and declutter_browse read, knew neither.
-- Measured on prod 12-27: "sofa" shows 3 items on screen and the alert rule found 1.
-- FIX: each query word may also be one of its synonyms (at the start of a word), or the "f" / "fe" singular of a "ves" plural. The groups are a COPY
-- of SYNONYM_GROUPS in src/lib/declutter/searchMatch.ts (stemmed words); src/test/declutterAlertWords1227.test.ts keeps
-- the two equal. Everything else is verbatim from 20261211190500.
--
-- MONEY: none. AUTHZ: none; same signature and INVOKER, reads no table, so the grants of 20261213073819 stay.
-- REPLAY-SAFE: CREATE OR REPLACE. Proof: src/test/pglite/declutterAlertWords.pglite.mjs (3x, red with NEW_MIGRATION=skip).

CREATE OR REPLACE FUNCTION public.declutter_search_matches(p_query text, p_title text, p_description text, p_category text)
RETURNS boolean
LANGUAGE sql
IMMUTABLE PARALLEL SAFE
SET search_path TO 'public', 'pg_temp'
AS $function$
  WITH item AS (
    SELECT COALESCE(string_agg(public.declutter_search_stem(w), ' '), '') AS words
      FROM regexp_split_to_table(
             -- Accents dropped first, as searchMatch.ts does.
             translate(lower(COALESCE(p_title, '') || ' ' || COALESCE(p_description, '') || ' ' || replace(COALESCE(p_category::text, ''), '_', ' ')),
                       'áàâäãåéèêëíìîïóòôöõúùûüýÿñç', 'aaaaaaeeeeiiiiooooouuuuyync'),
             '[^a-z0-9]+') AS w
     WHERE w <> ''
  ), asked AS (
    SELECT public.declutter_search_stem(q) AS word
      FROM regexp_split_to_table(translate(lower(COALESCE(p_query, '')), 'áàâäãåéèêëíìîïóòôöõúùûüýÿñç', 'aaaaaaeeeeiiiiooooouuuuyync'), '[^a-z0-9]+') AS q
     WHERE q <> ''
  )
  SELECT NOT EXISTS (
    SELECT 1
      FROM asked a, item
     WHERE strpos(item.words, a.word) = 0
       -- "shelves" stems to "shelve": also "shelf"; "knives" to "knive": also "knife".
       AND NOT (length(a.word) >= 5 AND right(a.word, 2) = 've'
                AND (strpos(item.words, left(a.word, -2) || 'f') > 0 OR strpos(item.words, left(a.word, -2) || 'fe') > 0))
       AND NOT EXISTS (
         SELECT 1
           FROM (VALUES
             ('sofa couch loveseat settee'),
             ('tv television'),
             ('fridge refrigerator'),
             ('bike bicycle'),
             ('stroller pram'),
             ('dresser bureau'),
             ('rug carpet'),
             ('nightstand bedside'),
             ('sneaker trainer'),
             ('pc computer desktop')
           ) AS same(words), LATERAL regexp_split_to_table(same.words, ' ') AS other
          WHERE a.word = ANY (string_to_array(same.words, ' '))
            -- At the start of a word only: "carpet" is not in "drugstore" because "rug" is.
            AND other <> a.word
            AND strpos(' ' || item.words, ' ' || other) > 0
       )
  )
$function$;
