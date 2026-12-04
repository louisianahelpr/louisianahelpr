-- Fix queue 12-03 (Q4-111): FTU-0119 and FTU-0118.
--
-- FTU-0119: the come-back notes (day 3 and day 10) went out in English even to a member who chose Spanish, after
-- the day 1 and day 3 welcomes reached them in Spanish. claim_come_back_emails now also returns the member's
-- language (profiles.language), and come-back-emails sends the Spanish words (_shared/comeBackEmail.ts).
--
-- FTU-0118: a newcomer who never came back got the day 3 welcome AND the come-back note a day later, two emails
-- in two voices saying the same thing. Day 3 is now one email:
--   * never came back (and the come-back note is on for them): the come-back note, not the day 3 welcome;
--   * came back: the day 3 welcome, and no come-back note (that claim already needs "never came back");
--   * either way, a member who already got one of the two never gets the other (NOT EXISTS both ways).
-- "Came back" is the same set of signs claim_come_back_emails has used since 20261021113827.
--
-- Restated from the newest definitions: claim_come_back_emails from 20261021135832_promotions_not_chosen_until_set,
-- claim_welcome_emails from 20261114234041_welcome_emails. Only the lines marked FTU-0118 / FTU-0119 change.
--
-- REPLAY-SAFETY: claim_come_back_emails gains an output column, so DROP IF EXISTS + CREATE (no other function
-- calls it; the come-back-emails edge function reads the new column as optional). claim_welcome_emails keeps its
-- signature: CREATE OR REPLACE. Grants restated by role name (service_role only).
--
-- Proof: src/test/pglite/comeBackSpanishOneDay3Email.pglite.mjs (3x; RED with NEW_MIGRATION=skip).

DROP FUNCTION IF EXISTS public.claim_come_back_emails(integer, integer);
CREATE FUNCTION public.claim_come_back_emails(p_step integer, p_limit integer DEFAULT 20)
RETURNS TABLE (user_id uuid, email text, full_name text, language text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  v_limit integer := greatest(1, least(coalesce(p_limit, 20), 100));
BEGIN
  IF p_step IS NULL OR p_step NOT IN (1, 2) THEN
    RAISE EXCEPTION 'invalid_step' USING ERRCODE = '22023';
  END IF;

  RETURN QUERY
  WITH due AS (
    SELECT p.user_id AS uid, p.email AS addr, p.full_name AS name, p.language::text AS lang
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
       AND NOT EXISTS (
         SELECT 1 FROM public.notification_preferences np
          WHERE np.user_id = p.user_id
            AND (np.email_promotions IS FALSE OR np.email_enabled IS FALSE))
       AND NOT EXISTS (SELECT 1 FROM public.suppressed_emails s WHERE lower(s.email) = lower(p.email))
       AND NOT public.is_fixture_email(p.email)
       AND lower(p.email) !~ '@([a-z0-9-]+\.)*(example\.(com|net|org)|[a-z0-9-]+\.(test|example|invalid|localhost)|test|example|invalid|localhost)$'
       AND (p.last_drip_at IS NULL OR p.last_drip_at < now() - interval '20 hours')
       -- Never came back: no sign of use from 24 hours after sign-up on.
       AND NOT (u.last_sign_in_at IS NOT NULL AND u.last_sign_in_at >= p.created_at + interval '24 hours')
       AND NOT EXISTS (
         SELECT 1 FROM auth.sessions se
          WHERE se.user_id = p.user_id
            AND greatest(se.created_at, se.updated_at, se.refreshed_at AT TIME ZONE 'UTC') >= p.created_at + interval '24 hours')
       AND NOT EXISTS (
         SELECT 1 FROM public.login_history lh
          WHERE lh.user_id = p.user_id AND lh.created_at >= p.created_at + interval '24 hours')
       AND NOT EXISTS (
         SELECT 1 FROM public.analytics_events ae
          WHERE ae.user_id = p.user_id AND ae.created_at >= p.created_at + interval '24 hours')
       -- The step's own window.
       AND (
         (p_step = 1
           AND p.created_at <= now() - interval '3 days'
           AND p.created_at > now() - interval '10 days'
           AND NOT EXISTS (SELECT 1 FROM public.come_back_email_sends c WHERE c.user_id = p.user_id AND c.email_step = 1)
           -- FTU-0118: one day 3 email, never both. A member who got the day 3 welcome gets no come-back note.
           AND NOT EXISTS (SELECT 1 FROM public.welcome_email_sends w WHERE w.user_id = p.user_id AND w.email_step = 3))
         OR
         (p_step = 2
           AND p.created_at <= now() - interval '10 days'
           AND p.created_at > now() - interval '17 days'
           AND EXISTS (SELECT 1 FROM public.come_back_email_sends c
                        WHERE c.user_id = p.user_id AND c.email_step = 1 AND c.queued_at <= now() - interval '5 days')
           AND NOT EXISTS (SELECT 1 FROM public.come_back_email_sends c WHERE c.user_id = p.user_id AND c.email_step = 2))
       )
       -- The hidden switch, decided for this member (off = nobody).
       AND public.feature_enabled_for_user('come_back_emails', p.user_id)
     ORDER BY p.created_at
     LIMIT v_limit
  ),
  claimed AS (
    -- Two overlapping runs: the second's insert waits on the first's row and
    -- then does nothing, so it returns no row and mails no one.
    INSERT INTO public.come_back_email_sends AS c (user_id, email_step)
    SELECT due.uid, p_step::smallint FROM due
    ON CONFLICT ON CONSTRAINT come_back_email_sends_pkey DO NOTHING
    RETURNING c.user_id
  )
  SELECT due.uid, due.addr, due.name, due.lang
    FROM due
    JOIN claimed ON claimed.user_id = due.uid;
END;
$fn$;
REVOKE ALL ON FUNCTION public.claim_come_back_emails(integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_come_back_emails(integer, integer) TO service_role;

COMMENT ON FUNCTION public.claim_come_back_emails(integer, integer) IS
  'Come-back emails: claims up to p_limit members due for step p_step (1 about day 3, 2 about day 10) by inserting their come_back_email_sends row, and returns only the rows it inserted, with the member''s language (FTU-0119). Step 1 skips a member who got the day 3 welcome (FTU-0118). Needs the sign-up box (marketing_consent); skips an explicit Promotions-off (email_promotions false) and the Email master off. Off unless the come_back_emails switch is on for the member. service_role only.';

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
           AND coalesce(p.drip_step, 0) < 2
           -- FTU-0118: one day 3 email, never both. A member who already got the come-back note gets no day 3
           -- welcome ...
           AND NOT EXISTS (SELECT 1 FROM public.come_back_email_sends c WHERE c.user_id = p.user_id AND c.email_step = 1)
           -- ... and a member who never came back gets the come-back note instead of this one (claim_come_back_emails
           -- step 1 picks them from day 3 on). Same "came back" signs as that claim. When the come-back switch is off
           -- for them, this welcome still goes.
           AND NOT (
             public.feature_enabled_for_user('come_back_emails', p.user_id)
             AND NOT (u.last_sign_in_at IS NOT NULL AND u.last_sign_in_at >= p.created_at + interval '24 hours')
             AND NOT EXISTS (
               SELECT 1 FROM auth.sessions se
                WHERE se.user_id = p.user_id
                  AND greatest(se.created_at, se.updated_at, se.refreshed_at AT TIME ZONE 'UTC') >= p.created_at + interval '24 hours')
             AND NOT EXISTS (
               SELECT 1 FROM public.login_history lh
                WHERE lh.user_id = p.user_id AND lh.created_at >= p.created_at + interval '24 hours')
             AND NOT EXISTS (
               SELECT 1 FROM public.analytics_events ae
                WHERE ae.user_id = p.user_id AND ae.created_at >= p.created_at + interval '24 hours')
           ))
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
  'Welcome emails: claims up to p_limit members due for step p_step (1 = a day after sign-up, 3 = about day 3) by inserting their welcome_email_sends row, and returns only the rows it inserted, with address, name, language and saved position. Step 3 goes only to a member who came back or whose come-back note is off, and never after a come-back note (FTU-0118). Consent as every commercial email (Q2299). service_role only.';
