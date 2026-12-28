-- GRO-05 and GRO-19 (audit 2026-12-27): where members really came from, and which emails bring people back.
--
-- BROKEN (GRO-05): the browser a person signs up in keeps their source, but the confirm email opens another browser,
-- which knows nothing and answers "direct", or names the mail app the link was in. All 9 members who left a Facebook
-- lead and have a recorded source were stored as "direct"; one "direct" member was stored as the Gmail app.
-- FIX: record_my_signup_source looks at the lead saved at the moment of sign-up (public.signup_leads, same email).
-- When the browser's answer is only where the CONFIRM LINK was opened (direct, a mailbox, or one of our own emails,
-- which carry utm_source=email from this release), the lead's source wins. Any other answer stays as it was.
-- The rows already stored are put right by the same rule; leads are deleted after 30 days, so this is done now.
--
-- GRO-19: our emails' links carry utm_source=email and the email's own name (supabase/functions/_shared/
-- emailLinkSource.ts). admin_email_visit_report(days) counts, per email, how many were sent and how many visits and
-- members came from its links. Counts only: no address, no member id.
--
-- MONEY: none. AUTHZ: record_my_signup_source writes only the caller's own row, as before; it reads the lead by the
-- caller's own auth email and returns only true/false. The report is admins only. PERSONAL DATA: nothing new is kept.
-- REPLAY-SAFE: CREATE OR REPLACE; the repair changes only rows the rule still finds wrong.
-- Proof: src/test/pglite/signupSourceFromLead.pglite.mjs.

-- Where a confirm link was opened says nothing about where the person came from.
CREATE OR REPLACE FUNCTION public.signup_source_is_the_mailbox(p_source text)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $fn$
  SELECT coalesce(p_source, '') IN ('', 'direct', 'email', 'com.google.android.gm', 'com.microsoft.office.outlook',
                                    'com.yahoo.mobile.client.android.mail')
      OR coalesce(p_source, '') ~ '(^|\.)(mail\.google\.com|mail\.yahoo\.com|mail\.aol\.com|outlook\.live\.com|outlook\.office\.com|outlook\.office365\.com)$';
$fn$;
REVOKE ALL ON FUNCTION public.signup_source_is_the_mailbox(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.signup_source_is_the_mailbox(text) TO service_role;

CREATE OR REPLACE FUNCTION public.record_my_signup_source(p_source text, p_campaign text DEFAULT NULL)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid      uuid := auth.uid();
  v_made     timestamptz;
  v_email    text;
  v_lead     text;
  v_source   text;
  v_campaign text;
  v_n        integer;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_signed_in' USING ERRCODE = '42501';
  END IF;
  SELECT u.created_at, lower(u.email) INTO v_made, v_email FROM auth.users u WHERE u.id = v_uid;
  -- Only a new account has a sign-up source.
  IF v_made IS NULL OR v_made < now() - interval '2 days' THEN
    RETURN false;
  END IF;
  -- A word with an @ or a %40 (an email, raw or link-encoded) or 7+ digits in all (a phone number, with or
  -- without separators: "555-123-4567", "(555) 123-4567", "+1 555 123 4567") may be someone's details put in
  -- a link: never kept ('other' / no campaign).
  v_source := CASE WHEN position('@' IN coalesce(p_source, '')) > 0 OR position('%40' IN coalesce(p_source, '')) > 0
                     OR regexp_replace(coalesce(p_source, ''), '[^0-9]', '', 'g') ~ '[0-9]{7,}' THEN 'other'
                   ELSE left(regexp_replace(lower(coalesce(p_source, '')), '[^a-z0-9._-]', '', 'g'), 64) END;
  IF v_source = '' THEN v_source := 'direct'; END IF;
  v_campaign := CASE WHEN position('@' IN coalesce(p_campaign, '')) > 0 OR position('%40' IN coalesce(p_campaign, '')) > 0
                       OR regexp_replace(coalesce(p_campaign, ''), '[^0-9]', '', 'g') ~ '[0-9]{7,}' THEN NULL
                     ELSE nullif(left(regexp_replace(lower(coalesce(p_campaign, '')), '[^a-z0-9._-]', '', 'g'), 64), '') END;

  -- GRO-05: this browser may only be where the confirm link opened; the lead was saved where they signed up.
  IF public.signup_source_is_the_mailbox(v_source) AND v_email IS NOT NULL THEN
    SELECT l.source INTO v_lead FROM public.signup_leads l WHERE l.email = v_email;
    IF v_lead IS NOT NULL AND v_lead <> v_source THEN
      v_source := v_lead;
      v_campaign := NULL; -- the campaign word belonged to the link this browser opened, not to that source
    END IF;
  END IF;

  INSERT INTO public.member_signup_sources (user_id, source, campaign)
  VALUES (v_uid, v_source, v_campaign)
  ON CONFLICT (user_id) DO NOTHING;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RETURN v_n > 0;
END;
$fn$;
REVOKE ALL ON FUNCTION public.record_my_signup_source(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_my_signup_source(text, text) TO authenticated, service_role;

-- The rows stored before this rule.
UPDATE public.member_signup_sources s
   SET source = l.source, campaign = NULL
  FROM auth.users u
  JOIN public.signup_leads l ON l.email = lower(u.email)
 WHERE u.id = s.user_id
   AND l.source IS NOT NULL
   AND l.source <> s.source
   AND public.signup_source_is_the_mailbox(s.source);

CREATE OR REPLACE FUNCTION public.admin_email_visit_report(p_days integer DEFAULT 30)
RETURNS TABLE (email_name text, sent bigint, visits bigint, members bigint)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_since timestamptz;
BEGIN
  IF auth.uid() IS NULL OR NOT coalesce(public.has_role(auth.uid(), 'admin'::public.app_role), false) THEN
    RAISE EXCEPTION 'admin only' USING ERRCODE = '42501';
  END IF;
  v_since := now() - make_interval(days => greatest(1, least(coalesce(p_days, 30), 365)));

  RETURN QUERY
  WITH v AS (
    -- Real people only: the view leaves out seed members and automated browsers.
    SELECT e.properties->>'utm_campaign' AS name, count(*) AS visits, count(DISTINCT e.user_id) AS members
      FROM public.analytics_events_real e
     WHERE e.event = 'page_load'
       AND (e.user_id IS NULL OR NOT public.is_test_member(e.user_id))
       AND e.created_at >= v_since
       AND e.properties->>'utm_source' = 'email'
       AND e.properties->>'utm_campaign' ~ '^[a-z0-9._-]{1,64}$'
     GROUP BY 1
  ), s AS (
    SELECT l.template_name AS name, count(*) AS sent
      FROM public.email_send_log l
     WHERE l.status = 'sent' AND l.created_at >= v_since
       AND l.template_name IN (SELECT v.name FROM v)
     GROUP BY 1
  )
  SELECT v.name, coalesce(s.sent, 0)::bigint, v.visits::bigint, v.members::bigint
    FROM v LEFT JOIN s ON s.name = v.name
   ORDER BY v.visits DESC, v.name;
END;
$fn$;
REVOKE ALL ON FUNCTION public.admin_email_visit_report(integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_email_visit_report(integer) TO authenticated, service_role;
