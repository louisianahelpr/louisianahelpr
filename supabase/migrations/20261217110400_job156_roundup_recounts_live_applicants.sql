-- JOB-156 (Jobs deep audit 12-03): the applicant roundup email counted applicants who had withdrawn and kept going
-- after the job was filled or cancelled.
--
-- notify_on_application adds 1 to application_email_state.waiting for every applicant after the first within 3
-- hours, and send_application_roundups emailed "You have N more new applicants." from that counter alone. Nothing
-- took a withdrawn applicant back off it, and nothing checked the job was still open. A poster who had already hired
-- someone, or whose new applicants had withdrawn, could still read "You have 3 more new applicants."
--
-- Now the counter only says WHO is due a roundup. At send time the number is recounted from the applications
-- themselves: pending applications created after the poster's previous email, on the poster's jobs that are still
-- open with nobody hired. A recount of 0 sends nothing and puts last_emailed_at back to the previous email, so the
-- next new applicant is paced as before (emailed at once if 3 hours have passed).
--
-- send_application_roundups is restated from its only definition (20261025182522_application_email_roundup.sql);
-- the claim (FOR UPDATE SKIP LOCKED, waiting -> 0), the delivery call and the return value are unchanged. Changed
-- lines are marked CHANGED. Replay-safe: CREATE OR REPLACE; grants restated.
-- Proof: src/test/pglite/job156RoundupRecounts.pglite.mjs.
CREATE OR REPLACE FUNCTION public.send_application_roundups(p_limit integer DEFAULT 200)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  r record;
  v_sent integer := 0;
  v_live integer;
BEGIN
  FOR r IN
    WITH due AS (
      -- CHANGED (JOB-156): also the previous email's time, the start of the recount.
      SELECT s.user_id, s.waiting, s.last_emailed_at AS prev_emailed_at
        FROM public.application_email_state s
       WHERE s.waiting > 0
         AND (s.last_emailed_at IS NULL OR s.last_emailed_at <= now() - interval '3 hours')
       ORDER BY s.updated_at
       LIMIT greatest(1, least(coalesce(p_limit, 200), 500))
       FOR UPDATE SKIP LOCKED
    )
    UPDATE public.application_email_state s
       SET waiting = 0, last_emailed_at = now(), updated_at = now()
      FROM due
     WHERE s.user_id = due.user_id
    RETURNING s.user_id, due.waiting, due.prev_emailed_at
  LOOP
    -- CHANGED (JOB-156): recount the applicants who are still waiting, on jobs that can still take one.
    SELECT count(*)::integer INTO v_live
      FROM public.applications a
      JOIN public.jobs j ON j.id = a.job_id
     WHERE j.customer_id = r.user_id
       AND j.status = 'open'
       AND j.helper_id IS NULL
       AND a.status = 'pending'
       AND a.created_at > coalesce(r.prev_emailed_at, '-infinity'::timestamptz);
    IF v_live = 0 THEN
      UPDATE public.application_email_state
         SET last_emailed_at = r.prev_emailed_at, updated_at = now()
       WHERE user_id = r.user_id;
      CONTINUE;
    END IF;
    PERFORM net.http_post(
      url := (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'supabase_url' LIMIT 1) || '/functions/v1/send-notification-email',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'Authorization', 'Bearer ' || (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'service_role_key' LIMIT 1)
      ),
      body := jsonb_build_object(
        'user_id', r.user_id,
        'title', 'New applicants',
        -- CHANGED (JOB-156): the recount, not the counter.
        'message', CASE WHEN v_live = 1 THEN 'You have 1 more new applicant.' ELSE 'You have ' || v_live || ' more new applicants.' END,
        'type', 'application',
        'link', '/posts'
      )
    );
    v_sent := v_sent + 1;
  END LOOP;
  RETURN v_sent;
END;
$fn$;
REVOKE ALL ON FUNCTION public.send_application_roundups(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.send_application_roundups(integer) TO service_role;
