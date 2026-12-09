-- is_helper_shadowbanned(uuid) IS SERVER-ONLY ON A REPLAY, AS IT ALREADY IS ON PROD.
--
-- 20260418082439 granted EXECUTE on public.is_helper_shadowbanned(uuid) to authenticated. On prod that grant is gone:
-- measured 2026-12-07, pg_proc.proacl = {postgres=X/postgres,service_role=X/postgres}, and
-- has_function_privilege('authenticated'|'anon', ...) is false for both. No migration file revokes it by name, so a
-- fresh replay of every migration (DB Smoke) still lets any signed-in account ask whether any helper id is
-- shadowbanned. DB Smoke's Q1284 step (definer functions that never read their caller must be reviewed) flagged it on
-- the replay only.
--
-- No client calls it (src/ names it only in comments); the server-side callers are SECURITY DEFINER functions owned by
-- postgres, which keep EXECUTE. On prod this is a no-op; on a replay it makes the schema match prod.
--
-- Replay-safe: guarded on the function existing; REVOKE/GRANT are idempotent.
DO $$
BEGIN
  IF to_regprocedure('public.is_helper_shadowbanned(uuid)') IS NOT NULL THEN
    REVOKE ALL ON FUNCTION public.is_helper_shadowbanned(uuid) FROM PUBLIC, anon, authenticated;
    GRANT EXECUTE ON FUNCTION public.is_helper_shadowbanned(uuid) TO service_role;
  END IF;
END
$$;
