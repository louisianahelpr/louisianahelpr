-- JOB-034 (deep audit 12-03, Jobs): the daily roundup email said "N more jobs near you were posted yesterday." The
-- per-job alerts it rolls up go to every member statewide (owner 2026-10-09), and job_match_email_state.waiting counts
-- everything since the last email, not just yesterday. It now says what is true: "N more new jobs were posted since our
-- last email." (title "More new jobs") and links to Browse (/jobs?tab=browse).
--
-- send_job_match_roundups restated from 20261025182522 (its only definition) with those three strings changed; the
-- claim, the batch and the grants are unchanged. The cron schedule is not touched. Idempotent.

CREATE OR REPLACE FUNCTION public.send_job_match_roundups(p_limit integer DEFAULT 500)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  v_today date := (now() AT TIME ZONE 'America/Chicago')::date;
  r record;
  v_sent integer := 0;
BEGIN
  FOR r IN
    WITH due AS (
      SELECT s.user_id, s.waiting
        FROM public.job_match_email_state s
       WHERE s.waiting > 0
         AND (s.last_emailed_day IS NULL OR s.last_emailed_day < v_today)
       ORDER BY s.updated_at
       LIMIT greatest(1, least(coalesce(p_limit, 500), 2000))
       FOR UPDATE SKIP LOCKED
    )
    UPDATE public.job_match_email_state s
       SET waiting = 0, last_emailed_day = v_today, updated_at = now()
      FROM due
     WHERE s.user_id = due.user_id
    RETURNING s.user_id, due.waiting
  LOOP
    PERFORM net.http_post(
      url := (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'supabase_url' LIMIT 1) || '/functions/v1/send-notification-email',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'Authorization', 'Bearer ' || (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'service_role_key' LIMIT 1)
      ),
      body := jsonb_build_object(
        'user_id', r.user_id,
        -- CHANGED (JOB-034): the count is statewide (owner 2026-10-09) and since the last email, so the words say so.
        'title', 'More new jobs',
        'message', CASE WHEN r.waiting = 1 THEN '1 more new job was posted since our last email.' ELSE r.waiting || ' more new jobs were posted since our last email.' END,
        'type', 'job_match',
        'link', '/jobs?tab=browse',
        'roundup', true
      )
    );
    v_sent := v_sent + 1;
  END LOOP;
  RETURN v_sent;
END;
$fn$;
REVOKE ALL ON FUNCTION public.send_job_match_roundups(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.send_job_match_roundups(integer) TO service_role;
