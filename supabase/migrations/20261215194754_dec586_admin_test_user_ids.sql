-- DEC-586 part 2 (Declutter deep audit 12-03): the admin screens' own test filters read profiles.is_seed only.
--
-- 20261212190030 made the two Declutter admin queues (declutter_admin_pending_items, declutter_admin_open_problems)
-- hide every public.is_test_subject() account. The client-side filters every other admin list and the rail badges use
-- (src/components/admin/seedRows.ts fetchSeedUserIds / withoutTestPeople, and the Reports hydration in
-- adminReports/fetchReports.ts) still asked profiles.is_seed only, while the admin alerts use is_test_subject(), which
-- also counts test_accounts rows and fixture emails (@mailinator.com, @helpr.test, .test/.invalid/example domains). A
-- test account not marked is_seed therefore still showed there ("i should never see test stuff in my admin panel").
-- is_test_subject is service-role only (it reads auth.users), so the app asks through this admin-only RPC.
--
-- admin_test_user_ids(p_user_ids): of the given ids, those that are test accounts (profiles.is_seed, a test_accounts
-- row, or a fixture email; is_test_subject covers all three). Admins only (not_admin, 42501, otherwise); answers ids
-- only, never an email. At most 5000 ids per call.
-- MONEY: none (read only). REPLAY-SAFE: CREATE OR REPLACE.
-- Proof: src/test/pglite/dec586AdminTestUserIds.pglite.mjs (3x; NEW_MIGRATION=skip red).

CREATE OR REPLACE FUNCTION public.admin_test_user_ids(p_user_ids uuid[])
RETURNS SETOF uuid
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
BEGIN
  IF NOT public.has_role((SELECT auth.uid()), 'admin'::public.app_role) THEN
    RAISE EXCEPTION 'not_admin' USING ERRCODE = '42501';
  END IF;
  IF cardinality(COALESCE(p_user_ids, '{}')) > 5000 THEN
    RAISE EXCEPTION 'too_many_ids' USING ERRCODE = '22023';
  END IF;
  RETURN QUERY
  SELECT DISTINCT u.id
    FROM unnest(COALESCE(p_user_ids, '{}')) AS u(id)
   WHERE public.is_test_subject(u.id);
END;
$fn$;
REVOKE ALL ON FUNCTION public.admin_test_user_ids(uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_test_user_ids(uuid[]) TO authenticated, service_role;
