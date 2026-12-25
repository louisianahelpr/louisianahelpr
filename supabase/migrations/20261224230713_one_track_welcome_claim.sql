-- FTU-0118: one email track for a newcomer.
--
-- WHAT WAS BROKEN. A member who signed up and never came back was due the
-- day 3 welcome email AND the first come-back email in the same days; the
-- only rule between them was 20 hours apart. So they got both.
--
-- THE CHANGE. Around day 3 a member gets ONE of the two: the come-back email
-- if they have not come back, otherwise the day 3 welcome email.
-- This file: claim_welcome_emails step 3 skips a member who got come-back
-- step 1, and one who has not come back yet (newcomers_not_back_yet, also
-- asked by engagement-automations before the day 7 tips). The second rule is
-- needed because the welcome run goes first each day and would always win.
-- Both claims take the same transaction lock first, so two runs at the same
-- moment cannot each miss the other's new row.
-- Everything else in the claim (consent, opt-outs, exclusions, windows,
-- limits, grants) is copied unchanged from its newest definition,
-- 20261209141741_welcome_claim_promotions_on_is_consent.
-- Its twin is 20261224230714_one_track_come_back_claim
-- (one claim per file).
--
-- Proof: src/test/pglite/newcomerEmailTrack.pglite.mjs (both files 3x; RED
-- with NEW_MIGRATION=skip).
--
-- REPLAY-SAFE: CREATE OR REPLACE; grants restated by role name.

-- ── Who has not come back yet ─────────────────────────────────────────────
-- The four signs of use are the come-back claim's own, word for word (src/test/newcomerEmailTrack.test.ts keeps them
-- equal), and so is its switch: with come_back_emails off for a member, no come-back email is coming, so they are not
-- on that track and get the welcome emails as before.
-- plpgsql, not sql: a sql body is resolved when it is created, and CI's replay database has no auth.sessions.
CREATE OR REPLACE FUNCTION public.newcomers_not_back_yet(p_user_ids uuid[])
RETURNS SETOF uuid
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $fn$
BEGIN
  RETURN QUERY
    SELECT p.user_id
      FROM public.profiles p
      JOIN auth.users u ON u.id = p.user_id
     WHERE p.user_id = ANY (p_user_ids)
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
       AND public.feature_enabled_for_user('come_back_emails', p.user_id);
END;
$fn$;
REVOKE ALL ON FUNCTION public.newcomers_not_back_yet(uuid[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.newcomers_not_back_yet(uuid[]) TO service_role;

COMMENT ON FUNCTION public.newcomers_not_back_yet(uuid[]) IS
  'Of these members, the ones on the come-back track: no sign of use from 24 hours after sign-up on, and the come_back_emails switch on for them. The welcome day 3 email and the day 7 tips skip them (FTU-0118). service_role only.';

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

  -- One newcomer email run at a time, both senders (the same key in both claims): the two claims write
  -- different tables, so neither would see a row the other has not committed yet. Held to the end of the
  -- transaction; the claim below then reads a snapshot taken after the other run committed.
  PERFORM pg_advisory_xact_lock(hashtextextended('newcomer_emails', 0));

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
           AND coalesce(p.drip_step, 0) < 2
           -- FTU-0118: one track. Around day 3 a member gets this email or the first come-back email, never both:
           -- not after that one went out, and not while it is the one due.
           AND NOT EXISTS (SELECT 1 FROM public.come_back_email_sends c3 WHERE c3.user_id = p.user_id AND c3.email_step = 1)
           AND NOT EXISTS (SELECT 1 FROM public.newcomers_not_back_yet(ARRAY[p.user_id])))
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
  'Welcome emails: claims up to p_limit members due for step p_step (1 = a day after sign-up, 3 = about day 3) by inserting their welcome_email_sends row, and returns only the rows it inserted, with address, name, language and saved position. Consent: the sign-up box or Promotions turned on (FTU-0107); an explicit Promotions-off, the Email master off or a suppression still stops it (Q2299). Step 3 never goes to a member who got the first come-back email or for whom that one is due (FTU-0118). service_role only.';
