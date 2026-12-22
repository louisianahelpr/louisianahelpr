-- Audit 12-16 lane ftu-02 (first-time-user findings FTU-0206, FTU-0207, FTU-0231): Find a Helpr (/helprs).
--
-- FTU-0206: the list was photo-first, then OLDEST sign-up, with nothing about how a Helpr has done. It now puts first,
--   when a town is typed, members whose town is that town, then those whose town contains it, then parish matches;
--   then Helprs with more published reviews, then more completed jobs as the Helpr (crew jobs included), then a photo, then newest sign-up.
--   The two counts are ordering hints only (the card's numbers still come from get_public_profile_stats); both read
--   one indexed column each (idx_reviews_reviewee_id, idx_jobs_helper_id) and never a test or seed job.
-- FTU-0207: typed "Lafayette Parish", "New Iberia, LA" or "Abbeville Louisiana" found nothing because parish is stored
--   without "Parish" and the town was matched as a prefix. The typed text drops a trailing ", LA" / " Louisiana" and
--   " Parish" before matching, and the town now matches anywhere in the member's town as well as at its start.
-- FTU-0231: each row also returns the member's /u handle (public.handle_for_user, the same visibility rules as the
--   public page, already granted to anon), so the card links straight to /u/<handle> instead of /user/<id> -> redirect.
--
-- Everything else is the LIVE body of 20261109212142_find_helprs_guests_may_view (who is listed, masking, guests,
-- blocks, limits) unchanged. The return type gains a column, so the function is dropped and created again (no other
-- SQL object depends on it); grants restated. Replay-safe.

DROP FUNCTION IF EXISTS public.find_helprs(text, text, integer);

CREATE FUNCTION public.find_helprs(p_skill text DEFAULT NULL, p_town text DEFAULT NULL, p_limit integer DEFAULT 30)
RETURNS TABLE(user_id uuid, full_name text, avatar_url text, skills text, town text, parish text, is_id_verified boolean, handle text)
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
  v_town_like text;
BEGIN
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  IF length(v_skill) > 60 OR length(v_town) > 60 THEN
    RAISE EXCEPTION 'search_too_long' USING ERRCODE = '22023';
  END IF;
  -- FTU-0207: "Lafayette Parish, LA" -> "Lafayette". The state first, then the word Parish.
  IF v_town IS NOT NULL THEN
    v_town := regexp_replace(v_town, '(\s*,\s*|\s+)(la|louisiana)\.?\s*$', '', 'i');
    v_town := regexp_replace(v_town, '\s+parish\s*$', '', 'i');
    v_town := NULLIF(btrim(v_town, ' ,'), '');
  END IF;
  -- Typed text is matched as literal text: LIKE's % _ and \ are escaped.
  v_town_like := replace(replace(replace(v_town, '\', '\\'), '%', '\%'), '_', '\_');

  RETURN QUERY
  SELECT p.user_id,
         public.display_name_for_viewer(p.full_name, p.user_id),
         p.avatar_url,
         p.skills,
         NULLIF(btrim(p.location), ''),
         p.parish,
         (p.idv_status IS NOT DISTINCT FROM 'verified'),
         public.handle_for_user(p.user_id)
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
     AND (v_skill IS NULL OR p.skills ILIKE '%' || replace(replace(replace(v_skill, '\', '\\'), '%', '\%'), '_', '\_') || '%' ESCAPE '\')
     AND (v_town IS NULL
          OR p.location ILIKE '%' || v_town_like || '%' ESCAPE '\'
          OR p.parish ILIKE v_town_like || '%' ESCAPE '\')
   ORDER BY
     -- FTU-0206: the typed town itself first ("Lafayette" or "Lafayette, LA"), then a town containing it, then parish.
     CASE WHEN v_town IS NULL THEN 0
          WHEN lower(btrim(p.location)) = lower(v_town) OR p.location ILIKE v_town_like || ',%' ESCAPE '\' THEN 0
          WHEN p.location ILIKE '%' || v_town_like || '%' ESCAPE '\' THEN 1
          ELSE 2 END,
     (SELECT count(*) FROM public.reviews r
       WHERE r.reviewee_id = p.user_id AND r.status = 'published'
         AND r.feedback_visible_at IS NOT NULL AND r.feedback_visible_at <= now()) DESC,
     (SELECT count(*) FROM public.jobs j
       WHERE j.helper_id = p.user_id AND j.status = 'completed' AND j.is_seed IS NOT TRUE)
     -- Q728: a crew has no lead, so a crew job counts for every member on its roster (get_helper_completed_counts' rule).
     + (SELECT count(*) FROM public.group_job_helpers g JOIN public.jobs j ON j.id = g.job_id
         WHERE g.helper_id = p.user_id AND j.is_group_job IS TRUE AND j.helper_id IS DISTINCT FROM p.user_id
           AND j.status = 'completed' AND j.is_seed IS NOT TRUE) DESC,
     (p.avatar_url IS NOT NULL) DESC,
     p.created_at DESC,
     p.user_id
   LIMIT v_limit;
END;
$function$;

REVOKE ALL ON FUNCTION public.find_helprs(text, text, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.find_helprs(text, text, integer) TO anon, authenticated;
