-- FTU-0107 (fix queue Q3-41): Promotions turned on counts as email consent
-- for the welcome and come-back emails.
--
-- WHAT WAS BROKEN. Both claims required profiles.marketing_consent, the
-- sign-up box. Apple and Google sign-ups never see that box, and an email
-- sign-up who left it unticked had no way to set it later. A member who then
-- turned Promotions ON in Settings (notification_preferences.email_promotions
-- = true, the same switch send-marketing-blast already reads as consent) still
-- got no welcome or come-back email.
--
-- THE CHANGE, one line in each claim:
--   p.marketing_consent IS TRUE
-- becomes
--   (p.marketing_consent IS TRUE OR the member's email_promotions IS TRUE)
-- Every other rule is unchanged. The explicit-off guards still win: an
-- email_promotions false (the member turned it off, or an unsubscribe link
-- did) or email_enabled false (the Email master) stops both emails, and so
-- do suppressed_emails, fixtures, test domains and every account exclusion.
-- A never-chosen Promotions (NULL) still leaves the sign-up box to decide.
--
-- This file restates claim_welcome_emails from its newest definition,
-- 20261114234041_welcome_emails. Its twin,
-- 20261209141742_come_back_claim_promotions_on_is_consent,
-- restates the other claim: one claim per file, so every line of each body
-- is unique for the vacuity mutations.
-- The day 7 drip and the win-back (engagement-automations) are edge-function
-- queries, not claims; they are not changed here.
--
-- Proof: src/test/pglite/promotionsOnIsEmailConsent.pglite.mjs (the real
-- switch, come-back, consent, go-live and welcome migrations, then these two
-- 3x; RED with NEW_MIGRATION=skip). Settings path (box off, Promotions on)
-- and Get started path (box on, Promotions on) both picked; never chosen,
-- turned off, Email master off and suppressed not picked.
--
-- REPLAY-SAFE: CREATE OR REPLACE; grants restated by role name.

-- ── The welcome claim ─────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.claim_welcome_emails(p_step integer, p_limit integer DEFAULT 25)
RETURNS TABLE (user_id uuid, email text, full_name text, language text, latitude double precision, longitude double precision)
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
           p.latitude::double precision AS lat, p.longitude::double precision AS lng
      FROM public.profiles p
      JOIN auth.users u ON u.id = p.user_id
     WHERE p.email IS NOT NULL
       AND p.email_verified IS TRUE
       -- FTU-0107: the sign-up box, OR Promotions turned on (Settings, or Get started's
       -- "Email me jobs and items near me"). The explicit-off guards below still win.
       AND (p.marketing_consent IS TRUE
            OR EXISTS (SELECT 1 FROM public.notification_preferences np_on
                        WHERE np_on.user_id = p.user_id AND np_on.email_promotions IS TRUE))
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
  SELECT due.uid, due.addr, due.name, due.lang, due.lat, due.lng
    FROM due
    JOIN claimed ON claimed.user_id = due.uid;
END;
$fn$;
REVOKE ALL ON FUNCTION public.claim_welcome_emails(integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_welcome_emails(integer, integer) TO service_role;

COMMENT ON FUNCTION public.claim_welcome_emails(integer, integer) IS
  'Welcome emails: claims up to p_limit members due for step p_step (1 = a day after sign-up, 3 = about day 3) by inserting their welcome_email_sends row, and returns only the rows it inserted, with address, name, language and saved position. Consent: the sign-up box or Promotions turned on (FTU-0107); an explicit Promotions-off, the Email master off or a suppression still stops it (Q2299). service_role only.';

