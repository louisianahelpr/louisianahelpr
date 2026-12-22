-- JOB-290: "Mark reviewed" on a job waiting for the poster's approval recorded who closed it and when, never why.
-- The next admin (and the 7-day money alarm for a reviewed job still holding escrow) had nothing to go on.
-- Same function, one more optional argument: the admin's note, kept in the audit row. No money moves here.
-- The old one-argument signature is dropped first, so a call with only p_job_id stays unambiguous (an open tab on
-- the older page keeps working through the default).
DROP FUNCTION IF EXISTS public.resolve_approval_escalation(uuid);

CREATE OR REPLACE FUNCTION public.resolve_approval_escalation(p_job_id uuid, p_note text DEFAULT NULL)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_escalated_at timestamptz;
  v_note text := left(nullif(btrim(coalesce(p_note, '')), ''), 500);
BEGIN
  IF v_uid IS NULL OR NOT public.has_role(v_uid, 'admin') THEN
    RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501';
  END IF;
  UPDATE public.job_approval_escalations
     SET resolved_at = now(), resolved_by = v_uid, resolution = 'reviewed'
   WHERE job_id = p_job_id AND resolved_at IS NULL
  RETURNING escalated_at INTO v_escalated_at;
  IF NOT FOUND THEN
    RETURN false;
  END IF;
  INSERT INTO public.admin_audit_log (admin_id, action, target_type, target_id, details)
  VALUES (v_uid, 'resolve_approval_escalation', 'job', p_job_id::text,
          jsonb_strip_nulls(jsonb_build_object('escalated_at', v_escalated_at, 'resolution', 'reviewed', 'note', v_note)));
  RETURN true;
END;
$fn$;
REVOKE ALL ON FUNCTION public.resolve_approval_escalation(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.resolve_approval_escalation(uuid, text) TO authenticated, service_role;
