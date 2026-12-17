-- JOB-026 (deep audit 12-03, Jobs): open_jobs_browse did not hide blocked members server-side. Only the client culled
-- a blocked poster's jobs (useDashboardData splitFeedPage, SearchPage), so a member someone blocked could still list
-- that person's open jobs with a direct REST read, while get_ranked_open_jobs and get_open_jobs_for_map already filter
-- blocks in SQL.
--
-- The view is restated from 20261208035957 (the newest definition) word for word, with one added WHERE clause: no row
-- whose poster and the caller are in a block either way. The view runs as its owner (security_invoker = false), so the
-- caller needs no grant on user_blocks. auth.uid() is NULL for a guest, so the clause matches nothing for anon and the
-- guest read is unchanged. idx_user_blocks_blocker / idx_user_blocks_blocked serve the lookup. The client cull stays.
-- Idempotent (CREATE OR REPLACE with the same column list; grants restated).
-- PGlite proof: src/test/pglite/openJobsBrowseHidesBlocked.pglite.mjs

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
  WHERE (status = 'open'::job_status OR (status = 'accepted'::job_status AND is_group_job IS TRUE AND (CASE WHEN is_group_job IS NOT TRUE OR parent_job_id IS NOT NULL THEN 0 WHEN status = 'open'::job_status OR (status = 'accepted'::job_status AND (CASE WHEN start_time IS NULL THEN ((date_needed + 1)::timestamp without time zone AT TIME ZONE 'America/Chicago') ELSE ((date_needed + start_time) AT TIME ZONE 'America/Chicago') END) > (now() + '00:15:00'::interval)) THEN GREATEST(0, COALESCE(helpers_needed, 1) - (SELECT count(*)::integer AS count FROM group_job_helpers g WHERE g.job_id = jobs.id) - (SELECT count(*)::integer AS count FROM crew_block_fees b WHERE b.job_id = jobs.id)) ELSE 0 END) > 0)) AND parent_job_id IS NULL AND (date_needed IS NULL OR (CASE WHEN start_time IS NULL THEN ((COALESCE(date_window_end, date_needed) + 1)::timestamp without time zone AT TIME ZONE 'America/Chicago') ELSE ((COALESCE(date_window_end, date_needed) + start_time) AT TIME ZONE 'America/Chicago') END) > now()) AND customer_id IS NOT NULL AND (payment_status = ANY (ARRAY['escrow'::text, 'payout_pending'::text, 'released'::text, 'held'::text])) AND (offered_to_helper_id IS NULL OR (direct_offer_status = ANY (ARRAY['declined'::text, 'expired'::text])) OR offered_to_helper_id = auth.uid()) AND (created_at <= early_access_cutoff() OR customer_id = auth.uid() OR offered_to_helper_id = auth.uid()) AND (NOT is_seed OR NOT public.seed_hidden_in_discovery()) AND (COALESCE(credential_tier, 0) = 0 OR customer_id = auth.uid() OR COALESCE(( SELECT my_credential_tier() AS my_credential_tier), 0) >= credential_tier) AND (NOT (EXISTS ( SELECT 1 FROM ban_settlement_queue q WHERE q.user_id = jobs.customer_id AND q.review_state = 'open'::text)))
    -- NEW (JOB-026): no job whose poster blocked the caller, or whom the caller blocked (as get_ranked_open_jobs and
    -- get_open_jobs_for_map already do). No session (anon) matches no row here, so guests read as before.
    AND NOT (EXISTS ( SELECT 1 FROM user_blocks b
      WHERE (b.blocker_id = auth.uid() AND b.blocked_id = jobs.customer_id)
         OR (b.blocker_id = jobs.customer_id AND b.blocked_id = auth.uid())));

-- open_jobs_browse's grants, as 20261208035957 states them.
REVOKE ALL ON public.open_jobs_browse FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.open_jobs_browse TO anon, authenticated;
