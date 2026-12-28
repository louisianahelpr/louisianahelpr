-- PRO-04 and PRO-10 (audit 2026-12-27), the reads other people see.
--
-- PRO-04: public_profile_by_handle counted "jobs done" and the kinds of work by jobs.helper_id only, so a crew job was
-- missing for everyone on the crew while Money and get_public_profile_stats counted it. Now each crew member's page
-- counts it.
-- PRO-10: the Licensed / Insured badge (and the business name that comes with it) never came off when the document ran
-- out. public_profile_by_handle and get_safe_profiles now hand out the badge only while the document is in date, and say
-- when it has expired: license_expired / insurance_expired on the page, status 'expired' from get_safe_profiles.
--
-- Both bodies are production's own (md5 of prosrc read 2026-12-28: 90a586fc..., 3d88b076...) with only the lines marked
-- CHANGED edited. REPLAY-SAFE: CREATE OR REPLACE, grants restated. MONEY: none.
-- Proof: src/test/pglite/profileRules1227.pglite.mjs (3x; NEW_MIGRATION=skip red).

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
  v_licensed boolean;
  v_insured boolean;
BEGIN
  IF v_handle = '' OR length(v_handle) > 30 THEN
    RETURN NULL;
  END IF;

  SELECT p.user_id, p.full_name, p.avatar_url, p.created_at, p.handle, p.show_in_search,
         p.bio, p.location, p.skills, p.portfolio_urls,
         p.is_licensed, p.license_status, p.is_insured, p.insurance_status, p.business_name,
         p.license_expires_at, p.insurance_expires_at INTO v_p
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
   -- CHANGED (PRO-04): crew jobs count too, for each person on the crew (a crew has no single helper_id), as
   -- get_public_profile_stats and Money already count them.
   WHERE (j.helper_id = v_p.user_id
          OR (j.is_group_job IS TRUE AND EXISTS (
                SELECT 1 FROM public.group_job_helpers g WHERE g.job_id = j.id AND g.helper_id = v_p.user_id)))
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
  -- CHANGED (owner 12-10): plus the items the seller marked sold elsewhere, as declutter_seller_sold_count counts
  -- them (20261210211744), so /u shows the same number as /user/:id; 0 across a block either way, as above.
  v_dc_sold := coalesce(v_dc_sold, 0) + (SELECT count(*)::integer
            FROM public.declutter_items i
           WHERE v_declutter
             AND i.seller_id = v_p.user_id AND i.status = 'sold_elsewhere' AND i.current_price_cents > 0
             AND i.is_seed IS NOT TRUE
             AND NOT EXISTS (SELECT 1 FROM public.declutter_item_private pv WHERE pv.item_id = i.id AND pv.ai_flag_reason IS NOT NULL
                  AND (i.admin_approved_at IS NULL OR pv.ai_checked_at IS NULL OR i.admin_approved_at < pv.ai_checked_at))
             AND NOT EXISTS (
               SELECT 1 FROM public.user_blocks b
                WHERE (b.blocker_id = (SELECT auth.uid()) AND b.blocked_id = v_p.user_id)
                   OR (b.blocker_id = v_p.user_id AND b.blocked_id = (SELECT auth.uid()))));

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

  -- CHANGED (PRO-10): a badge shows only while its document is in date, by the rule licensed jobs already use
  -- (get_user_credential_tier: the expiry day itself no longer counts; the function's clock is Louisiana's).
  v_licensed := coalesce(v_p.is_licensed AND v_p.license_status = 'verified' AND v_p.license_expires_at > current_date, false);
  v_insured := coalesce(v_p.is_insured AND v_p.insurance_status = 'verified' AND v_p.insurance_expires_at > current_date, false);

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
    'licensed', v_licensed,
    'insured', v_insured,
    -- CHANGED (PRO-10): people hiring are told when a checked document has run out.
    'license_expired', coalesce(v_p.is_licensed AND v_p.license_status = 'verified' AND NOT v_licensed, false),
    'insurance_expired', coalesce(v_p.is_insured AND v_p.insurance_status = 'verified' AND NOT v_insured, false),
    'business_name', CASE WHEN v_licensed OR v_insured THEN v_p.business_name END,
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

CREATE OR REPLACE FUNCTION public.get_safe_profiles(user_ids uuid[])
 RETURNS TABLE(user_id uuid, full_name text, avatar_url text, bio text, location text, skills text, hourly_rate numeric, role text, subscription_tier text, portfolio_urls text[], created_at timestamp with time zone, is_id_verified boolean, is_payout_ready boolean, profile_id uuid, is_licensed boolean, license_status text, is_insured boolean, insurance_status text, business_name text, tip_waits_on_id boolean)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
 SET "TimeZone" TO 'America/Chicago'
AS $function$
  SELECT
    p.user_id, public.display_name_for_viewer(p.full_name, p.user_id) AS full_name, p.avatar_url, p.bio, p.location,
    p.skills, p.hourly_rate,
    (
      SELECT CASE
               -- Only an admin caller may learn that someone else is an admin.
               WHEN ur.role = 'admin'::app_role
                    AND auth.uid() IS NOT NULL
                    AND has_role(auth.uid(), 'admin')
                 THEN 'admin'
               ELSE 'member'
             END
      FROM public.user_roles ur WHERE ur.user_id = p.user_id
      ORDER BY CASE ur.role WHEN 'admin'::app_role THEN 1 ELSE 2 END LIMIT 1
    ) AS role,
    -- The tier as it stands TODAY, not as the column last remembers it.
    -- This is the only route by which one member learns another's tier, and
    -- it drives Priority Placement's ranking bump plus the Pro/Elite chip and
    -- halo on the applicant card. `expire-subscriptions` nulls the column on
    -- a cron, so the raw value keeps paying out after the plan ended.
    CASE
      WHEN p.subscription_expires_at IS NOT NULL
           AND p.subscription_expires_at <= now() THEN NULL
      ELSE p.subscription_tier
    END AS subscription_tier,
    p.portfolio_urls, p.created_at,
    -- The "ID verified" BADGE (owner 2026-10-21): Stripe Identity's photo ID +
    -- selfie verdict only. Payout setup (Connect) is its own fact, is_payout_ready
    -- below, and never draws this badge. A badge, not a gate.
    (p.idv_status IS NOT DISTINCT FROM 'verified') AS is_id_verified,
    -- Restored. Same expression 20260828030738 shipped.
    (p.stripe_account_id IS NOT NULL AND p.stripe_payouts_enabled) AS is_payout_ready,
    p.id AS profile_id,
    -- CHANGED (PRO-10): a checked document past its date reads 'expired', never 'verified', so no screen draws its badge.
    -- The rule licensed jobs already use (get_user_credential_tier).
    p.is_licensed,
    CASE WHEN p.license_status = 'verified' AND (p.license_expires_at > current_date) IS NOT TRUE THEN 'expired' ELSE p.license_status END AS license_status,
    p.is_insured,
    CASE WHEN p.insurance_status = 'verified' AND (p.insurance_expires_at > current_date) IS NOT TRUE THEN 'expired' ELSE p.insurance_status END AS insurance_status,
    -- Never emit an unvetted business name. The badge is the trust signal
    -- and the name is part of it, so the two go public together or not at all.
    CASE
      WHEN (p.is_licensed AND p.license_status = 'verified' AND p.license_expires_at > current_date)
        OR (p.is_insured AND p.insurance_status = 'verified' AND p.insurance_expires_at > current_date)
      THEN p.business_name
    END AS business_name,
    -- THE TIP'S ID WAIT, the SERVER's answer (Blockers 10, lead 2026-11-03): payout_waits_on_identity is what
    -- create-payment's tip gate (checkIdentityHold), auto-tip-charge and declutter-checkout decide on, including
    -- identity_check_exempt (switch off for the payee, or an enrolled is_seed fixture). The client used to recompute it
    -- from is_id_verified and the VIEWER's switch, and hid a tip the server takes (helper-e2e, journeys J5).
    -- NULL for an anon caller: nobody signed out can tip, and it would say whom the switch exempts.
    CASE WHEN auth.uid() IS NULL THEN NULL ELSE public.payout_waits_on_identity(p.user_id) END AS tip_waits_on_id
  FROM public.profiles p
  WHERE (p.user_id = ANY(user_ids) OR p.id = ANY(user_ids))
    AND p.email_verified
    AND (p.ban_status IS NULL OR p.ban_status NOT IN ('temp_banned', 'permanently_banned'))
    AND p.anonymized_at IS NULL
    -- Q552: a test account's profile is hidden once the launch switch is on
    -- (your own row never is).
    AND (p.is_seed IS NOT TRUE OR p.user_id = auth.uid() OR NOT (SELECT public.seed_hidden_from_caller()));
$function$;
REVOKE ALL ON FUNCTION public.get_safe_profiles(uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_safe_profiles(uuid[]) TO anon, authenticated, service_role;
