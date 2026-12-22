-- FTU-0540 (first-time-user audit): someone on a crew could read only their own spot, so they arrived beside people
-- they had no names for. The poster has always seen the whole crew (GroupJobHelpers).
--
-- What this does: NEW public.get_crew_roster(p_job_id) -> is_me, first_name, avatar_url for each member who accepted
-- their spot, to a caller who accepted theirs on the same crew. Nothing else: no id, last name, contact, pay or step.
-- A teammate across a block, or banned, comes back without a name or photo (declutter_names_hidden, the shared rule),
-- so the count still matches who will be there. A cancelled job gives nothing.
-- Replay-safe: CREATE OR REPLACE. Proof: src/test/pglite/crewRosterFirstNames.pglite.mjs (3x replay).

CREATE OR REPLACE FUNCTION public.get_crew_roster(p_job_id uuid)
RETURNS TABLE(is_me boolean, first_name text, avatar_url text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
  SELECT m.helper_id = me.helper_id,
         CASE WHEN h.hidden THEN NULL
              ELSE NULLIF(split_part(btrim(public.member_display_name(p.full_name, NULL)), ' ', 1), '') END,
         CASE WHEN h.hidden THEN NULL ELSE p.avatar_url END
    FROM public.group_job_helpers me
    JOIN public.jobs j ON j.id = me.job_id AND j.is_group_job IS TRUE AND j.status::text <> 'cancelled'
    JOIN public.group_job_helpers m ON m.job_id = me.job_id AND m.helper_id IS NOT NULL
                                   AND m.status = 'accepted' AND m.helper_confirmed_at IS NOT NULL
    LEFT JOIN public.profiles p ON p.user_id = m.helper_id
   CROSS JOIN LATERAL (SELECT m.helper_id <> me.helper_id
                              AND public.declutter_names_hidden(me.helper_id, m.helper_id) AS hidden) h
   WHERE me.job_id = p_job_id
     AND me.helper_id = (SELECT auth.uid())
     AND me.status = 'accepted'
     AND me.helper_confirmed_at IS NOT NULL
   ORDER BY (m.helper_id = me.helper_id) DESC, m.joined_at, m.id
$fn$;
REVOKE ALL ON FUNCTION public.get_crew_roster(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_crew_roster(uuid) TO authenticated, service_role;
COMMENT ON FUNCTION public.get_crew_roster(uuid) IS 'FTU-0540: first name and photo of the accepted members of a crew, for an accepted member of that crew only.';
