-- Fix queue 12-03, packet Q1-07, DEC-494 follow-up (review 12-10).
--
-- 20261203175650 dropped declutter_member_out from public_profile_by_handle and handle_for_user, so a member with
-- 3 active Declutter strikes keeps their /u page, Hire me and job reviews ("Declutter strikes never affect your
-- jobs"). But profile_page_hidden, the same page gate inverted (20261105172514), still had
-- 'AND NOT public.declutter_member_out(p_user_id)'. public_profile_work_photos and profile_job_photo_visible (and so
-- the profile-work-photo edge function, through profile_work_photo_object) gate on it, so that member's page showed
-- with no picked job photos and the edge function refused to serve them. The page and photo reads disagreed.
--
-- profile_page_hidden is restated word for word from 20261105172514 minus that one line. Handle, verified email,
-- the three ban_status checks, seed, deleted, under 18 and test member still hide the page. NULL member is still
-- hidden (NOT (EXISTS ...)), so its deny classification in scripts/ci/null-arg-validators.sql is unchanged.
-- REVOKE/GRANT restated (service_role only).
--
-- Proof: src/test/pglite/q107DeliveryAddressProfile.pglite.mjs (applied 3x; NEW_MIGRATION=skip is red).
-- Guard: src/test/fixQueue1203/q1-07.test.tsx.
-- REPLAY-SAFETY: CREATE OR REPLACE on the same signature; REVOKE/GRANT idempotent. MONEY: none.

-- The page gate of public_profile_by_handle (20261203175650), as a DENY: TRUE = no public page (no handle, unverified,
-- banned in any form, seed, deleted, under 18 or a test member). A NULL member is hidden.
CREATE OR REPLACE FUNCTION public.profile_page_hidden(p_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO public, pg_temp
AS $fn$
  SELECT NOT (EXISTS (SELECT 1 FROM public.profiles p
                  WHERE p.user_id = p_user_id
                    AND p.handle IS NOT NULL
                    AND p.email_verified
                    AND p.ban_status IS DISTINCT FROM 'banned'
                    AND p.ban_status IS DISTINCT FROM 'temp_banned'
                    AND p.ban_status IS DISTINCT FROM 'permanently_banned'
                    AND p.is_seed IS NOT TRUE
                    AND p.anonymized_at IS NULL)
     AND NOT COALESCE(public.member_under_18(p_user_id), true)
     AND NOT public.is_test_member(p_user_id));
$fn$;
REVOKE ALL ON FUNCTION public.profile_page_hidden(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.profile_page_hidden(uuid) TO service_role;
