-- SAVED HELPRS "FILTER BY SKILL" FINDS THE HELPR YOU HIRED FOR THAT KIND OF JOB (fix queue 12-03, Q5-116, FTU-0633).
--
-- What was broken: the Saved Helprs filter (useSavedHelpers.ts) kept a Helpr only when the free-typed profiles.skills
-- text contained the category's label, e.g. "lawn care". A Helpr who wrote "mowing, edging" vanished under Lawn care
-- even after mowing your lawn five times. get_my_saved_helpers (newest definition
-- 20261021131322_member_names_first_and_initial.sql) returned nothing about the jobs you did together except a count.
--
-- The fix: the same function, the same rows, the same name rule, filters and order, plus job_categories: the distinct
-- categories of the caller's COMPLETED jobs with that Helpr (the same jobs completed_jobs_together counts), as text[],
-- '{}' when there are none. The client filter matches on that OR the skills text.
--
-- Replay-safe: the return shape changes, so DROP FUNCTION IF EXISTS then CREATE. Nothing in supabase/migrations calls it
-- (grep: only its own definitions). Grants restated as 20261021131322 left them.

DROP FUNCTION IF EXISTS public.get_my_saved_helpers();
CREATE FUNCTION public.get_my_saved_helpers()
 RETURNS TABLE(helper_id uuid, full_name text, avatar_url text, bio text, parish text, skills text, hourly_rate numeric, saved_at timestamp with time zone, completed_jobs_together integer, last_job_at timestamp with time zone, private_note text, available_until timestamp with time zone, job_categories text[])
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT
    fh.helper_id,
    public.display_name_for_viewer(p.full_name, p.user_id) AS full_name,
    p.avatar_url,
    p.bio,
    p.parish,
    p.skills,
    p.hourly_rate,
    fh.created_at AS saved_at,
    COALESCE((
      SELECT count(*)::int
      FROM public.jobs j
      WHERE j.customer_id = fh.customer_id
        AND j.helper_id = fh.helper_id
        AND j.status = 'completed'
    ), 0) AS completed_jobs_together,
    (SELECT max(COALESCE(j.poster_completed_at, j.helper_completed_at, j.updated_at))
       FROM public.jobs j
      WHERE j.customer_id = fh.customer_id
        AND j.helper_id = fh.helper_id
        AND j.status = 'completed') AS last_job_at,
    fh.private_note,
    p.available_until,
    -- ADDED (FTU-0633): the kinds of job you finished together, for "Filter by skill".
    COALESCE((
      SELECT array_agg(DISTINCT j.category::text ORDER BY j.category::text)
      FROM public.jobs j
      WHERE j.customer_id = fh.customer_id
        AND j.helper_id = fh.helper_id
        AND j.status = 'completed'
        AND j.category IS NOT NULL
    ), '{}'::text[]) AS job_categories
  FROM public.favorite_helpers fh
  JOIN public.profiles p ON p.user_id = fh.helper_id
  WHERE fh.customer_id = auth.uid()
    AND p.email_verified
    AND COALESCE(p.ban_status, 'active') = 'active'
    AND NOT public.are_users_blocked(fh.customer_id, fh.helper_id)  -- TS-011 block filter
  ORDER BY fh.created_at DESC;
$function$;
REVOKE ALL ON FUNCTION public.get_my_saved_helpers() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_saved_helpers() TO authenticated, service_role;
