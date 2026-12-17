-- JOB-579: an admin can see and lift an application restriction.
--
-- WHAT WAS BROKEN. Restrict applications (RestrictApplicationsDialog) inserts a helper_shadowbans row, and
-- is_helper_shadowbanned then blocks the member's applications, direct accepts and instant book until expires_at. No
-- admin screen read the table, so a restriction applied by mistake could not be seen or undone before it expired.
--
-- THE FIX. admin_lift_helper_restriction(p_helper_id): admin only. It ends every ACTIVE restriction on that member by
-- setting expires_at = now() (the row stays as history; is_helper_shadowbanned reads expires_at > now(), so the block
-- ends at once) and writes one admin_audit_log row naming how many it ended. The client reads active rows through
-- the existing admin policy on helper_shadowbans (20260418082439); this RPC is the lift path the screen uses, so the
-- lift is always audited. No money, fee or ID rule is touched.
--
-- Replay-safe: CREATE OR REPLACE (plpgsql bodies are not resolved at create time). Proof:
-- src/test/pglite/adminLiftHelperRestriction.pglite.mjs.

CREATE OR REPLACE FUNCTION public.admin_lift_helper_restriction(p_helper_id uuid)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  v_uid uuid := auth.uid();
  v_ended integer;
BEGIN
  IF v_uid IS NULL OR NOT public.has_role(v_uid, 'admin') THEN
    RAISE EXCEPTION 'admin_only' USING ERRCODE = '42501';
  END IF;

  UPDATE public.helper_shadowbans
     SET expires_at = now()
   WHERE helper_id = p_helper_id
     AND expires_at > now();
  GET DIAGNOSTICS v_ended = ROW_COUNT;

  IF v_ended = 0 THEN
    RAISE EXCEPTION 'restriction_not_found';
  END IF;

  INSERT INTO public.admin_audit_log (admin_id, action, target_type, target_id, details)
  VALUES (v_uid, 'helper_restriction_lifted', 'user', p_helper_id::text, jsonb_build_object('ended', v_ended));
  RETURN v_ended;
END;
$fn$;

REVOKE ALL ON FUNCTION public.admin_lift_helper_restriction(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_lift_helper_restriction(uuid) TO authenticated, service_role;
