-- JOB-495 (Jobs deep audit 12-03, High, fix queue Q1-29): a Helpr taken off a crew was never told.
--
-- GroupJobHelpers.removeHelper deleted the roster row through the policy "Job owner can remove group helpers while
-- staffing", then inserted the "You're no longer on this group job" notice from the poster's browser. The only
-- INSERT policy on notifications is "Admins can insert notifications for any user" (20260311134945; the self-insert
-- was dropped by 20260412180149), so every poster's insert was refused, logged as a warning, and the member got no
-- in-app notice, push or email. sync_job_after_roster_departure moves their application accepted -> rejected and
-- notify_on_application stays silent on that change by design. The confirm dialog promises the removal "lets them
-- know straight away".
--
-- FIX: rpc_poster_remove_crew_member(_job_id, _slot_id), SECURITY DEFINER. It checks the caller is the poster and the
-- job is still 'open' (staffing, the same window the policy allowed), deletes that slot, and writes the member's
-- notice in the same transaction, naming the poster, with job_id set. The DELETE policy is dropped, so this RPC is
-- the only way a poster takes someone off a crew (the definer RPCs that already delete roster rows are unchanged).
--
-- Replay-safe: CREATE OR REPLACE, DROP POLICY IF EXISTS. Proof: src/test/pglite/posterRemoveCrewMember.pglite.mjs
-- (3x, red with NEW_MIGRATION=skip). Guard: src/test/fixQueue1203/q1-29.test.tsx.

CREATE OR REPLACE FUNCTION public.rpc_poster_remove_crew_member(_job_id uuid, _slot_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_job record;
  v_member uuid;
  v_removed uuid;
  v_name text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  IF _job_id IS NULL OR _slot_id IS NULL THEN
    RAISE EXCEPTION 'not_on_this_crew' USING ERRCODE = 'PT404';
  END IF;

  -- Lock the job: the last spot filling (accept_group_application flips it to 'accepted') must not race a removal.
  SELECT j.id, j.title, j.customer_id, j.status::text AS status INTO v_job
    FROM public.jobs j WHERE j.id = _job_id FOR UPDATE;
  IF v_job.id IS NULL THEN
    RAISE EXCEPTION 'job_not_found' USING ERRCODE = 'PT404';
  END IF;
  IF v_job.customer_id IS DISTINCT FROM v_uid THEN
    RAISE EXCEPTION 'not_the_poster' USING ERRCODE = '42501';
  END IF;
  -- Only while the roster is still filling, the window the dropped policy allowed: a booked crew cannot be quietly
  -- edited out from under the people in it.
  IF v_job.status <> 'open' THEN
    RAISE EXCEPTION 'crew_already_booked' USING ERRCODE = '23514',
      HINT = 'The crew is booked, so nobody can be taken off it here.';
  END IF;

  DELETE FROM public.group_job_helpers g
   WHERE g.id = _slot_id AND g.job_id = _job_id
  RETURNING g.id, g.helper_id INTO v_removed, v_member;
  IF v_removed IS NULL THEN
    RAISE EXCEPTION 'not_on_this_crew' USING ERRCODE = 'PT404';
  END IF;

  -- A deleted account leaves helper_id NULL: nobody to tell.
  IF v_member IS NOT NULL THEN
    SELECT public.member_display_name(p.full_name, 'The person who posted this job') INTO v_name
      FROM public.profiles p WHERE p.user_id = v_uid;
    v_name := COALESCE(v_name, 'The person who posted this job');
    INSERT INTO public.notifications (user_id, title, message, type, link, job_id)
    VALUES (
      v_member,
      'You''re no longer on this group job',
      v_name || ' is still putting the crew together for "' || COALESCE(v_job.title, 'this job')
        || '" and took you off it. You haven''t been charged and nothing is owed.',
      'job_updates',
      '/jobs?job=' || _job_id::text,
      _job_id
    );
  END IF;

  RETURN jsonb_build_object('removed', true, 'slot_id', v_removed, 'member_told', v_member IS NOT NULL);
END;
$function$;

REVOKE ALL ON FUNCTION public.rpc_poster_remove_crew_member(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_poster_remove_crew_member(uuid, uuid) TO authenticated, service_role;

DROP POLICY IF EXISTS "Job owner can remove group helpers while staffing" ON public.group_job_helpers;
