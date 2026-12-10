-- Fix queue 12-03, packet Q3-36 (review round 3), FTU-1658.
--
-- An admin's "Restrict applications" (helper_shadowbans) was something a
-- Helpr learned of only by trying to apply: helper_shadowbans is admin-only
-- under RLS ("Admins can manage shadowbans"; the old "Helpers can view own
-- shadowbans" policy was dropped in 20260424070227), so Warnings and strikes
-- could not show it.
--
-- my_applications_paused_until() returns the end of the caller's own active
-- restriction (the latest expires_at still in the future, the same end that
-- block_shadowbanned_applications puts in DETAIL since 20261209120500), or
-- NULL when there is none. auth.uid() only, no argument, no reason, no admin:
-- the member reads one date about themselves and nothing else. The Warnings
-- and strikes tab shows it as "Applications paused until <date CT>".
--
-- Proof: node src/test/pglite/myApplicationsPausedUntil.pglite.mjs

CREATE OR REPLACE FUNCTION public.my_applications_paused_until()
RETURNS timestamptz
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_ends_at timestamptz;
BEGIN
  -- No early return on a NULL uid (db-smoke's null-uid-trust check, 20260915101102):
  -- helper_id = NULL matches no row, so a signed-out caller gets NULL from max() anyway.
  SELECT max(s.expires_at) INTO v_ends_at
    FROM public.helper_shadowbans s
   WHERE s.helper_id = v_uid
     AND s.expires_at > now();
  RETURN v_ends_at;
END;
$$;
REVOKE ALL ON FUNCTION public.my_applications_paused_until() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_applications_paused_until() TO authenticated;
