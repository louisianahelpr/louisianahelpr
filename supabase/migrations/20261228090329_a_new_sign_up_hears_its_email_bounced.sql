-- HSU-11 (audit 2026-12-27): someone who mistyped the name part of their email address at sign-up waited on "Check your
-- email" for a message that had already come back undelivered. resend-webhook records the bounce in suppressed_emails,
-- which only the server can read, so the page never knew.
--
-- This answers one yes or no about ONE new account, by the random id sign-up has just handed that browser. There is no
-- session before the email is confirmed, so anon may ask. It says nothing else: an id that is unknown, confirmed or
-- more than a day old answers false, the same as an account whose email arrived, and the address is never returned.
CREATE OR REPLACE FUNCTION public.signup_email_bounced(p_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
      FROM auth.users u
      JOIN public.suppressed_emails s ON lower(s.email) = lower(u.email)
     WHERE u.id = p_user_id
       AND u.email_confirmed_at IS NULL
       AND u.created_at > now() - interval '1 day'
       AND s.reason = 'bounce'
  );
$$;

REVOKE ALL ON FUNCTION public.signup_email_bounced(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.signup_email_bounced(uuid) TO anon, service_role;

COMMENT ON FUNCTION public.signup_email_bounced(uuid) IS
  'HSU-11: did the confirmation email to this new, unconfirmed account bounce? Read by /signup-pending (useSignupBounced).';
