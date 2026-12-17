-- JOB-027 (deep audit 12-03, Jobs): deliver_saved_search_alert wrote its own gate out by hand and left out the
-- listing-closed cutoff (job_offer_cutoff: the start passed) that deliver_parish_match_alert gets from the shared
-- job_announceable_to. A job queued during the early-access delay whose start passed before the send could still be
-- announced as "New job matches your saved search".
--
-- deliver_saved_search_alert restated verbatim from 20261204004751 (its newest definition) but for the gate: the IF
-- chain becomes NOT public.job_announceable_to(v_job, p_user_id) plus the existing user_blocks check. The early-access
-- clock, the recipient checks, the throttle, the message and the email are unchanged. Grants restated (server-only).
-- Idempotent. PGlite proof: src/test/pglite/job027SavedSearchAlertClosedListing.pglite.mjs

CREATE OR REPLACE FUNCTION public.deliver_saved_search_alert(p_user_id uuid, p_job_id uuid, p_search_name text, p_search_ids uuid[])
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_job public.jobs%ROWTYPE;
  v_ids uuid[];
  v_email_ids uuid[];
  v_title TEXT := 'New job matches your saved search';
  v_message TEXT;
  v_link TEXT;
  v_is_urgent BOOLEAN;
BEGIN
  -- FOR SHARE: the job cannot be hired, cancelled or unfunded between this
  -- check and the send. NOWAIT: if a writer (the funding transaction, a hire)
  -- holds the row, this raises lock_not_available instead of waiting, and the
  -- sweep keeps the row for its next run. The sweep never waits on a job.
  SELECT * INTO v_job FROM public.jobs WHERE id = p_job_id FOR SHARE NOWAIT;
  IF NOT FOUND THEN
    RETURN false;
  END IF;

  -- CHANGED (JOB-027): the job must still be announceable to this user, on the SHARED gate the parish alert uses
  -- (job_announceable_to: open, funded, no live direct offer, no hidden fixture, not ownerless, not the recipient's
  -- own, the credential tier, the ban review AND the listing-closed cutoff, window-aware). The hand-written chain
  -- here left out the cutoff, so a job queued during early access whose start passed before the send could still be
  -- announced. expires_at is deliberately not a gate here: Browse and the parish alert do not gate on it.
  IF NOT public.job_announceable_to(v_job, p_user_id)
     -- Q2275: Jobs Browse hides a poster on either side of a block (Q573);
     -- so does the alert.
     OR EXISTS (SELECT 1 FROM public.user_blocks b
                 WHERE (b.blocker_id = p_user_id AND b.blocked_id = v_job.customer_id)
                    OR (b.blocker_id = v_job.customer_id AND b.blocked_id = p_user_id))
  THEN
    RETURN false;
  END IF;

  -- V-008: never before the job is in this user's feed.
  IF public.early_access_visible_at(p_user_id, v_job.created_at) > now() THEN
    RETURN false;
  END IF;

  -- The recipient must still be verified, active and opted in to job matches.
  PERFORM 1
    FROM public.profiles p
    LEFT JOIN public.notification_preferences np ON np.user_id = p.user_id
   WHERE p.user_id = p_user_id
     AND p.email_verified
     AND COALESCE(p.ban_status, 'active') = 'active'
     -- Q2275: "Pause all alerts".
     AND NOT COALESCE(np.saved_searches_paused, false)
     AND COALESCE(np.job_matches, true) IS TRUE;
  IF NOT FOUND THEN
    RETURN false;
  END IF;

  v_is_urgent := COALESCE(v_job.is_urgent, false);

  -- ST-011: the matched searches that still notify and are past the hourly
  -- throttle. None left means this alert is dropped, as a throttled match is.
  -- FOR UPDATE (in id order, so two sends cannot deadlock): a concurrent send
  -- for the same searches waits here, then re-reads last_notified_at after the
  -- first one's stamp commits and finds nothing left. Without the lock both
  -- read the old stamp and both send.
  SELECT ARRAY_AGG(x.id)
    INTO v_ids
    FROM (
      SELECT s.id
        FROM public.saved_searches s
       WHERE s.id = ANY(p_search_ids)
         AND s.user_id = p_user_id
         AND s.notify_enabled = true
         AND s.section = 'jobs'
         AND (s.last_notified_at IS NULL OR s.last_notified_at < now() - interval '1 hour')
       ORDER BY s.id
         FOR UPDATE
    ) x;
  IF v_ids IS NULL THEN
    RETURN false;
  END IF;

  -- ST-011: the throttle is spent only when the user is actually notified.
  UPDATE public.saved_searches
     SET last_notified_at = now()
   WHERE id = ANY(v_ids); -- ST-011 stamp on notify only

  -- Q2275: email is its own channel per search, at most once a day, and only
  -- when something new matched (this send is that something). The in-app
  -- alert above is always on for a saved search.
  SELECT ARRAY_AGG(s.id)
    INTO v_email_ids
    FROM public.saved_searches s
   WHERE s.id = ANY(v_ids)
     AND s.notify_email
     AND (s.last_emailed_at IS NULL OR s.last_emailed_at < now() - interval '1 day');

  v_link := '/home?job=' || v_job.id::text;
  -- JOB-010: no amount (the posted price is not the Helpr's take-home the card shows). FTU-0210: the default name
  -- already carries its own quotes and "in Jobs" (src/lib/savedSearches.ts defaultName), so it is written as it is;
  -- only a name with neither is quoted here (the Declutter rule, D4-15).
  v_message :=
    'A new job matches '
    || CASE WHEN p_search_name ~ '["“”]' OR p_search_name ~ ' in Jobs$' THEN p_search_name
            ELSE '"' || p_search_name || '"' END
    || ': ' || v_job.title
    || CASE WHEN v_is_urgent THEN ' · Urgent' ELSE '' END;

  INSERT INTO public.notifications (user_id, title, message, type, link)
  VALUES (p_user_id, v_title, v_message, 'job_match', v_link);

  IF v_email_ids IS NOT NULL THEN
  UPDATE public.saved_searches
     SET last_emailed_at = now()
   WHERE id = ANY(v_email_ids);

  PERFORM net.http_post(
    url := (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'supabase_url' LIMIT 1) || '/functions/v1/send-notification-email',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'service_role_key' LIMIT 1)
    ),
    body := jsonb_build_object(
      'user_id', p_user_id,
      'title', v_title,
      'message', v_message,
      'type', 'job_match',
      'link', v_link
    )
  );
  END IF;

  RETURN true;
END;
$function$;

REVOKE ALL ON FUNCTION public.deliver_saved_search_alert(uuid, uuid, text, uuid[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.deliver_saved_search_alert(uuid, uuid, text, uuid[]) TO service_role;
