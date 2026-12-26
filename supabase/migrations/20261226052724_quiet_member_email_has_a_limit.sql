-- MSG-02 and MSG-03 (audit 12-25): the "See what's open near you" email (engagement-automations, re_engagement).
--
-- BROKEN: (02) it went out with no job open anywhere: 86 were sent after 12-06, when no real job was open. (03) it never
-- stopped: the 30-day limit read profiles.updated_at, which the email's own last_drip_at stamp resets, so 103 of 123
-- people got it more than once and up to 4 times. updated_at is not use of the app either, so some who had just signed
-- in got it.
-- FIX: win_back_recipients() decides who gets it, all in one read:
--   * quiet for real: no sign-in, session, login or app event in 14 days, and one of those in the last 60. The same
--     four signs claim_come_back_emails reads.
--   * a job is open near them NOW: a real one they could take (listed, not theirs, not offered to someone else, start not
--     passed, no block between them, not a test poster), within 30 miles of where member_places (20261226052719) puts
--     them. Nothing near, or no idea where they are: no email.
--   * at most 2 of these ever (email_send_log keeps 90 days, longer than the 60-day window), 30 days apart.
--   * the exclusions it already had: sign-up box, email verified, Promotions and Email switches not off, not suppressed,
--     not seed, test, anonymised, banned or suspended, past the tips email, and never after the founder's last note.
-- The sender keeps its own checks, its one-click unsubscribe and its last_drip_at stamp.
--
-- MONEY: none. AUTHZ: SECURITY DEFINER, reads auth.users and auth.sessions, so service_role only. REPLAY-SAFE: CREATE OR
-- REPLACE. If the function is not there yet, the sender mails nobody and says so.
-- Proof: src/test/pglite/quietMemberEmail.pglite.mjs. Guard: src/test/quietMemberEmail.test.ts.

CREATE OR REPLACE FUNCTION public.win_back_recipients(p_limit integer DEFAULT 200)
RETURNS TABLE (user_id uuid, email text, full_name text, language text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $fn$
  WITH open_jobs AS (
    SELECT j.id, j.customer_id, j.parish, j.latitude, j.longitude
      FROM public.jobs j
     WHERE j.status::text = 'open'
       AND j.is_seed IS NOT TRUE
       AND j.parent_job_id IS NULL
       AND j.customer_id IS NOT NULL
       AND public.job_payment_is_listed(j.payment_status)
       AND (j.date_needed IS NULL
            OR public.job_offer_cutoff(COALESCE(j.date_window_end, j.date_needed), j.start_time) > now())
       AND (j.offered_to_helper_id IS NULL OR j.direct_offer_status IN ('declined', 'expired'))
       AND NOT public.is_test_subject(j.customer_id)
  )
  SELECT p.user_id, p.email, p.full_name, p.language
    FROM public.profiles p
    JOIN auth.users u ON u.id = p.user_id
   WHERE EXISTS (SELECT 1 FROM open_jobs)
     AND p.email IS NOT NULL
     AND p.email_verified IS TRUE
     AND p.marketing_consent IS TRUE
     AND p.drip_step >= 3
     AND p.is_seed IS NOT TRUE
     AND p.anonymized_at IS NULL
     AND p.ban_status = 'active'
     AND (p.auto_suspended_until IS NULL OR p.auto_suspended_until <= now())
     AND u.deleted_at IS NULL
     AND NOT public.is_test_subject(p.user_id)
     AND NOT EXISTS (
       SELECT 1 FROM public.notification_preferences np
        WHERE np.user_id = p.user_id AND (np.email_promotions IS FALSE OR np.email_enabled IS FALSE))
     AND NOT EXISTS (SELECT 1 FROM public.suppressed_emails s WHERE lower(s.email) = lower(p.email))
     AND NOT EXISTS (SELECT 1 FROM public.come_back_email_sends c WHERE c.user_id = p.user_id AND c.email_step = 2)
     AND (p.last_drip_at IS NULL OR p.last_drip_at < now() - interval '14 days')
     -- At most 2 of these, 30 days apart.
     AND (SELECT count(*) FROM public.email_send_log l
           WHERE l.template_name = 're_engagement' AND lower(l.recipient_email) = lower(p.email)
             AND l.status <> 'failed') < 2
     AND NOT EXISTS (
       SELECT 1 FROM public.email_send_log l
        WHERE l.template_name = 're_engagement' AND lower(l.recipient_email) = lower(p.email)
          AND l.status <> 'failed' AND l.created_at >= now() - interval '30 days')
     -- Quiet for 14 days, but here within the last 60.
     AND (
       SELECT max(x.at) FROM (
         SELECT u.last_sign_in_at AS at
         UNION ALL
         SELECT greatest(se.created_at, se.updated_at, se.refreshed_at AT TIME ZONE 'UTC') FROM auth.sessions se WHERE se.user_id = p.user_id
         UNION ALL
         SELECT lh.created_at FROM public.login_history lh WHERE lh.user_id = p.user_id
         UNION ALL
         SELECT ae.created_at FROM public.analytics_events ae WHERE ae.user_id = p.user_id
       ) x
     ) BETWEEN now() - interval '60 days' AND now() - interval '14 days'
     -- A job they could take, near them.
     AND EXISTS (
       SELECT 1 FROM open_jobs j
         CROSS JOIN public.member_places(ARRAY[p.user_id]) AS pl
        WHERE j.customer_id <> p.user_id
          AND CASE
                WHEN j.latitude IS NOT NULL AND j.longitude IS NOT NULL
                  THEN public.miles_between(pl.latitude::numeric, pl.longitude::numeric, j.latitude::numeric, j.longitude::numeric) < 30
                ELSE pl.parish = regexp_replace(j.parish, ' Parish$', '', 'i')
              END
          AND NOT EXISTS (
            SELECT 1 FROM public.user_blocks b
             WHERE (b.blocker_id = p.user_id AND b.blocked_id = j.customer_id)
                OR (b.blocker_id = j.customer_id AND b.blocked_id = p.user_id)))
   ORDER BY p.user_id
   LIMIT greatest(1, least(coalesce(p_limit, 200), 500));
$fn$;

REVOKE ALL ON FUNCTION public.win_back_recipients(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.win_back_recipients(integer) TO service_role;
