-- Quote requests reach Helprs and keep what the poster chose (jobs audit 12-25: JOBS-17, 18, 19).
--
-- JOBS-17. The poster reads "Helprs near you can send their price", but no Helpr was ever told. A request now goes to
-- the same people as a priced job, through the same queue (parish_match_alert_queue), the same every-minute sweep, the
-- same "Job Matches" switch and the same 10-an-hour cap, as the same "New job posted" notice. No new kind of message.
-- Asking is free, so only a poster's first 3 requests in 24 hours are announced, cancelled ones counted; the rest still
-- show in Jobs.
-- JOBS-18. The photos and "Licensed Helprs only" the review screen lists were dropped. They are kept on the request,
-- shown to the people who can quote, checked when a quote comes in, and copied to the booked job.
-- JOBS-19. "When you can do it" was free text the booking ignored. A quote now says yes to the poster's day and time or
-- names another one, and accepting the quote moves the request to the agreed time before the job is made. The reminder and
-- the "Quotes are closed" notice judge each quote by its own day, and the poster is told the exact day a quote books.
--
-- Proof: src/test/pglite/quoteRequestsReachHelprs.pglite.mjs. Replay-safe. 0 requests existed on 12-26.

-- 1. What the poster chose.
ALTER TABLE public.job_quote_requests ADD COLUMN IF NOT EXISTS photos text[] NOT NULL DEFAULT '{}';
ALTER TABLE public.job_quote_requests ADD COLUMN IF NOT EXISTS credential_tier integer NOT NULL DEFAULT 0;
ALTER TABLE public.job_quote_requests ADD COLUMN IF NOT EXISTS require_photo_proof boolean NOT NULL DEFAULT true;
ALTER TABLE public.job_quote_requests DROP CONSTRAINT IF EXISTS job_quote_requests_photos_check;
ALTER TABLE public.job_quote_requests ADD CONSTRAINT job_quote_requests_photos_check
  CHECK (cardinality(photos) <= 10 AND public.are_safe_media_urls(photos));
ALTER TABLE public.job_quote_requests DROP CONSTRAINT IF EXISTS job_quote_requests_credential_tier_check;
ALTER TABLE public.job_quote_requests ADD CONSTRAINT job_quote_requests_credential_tier_check
  CHECK (credential_tier IN (0, 2, 3));

-- 2. The other day a Helpr offers (both NULL: the poster's own day and time works).
ALTER TABLE public.job_quotes ADD COLUMN IF NOT EXISTS available_date date;
ALTER TABLE public.job_quotes ADD COLUMN IF NOT EXISTS available_start_time time;
ALTER TABLE public.job_quotes DROP CONSTRAINT IF EXISTS job_quotes_available_time_needs_date;
ALTER TABLE public.job_quotes ADD CONSTRAINT job_quotes_available_time_needs_date
  CHECK (available_start_time IS NULL OR available_date IS NOT NULL);

-- 3. One alert queue for a new job, priced or asking for quotes.
ALTER TABLE public.parish_match_alert_queue ALTER COLUMN job_id DROP NOT NULL;
ALTER TABLE public.parish_match_alert_queue ADD COLUMN IF NOT EXISTS quote_request_id uuid
  REFERENCES public.job_quote_requests(id) ON DELETE CASCADE;
ALTER TABLE public.parish_match_alert_queue DROP CONSTRAINT IF EXISTS parish_match_alert_queue_one_subject;
ALTER TABLE public.parish_match_alert_queue ADD CONSTRAINT parish_match_alert_queue_one_subject
  CHECK (num_nonnulls(job_id, quote_request_id) = 1);
CREATE UNIQUE INDEX IF NOT EXISTS parish_match_alert_queue_user_quote_request_unique
  ON public.parish_match_alert_queue (user_id, quote_request_id);
CREATE INDEX IF NOT EXISTS idx_parish_match_alert_queue_quote_request_id
  ON public.parish_match_alert_queue (quote_request_id);

-- 4. Who a request can be announced to: list_open_quote_requests' rule for that member. Asked when it is queued and
-- again when it is sent, as job_announceable_to is for a priced job.
CREATE OR REPLACE FUNCTION public.quote_request_announceable_to(p_request public.job_quote_requests, p_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
  SELECT COALESCE(
        p_user_id IS NOT NULL
    AND p_request.status = 'open'
    AND p_request.quotes_close_at > now()
    AND p_request.invited_only = false
    AND p_request.poster_id IS NOT NULL
    AND p_request.poster_id <> p_user_id
    AND NOT p_request.is_seed
    AND public.feature_enabled_for_user('quotes', p_user_id)
    AND (p_request.credential_tier = 0 OR COALESCE(public.get_user_credential_tier(p_user_id), 0) >= p_request.credential_tier)
    AND NOT EXISTS (SELECT 1 FROM public.ban_settlement_queue b WHERE b.user_id = p_request.poster_id AND b.review_state = 'open')
    AND NOT EXISTS (SELECT 1 FROM public.job_quotes q WHERE q.request_id = p_request.id AND q.quoter_id = p_user_id)
    AND NOT EXISTS (SELECT 1 FROM public.user_blocks b
                     WHERE (b.blocker_id = p_request.poster_id AND b.blocked_id = p_user_id)
                        OR (b.blocker_id = p_user_id AND b.blocked_id = p_request.poster_id))
    -- The recipient rules a priced job's alert uses (notify_helpers_on_job_post, deliver_parish_match_alert).
    AND EXISTS (SELECT 1 FROM public.profiles p
                  LEFT JOIN public.notification_preferences np ON np.user_id = p.user_id
                 WHERE p.user_id = p_user_id
                   AND p.email_verified
                   AND NOT COALESCE(p.is_seed, false)
                   AND COALESCE(p.ban_status, 'active') = 'active'
                   AND COALESCE(np.job_matches, true) IS TRUE),
    false);
$fn$;
REVOKE ALL ON FUNCTION public.quote_request_announceable_to(public.job_quote_requests, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.quote_request_announceable_to(public.job_quote_requests, uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.deliver_quote_request_alert(p_user_id uuid, p_request_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_req public.job_quote_requests%ROWTYPE;
  v_title text := 'New job posted';
  v_message text;
  v_link text;
  v_recent integer;
  v_oldest timestamptz;
  v_id uuid;
BEGIN
  SELECT * INTO v_req FROM public.job_quote_requests WHERE id = p_request_id FOR SHARE NOWAIT;
  IF NOT FOUND OR NOT public.quote_request_announceable_to(v_req, p_user_id) THEN
    RETURN false;
  END IF;
  v_link := '/quotes/send/' || v_req.id::text;
  IF EXISTS (SELECT 1 FROM public.notifications n WHERE n.user_id = p_user_id AND n.type = 'job_match' AND n.link = v_link) THEN
    RETURN false;
  END IF;
  -- The same cap a priced job waits behind (deliver_parish_match_alert): 10 new-job notices an hour, all kinds
  -- together. Past it the alert waits for a slot; past the request's close it is not worth sending.
  SELECT count(*), min(n.created_at) INTO v_recent, v_oldest
    FROM public.notifications n
   WHERE n.user_id = p_user_id AND n.type = 'job_match' AND n.created_at > now() - interval '1 hour';
  IF v_recent >= 10 THEN
    INSERT INTO public.parish_match_alert_queue (user_id, quote_request_id, notify_at, retry_after)
    VALUES (p_user_id, p_request_id, now(), GREATEST(v_oldest + interval '1 hour', now() + interval '1 minute'))
    ON CONFLICT (user_id, quote_request_id) DO UPDATE SET retry_after = EXCLUDED.retry_after;
    RETURN false;
  END IF;

  -- The title and the town, as a priced job's alert says them (never the street), and what to do.
  v_message := '"' || btrim(v_req.title) || '" was just posted'
    || COALESCE(' in ' || NULLIF(btrim((regexp_match(v_req.location, '(?:^|,)\s*([^,]+?),\s*[A-Za-z]{2}\M'))[1]), ''), '')
    || '. Send your price.';
  INSERT INTO public.notifications (user_id, title, message, type, link)
  VALUES (p_user_id, v_title, v_message, 'job_match', v_link)
  RETURNING id INTO v_id;
  IF v_id IS NULL THEN
    RETURN false;
  END IF;
  PERFORM net.http_post(
    url := (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'supabase_url' LIMIT 1) || '/functions/v1/send-notification-email',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'service_role_key' LIMIT 1)
    ),
    body := jsonb_build_object('user_id', p_user_id, 'title', v_title, 'message', v_message, 'type', 'job_match', 'link', v_link)
  );
  RETURN true;
END;
$fn$;
REVOKE ALL ON FUNCTION public.deliver_quote_request_alert(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.deliver_quote_request_alert(uuid, uuid) TO service_role;

-- 5. The every-minute sweep sends them.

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

  -- ADDED 20261226064903 (JOBS-17): the same queue's quote requests, with the same retry rules.
  FOR r IN
    SELECT q.id, q.user_id, q.quote_request_id, q.attempts
      FROM public.parish_match_alert_queue q
     WHERE q.quote_request_id IS NOT NULL
       AND (q.retry_after IS NULL OR q.retry_after <= now())
     ORDER BY q.user_id, q.id
     LIMIT 1000
       FOR UPDATE OF q SKIP LOCKED
  LOOP
    BEGIN
      DELETE FROM public.parish_match_alert_queue WHERE id = r.id;
      IF public.deliver_quote_request_alert(r.user_id, r.quote_request_id) THEN
        v_sent := v_sent + 1;
      END IF;
    EXCEPTION
      WHEN lock_not_available OR deadlock_detected OR serialization_failure THEN
        NULL;
      WHEN OTHERS THEN
        IF r.attempts + 1 < v_max_attempts THEN
          UPDATE public.parish_match_alert_queue
             SET attempts = r.attempts + 1,
                 retry_after = now() + interval '5 minutes' * power(2, r.attempts)
           WHERE id = r.id;
        ELSE
          DELETE FROM public.parish_match_alert_queue WHERE id = r.id;
        END IF;
        -- seed-policy: a seed request is never queued (quote_request_announceable_to), so every row here is real.
        INSERT INTO public.error_logs (severity, message, tags)
        VALUES (CASE WHEN r.attempts + 1 < v_max_attempts THEN 'warning' ELSE 'error' END,
                CASE WHEN r.attempts + 1 < v_max_attempts THEN 'quote request alert failed, will retry: '
                     ELSE 'quote request alert not sent: ' END || SQLERRM,
                jsonb_build_object('source', 'quote-request-alert-queue', 'area', 'notifications',
                                   'attempt', r.attempts + 1, 'request_id', r.quote_request_id, 'user_id', r.user_id));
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

-- 6. Asking for quotes: three more choices kept, and the alert queued. The old signature goes, so a call without the
-- new fields (an app not updated yet) still finds exactly one function.
DROP FUNCTION IF EXISTS public.create_quote_request(text, text, text, date, time without time zone, numeric, text, numeric, numeric, text, integer, text, text);

CREATE OR REPLACE FUNCTION public.create_quote_request(
  p_title text,
  p_description text,
  p_category text,
  p_date_needed date,
  p_start_time time DEFAULT NULL,
  p_estimated_hours numeric DEFAULT NULL,
  p_location text DEFAULT NULL,
  p_latitude numeric DEFAULT NULL,
  p_longitude numeric DEFAULT NULL,
  p_parish text DEFAULT NULL,
  p_window_hours integer DEFAULT 48,
  p_zip_code text DEFAULT NULL,
  p_tax_kind text DEFAULT NULL,
  p_photos text[] DEFAULT '{}',
  p_credential_tier integer DEFAULT 0,
  p_require_photo_proof boolean DEFAULT true
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid;
  v_id  uuid;
  v_window integer := COALESCE(p_window_hours, 48);
  v_start  timestamptz;
  v_close  timestamptz;
  v_category public.job_category;
  v_zip text := left(regexp_replace(COALESCE(p_zip_code, ''), '\D', '', 'g'), 5);
  v_tax_kind text := NULLIF(btrim(COALESCE(p_tax_kind, '')), '');
  v_photos text[] := COALESCE(p_photos, '{}');
  v_photo text;
BEGIN
  PERFORM public.require_feature('quotes');
  v_uid := (SELECT auth.uid());
  PERFORM public.quote_require_member();
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  IF v_window NOT IN (24, 48, 72) THEN
    RAISE EXCEPTION 'invalid_window' USING ERRCODE = '22023', DETAIL = 'Pick 24 hours, 48 hours or 3 days.';
  END IF;
  IF p_date_needed IS NULL THEN
    RAISE EXCEPTION 'invalid_date' USING ERRCODE = '22023';
  END IF;
  -- Q2083 (b): the job ZIP prices the sales tax at checkout, so it is
  -- required and Louisiana's (700xx-714xx, as _shared/jobTaxAddress.ts).
  IF v_zip !~ '^(70[0-9]|71[0-4])[0-9]{2}$' THEN
    RAISE EXCEPTION 'invalid_zip' USING ERRCODE = '22023', DETAIL = 'Add the job''s Louisiana ZIP code.';
  END IF;
  IF v_tax_kind IS NOT NULL
     AND v_tax_kind <> ALL (ARRAY['item_repair', 'fabric_cleaning', 'clothes_cleaning', 'clothing_alterations']) THEN
    RAISE EXCEPTION 'invalid_tax_kind' USING ERRCODE = '22023';
  END IF;
  -- ADDED 20261226064903 (JOBS-18): only photos the poster put in their own quotes folder (the folder account deletion
  -- erases), and only the license levels a posted job knows.
  IF cardinality(v_photos) > 10 THEN
    RAISE EXCEPTION 'too_many_photos' USING ERRCODE = '22023';
  END IF;
  FOREACH v_photo IN ARRAY v_photos LOOP
    IF v_photo IS NULL
       OR v_photo !~ ('^https://[a-z0-9]+\.supabase\.co/storage/v1/object/public/job-photos/' || v_uid::text || '/quotes/[A-Za-z0-9_-]+\.jpg$') THEN
      RAISE EXCEPTION 'invalid_photo' USING ERRCODE = '22023';
    END IF;
  END LOOP;
  IF COALESCE(p_credential_tier, 0) NOT IN (0, 2, 3) THEN
    RAISE EXCEPTION 'invalid_credential_tier' USING ERRCODE = '22023';
  END IF;
  v_category := COALESCE(NULLIF(p_category, ''), 'other')::public.job_category;
  -- A category that taxes the labor itself carries no taxed-kind answer (Post
  -- a Job's form clears it for Auto Repair and Appliance Repair).
  IF public.is_job_labor_taxable(v_category, NULL) THEN
    v_tax_kind := NULL;
  END IF;
  -- The same start rule as a posted job (refuse_short_notice_job: 2 hours'
  -- notice, the listing closes at the start): the window never runs past the
  -- point where the job could still be booked.
  v_start := (p_date_needed + COALESCE(p_start_time, '23:59'::time)) AT TIME ZONE 'America/Chicago';
  v_close := LEAST(now() + make_interval(hours => v_window), v_start - interval '2 hours');
  IF v_close <= now() + interval '1 hour' THEN
    RAISE EXCEPTION 'job_start_too_soon' USING ERRCODE = '22023',
      HINT = 'Quotes need time: pick a later date, or set your own price.';
  END IF;

  -- One caller at a time: the open-request cap below is read-then-write.
  PERFORM pg_advisory_xact_lock(hashtext('create_quote_request'), hashtext(v_uid::text));
  IF (SELECT count(*) FROM public.job_quote_requests r
       WHERE r.poster_id = v_uid AND r.status = 'open'
         -- Only requests still collecting quotes count: nothing moves a lapsed
         -- request out of 'open', so counting it would lock a poster out. A lapsed
         -- request can still be answered and booked from quotes already in; the
         -- cap limits what strangers can see and quote on (sentry + lh-authz-rls
         -- review on PR #3173).
         AND r.quotes_close_at > now()) >= 5 THEN
    RAISE EXCEPTION 'too_many_open_requests' USING ERRCODE = 'P0001',
      DETAIL = 'You can ask for quotes on up to 5 jobs at a time.';
  END IF;

  INSERT INTO public.job_quote_requests (
    poster_id, title, description, category, date_needed, start_time, estimated_hours,
    location, latitude, longitude, parish, window_hours, quotes_close_at, is_seed,
    zip_code, tax_kind, photos, credential_tier, require_photo_proof)
  VALUES (
    v_uid, btrim(p_title), btrim(p_description), v_category,
    p_date_needed, p_start_time, p_estimated_hours,
    NULLIF(btrim(p_location), ''), p_latitude, p_longitude, NULLIF(btrim(p_parish), ''),
    v_window, v_close,
    EXISTS (SELECT 1 FROM public.profiles p WHERE p.user_id = v_uid AND p.is_seed),
    v_zip, v_tax_kind, v_photos, COALESCE(p_credential_tier, 0), COALESCE(p_require_photo_proof, true))
  RETURNING id INTO v_id;

  -- ADDED 20261226064903 (JOBS-17): queued for every member a priced job would be, never sent here. At most 3 requests a
  -- day per poster, this one and cancelled ones counted (under the lock above): cancelling frees a place in the 5 open at
  -- once, so without this one account could alert everybody all day, and use up the slots paid jobs' alerts need.
  IF (SELECT count(*) FROM public.job_quote_requests r
       WHERE r.poster_id = v_uid AND r.created_at > now() - interval '24 hours') > 3 THEN
    RETURN v_id;
  END IF;
  INSERT INTO public.parish_match_alert_queue (user_id, quote_request_id, notify_at)
  SELECT p.user_id, r.id, now()
    FROM public.job_quote_requests r
   CROSS JOIN public.profiles p
   WHERE r.id = v_id
     AND p.user_id IS NOT NULL
     AND public.quote_request_announceable_to(r, p.user_id)
  ON CONFLICT (user_id, quote_request_id) DO NOTHING;
  RETURN v_id;
END;
$fn$;

REVOKE ALL ON FUNCTION public.create_quote_request(text, text, text, date, time without time zone, numeric, text, numeric, numeric, text, integer, text, text, text[], integer, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_quote_request(text, text, text, date, time without time zone, numeric, text, numeric, numeric, text, integer, text, text, text[], integer, boolean) TO authenticated, service_role;

-- 7. The booked job carries them.

CREATE OR REPLACE FUNCTION public.quote_insert_job(p_req public.job_quote_requests, p_budget numeric, p_offer_to uuid)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_job uuid;
BEGIN
  -- direct_offer_expires_at: the longest the jobs INSERT column lock allows
  -- (48 h), so the quoter's offer outlives a checkout the poster finishes late
  -- (lh-money-escrow review of 96ba87037, should-fix 2). NULL when unoffered.
  -- zip_code and tax_kind (Q2083 b): the checkout prices the job's sales tax
  -- at its ZIP, from its category or tax_kind, as for a posted job.
  INSERT INTO public.jobs (customer_id, title, description, category, date_needed, start_time,
                           estimated_hours, location, latitude, longitude, parish, budget,
                           offered_to_helper_id, direct_offer_expires_at, zip_code, tax_kind,
                           photos, credential_tier, require_photo_proof)
  VALUES (p_req.poster_id, p_req.title, p_req.description, p_req.category, p_req.date_needed,
          p_req.start_time, p_req.estimated_hours, p_req.location, p_req.latitude,
          p_req.longitude, p_req.parish, p_budget, p_offer_to,
          CASE WHEN p_offer_to IS NULL THEN NULL ELSE now() + interval '48 hours' END,
          p_req.zip_code, p_req.tax_kind,
          p_req.photos, p_req.credential_tier, p_req.require_photo_proof)
  RETURNING id INTO v_job;
  RETURN v_job;
END;
$fn$;

REVOKE ALL ON FUNCTION public.quote_insert_job(public.job_quote_requests, numeric, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.quote_insert_job(public.job_quote_requests, numeric, uuid) TO service_role;

-- 8. The poster's photos leave with their account (the files go with the quotes folder).

CREATE OR REPLACE FUNCTION public.quote_request_follows_poster_deletion()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
BEGIN
  IF OLD.poster_id IS NOT NULL AND NEW.poster_id IS NULL THEN
    NEW.location := NULL;
    NEW.latitude := NULL;
    NEW.longitude := NULL;
    -- Q2083 (b): the job-site ZIP is the poster's location too (account
    -- deletion clears jobs.zip_code the same way).
    NEW.zip_code := NULL;
    NEW.photos := '{}';
    -- An agreed request that already has its job keeps its link (the job, and
    -- any money on it, follows the account-deletion flow for jobs).
    IF NEW.status = 'open' OR (NEW.status = 'agreed' AND NEW.job_id IS NULL) THEN
      NEW.status := 'cancelled';
      UPDATE public.job_quotes SET status = 'closed', updated_at = now()
       WHERE request_id = NEW.id AND status IN ('pending', 'accepted');
    END IF;
    -- The deleted poster's own counter-offer notes go.
    UPDATE public.job_quote_offers o SET note = NULL
      FROM public.job_quotes q
     WHERE q.request_id = NEW.id AND o.quote_id = q.id AND o.by_side = 'poster';
  END IF;
  RETURN NEW;
END;
$fn$;

REVOKE ALL ON FUNCTION public.quote_request_follows_poster_deletion() FROM PUBLIC, anon, authenticated;

-- 9. What a Helpr sees before pricing: the photos, and only requests they may quote on.
DROP FUNCTION IF EXISTS public.list_open_quote_requests();

CREATE OR REPLACE FUNCTION public.list_open_quote_requests()
RETURNS TABLE(
  id uuid, title text, description text, category text, date_needed date, start_time time,
  estimated_hours numeric, location text, latitude numeric, longitude numeric, parish text,
  quotes_close_at timestamptz, created_at timestamptz, my_quote_id uuid, my_quote_status text,
  photos text[], credential_tier integer
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid;
BEGIN
  PERFORM public.require_feature('quotes');
  v_uid := (SELECT auth.uid());
  PERFORM public.quote_require_member();
  RETURN QUERY
    SELECT r.id, r.title, r.description, r.category::text, r.date_needed, r.start_time,
           r.estimated_hours, public.mask_job_location(r.location),
           round(r.latitude, 2), round(r.longitude, 2), r.parish,
           r.quotes_close_at, r.created_at,
           q.id, public.quote_display_status(q.status, q.respond_until),
           r.photos, r.credential_tier
      FROM public.job_quote_requests r
      LEFT JOIN public.job_quotes q ON q.request_id = r.id AND q.quoter_id = v_uid
     WHERE r.status = 'open'
       AND r.quotes_close_at > now()
       AND r.invited_only = false
       AND r.poster_id IS NOT NULL
       AND r.poster_id <> v_uid
       AND NOT public.are_users_blocked(r.poster_id, v_uid)
       AND (NOT r.is_seed OR NOT public.seed_hidden_in_discovery())
       -- JOBS-18: "Licensed Helprs only" hides it as open_jobs_browse hides a job (one they already quoted stays).
       AND (r.credential_tier = 0 OR q.id IS NOT NULL OR COALESCE(public.get_user_credential_tier(v_uid), 0) >= r.credential_tier)
       -- Same rule as open_jobs_browse: a poster under ban review is hidden.
       AND NOT EXISTS (SELECT 1 FROM public.ban_settlement_queue b
                        WHERE b.user_id = r.poster_id AND b.review_state = 'open')
     ORDER BY r.created_at DESC
     LIMIT 200;
END;
$fn$;

REVOKE ALL ON FUNCTION public.list_open_quote_requests() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_open_quote_requests() TO authenticated, service_role;

-- 10. Sending a quote: a real day and time, and the license.
DROP FUNCTION IF EXISTS public.submit_job_quote(uuid, integer, text, text, text[]);

CREATE OR REPLACE FUNCTION public.submit_job_quote(
  p_request_id uuid,
  p_price_cents integer,
  p_note text,
  p_available_note text,
  p_photo_paths text[] DEFAULT '{}',
  p_available_date date DEFAULT NULL,
  p_available_time time without time zone DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid;
  v_req public.job_quote_requests%ROWTYPE;
  v_id  uuid;
  v_photos text[] := COALESCE(p_photo_paths, '{}');
  v_path text;
  v_today date := (now() AT TIME ZONE 'America/Chicago')::date;
  v_time time;
  v_when text := btrim(p_available_note);
BEGIN
  PERFORM public.require_feature('quotes');
  v_uid := (SELECT auth.uid());
  PERFORM public.quote_require_member();
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  FOREACH v_path IN ARRAY v_photos LOOP
    -- Only the quoter's own quotes folder: account deletion erases exactly
    -- job-photos/<uid>/quotes/ (purgeBuckets.ts IDENTITY_SUBFOLDERS), so a
    -- path anywhere else would outlive the purge (lh-silent-failure review).
    IF v_path IS NULL OR v_path NOT LIKE v_uid::text || '/quotes/%' OR v_path LIKE '%..%' THEN
      RAISE EXCEPTION 'invalid_photo' USING ERRCODE = '22023';
    END IF;
  END LOOP;

  -- Per-quoter serialization: the daily cap below is read-then-write.
  PERFORM pg_advisory_xact_lock(hashtext('submit_job_quote'), hashtext(v_uid::text));
  IF (SELECT count(*) FROM public.job_quotes q
       WHERE q.quoter_id = v_uid AND q.created_at > now() - interval '24 hours') >= 20 THEN
    RAISE EXCEPTION 'rate_limited' USING ERRCODE = '54000';
  END IF;

  -- FOR SHARE composes with the poster's FOR UPDATE in accept / switch /
  -- cancel: a quote cannot land on a request being closed in the same instant.
  SELECT * INTO v_req FROM public.job_quote_requests WHERE id = p_request_id FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'unknown_request' USING ERRCODE = 'PT404';
  END IF;
  IF v_req.poster_id IS NULL OR v_req.poster_id = v_uid THEN
    RAISE EXCEPTION 'cannot_quote_own_request' USING ERRCODE = '42501';
  END IF;
  IF v_req.status <> 'open' OR v_req.quotes_close_at <= now() OR v_req.invited_only THEN
    RAISE EXCEPTION 'quotes_closed' USING ERRCODE = '55000';
  END IF;
  IF public.are_users_blocked(v_req.poster_id, v_uid) THEN
    RAISE EXCEPTION 'unknown_request' USING ERRCODE = 'PT404';
  END IF;
  -- ADDED 20261226064903 (JOBS-18).
  IF v_req.credential_tier > 0 AND COALESCE(public.get_user_credential_tier(v_uid), 0) < v_req.credential_tier THEN
    RAISE EXCEPTION 'license_required' USING ERRCODE = '42501';
  END IF;
  -- ADDED 20261226064903 (JOBS-19): another day or time is a date the poster can agree to and the booking uses, checked
  -- as an applicant's suggestion is (apply_to_job_with_time). The words the poster reads are written here from it.
  IF p_available_date IS NULL AND p_available_time IS NOT NULL THEN
    RAISE EXCEPTION 'suggestion_date_invalid' USING ERRCODE = '22023';
  END IF;
  IF p_available_date IS NOT NULL THEN
    IF p_available_date < v_today OR p_available_date > v_today + 90 THEN
      RAISE EXCEPTION 'suggestion_date_invalid' USING ERRCODE = '22023';
    END IF;
    v_time := COALESCE(p_available_time, v_req.start_time);
    IF ((p_available_date + COALESCE(v_time, '23:59'::time)) AT TIME ZONE 'America/Chicago') < now() + interval '2 hours' THEN
      RAISE EXCEPTION 'suggestion_too_soon' USING ERRCODE = '22023';
    END IF;
    IF p_available_date = v_req.date_needed AND v_time IS NOT DISTINCT FROM v_req.start_time THEN
      RAISE EXCEPTION 'suggestion_same_as_job' USING ERRCODE = '22023';
    END IF;
    v_when := to_char(p_available_date, 'FMDy, FMMon FMDD') || COALESCE(' at ' || to_char(v_time, 'FMHH12:MI AM'), '');
  END IF;
  IF EXISTS (SELECT 1 FROM public.job_quotes q WHERE q.request_id = p_request_id AND q.quoter_id = v_uid) THEN
    RAISE EXCEPTION 'already_quoted' USING ERRCODE = '23505';
  END IF;

  INSERT INTO public.job_quotes (request_id, quoter_id, price_cents, note, available_note,
                                 photo_paths, last_offer_side, respond_until, available_date, available_start_time)
  VALUES (p_request_id, v_uid, p_price_cents, btrim(p_note), v_when,
          v_photos, 'quoter', now() + interval '48 hours', p_available_date, p_available_time)
  RETURNING id INTO v_id;
  INSERT INTO public.job_quote_offers (quote_id, by_side, price_cents, note)
  VALUES (v_id, 'quoter', p_price_cents, btrim(p_note));

  -- Q10 (owner, 2026-10-17): push AND email for each new quote.
  PERFORM public.quote_notify_to(v_req.poster_id, 'New quote',
    'You got a quote of $' || (p_price_cents / 100) || ' for "' || v_req.title || '".', v_uid, true,
    v_req.id, NULL, false);
  RETURN v_id;
END;
$fn$;

REVOKE ALL ON FUNCTION public.submit_job_quote(uuid, integer, text, text, text[], date, time without time zone) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.submit_job_quote(uuid, integer, text, text, text[], date, time without time zone) TO authenticated, service_role;

-- 11. Accepting a quote agrees to its time, and the request (so the booking, its notices and the start rules) follows.

CREATE OR REPLACE FUNCTION public.respond_to_job_quote(
  p_quote_id uuid,
  p_action text,
  p_price_cents integer DEFAULT NULL,
  p_note text DEFAULT NULL
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid    uuid;
  v_req_id uuid;
  v_req    public.job_quote_requests%ROWTYPE;
  v_q      public.job_quotes%ROWTYPE;
  v_side   text;
  v_other  uuid;
BEGIN
  PERFORM public.require_feature('quotes');
  v_uid := (SELECT auth.uid());
  PERFORM public.quote_require_member();
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  IF p_action IS NULL OR p_action NOT IN ('accept', 'decline', 'counter') THEN
    RAISE EXCEPTION 'invalid_action' USING ERRCODE = '22023';
  END IF;

  SELECT q.request_id INTO v_req_id FROM public.job_quotes q WHERE q.id = p_quote_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'unknown_quote' USING ERRCODE = 'PT404';
  END IF;
  SELECT * INTO v_req FROM public.job_quote_requests WHERE id = v_req_id FOR UPDATE;
  SELECT * INTO v_q FROM public.job_quotes WHERE id = p_quote_id FOR UPDATE;

  IF v_uid = v_req.poster_id THEN
    v_side := 'poster'; v_other := v_q.quoter_id;
  ELSIF v_uid = v_q.quoter_id THEN
    v_side := 'quoter'; v_other := v_req.poster_id;
  ELSE
    -- Q5: a stranger learns nothing, not even that the quote exists.
    RAISE EXCEPTION 'unknown_quote' USING ERRCODE = 'PT404';
  END IF;
  IF v_other IS NULL THEN
    RAISE EXCEPTION 'quote_unavailable' USING ERRCODE = '55000';
  END IF;
  -- Q345: no hire across a block, either direction, on every action (an
  -- accept here is the hire). Same code and errcode as accept_application.
  IF public.are_users_blocked(v_req.poster_id, v_q.quoter_id) THEN
    RAISE EXCEPTION 'applicant_blocked' USING ERRCODE = '42501';
  END IF;
  IF v_req.status <> 'open' OR v_q.status <> 'pending' THEN
    RAISE EXCEPTION 'quote_closed' USING ERRCODE = '55000';
  END IF;
  IF v_q.respond_until <= now() THEN
    RAISE EXCEPTION 'quote_expired' USING ERRCODE = '55000';
  END IF;
  -- Past the posted-job start rule (2 hours' notice) the agreed job could never
  -- be booked, so nothing may be agreed or countered any more (decline still may).
  IF p_action <> 'decline' AND ((COALESCE(v_q.available_date, v_req.date_needed) + COALESCE(v_q.available_start_time, v_req.start_time, '23:59'::time)) AT TIME ZONE 'America/Chicago')
       - interval '2 hours' <= now() THEN
    RAISE EXCEPTION 'job_start_too_soon' USING ERRCODE = '22023',
      HINT = 'This job starts too soon to agree a price now.';
  END IF;
  IF v_q.last_offer_side = v_side THEN
    RAISE EXCEPTION 'not_your_turn' USING ERRCODE = '55000',
      DETAIL = 'Waiting for the other side to answer your last offer.';
  END IF;

  IF p_action = 'decline' THEN
    UPDATE public.job_quotes SET status = 'declined', updated_at = now() WHERE id = p_quote_id;
    PERFORM public.quote_notify_to(v_other, 'Quote declined',
      'Your offer on "' || v_req.title || '" was declined.', v_uid, false, v_req.id, NULL, false);
    RETURN 'declined';
  END IF;

  IF p_action = 'counter' THEN
    IF p_price_cents IS NULL THEN
      RAISE EXCEPTION 'price_required' USING ERRCODE = '22023';
    END IF;
    UPDATE public.job_quotes
       SET price_cents = p_price_cents, last_offer_side = v_side,
           respond_until = now() + interval '48 hours', offer_count = offer_count + 1,
           updated_at = now()
     WHERE id = p_quote_id;
    INSERT INTO public.job_quote_offers (quote_id, by_side, price_cents, note)
    VALUES (p_quote_id, v_side, p_price_cents, NULLIF(btrim(p_note), ''));
    -- Q10 (owner, 2026-10-17): push AND email for each counter, to whichever
    -- side it is now waiting on (the poster, or the quoter).
    PERFORM public.quote_notify_to(v_other, 'New counter-offer',
      'You got a counter-offer of $' || (p_price_cents / 100) || ' on "' || v_req.title || '".', v_uid, true,
      v_req.id, NULL, false);
    RETURN 'countered';
  END IF;

  -- accept: this quote wins at the price on the table; every other quote on the
  -- request closes. The request row is locked FOR UPDATE above, so two accepts
  -- (or an accept racing a switch / cancel) serialize and the second sees
  -- status <> 'open'. job_quotes_one_accepted is the backstop.
  UPDATE public.job_quotes SET status = 'accepted', updated_at = now() WHERE id = p_quote_id;
  UPDATE public.job_quotes SET status = 'closed', updated_at = now()
   WHERE request_id = v_req.id AND id <> p_quote_id AND status = 'pending';
  -- CHANGED 20261226064903 (JOBS-19): at the day and time the Helpr named, when they named one.
  UPDATE public.job_quote_requests
     SET status = 'agreed', updated_at = now(),
         date_needed = COALESCE(v_q.available_date, date_needed),
         start_time = COALESCE(v_q.available_start_time, start_time)
   WHERE id = v_req.id;
  PERFORM public.quote_notify_to(v_other, 'Quote accepted',
    CASE WHEN v_side = 'poster'
         THEN 'Your quote of $' || (v_q.price_cents / 100) || ' for "' || v_req.title || '" was accepted. It is booked once the poster pays.'
         ELSE 'Your offer of $' || (v_q.price_cents / 100) || ' for "' || v_req.title || '" was accepted. Pay to book it.' END,
    v_uid, false, v_req.id, NULL, false);
  RETURN 'accepted';
END;
$fn$;

REVOKE ALL ON FUNCTION public.respond_to_job_quote(uuid, text, integer, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.respond_to_job_quote(uuid, text, integer, text) TO authenticated, service_role;

-- 12. The Helpr's own quote says the time.
DROP FUNCTION IF EXISTS public.get_my_job_quotes();

CREATE OR REPLACE FUNCTION public.get_my_job_quotes()
 RETURNS TABLE(id uuid, request_id uuid, title text, parish text, date_needed date, price_cents integer, note text, available_note text, last_offer_side text, respond_until timestamp with time zone, status text, job_id uuid, offers jsonb, created_at timestamp with time zone, job_payment text, start_time time without time zone, available_date date)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_uid uuid;
BEGIN
  PERFORM public.require_feature('quotes');
  v_uid := (SELECT auth.uid());
  PERFORM public.quote_require_member();
  RETURN QUERY
    SELECT q.id, q.request_id, r.title, r.parish, r.date_needed, q.price_cents, q.note,
           q.available_note, q.last_offer_side, q.respond_until,
           public.quote_display_status(q.status, q.respond_until),
           CASE WHEN q.status = 'accepted' THEN r.job_id ELSE NULL END,
           COALESCE((SELECT jsonb_agg(jsonb_build_object('by', o.by_side, 'price_cents', o.price_cents,
                                                         'note', o.note, 'at', o.created_at)
                                      ORDER BY o.created_at)
                       FROM public.job_quote_offers o WHERE o.quote_id = q.id), '[]'::jsonb),
           q.created_at,
           CASE
             WHEN q.status <> 'accepted' OR r.job_id IS NULL THEN NULL
             WHEN public.job_payment_is_funded(j.payment_status) THEN 'paid'
             WHEN j.status::text = 'cancelled' THEN 'closed'
             WHEN j.payment_status = 'unpaid' AND j.stripe_payment_intent_id IS NOT NULL THEN 'bank_pending'
             WHEN j.payment_status IN ('unpaid', 'abandoned', 'failed') THEN 'unpaid'
             ELSE 'closed'
           END,
           r.start_time, q.available_date
      FROM public.job_quotes q
      JOIN public.job_quote_requests r ON r.id = q.request_id
      LEFT JOIN public.jobs j ON j.id = r.job_id
     WHERE q.quoter_id = v_uid
     ORDER BY q.updated_at DESC
     LIMIT 100;
END;
$function$;

REVOKE ALL ON FUNCTION public.get_my_job_quotes() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_job_quotes() TO authenticated, service_role;

-- 13. The poster's side says the exact day and time a quote books.
DROP FUNCTION IF EXISTS public.get_quotes_for_request(uuid);

CREATE OR REPLACE FUNCTION public.get_quotes_for_request(p_request_id uuid)
 RETURNS TABLE(id uuid, quoter_id uuid, quoter_name text, quoter_avatar_url text, price_cents integer, note text, available_note text, photo_paths text[], last_offer_side text, respond_until timestamp with time zone, status text, offers jsonb, created_at timestamp with time zone, available_date date, available_start_time time without time zone)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_uid uuid;
BEGIN
  PERFORM public.require_feature('quotes');
  v_uid := (SELECT auth.uid());
  PERFORM public.quote_require_member();
  IF NOT EXISTS (SELECT 1 FROM public.job_quote_requests r WHERE r.id = p_request_id AND r.poster_id = v_uid) THEN
    RAISE EXCEPTION 'unknown_request' USING ERRCODE = 'PT404';
  END IF;
  RETURN QUERY
    SELECT q.id, q.quoter_id, public.display_name_for_viewer(p.full_name, q.quoter_id)::text, p.avatar_url::text, q.price_cents,
           q.note, q.available_note, q.photo_paths, q.last_offer_side, q.respond_until,
           public.quote_display_status(q.status, q.respond_until),
           COALESCE((SELECT jsonb_agg(jsonb_build_object('by', o.by_side, 'price_cents', o.price_cents,
                                                         'note', o.note, 'at', o.created_at)
                                      ORDER BY o.created_at)
                       FROM public.job_quote_offers o WHERE o.quote_id = q.id), '[]'::jsonb),
           q.created_at, q.available_date, q.available_start_time
      FROM public.job_quotes q
      LEFT JOIN public.profiles p ON p.user_id = q.quoter_id
     WHERE q.request_id = p_request_id
       AND q.quoter_id IS NOT NULL
       AND NOT public.are_users_blocked(v_uid, q.quoter_id)
     ORDER BY q.price_cents, q.created_at;
END;
$function$;

REVOKE ALL ON FUNCTION public.get_quotes_for_request(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_quotes_for_request(uuid) TO authenticated, service_role;

DROP FUNCTION IF EXISTS public.get_my_quote_requests();

CREATE OR REPLACE FUNCTION public.get_my_quote_requests()
RETURNS TABLE(
  id uuid, title text, category text, date_needed date, parish text, window_hours integer,
  quotes_close_at timestamptz, status text, job_id uuid, quote_count bigint, created_at timestamptz,
  start_time time
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid;
BEGIN
  PERFORM public.require_feature('quotes');
  v_uid := (SELECT auth.uid());
  PERFORM public.quote_require_member();
  RETURN QUERY
    SELECT r.id, r.title, r.category::text, r.date_needed, r.parish, r.window_hours,
           r.quotes_close_at, r.status, r.job_id,
           (SELECT count(*) FROM public.job_quotes q WHERE q.request_id = r.id AND q.quoter_id IS NOT NULL),
           r.created_at, r.start_time
      FROM public.job_quote_requests r
     WHERE r.poster_id = v_uid
     ORDER BY r.created_at DESC
     LIMIT 100;
END;
$fn$;

REVOKE ALL ON FUNCTION public.get_my_quote_requests() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_quote_requests() TO authenticated, service_role;

-- 14. The reminder and the closing notice judge a quote by its own day.

CREATE OR REPLACE FUNCTION public.sweep_quote_alerts()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  r          record;
  v_count    bigint;
  v_live     bigint;
  v_open     bigint;
  v_reminded integer := 0;
  v_closed   integer := 0;
BEGIN
  -- Reminders: a pending offer whose 48 h ends within 4 hours, to the side it
  -- waits on (the side that did NOT make the last offer), once per window.
  FOR r IN
    UPDATE public.job_quotes q
       SET reminder_sent_for = q.respond_until
      FROM public.job_quote_requests req
     WHERE req.id = q.request_id
       AND q.status = 'pending'
       AND req.status = 'open'
       AND q.quoter_id IS NOT NULL
       AND req.poster_id IS NOT NULL
       AND q.respond_until > now()
       AND q.respond_until <= now() + interval '4 hours'
       AND q.reminder_sent_for IS DISTINCT FROM q.respond_until
       -- Past the 2-hour start rule nothing can be agreed any more (respond_to_job_quote): the quote's own day and time
       -- when it offers one (JOBS-19), else the request's.
       AND ((COALESCE(q.available_date, req.date_needed) + COALESCE(q.available_start_time, req.start_time, '23:59'::time)) AT TIME ZONE 'America/Chicago')
             - interval '2 hours' > now()
       AND public.feature_enabled_for_user('quotes',
             CASE WHEN q.last_offer_side = 'quoter' THEN req.poster_id ELSE q.quoter_id END)
    RETURNING q.id, q.price_cents, q.last_offer_side, req.title, req.poster_id, q.quoter_id, req.id AS request_id
  LOOP
    -- One row that cannot be sent never holds back the rest (lh-silent-failure
    -- review of 28a5ed3d7, S3): its claim is released so the next run retries
    -- it, and the failure is filed where ops reads it.
    BEGIN
    IF r.last_offer_side = 'quoter' THEN
      PERFORM public.quote_notify_to(r.poster_id, 'A quote is waiting on you',
        'The $' || (r.price_cents / 100) || ' quote for "' || r.title
          || '" ends in a few hours. Accept, counter or decline it before then.',
        r.quoter_id, true, r.request_id, NULL, false, 'quote_reminder');
    ELSE
      PERFORM public.quote_notify_to(r.quoter_id, 'A counter-offer is waiting on you',
        'The $' || (r.price_cents / 100) || ' counter-offer on "' || r.title
          || '" ends in a few hours. Accept, counter or decline it before then.',
        r.poster_id, true, r.request_id, NULL, false, 'quote_reminder');
    END IF;
    v_reminded := v_reminded + 1;
    EXCEPTION WHEN OTHERS THEN
      UPDATE public.job_quotes SET reminder_sent_for = NULL WHERE id = r.id;
      PERFORM public.log_cron_defect('sweep_quote_alerts', r.id::text, SQLERRM,
        jsonb_build_object('phase', 'reminder', 'quote_id', r.id));
    END;
  END LOOP;

  -- The window closed: tell the poster how many quotes came in, and how many
  -- of them the poster can answer right now: pending, its 48 h not run out, a
  -- quoter still on it, and the poster's turn (the quoter made the last offer),
  -- the same rules respond_to_job_quote enforces (lh-silent-failure review of
  -- the Q2120 branch, #1), and its own day still 2 hours away. Past the
  -- request's 2-hour start rule the poster can't post it at a price any more, and
  -- a quote for the request's own time is dead; one for a later day is not
  -- (JOBS-19), so "too soon" is said only when no quote can be agreed. Only windows closed in the last day,
  -- so a switch turned on later never sends old news.
  FOR r IN
    UPDATE public.job_quote_requests req
       SET close_notice_sent_at = now()
     WHERE req.status = 'open'
       AND req.poster_id IS NOT NULL
       AND req.close_notice_sent_at IS NULL
       AND req.quotes_close_at <= now()
       AND req.quotes_close_at > now() - interval '1 day'
       AND public.feature_enabled_for_user('quotes', req.poster_id)
    RETURNING req.id, req.title, req.poster_id, req.date_needed, req.start_time,
              ((req.date_needed + COALESCE(req.start_time, '23:59'::time)) AT TIME ZONE 'America/Chicago')
                - interval '2 hours' <= now() AS too_late
  LOOP
    BEGIN
    SELECT count(*),
           count(*) FILTER (WHERE q.status = 'pending' AND q.respond_until > now()
                              AND q.quoter_id IS NOT NULL AND q.last_offer_side = 'quoter'
                              AND ((COALESCE(q.available_date, r.date_needed) + COALESCE(q.available_start_time, r.start_time, '23:59'::time)) AT TIME ZONE 'America/Chicago')
                                    - interval '2 hours' > now()),
           count(*) FILTER (WHERE q.status = 'pending' AND q.respond_until > now() AND q.quoter_id IS NOT NULL
                              AND ((COALESCE(q.available_date, r.date_needed) + COALESCE(q.available_start_time, r.start_time, '23:59'::time)) AT TIME ZONE 'America/Chicago')
                                    - interval '2 hours' > now())
      INTO v_count, v_live, v_open
      FROM public.job_quotes q WHERE q.request_id = r.id;
    PERFORM public.quote_notify_to(r.poster_id, 'Quotes are closed',
      CASE WHEN r.too_late AND v_count = 0
           THEN 'No quotes came in for "' || r.title || '".'
           WHEN r.too_late AND v_live > 0
           THEN CASE WHEN v_count = 1 THEN '1 quote came in for "' || r.title || '", and it can still be booked. Accept it or counter it.'
                     WHEN v_live = 1 THEN v_count || ' quotes came in for "' || r.title || '", and 1 can still be booked. Accept it or counter it.'
                     ELSE v_count || ' quotes came in for "' || r.title || '", and ' || v_live || ' can still be booked. Pick one or counter.' END
           WHEN r.too_late AND v_open > 0
           THEN CASE WHEN v_count = 1 THEN '1 quote' ELSE v_count || ' quotes' END
                || ' came in for "' || r.title || '". A Helpr still has your counter-offer to answer.'
           WHEN r.too_late
           THEN CASE WHEN v_count = 1 THEN '1 quote' ELSE v_count || ' quotes' END
                || ' came in for "' || r.title || '", but the job starts too soon to agree on one now.'
           WHEN v_count = 0
           THEN 'No quotes came in for "' || r.title || '". You can set your own price and post it.'
           WHEN v_live = 0
           THEN CASE WHEN v_count = 1 THEN '1 quote' ELSE v_count || ' quotes' END
                || ' came in for "' || r.title || '", and none is waiting on you. You can set your own price and post it.'
           WHEN v_count = 1
           THEN '1 quote came in for "' || r.title || '". Accept it, counter it, or set your own price.'
           WHEN v_live = v_count
           THEN v_count || ' quotes came in for "' || r.title || '". Pick one, counter, or set your own price.'
           WHEN v_live = 1
           THEN v_count || ' quotes came in for "' || r.title || '", and 1 is waiting on you. Accept it, counter it, or set your own price.'
           ELSE v_count || ' quotes came in for "' || r.title || '", and ' || v_live
                || ' are waiting on you. Pick one, counter, or set your own price.' END,
      r.poster_id, true, r.id, NULL, false, 'quote_reminder');
    v_closed := v_closed + 1;
    EXCEPTION WHEN OTHERS THEN
      UPDATE public.job_quote_requests SET close_notice_sent_at = NULL WHERE id = r.id;
      PERFORM public.log_cron_defect('sweep_quote_alerts', r.id::text, SQLERRM,
        jsonb_build_object('phase', 'close_notice', 'request_id', r.id));
    END;
  END LOOP;

  RETURN jsonb_build_object('reminders', v_reminded, 'closed_notices', v_closed);
END;
$fn$;

REVOKE ALL ON FUNCTION public.sweep_quote_alerts() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sweep_quote_alerts() TO service_role;
