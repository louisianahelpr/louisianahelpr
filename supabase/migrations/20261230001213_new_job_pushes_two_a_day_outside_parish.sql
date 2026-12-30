-- JOB-549 (Jobs deep audit 12-03; owner 2026-12-03, decision #116: "Every job still in the alert list; phone alerts for
-- jobs outside their parish and saved searches stop after 2 a day").
--
-- Every member is told about every new job (Q1585, owner 2026-10-12). Each one also rang the phone: 869 pushes to 218
-- members for 4 jobs in the 30 days before the audit. Now, for the "New job posted" notice only (the everyone broadcast,
-- deliver_parish_match_alert and deliver_quote_request_alert), a member gets at most 2 pushes a Louisiana day for jobs
-- outside their own parish. The bell row, the email and its once-a-day pacing are unchanged. A job in the member's own
-- parish always pushes and never uses up the 2. A saved-search alert has its own title, so it is never held.
--
-- A parish that is not known on either side is not known to be theirs, so it counts as outside.
--
-- Replay-safe: CREATE OR REPLACE, and the edit to fan_out_push_on_notification is refused if its text is not there and
-- skipped if it is already in. Proof: src/test/pglite/newJobPushesTwoADay.pglite.mjs.

-- The parish of the job a "New job posted" notice is about, read from its link: /home?job=<job id> (a job) or
-- /quotes/send/<request id> (a quote request). NULL when the job is gone or carries no parish.
CREATE OR REPLACE FUNCTION public.new_job_notice_parish(p_link text)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT NULLIF(btrim(COALESCE(
    (SELECT j.parish FROM public.jobs j
      WHERE j.id = substring(p_link FROM '^/home\?job=([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$')::uuid),
    (SELECT r.parish FROM public.job_quote_requests r
      WHERE r.id = substring(p_link FROM '^/quotes/send/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$')::uuid)
  )), '');
$function$;

CREATE OR REPLACE FUNCTION public.new_job_push_past_day_cap(p_notice_id uuid, p_user_id uuid, p_type text, p_title text, p_link text)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_mine text;
  v_far_today integer;
BEGIN
  IF p_type IS DISTINCT FROM 'job_match' OR p_title IS DISTINCT FROM 'New job posted' THEN
    RETURN false;
  END IF;
  SELECT NULLIF(btrim(p.parish), '') INTO v_mine FROM public.profiles p WHERE p.user_id = p_user_id;
  -- Their own parish: always pushed.
  IF (public.new_job_notice_parish(p_link) = v_mine) IS TRUE THEN
    RETURN false;
  END IF;
  -- Reads idx_notifications_user_type_created. "A day" is the Louisiana calendar day, as the other push caps count it.
  SELECT count(*) INTO v_far_today
    FROM public.notifications n
   WHERE n.user_id = p_user_id
     AND n.type = 'job_match'
     AND n.title = 'New job posted'
     AND n.id <> p_notice_id
     AND n.created_at >= (date_trunc('day', now() AT TIME ZONE 'America/Chicago') AT TIME ZONE 'America/Chicago')
     AND (public.new_job_notice_parish(n.link) = v_mine) IS NOT TRUE;
  RETURN v_far_today >= 2;
END;
$function$;

-- Only the push trigger calls them (it runs as its owner).
REVOKE ALL ON FUNCTION public.new_job_notice_parish(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.new_job_push_past_day_cap(uuid, uuid, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.new_job_notice_parish(text) TO service_role;
GRANT EXECUTE ON FUNCTION public.new_job_push_past_day_cap(uuid, uuid, text, text, text) TO service_role;

-- A small edit to the newest fan_out_push_on_notification, not a restatement (the form 20261228140254 uses, which the
-- nightly function-body-drift check and the test helper effectiveFunctionDefs both replay).
DO $migrate$
DECLARE
  r        record;
  v_oid    oid;
  v_def    text;
  v_new    text;
  v_any    boolean;
  v_done   boolean;
BEGIN
  FOR r IN
    SELECT * FROM (VALUES
      (10, 'fan_out_push_on_notification',
           $p$  -- STABLE helpers $p$,
           $q$  -- CHANGED 20261230001213 (JOB-549, owner 2026-12-03 #116): the third and later "New job posted" of the day
  -- outside the member's own parish lands in the bell without a push.
  IF public.new_job_push_past_day_cap(NEW.id, NEW.user_id, NEW.type, NEW.title, NEW.link) THEN
    RETURN NEW;
  END IF;

  -- STABLE helpers $q$, '')
    ) AS t(ord, fn, pat, rep, flags)
    ORDER BY ord
  LOOP
    v_any := false;
    v_done := false;
    FOR v_oid IN
      SELECT p.oid FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
       WHERE n.nspname = 'public' AND p.proname = r.fn AND p.prokind IN ('f', 'p')
    LOOP
      v_any := true;
      v_def := pg_get_functiondef(v_oid);
      -- Already in (a replay): nothing is written twice.
      IF position(r.rep in v_def) > 0 THEN
        v_done := true;
        CONTINUE;
      END IF;
      v_new := regexp_replace(v_def, r.pat, r.rep, r.flags);
      IF v_new IS DISTINCT FROM v_def THEN
        EXECUTE v_new;
        v_done := true;
      END IF;
    END LOOP;
    IF NOT v_any THEN
      RAISE WARNING 'new-job push cap %: public.% does not exist, skipped', r.ord, r.fn;
    ELSIF NOT v_done THEN
      -- Fail closed: a silent skip would ship the two functions with nothing calling them.
      RAISE EXCEPTION 'new-job push cap %: the text to change is not in public.%', r.ord, r.fn;
    END IF;
  END LOOP;
END
$migrate$;
