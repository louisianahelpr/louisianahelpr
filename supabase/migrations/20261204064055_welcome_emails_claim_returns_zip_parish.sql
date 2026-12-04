-- FTU-0120 (first-time user audit 12-03, fix queue Q4-135): the welcome emails
-- headed their lists "Jobs near you" and "For sale near you", but a member who
-- never shared a device fix has no profiles.latitude/longitude, so the jobs came
-- back statewide and unranked and the items were just the newest. The ZIP (and
-- the parish it resolves to) from sign-up step 2 was never read.
--
-- This restates claim_welcome_emails from its newest definition
-- (20261114234041_welcome_emails) with two more columns: the member's
-- zip_code and parish. Nothing else changes: the same members are due, the
-- same rows are claimed. welcome-emails turns ZIP -> parish
-- (louisiana_zip_parishes) -> parish centroid, the same chain the app uses
-- (deriveFallbackLocation), and ranks the jobs and items from that point. The
-- point is approximate and is NEVER written back to profiles.
--
-- The return type changes, so the old function is dropped first (CREATE OR
-- REPLACE cannot change a RETURNS TABLE). Replay-safe: DROP IF EXISTS, then
-- CREATE OR REPLACE, then the same REVOKE/GRANT as before (service_role only).
-- During the deploy a run can see PGRST202 for a moment; welcome-emails stops
-- before claiming anyone on that code, so nothing is lost.
--
-- MONEY: none. AUTHZ: unchanged (service_role only).
-- Proof: src/test/pglite/welcomeEmailsZipParish.pglite.mjs (3x; NEW_MIGRATION=skip red).

DROP FUNCTION IF EXISTS public.claim_welcome_emails(integer, integer);
CREATE OR REPLACE FUNCTION public.claim_welcome_emails(p_step integer, p_limit integer DEFAULT 25)
RETURNS TABLE (user_id uuid, email text, full_name text, language text, latitude double precision, longitude double precision, zip_code text, parish text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  v_limit integer := greatest(1, least(coalesce(p_limit, 25), 100));
BEGIN
  IF p_step IS NULL OR p_step NOT IN (1, 3) THEN
    RAISE EXCEPTION 'invalid_step' USING ERRCODE = '22023';
  END IF;

  RETURN QUERY
  WITH due AS (
    SELECT p.user_id AS uid, p.email AS addr, p.full_name AS name, p.language::text AS lang,
           p.latitude::double precision AS lat, p.longitude::double precision AS lng,
           p.zip_code AS zip, p.parish AS par
      FROM public.profiles p
      JOIN auth.users u ON u.id = p.user_id
     WHERE p.email IS NOT NULL
       AND p.email_verified IS TRUE
       AND p.marketing_consent IS TRUE
       AND p.is_seed IS NOT TRUE
       AND p.anonymized_at IS NULL
       AND p.ban_status = 'active'
       AND (p.auto_suspended_until IS NULL OR p.auto_suspended_until <= now())
       AND u.deleted_at IS NULL
       -- The address mailed is the one the login record confirmed.
       AND u.email_confirmed_at IS NOT NULL
       AND lower(u.email) = lower(p.email)
       AND u.is_anonymous IS NOT TRUE
       AND (u.banned_until IS NULL OR u.banned_until <= now())
       AND NOT EXISTS (SELECT 1 FROM public.test_accounts t WHERE t.user_id = p.user_id)
       AND NOT EXISTS (
         SELECT 1 FROM public.user_bans b
          WHERE b.user_id = p.user_id AND b.is_active IS TRUE
            AND (b.expires_at IS NULL OR b.expires_at > now()))
       -- Q2299: only an explicit Promotions-off (or the Email master off) stops it.
       AND NOT EXISTS (
         SELECT 1 FROM public.notification_preferences np
          WHERE np.user_id = p.user_id
            AND (np.email_promotions IS FALSE OR np.email_enabled IS FALSE))
       AND NOT EXISTS (SELECT 1 FROM public.suppressed_emails s WHERE lower(s.email) = lower(p.email))
       AND NOT public.is_fixture_email(p.email)
       AND lower(p.email) !~ '@([a-z0-9-]+\.)*(example\.(com|net|org)|[a-z0-9-]+\.(test|example|invalid|localhost)|test|example|invalid|localhost)$'
       -- One commercial email a day.
       AND (p.last_drip_at IS NULL OR p.last_drip_at < now() - interval '20 hours')
       AND NOT EXISTS (
         SELECT 1 FROM public.come_back_email_sends c
          WHERE c.user_id = p.user_id AND c.claimed_at >= now() - interval '20 hours')
       -- The step's own window, and the old drip has not sent its email for that day.
       AND (
         (p_step = 1
           AND p.created_at <= now() - interval '1 day'
           AND p.created_at > now() - interval '3 days'
           AND coalesce(p.drip_step, 0) < 1)
         OR
         (p_step = 3
           AND p.created_at <= now() - interval '3 days'
           AND p.created_at > now() - interval '7 days'
           AND coalesce(p.drip_step, 0) < 2)
       )
       AND NOT EXISTS (
         SELECT 1 FROM public.welcome_email_sends w WHERE w.user_id = p.user_id AND w.email_step = p_step)
     ORDER BY p.created_at
     LIMIT v_limit
  ),
  claimed AS (
    -- Two overlapping runs: the second's insert waits on the first's row and
    -- then does nothing, so it returns no row and mails no one.
    INSERT INTO public.welcome_email_sends AS w (user_id, email_step)
    SELECT due.uid, p_step::smallint FROM due
    ON CONFLICT ON CONSTRAINT welcome_email_sends_pkey DO NOTHING
    RETURNING w.user_id
  )
  SELECT due.uid, due.addr, due.name, due.lang, due.lat, due.lng, due.zip, due.par
    FROM due
    JOIN claimed ON claimed.user_id = due.uid;
END;
$fn$;
REVOKE ALL ON FUNCTION public.claim_welcome_emails(integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_welcome_emails(integer, integer) TO service_role;

COMMENT ON FUNCTION public.claim_welcome_emails(integer, integer) IS
  'Welcome emails: claims up to p_limit members due for step p_step (1 = a day after sign-up, 3 = about day 3) by inserting their welcome_email_sends row, and returns only the rows it inserted, with address, name, language, saved position, and the sign-up ZIP and parish (the sender places a member with no saved position at the ZIP''s parish, never writing it back). Consent as every commercial email (Q2299). service_role only.';
