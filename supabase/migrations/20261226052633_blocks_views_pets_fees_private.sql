-- Audit 12-25, five places where a member could read something about somebody else through the API.
--
-- SEC-07 A blocked member could read the block row about them: who, when and the written reason. Now only the person who
--        made a block (and admins) reads its row. declutter_my_block_partners() also listed everyone in a block with the
--        caller, and members could call it because the Declutter items policy runs as them; that check moves to the
--        private schema, which the API does not serve, and the public one is left to the server's own functions.
--        The Messages list and badge still have to close a chat with someone who blocked you (the screen already says
--        "This chat is closed."): my_closed_chat_partners() names only people the caller blocked or already has messages
--        with, and never says whose block it is, when, or why. Jobs and Declutter hide a blocked pair in the database.
-- SEC-08 A member could read which members viewed their profile. No screen reads the table; nobody reads it now.
-- SEC-09 Name search still listed someone on the other side of a block (either way).
-- SEC-10 The pet care sheet (vet, emergency contact) opened before the Helpr accepted and stayed open after the job.
--        It now follows the job's private notes (can_read_job_access_notes): from the Helpr's yes until the job is
--        completed or cancelled, crew members included. The hired Helpr outside that window gets an empty sheet, not an
--        error, because older app versions ask on every hired pet job and draw nothing for an empty one.
-- SEC-11 get_parish_activity gave any member our fee income per parish. The column stays (older apps read the row) and is
--        empty for everyone but an admin, and the list is no longer ordered by it.
--
-- REPLAY-SAFETY: CREATE OR REPLACE / DROP POLICY IF EXISTS. Proof: src/test/pglite/accountSecurity1225.pglite.mjs.

-- The statements below lock tables members are using. Waiting behind a long query would queue every later read behind it,
-- so give up after 3s: the deploy fails and can be re-run.
SET lock_timeout = '3s';

-- SEC-07 ---------------------------------------------------------------------------------------------------------------
DROP POLICY IF EXISTS "Users can view blocks involving them" ON public.user_blocks;
DROP POLICY IF EXISTS "Users can view the blocks they made" ON public.user_blocks;
CREATE POLICY "Users can view the blocks they made" ON public.user_blocks
  FOR SELECT TO authenticated
  USING ((SELECT auth.uid()) = blocker_id);

CREATE SCHEMA IF NOT EXISTS private;
-- Using the schema opens nothing by itself: its one table (support_text_throttle) is granted to no member.
GRANT USAGE ON SCHEMA private TO authenticated;

CREATE OR REPLACE FUNCTION private.my_block_partners()
RETURNS uuid[]
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $fn$
  SELECT coalesce(array_agg(DISTINCT CASE WHEN b.blocker_id = (SELECT auth.uid()) THEN b.blocked_id ELSE b.blocker_id END),
                  '{}'::uuid[])
    FROM public.user_blocks b
   WHERE (SELECT auth.uid()) IS NOT NULL
     AND (b.blocker_id = (SELECT auth.uid()) OR b.blocked_id = (SELECT auth.uid()));
$fn$;
REVOKE ALL ON FUNCTION private.my_block_partners() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.my_block_partners() TO authenticated, service_role;

DROP POLICY IF EXISTS "declutter items: seller or switched-on members read live" ON public.declutter_items;
CREATE POLICY "declutter items: seller or switched-on members read live" ON public.declutter_items
  FOR SELECT TO authenticated
  USING (
    seller_id = (SELECT auth.uid())
    OR (status IN ('live', 'reserved')
        AND (SELECT public.feature_enabled_for('declutter'))
        AND NOT seller_hidden
        AND (NOT is_seed OR NOT (SELECT public.seed_hidden_in_discovery()))
        AND NOT (seller_id = ANY (coalesce((SELECT private.my_block_partners()), '{}'::uuid[]))))
    OR EXISTS (SELECT 1 FROM public.declutter_cart_items c
                WHERE c.item_id = declutter_items.id
                  AND c.buyer_id = (SELECT auth.uid())
                  AND c.status = 'paid')
  );

-- Its remaining callers are SECURITY DEFINER functions, which run as the owner.
REVOKE ALL ON FUNCTION public.declutter_my_block_partners() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.declutter_my_block_partners() TO service_role;

CREATE OR REPLACE FUNCTION public.my_closed_chat_partners()
RETURNS uuid[]
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $fn$
  SELECT coalesce(array_agg(DISTINCT p.id), '{}'::uuid[])
    FROM (
      SELECT b.blocked_id AS id FROM public.user_blocks b WHERE b.blocker_id = (SELECT auth.uid())
      UNION ALL
      SELECT b.blocker_id FROM public.user_blocks b
       WHERE b.blocked_id = (SELECT auth.uid())
         AND EXISTS (SELECT 1 FROM public.messages m
                      WHERE (m.sender_id = b.blocker_id AND m.receiver_id = b.blocked_id)
                         OR (m.sender_id = b.blocked_id AND m.receiver_id = b.blocker_id))
    ) p
$fn$;
REVOKE ALL ON FUNCTION public.my_closed_chat_partners() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_closed_chat_partners() TO authenticated, service_role;

-- SEC-08 ---------------------------------------------------------------------------------------------------------------
-- record_profile_view() (SECURITY DEFINER) still writes the row; Download My Data still gives a member their own viewing.
DROP POLICY IF EXISTS "Users can read their own view counts" ON public.profile_views;

-- SEC-09 ---------------------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.search_profiles_by_name(query text)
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
    -- SEC-09: never someone on the other side of a block, whoever made it.
    AND NOT EXISTS (SELECT 1 FROM public.user_blocks b
                     WHERE (b.blocker_id = _uid AND b.blocked_id = p.user_id)
                        OR (b.blocker_id = p.user_id AND b.blocked_id = _uid))
  ORDER BY d.name ASC, p.user_id  -- many members share one "First L.": a stable order
  LIMIT 10;
END;
$function$;
REVOKE ALL ON FUNCTION public.search_profiles_by_name(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.search_profiles_by_name(text) TO authenticated, service_role;

-- SEC-10 ---------------------------------------------------------------------------------------------------------------
DROP POLICY IF EXISTS "Poster or assigned helper reads the pets on a job" ON public.job_pets;
DROP POLICY IF EXISTS "Poster or accepted Helpr reads the pets on a live job" ON public.job_pets;
CREATE POLICY "Poster or accepted Helpr reads the pets on a live job" ON public.job_pets
  FOR SELECT TO authenticated
  USING (
    EXISTS (SELECT 1 FROM public.jobs j WHERE j.id = job_pets.job_id AND j.customer_id = (SELECT auth.uid()))
    OR public.can_read_job_access_notes(job_id)
  );

CREATE OR REPLACE FUNCTION public.get_job_pets(p_job_id uuid)
 RETURNS TABLE(id uuid, name text, species text, breed text, age_years numeric, weight_lbs numeric, color_markings text, photo_url text, feeding_schedule text, medical_notes text, behavioral_notes text, vet_name text, vet_phone text, emergency_contact text, microchip_id text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_uid      uuid := (SELECT auth.uid());
  v_customer uuid;
  v_hired    boolean;
BEGIN
  SELECT j.customer_id,
         coalesce(j.helper_id = v_uid OR j.recurring_helper_id = v_uid, false)
           OR EXISTS (SELECT 1 FROM public.group_job_helpers g WHERE g.job_id = j.id AND g.helper_id = v_uid)
    INTO v_customer, v_hired
    FROM public.jobs j WHERE j.id = p_job_id;

  IF v_customer IS NULL THEN
    RAISE EXCEPTION 'job_not_found';
  END IF;

  -- The poster, or a Helpr hired for the job. An applicant is neither.
  IF v_uid IS DISTINCT FROM v_customer AND NOT v_hired THEN
    RAISE EXCEPTION 'not_authorized';
  END IF;

  -- The hired Helpr reads it from their yes until the job is completed or cancelled (the private notes' own rule).
  IF NOT public.can_read_job_access_notes(p_job_id) THEN
    RETURN;
  END IF;

  RETURN QUERY
    SELECT p.id, p.name, p.species, p.breed, p.age_years, p.weight_lbs,
           p.color_markings, p.photo_url, p.feeding_schedule, p.medical_notes,
           p.behavioral_notes, p.vet_name, p.vet_phone, p.emergency_contact,
           p.microchip_id
      FROM public.job_pets jp
      JOIN public.pet_profiles p ON p.id = jp.pet_id
     WHERE jp.job_id = p_job_id
     ORDER BY p.name;
END;
$function$;
REVOKE ALL ON FUNCTION public.get_job_pets(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_job_pets(uuid) TO authenticated, service_role;

-- SEC-11 ---------------------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_parish_activity(p_limit integer DEFAULT 5)
 RETURNS TABLE(parish text, active_jobs integer, completed_jobs_30d integer, revenue_30d numeric, helper_count integer)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  WITH job_stats AS (
    SELECT COALESCE(j.parish, 'Unknown') AS parish,
      COUNT(*) FILTER (WHERE j.status IN ('open','accepted','in_progress'))::int AS active_jobs,
      COUNT(*) FILTER (WHERE j.status = 'completed' AND COALESCE(j.poster_completed_at, j.helper_completed_at, j.updated_at) > now() - interval '30 days')::int AS completed_jobs_30d,
      COALESCE(SUM(CASE WHEN j.status = 'completed' AND COALESCE(j.poster_completed_at, j.helper_completed_at, j.updated_at) > now() - interval '30 days' THEN COALESCE(j.platform_fee_amount, 0) + COALESCE(j.customer_fee_amount, 0) ELSE 0 END), 0)::numeric(10,2) AS revenue_30d
    FROM public.jobs j WHERE j.parish IS NOT NULL
      -- Q552: test jobs, their fees and their Helprs leave the card with the switch.
      AND (j.is_seed IS NOT TRUE OR NOT (SELECT public.seed_hidden_in_discovery()))
    GROUP BY COALESCE(j.parish, 'Unknown')
  ),
  helper_stats AS (
    SELECT p.parish, COUNT(*)::int AS helper_count
    FROM public.profiles p
    WHERE EXISTS (SELECT 1 FROM public.jobs jj WHERE jj.helper_id = p.user_id
                    AND (jj.is_seed IS NOT TRUE OR NOT (SELECT public.seed_hidden_in_discovery())))
      AND (p.is_seed IS NOT TRUE OR NOT (SELECT public.seed_hidden_in_discovery()))
      AND p.parish IS NOT NULL AND p.email_verified AND COALESCE(p.ban_status, 'active') = 'active'
    GROUP BY p.parish
  )
  SELECT js.parish, js.active_jobs, js.completed_jobs_30d,
         -- SEC-11: our income is an admin's to read; a member gets an empty column.
         CASE WHEN (SELECT public.has_role((SELECT auth.uid()), 'admin'::public.app_role)) THEN js.revenue_30d END AS revenue_30d,
         COALESCE(hs.helper_count, 0) AS helper_count
  FROM job_stats js LEFT JOIN helper_stats hs ON hs.parish = js.parish
  WHERE (js.active_jobs + js.completed_jobs_30d) > 0
  ORDER BY (js.active_jobs * 2 + js.completed_jobs_30d) DESC, js.parish LIMIT p_limit;
$function$;
REVOKE ALL ON FUNCTION public.get_parish_activity(integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_parish_activity(integer) TO authenticated, service_role;
NOTIFY pgrst, 'reload schema';
RESET lock_timeout;
