-- Fix queue 12-03 Q4-36 review / JOB-009: the two cases the first fix left out.
--
-- 20261208034545 made a Jobs saved search's "within N mi" measure from where the search was saved. Two gaps stayed:
--  (a) A job with no coordinates (its address never geocoded) still fell back to "same parish" for any radius, so a
--      member with no parish never matched it. It is now measured from the job's ZIP centroid, else the middle of its
--      parish's ZIP centroids, the point get_open_jobs_for_map pins it at (20261110210539). "Same parish" stays only
--      as the last fallback, when neither the search's origin nor the job's point is known.
--  (b) The saved query matched the title, description, town and parish, but not the category, so "yard" found a Yard
--      work job in Browse (categoriesMatchingSearch) but not in the "N new" count or the alert. Both now also match
--      the category's shown name (the JOB_CATEGORY_LABELS table, src/lib/jobCategories.ts; a parity guard in
--      src/test/fixQueue1203/q4-36.test.tsx keeps the two lists equal).
--
-- Restated verbatim from the newest definitions (20261208034545_saved_search_jobs_radius_from_origin.sql) but for the
-- jobs radius and the jobs query predicate. Grants restated.
-- Proof: src/test/pglite/q436SavedSearchOrigin.pglite.mjs (3x, and red on 20261208034545 with NEW_MIGRATION=skip).
-- New helper: public.job_area_centroid(uuid) (server-only; declared in src/integrations/supabase/types.ts).
-- REPLAY-SAFETY: CREATE OR REPLACE FUNCTION with the same signatures; REVOKE/GRANT are idempotent.

-- NEW: where a job with no coordinate pair sits, for a saved search's radius: its ZIP's centroid
-- (louisiana_zip_parishes, 20260907051306), else the middle of its parish's ZIP centroids. The same point
-- get_open_jobs_for_map pins such a job at (20261110210539). No row when neither is known. Server-only: the two saved
-- search readers below call it as definers; no client role may (it reads jobs.zip_code, which Browse never publishes).
CREATE OR REPLACE FUNCTION public.job_area_centroid(p_job_id uuid)
 RETURNS TABLE(lat numeric, lng numeric)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT COALESCE(zc.latitude, pc.latitude), COALESCE(zc.longitude, pc.longitude)
    FROM public.jobs j
    LEFT JOIN LATERAL (SELECT z.latitude, z.longitude FROM public.louisiana_zip_parishes z
                        WHERE z.zip_code = left(regexp_replace(j.zip_code, '\D', '', 'g'), 5)
                          AND z.latitude IS NOT NULL AND z.longitude IS NOT NULL
                        LIMIT 1) zc ON true
    LEFT JOIN LATERAL (SELECT avg(z.latitude) AS latitude, avg(z.longitude) AS longitude FROM public.louisiana_zip_parishes z
                        WHERE lower(z.parish) = lower(btrim(regexp_replace(j.parish, '\s+Parish\s*$', '', 'i')))
                          AND z.latitude IS NOT NULL AND z.longitude IS NOT NULL) pc ON true
   WHERE j.id = p_job_id
     AND COALESCE(zc.latitude, pc.latitude) IS NOT NULL AND COALESCE(zc.longitude, pc.longitude) IS NOT NULL;
$function$;
REVOKE ALL ON FUNCTION public.job_area_centroid(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.job_area_centroid(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.notify_saved_searches_on_new_job()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  match_record RECORD;
  v_visible_at TIMESTAMPTZ;
  v_job_lat numeric;
  v_job_lng numeric;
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

  -- CHANGED (JOB-009 review): where the job is, for a radius. Its address when it geocoded; else, as
  -- get_open_jobs_for_map pins it, its ZIP's centroid, else the middle of its parish's ZIP centroids
  -- (job_area_centroid). NULL only when none is known, and only then does the radius fall back to "same parish".
  IF NEW.latitude IS NOT NULL AND NEW.longitude IS NOT NULL THEN
    v_job_lat := NEW.latitude;
    v_job_lng := NEW.longitude;
  ELSE
    -- An AFTER trigger: the row is in jobs, so the shared helper reads its ZIP and parish.
    SELECT c.lat, c.lng INTO v_job_lat, v_job_lng FROM public.job_area_centroid(NEW.id) c;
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
        -- CHANGED (JOB-009 review): the category's shown name, as Browse's search reads it (categoriesMatchingSearch,
        -- src/lib/jobCategories.ts JOB_CATEGORY_LABELS), so "yard" finds a Yard work job here too.
        OR EXISTS (
          SELECT 1 FROM (VALUES
            ('cleaning', 'Cleaning'), ('yard_work', 'Yard work'), ('handyman', 'Handyman'), ('moving', 'Moving'),
            ('errands', 'Errands'), ('declutter_help', 'Declutter help'), ('delivery', 'Delivery'),
            ('pet_care', 'Pet care'), ('assembly', 'Assembly'), ('painting', 'Painting'),
            ('storm_prep', 'Storm prep'), ('events', 'Events'), ('electrical', 'Electrical'),
            ('plumbing', 'Plumbing'), ('hvac', 'HVAC'), ('roofing', 'Roofing'), ('welding', 'Welding'),
            ('carpentry', 'Carpentry'), ('auto_repair', 'Auto & small engine'),
            ('appliance_repair', 'Appliance repair'), ('flooring', 'Flooring & tile'),
            ('concrete_masonry', 'Concrete & masonry'), ('fencing', 'Fencing'),
            ('pressure_washing', 'Pressure washing'), ('other', 'Other')
          ) AS cat(value, label)
          WHERE cat.value = NEW.category::text AND strpos(lower(cat.label), lower(btrim(s.query))) > 0
        )
      )
      AND (
        s.location_keyword IS NULL
        OR s.location_keyword ~ '^nearby:'
        OR strpos(lower(COALESCE(NEW.location, '')), lower(s.location_keyword)) > 0
      )
      -- JOB-009: measured from where the search was saved (s.origin_lat/lng), else the profile, as the Declutter
      -- branch of saved_search_new_counts already does. CHANGED (JOB-009 review): to the job's point above (its
      -- address, else its ZIP or parish centroid); "same parish" is only the last fallback.
      AND (
        s.radius_miles IS NULL
        OR (
          COALESCE(s.origin_lat, p.latitude) IS NOT NULL AND COALESCE(s.origin_lng, p.longitude) IS NOT NULL
          AND v_job_lat IS NOT NULL AND v_job_lng IS NOT NULL
          AND public.miles_between(COALESCE(s.origin_lat, p.latitude), COALESCE(s.origin_lng, p.longitude), v_job_lat, v_job_lng) <= s.radius_miles
        )
        OR (
          (COALESCE(s.origin_lat, p.latitude) IS NULL OR COALESCE(s.origin_lng, p.longitude) IS NULL
           OR v_job_lat IS NULL OR v_job_lng IS NULL)
          AND p.parish IS NOT NULL
          AND NEW.parish IS NOT NULL
          AND p.parish = NEW.parish
        )
      )
      -- ST-011: the hourly throttle stops notification spam. The digest that
      -- once bypassed it is retired (Q1657), so it binds every match.
      AND (
        s.last_notified_at IS NULL
        OR s.last_notified_at < now() - interval '1 hour'
      )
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
GRANT EXECUTE ON FUNCTION public.notify_saved_searches_on_new_job() TO service_role;

CREATE OR REPLACE FUNCTION public.saved_search_new_counts()
 RETURNS TABLE(search_id uuid, new_count integer)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT
    s.id,
    CASE s.section
      WHEN 'jobs' THEN (
        SELECT count(*)::integer
          FROM public.open_jobs_browse j
          -- CHANGED (JOB-009 review): the job's point for a radius, as the alert above takes it: its (rounded) address,
          -- else its ZIP's centroid, else its parish's middle (job_area_centroid, get_open_jobs_for_map's rule). The
          -- rows still come from the browse view alone; the helper only places a row already counted.
          LEFT JOIN LATERAL (
            SELECT j.latitude AS lat, j.longitude AS lng
             WHERE j.latitude IS NOT NULL AND j.longitude IS NOT NULL
            UNION ALL
            SELECT c.lat, c.lng FROM public.job_area_centroid(j.id) c
             WHERE j.latitude IS NULL OR j.longitude IS NULL
          ) pt ON true
         WHERE j.created_at > COALESCE(s.last_seen_at, s.created_at)
           AND j.customer_id IS DISTINCT FROM s.user_id
           AND NOT EXISTS (SELECT 1 FROM public.user_blocks b
                            WHERE (b.blocker_id = s.user_id AND b.blocked_id = j.customer_id)
                               OR (b.blocker_id = j.customer_id AND b.blocked_id = s.user_id))
           AND public.saved_search_category_matches(s.category, j.category)
           AND (s.parish IS NULL OR s.parish = j.parish)
           -- JOB-016: the take-home the card shows, the figure Browse's price filter checks, never the posted budget.
           AND (s.max_budget IS NULL OR public.job_take_home_whole_dollars(j.budget, j.urgent_fee, j.is_group_job, j.helpers_needed, j.helper_fee_flat_cents, j.helper_fee_percent) <= s.max_budget)
           AND (s.min_budget IS NULL OR public.job_take_home_whole_dollars(j.budget, j.urgent_fee, j.is_group_job, j.helpers_needed, j.helper_fee_flat_cents, j.helper_fee_percent) >= s.min_budget)
           AND (s.query IS NULL OR btrim(s.query) = ''
                OR strpos(lower(j.title), lower(btrim(s.query))) > 0
                OR strpos(lower(COALESCE(j.description, '')), lower(btrim(s.query))) > 0
                -- JOB-002: the town on the card ('City, State', never the street) and the parish, as Browse's search reads them.
                OR strpos(lower(COALESCE(public.mask_job_location(j.location), '')), lower(btrim(s.query))) > 0
                OR strpos(lower(COALESCE(j.parish, '')), lower(btrim(s.query))) > 0
                -- CHANGED (JOB-009 review): the category's shown name (categoriesMatchingSearch), as the alert reads it.
                OR EXISTS (
                  SELECT 1 FROM (VALUES
                    ('cleaning', 'Cleaning'), ('yard_work', 'Yard work'), ('handyman', 'Handyman'),
                    ('moving', 'Moving'), ('errands', 'Errands'), ('declutter_help', 'Declutter help'),
                    ('delivery', 'Delivery'), ('pet_care', 'Pet care'), ('assembly', 'Assembly'),
                    ('painting', 'Painting'), ('storm_prep', 'Storm prep'), ('events', 'Events'),
                    ('electrical', 'Electrical'), ('plumbing', 'Plumbing'), ('hvac', 'HVAC'), ('roofing', 'Roofing'),
                    ('welding', 'Welding'), ('carpentry', 'Carpentry'), ('auto_repair', 'Auto & small engine'),
                    ('appliance_repair', 'Appliance repair'), ('flooring', 'Flooring & tile'),
                    ('concrete_masonry', 'Concrete & masonry'), ('fencing', 'Fencing'),
                    ('pressure_washing', 'Pressure washing'), ('other', 'Other')
                  ) AS cat(value, label)
                  WHERE cat.value = j.category::text AND strpos(lower(cat.label), lower(btrim(s.query))) > 0
                ))
           AND (s.location_keyword IS NULL OR s.location_keyword ~ '^nearby:'
                OR strpos(lower(COALESCE(j.location, '')), lower(s.location_keyword)) > 0)
           -- JOB-009: from where the search was saved, else the profile (the same rule as the alert). CHANGED (JOB-009
           -- review): to the job's point (pt), "same parish" only when no point is known.
           AND (s.radius_miles IS NULL
                OR (COALESCE(s.origin_lat, p.latitude) IS NOT NULL AND COALESCE(s.origin_lng, p.longitude) IS NOT NULL
                    AND pt.lat IS NOT NULL AND pt.lng IS NOT NULL
                    AND public.miles_between(COALESCE(s.origin_lat, p.latitude), COALESCE(s.origin_lng, p.longitude), pt.lat, pt.lng) <= s.radius_miles)
                OR ((COALESCE(s.origin_lat, p.latitude) IS NULL OR COALESCE(s.origin_lng, p.longitude) IS NULL OR pt.lat IS NULL OR pt.lng IS NULL)
                    AND p.parish IS NOT NULL AND j.parish IS NOT NULL AND p.parish = j.parish))
      )
      WHEN 'declutter' THEN (
        SELECT count(*)::integer
          FROM public.declutter_items i
         WHERE i.status = 'live'
           -- BUY-52: new since the last look, or dropped into this search's budget since then.
           AND (i.live_at > COALESCE(s.last_seen_at, s.created_at)
                OR i.id IN (SELECT public.declutter_dropped_into_budget(COALESCE(s.last_seen_at, s.created_at), s.max_budget)))
           AND i.seller_id <> s.user_id
           -- The declutter_items SELECT policy (20261020033623), for the caller:
           AND (SELECT public.feature_enabled_for('declutter'))
           AND NOT public.declutter_seller_hidden(i.seller_id)
           AND (NOT i.is_seed OR NOT (SELECT public.seed_hidden_in_discovery()))
           AND NOT EXISTS (SELECT 1 FROM public.user_blocks b
                            WHERE (b.blocker_id = s.user_id AND b.blocked_id = i.seller_id)
                               OR (b.blocker_id = i.seller_id AND b.blocked_id = s.user_id))
           AND (s.category IS NULL OR s.category = i.category)
           -- DEC-006: the price the buyer sees (fee included), as Browse's price filter reads it.
           AND (s.max_budget IS NULL OR public.declutter_buyer_total_cents(i.current_price_cents) <= s.max_budget * 100)
           AND (s.min_budget IS NULL OR public.declutter_buyer_total_cents(i.current_price_cents) >= s.min_budget * 100)
           -- Declutter Browse's rule (DA-1): every word, in the title, description or category, plurals folded.
           AND public.declutter_search_matches(s.query, i.title, i.description, i.category)
           -- BUY-13: Free, porch pickup, price drops and condition, as Declutter Browse applies them.
           AND (NOT s.free_only OR i.current_price_cents = 0)
           AND (NOT s.drops_only OR (i.sale_mode = 'offers' AND NOT i.drops_stopped AND COALESCE(i.drop_pct, 5) > 0))
           AND (cardinality(s.conditions) = 0 OR i.condition_stars = ANY (s.conditions))
           -- DEC-009: Open to trades, and "How you get it" as one group with porch pickup (Browse's offersWay): an item
           -- offering ANY picked way passes. Porch reads porch_ok; Helpr delivery is open on every paid item; meet up and
           -- seller delivers need the seller's tick, and an older item with no ticks allows every way.
           AND (NOT s.trades_only OR i.accepts_trades)
           AND ((NOT s.porch_only AND cardinality(s.ways) = 0)
                OR (s.porch_only AND i.porch_ok)
                OR ('delivery' = ANY (s.ways) AND i.current_price_cents > 0)
                OR EXISTS (SELECT 1 FROM unnest(s.ways) w
                            WHERE w IN ('meetup', 'seller_delivery') AND (i.handovers IS NULL OR w = ANY (i.handovers))))
           AND (s.radius_miles IS NULL
                OR (COALESCE(s.origin_lat, p.latitude) IS NOT NULL AND COALESCE(s.origin_lng, p.longitude) IS NOT NULL
                    AND public.miles_between(COALESCE(s.origin_lat, p.latitude), COALESCE(s.origin_lng, p.longitude), i.area_lat::numeric, i.area_lng::numeric) <= s.radius_miles))
      )
      ELSE 0
    END
  FROM public.saved_searches s
  LEFT JOIN public.profiles p ON p.user_id = s.user_id
  WHERE s.user_id = (SELECT auth.uid());
$function$;
REVOKE ALL ON FUNCTION public.saved_search_new_counts() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.saved_search_new_counts() TO authenticated;
