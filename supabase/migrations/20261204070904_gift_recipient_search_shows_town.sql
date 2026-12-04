-- FTU-0679 / FTU-1370 (fix queue 12-03, Q4-27): the gift card name search showed only "First L." and an avatar,
-- so two "Ashley B." rows looked the same and real money could go to the wrong person. Each result now also
-- carries the member's town and the month they joined, so the picker can show "Ashley B. · Lafayette · Member
-- since Oct 2026".
--
-- Same reader, same filters, same name rule, same rate limits as the newest definition
-- (20261021131322_member_names_first_and_initial.sql); only two output columns are added:
--   town          the city from profiles.location, worked out here so no street or ZIP leaves the server
--                 (the same rule as src/lib/locationUtils.ts getCity: drop a trailing state or ZIP part, keep
--                 the last part left). A part that starts with a digit is a street, not a town: NULL.
--   member_since  profiles.created_at (get_safe_profiles already returns it to every signed-in member).
--
-- REPLAY-SAFETY: the return type changes, so DROP IF EXISTS + CREATE (no other function depends on it).
-- Grants restated as the newest file had them.
DROP FUNCTION IF EXISTS public.search_profiles_by_name(text);
CREATE FUNCTION public.search_profiles_by_name(query text)
 RETURNS TABLE(user_id uuid, full_name text, avatar_url text, town text, member_since timestamptz)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  _uid uuid := auth.uid();
  _minute_count int;
  _day_count int;
BEGIN
  IF _uid IS NULL THEN
    RETURN;
  END IF;

  -- Log the attempt first (including short queries), then check the window
  -- so the rate limit itself can't be bypassed by staying under the
  -- 2-character floor.
  INSERT INTO public.profile_search_rate_log (searcher_id) VALUES (_uid);

  SELECT count(*) INTO _minute_count
  FROM public.profile_search_rate_log
  WHERE searcher_id = _uid AND created_at >= now() - interval '1 minute';
  IF _minute_count > 20 THEN
    RAISE EXCEPTION 'rate_limit_minute' USING HINT = 'Too many searches — try again in a minute';
  END IF;

  SELECT count(*) INTO _day_count
  FROM public.profile_search_rate_log
  WHERE searcher_id = _uid AND created_at >= now() - interval '1 day';
  IF _day_count > 200 THEN
    RAISE EXCEPTION 'rate_limit_day' USING HINT = 'Daily search limit reached — try again tomorrow';
  END IF;

  IF length(trim(coalesce(query, ''))) < 2 THEN
    RETURN;
  END IF;

  RETURN QUERY
  SELECT p.user_id, d.name, p.avatar_url, t.town, p.created_at
  FROM public.profiles p
  CROSS JOIN LATERAL (SELECT public.display_name_for_viewer(p.full_name, p.user_id) AS name) d
  CROSS JOIN LATERAL (
    SELECT array_remove(ARRAY(SELECT btrim(x) FROM unnest(string_to_array(coalesce(p.location, ''), ',')) WITH ORDINALITY AS u(x, n) ORDER BY n), '') AS parts
  ) lp
  CROSS JOIN LATERAL (
    SELECT CASE
             WHEN cardinality(lp.parts) > 1
                  AND (lp.parts[cardinality(lp.parts)] ~ '^\d{5}(-\d{4})?$'
                       OR lp.parts[cardinality(lp.parts)] ~ '^[A-Za-z]{2}(\s+\d{5}(-\d{4})?)?$')
               THEN lp.parts[cardinality(lp.parts) - 1]
             ELSE lp.parts[cardinality(lp.parts)]
           END AS raw_town
  ) rt
  CROSS JOIN LATERAL (SELECT CASE WHEN rt.raw_town ~ '^\d' THEN NULL ELSE nullif(rt.raw_town, '') END AS town) t
  WHERE p.user_id <> _uid
    AND d.name IS NOT NULL
    -- A typed full name still finds the person: it is shortened the same way first, so "Lexi Lombas"
    -- and "Lexi Lxyz" both find every "Lexi L." and neither confirms a surname.
    AND (d.name ILIKE '%' || trim(query) || '%'
         OR d.name ILIKE '%' || public.member_display_name(trim(query), NULL) || '%')  -- a blank query shortens to NULL: no match
    AND p.email_verified
    AND (p.ban_status IS NULL OR p.ban_status NOT IN ('temp_banned', 'permanently_banned'))
    -- Q552: test accounts are not findable once the launch switch is on.
    AND (p.is_seed IS NOT TRUE OR NOT public.seed_hidden_in_discovery())
  ORDER BY d.name ASC, p.user_id  -- many members share one "First L.": a stable order
  LIMIT 10;
END;
$function$;
REVOKE ALL ON FUNCTION public.search_profiles_by_name(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.search_profiles_by_name(text) TO authenticated, service_role;
