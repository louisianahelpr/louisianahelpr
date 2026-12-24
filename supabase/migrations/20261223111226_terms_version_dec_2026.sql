-- PR #5364, words approved by the owner 2026-12-24: the Terms become "Dec 2026".
--
-- The server's copy of the live Terms version. The other three copies change in the same commit:
-- supabase/functions/_shared/legalVersions.ts, src/lib/consent.ts, src/pages/info/legal/legalSections.ts
-- (guard: src/test/termsAcceptedBeforeCommitments.test.ts).
--
-- From the moment this runs, a member who has not agreed to "Dec 2026" is refused new commitments
-- (terms_not_accepted) until they tap "I agree". The app must ship with it: an older app does not
-- know the new version, so it cannot open the dialog.
--
-- Restated from 20261108154435_terms_accepted_before_commitments.sql; only the month changed.
-- Replay-safe: CREATE OR REPLACE and grants only. Writes no member rows.
CREATE OR REPLACE FUNCTION public.current_terms_version()
RETURNS text
LANGUAGE sql
STABLE
SET search_path TO public, pg_temp
AS $fn$
  SELECT 'Dec 2026'::text
$fn$;

REVOKE ALL ON FUNCTION public.current_terms_version() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.current_terms_version() TO service_role;
