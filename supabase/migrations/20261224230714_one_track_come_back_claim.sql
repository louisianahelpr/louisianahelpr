-- FTU-0118: one email track for a newcomer.
--
-- WHAT WAS BROKEN. A member who signed up and never came back was due the
-- day 3 welcome email AND the first come-back email in the same days; the
-- only rule between them was 20 hours apart. So they got both.
--
-- THE CHANGE. Around day 3 a member gets ONE of the two: the come-back email
-- if they have not come back, otherwise the day 3 welcome email.
-- This file: claim_come_back_emails step 1 skips a member who got the day 3
-- welcome email. Step 2 is unchanged: it follows step 1 only.
-- Both claims take the same transaction lock first, so two runs at the same
-- moment cannot each miss the other's new row.
-- Everything else in the claim (consent, opt-outs, exclusions, windows,
-- limits, grants) is copied unchanged from its newest definition,
-- 20261209141742_come_back_claim_promotions_on_is_consent.
-- Its twin is 20261224230713_one_track_welcome_claim
-- (one claim per file).
--
-- Proof: src/test/pglite/newcomerEmailTrack.pglite.mjs (both files 3x; RED
-- with NEW_MIGRATION=skip).
--
-- REPLAY-SAFE: CREATE OR REPLACE; grants restated by role name.

-- ── The come-back claim ───────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.claim_come_back_emails(p_step integer, p_limit integer DEFAULT 20)
RETURNS TABLE (user_id uuid, email text, full_name text)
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

  -- One newcomer email run at a time, both senders (the same key in both claims): the two claims write
  -- different tables, so neither would see a row the other has not committed yet. Held to the end of the
  -- transaction; the claim below then reads a snapshot taken after the other run committed.
  PERFORM pg_advisory_xact_lock(hashtextextended('newcomer_emails', 0));

  RETURN QUERY
  WITH due AS (
    SELECT p.user_id AS uid, p.email AS addr, p.full_name AS name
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
           -- FTU-0118: one track. Never after the day 3 welcome email.
           AND NOT EXISTS (SELECT 1 FROM public.welcome_email_sends w3 WHERE w3.user_id = p.user_id AND w3.email_step = 3))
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
  SELECT due.uid, due.addr, due.name
    FROM due
    JOIN claimed ON claimed.user_id = due.uid;
END;
$fn$;
REVOKE ALL ON FUNCTION public.claim_come_back_emails(integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_come_back_emails(integer, integer) TO service_role;

COMMENT ON FUNCTION public.claim_come_back_emails(integer, integer) IS
  'Come-back emails: claims up to p_limit members due for step p_step (1 about day 3, 2 about day 10) by inserting their come_back_email_sends row, and returns only the rows it inserted. Needs the sign-up box (marketing_consent) or Promotions turned on (email_promotions true, FTU-0107); skips an explicit Promotions-off (email_promotions false) and the Email master off. Off unless the come_back_emails switch is on for the member. Step 1 never goes to a member who got the day 3 welcome email (FTU-0118). service_role only.';
