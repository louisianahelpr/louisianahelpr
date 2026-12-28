-- Two leftovers of the street-address review (N1, 2026-12-28).
--
-- 1. job_place_label: an address with no town and no number still said its street when the kind of street comes first
--    ("Rue Beauregard, LA", "Avenue A, LA"). Restated from 20261228140800 with that refusal added. The same function said
--    the parish for two real towns, Lafourche Crossing and Village St. George; all 597 in src/lib/louisianaTowns.ts now
--    come back as themselves (the proof asks for each).
-- 2. A saved job search matched the place a member typed against the job's FULL address, so a search for a street name
--    told them a job was on it. It matches what they may see, the masked address (mask_job_location), as Browse search
--    does (open_jobs_browse). Two functions: the alert on a new job, and the count of new matches.
--
-- The two are changed in place (pg_get_functiondef), so this stands on whichever definition is newest: main's, or
-- 20261228061304's. Fails closed when the text is not there. Production, SELECT 2026-12-28: 0 saved searches carry a place.
-- Proof: src/test/pglite/savedSearchNeverConfirmsAStreet.pglite.mjs.

CREATE OR REPLACE FUNCTION public.job_place_label(p_location text, p_parish text DEFAULT NULL::text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public'
AS $fn$
  WITH parts AS (
    -- The masked address without its ZIP and state: "St. Martinville, LA" -> "St. Martinville", "Baton Rouge LA" -> "Baton Rouge".
    SELECT btrim(regexp_replace(regexp_replace(btrim(s.part), '\s*\d{5}(-\d{4})?$', ''), '\s+(la|louisiana)\.?$', '', 'i')) AS part, s.ord
      FROM regexp_split_to_table(public.mask_job_location(NULLIF(btrim(p_location), '')), ',') WITH ORDINALITY AS s(part, ord)
  ), town AS (
    SELECT part FROM parts
     WHERE part <> '' AND part !~* '^([a-z]{2}\.?|louisiana|usa|united states)$'
     ORDER BY ord DESC LIMIT 1
  )
  SELECT COALESCE(
    (SELECT part FROM town
      WHERE part !~ '[0-9#]' AND length(part) <= 40
        AND part !~* '\m(apt|apartment|unit|ste|suite|rm|room|fl|floor|bldg|building|lot|trlr|trailer|p\.?\s*o\.?\s*box)\M'
        -- A street whose kind comes first: "Rue Beauregard", "Calle Principal", "Avenue A". No Louisiana town starts so.
        AND part !~* '^(rue|calle|avenida|avenue|ave|highway|hwy|route|rte|camino)\M'
        AND part !~* '\S\s+(street|rd|road|dr|drive|ave|avenue|ln|lane|blvd|boulevard|hwy|highway|ct|court|cir|circle|pkwy|parkway|loop|trl|trail|ter|terrace|cv|cove|way|alley|aly|pl|sq|square|row)\M'
        -- "St" at the end is a street; in the middle it is a saint ("Village St. George").
        AND part !~* '\S\s+st\.?(\s+(n|s|e|w|ne|nw|se|sw|north|south|east|west))?$'),
    (SELECT CASE WHEN x.p ~* '\sparish$' THEN x.p ELSE x.p || ' Parish' END
       FROM (SELECT btrim(p_parish) AS p) x WHERE x.p <> '' AND x.p !~ '[0-9,]' AND length(x.p) <= 40));
$fn$;
REVOKE ALL ON FUNCTION public.job_place_label(text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.job_place_label(text, text) TO service_role;

DO $migrate$
DECLARE
  r record;
  v_oid oid;
  v_def text;
  v_new text;
  v_done boolean;
BEGIN
  FOR r IN
    SELECT * FROM (VALUES
      (1, 'notify_saved_searches_on_new_job', $p$strpos\(lower\(COALESCE\(NEW\.location, ''\)\), lower\(s\.location_keyword\)\)$p$, $q$strpos(lower(COALESCE(public.mask_job_location(NEW.location), '')), lower(s.location_keyword))$q$, 'g'),
      (2, 'saved_search_new_counts', $p$strpos\(lower\(COALESCE\(j\.location, ''\)\), lower\(s\.location_keyword\)\)$p$, $q$strpos(lower(COALESCE(public.mask_job_location(j.location), '')), lower(s.location_keyword))$q$, 'g')
    ) AS t(ord, fn, pat, rep, flags) ORDER BY ord
  LOOP
    v_done := false;
    FOR v_oid IN
      SELECT p.oid FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public' AND p.proname = r.fn
    LOOP
      v_def := pg_get_functiondef(v_oid);
      IF position(r.rep in v_def) > 0 THEN
        v_done := true; -- a replay
        CONTINUE;
      END IF;
      v_new := regexp_replace(v_def, r.pat, r.rep, r.flags);
      IF v_new IS DISTINCT FROM v_def THEN
        EXECUTE v_new;
        v_done := true;
      END IF;
    END LOOP;
    IF NOT v_done THEN
      RAISE EXCEPTION 'saved searches %: the text to change is not in public.%', r.ord, r.fn;
    END IF;
  END LOOP;
END
$migrate$;
