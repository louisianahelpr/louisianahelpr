-- JOB-035: jobs that matched a saved search inside the hour after its last alert were dropped, so a Helpr never heard
-- about them. They are now kept in saved_search_alert_queue and sent as ONE notice when the hour ends ("4 new jobs match
-- ..."). Still at most one alert per search per hour; one job alone keeps the notice and link it had.
--   notify_saved_searches_on_new_job (newest: 20261221202003): the hourly throttle clause is gone from the match query.
--   deliver_saved_search_alert (newest: 20261217110300): takes the user's other due rows for the same searches with it.
--   sweep_saved_search_alert_queue (newest: 20261021042132): holds a row while all its searches are inside their hour.
-- Everything else in the three functions is unchanged. Replay-safe.

-- True while at least one matched search still notifies and every such search is inside its hour.
CREATE OR REPLACE FUNCTION public.saved_search_alert_on_hold(p_user_id uuid, p_search_ids uuid[])
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT COALESCE(bool_and(s.last_notified_at IS NOT NULL AND s.last_notified_at >= now() - interval '1 hour'), false)
    FROM public.saved_searches s
   WHERE s.id = ANY(p_search_ids)
     AND s.user_id = p_user_id
     AND s.notify_enabled = true
     AND s.section = 'jobs';
$function$;

REVOKE ALL ON FUNCTION public.saved_search_alert_on_hold(uuid, uuid[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.saved_search_alert_on_hold(uuid, uuid[]) TO service_role;

CREATE OR REPLACE FUNCTION public.notify_saved_searches_on_new_job()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  match_record RECORD;
  v_visible_at TIMESTAMPTZ;
BEGIN
  IF NEW.status <> 'open'
     -- A series visit is re-offered only inside its series (20260927015010):
     -- a vacated visit going accepted -> open while funded fires this
     -- trigger's UPDATE path and must not alert saved searches.
     OR NEW.parent_job_id IS NOT NULL
     OR COALESCE(NEW.payment_status, '') <> ALL (ARRAY['escrow'::text, 'payout_pending'::text, 'released'::text, 'held'::text])
  THEN
    RETURN NEW;
  END IF;

  IF NEW.offered_to_helper_id IS NOT NULL
     AND COALESCE(NEW.direct_offer_status, 'pending') NOT IN ('declined', 'expired')
  THEN
    RETURN NEW;
  END IF;

  IF COALESCE(NEW.is_seed, false) AND public.seed_jobs_hidden_publicly() THEN
    RETURN NEW;
  END IF;

  FOR match_record IN
    SELECT
      s.user_id,
      (ARRAY_AGG(s.name ORDER BY s.created_at DESC))[1] AS search_name,
      ARRAY_AGG(s.id)                                   AS matched_search_ids
    FROM public.saved_searches s
    JOIN public.profiles p ON p.user_id = s.user_id
    LEFT JOIN public.notification_preferences np ON np.user_id = s.user_id
    WHERE s.notify_enabled = true
      -- Q2275: one table holds every section's saved searches; only the
      -- Jobs ones match a job.
      AND s.section = 'jobs'
      AND p.email_verified
      AND COALESCE(p.ban_status, 'active') = 'active'
      AND s.user_id <> NEW.customer_id
      -- These rows are type 'job_match'; the category switch is the master
      -- over every saved search. Unset means on.
      AND COALESCE(np.job_matches, true) IS TRUE
      -- Q2275: "Pause all alerts" keeps the searches and stops every alert.
      AND NOT COALESCE(np.saved_searches_paused, false)
      -- A search's category is a Browse group id ("home", the 8 groups Post a
      -- job and the filter sheet share) or, from before the groups, one
      -- category. Either matches through the one rule below.
      AND public.saved_search_category_matches(s.category, NEW.category)
      AND (s.parish IS NULL OR s.parish = NEW.parish)
      -- JOB-016: the take-home the card shows, the figure Browse's price filter checks, never the posted budget.
      AND (s.max_budget IS NULL OR public.job_take_home_whole_dollars(NEW.budget, NEW.urgent_fee, NEW.is_group_job, NEW.helpers_needed, NEW.helper_fee_flat_cents, NEW.helper_fee_percent) <= s.max_budget)
      AND (s.min_budget IS NULL OR public.job_take_home_whole_dollars(NEW.budget, NEW.urgent_fee, NEW.is_group_job, NEW.helpers_needed, NEW.helper_fee_flat_cents, NEW.helper_fee_percent) >= s.min_budget)
      AND (
        s.query IS NULL
        OR btrim(s.query) = ''
        OR strpos(lower(NEW.title), lower(btrim(s.query))) > 0
        OR strpos(lower(COALESCE(NEW.description, '')), lower(btrim(s.query))) > 0
        -- JOB-002: the town on the card ('City, State', never the street) and the parish, as Browse's search reads them.
        OR strpos(lower(COALESCE(public.mask_job_location(NEW.location), '')), lower(btrim(s.query))) > 0
        OR strpos(lower(COALESCE(NEW.parish, '')), lower(btrim(s.query))) > 0
        -- JOB-009: the category's shown name, as Browse's search reads it ("yard" finds Yard work).
        OR strpos(lower(public.job_category_label(NEW.category::text)), lower(btrim(s.query))) > 0
      )
      AND (
        s.location_keyword IS NULL
        OR s.location_keyword ~ '^nearby:'
        OR strpos(lower(COALESCE(NEW.location, '')), lower(s.location_keyword)) > 0
      )
      AND (
        s.radius_miles IS NULL
        -- JOB-009: from where the search was made, else the profile; a job with no pin is placed by its ZIP or parish.
        OR public.saved_search_job_within(s.radius_miles, COALESCE(s.origin_lat, p.latitude), COALESCE(s.origin_lng, p.longitude), p.parish,
                                          NEW.latitude, NEW.longitude, NEW.zip_code, NEW.parish)
      )
      -- JOB-035: no hourly throttle here. A match inside the hour is queued like any other; the sweep holds it and
      -- deliver_saved_search_alert, which owns the throttle, sends the held ones as one notice when the hour ends.
    GROUP BY s.user_id
  LOOP
    -- V-008: queued, never sent here, even when already visible. This
    -- runs inside the funding write; the sweep sends once the job is in
    -- THIS user's feed.
    v_visible_at := public.early_access_visible_at(match_record.user_id, NEW.created_at);
    INSERT INTO public.saved_search_alert_queue (user_id, job_id, notify_at, search_name, matched_search_ids)
    VALUES (match_record.user_id, NEW.id, v_visible_at, match_record.search_name, match_record.matched_search_ids)
    ON CONFLICT (user_id, job_id) DO NOTHING;
  END LOOP;

  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.notify_saved_searches_on_new_job() FROM PUBLIC, anon, authenticated;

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
  v_more integer := 0;
  v_same_name boolean := true;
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

  -- JOB-035: every other queued job these searches matched goes in this one notice. The same gates as the lead job
  -- apply to each (this user's feed clock, job_announceable_to, blocks). A row is left to its own send when another
  -- search it matched may notify now (that search has its own alert and email), or when its job is locked.
  WITH take AS (
    SELECT q.id
      FROM public.saved_search_alert_queue q
      JOIN public.jobs j ON j.id = q.job_id
     WHERE q.user_id = p_user_id
       AND q.job_id <> p_job_id
       AND q.matched_search_ids && v_ids
       AND public.early_access_visible_at(p_user_id, j.created_at) <= now()
       AND public.job_announceable_to(j, p_user_id)
       AND NOT EXISTS (SELECT 1 FROM public.user_blocks b
                        WHERE (b.blocker_id = p_user_id AND b.blocked_id = j.customer_id)
                           OR (b.blocker_id = j.customer_id AND b.blocked_id = p_user_id))
       AND NOT EXISTS (SELECT 1 FROM public.saved_searches s
                        WHERE s.id = ANY(q.matched_search_ids)
                          AND s.id <> ALL(v_ids)
                          AND s.user_id = p_user_id
                          AND s.notify_enabled = true
                          AND s.section = 'jobs'
                          AND (s.last_notified_at IS NULL OR s.last_notified_at < now() - interval '1 hour'))
       FOR UPDATE OF q SKIP LOCKED
       FOR SHARE OF j SKIP LOCKED
  ), gone AS (
    DELETE FROM public.saved_search_alert_queue q
     USING take
     WHERE q.id = take.id
    RETURNING q.search_name
  )
  SELECT count(*)::integer, COALESCE(bool_and(g.search_name IS NOT DISTINCT FROM p_search_name), true)
    INTO v_more, v_same_name
    FROM gone g;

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

  -- JOB-035: more than one job is one notice that says how many, and opens Jobs > Browse (JOB-011's link). The name is written only when it is
  -- the name of every job in it.
  IF v_more > 0 THEN
    v_title := CASE WHEN v_same_name THEN 'New jobs match your saved search' ELSE 'New jobs match your saved searches' END;
    v_link := '/jobs?tab=browse';
    v_message := (v_more + 1)::text || ' new jobs match '
      || CASE WHEN NOT v_same_name THEN 'your saved searches'
              WHEN p_search_name ~ '["“”]' OR p_search_name ~ ' in Jobs$' THEN p_search_name
              ELSE '"' || p_search_name || '"' END;
  END IF;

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

CREATE OR REPLACE FUNCTION public.sweep_saved_search_alert_queue()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  r RECORD;
  v_sent integer := 0;
  v_max_attempts CONSTANT integer := 5;
BEGIN
  -- Any lock wait in this run is bounded; a send that hits it stays queued.
  PERFORM set_config('lock_timeout', '5s', true);

  -- Due = the job is in the user's feed by their CURRENT tier (an upgrade
  -- since queueing makes a row due early; notify_at is the estimate made at
  -- queue time). One fixed order within a member (see deliver's saved_searches
  -- lock), the job most searches matched first: its notice can take in the
  -- others, where a narrower job going first would leave two single notices.
  FOR r IN
    SELECT q.id, q.user_id, q.job_id, q.search_name, q.matched_search_ids,
           COALESCE(j.is_seed, false) AS job_is_seed
      FROM public.saved_search_alert_queue q
      JOIN public.jobs j ON j.id = q.job_id
     WHERE public.early_access_visible_at(q.user_id, j.created_at) <= now()
       -- JOB-035: held until its searches' hour ends (out of the LIMIT, so held rows never crowd out due ones).
       AND NOT public.saved_search_alert_on_hold(q.user_id, q.matched_search_ids)
     ORDER BY q.user_id, cardinality(q.matched_search_ids) DESC, q.id
     LIMIT 1000
       FOR UPDATE OF q SKIP LOCKED
  LOOP
    -- JOB-035: an earlier send in this run may have taken this row into its notice, or started its searches' hour.
    CONTINUE WHEN public.saved_search_alert_on_hold(r.user_id, r.matched_search_ids)
      OR NOT EXISTS (SELECT 1 FROM public.saved_search_alert_queue q WHERE q.id = r.id);
    BEGIN
      -- Deleted before sending: a second run can never pick this row up
      -- again. deliver_saved_search_alert re-checks the job, the user and the
      -- throttle, so a job cancelled, hired or unfunded meanwhile is dropped
      -- unsent.
      DELETE FROM public.saved_search_alert_queue WHERE id = r.id;
      IF public.deliver_saved_search_alert(r.user_id, r.job_id, r.search_name, r.matched_search_ids) THEN
        v_sent := v_sent + 1;
      END IF;
    EXCEPTION
      WHEN lock_not_available THEN
        -- The job or a saved search is held by another writer (NOWAIT or the
        -- 5s lock_timeout). The block's DELETE rolls back with it, so the row
        -- stays queued and the next run retries it; nothing was sent.
        NULL;
      WHEN OTHERS THEN
        -- One row that raises must not roll back every other send in this
        -- run and then raise again every minute. Only this send's writes roll
        -- back; the row is dropped and the failure goes to error_logs. A seed
        -- (E2E) job's failure is logged under a '-seed' source with
        -- tags.seed, so a fixture never reads as a real delivery failure.
        DELETE FROM public.saved_search_alert_queue WHERE id = r.id;
        INSERT INTO public.error_logs (severity, message, tags)
        VALUES ('error', 'saved-search alert not sent: ' || SQLERRM,
                jsonb_build_object('source', 'saved-search-alert-queue' || CASE WHEN r.job_is_seed THEN '-seed' ELSE '' END,
                                   'area', 'notifications', 'seed', r.job_is_seed,
                                   'job_id', r.job_id, 'user_id', r.user_id));
    END;
  END LOOP;

  -- Q225: the parish job-match queue, same rules. (user_id, id) order keeps
  -- two runs from taking the same user's rows in opposite orders.
  FOR r IN
    SELECT q.id, q.user_id, q.job_id, q.attempts,
           COALESCE(j.is_seed, false) AS job_is_seed
      FROM public.parish_match_alert_queue q
      JOIN public.jobs j ON j.id = q.job_id
     WHERE (q.retry_after IS NULL OR q.retry_after <= now())  -- Q723 backoff
       AND public.early_access_visible_at(q.user_id, j.created_at) <= now()
     ORDER BY q.user_id, q.id
     LIMIT 1000
       FOR UPDATE OF q SKIP LOCKED
  LOOP
    BEGIN
      DELETE FROM public.parish_match_alert_queue WHERE id = r.id;
      IF public.deliver_parish_match_alert(r.user_id, r.job_id) THEN
        v_sent := v_sent + 1;
      END IF;
    EXCEPTION
      WHEN lock_not_available OR deadlock_detected OR serialization_failure THEN
        -- Transient: not an attempt. The row stays queued for next run.
        NULL;
      WHEN OTHERS THEN
        -- Q723: the DELETE and the ledger claim rolled back with the send, so
        -- the row is still here. It retries after 5, 10, 20, 40 minutes (a
        -- warning each time); the 5th failure deletes it and logs an error.
        IF r.attempts + 1 < v_max_attempts THEN
          UPDATE public.parish_match_alert_queue
             SET attempts = r.attempts + 1,
                 retry_after = now() + interval '5 minutes' * power(2, r.attempts)
           WHERE id = r.id;
        ELSE
          DELETE FROM public.parish_match_alert_queue WHERE id = r.id;
        END IF;
        INSERT INTO public.error_logs (severity, message, tags)
        VALUES (CASE WHEN r.attempts + 1 < v_max_attempts THEN 'warning' ELSE 'error' END,
                CASE WHEN r.attempts + 1 < v_max_attempts THEN 'parish job-match alert failed, will retry: '
                     ELSE 'parish job-match alert not sent: ' END || SQLERRM,
                jsonb_build_object('source', 'parish-match-alert-queue' || CASE WHEN r.job_is_seed THEN '-seed' ELSE '' END,
                                   'area', 'notifications', 'seed', r.job_is_seed,
                                   'attempt', r.attempts + 1,
                                   'job_id', r.job_id, 'user_id', r.user_id));
    END;
  END LOOP;

  -- Q2275: Declutter saved searches. A listing that just went live is queued
  -- once (saved_search_on_item_live); each item is matched against every
  -- Declutter search in its own subtransaction, with the parish queue's
  -- retry rules: a lock is not an attempt, the 5th failure drops the row.
  FOR r IN
    SELECT q.item_id, q.attempts, COALESCE(i.is_seed, false) AS item_is_seed
      FROM public.saved_search_item_queue q
      JOIN public.declutter_items i ON i.id = q.item_id
     WHERE (q.retry_after IS NULL OR q.retry_after <= now())
     ORDER BY q.queued_at, q.item_id
     LIMIT 200
       FOR UPDATE OF q SKIP LOCKED
  LOOP
    BEGIN
      DELETE FROM public.saved_search_item_queue WHERE item_id = r.item_id;
      v_sent := v_sent + public.deliver_saved_search_item_alerts(r.item_id);
    EXCEPTION
      WHEN lock_not_available OR deadlock_detected OR serialization_failure THEN
        NULL;
      WHEN OTHERS THEN
        IF r.attempts + 1 < v_max_attempts THEN
          UPDATE public.saved_search_item_queue
             SET attempts = r.attempts + 1,
                 retry_after = now() + interval '5 minutes' * power(2, r.attempts)
           WHERE item_id = r.item_id;
        ELSE
          DELETE FROM public.saved_search_item_queue WHERE item_id = r.item_id;
        END IF;
        INSERT INTO public.error_logs (severity, message, tags)
        VALUES (CASE WHEN r.attempts + 1 < v_max_attempts THEN 'warning' ELSE 'error' END,
                CASE WHEN r.attempts + 1 < v_max_attempts THEN 'Declutter saved-search alert failed, will retry: '
                     ELSE 'Declutter saved-search alert not sent: ' END || SQLERRM,
                jsonb_build_object('source', 'saved-search-item-queue' || CASE WHEN r.item_is_seed THEN '-seed' ELSE '' END,
                                   'area', 'notifications', 'seed', r.item_is_seed,
                                   'attempt', r.attempts + 1, 'item_id', r.item_id));
    END;
  END LOOP;

  RETURN v_sent;
END;
$function$;

REVOKE ALL ON FUNCTION public.sweep_saved_search_alert_queue() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sweep_saved_search_alert_queue() TO service_role;
