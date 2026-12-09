-- Fix queue 12-03, packet Q4-34 (Declutter reviews, seller badges). Each function is restated from its NEWEST
-- definition with only the CHANGED lines added:
--   declutter_leave_review              from 20261103055505_declutter_shops_homes_messages_not_found_is_404.sql
--   declutter_visible_reviews           from 20261102040000_declutter_review_report.sql
--   get_public_profile_stats            from 20261105171508_public_profile_stats_same_person.sql
--   declutter_seller_sold_count         from 20261108001932_last_active_band_and_seller_badge_blocks.sql
--   declutter_seller_on_time_handovers  from 20261108001932_last_active_band_and_seller_badge_blocks.sql
--   public_profile_by_handle            from 20261206142829_public_profile_declutter_reviews.sql (its /u reviews and
--                                       "N sold" keep the seller card's rules, DEC-493)
-- DEC-497: declutter_leave_review refuses a review 14 days after the handover ('review_window_closed'), the moment
--   declutter_visible_reviews makes the first one public, so the second reviewer can't read it and then answer it.
-- DEC-498: declutter_visible_reviews leaves out test data, a review between two accounts of one person and a sale
--   refunded in full (what the star rating already leaves out); the star rating and declutter_leave_review
--   ('sale_refunded') leave out a sale refunded in full too.
-- DEC-499: "N sold" and the "On-time handovers" badge stop counting test data, test buyers, the seller's own second
--   account and a sale refunded in full (free handovers still count toward the on-time badge, owner 11-07).
-- DEC-496 (part 1) / FTU-0426: a new review tells the person it is about (declutter_review_notify_reviewee, AFTER
--   INSERT on declutter_reviews), with a link that opens their own review sheet when they haven't reviewed yet.
-- "Refunded in full" is the client's refundedInFull (src/lib/declutter/refundRequests.ts): an agreed request whose
-- refund is at least declutter_full_refund_cents.
-- Proof: src/test/pglite/q434DeclutterReviewsBadges.pglite.mjs (RED with NEW_MIGRATION=skip, GREEN applied 3x).
-- MONEY: none. AUTHZ: none new (same grants; the trigger function is service_role only).
-- REPLAY-SAFE: CREATE OR REPLACE; the trigger is dropped and created again.

CREATE OR REPLACE FUNCTION public.declutter_leave_review(p_order_id uuid, p_stars integer, p_comment text, p_tags text[] DEFAULT '{}')
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  o public.declutter_orders;
  v_side text;
  v_id uuid;
  v_tags text[];
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO o FROM public.declutter_orders WHERE id = p_order_id;
  v_side := public.declutter_order_side(o.buyer_id, o.seller_id, v_uid);
  IF v_side IS NULL THEN
    RAISE EXCEPTION 'item_not_found' USING ERRCODE = 'PT404';
  END IF;
  IF o.status <> 'handed_over' THEN
    RAISE EXCEPTION 'not_handed_over' USING ERRCODE = '55000', HINT = 'Reviews open after the handover.';
  END IF;
  -- CHANGED (DEC-497): reviews close when they go public (declutter_visible_reviews: 14 days after the handover), so
  -- nobody reads the other side's review and then answers it.
  IF o.handed_over_at IS NOT NULL AND o.handed_over_at <= now() - interval '14 days' THEN
    RAISE EXCEPTION 'review_window_closed' USING ERRCODE = '55000', HINT = 'Reviews close 14 days after the handover.';
  END IF;
  -- CHANGED (DEC-498): a sale refunded in full was undone (the order stays handed_over), so it takes no review.
  IF NOT NOT EXISTS (SELECT 1 FROM public.declutter_refund_requests rr
                        JOIN public.declutter_refunds rf ON rf.id = rr.refund_id
                       WHERE rr.order_id = o.id AND rr.status = 'agreed'
                         AND rf.refund_cents >= public.declutter_full_refund_cents(o.id)) THEN
    RAISE EXCEPTION 'sale_refunded' USING ERRCODE = '55000', HINT = 'This sale was refunded in full, so it can''t be reviewed.';
  END IF;
  IF p_stars IS NULL OR p_stars NOT BETWEEN 1 AND 5 THEN
    RAISE EXCEPTION 'invalid_stars' USING ERRCODE = '22023';
  END IF;
  p_comment := NULLIF(btrim(p_comment), '');
  IF p_comment IS NOT NULL AND char_length(p_comment) > 1000 THEN
    RAISE EXCEPTION 'comment_too_long' USING ERRCODE = '22023';
  END IF;
  IF p_comment IS NOT NULL AND public.contact_leak_reason(p_comment) IS NOT NULL THEN
    RAISE EXCEPTION 'review_contact_info' USING ERRCODE = '23514',
      HINT = 'Reviews cannot include phone numbers, emails or links.';
  END IF;
  -- Q2265: each tag once, only from this side's list.
  v_tags := ARRAY(SELECT DISTINCT t FROM unnest(coalesce(p_tags, '{}')) AS t WHERE t IS NOT NULL ORDER BY t);
  IF NOT (v_tags <@ public.declutter_review_tags_for(v_side)) THEN
    RAISE EXCEPTION 'invalid_tags' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.declutter_reviews (order_id, reviewer_id, reviewee_id, reviewer_side, stars, comment, tags)
  VALUES (o.id, v_uid, CASE WHEN v_side = 'buyer' THEN o.seller_id ELSE o.buyer_id END, v_side, p_stars, p_comment, v_tags)
  ON CONFLICT (order_id, reviewer_side) DO NOTHING
  RETURNING id INTO v_id;
  IF v_id IS NULL THEN
    RAISE EXCEPTION 'already_reviewed' USING ERRCODE = '23505';
  END IF;
  RETURN v_id;
END;
$fn$;

CREATE OR REPLACE FUNCTION public.declutter_visible_reviews(p_user_id uuid)
RETURNS TABLE (id uuid, reviewer_side text, stars smallint, comment text, created_at timestamptz, tags text[])
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
  -- No order id (lh-authz-rls review 2.5); a test account's review stays hidden under the seed switch (Q552).
  SELECT r.id, r.reviewer_side, r.stars, r.comment, r.created_at, r.tags
    FROM public.declutter_reviews r
    JOIN public.declutter_orders o ON o.id = r.order_id
   WHERE r.reviewee_id = p_user_id
     AND r.removed_at IS NULL  -- A3-75: an admin removed it after a report
     AND (SELECT auth.uid()) IS NOT NULL
     AND (r.reviewer_id = (SELECT auth.uid())
          OR o.handed_over_at <= now() - interval '14 days'
          OR (SELECT count(*) FROM public.declutter_reviews r2 WHERE r2.order_id = r.order_id) = 2)
     AND (r.reviewee_id = (SELECT auth.uid()) OR r.is_seed IS NOT TRUE OR NOT (SELECT public.seed_hidden_from_caller()))
     -- CHANGED (DEC-498): the list leaves out what the star rating leaves out (get_public_profile_stats): test data
     -- (b62), a review between two accounts of one person (owner 11-05, L4), and a sale refunded in full.
     AND r.is_seed IS NOT TRUE
     AND o.is_seed IS NOT TRUE
     AND NOT public.is_test_member(r.reviewer_id)
     AND NOT public.is_test_member(r.reviewee_id)
     AND NOT public.profile_review_same_person(r.reviewer_id, r.reviewee_id)
     AND o.status = 'handed_over'
     AND NOT EXISTS (SELECT 1 FROM public.declutter_refund_requests rr
                        JOIN public.declutter_refunds rf ON rf.id = rr.refund_id
                       WHERE rr.order_id = o.id AND rr.status = 'agreed'
                         AND rf.refund_cents >= public.declutter_full_refund_cents(o.id))
   ORDER BY r.created_at DESC;
$fn$;

CREATE OR REPLACE FUNCTION public.get_public_profile_stats(p_user_ids uuid[])
 RETURNS TABLE(user_id uuid, review_count integer, avg_rating numeric, poster_review_count integer, poster_avg_rating numeric, completed_jobs_as_helper integer, completed_jobs_total integer, posted_jobs_total integer, jobs_total integer, cancelled_jobs integer, cancellation_rate numeric, on_time_sample integer, on_time_rate numeric, revision_sample integer, revision_rate numeric, repeat_client_sample integer, repeat_hire_percent numeric, is_id_verified boolean, has_stripe_account boolean, is_background_checked boolean, has_pending_credentials boolean)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  WITH target AS (
    SELECT p.user_id, p.idv_status,
           p.stripe_account_id, p.background_check_status
    FROM public.profiles p
    WHERE (p.user_id = ANY(p_user_ids) OR p.id = ANY(p_user_ids))
      AND (
        -- Public gate, character-for-character the one get_safe_profiles uses.
        (
          p.email_verified
          AND (p.ban_status IS NULL OR p.ban_status NOT IN ('temp_banned', 'permanently_banned'))
          -- Q552: the same seed clause get_safe_profiles carries.
          AND (p.is_seed IS NOT TRUE OR NOT (SELECT public.seed_hidden_from_caller()))
        )
        -- …or it is your own row. Your own preview must not lie to you while
        -- your email is unverified, which is the same reason the client keeps a
        -- self-select fallback next to get_safe_profiles.
        OR p.user_id = auth.uid()
      )
  ),
  -- Reviews this person RECEIVED that are genuinely public: published, past
  -- the anti-retaliation reveal, and not attached to a job that ended up
  -- cancelled. That last clause is the one the client used to express as
  -- `jobs!inner(status)` — a join through a table no visitor can read, which
  -- is why it silently returned zero reviews for everyone. It is a real guard,
  -- not a no-op: the status machine in 20260504152414 allows
  -- completed -> disputed -> cancelled, so an admin resolving a
  -- post-completion dispute for the poster leaves a live review on a cancelled
  -- job. Enforced here, where `jobs` is readable, instead of there.
  visible_reviews AS (
    SELECT t.user_id, r.rating, (j.customer_id = t.user_id) AS as_poster
    FROM target t
    JOIN public.reviews r ON r.reviewee_id = t.user_id
    JOIN public.jobs j ON j.id = r.job_id
    WHERE r.status = 'published'
      AND r.feedback_visible_at IS NOT NULL
      AND r.feedback_visible_at <= now()
      AND j.status <> 'cancelled'
      -- Test data never counts (b62; replaces Q552's switch-gated clause): not on a
      -- test job, not from or about a test account, for every caller, own stats too.
      AND j.is_seed IS NOT TRUE
      AND NOT public.is_test_member(r.reviewer_id)
      AND NOT public.is_test_member(r.reviewee_id)
      -- Owner 11-05 (L4): a review between two accounts of one person (the same phone) never counts.
      AND NOT public.profile_review_same_person(r.reviewer_id, r.reviewee_id)
    UNION ALL
    -- Declutter slice 4 (row 45, lead 2026-10-15): ONE star rating across job
    -- reviews and Declutter reviews. A Declutter review counts once it is
    -- public (both sides reviewed, or 14 days after the handover: the blind
    -- rule of declutter_visible_reviews); it is never a poster review.
    SELECT t.user_id, dr.stars::integer, false
    FROM target t
    JOIN public.declutter_reviews dr ON dr.reviewee_id = t.user_id
    JOIN public.declutter_orders o ON o.id = dr.order_id
    WHERE o.status = 'handed_over'
      AND (o.handed_over_at <= now() - interval '14 days'
           OR (SELECT count(*) FROM public.declutter_reviews d2 WHERE d2.order_id = dr.order_id) = 2)
      -- A3-75: a review an admin removed after a report never counts.
      AND dr.removed_at IS NULL
      -- Test data never counts (b62; replaces Q552's switch-gated clause).
      AND dr.is_seed IS NOT TRUE
      AND o.is_seed IS NOT TRUE
      AND NOT public.is_test_member(dr.reviewer_id)
      AND NOT public.is_test_member(dr.reviewee_id)
      -- Owner 11-05 (L4): the same rule for a Declutter review.
      AND NOT public.profile_review_same_person(dr.reviewer_id, dr.reviewee_id)
      -- CHANGED (DEC-498): a sale refunded in full was undone, so its review never counts.
      AND NOT EXISTS (SELECT 1 FROM public.declutter_refund_requests rr
                        JOIN public.declutter_refunds rf ON rf.id = rr.refund_id
                       WHERE rr.order_id = o.id AND rr.status = 'agreed'
                         AND rf.refund_cents >= public.declutter_full_refund_cents(o.id))
  ),
  review_agg AS (
    SELECT
      t.user_id,
      COUNT(v.rating)::integer AS review_count,
      ROUND(AVG(v.rating)::numeric, 2) AS avg_rating,
      COUNT(v.rating) FILTER (WHERE v.as_poster)::integer AS poster_review_count,
      ROUND(AVG(v.rating) FILTER (WHERE v.as_poster)::numeric, 2) AS poster_avg_rating
    FROM target t
    LEFT JOIN visible_reviews v ON v.user_id = t.user_id
    GROUP BY t.user_id
  ),
  -- Job counts. `jobs_total` / `cancelled_jobs` deliberately span BOTH sides
  -- of the marketplace, matching the combined denominator the profile card has
  -- always shown ("Cancelled · 3 of 12 jobs").
  job_agg AS (
    SELECT
      t.user_id,
      -- The Helpr side: the single Helpr, or (Q728) a crew member, who is joined
      -- below through the roster and is never the job's poster.
      COUNT(*) FILTER (WHERE j.customer_id IS DISTINCT FROM t.user_id AND j.status = 'completed')::integer AS completed_as_helper,
      COUNT(DISTINCT j.id) FILTER (WHERE j.status = 'completed')::integer AS completed_total,
      -- Owner 10-31 ("expired jobs I post must never be visible to other users"):
      -- an unfilled expired listing is not counted as posted or as a job either.
      -- A LEFT JOIN row with no job still counts in jobs_total as before (the
      -- expression is false for it, so NOT(...) keeps it).
      COUNT(*) FILTER (WHERE j.customer_id = t.user_id
        AND NOT (j.status = 'cancelled' AND j.helper_id IS NULL AND j.cancelled_by IS NULL AND COALESCE(j.cancellation_reason, '') LIKE 'Job listing expired%'))::integer AS posted_total,
      COUNT(*) FILTER (WHERE NOT (j.status = 'cancelled' AND j.helper_id IS NULL AND j.cancelled_by IS NULL AND COALESCE(j.cancellation_reason, '') LIKE 'Job listing expired%'))::integer AS jobs_total,
      -- Owner 10-31: a listing that expired with no Helpr (auto-expire-jobs'
      -- fixed reason) is NOT a cancellation, so it never counts here. cancelled_by
      -- IS NULL is the sweep's real marker: auto-expire-jobs never sets it and
      -- poster_cancel_job always does, so a poster who types that reason still counts.
      COUNT(*) FILTER (WHERE j.status = 'cancelled'
        AND NOT (j.helper_id IS NULL AND j.cancelled_by IS NULL AND COALESCE(j.cancellation_reason, '') LIKE 'Job listing expired%'))::integer AS cancelled_jobs
    FROM target t
    LEFT JOIN public.jobs j
      ON (j.customer_id = t.user_id OR j.helper_id = t.user_id
      -- Q728: a crew has no lead (Q407), so a crew member's jobs are found
      -- through the roster.
      OR (j.is_group_job IS TRUE AND EXISTS (
            SELECT 1 FROM public.group_job_helpers g WHERE g.job_id = j.id AND g.helper_id = t.user_id)))
      -- Test data never counts (b62). Inside the ON, so a member with no real
      -- jobs still gets their row.
      AND j.is_seed IS NOT TRUE
      AND NOT public.is_test_member(j.customer_id)
      AND NOT public.is_test_member(t.user_id)
    GROUP BY t.user_id
  ),
  -- Timing, over this person's ENTIRE completed helper history. The client
  -- version capped its sample at the 50 most recent rows purely because that
  -- was one page of a `select`; there is no reason to throw away the rest here.
  -- Q731(a), 2026-10-05: every completed job this person WORKED, the single
  -- Helpr's and (a crew has no lead, Q407) each crew job they were on, with
  -- the member's OWN arrival stamp from the roster. Timing and repeat-client
  -- both read this one set, so neither can drop crews again.
  worked AS (
    SELECT t.user_id, j.id AS job_id, j.customer_id, j.revision_count, j.helper_arrived_at,
           j.date_needed, j.start_time
    FROM target t
    JOIN public.jobs j ON j.helper_id = t.user_id AND j.status = 'completed'
      -- Test data never counts (b62).
      AND j.is_seed IS NOT TRUE AND NOT public.is_test_member(j.customer_id) AND NOT public.is_test_member(t.user_id)
    UNION ALL
    SELECT t.user_id, j.id, j.customer_id, j.revision_count, g.helper_arrived_at,
           j.date_needed, j.start_time
    FROM target t
    JOIN public.group_job_helpers g ON g.helper_id = t.user_id
    JOIN public.jobs j ON j.id = g.job_id AND j.is_group_job IS TRUE AND j.status = 'completed'
      AND j.is_seed IS NOT TRUE AND NOT public.is_test_member(j.customer_id) AND NOT public.is_test_member(t.user_id)
  ),
  -- Timing, over this person's ENTIRE completed helper history. The client
  -- version capped its sample at the 50 most recent rows purely because that
  -- was one page of a `select`; there is no reason to throw away the rest here.
  timing AS (
    SELECT
      w.user_id,
      w.revision_count,
      w.helper_arrived_at,
      -- date_needed + start_time are wall-clock LOUISIANA time, not UTC.
      ((w.date_needed::date + COALESCE(w.start_time::text, '00:00')::time)
        AT TIME ZONE 'America/Chicago') AS scheduled_at
    FROM worked w
  ),
  timing_agg AS (
    SELECT
      t.user_id,
      COUNT(ti.revision_count)::integer AS revision_sample,
      COUNT(*) FILTER (WHERE COALESCE(ti.revision_count, 0) > 0)::integer AS revised,
      COUNT(*) FILTER (WHERE ti.helper_arrived_at IS NOT NULL AND ti.scheduled_at IS NOT NULL)::integer AS on_time_sample,
      -- 10-minute grace, carried over verbatim: "on time" is a humane window,
      -- not a stopwatch.
      COUNT(*) FILTER (
        WHERE ti.helper_arrived_at IS NOT NULL
          AND ti.scheduled_at IS NOT NULL
          AND ti.helper_arrived_at <= ti.scheduled_at + interval '10 minutes'
      )::integer AS on_time_hits
    FROM target t
    LEFT JOIN timing ti ON ti.user_id = t.user_id
    GROUP BY t.user_id
  ),
  -- Repeat hire: share of this helper's distinct completed-job clients who
  -- came back. Same arithmetic as get_user_repeat_hire_percent (20260612470000),
  -- now with a sample size attached so the caller can refuse to publish it.
  repeat_clients AS (
    SELECT w.user_id, w.customer_id, COUNT(*) AS jobs_together
    FROM worked w
    WHERE w.customer_id IS NOT NULL
    GROUP BY w.user_id, w.customer_id
  ),
  repeat_agg AS (
    SELECT
      t.user_id,
      COUNT(rc.customer_id)::integer AS client_sample,
      COUNT(rc.customer_id) FILTER (WHERE rc.jobs_together > 1)::integer AS returning_clients
    FROM target t
    LEFT JOIN repeat_clients rc ON rc.user_id = t.user_id
    GROUP BY t.user_id
  ),
  cred_agg AS (
    SELECT t.user_id,
           EXISTS (
             SELECT 1 FROM public.helper_credentials hc
             WHERE hc.user_id = t.user_id AND hc.status = 'submitted'
           ) AS has_pending
    FROM target t
  )
  SELECT
    t.user_id,
    ra.review_count,
    -- NULL, never 0.0, when there is nothing to average. A zero average is a
    -- terrible review; "no reviews" is not.
    CASE WHEN ra.review_count > 0 THEN ra.avg_rating END,
    ra.poster_review_count,
    -- 3 poster reviews minimum — the floor the card already applied.
    CASE WHEN ra.poster_review_count >= 3 THEN ra.poster_avg_rating END,
    ja.completed_as_helper,
    ja.completed_total,
    ja.posted_total,
    ja.jobs_total,
    ja.cancelled_jobs,
    CASE WHEN ja.jobs_total >= 5
      THEN ROUND(100.0 * ja.cancelled_jobs / ja.jobs_total, 1) END,
    ta.on_time_sample,
    CASE WHEN ta.on_time_sample >= 5
      THEN ROUND(100.0 * ta.on_time_hits / ta.on_time_sample, 1) END,
    ta.revision_sample,
    CASE WHEN ta.revision_sample >= 5
      THEN ROUND(100.0 * ta.revised / ta.revision_sample, 1) END,
    rpa.client_sample,
    -- The 100%-from-one-client fix. 0% here is a genuine measurement across at
    -- least three clients and is published as such.
    CASE WHEN rpa.client_sample >= 3
      THEN ROUND(100.0 * rpa.returning_clients / rpa.client_sample) END,
    -- The "ID verified" BADGE (owner 2026-10-21): Stripe Identity only, the
    -- same expression get_safe_profiles.is_id_verified uses. A badge, not a gate.
    (t.idv_status IS NOT DISTINCT FROM 'verified'),
    (t.stripe_account_id IS NOT NULL),
    (t.background_check_status = 'verified'),
    ca.has_pending
  FROM target t
  JOIN review_agg ra ON ra.user_id = t.user_id
  JOIN job_agg    ja ON ja.user_id = t.user_id
  JOIN timing_agg ta ON ta.user_id = t.user_id
  JOIN repeat_agg rpa ON rpa.user_id = t.user_id
  JOIN cred_agg   ca ON ca.user_id = t.user_id;
$function$;

CREATE OR REPLACE FUNCTION public.declutter_seller_sold_count(p_seller_id uuid)
RETURNS integer
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
BEGIN
  PERFORM public.require_feature('declutter');
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  IF p_seller_id IS NULL THEN
    RETURN 0;
  END IF;
  IF COALESCE((SELECT p.is_seed FROM public.profiles p WHERE p.user_id = p_seller_id), false)
     AND public.seed_hidden_for(v_uid) THEN
    RETURN 0;
  END IF;
  -- 11-07: a seller the caller has a block with (either way), or who is suspended or removed, reads 0.
  IF NOT EXISTS (SELECT 1 FROM public.profiles p
                  WHERE p.user_id = p_seller_id
                    AND NOT (COALESCE(p.ban_status, 'active') IN ('banned', 'permanently_banned')
                             OR (COALESCE(p.ban_status, 'active') = 'temp_banned' AND (p.auto_suspended_until IS NULL OR p.auto_suspended_until > now())))
                    AND p.under_13_blocked_at IS NULL)
     OR EXISTS (SELECT 1 FROM public.user_blocks b
                 WHERE (b.blocker_id = v_uid AND b.blocked_id = p_seller_id)
                    OR (b.blocker_id = p_seller_id AND b.blocked_id = v_uid)) THEN
    RETURN 0;
  END IF;
  RETURN (SELECT count(*)::integer
            FROM public.declutter_orders o
            JOIN public.declutter_cart_items c ON c.order_id = o.id
           WHERE o.seller_id = p_seller_id AND o.status = 'handed_over' AND c.price_cents > 0
             -- CHANGED (DEC-499): not test data, not a test buyer, not the seller's own second account
             -- (the pickup count's rule, declutter_seller_pickup_count), and not a sale refunded in full.
             AND o.is_seed IS NOT TRUE
             AND o.buyer_id IS NOT NULL
             AND NOT public.is_test_member(o.buyer_id)
             AND NOT public.profile_review_same_person(o.buyer_id, o.seller_id)
             AND NOT EXISTS (SELECT 1 FROM public.declutter_refund_requests rr
                        JOIN public.declutter_refunds rf ON rf.id = rr.refund_id
                       WHERE rr.order_id = o.id AND rr.status = 'agreed'
                         AND rf.refund_cents >= public.declutter_full_refund_cents(o.id)));
END;
$fn$;

CREATE OR REPLACE FUNCTION public.declutter_seller_on_time_handovers(p_seller_id uuid)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
BEGIN
  PERFORM public.require_feature('declutter');
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  IF p_seller_id IS NULL THEN
    RETURN false;
  END IF;
  IF COALESCE((SELECT p.is_seed FROM public.profiles p WHERE p.user_id = p_seller_id), false)
     AND public.seed_hidden_for(v_uid) THEN
    RETURN false;
  END IF;
  -- 11-07: a seller the caller has a block with (either way), or who is suspended or removed, reads false.
  IF NOT EXISTS (SELECT 1 FROM public.profiles p
                  WHERE p.user_id = p_seller_id
                    AND NOT (COALESCE(p.ban_status, 'active') IN ('banned', 'permanently_banned')
                             OR (COALESCE(p.ban_status, 'active') = 'temp_banned' AND (p.auto_suspended_until IS NULL OR p.auto_suspended_until > now())))
                    AND p.under_13_blocked_at IS NULL)
     OR EXISTS (SELECT 1 FROM public.user_blocks b
                 WHERE (b.blocker_id = v_uid AND b.blocked_id = p_seller_id)
                    OR (b.blocker_id = p_seller_id AND b.blocked_id = v_uid)) THEN
    RETURN false;
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.declutter_strikes s
     WHERE s.user_id = p_seller_id
       AND s.offender_side = 'seller'
       AND s.reason IN ('seller_no_show', 'item_gone_after_sale', 'not_as_described')
       AND s.removed_at IS NULL
       AND s.given_at > now() - interval '365 days'
  ) THEN
    RETURN false;
  END IF;
  RETURN (SELECT count(*) >= 5
            FROM public.declutter_orders o
           WHERE o.seller_id = p_seller_id
             AND o.status = 'handed_over'
             AND o.closed_at > now() - interval '365 days'
             -- CHANGED (DEC-499): not test data, not a test buyer, not the seller's own second account
             -- (the pickup count's rule, declutter_seller_pickup_count), and not a sale refunded in full.
             AND o.is_seed IS NOT TRUE
             AND o.buyer_id IS NOT NULL
             AND NOT public.is_test_member(o.buyer_id)
             AND NOT public.profile_review_same_person(o.buyer_id, o.seller_id)
             AND NOT EXISTS (SELECT 1 FROM public.declutter_refund_requests rr
                        JOIN public.declutter_refunds rf ON rf.id = rr.refund_id
                       WHERE rr.order_id = o.id AND rr.status = 'agreed'
                         AND rf.refund_cents >= public.declutter_full_refund_cents(o.id)));
END;
$fn$;

CREATE OR REPLACE FUNCTION public.public_profile_by_handle(p_handle text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
SET "TimeZone" TO 'America/Chicago'
AS $function$
DECLARE
  v_handle text := lower(btrim(coalesce(p_handle, '')));
  v_p record;
  v_stats jsonb;
  v_listings jsonb;
  v_jobs jsonb;
  v_reviews jsonb;
  v_categories jsonb;
  v_done integer;
  v_wanted jsonb;
  v_declutter boolean;
  v_wanted_on boolean;
  v_listing_count integer;
  v_job_count integer;
  v_review_total integer;
  v_review_avg numeric;
  v_poster_reviews jsonb;
  v_poster_total integer;
  v_poster_avg numeric;
  v_blocked_by_me boolean;
  v_dc_reviews jsonb;
  v_dc_total integer;
  v_dc_avg numeric;
  v_dc_buyer_total integer;
  v_dc_buyer_avg numeric;
  v_dc_seller_total integer;
  v_dc_seller_avg numeric;
  v_dc_sold integer;
BEGIN
  IF v_handle = '' OR length(v_handle) > 30 THEN
    RETURN NULL;
  END IF;

  SELECT p.user_id, p.full_name, p.avatar_url, p.created_at, p.handle, p.show_in_search,
         p.bio, p.location, p.skills, p.portfolio_urls,
         p.is_licensed, p.license_status, p.is_insured, p.insurance_status, p.business_name INTO v_p
    FROM public.profiles p
   WHERE p.handle = v_handle
      OR (p.handle IS NOT NULL
          AND p.user_id = (SELECT r.user_id FROM public.profile_handles_retired r
                            WHERE r.handle = v_handle AND r.user_id IS NOT NULL))
   ORDER BY (p.handle = v_handle) DESC
   LIMIT 1;
  IF v_p.user_id IS NULL THEN
    RETURN NULL;
  END IF;
  -- Review 2026-11-01: banned in any form, deleted, unverified, seed, test or under 18 -> no page.
  -- DEC-494 (fix queue 12-03 Q1-07): Declutter strikes no longer hide the page (Terms: "Declutter strikes never
  -- affect your jobs"). Their listings and Wanted posts already drop out below (declutter_seller_hidden, live only).
  IF NOT EXISTS (SELECT 1 FROM public.profiles p
                  WHERE p.user_id = v_p.user_id
                    AND p.email_verified
                    AND p.ban_status IS DISTINCT FROM 'banned'
                    AND p.ban_status IS DISTINCT FROM 'temp_banned'
                    AND p.ban_status IS DISTINCT FROM 'permanently_banned'
                    AND p.is_seed IS NOT TRUE
                    AND p.anonymized_at IS NULL)
     OR COALESCE(public.member_under_18(v_p.user_id), true)
     OR public.is_test_member(v_p.user_id) THEN
    RETURN NULL;
  END IF;

  -- FTU-0208: the viewer blocked this member. Only that direction is ever told (never "they blocked you"); the page
  -- then shows the hidden card with Unblock, as /user does (owner's Q367 rule). A guest is never blocking anyone.
  v_blocked_by_me := (SELECT auth.uid()) IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.user_blocks b WHERE b.blocker_id = (SELECT auth.uid()) AND b.blocked_id = v_p.user_id);

  SELECT jsonb_build_object(
           'review_count', s.review_count,
           'avg_rating', s.avg_rating,
           'completed_jobs_as_helper', s.completed_jobs_as_helper,
           'completed_jobs_total', s.completed_jobs_total,
           'posted_jobs_total', s.posted_jobs_total,
           'on_time_rate', s.on_time_rate,
           'repeat_hire_percent', s.repeat_hire_percent,
           'is_id_verified', s.is_id_verified,
           'is_background_checked', s.is_background_checked)
    INTO v_stats
    FROM public.get_public_profile_stats(ARRAY[v_p.user_id]) s
   WHERE s.user_id = v_p.user_id
   LIMIT 1;

  v_declutter := public.declutter_open_to_guests();
  -- Wanted posts only while their own switch is open to everyone too (it is testers-only until then).
  v_wanted_on := v_declutter AND EXISTS (SELECT 1 FROM public.feature_switches s
                                          WHERE s.key = 'declutter_wanted' AND s.audience = 'everyone');

  SELECT coalesce(jsonb_agg(x ORDER BY x->>'live_at' DESC), '[]'::jsonb) INTO v_listings
    FROM (
      SELECT jsonb_build_object(
               'id', i.id,
               'title', i.title,
               'price_cents', i.current_price_cents,
               'area_label', i.area_label,
               'live_at', coalesce(i.live_at, i.created_at),
               'photo_id', (SELECT ph.id FROM public.declutter_item_photos ph
                             WHERE ph.item_id = i.id ORDER BY ph.position LIMIT 1)) AS x
        FROM public.declutter_items i
       WHERE v_declutter
         AND i.seller_id = v_p.user_id
         AND i.status = 'live'
         AND NOT i.seller_hidden
         AND i.is_seed IS NOT TRUE
         AND NOT public.declutter_seller_out(v_p.user_id)
         -- Q2809: one rule for the whole page. A signed-in viewer in a block with the page's owner, either
         -- direction, gets none of their items (and listing_count 0, counted under the same rule). A guest matches
         -- no row.
         AND NOT EXISTS (
           SELECT 1 FROM public.user_blocks b
            WHERE (b.blocker_id = (SELECT auth.uid()) AND b.blocked_id = i.seller_id)
               OR (b.blocker_id = i.seller_id AND b.blocked_id = (SELECT auth.uid()))
         )
       ORDER BY coalesce(i.live_at, i.created_at) DESC
       LIMIT 500
    ) l;

  -- Owner request 11-05 ("the link doesn't show all items listed"): the page said nothing past the first 24. Every
  -- live item now comes back (500 at most; 201 measured at 4 ms on prod), and the true count under the same rules.
  SELECT count(*)::integer INTO v_listing_count
    FROM public.declutter_items i
   WHERE v_declutter
     AND i.seller_id = v_p.user_id
     AND i.status = 'live'
     AND NOT i.seller_hidden
     AND i.is_seed IS NOT TRUE
     AND NOT public.declutter_seller_out(v_p.user_id)
     AND NOT EXISTS (
       SELECT 1 FROM public.user_blocks b
        WHERE (b.blocker_id = (SELECT auth.uid()) AND b.blocked_id = i.seller_id)
           OR (b.blocker_id = i.seller_id AND b.blocked_id = (SELECT auth.uid()))
     );

  SELECT coalesce(jsonb_agg(x ORDER BY x->>'date_needed'), '[]'::jsonb) INTO v_jobs
    FROM (
      SELECT jsonb_build_object(
               'id', j.id,
               -- Guest copy (20261114234033): a signed-out caller reads the title with contact details masked.
               'title', CASE WHEN (SELECT auth.uid()) IS NULL THEN public.mask_guest_contact(j.title) ELSE j.title END,
               'category', j.category::text,
               'town', public.mask_job_location(j.location),
               'budget', j.budget,
               'date_needed', j.date_needed,
               -- FTU-0199: what Search and Browse price a job from (searchJobPrice), so the page shows the same number.
               -- customer_id only to the job's own poster (their own page): it is what makes their price the budget.
               'pricing_mode', j.pricing_mode,
               'urgent_fee', j.urgent_fee,
               'is_group_job', j.is_group_job,
               'helpers_needed', j.helpers_needed,
               'helper_fee_flat_cents', j.helper_fee_flat_cents,
               'helper_fee_percent', j.helper_fee_percent,
               'customer_id', CASE WHEN j.customer_id = (SELECT auth.uid()) THEN j.customer_id END) AS x
        FROM public.jobs j
       WHERE j.customer_id = v_p.user_id
         AND j.status = 'open'
         AND j.parent_job_id IS NULL
         AND j.is_seed IS NOT TRUE
         AND j.payment_status = ANY (ARRAY['escrow'::text, 'payout_pending'::text, 'released'::text, 'held'::text])
         AND COALESCE(j.credential_tier, 0) = 0
         AND j.date_needed IS NOT NULL
         AND public.job_offer_cutoff(COALESCE(j.date_window_end, j.date_needed), j.start_time) > now()
         AND (j.expires_at IS NULL OR j.expires_at > now())
         AND (j.offered_to_helper_id IS NULL OR j.direct_offer_status IS DISTINCT FROM 'pending')
         AND NOT EXISTS (SELECT 1 FROM public.ban_settlement_queue q
                          WHERE q.user_id = j.customer_id AND q.review_state = 'open')
         -- Blocks, either direction (20261115064940): a signed-in viewer the page's owner blocked, or who blocked the
         -- owner, gets no open jobs (and job_count 0, counted from this list). A guest matches no row.
         AND NOT EXISTS (
           SELECT 1 FROM public.user_blocks b
            WHERE (b.blocker_id = (SELECT auth.uid()) AND b.blocked_id = j.customer_id)
               OR (b.blocker_id = j.customer_id AND b.blocked_id = (SELECT auth.uid()))
         )
       ORDER BY j.date_needed
       LIMIT 100
    ) o;
  v_job_count := jsonb_array_length(v_jobs);

  SELECT count(*)::integer,
         coalesce(jsonb_agg(DISTINCT j.category::text) FILTER (WHERE j.category IS NOT NULL), '[]'::jsonb)
    INTO v_done, v_categories
    FROM public.jobs j
   WHERE j.helper_id = v_p.user_id
     AND j.status = 'completed'
     AND j.is_seed IS NOT TRUE
     AND NOT public.is_test_member(j.customer_id);

  -- Re-review 2026-11-01: the list is read here, not through get_public_profile_reviews, whose seed rule reads the
  -- caller (seed_hidden_from_caller), so test reviews showed to an admin, to test accounts, and to everyone while
  -- the seed switch is off. Same rules as the stats' review count (get_public_profile_stats.visible_reviews):
  -- published and visible, not on a cancelled or seed job, not from or about a test member; for every caller.
  -- FTU-0198: each review is built once and goes to the list of its side.
  SELECT coalesce(jsonb_agg(o.obj ORDER BY o.created_at DESC) FILTER (WHERE o.side = 'helpr'), '[]'::jsonb),
         coalesce(jsonb_agg(o.obj ORDER BY o.created_at DESC) FILTER (WHERE o.side = 'poster'), '[]'::jsonb)
    INTO v_reviews, v_poster_reviews
    FROM (SELECT r.created_at, r.side, jsonb_build_object(
           'rating', r.rating,
           'feedback', r.feedback,
           'created_at', r.created_at,
           'reviewer_name', public.member_display_name(r.reviewer_full_name),
           'job_category', r.job_category,
           'response_text', r.response_text,
           'response_at', r.response_at,
           'side', r.side) AS obj
    FROM (
      SELECT rv.rating, public.review_text(rv.feedback, rv.tags) AS feedback, rv.created_at, rv.response_text, rv.response_at, j.category::text AS job_category,
             -- FTU-0198: a review the member got as the job's poster is 'poster'; any other (the hired Helpr, or one
             -- of a group job's Helprs) is 'helpr'. Both directions share the reviews table.
             CASE WHEN rv.reviewee_id = j.customer_id THEN 'poster' ELSE 'helpr' END AS side,
             -- The reviewer's public name only under the same rules as a page of their own (review 2026-11-01):
             -- verified, never banned in any form, not out of Declutter, not deleted, not under 18; else "A neighbor".
             (SELECT rp.full_name FROM public.profiles rp
               WHERE rp.user_id = rv.reviewer_id
                 AND rp.email_verified
                 AND rp.ban_status IS DISTINCT FROM 'banned'
                 AND rp.ban_status IS DISTINCT FROM 'temp_banned'
                 AND rp.ban_status IS DISTINCT FROM 'permanently_banned'
                 AND rp.anonymized_at IS NULL
                 AND NOT public.declutter_member_out(rp.user_id)
                 AND NOT COALESCE(public.member_under_18(rp.user_id), true)
               LIMIT 1) AS reviewer_full_name
        FROM public.reviews rv
        JOIN public.jobs j ON j.id = rv.job_id
       WHERE rv.reviewee_id = v_p.user_id
         AND rv.status = 'published'
         AND rv.feedback_visible_at IS NOT NULL
         AND rv.feedback_visible_at <= now()
         AND j.status <> 'cancelled'
         AND j.is_seed IS NOT TRUE
         AND NOT public.is_test_member(rv.reviewer_id)
         AND NOT public.is_test_member(rv.reviewee_id)
         AND NOT public.profile_review_same_person(rv.reviewer_id, rv.reviewee_id)
       ORDER BY rv.created_at DESC
       LIMIT 100
    ) r) o;

  -- Owner 11-05 (L4): a review between two accounts of one person (the same phone) never shows and never counts.
  -- M2: the true total under the list's own rules, and the stars from the same rows, so count, stars and list agree.
  -- FTU-0198: one total and stars per side; the page's trust line and the link card read the Helpr side.
  SELECT count(*) FILTER (WHERE rt.reviewee_id IS DISTINCT FROM jt.customer_id)::integer,
         round((avg(rt.rating) FILTER (WHERE rt.reviewee_id IS DISTINCT FROM jt.customer_id))::numeric, 2),
         count(*) FILTER (WHERE rt.reviewee_id = jt.customer_id)::integer,
         round((avg(rt.rating) FILTER (WHERE rt.reviewee_id = jt.customer_id))::numeric, 2)
    INTO v_review_total, v_review_avg, v_poster_total, v_poster_avg
    FROM public.reviews rt
    JOIN public.jobs jt ON jt.id = rt.job_id
   WHERE rt.reviewee_id = v_p.user_id
     AND rt.status = 'published'
     AND rt.feedback_visible_at IS NOT NULL
     AND rt.feedback_visible_at <= now()
     AND jt.status <> 'cancelled'
     AND jt.is_seed IS NOT TRUE
     AND NOT public.is_test_member(rt.reviewer_id)
     AND NOT public.is_test_member(rt.reviewee_id)
     AND NOT public.profile_review_same_person(rt.reviewer_id, rt.reviewee_id);

  -- DEC-493 (fix queue 12-03 Q1-07): the member's Declutter reviews, under get_public_profile_stats' Declutter rules.
  WITH dr AS (
    SELECT r.id, r.reviewer_side, r.stars, r.comment, r.created_at, r.tags
      FROM public.declutter_reviews r
      JOIN public.declutter_orders o ON o.id = r.order_id
     WHERE v_declutter
       AND r.reviewee_id = v_p.user_id
       AND o.status = 'handed_over'
       AND (o.handed_over_at <= now() - interval '14 days'
            OR (SELECT count(*) FROM public.declutter_reviews d2 WHERE d2.order_id = r.order_id) = 2)
       AND r.removed_at IS NULL
       AND r.is_seed IS NOT TRUE
       AND o.is_seed IS NOT TRUE
       AND NOT public.is_test_member(r.reviewer_id)
       AND NOT public.is_test_member(r.reviewee_id)
       AND NOT public.profile_review_same_person(r.reviewer_id, r.reviewee_id)
       -- CHANGED (DEC-498): get_public_profile_stats' new rule: a sale refunded in full never counts.
       AND NOT EXISTS (SELECT 1 FROM public.declutter_refund_requests rr
                        JOIN public.declutter_refunds rf ON rf.id = rr.refund_id
                       WHERE rr.order_id = o.id AND rr.status = 'agreed'
                         AND rf.refund_cents >= public.declutter_full_refund_cents(o.id))
  )
  SELECT count(*)::integer,
         round(avg(dr.stars)::numeric, 2),
         count(*) FILTER (WHERE dr.reviewer_side = 'buyer')::integer,
         round((avg(dr.stars) FILTER (WHERE dr.reviewer_side = 'buyer'))::numeric, 2),
         count(*) FILTER (WHERE dr.reviewer_side = 'seller')::integer,
         round((avg(dr.stars) FILTER (WHERE dr.reviewer_side = 'seller'))::numeric, 2),
         coalesce((SELECT jsonb_agg(n.obj ORDER BY n.created_at DESC, n.id)
                     FROM (SELECT d.created_at, d.id, jsonb_build_object(
                                    'id', d.id,
                                    'side', d.reviewer_side,
                                    'stars', d.stars,
                                    -- A guest reads the comment with contact details masked, as a job's title.
                                    'comment', CASE WHEN (SELECT auth.uid()) IS NULL THEN public.mask_guest_contact(d.comment)
                                                    ELSE d.comment END,
                                    'created_at', d.created_at,
                                    'tags', to_jsonb(coalesce(d.tags, ARRAY[]::text[]))) AS obj
                             FROM dr d
                            ORDER BY d.created_at DESC, d.id
                            LIMIT 20) n), '[]'::jsonb)
    INTO v_dc_total, v_dc_avg, v_dc_buyer_total, v_dc_buyer_avg, v_dc_seller_total, v_dc_seller_avg, v_dc_reviews
    FROM dr;

  -- "N sold": declutter_seller_sold_count's rule (paid lines on handed-over orders); 0 across a block either way, as
  -- the page's listings.
  SELECT count(*)::integer INTO v_dc_sold
    FROM public.declutter_orders o
    JOIN public.declutter_cart_items c ON c.order_id = o.id
   WHERE v_declutter
     AND o.seller_id = v_p.user_id
     AND o.status = 'handed_over'
     AND c.price_cents > 0
     -- CHANGED (DEC-499): not test data, not a test buyer, not the seller's own second account
     -- (the pickup count's rule, declutter_seller_pickup_count), and not a sale refunded in full.
     AND o.is_seed IS NOT TRUE
     AND o.buyer_id IS NOT NULL
     AND NOT public.is_test_member(o.buyer_id)
     AND NOT public.profile_review_same_person(o.buyer_id, o.seller_id)
     AND NOT EXISTS (SELECT 1 FROM public.declutter_refund_requests rr
                JOIN public.declutter_refunds rf ON rf.id = rr.refund_id
               WHERE rr.order_id = o.id AND rr.status = 'agreed'
                 AND rf.refund_cents >= public.declutter_full_refund_cents(o.id))
     AND NOT EXISTS (
       SELECT 1 FROM public.user_blocks b
        WHERE (b.blocker_id = (SELECT auth.uid()) AND b.blocked_id = v_p.user_id)
           OR (b.blocker_id = v_p.user_id AND b.blocked_id = (SELECT auth.uid()))
     );

  SELECT coalesce(jsonb_agg(x ORDER BY x->>'created_at' DESC), '[]'::jsonb) INTO v_wanted
    FROM (
      SELECT jsonb_build_object(
               'id', w.id,
               'what', w.what,
               'category', w.category,
               'max_price_cents', w.max_price_cents,
               'created_at', w.created_at) AS x
        FROM public.declutter_wanted w
       WHERE v_wanted_on
         AND w.user_id = v_p.user_id
         AND w.status = 'open'
         AND w.public
         AND w.removed_at IS NULL
         AND w.expires_at > now()
         AND w.is_seed IS NOT TRUE
         -- The same poster rules as the Wanted browse (20261030225143).
         AND NOT public.declutter_member_out(w.user_id)
         AND NOT public.member_under_18(w.user_id)
         AND NOT public.declutter_seller_hidden(w.user_id)
         -- Q2809: the same block rule as the jobs and items lists.
         AND NOT EXISTS (
           SELECT 1 FROM public.user_blocks b
            WHERE (b.blocker_id = (SELECT auth.uid()) AND b.blocked_id = w.user_id)
               OR (b.blocker_id = w.user_id AND b.blocked_id = (SELECT auth.uid()))
         )
       ORDER BY w.created_at DESC
       LIMIT 100
    ) wq;

  RETURN jsonb_build_object(
    'handle', v_p.handle,
    'name', public.member_display_name(v_p.full_name),
    'photo_url', v_p.avatar_url,
    'member_since', v_p.created_at,
    -- Owner request 11-05 ("it should be a full profile showing everything"): the fields get_safe_profiles already
    -- gives any caller, signed out included, under the same rules: bio, town (profiles.location holds a town name),
    -- skills, Recent work photos (public avatars bucket), and the license/insurance badges; the business name only
    -- with a verified badge, exactly as get_safe_profiles.
    'bio', nullif(btrim(coalesce(v_p.bio, '')), ''),
    'town', nullif(btrim(coalesce(v_p.location, '')), ''),
    'skills', nullif(btrim(coalesce(v_p.skills, '')), ''),
    'portfolio_urls', to_jsonb(coalesce(v_p.portfolio_urls, ARRAY[]::text[])),
    'licensed', (v_p.is_licensed AND v_p.license_status = 'verified'),
    'insured', (v_p.is_insured AND v_p.insurance_status = 'verified'),
    'business_name', CASE
                       WHEN (v_p.is_licensed AND v_p.license_status = 'verified')
                         OR (v_p.is_insured AND v_p.insurance_status = 'verified')
                       THEN v_p.business_name
                     END,
    'listing_count', coalesce(v_listing_count, 0),
    'show_in_search', coalesce(v_p.show_in_search, false),
    'job_count', coalesce(v_job_count, 0),
    -- The page's count and stars are this page's reviews (same-person ones out), not get_public_profile_stats' own.
    -- FTU-0198: the Helpr side only, so a member reviewed only as a poster has no Helpr rating.
    'stats', coalesce(v_stats, '{}'::jsonb)
             || jsonb_build_object('review_count', coalesce(v_review_total, 0), 'avg_rating', v_review_avg),
    'listings', v_listings,
    'jobs', v_jobs,
    'helpr', jsonb_build_object('jobs_done', v_done, 'categories', v_categories, 'reviews', v_reviews,
                               'review_total', coalesce(v_review_total, 0)),
    'poster', jsonb_build_object('reviews', v_poster_reviews, 'review_total', coalesce(v_poster_total, 0),
                                'avg_rating', v_poster_avg),
    'blocked_by_me', coalesce(v_blocked_by_me, false),
    -- FTU-0208: the member's id only to the one who blocked them (they already have it), for the page's Unblock.
    'blocked_user_id', CASE WHEN v_blocked_by_me THEN v_p.user_id END,
    'wanted', v_wanted,
    -- DEC-493: Declutter reviews and "N sold" (rules above). No reviewer ids or names.
    'declutter', jsonb_build_object(
      'sold', coalesce(v_dc_sold, 0),
      'review_total', coalesce(v_dc_total, 0),
      'avg_rating', v_dc_avg,
      'buyer_total', coalesce(v_dc_buyer_total, 0),
      'buyer_avg', v_dc_buyer_avg,
      'seller_total', coalesce(v_dc_seller_total, 0),
      'seller_avg', v_dc_seller_avg,
      'reviews', coalesce(v_dc_reviews, '[]'::jsonb)));
END;
$function$;
REVOKE ALL ON FUNCTION public.public_profile_by_handle(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.public_profile_by_handle(text) TO anon, authenticated, service_role;

-- DEC-496 (part 1) / FTU-0426: nobody was told a review was waiting, so the blind rule's second review rarely came.
CREATE OR REPLACE FUNCTION public.declutter_review_notify_reviewee()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  o public.declutter_orders;
  v_name text;
  v_items text;
BEGIN
  IF NEW.reviewee_id IS NULL OR NEW.reviewer_id IS NULL OR NEW.is_seed IS TRUE THEN
    RETURN NULL;
  END IF;
  -- Test data never reaches a real member; a blocked or banned pair is never named to each other.
  IF public.is_test_member(NEW.reviewer_id) OR public.is_test_member(NEW.reviewee_id)
     OR public.declutter_names_hidden(NEW.reviewer_id, NEW.reviewee_id) THEN
    RETURN NULL;
  END IF;
  SELECT * INTO o FROM public.declutter_orders WHERE id = NEW.order_id;
  IF o.id IS NULL OR o.is_seed IS TRUE THEN
    RETURN NULL;
  END IF;
  v_name := public.member_display_name((SELECT p.full_name FROM public.profiles p WHERE p.user_id = NEW.reviewer_id));
  v_items := public.declutter_order_items_named(o.id);
  IF EXISTS (SELECT 1 FROM public.declutter_reviews r
              WHERE r.order_id = NEW.order_id AND r.reviewer_id = NEW.reviewee_id AND r.id <> NEW.id) THEN
    -- Both reviewed: both reviews are up now.
    PERFORM public.declutter_notify(NEW.reviewee_id, 'declutter_sales', 'New review from ' || v_name,
      format('%s reviewed you for %s. You both left a review, so both are up now.', v_name, v_items),
      '/profile?tab=reviews', NEW.reviewer_id);
  ELSE
    PERFORM public.declutter_notify(NEW.reviewee_id, 'declutter_sales', 'You have a new review',
      format('%s reviewed you for %s. It shows once you review them too, or 14 days after the handover.', v_name, v_items),
      format('/declutter?tab=%s&order=%s&review=1', CASE WHEN NEW.reviewer_side = 'buyer' THEN 'selling' ELSE 'buying' END, o.id),
      NEW.reviewer_id);
  END IF;
  RETURN NULL;
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_review_notify_reviewee() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.declutter_review_notify_reviewee() TO service_role;

DROP TRIGGER IF EXISTS trg_declutter_reviews_notify_reviewee ON public.declutter_reviews;
CREATE TRIGGER trg_declutter_reviews_notify_reviewee
  AFTER INSERT ON public.declutter_reviews
  FOR EACH ROW EXECUTE FUNCTION public.declutter_review_notify_reviewee();
