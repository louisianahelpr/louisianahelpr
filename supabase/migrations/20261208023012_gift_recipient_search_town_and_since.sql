-- Fix queue 12-03 Q4-27, FTU-0679 (+ FTU-1370): the gift card recipient search tells two "Ashley B." apart.
--
-- WHAT WAS WRONG. search_profiles_by_name returned only user_id, "First L." and avatar_url, so two members who share a
-- first name and initial looked the same apart from a generated avatar colour. A gift card paid to the wrong one can
-- only be claimed by that account.
--
-- FIX. Two more columns, both already public on the member's profile page (get_safe_profiles gives every signed-in
-- caller p.location and p.created_at, and /u shows them as the town line and "Member since Mon YYYY"):
--   location   the member's own public town line (p.location), or NULL
--   member_since when they joined (p.created_at), for "since Oct 2026". Not named created_at: a RETURNS TABLE column is
--              a plpgsql variable, and the rate-log reads below use an unqualified created_at.
-- No email, no surname, no new fact about anyone. Match, sort, rate limit, ban, verified and seed gates are verbatim.
--
-- REPLAY-SAFETY: a RETURNS TABLE change needs DROP + CREATE (CREATE OR REPLACE cannot change the row type). DROP
-- FUNCTION IF EXISTS then CREATE, so the file applies cleanly again. Nothing in SQL depends on this function (clients
-- and create-gift-card-checkout call it by name over PostgREST). Grants restated exactly as 20261021131322 (prod
-- proacl: authenticated + service_role, never anon).
DROP FUNCTION IF EXISTS public.search_profiles_by_name(text);

-- search_profiles_by_name: restated from 20261021131322_member_names_first_and_initial.sql; adds location + member_since.
CREATE FUNCTION public.search_profiles_by_name(query text)
 RETURNS TABLE(user_id uuid, full_name text, avatar_url text, location text, member_since timestamp with time zone)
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
  -- — so the rate limit itself can't be bypassed by staying under the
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
  SELECT p.user_id, d.name, p.avatar_url, nullif(trim(p.location), ''), p.created_at
  FROM public.profiles p
  CROSS JOIN LATERAL (SELECT public.display_name_for_viewer(p.full_name, p.user_id) AS name) d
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
