-- A new-job alert never shows a street address (audit 2026-12-28, review N1).
--
-- deliver_parish_match_alert and deliver_quote_request_alert took the town to be whatever stood before the FIRST two
-- letters after a comma. In "12 Main St, St. Martinville, LA 70582" those letters are "St", in "12 Main St, La Place, LA"
-- they are "La", and in "955 Lee Dr, Rm 3, Baton Rouge, LA" they are "Rm": every member's notice, push and email then
-- said the job was in "12 Main St". The parts of an address are now read in one place only:
--
--   job_place_label(address, parish): the town of mask_job_location (the masking Browse uses). Anything in it that could
--   still be a street, a house number or a unit is refused, and the parish is said instead; with neither, no place.
--
-- declutter_order_buyer_town took the first part of the buyer's own place, whatever it was; it reads the same function.
--
-- Bodies: the newest definitions (20261027155507, 20261226064903, 20261212054844; also the newest in the two trains
-- waiting on 12-28), with only the place changed. Replay-safe: CREATE OR REPLACE, grants restated.
-- Proof: src/test/pglite/alertsNeverShowTheStreet.pglite.mjs. Guard: src/test/townComesFromOnePlace.test.ts.

CREATE OR REPLACE FUNCTION public.job_place_label(p_location text, p_parish text DEFAULT NULL::text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public'
AS $fn$
  WITH parts AS (
    -- The masked address without its ZIP and state: "St. Martinville, LA" -> "St. Martinville", "Baton Rouge LA" -> "Baton Rouge".
    SELECT btrim(regexp_replace(regexp_replace(btrim(s.part), '\s*\d{5}(-\d{4})?$', ''), '\s+(la|louisiana)\.?$', '', 'i')) AS part, s.ord
      FROM regexp_split_to_table(public.mask_job_location(NULLIF(btrim(p_location), '')), ',') WITH ORDINALITY AS s(part, ord)
  ), town AS (
    SELECT part FROM parts
     WHERE part <> '' AND part !~* '^([a-z]{2}\.?|louisiana|usa|united states)$'
     ORDER BY ord DESC LIMIT 1
  )
  SELECT COALESCE(
    (SELECT part FROM town
      WHERE part !~ '[0-9#]' AND length(part) <= 40
        AND part !~* '\m(apt|apartment|unit|ste|suite|rm|room|fl|floor|bldg|building|lot|trlr|trailer|p\.?\s*o\.?\s*box)\M'
        AND part !~* '\S\s+(st|street|rd|road|dr|drive|ave|avenue|ln|lane|blvd|boulevard|hwy|highway|ct|court|cir|circle|pkwy|parkway|loop|trl|trail|ter|terrace|cv|cove|way|alley|aly|pl|sq|square|xing|crossing|row)\M'),
    (SELECT CASE WHEN x.p ~* '\sparish$' THEN x.p ELSE x.p || ' Parish' END
       FROM (SELECT btrim(p_parish) AS p) x WHERE x.p <> '' AND x.p !~ '[0-9,]' AND length(x.p) <= 40));
$fn$;
REVOKE ALL ON FUNCTION public.job_place_label(text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.job_place_label(text, text) TO service_role;

CREATE OR REPLACE FUNCTION public.deliver_parish_match_alert(p_user_id uuid, p_job_id uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_job public.jobs%ROWTYPE;
  v_title TEXT := 'New job posted';
  v_message TEXT;
  v_link TEXT;
  v_ledger uuid;
  v_notified uuid;
  v_recent integer;
  v_oldest timestamptz;
BEGIN
  -- FOR SHARE NOWAIT: the job cannot be hired, cancelled or unfunded between
  -- this check and the send, and the sweep never waits on the funding write.
  SELECT * INTO v_job FROM public.jobs WHERE id = p_job_id FOR SHARE NOWAIT;
  IF NOT FOUND THEN
    RETURN false;
  END IF;

  -- Still what open_jobs_browse shows this user (any parish, 2026-10-09).
  IF NOT public.job_announceable_to(v_job, p_user_id) THEN
    RETURN false;
  END IF;

  -- V-008: never before the job is in this user's feed.
  IF public.early_access_visible_at(p_user_id, v_job.created_at) > now() THEN
    RETURN false;
  END IF;

  -- The recipient: verified, active, opted in. Q1585 (owner, 2026-10-12):
  -- there is no daily-list choice for job matches any more, so digest mode no
  -- longer stands a member down; every member is told about every new job
  -- unless they turn Job Matches off.
  PERFORM 1
     FROM public.profiles p
     LEFT JOIN public.notification_preferences np ON np.user_id = p.user_id
    WHERE p.user_id = p_user_id
      AND p.email_verified
      AND COALESCE(p.ban_status, 'active') = 'active'
      AND COALESCE(np.job_matches, true) IS TRUE;
  IF NOT FOUND THEN
    RETURN false;
  END IF;

  -- Q392: a block either way stops the send.
  IF EXISTS (
    SELECT 1 FROM public.user_blocks b
     WHERE (b.blocker_id = v_job.customer_id AND b.blocked_id = p_user_id)
        OR (b.blocker_id = p_user_id AND b.blocked_id = v_job.customer_id)
  ) THEN
    RETURN false;
  END IF;

  -- Q392 (MQ29, never twice): the ledger decides, whichever source wrote it.
  -- Q723: except a row an error dropped; nothing was delivered, so it retries.
  IF EXISTS (
    SELECT 1 FROM public.job_match_queue l
     WHERE l.user_id = p_user_id AND l.job_id = p_job_id
       AND NOT (l.status = 'dropped' AND COALESCE(l.drop_reason, '') LIKE 'error:%')
  ) THEN
    RETURN false;
  END IF;

  -- N-007 at send time: once per (job, Helpr) (a saved-search alert for the
  -- same job counts).
  IF EXISTS (
       SELECT 1 FROM public.notifications n
        WHERE n.user_id = p_user_id AND n.job_id = p_job_id AND n.type = 'job_match'
     )
  THEN
    RETURN false;
  END IF;

  -- N-007: at most 10 job matches per Helpr per hour. Q1585 (a): past the cap
  -- the alert WAITS, it is never dropped. The sweep deleted this row before
  -- calling here, so it is queued again, due when the oldest of the last
  -- hour's alerts ages out of the window (a slot opens then). No ledger slot
  -- has been claimed yet, so the later send is a normal one.
  SELECT count(*), min(n.created_at)
    INTO v_recent, v_oldest
    FROM public.notifications n
   WHERE n.user_id = p_user_id AND n.type = 'job_match'
     AND n.created_at > now() - interval '1 hour';
  IF v_recent >= 10 THEN  -- N-007 hourly cap
    INSERT INTO public.parish_match_alert_queue (user_id, job_id, notify_at, retry_after)
    VALUES (p_user_id, p_job_id, public.early_access_visible_at(p_user_id, v_job.created_at),
            GREATEST(v_oldest + interval '1 hour', now() + interval '1 minute'))
    ON CONFLICT (user_id, job_id) DO UPDATE
       SET retry_after = EXCLUDED.retry_after;  -- Q1585 re-queued over the cap
    RETURN false;
  END IF;

  -- Owner 2026-10-27: the title the poster typed and the town, never the
  -- category: '"Mow and Weed Eat" was just posted in New Iberia.' The town
  -- comes from job_place_label, never from the address here; it says the parish
  -- when the address names no town, and nothing when neither is known.
  v_message := '"' || btrim(v_job.title) || '" was just posted'
    || COALESCE(' in ' || public.job_place_label(v_job.location, v_job.parish), '')
    || '.';
  v_link := '/home?job=' || v_job.id::text;

  -- Claim the (user, job) ledger slot first. A concurrent claim from either
  -- source wins the unique constraint and this send stands down. Q723: a row
  -- an error dropped is reclaimed; any other row still wins.
  INSERT INTO public.job_match_queue
    (user_id, job_id, source, notify_at, title, message, link, send_email, status, settled_at)
  VALUES
    (p_user_id, v_job.id, 'parish', public.early_access_visible_at(p_user_id, v_job.created_at),
     v_title, v_message, v_link, true, 'sent', now())
  ON CONFLICT (user_id, job_id) DO UPDATE
     SET source = 'parish', notify_at = EXCLUDED.notify_at, title = EXCLUDED.title,
         message = EXCLUDED.message, link = EXCLUDED.link, send_email = true,
         status = 'sent', drop_reason = NULL, settled_at = now(), attempts = 0, retry_after = NULL
   WHERE public.job_match_queue.status = 'dropped'
     AND public.job_match_queue.drop_reason LIKE 'error:%'
  RETURNING id INTO v_ledger;
  IF v_ledger IS NULL THEN
    RETURN false;
  END IF;

  INSERT INTO public.notifications (user_id, title, message, type, link, job_id)
  VALUES (p_user_id, v_title, v_message, 'job_match', v_link, v_job.id)
  RETURNING id INTO v_notified;

  -- trg_notifications_seed_boundary can suppress the row (a seed job, a real
  -- recipient): nothing was delivered, so the ledger says dropped, not sent,
  -- and no email goes out.
  IF v_notified IS NULL THEN
    UPDATE public.job_match_queue
       SET status = 'dropped', drop_reason = 'suppressed by the seed boundary', settled_at = now()
     WHERE id = v_ledger;
    RETURN false;
  END IF;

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
      'link', v_link,
      'job_id', v_job.id
    )
  );

  RETURN true;
END;
$function$;
REVOKE ALL ON FUNCTION public.deliver_parish_match_alert(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.deliver_parish_match_alert(uuid, uuid) TO service_role;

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
    || COALESCE(' in ' || public.job_place_label(v_req.location, v_req.parish), '')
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

CREATE OR REPLACE FUNCTION public.declutter_order_buyer_town(p_order_id uuid)
RETURNS text
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_buyer uuid;
  v_seller uuid;
  v_paid timestamptz;
  v_status text;
  v_town text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  IF p_order_id IS NULL THEN
    RETURN NULL;
  END IF;
  SELECT o.buyer_id, o.seller_id, o.paid_at, o.status INTO v_buyer, v_seller, v_paid, v_status
    FROM public.declutter_orders o WHERE o.id = p_order_id;
  IF NOT FOUND OR v_seller IS DISTINCT FROM v_uid OR v_buyer IS NULL OR v_paid IS NULL
     OR v_status IS NULL OR v_status NOT IN ('paid', 'handed_over') THEN
    RETURN NULL;
  END IF;
  IF EXISTS (SELECT 1 FROM public.declutter_refunds r WHERE r.order_id = p_order_id AND r.status IS DISTINCT FROM 'failed')
     OR EXISTS (SELECT 1 FROM public.declutter_hand_refunds h WHERE h.order_id = p_order_id AND h.failed_at IS NULL) THEN
    RETURN NULL;
  END IF;
  IF public.declutter_names_hidden(v_uid, v_buyer) THEN
    RETURN NULL;
  END IF;
  SELECT public.job_place_label(p.location, NULL) INTO v_town FROM public.profiles p WHERE p.user_id = v_buyer;
  IF v_town IS NULL OR v_town ~ '[0-9]' OR length(v_town) > 40 THEN
    RETURN NULL;
  END IF;
  RETURN v_town;
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_order_buyer_town(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_order_buyer_town(uuid) TO authenticated, service_role;
