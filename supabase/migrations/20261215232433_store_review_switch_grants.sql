-- SHO-508 (Shops deep audit 12-03; owner 12-03 decision #3 A): the Apple reviewer could not be shown a 'testers'
-- switch, so Shops could not be described to App Review before it opens.
--
-- 20261101154236 made feature_enabled_for_user refuse every 'testers' switch to a store_review_accounts member,
-- whatever admin, test_accounts or feature_switch_members row they had, so App Review sees only what members see.
-- That left two bad paths for Shops: flip it to everyone first (it then appears inside an approved iPhone build App
-- Review never saw, guideline 2.3.1), or submit with Shops invisible to the reviewer (owner L89 says the opposite).
-- The owner picked: Shops opens on the website first and stays hidden in the app until Apple approves a build whose
-- Review Notes describe it, with Shops turned on for the reviewer.
--
-- This adds the one missing piece: a per-switch grant for the store review accounts.
--   * public.store_review_switch_grants(key): a 'testers' switch in this list is on for a store review account.
--     Nothing else changes: 'off' stays off for everyone (a grant never opens an off switch), 'everyone' stays on,
--     and for every account that is not a store review account the testers rule is exactly as before.
--   * public.admin_set_store_review_grant(p_key, p_on): the only writer for a signed-in client. Admin only, writes
--     its own admin_audit_log row, refuses an unknown key. service_role may also write the table directly.
--   * No grant is made here: an admin grants 'shops' when the build that describes Shops is submitted (a grant now
--     would show Shops to the reviewer of a build whose notes do not mention it).
-- Replay-safe: IF NOT EXISTS / OR REPLACE throughout; the grants are restated by role name.

CREATE TABLE IF NOT EXISTS public.store_review_switch_grants (
  key text PRIMARY KEY REFERENCES public.feature_switches(key) ON DELETE CASCADE,
  granted_by uuid REFERENCES auth.users (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.store_review_switch_grants ENABLE ROW LEVEL SECURITY;
DO $do$
BEGIN
  IF to_regprocedure('public.attach_unconfirmed_email_gate()') IS NOT NULL THEN
    PERFORM public.attach_unconfirmed_email_gate();
  END IF;
END
$do$;
REVOKE ALL ON TABLE public.store_review_switch_grants FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.store_review_switch_grants TO service_role;

COMMENT ON TABLE public.store_review_switch_grants IS
  'SHO-508: testers-audience switches that are also on for store_review_accounts (App Review), so a feature can be '
  'described to the reviewer before it opens to everyone. Read only by feature_enabled_for_user(); written by '
  'admin_set_store_review_grant() or service_role.';

CREATE OR REPLACE FUNCTION public.feature_enabled_for_user(p_key text, p_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT COALESCE((
    SELECT CASE s.audience
             WHEN 'everyone' THEN true
             WHEN 'testers' THEN
               CASE
                 WHEN EXISTS (SELECT 1 FROM public.store_review_accounts r WHERE r.user_id = p_user_id)
                   THEN EXISTS (SELECT 1 FROM public.store_review_switch_grants g WHERE g.key = s.key)
                 ELSE
                   COALESCE(public.has_role(p_user_id, 'admin'::app_role), false)
                   OR EXISTS (SELECT 1 FROM public.test_accounts t WHERE t.user_id = p_user_id)
                   OR EXISTS (SELECT 1 FROM public.feature_switch_members m WHERE m.key = s.key AND m.user_id = p_user_id)
               END
             ELSE false
           END
      FROM public.feature_switches s
     WHERE s.key = p_key
       AND p_user_id IS NOT NULL
  ), false);
$function$;

REVOKE ALL ON FUNCTION public.feature_enabled_for_user(text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.feature_enabled_for_user(text, uuid) TO service_role;

COMMENT ON FUNCTION public.feature_enabled_for_user(text, uuid) IS
  'Hidden feature switch decision for a named user (service_role only: edge functions pass '
  'their verified caller). testers = admins, test_accounts and feature_switch_members for that key; '
  'a store_review_accounts member gets a testers switch only when the key is in store_review_switch_grants (SHO-508). '
  'Missing key, unknown audience or null user -> false.';

CREATE OR REPLACE FUNCTION public.admin_set_store_review_grant(p_key text, p_on boolean)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_admin uuid := (SELECT auth.uid());
  v_was boolean;
BEGIN
  IF v_admin IS NULL OR NOT COALESCE(public.has_role(v_admin, 'admin'::public.app_role), false) THEN
    RAISE EXCEPTION 'not_admin' USING ERRCODE = '42501';
  END IF;
  IF p_key IS NULL OR p_on IS NULL THEN
    RAISE EXCEPTION 'bad_request' USING ERRCODE = '22023', DETAIL = 'p_key and p_on are required';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.feature_switches s WHERE s.key = p_key) THEN
    RAISE EXCEPTION 'unknown_switch' USING ERRCODE = '22023', DETAIL = format('no feature switch %s', p_key);
  END IF;
  v_was := EXISTS (SELECT 1 FROM public.store_review_switch_grants g WHERE g.key = p_key);
  IF p_on THEN
    INSERT INTO public.store_review_switch_grants (key, granted_by) VALUES (p_key, v_admin)
    ON CONFLICT (key) DO NOTHING;
  ELSE
    DELETE FROM public.store_review_switch_grants WHERE key = p_key;
  END IF;
  IF v_was IS DISTINCT FROM p_on THEN
    INSERT INTO public.admin_audit_log (admin_id, action, target_type, target_id, details)
    VALUES (v_admin, 'set_store_review_grant', 'feature_switch', p_key, jsonb_build_object('from', v_was, 'to', p_on));
  END IF;
  RETURN p_on;
END;
$function$;

REVOKE ALL ON FUNCTION public.admin_set_store_review_grant(text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_set_store_review_grant(text, boolean) TO authenticated, service_role;

COMMENT ON FUNCTION public.admin_set_store_review_grant(text, boolean) IS
  'SHO-508: turn a testers switch on (p_on true) or off for the store review accounts (App Review). Admin only; '
  'writes an admin_audit_log row when the grant changes. Returns p_on.';
