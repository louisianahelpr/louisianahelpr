-- A Declutter alert for "dọn dẹp" matched almost every item, and one for "sillón" missed a title typed "sillón" with the
-- accent as its own mark. declutter_search_matches dropped accents by a fixed list of letters, so any other accent split
-- a word into single letters; Browse (fold() in src/lib/declutter/searchMatch.ts) drops every accent mark. It also read
-- a search of any length: 10,000 words took over a second an item, inside the job that sends every saved-search alert.
-- FIX: accents are dropped as Browse drops them (NFD, then the marks), in the item's words and the search's; and only a
-- search's first 200 characters and 40 letters a word are read, the Jobs search's limits (20261228061304). Browse reads
-- the same. Everything else, the synonyms included, is verbatim from 20261228061700.
-- job_search_patterns is not shared: it builds expressions from its own word groups and stems, and members may not call it.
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
             lower(regexp_replace(normalize(COALESCE(p_title, '') || ' ' || COALESCE(p_description, '') || ' ' || replace(COALESCE(p_category::text, ''), '_', ' '), NFD),
                                  '[\u0300-\u036f]', '', 'g')),
             '[^a-z0-9]+') AS w
     WHERE w <> ''
  ), asked AS (
    SELECT public.declutter_search_stem(left(q, 40)) AS word
      FROM regexp_split_to_table(lower(regexp_replace(normalize(left(COALESCE(p_query, ''), 200), NFD), '[\u0300-\u036f]', '', 'g')), '[^a-z0-9]+') AS q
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
