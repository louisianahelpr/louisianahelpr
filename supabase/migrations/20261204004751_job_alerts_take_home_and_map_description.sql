-- Jobs Browse, map and job alerts (fix queue 12-03, Q4-35).
--
-- JOB-011 / FTU-0363: the daily "New jobs in <parish>" notice linked to '/home'. Since Q2205 that is the Home
-- dashboard, and feedLinkTarget forwards only links that carry feed params, so "Tap to browse" opened Home. It links
-- to '/jobs?tab=browse' now.
--
-- JOB-010 / FTU-0210: job alerts printed the posted price ("$80.00", or "$80 to $150" in the daily list) while every
-- Browse card shows the Helpr's take-home ($71). Owner 2026-10-25: a Helpr sees one figure, their take-home, never the
-- job price. The amount comes out of both, which matches the owner's 2026-10-27 parish alert (title and town, no
-- price). The saved-search alert also quoted a name that already had quotes ('"“lawn” in Jobs"'); it follows the
-- Declutter rule now (quote only a name with no quotes that does not end in " in Jobs").
--
-- JOB-007: the map searched titles only, because get_open_jobs_for_map returned no description, so a job found by its
-- description was listed with no pin. The RPC returns the description now, masked for a signed-out caller with
-- mask_guest_contact as get_ranked_open_jobs does. Adding a column changes RETURNS TABLE, so the function is dropped
-- and created, and its grants restated.
--
-- RESTATED FROM THE NEWEST CREATE, verbatim except the lines marked JOB-007 / JOB-010 / JOB-011 / FTU-0210:
--   get_open_jobs_for_map()            from 20261115063613_ranked_jobs_hide_blocked_keep_guest_mask.sql
--   sweep_daily_job_digest()           from 20261012042612_job_match_emails_followups.sql
--   deliver_saved_search_alert(...)    from 20261027185146_card_hold_at_post.sql
-- Proof: src/test/pglite/q435JobAlertsAndMap.pglite.mjs (3x). Guard: src/test/fixQueue1203/q4-35.test.tsx.

DROP FUNCTION IF EXISTS public.get_open_jobs_for_map();
CREATE FUNCTION public.get_open_jobs_for_map()
 RETURNS TABLE(id uuid, title text, category text, budget numeric, is_urgent boolean, latitude numeric, longitude numeric, parish text, created_at timestamp with time zone, location text, date_needed date, start_time time without time zone, urgent_fee numeric, is_group_job boolean, helpers_needed integer, boost_expires_at timestamp with time zone, expires_at timestamp with time zone, helper_fee_flat_cents integer, helper_fee_percent numeric, date_window_end date, description text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
 SET "TimeZone" TO 'America/Chicago'
AS $function$
  WITH cutoff AS (
    SELECT public.early_access_cutoff()      AS ts,
           public.seed_hidden_in_discovery() AS seed_hidden,  -- Q552: false for a test account
           COALESCE(public.get_user_credential_tier((SELECT auth.uid())), 0) AS viewer_tier
  )
  SELECT
    j.id,
    -- Guest copy (20261114234033): a signed-out caller reads the title with contact details masked.
    CASE WHEN (SELECT auth.uid()) IS NULL THEN public.mask_guest_contact(j.title) ELSE j.title END AS title,
    j.category,
    j.budget,
    COALESCE(j.is_urgent, false) AS is_urgent,
    -- 2 decimal places ~ 1.1km at Louisiana latitudes. The pin lands in
    -- the right neighborhood, never on the doorstep.
    -- Owner bug 2026-11-10: a job whose address never geocoded is pinned at its ZIP's centroid, else its parish's
    -- (area.*), never dropped. jobs.latitude/longitude stay NULL: they mean "the address", and the arrival check
    -- trusts them.
    ROUND(CASE WHEN j.latitude IS NOT NULL AND j.longitude IS NOT NULL THEN j.latitude ELSE area.latitude END, 2) AS latitude,
    ROUND(CASE WHEN j.latitude IS NOT NULL AND j.longitude IS NOT NULL THEN j.longitude ELSE area.longitude END, 2) AS longitude,
    j.parish,
    j.created_at,
    public.mask_job_location(j.location) AS location,
    j.date_needed,
    j.start_time,
    j.urgent_fee,
    COALESCE(j.is_group_job, false) AS is_group_job,
    j.helpers_needed,
    j.boost_expires_at,
    j.expires_at,
    -- Q1839: the jobs flat-fee stamp (roadmap F3); the pin popup's JobCard
    -- prices a flat job 5% + 70c from it, never the viewer's tier.
    j.helper_fee_flat_cents,
    -- Q2400: and the percent stamped with it (a 5% job is never priced at 10%).
    j.helper_fee_percent,
    -- Q2408: the window's last day, so the pin popup prints "Any day Nov 4-10".
    j.date_window_end,
    -- JOB-007: the description, so a map search matches it as the list does. A signed-out caller reads it with contact
    -- details masked, as get_ranked_open_jobs serves it.
    CASE WHEN (SELECT auth.uid()) IS NULL THEN public.mask_guest_contact(j.description) ELSE j.description END AS description
  FROM public.jobs j
  CROSS JOIN cutoff
  -- Only for a job with no coordinate pair: its ZIP's centroid (louisiana_zip_parishes, 20260907051306), else the
  -- middle of its parish's ZIP centroids.
  LEFT JOIN LATERAL (
    SELECT COALESCE(zc.latitude, pc.latitude) AS latitude, COALESCE(zc.longitude, pc.longitude) AS longitude
      FROM (SELECT z.latitude, z.longitude FROM public.louisiana_zip_parishes z
             WHERE z.zip_code = left(regexp_replace(j.zip_code, '\D', '', 'g'), 5)
               AND z.latitude IS NOT NULL AND z.longitude IS NOT NULL
             LIMIT 1) zc
      FULL JOIN (SELECT avg(z.latitude) AS latitude, avg(z.longitude) AS longitude FROM public.louisiana_zip_parishes z
                  WHERE lower(z.parish) = lower(btrim(regexp_replace(j.parish, '\s+Parish\s*$', '', 'i')))
                    AND z.latitude IS NOT NULL AND z.longitude IS NOT NULL) pc ON true
     WHERE j.latitude IS NULL OR j.longitude IS NULL
  ) area ON true
  WHERE (j.status = 'open' OR (j.status = 'accepted' AND j.is_group_job IS TRUE AND public.crew_spots_open(j.id) > 0))
    -- A series visit is re-offered only inside its series (20260927015010).
    AND j.parent_job_id IS NULL
    AND j.customer_id IS NOT NULL
    AND ((SELECT auth.uid()) IS NULL OR j.customer_id <> (SELECT auth.uid()))
    AND j.payment_status = ANY (ARRAY['escrow'::text, 'payout_pending'::text, 'released'::text, 'held'::text])
    AND (COALESCE(j.credential_tier, 0) = 0 OR cutoff.viewer_tier >= j.credential_tier)
    AND ((j.latitude IS NOT NULL AND j.longitude IS NOT NULL) OR (area.latitude IS NOT NULL AND area.longitude IS NOT NULL))
    AND (j.expires_at IS NULL OR j.expires_at > NOW())
    -- Q2408: a window job stays on the map until its window's LAST day (NULL end = one-day job, as before).
    AND (j.date_needed IS NULL OR public.job_offer_cutoff(COALESCE(j.date_window_end, j.date_needed), j.start_time) > now())
    AND (j.offered_to_helper_id IS NULL OR j.direct_offer_status <> 'pending')
    AND (
      j.created_at <= cutoff.ts
      OR j.offered_to_helper_id = (SELECT auth.uid())
    )
    AND (NOT j.is_seed OR NOT cutoff.seed_hidden)
    -- Q1411: not while the poster is under an open ban settlement review.
    AND NOT EXISTS (SELECT 1 FROM public.ban_settlement_queue q WHERE q.user_id = j.customer_id AND q.review_state = 'open')
    -- Blocks, either direction (20261115063613): no pin for a job whose poster blocked the viewer or whom the viewer
    -- blocked. The pin row carries no customer_id, so the client cannot drop it. A guest matches no row.
    AND NOT EXISTS (
      SELECT 1 FROM public.user_blocks b
       WHERE (b.blocker_id = (SELECT auth.uid()) AND b.blocked_id = j.customer_id)
          OR (b.blocker_id = j.customer_id AND b.blocked_id = (SELECT auth.uid()))
    )
  ORDER BY j.boosted_at DESC NULLS LAST, j.created_at DESC
  LIMIT 100;
$function$;
REVOKE ALL ON FUNCTION public.get_open_jobs_for_map() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_open_jobs_for_map() TO anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.sweep_daily_job_digest()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  rec RECORD;
  total_sent integer := 0;
BEGIN
  FOR rec IN
    WITH new_jobs AS (
      SELECT j AS job, j.id, j.parish, j.budget, j.created_at, COALESCE(j.is_seed, false) AS is_seed
      FROM public.jobs j
      WHERE j.status = 'open'
        AND j.created_at > NOW() - INTERVAL '24 hours'
        AND j.parish IS NOT NULL
        AND (NOT j.is_seed OR NOT public.seed_jobs_hidden_publicly())
    )
    SELECT
      p.user_id,
      p.parish,
      pc.cnt,
      pc.min_budget,
      pc.max_budget
    FROM public.profiles p
    LEFT JOIN public.notification_preferences np ON np.user_id = p.user_id
    CROSS JOIN LATERAL (
      SELECT
        COUNT(*)        AS cnt,
        MIN(nj.budget)  AS min_budget,
        MAX(nj.budget)  AS max_budget
      FROM new_jobs nj
      WHERE nj.parish = p.parish
        -- Q392: the browse gate (funded, living poster not the recipient, no
        -- live offer, credential tier) and the early-access clock.
        AND public.job_announceable_to(nj.job, p.user_id)
        AND public.early_access_visible_at(p.user_id, nj.created_at) <= now()
        -- Q137: a seed job is news only to a seed account.
        AND (NOT nj.is_seed OR COALESCE(p.is_seed, false))
        -- Q1585: every member is told about every new job one by one now, so
        -- the daily list counts only jobs no per-job alert covered (never
        -- notified, not waiting in either queue, not in the ledger). Without
        -- this a member heard about the same job twice.
        AND NOT EXISTS (
          SELECT 1 FROM public.notifications n
           WHERE n.user_id = p.user_id AND n.job_id = nj.id AND n.type = 'job_match'
        )  -- Q1585 no double notify
        AND NOT EXISTS (
          SELECT 1 FROM public.parish_match_alert_queue q
           WHERE q.user_id = p.user_id AND q.job_id = nj.id
        )
        AND NOT EXISTS (
          SELECT 1 FROM public.job_match_queue l
           WHERE l.user_id = p.user_id AND l.job_id = nj.id
             AND NOT (l.status = 'dropped' AND COALESCE(l.drop_reason, '') LIKE 'error:%')
        )
    ) pc
    WHERE p.parish IS NOT NULL
      AND pc.cnt > 0
      AND p.email_verified
      AND (p.ban_status IS NULL OR p.ban_status NOT IN ('banned', 'temp_banned', 'permanently_banned'))
      AND (np.user_id IS NULL OR COALESCE(np.job_matches, true) IS TRUE)
      AND EXISTS (
        SELECT 1 FROM public.applications WHERE helper_id = p.user_id
        UNION ALL
        SELECT 1 FROM public.jobs WHERE customer_id = p.user_id
      )
      AND NOT EXISTS (
        SELECT 1 FROM public.notifications n
        WHERE n.user_id = p.user_id
          AND n.title LIKE 'New jobs in%'
          AND n.created_at > NOW() - INTERVAL '23 hours'
      )
  LOOP
    BEGIN
      INSERT INTO public.notifications (user_id, type, title, message, link, read)
      VALUES (
        rec.user_id,
        'job_match',
        format('New jobs in %s', rec.parish),
        -- JOB-010: only the count. The posted price is not what a Helpr takes home, and Browse shows the take-home.
        format(
          '%s new %s posted in the last 24 hours.',
          rec.cnt,
          CASE WHEN rec.cnt = 1 THEN 'job' ELSE 'jobs' END
        ),
        -- JOB-011: open Jobs > Browse. A bare '/home' is the Home dashboard (feedLinkTarget forwards only feed params).
        '/jobs?tab=browse',
        false
      );
      total_sent := total_sent + 1;
    EXCEPTION WHEN OTHERS THEN
      PERFORM public.log_cron_defect(
        'sweep_daily_job_digest', rec.user_id::text, SQLERRM,
        jsonb_build_object('user_id', rec.user_id, 'parish', rec.parish));
      RAISE NOTICE 'sweep_daily_job_digest: user % failed: %', rec.user_id, SQLERRM;
    END;
  END LOOP;
  RETURN total_sent;
EXCEPTION WHEN OTHERS THEN
  PERFORM public.log_cron_defect(
    'sweep_daily_job_digest', 'run', SQLERRM,
    jsonb_build_object('phase', 'scan', 'sent_before_failure', total_sent));
  RETURN total_sent;
END;
$function$;

REVOKE ALL ON FUNCTION public.sweep_daily_job_digest() FROM PUBLIC, anon, authenticated;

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

  -- The job must still be what open_jobs_browse shows this user: open,
  -- funded, not under a live direct offer, not a hidden fixture, not
  -- ownerless (the poster deleted their account), not the recipient's own,
  -- and not above the recipient's credential tier (the view's gate, with
  -- get_user_credential_tier(recipient) in place of my_credential_tier()).
  IF v_job.status <> 'open'
     -- A series visit is re-offered only inside its series (20260927015010).
     OR v_job.parent_job_id IS NOT NULL
     OR COALESCE(v_job.payment_status, '') <> ALL (ARRAY['escrow'::text, 'payout_pending'::text, 'released'::text, 'held'::text])
     OR (v_job.offered_to_helper_id IS NOT NULL
         AND COALESCE(v_job.direct_offer_status, 'pending') NOT IN ('declined', 'expired'))
     OR (COALESCE(v_job.is_seed, false) AND public.seed_jobs_hidden_publicly())
     OR v_job.customer_id IS NULL
     OR v_job.customer_id = p_user_id
     OR (COALESCE(v_job.credential_tier, 0) <> 0
         AND COALESCE(public.get_user_credential_tier(p_user_id), 0) < v_job.credential_tier)
     -- Q1411: not while the poster is under an open ban settlement review.
     OR EXISTS (SELECT 1 FROM public.ban_settlement_queue q WHERE q.user_id = v_job.customer_id AND q.review_state = 'open')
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
