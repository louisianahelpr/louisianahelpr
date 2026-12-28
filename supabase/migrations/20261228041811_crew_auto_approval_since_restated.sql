-- Restate crew_auto_approval_since() as plain SQL, body unchanged (db-drift-detect, issue #5338).
--
-- 20261222200206 created it from inside a DO block (EXECUTE format(..., now())), so the line it draws is the moment
-- that migration reached prod. No migration file holds that body, so the nightly "prod runs the newest migration's
-- body" check could never match it and stayed red, which would hide a real unexpected change.
--
-- The timestamp below is prod's own, read from pg_proc on 2026-12-28 (md5(prosrc) eea7cbe7bb0a2cdad815a626e1b20ea4).
-- The body is byte for byte the one prod runs: no crew job moves across the line and nobody's pay time changes.
--
-- REPLAY-SAFETY: CREATE OR REPLACE with the same signature; nothing else is touched.
CREATE OR REPLACE FUNCTION public.crew_auto_approval_since()
RETURNS timestamptz
LANGUAGE sql
STABLE
SET search_path TO 'public', 'pg_temp'
AS $fn$ SELECT '2026-12-24 21:21:24.796656+00'::timestamptz $fn$;

REVOKE ALL ON FUNCTION public.crew_auto_approval_since() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.crew_auto_approval_since() TO authenticated, service_role;
