-- GRO-03, GRO-14 (audit 2026-12-27): two true numbers for someone who posts a job, or is thinking about it.
--
-- 1. get_job_match_reach_near(job): of the members the new-job alert already reached (get_job_match_reach, the same rows
--    of job_match_queue), how many are within 30 miles of the job, by the app's own idea of where a member is
--    (member_places). A New Orleans poster read "217 near you" when it was 1. The job's own poster only, behind the
--    same switch; another member, a missing job and a job with no place read NULL: the page then says nothing.
-- 2. helprs_applied_count(category, town): members who applied for that kind of work here and are NOT listed on Find a
--    Helpr (they never picked a skill). A count only, never who; 0 under 3.
--
-- MONEY: none. AUTHZ: counts only, no id, name or place of any member. 2 answers guests, as Find a Helpr does; test
-- accounts, seed rows, banned, deleted, unconfirmed and under-18 members never count.
-- REPLAY-SAFE: CREATE OR REPLACE. Proof: src/test/pglite/reachNearAndApplied.pglite.mjs.

CREATE OR REPLACE FUNCTION public.get_job_match_reach_near(p_job_id uuid)
RETURNS integer
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_lat double precision;
  v_lng double precision;
BEGIN
  PERFORM public.require_feature('job_reach');
  SELECT j.latitude::double precision, j.longitude::double precision INTO v_lat, v_lng
    FROM public.jobs j WHERE j.id = p_job_id AND j.customer_id = v_uid;
  -- Nobody signed in, or not their job: the read above found nothing.
  IF v_lat IS NULL OR v_lng IS NULL THEN
    RETURN NULL;
  END IF;
  RETURN (
    SELECT count(*)::integer
      FROM public.member_places(ARRAY(
             SELECT DISTINCT q.user_id FROM public.job_match_queue q
              WHERE q.job_id = p_job_id AND q.status = 'sent' AND NOT public.is_test_member(q.user_id))) m
     WHERE 2 * 3958.8 * asin(least(1, sqrt(
             power(sin(radians(m.latitude - v_lat) / 2), 2)
             + cos(radians(v_lat)) * cos(radians(m.latitude)) * power(sin(radians(m.longitude - v_lng) / 2), 2)))) <= 30);
END;
$fn$;
REVOKE ALL ON FUNCTION public.get_job_match_reach_near(uuid) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.get_job_match_reach_near(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.helprs_applied_count(p_category text DEFAULT NULL, p_town text DEFAULT NULL)
RETURNS integer
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
  WITH town AS (
    -- "Lafayette Parish, LA" -> "Lafayette", then literal text for LIKE: find_helprs' own reading of the box.
    SELECT replace(replace(replace(NULLIF(btrim(regexp_replace(regexp_replace(left(btrim(COALESCE(p_town, '')), 60),
             '(\s*,\s*|\s+)(la|louisiana)\.?\s*$', '', 'i'), '\s+parish\s*$', '', 'i'), ' ,'), ''), '\', '\\'), '%', '\%'), '_', '\_') AS t
  ), n AS (
    SELECT count(DISTINCT p.user_id)::integer AS c
      FROM public.applications a
      JOIN public.jobs j ON j.id = a.job_id AND j.is_seed IS NOT TRUE
      JOIN public.profiles p ON p.user_id = a.helper_id
      CROSS JOIN town
     WHERE (NULLIF(btrim(p_category), '') IS NULL OR j.category::text = btrim(p_category))
       AND (town.t IS NULL OR p.location ILIKE '%' || town.t || '%' ESCAPE '\' OR p.parish ILIKE town.t || '%' ESCAPE '\')
       AND NULLIF(btrim(COALESCE(p.skills, '')), '') IS NULL
       AND p.email_verified AND p.anonymized_at IS NULL AND p.is_seed IS NOT TRUE
       AND (p.ban_status IS NULL OR p.ban_status NOT IN ('banned', 'temp_banned', 'permanently_banned'))
       AND NOT COALESCE(public.member_under_18(p.user_id), false)
       AND NOT public.is_test_member(p.user_id)
  )
  SELECT CASE WHEN n.c >= 3 THEN n.c ELSE 0 END FROM n;
$fn$;
REVOKE ALL ON FUNCTION public.helprs_applied_count(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.helprs_applied_count(text, text) TO anon, authenticated, service_role;
