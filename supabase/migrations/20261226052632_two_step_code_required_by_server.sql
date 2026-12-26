-- SEC-05 (audit 12-25): a member with two-step sign-in on was asked for the 6-digit code only by the Log in page. After
-- the right password, opening any other page (or calling the API directly) skipped it: nothing in the database looked at
-- the session's level. Nobody has two-step on today (auth.mfa_factors has 0 verified rows), so nobody was exposed.
--
-- The rule, in one function: a session may go on when it is not a member's, when it gave the code (aal2), or when its
-- member has no verified factor. A member who never turned two-step on is always satisfied, so nobody is locked out.
--
-- Where it is asked once this file is in:
--   1. Files (storage) and live updates (realtime), which do not go through the API: restrictive policies.
--   2. Edge functions: supabase/functions/_shared/twoStepUser.ts.
-- NOT asked yet: the API itself (every other table and every RPC). public.api_pre_request() is only made here, and nothing
-- calls it. Turning it on is one setting, landed by itself: docs/runbooks/two-step-switch.md. Until then the app's own
-- screens ask (src/components/TwoStepGate.tsx), and a direct API call with the password alone is not refused.
-- The auth server itself already refuses a password or email change from a session that owes the code.
--
-- REPLAY-SAFETY: CREATE OR REPLACE, DROP POLICY IF EXISTS. Proof: src/test/pglite/accountSecurity1225.pglite.mjs.

-- The statements below lock tables members are using. Waiting behind a long query would queue every later read behind it,
-- so give up after 3s: the deploy fails and can be re-run.
SET lock_timeout = '3s';

CREATE OR REPLACE FUNCTION public.two_step_satisfied()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $fn$
  SELECT (SELECT auth.uid()) IS NULL
      OR coalesce((SELECT auth.jwt()) ->> 'aal', '') = 'aal2'
      OR NOT EXISTS (SELECT 1 FROM auth.mfa_factors f
                      WHERE f.user_id = (SELECT auth.uid()) AND f.status = 'verified');
$fn$;
REVOKE ALL ON FUNCTION public.two_step_satisfied() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.two_step_satisfied() TO authenticated, service_role;

-- Made to run as the request's own role before every request, guests included, so guests need EXECUTE. It reads nothing a
-- caller could learn: it returns nothing, or refuses the caller's own unfinished sign-in.
CREATE OR REPLACE FUNCTION public.api_pre_request()
RETURNS void
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $fn$
BEGIN
  IF NOT public.two_step_satisfied() THEN
    RAISE EXCEPTION 'two_step_required' USING ERRCODE = 'PT403', HINT = 'Enter the 6-digit code from your authenticator app.';
  END IF;
END
$fn$;
REVOKE ALL ON FUNCTION public.api_pre_request() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.api_pre_request() TO anon, authenticated, service_role;

DROP POLICY IF EXISTS "Two-step code owed: no files" ON storage.objects;
CREATE POLICY "Two-step code owed: no files" ON storage.objects
  AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT public.two_step_satisfied()))
  WITH CHECK ((SELECT public.two_step_satisfied()));

-- Every table in the supabase_realtime publication (src/test/accountSecurity1225.test.ts keeps this list complete).
DROP POLICY IF EXISTS "Two-step code owed: no live rows" ON public.applications;
CREATE POLICY "Two-step code owed: no live rows" ON public.applications
  AS RESTRICTIVE FOR SELECT TO authenticated USING ((SELECT public.two_step_satisfied()));
DROP POLICY IF EXISTS "Two-step code owed: no live rows" ON public.group_job_helpers;
CREATE POLICY "Two-step code owed: no live rows" ON public.group_job_helpers
  AS RESTRICTIVE FOR SELECT TO authenticated USING ((SELECT public.two_step_satisfied()));
DROP POLICY IF EXISTS "Two-step code owed: no live rows" ON public.job_tracking;
CREATE POLICY "Two-step code owed: no live rows" ON public.job_tracking
  AS RESTRICTIVE FOR SELECT TO authenticated USING ((SELECT public.two_step_satisfied()));
DROP POLICY IF EXISTS "Two-step code owed: no live rows" ON public.jobs;
CREATE POLICY "Two-step code owed: no live rows" ON public.jobs
  AS RESTRICTIVE FOR SELECT TO authenticated USING ((SELECT public.two_step_satisfied()));
DROP POLICY IF EXISTS "Two-step code owed: no live rows" ON public.message_reactions;
CREATE POLICY "Two-step code owed: no live rows" ON public.message_reactions
  AS RESTRICTIVE FOR SELECT TO authenticated USING ((SELECT public.two_step_satisfied()));
DROP POLICY IF EXISTS "Two-step code owed: no live rows" ON public.messages;
CREATE POLICY "Two-step code owed: no live rows" ON public.messages
  AS RESTRICTIVE FOR SELECT TO authenticated USING ((SELECT public.two_step_satisfied()));
DROP POLICY IF EXISTS "Two-step code owed: no live rows" ON public.notifications;
CREATE POLICY "Two-step code owed: no live rows" ON public.notifications
  AS RESTRICTIVE FOR SELECT TO authenticated USING ((SELECT public.two_step_satisfied()));
DROP POLICY IF EXISTS "Two-step code owed: no live rows" ON public.reports;
CREATE POLICY "Two-step code owed: no live rows" ON public.reports
  AS RESTRICTIVE FOR SELECT TO authenticated USING ((SELECT public.two_step_satisfied()));
DROP POLICY IF EXISTS "Two-step code owed: no live rows" ON public.reviews;
CREATE POLICY "Two-step code owed: no live rows" ON public.reviews
  AS RESTRICTIVE FOR SELECT TO authenticated USING ((SELECT public.two_step_satisfied()));

NOTIFY pgrst, 'reload schema';
RESET lock_timeout;
