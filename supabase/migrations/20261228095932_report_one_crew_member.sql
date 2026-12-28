-- JWO-23 (audit 2026-12-27, high): on a crew job the poster is told to report a problem within 24 hours or a Helpr's
-- part is approved and paid on its own, and there was no button for it until the last member finished. The app now has
-- the button on each member who finished their part, and this is the call behind it.
--
-- It opens the SAME problem report as "Something's not right" (rpc_open_dispute -> open_dispute_as): the job becomes
-- disputed, so approve_early_crew_members, rpc_poster_approve_member and crew_members_due_early_payout all leave the
-- crew's money alone until a person decides. What it adds, on the server and not in the browser:
--   * only the poster of a crew job under way can call it;
--   * the member is on this crew, said yes to their spot, and their work is not confirmed yet (a confirmed part is paid,
--     so a report could not hold it: rpc_decide_crew_dispute refuses to refund one);
--   * the report names the member, so the person who decides knows whose part it is about.
-- No fee, strike or payment time changes here.
CREATE OR REPLACE FUNCTION public.rpc_report_crew_member_problem(
  _job_id uuid, _member_id uuid, _reason text, _evidence_urls text[] DEFAULT '{}'::text[])
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_job record;
  v_slot record;
  v_reason text := btrim(COALESCE(_reason, ''));
  v_name text;
  v_label text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;

  -- Lock order jobs -> roster slot -> disputes, as rpc_poster_approve_member and approve_early_crew_members: whichever
  -- of the report and the approval comes first, the other reads it.
  SELECT j.id, j.customer_id, j.is_group_job, j.status::text AS status
    INTO v_job
    FROM public.jobs j
   WHERE j.id = _job_id
   FOR UPDATE;
  IF v_job.id IS NULL THEN
    RAISE EXCEPTION 'job_not_found';
  END IF;
  IF v_job.customer_id IS DISTINCT FROM v_uid THEN
    RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501';
  END IF;
  IF v_job.is_group_job IS NOT TRUE THEN
    RAISE EXCEPTION 'not_a_crew_job'
      USING HINT = 'This job has one Helpr: report the job itself.';
  END IF;
  -- A report already open holds the whole crew's pay. A second one would only add photos to it and drop these words.
  IF v_job.status = 'disputed' OR EXISTS (
    SELECT 1 FROM public.disputes d WHERE d.job_id = _job_id AND d.status = 'open') THEN
    RAISE EXCEPTION 'dispute_already_open'
      USING HINT = 'A problem is already reported on this job, and the crew''s payment is on hold.';
  END IF;
  IF v_job.status <> 'in_progress' THEN
    RAISE EXCEPTION 'job_not_active'
      USING HINT = 'You can report a crew member''s work while the job is under way.';
  END IF;

  SELECT g.id, g.status, g.helper_confirmed_at, g.poster_confirmed_completion_at
    INTO v_slot
    FROM public.group_job_helpers g
   WHERE g.job_id = _job_id AND g.helper_id = _member_id
   FOR UPDATE;
  IF v_slot.id IS NULL OR v_slot.status IS DISTINCT FROM 'accepted' OR v_slot.helper_confirmed_at IS NULL THEN
    RAISE EXCEPTION 'not_on_this_crew' USING ERRCODE = '42501';
  END IF;
  IF v_slot.poster_confirmed_completion_at IS NOT NULL THEN
    RAISE EXCEPTION 'already_approved'
      USING HINT = 'This crew member''s work is already confirmed.';
  END IF;

  -- open_dispute_as' own floor, on the poster's words alone: the name added below must not make an empty report pass.
  IF v_reason = '' OR right(v_reason, 1) = ':' OR length(v_reason) < 15 THEN
    RAISE EXCEPTION 'dispute_needs_description'
      USING HINT = 'Describe what happened. Our team decides this from your words.';
  END IF;

  SELECT public.member_display_name(p.full_name, 'A crew member') INTO v_name
    FROM public.profiles p WHERE p.user_id = _member_id;
  v_name := COALESCE(v_name, 'A crew member');
  -- "Poor quality work: ..." becomes "Poor quality work: About Eli R.: ...", so the picked reason still leads.
  v_label := substring(v_reason FROM '^[^:]{1,80}: ');
  RETURN public.rpc_open_dispute(
    _job_id,
    COALESCE(v_label, '') || 'About ' || v_name || ': ' || substr(v_reason, length(COALESCE(v_label, '')) + 1),
    COALESCE(_evidence_urls, '{}'::text[]));
END;
$function$;

REVOKE ALL ON FUNCTION public.rpc_report_crew_member_problem(uuid, uuid, text, text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_report_crew_member_problem(uuid, uuid, text, text[]) TO authenticated, service_role;
