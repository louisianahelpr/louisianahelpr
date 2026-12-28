-- An admin can clear an app problem she has dealt with (ADM-07, audit 2026-12-27)
--
-- The home's "27 Health alerts" opened a list with no button. "Mark handled" moves an open item to 'verifying': it leaves her
-- list, it is NOT closed (the check that found it still has to pass), and the next time the problem happens
-- ops_alert_apply opens it again. Every tap is in the audit log.
CREATE OR REPLACE FUNCTION public.admin_alert_handled(p_id uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_title text;
BEGIN
  IF v_uid IS NULL OR NOT COALESCE(public.has_role(v_uid, 'admin'::public.app_role), false) THEN
    RAISE EXCEPTION 'admin_only' USING ERRCODE = '42501';
  END IF;
  UPDATE public.ops_alert_ledger
     SET status = 'verifying', verify_note = 'An admin marked it handled', updated_at = now()
   WHERE id = p_id AND status = 'open'
  RETURNING title INTO v_title;
  IF NOT FOUND THEN
    RETURN false;
  END IF;
  INSERT INTO public.admin_audit_log (admin_id, action, target_type, target_id, details)
  VALUES (v_uid, 'app_problem_handled', 'ops_alert', p_id::text, jsonb_build_object('title', v_title));
  RETURN true;
END;
$function$;
REVOKE ALL ON FUNCTION public.admin_alert_handled(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_alert_handled(uuid) TO authenticated, service_role;
