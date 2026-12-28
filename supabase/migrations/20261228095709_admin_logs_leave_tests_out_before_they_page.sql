-- The two admin logs leave test rows out before they page, not after (ADM-03, ADM-04, audit 2026-12-27)
--
-- Notification logs read the newest 50 rows and the Audit log the newest 200, and the screen then dropped the test ones.
-- On 2026-12-28 the newest 50 notices were all test accounts, so 26,332 rows showed as "No notifications sent yet" with
-- Next switched off, and "View history" on a member said nothing was ever sent to them. The Audit log showed 1 row of 2,123.
--
-- These two functions leave the tests out, search, count and page here. Only an admin gets an answer; the tables' own
-- access rules are untouched.
CREATE OR REPLACE FUNCTION public.admin_notification_log(
  p_search text DEFAULT NULL, p_category text DEFAULT NULL, p_status text DEFAULT NULL, p_channel text DEFAULT NULL,
  p_offset integer DEFAULT 0, p_limit integer DEFAULT 50)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_find text := lower(btrim(COALESCE(p_search, '')));
  v_limit integer := least(greatest(COALESCE(p_limit, 50), 1), 200);
  v_offset integer := greatest(COALESCE(p_offset, 0), 0);
  v_out jsonb;
BEGIN
  IF auth.uid() IS NULL OR NOT COALESCE(public.has_role(auth.uid(), 'admin'::public.app_role), false) THEN
    RAISE EXCEPTION 'admin_only' USING ERRCODE = '42501';
  END IF;
  -- Each person is asked about once: in one step Postgres asked for every row (5.8 s on prod 2026-12-28, 0.3 s this way).
  WITH who AS MATERIALIZED (
    SELECT DISTINCT n.user_id FROM public.notification_logs n WHERE n.user_id IS NOT NULL
  ), test AS MATERIALIZED (
    SELECT w.user_id FROM who w WHERE public.is_test_subject(w.user_id)
  ), hit AS MATERIALIZED (
    SELECT n.id, n.created_at FROM public.notification_logs n
     WHERE NOT EXISTS (SELECT 1 FROM test t WHERE t.user_id = n.user_id)
       AND NOT public.is_fixture_email(n.recipient_email)
       AND (p_category IS NULL OR n.category = p_category)
       AND (p_status IS NULL OR n.status = p_status)
       AND (p_channel IS NULL OR n.channel = p_channel)
       AND (v_find = ''
            OR strpos(lower(COALESCE(n.recipient_email, '')), v_find) > 0
            OR strpos(lower(COALESCE(n.subject, '')), v_find) > 0
            OR n.user_id::text = v_find
            -- An in-app notice has no address on it: find it by the member's own email or name.
            OR EXISTS (SELECT 1 FROM public.profiles p WHERE p.user_id = n.user_id
                          AND (strpos(lower(COALESCE(p.email, '')), v_find) > 0 OR strpos(lower(COALESCE(p.full_name, '')), v_find) > 0)))
  )
  SELECT jsonb_build_object(
    'total', (SELECT count(*) FROM hit),
    'rows', COALESCE((
      SELECT jsonb_agg(to_jsonb(n) ORDER BY n.created_at DESC, n.id DESC)
        FROM (SELECT h.id FROM hit h ORDER BY h.created_at DESC, h.id DESC LIMIT v_limit OFFSET v_offset) page
        JOIN public.notification_logs n ON n.id = page.id), '[]'::jsonb))
    INTO v_out;
  RETURN v_out;
END;
$function$;
REVOKE ALL ON FUNCTION public.admin_notification_log(text, text, text, text, integer, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_notification_log(text, text, text, text, integer, integer) TO authenticated, service_role;

-- A row is a test's when a test account did it, when it is about one (the person, or the person or job in the saved copy
-- of a table row), when it is about a test job, or when its text carries a test run's own marker.
CREATE OR REPLACE FUNCTION public.admin_audit_entries(
  p_who text DEFAULT 'all', p_include_test boolean DEFAULT false, p_offset integer DEFAULT 0, p_limit integer DEFAULT 200)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_limit integer := least(greatest(COALESCE(p_limit, 200), 1), 1000);
  v_offset integer := greatest(COALESCE(p_offset, 0), 0);
  v_out jsonb;
BEGIN
  IF auth.uid() IS NULL OR NOT COALESCE(public.has_role(auth.uid(), 'admin'::public.app_role), false) THEN
    RAISE EXCEPTION 'admin_only' USING ERRCODE = '42501';
  END IF;
  WITH base AS MATERIALIZED (
    SELECT a.id, a.admin_id, a.created_at,
           a.details::text ~ '\mSEED audit fixture\M|\mE2E[-[:space:]]' AS marked,
           ARRAY[a.admin_id::text,
                 CASE WHEN a.target_type IN ('user', 'profile') THEN a.target_id END,
                 a.details #>> '{new,user_id}', a.details #>> '{old,user_id}',
                 a.details #>> '{new,helper_id}', a.details #>> '{old,helper_id}',
                 a.details #>> '{new,customer_id}', a.details #>> '{old,customer_id}'] AS people,
           COALESCE(CASE WHEN a.target_type = 'job' THEN a.target_id END, a.details #>> '{new,job_id}', a.details #>> '{old,job_id}') AS job
      FROM public.admin_audit_log a
  ), who AS MATERIALIZED (
    SELECT DISTINCT x AS id FROM base b, unnest(b.people) x WHERE x ~ '^[0-9a-f]{8}-([0-9a-f]{4}-){3}[0-9a-f]{12}$'
  ), test_people AS MATERIALIZED (
    SELECT w.id FROM who w WHERE public.is_test_subject(w.id::uuid)
  ), graded AS MATERIALIZED (
    SELECT b.id, b.admin_id, b.created_at,
           COALESCE(b.marked, false)
             OR EXISTS (SELECT 1 FROM test_people t WHERE t.id = ANY (b.people))
             OR COALESCE(b.job IN (SELECT j.id::text FROM public.jobs j WHERE j.is_seed IS TRUE), false) AS is_test
      FROM base b
  ), hit AS MATERIALIZED (
    SELECT * FROM graded g WHERE COALESCE(p_include_test, false) OR NOT g.is_test
  )
  SELECT jsonb_build_object(
    'all', (SELECT count(*) FROM hit),
    'people', (SELECT count(*) FROM hit WHERE admin_id IS NOT NULL),
    'automatic', (SELECT count(*) FROM hit WHERE admin_id IS NULL),
    'rows', COALESCE((
      SELECT jsonb_agg(to_jsonb(a) || jsonb_build_object('admin_full_name', pr.full_name) ORDER BY a.created_at DESC, a.id DESC)
        FROM (SELECT h.id FROM hit h
               WHERE p_who = 'all' OR (p_who = 'people' AND h.admin_id IS NOT NULL) OR (p_who = 'automatic' AND h.admin_id IS NULL)
               ORDER BY h.created_at DESC, h.id DESC LIMIT v_limit OFFSET v_offset) page
        JOIN public.admin_audit_log a ON a.id = page.id
        LEFT JOIN public.profiles pr ON pr.user_id = a.admin_id), '[]'::jsonb))
    INTO v_out;
  RETURN v_out;
END;
$function$;
REVOKE ALL ON FUNCTION public.admin_audit_entries(text, boolean, integer, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_audit_entries(text, boolean, integer, integer) TO authenticated, service_role;
