-- MSG-08 and MSG-02 (audit 12-25): where a member is, when their profile holds a ZIP or a parish and no position.
--
-- BROKEN: the welcome emails and the quiet-member email read only profiles.latitude. Measured 12-25: 20 of 287 members
-- have one, 222 have a ZIP and 224 a parish, so a member who told us their ZIP was treated as someone we know nothing
-- about.
-- FIX: member_places(ids) answers with the app's own rule (useDeclutterOrigin -> deriveFallbackLocation, and
-- declutter_first_screen): the saved position, else the middle of the ZIP's parish, else of the profile's parish.
-- `exact` is false for the last two. No row for a member with none of them. The parish table is a COPY of
-- PARISH_CENTROIDS (src/lib/parishCentroids.ts), held equal by src/test/quietMemberEmail.test.ts.
--
-- MONEY: none. AUTHZ: reads other members' places, so service_role only. REPLAY-SAFE: CREATE OR REPLACE.
-- Proof: src/test/pglite/quietMemberEmail.pglite.mjs.

CREATE OR REPLACE FUNCTION public.member_places(p_user_ids uuid[])
RETURNS TABLE (user_id uuid, latitude double precision, longitude double precision, exact boolean, parish text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $fn$
  WITH centroid (parish, lat, lng) AS (VALUES
    ('Orleans', 29.9511, -90.0715),
    ('Jefferson', 29.9494, -90.1486),
    ('St. Tammany', 30.4218, -89.9986),
    ('East Baton Rouge', 30.4583, -91.1403),
    ('Lafayette', 30.2241, -92.0198),
    ('Caddo', 32.5776, -93.8773),
    ('Calcasieu', 30.2266, -93.2174),
    ('Ouachita', 32.4807, -92.1193),
    ('Rapides', 31.2911, -92.4451),
    ('Bossier', 32.5232, -93.6629),
    ('Tangipahoa', 30.6260, -90.4290),
    ('St. Bernard', 29.7574, -89.7892),
    ('Plaquemines', 29.4716, -89.6553),
    ('Livingston', 30.4441, -90.7301),
    ('Ascension', 30.2046, -90.9046),
    ('Iberia', 30.0085, -91.8276),
    ('Lafourche', 29.4513, -90.3085),
    ('Terrebonne', 29.5833, -90.7050),
    ('St. Charles', 29.9358, -90.3661),
    ('Vermilion', 29.8732, -92.2987),
    ('St. Landry', 30.6905, -92.0123),
    ('Acadia', 30.2775, -92.4111),
    ('Natchitoches', 31.7232, -93.0860),
    ('Webster', 32.7184, -93.3360),
    ('Beauregard', 30.6477, -93.3500),
    ('Allen', 30.6486, -92.8294),
    ('St. Mary', 29.6377, -91.4490),
    ('Pointe Coupee', 30.7088, -91.5969),
    ('St. Martin', 30.1271, -91.6021),
    ('St. James', 30.0289, -90.7929),
    ('St. John the Baptist', 30.1247, -90.4892),
    ('Washington', 30.8478, -90.0411),
    ('Avoyelles', 31.0658, -92.0061),
    ('Evangeline', 30.7349, -92.4142),
    ('Vernon', 31.1080, -93.1834),
    ('Sabine', 31.5650, -93.5520),
    ('DeSoto', 32.0596, -93.7397),
    ('Bienville', 32.3504, -92.9899),
    ('Jackson', 32.2989, -92.5595),
    ('Lincoln', 32.6053, -92.6629),
    ('Union', 32.8323, -92.3713),
    ('Morehouse', 32.8156, -91.7929),
    ('West Carroll', 32.7951, -91.4489),
    ('East Carroll', 32.7333, -91.2358),
    ('Madison', 32.3633, -91.2275),
    ('Tensas', 32.0036, -91.3433),
    ('Concordia', 31.4424, -91.6379),
    ('Catahoula', 31.6628, -91.8551),
    ('LaSalle', 31.6747, -92.1597),
    ('Grant', 31.5949, -92.5638),
    ('Winn', 31.9460, -92.6402),
    ('Caldwell', 32.0921, -92.1225),
    ('Franklin', 32.1304, -91.6749),
    ('Richland', 32.4131, -91.7654),
    ('West Baton Rouge', 30.4661, -91.3145),
    ('Iberville', 30.3164, -91.3469),
    ('West Feliciana', 30.8772, -91.4044),
    ('East Feliciana', 30.8442, -91.0429),
    ('St. Helena', 30.8175, -90.7068),
    ('Assumption', 29.9101, -91.0628),
    ('Cameron', 29.8324, -93.1700),
    ('Jefferson Davis', 30.2649, -92.8127),
    ('Red River', 32.0950, -93.3360),
    ('Claiborne', 32.8221, -92.9963)
  ),
  m AS (
    SELECT p.user_id, p.latitude, p.longitude, p.latitude IS NOT NULL AND p.longitude IS NOT NULL AS exact,
           COALESCE(
             CASE WHEN regexp_replace(COALESCE(p.zip_code, ''), '[^0-9]', '', 'g') ~ '^[0-9]{5}'
                  THEN public.get_parish_for_zip(left(regexp_replace(p.zip_code, '[^0-9]', '', 'g'), 5)) END,
             p.parish) AS parish
      FROM public.profiles p
     WHERE p.user_id = ANY (p_user_ids)
  )
  SELECT m.user_id,
         CASE WHEN m.exact THEN m.latitude::double precision ELSE c.lat::double precision END,
         CASE WHEN m.exact THEN m.longitude::double precision ELSE c.lng::double precision END,
         m.exact,
         regexp_replace(m.parish, ' Parish$', '', 'i')
    FROM m
    LEFT JOIN centroid c ON c.parish = regexp_replace(m.parish, ' Parish$', '', 'i')
   WHERE m.exact OR c.parish IS NOT NULL;
$fn$;

REVOKE ALL ON FUNCTION public.member_places(uuid[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.member_places(uuid[]) TO service_role;
