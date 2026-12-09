-- Fix queue 12-03, packet Q3-36 (review round), FTU-1658.
--
-- An admin's "Restrict applications" (helper_shadowbans) refused every apply
-- with 'Your account is temporarily restricted. Please try again later.': no
-- end date, and "try again later" invites retrying all day. The member can't
-- read their own helper_shadowbans row (admin-only RLS), so the refusal is
-- the only place they learn of it.
--
-- The trigger now raises a stable code, 'applications_paused', with the
-- restriction's end (the latest expires_at still in the future, ISO 8601 UTC)
-- in DETAIL. The app maps it (src/pages/home/applyErrorCopy.ts) to "You can't
-- apply to jobs until <date CT>. Questions? Message our team from Help.", in
-- English and Spanish. The old sentence stays mapped as a fallback.
--
-- Restated from 20260418082439_94e02fe1-13eb-4d43-9755-f78c6cf01a5b.sql; the
-- trigger binding (applications_block_shadowbanned) is unchanged and this
-- function stays revoked from client roles (20260505190000).
--
-- Proof: node src/test/pglite/applicationsPausedNamesEnd.pglite.mjs

CREATE OR REPLACE FUNCTION public.block_shadowbanned_applications()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_ends_at timestamptz;
BEGIN
  SELECT max(s.expires_at) INTO v_ends_at
    FROM public.helper_shadowbans s
   WHERE s.helper_id = NEW.helper_id
     AND s.expires_at > now();

  IF v_ends_at IS NOT NULL THEN
    RAISE EXCEPTION 'applications_paused'
      USING DETAIL = to_char(v_ends_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"');
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.block_shadowbanned_applications() FROM PUBLIC, anon, authenticated;
