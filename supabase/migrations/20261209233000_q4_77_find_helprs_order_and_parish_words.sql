-- Q4-77 (fix queue 1203, FTU-0206 + FTU-0207): Find a Helpr's order and its town search.
--
-- FTU-0206: the list was photo first, then the OLDEST sign-up first (ORDER BY (p.avatar_url IS NOT NULL) DESC,
-- p.created_at ASC), with no reviews, rating or jobs done in it. Now: when a town is typed, members whose town IS that
-- town come first; then the most reviews, the best rating, the most jobs done as a Helpr (the same numbers the cards
-- show, read from get_public_profile_stats in one call for the whole candidate list, so the order and the cards never
-- disagree), then a photo, then the newest sign-up.
--
-- FTU-0207: the cards print "Lafayette Parish", but the parish is stored as "Lafayette", so typing it the way the card
-- prints it ("Lafayette Parish", or "New Iberia, LA") matched nothing. The typed town drops a trailing ", LA",
-- " Louisiana" and " Parish" before matching, and the town also matches anywhere in the member's town, not only at
-- its start.
--
-- The body restates the newest definition (20261109212142_find_helprs_guests_may_view.sql) with only the town words,
-- the town match and the ORDER BY changed. Same signature, same columns, same grants. Replay-safe: CREATE OR REPLACE.
-- Proof: src/test/pglite/findHelprsDirectory.pglite.mjs (Q477=skip runs without this file: the Q4-77 checks FAIL).

CREATE OR REPLACE FUNCTION public.find_helprs(p_skill text DEFAULT NULL, p_town text DEFAULT NULL, p_limit integer DEFAULT 30)
RETURNS TABLE(user_id uuid, full_name text, avatar_url text, skills text, town text, parish text, is_id_verified boolean)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_me uuid := auth.uid();
  v_skill text := NULLIF(btrim(COALESCE(p_skill, '')), '');
  v_town text := NULLIF(btrim(COALESCE(p_town, '')), '');
  v_limit integer := LEAST(GREATEST(COALESCE(p_limit, 30), 1), 50);
BEGIN
  -- F071 (owner 11-09): a guest may VIEW the list (the same masked names, towns and skills a public /u page shows);
  -- only acting on it (offering a job) needs an account. A signed-in member who is banned still gets nothing.
  -- is_caller_banned() is false for a NULL uid, so a guest passes without the bare-NULL-uid shape the DB smoke refuses.
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  IF length(v_skill) > 60 OR length(v_town) > 60 THEN
    RAISE EXCEPTION 'search_too_long' USING ERRCODE = '22023';
  END IF;

  -- FTU-0207: "Lafayette Parish", "New Iberia, LA", "Houma Louisiana" search as "Lafayette", "New Iberia", "Houma".
  IF v_town IS NOT NULL THEN
    v_town := NULLIF(btrim(regexp_replace(regexp_replace(v_town, '[,\s]+(la|louisiana)\.?$', '', 'i'), '\s+parish$', '', 'i')), '');
  END IF;

  RETURN QUERY
  WITH cand AS (
    SELECT p.user_id AS uid,
           public.display_name_for_viewer(p.full_name, p.user_id) AS shown_name,
           p.avatar_url AS photo,
           p.skills AS skill_words,
           NULLIF(btrim(p.location), '') AS town_words,
           p.parish AS parish_words,
           (p.idv_status IS NOT DISTINCT FROM 'verified') AS id_checked,
           (v_town IS NOT NULL AND lower(btrim(COALESCE(p.location, ''))) = lower(v_town)) AS town_exact,
           p.created_at AS joined_at
      FROM public.profiles p
     WHERE (v_me IS NULL OR p.user_id <> v_me)
       AND p.email_verified
       AND p.anonymized_at IS NULL
       AND (p.ban_status IS NULL OR p.ban_status NOT IN ('banned', 'temp_banned', 'permanently_banned'))
       AND NULLIF(btrim(COALESCE(p.skills, '')), '') IS NOT NULL
       AND NOT COALESCE(public.member_under_18(p.user_id), false)
       AND (p.is_seed IS NOT TRUE OR NOT (SELECT public.seed_hidden_from_caller()))
       -- A guest never sees a test account, whatever the seed switch says (the public /u page's rule; review note).
       AND (v_me IS NOT NULL OR NOT public.is_test_member(p.user_id))
       AND NOT EXISTS (
         SELECT 1 FROM public.user_blocks b
          WHERE (b.blocker_id = v_me AND b.blocked_id = p.user_id)
             OR (b.blocker_id = p.user_id AND b.blocked_id = v_me)
       )
       -- Typed text is matched as literal text: LIKE's % _ and \ are escaped.
       AND (v_skill IS NULL OR p.skills ILIKE '%' || replace(replace(replace(v_skill, '\', '\\'), '%', '\%'), '_', '\_') || '%' ESCAPE '\')
       AND (v_town IS NULL
            OR p.location ILIKE '%' || replace(replace(replace(v_town, '\', '\\'), '%', '\%'), '_', '\_') || '%' ESCAPE '\'
            OR p.parish ILIKE replace(replace(replace(v_town, '\', '\\'), '%', '\%'), '_', '\_') || '%' ESCAPE '\')
  ),
  -- FTU-0206: the numbers the cards show, read once for the whole list.
  st AS (
    SELECT s.user_id AS uid, s.review_count, s.avg_rating, s.completed_jobs_as_helper
      FROM public.get_public_profile_stats(ARRAY(SELECT c.uid FROM cand c)) s
  )
  SELECT c.uid, c.shown_name, c.photo, c.skill_words, c.town_words, c.parish_words, c.id_checked
    FROM cand c
    LEFT JOIN st ON st.uid = c.uid
   ORDER BY c.town_exact DESC,
            COALESCE(st.review_count, 0) DESC,
            COALESCE(st.avg_rating, 0) DESC,
            COALESCE(st.completed_jobs_as_helper, 0) DESC,
            (c.photo IS NOT NULL) DESC,
            c.joined_at DESC,
            c.uid
   LIMIT v_limit;
END;
$function$;

REVOKE ALL ON FUNCTION public.find_helprs(text, text, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.find_helprs(text, text, integer) TO anon, authenticated;
