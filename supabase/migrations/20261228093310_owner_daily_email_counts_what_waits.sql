-- The daily email's "Needs a look" is the admin home's own numbers (ADM-06, audit 2026-12-27)
--
-- It counted Declutter payouts with status 'failed', which the app is still retrying, and not the ones that gave up and wait
-- for her ('held_for_review'), so it said 0 exactly when she was needed. It said nothing about payouts on hold, disputes,
-- stuck jobs, ID reviews or refunds, and mixed support messages into its reports. It now asks the one function the home
-- asks. That function answers admins only, and this email is written by the server, so this reads it as one of the real
-- admins, for the length of the call; only the service role may call it, and it returns counts, never names.
CREATE OR REPLACE FUNCTION public.owner_waiting_counts()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_admin uuid;
  v_sub text := current_setting('request.jwt.claim.sub', true);
  v_claims text := current_setting('request.jwt.claims', true);
  v_out jsonb;
BEGIN
  SELECT r.user_id INTO v_admin
    FROM public.user_roles r
    JOIN public.profiles p ON p.user_id = r.user_id
   WHERE r.role = 'admin'::public.app_role AND p.is_seed IS NOT TRUE AND NOT public.is_test_subject(r.user_id)
   ORDER BY r.user_id
   LIMIT 1;
  IF v_admin IS NULL THEN
    RAISE EXCEPTION 'no_admin';
  END IF;
  PERFORM set_config('request.jwt.claim.sub', v_admin::text, true),
          set_config('request.jwt.claims', jsonb_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  BEGIN
    v_out := public.admin_queue_counts();
  EXCEPTION WHEN OTHERS THEN
    PERFORM set_config('request.jwt.claim.sub', COALESCE(v_sub, ''), true), set_config('request.jwt.claims', COALESCE(v_claims, ''), true);
    RAISE;
  END;
  PERFORM set_config('request.jwt.claim.sub', COALESCE(v_sub, ''), true), set_config('request.jwt.claims', COALESCE(v_claims, ''), true);
  RETURN v_out;
END;
$function$;
REVOKE ALL ON FUNCTION public.owner_waiting_counts() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.owner_waiting_counts() TO service_role;
