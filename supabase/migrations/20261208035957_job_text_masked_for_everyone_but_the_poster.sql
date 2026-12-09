-- JOB-154 (Jobs deep audit 12-03): a street address typed into a job's text was shown to every signed-in member
-- before anyone accepted. open_jobs_browse masked title, description, special_requirements and materials_note
-- (mask_guest_contact: email, phone, street address) only for anon, get_ranked_open_jobs and get_open_jobs_for_map
-- only when auth.uid() IS NULL, and get_jobs_for_my_applications returned the text raw to an applicant who may not
-- see the address. The contact-leak scanner refuses phones and emails at post, but not a street address, so
-- "come to 412 Bayou Rd" reached anyone who signed up, against the owner rule (2026-11-20): the address only once the
-- poster is verified and the Helpr accepted.
--
-- Now the job's text is masked for everyone but the poster:
--   1. open_jobs_browse: restated from 20261120221545, the four text columns read
--      CASE WHEN customer_id = auth.uid() THEN col ELSE mask_guest_contact(col) END. Same columns, order, rows; still a
--      definer view; grants restated.
--   2. get_ranked_open_jobs: restated from 20261203214603. Its rows never include the caller's own jobs, so title,
--      description and special_requirements are always masked. Signature, columns, order, grants and COMMENT kept.
--   3. get_open_jobs_for_map: restated from 20261204004751 (CREATE OR REPLACE, same signature and columns). It also
--      never lists the caller's own jobs: title and description always masked. Grants restated.
--   4. get_jobs_for_my_applications: restated from 20261105102419. When the caller is not the poster and may not see
--      the address (user_may_see_job_address), title, description, special_requirements and materials_note come back
--      masked. Everything else byte for byte. Grants restated.
-- Replay-safe: CREATE OR REPLACE throughout.
-- Proof: node src/test/pglite/job154JobTextMasked.pglite.mjs (RED with NEW_MIGRATION=skip, 3x apply).

-- 1. open_jobs_browse
CREATE OR REPLACE VIEW public.open_jobs_browse
WITH (security_invoker = false)
AS
 SELECT id,
    -- CHANGED (JOB-154): the poster reads their own words. Everyone else (members too, not only anon) reads them masked.
    CASE WHEN customer_id = auth.uid() THEN title ELSE public.mask_guest_contact(title) END AS title,
    CASE WHEN customer_id = auth.uid() THEN description ELSE public.mask_guest_contact(description) END AS description,
    category,
    budget,
    date_needed,
        -- CHANGED (owner 2026-11-20, 20261120205350): never the street, the offeree included, the town for everyone.
        mask_job_location(location) AS location,
    is_urgent,
    urgent_fee,
    is_flexible_schedule,
    is_recurring,
    is_group_job,
    helpers_needed,
    estimated_hours,
    start_time,
    photos,
    CASE WHEN customer_id = auth.uid() THEN special_requirements ELSE public.mask_guest_contact(special_requirements) END AS special_requirements,
    status,
    created_at,
    updated_at,
    boosted_at,
    boost_expires_at,
    expires_at,
    recurrence_interval,
    recurrence_end_date,
    parent_job_id,
    payment_status,
    CASE WHEN CURRENT_USER = 'anon'::name THEN '00000000-0000-0000-0000-000000000000'::uuid ELSE customer_id END AS customer_id,
        CASE
            WHEN customer_id = auth.uid() OR offered_to_helper_id = auth.uid() THEN offered_to_helper_id
            ELSE NULL::uuid
        END AS offered_to_helper_id,
    direct_offer_status,
    direct_offer_expires_at,
    ( SELECT count(*)::integer AS count
           FROM applications a
          WHERE a.job_id = jobs.id) AS applicant_count,
    pricing_mode,
    round(latitude, 2) AS latitude,
    round(longitude, 2) AS longitude,
    parish,
    credential_tier,
    require_photo_proof,
    recurrence_days,
    recurrence_weeks,
    series_split_ok,
        CASE
            WHEN is_group_job IS TRUE THEN (CASE WHEN is_group_job IS NOT TRUE OR parent_job_id IS NOT NULL THEN 0 WHEN status = 'open'::job_status OR (status = 'accepted'::job_status AND (CASE WHEN start_time IS NULL THEN ((date_needed + 1)::timestamp without time zone AT TIME ZONE 'America/Chicago') ELSE ((date_needed + start_time) AT TIME ZONE 'America/Chicago') END) > (now() + '00:15:00'::interval)) THEN GREATEST(0, COALESCE(helpers_needed, 1) - (SELECT count(*)::integer AS count FROM group_job_helpers g WHERE g.job_id = jobs.id) - (SELECT count(*)::integer AS count FROM crew_block_fees b WHERE b.job_id = jobs.id)) ELSE 0 END)
            ELSE NULL::integer
        END AS crew_spots_open,
    CASE WHEN customer_id = auth.uid() THEN materials_note ELSE public.mask_guest_contact(materials_note) END AS materials_note,
    helper_fee_flat_cents,
    helper_fee_percent,
    scope_video_url,
    date_window_end
   FROM jobs
  WHERE (status = 'open'::job_status OR (status = 'accepted'::job_status AND is_group_job IS TRUE AND (CASE WHEN is_group_job IS NOT TRUE OR parent_job_id IS NOT NULL THEN 0 WHEN status = 'open'::job_status OR (status = 'accepted'::job_status AND (CASE WHEN start_time IS NULL THEN ((date_needed + 1)::timestamp without time zone AT TIME ZONE 'America/Chicago') ELSE ((date_needed + start_time) AT TIME ZONE 'America/Chicago') END) > (now() + '00:15:00'::interval)) THEN GREATEST(0, COALESCE(helpers_needed, 1) - (SELECT count(*)::integer AS count FROM group_job_helpers g WHERE g.job_id = jobs.id) - (SELECT count(*)::integer AS count FROM crew_block_fees b WHERE b.job_id = jobs.id)) ELSE 0 END) > 0)) AND parent_job_id IS NULL AND (date_needed IS NULL OR (CASE WHEN start_time IS NULL THEN ((COALESCE(date_window_end, date_needed) + 1)::timestamp without time zone AT TIME ZONE 'America/Chicago') ELSE ((COALESCE(date_window_end, date_needed) + start_time) AT TIME ZONE 'America/Chicago') END) > now()) AND customer_id IS NOT NULL AND (payment_status = ANY (ARRAY['escrow'::text, 'payout_pending'::text, 'released'::text, 'held'::text])) AND (offered_to_helper_id IS NULL OR (direct_offer_status = ANY (ARRAY['declined'::text, 'expired'::text])) OR offered_to_helper_id = auth.uid()) AND (created_at <= early_access_cutoff() OR customer_id = auth.uid() OR offered_to_helper_id = auth.uid()) AND (NOT is_seed OR NOT public.seed_hidden_in_discovery()) AND (COALESCE(credential_tier, 0) = 0 OR customer_id = auth.uid() OR COALESCE(( SELECT my_credential_tier() AS my_credential_tier), 0) >= credential_tier) AND (NOT (EXISTS ( SELECT 1 FROM ban_settlement_queue q WHERE q.user_id = jobs.customer_id AND q.review_state = 'open'::text)));

-- open_jobs_browse's grants, as 20261120221545 states them.
REVOKE ALL ON public.open_jobs_browse FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.open_jobs_browse TO anon, authenticated;

-- 2. get_ranked_open_jobs
CREATE OR REPLACE FUNCTION public.get_ranked_open_jobs(p_limit integer DEFAULT 20, p_offset integer DEFAULT 0, p_include_seed boolean DEFAULT true, p_lat numeric DEFAULT NULL::numeric, p_lng numeric DEFAULT NULL::numeric, p_max_miles numeric DEFAULT NULL::numeric)
 RETURNS TABLE(id uuid, title text, description text, category job_category, budget numeric, date_needed date, start_time time without time zone, location text, parish text, is_urgent boolean, urgent_fee numeric, is_flexible_schedule boolean, is_recurring boolean, recurrence_interval text, is_group_job boolean, helpers_needed integer, estimated_hours numeric, photos text[], special_requirements text, created_at timestamp with time zone, expires_at timestamp with time zone, boosted_at timestamp with time zone, boost_expires_at timestamp with time zone, parish_match boolean, rank_score numeric, pricing_mode text, distance_band text, helper_fee_flat_cents integer, helper_fee_percent numeric, date_window_end date)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
 SET "TimeZone" TO 'America/Chicago'
AS $function$
  WITH viewer_parishes AS (
    SELECT parish FROM public.profiles
    WHERE user_id = (SELECT auth.uid())
      AND parish IS NOT NULL
  ),
  -- Where the viewer is. Argument first (a fresh device fix, and the only
  -- option for a guest), then the stored fix.
  viewer_point AS (
    SELECT
      COALESCE(p_lat, (SELECT pr.latitude  FROM public.profiles pr
                        WHERE pr.user_id = (SELECT auth.uid()))) AS lat,
      COALESCE(p_lng, (SELECT pr.longitude FROM public.profiles pr
                        WHERE pr.user_id = (SELECT auth.uid()))) AS lng
  ),
  cutoff AS (
    SELECT public.early_access_cutoff()      AS ts,
           public.seed_hidden_in_discovery() AS seed_hidden,  -- Q552: false for a test account
           COALESCE(public.get_user_credential_tier((SELECT auth.uid())), 0) AS viewer_tier
  ),
  scored AS (
    SELECT
      j.id, j.title, j.description, j.category, j.budget, j.date_needed,
      j.start_time, j.location, j.parish, j.is_urgent, j.urgent_fee,
      j.is_flexible_schedule, j.is_recurring, j.recurrence_interval,
      j.is_group_job, j.helpers_needed, j.estimated_hours, j.photos,
      j.special_requirements, j.created_at, j.expires_at, j.boosted_at,
      j.boost_expires_at, j.pricing_mode, j.helper_fee_flat_cents, j.helper_fee_percent,
      j.date_window_end,
      (j.parish IS NOT NULL AND j.parish IN (SELECT parish FROM viewer_parishes)) AS parish_match,
      -- Measured against the job's 2dp-ROUNDED coordinates, the identical
      -- masked pair open_jobs_browse already publishes.
      public.miles_between(
        round(j.latitude, 2), round(j.longitude, 2),
        (SELECT lat FROM viewer_point), (SELECT lng FROM viewer_point)
      ) AS distance_miles,
      (
        CASE WHEN j.boost_expires_at IS NOT NULL AND j.boost_expires_at > now() THEN 1000 ELSE 0 END
        + CASE WHEN j.parish IS NOT NULL AND j.parish IN (SELECT parish FROM viewer_parishes) THEN 500 ELSE 0 END
        + CASE WHEN j.is_urgent THEN 100 ELSE 0 END
        + GREATEST(0, 50 - EXTRACT(EPOCH FROM (now() - j.created_at)) / 3600.0)::numeric
        -- Poster placement. BOUNDED (20260901031421, 20260915051752).
        + CASE
            WHEN pp.subscription_expires_at IS NOT NULL
                 AND pp.subscription_expires_at <= now() THEN 0
            -- Q1848 (2): no poster boost while memberships are off for the poster.
            WHEN NOT public.feature_enabled_for_user('memberships', j.customer_id) THEN 0
            WHEN pp.subscription_tier = 'elite' THEN 5
            WHEN pp.subscription_tier = 'plus'  THEN 2.5
            WHEN pp.subscription_tier = 'pro'   THEN 2.5
            ELSE 0
          END
      )::numeric AS rank_score
    FROM public.jobs j
    CROSS JOIN cutoff
    LEFT JOIN public.profiles pp ON pp.user_id = j.customer_id
    WHERE (j.status = 'open' OR (j.status = 'accepted' AND j.is_group_job IS TRUE AND public.crew_spots_open(j.id) > 0))
      -- A series visit is re-offered only inside its series (20260927015010).
      AND j.parent_job_id IS NULL
      AND j.customer_id IS NOT NULL
      AND ((SELECT auth.uid()) IS NULL OR j.customer_id <> (SELECT auth.uid()))
      -- Q2408: a window job stays listed until its window's LAST day (NULL end = one-day job, as before).
      AND (j.date_needed IS NULL OR public.job_offer_cutoff(COALESCE(j.date_window_end, j.date_needed), j.start_time) > now())
      AND (
        j.offered_to_helper_id IS NULL
        OR j.direct_offer_status = ANY (ARRAY['declined'::text, 'expired'::text])
        OR j.offered_to_helper_id = (SELECT auth.uid())
      )
      AND j.payment_status = ANY (ARRAY['escrow'::text, 'payout_pending'::text, 'released'::text, 'held'::text])
      AND (COALESCE(j.credential_tier, 0) = 0 OR cutoff.viewer_tier >= j.credential_tier)
      AND (NOT j.is_seed OR (p_include_seed AND NOT cutoff.seed_hidden))
      AND (
        j.created_at <= cutoff.ts
        OR j.offered_to_helper_id = (SELECT auth.uid())
      )
      -- Q1411: not while the poster is under an open ban settlement review.
      AND NOT EXISTS (SELECT 1 FROM public.ban_settlement_queue q WHERE q.user_id = j.customer_id AND q.review_state = 'open')
      -- Blocks, either direction (20261115063613): never a job whose poster blocked the viewer or whom the viewer
      -- blocked. Read here, in the definer, because user_blocks' own policy shows a member only the rows they are
      -- part of and the feed returns no poster id the client could filter on. A guest (auth.uid() NULL) matches no
      -- row, so the guest feed (and its masked copy) is unchanged.
      AND NOT EXISTS (
        SELECT 1 FROM public.user_blocks b
         WHERE (b.blocker_id = (SELECT auth.uid()) AND b.blocked_id = j.customer_id)
            OR (b.blocker_id = j.customer_id AND b.blocked_id = (SELECT auth.uid()))
      )
  )
  -- F268a: a caller with no session (anon over REST) gets the guest copy, as from open_jobs_browse.
  -- CHANGED (JOB-154): members too. The poster's own jobs never come back here (customer_id <> auth.uid() above),
  -- so every caller reads the masked copy.
  SELECT id, public.mask_guest_contact(title) AS title,
    public.mask_guest_contact(description) AS description, category, budget, date_needed, start_time,
    public.mask_job_location(location) AS location, parish, is_urgent, urgent_fee,
    is_flexible_schedule, is_recurring, recurrence_interval, is_group_job,
    helpers_needed, estimated_hours, photos,
    public.mask_guest_contact(special_requirements) AS special_requirements, created_at,
    expires_at, boosted_at, boost_expires_at, parish_match,
    -- rank_score WITHOUT the distance term, so distance cannot be recovered
    -- by subtraction.
    rank_score,
    pricing_mode,
    CASE
      WHEN distance_miles IS NULL   THEN NULL
      WHEN distance_miles < 5       THEN 'Under 5 mi'
      WHEN distance_miles < 15      THEN '5-15 mi'
      WHEN distance_miles < 30      THEN '15-30 mi'
      -- FTU-1740: a far job says how far, so 135 miles never reads as "30+ mi".
      WHEN distance_miles < 50      THEN '30+ mi'
      WHEN distance_miles < 100     THEN '50+ mi'
      ELSE '100+ mi'
    END AS distance_band,
    -- Q1839: the jobs flat-fee stamp (roadmap F3), so a flat job's pay is
    -- priced 5% + 70c, never the viewer's tier.
    helper_fee_flat_cents,
    -- Q2400: and the percent stamped with it, so a job funded at 5% is never
    -- priced at the newer 10% default.
    helper_fee_percent,
    -- Q2408: the window's last day, so a card prints "Any day Nov 4-10".
    date_window_end
  FROM scored
  WHERE
    -- Radius filter. An unevaluable radius KEEPS the row.
    p_max_miles IS NULL
    OR distance_miles IS NULL
    OR distance_miles <= p_max_miles
  -- The distance term orders the feed and never reaches the payload.
  ORDER BY
    (rank_score + CASE
       -- Unknown distance is NEUTRAL (the middle band), never "far".
       WHEN distance_miles IS NULL THEN 100
       WHEN distance_miles < 5     THEN 400
       WHEN distance_miles < 15    THEN 250
       WHEN distance_miles < 30    THEN 100
       ELSE 0
     END) DESC,
    created_at DESC
  LIMIT p_limit OFFSET p_offset;
$function$
;

REVOKE ALL ON FUNCTION public.get_ranked_open_jobs(integer, integer, boolean, numeric, numeric, numeric) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_ranked_open_jobs(integer, integer, boolean, numeric, numeric, numeric) TO anon, authenticated, service_role;
COMMENT ON FUNCTION public.get_ranked_open_jobs(integer, integer, boolean, numeric, numeric, numeric) IS
  'Public /jobs feed, ranked. The distance term is applied in ORDER BY only and '
  'is deliberately absent from the returned rank_score: every other term is '
  'derivable from fields in the same row, so returning it would hand back the '
  'exact distance by subtraction. Distance is measured against the job''s '
  '2dp-rounded coordinates — the same masked pair open_jobs_browse already '
  'publishes — so probing p_lat/p_lng for band boundaries cannot resolve a job '
  'more precisely than the app already discloses. distance_band is a band, '
  'never a number.';

-- 3. get_open_jobs_for_map
CREATE OR REPLACE FUNCTION public.get_open_jobs_for_map()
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
    -- CHANGED (JOB-154): masked for members too; the poster's own jobs are never pins here (customer_id <> auth.uid()).
    public.mask_guest_contact(j.title) AS title,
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
    public.mask_guest_contact(j.description) AS description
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

-- 4. get_jobs_for_my_applications
CREATE OR REPLACE FUNCTION public.get_jobs_for_my_applications()
 RETURNS SETOF jobs
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
BEGIN
  IF v_uid IS NULL THEN
    RETURN;
  END IF;

  RETURN QUERY
  SELECT rec.*
  FROM public.jobs j
  CROSS JOIN LATERAL (
    SELECT public.user_may_see_job_address(j.id, v_uid) AS ok
  ) e
  -- Function-scan lateral, NOT a scalar sub-select: evaluated once per row.
  CROSS JOIN LATERAL jsonb_populate_record(
           NULL::public.jobs,
           to_jsonb(j) || jsonb_build_object(
             'location',
             CASE WHEN e.ok THEN j.location ELSE public.mask_job_location(j.location) END,
             'latitude',
             CASE WHEN e.ok THEN j.latitude ELSE ROUND(j.latitude, 2) END,
             'longitude',
             CASE WHEN e.ok THEN j.longitude ELSE ROUND(j.longitude, 2) END,
             -- Offer privacy (20260915045110): the offeree is the poster's and
             -- the offeree's business only.
             'offered_to_helper_id',
             CASE WHEN j.customer_id = v_uid OR j.offered_to_helper_id = v_uid
                  THEN j.offered_to_helper_id ELSE NULL END
           )
           -- CHANGED (JOB-154): an applicant who may not see the address yet (not the poster, not a Helpr who accepted)
           -- reads a street, phone or email typed into the job's text masked, as on Browse.
           || CASE WHEN e.ok OR j.customer_id = v_uid THEN '{}'::jsonb
              ELSE jsonb_build_object(
                'title', public.mask_guest_contact(j.title),
                'description', public.mask_guest_contact(j.description),
                'special_requirements', public.mask_guest_contact(j.special_requirements),
                'materials_note', public.mask_guest_contact(j.materials_note)
              ) END
           -- Q2742: an applicant who is not a party to the job (not its poster, its hired Helpr or a crew member who
           -- may see its address) gets none of its payment, moderation, dispute or proof columns. jobs RLS shows that
           -- applicant no row at all; this definer is the only door, and it opened every column.
           || CASE WHEN e.ok OR j.customer_id = v_uid OR j.helper_id = v_uid THEN '{}'::jsonb
              ELSE jsonb_build_object(
                'stripe_session_id', NULL,
                'stripe_payment_intent_id', NULL,
                'chargeback_evidence_due_by', NULL,
                'client_request_id', NULL,
                'flag_reasons', '[]'::jsonb,
                'removal_reason', NULL,
                'removed_by', NULL,
                'dispute_reason', NULL,
                'dispute_evidence_urls', '[]'::jsonb,
                'dispute_helper_response', NULL,
                'cancellation_reason', NULL,
                'revision_note', NULL,
                'proof_before_urls', '[]'::jsonb,
                'proof_after_urls', '[]'::jsonb,
                -- lh-authz-rls (lead 11-05): a crew's re-listed spot shows a non-party an ACCEPTED job, so its
                -- dispute, payout, cancellation and arrival state stays the parties' too.
                'disputed_by', NULL,
                'dispute_status', NULL,
                'has_active_dispute', false,
                'dispute_resolved_at', NULL,
                'disputed_at', NULL,
                'payout_scheduled_at', NULL,
                'cancellation_fee_status', NULL,
                'cancelled_by', NULL,
                'helper_arrival_near_miss_ft', NULL,
                'helper_arrival_near_miss_at', NULL
              ) END
         ) AS rec
  WHERE EXISTS (
          SELECT 1 FROM public.applications a
          WHERE a.job_id = j.id AND a.helper_id = v_uid
        )
    AND (
          j.customer_id = v_uid
          OR j.helper_id = v_uid
          OR j.status = 'open'
          -- Q1409: a pending applicant to a booked crew's re-listed spot.
          OR (j.status = 'accepted' AND j.is_group_job IS TRUE AND public.crew_spots_open(j.id) > 0)
          -- A group roster member who is not the lead. NULL-safe as above.
          OR EXISTS (
               SELECT 1 FROM public.group_job_helpers g
               WHERE g.job_id = j.id AND g.helper_id = v_uid
             )
        );
END;
$function$;
REVOKE ALL ON FUNCTION public.get_jobs_for_my_applications() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_jobs_for_my_applications() TO authenticated, service_role;
