-- DEC-207 (Declutter deep audit 12-03, small call S9, built with its recommendation; fix queue Q4-11): "Delivery Helprs
-- can be reviewed after 'I got it'." 20261209160000 and 20261209170000 gave the seller and the buyer the delivery
-- Helpr's deliveries done and star rating; the buyer still had no way to rate the Helpr (markReviewPrompt only opens
-- the seller's review). This adds that review.
--
-- WHAT THIS ADDS
--   helpr_task_reviews       one review per finished delivery task, written only by the task's customer (the buyer)
--                            about its Helpr. No client privilege at all: written by helpr_task_leave_review, read
--                            only through get_public_profile_stats (the Helpr's one star rating). removed_at is the
--                            same admin removal column declutter_reviews has. is_seed from the task at birth.
--   helpr_task_review_open   TRUE = the caller may review this task's Helpr now: the caller is the task's customer,
--                            the task is confirmed ("I got it", the code, 24 hours or an admin), it has a Helpr who is
--                            not the caller, it was confirmed under 14 days ago, the two have not blocked each other
--                            and there is no review yet. Opens with IF p_task_id IS NULL THEN RETURN false
--                            (classified 'allow' in scripts/ci/null-arg-validators.sql).
--   helpr_task_leave_review  the write: the checks above, each with its own refusal, then 1 to 5 stars and an optional
--                            comment under declutter_leave_review's rules (1,000 characters, no contact details).
--   get_public_profile_stats restated whole from 20261208040000_declutter_reviews_badges_close_and_notify.sql (its
--                            newest definition) with ONE added UNION ALL arm (marked CHANGED): the Helpr review counts
--                            under the Declutter review's blind rule (declutter_visible_reviews: public 14 days after
--                            the handover, or once both sides reviewed; a Helpr reviews nobody back, so 14 days after
--                            "I got it"). The reviewer's window closes at that same moment (DEC-497's rule), so nobody
--                            reads a public review and then answers it.
--
-- Not changed: the /u page's own review list and count (public_profile_by_handle), the reviewee notice and the
-- review report flow stay Declutter-sale only.
-- MONEY: none. AUTHZ: new table with no client grant; two new RPCs for authenticated only (REVOKE FROM PUBLIC, anon).
-- REPLAY-SAFE: CREATE TABLE/INDEX IF NOT EXISTS, CREATE OR REPLACE, DROP TRIGGER IF EXISTS.
-- Proof: src/test/pglite/helprTaskReviews.pglite.mjs (applied 3x; NEW_MIGRATION=skip and each MUTANT fail).

CREATE TABLE IF NOT EXISTS public.helpr_task_reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  task_id uuid NOT NULL REFERENCES public.helpr_tasks(id) ON DELETE CASCADE,
  reviewer_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  reviewee_id uuid REFERENCES auth.users(id) ON DELETE CASCADE,
  stars smallint NOT NULL CHECK (stars BETWEEN 1 AND 5),
  comment text CHECK (comment IS NULL OR char_length(comment) <= 1000),
  removed_at timestamptz,
  is_seed boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT helpr_task_reviews_once UNIQUE (task_id)
);
CREATE INDEX IF NOT EXISTS helpr_task_reviews_reviewee_idx ON public.helpr_task_reviews (reviewee_id);
CREATE INDEX IF NOT EXISTS helpr_task_reviews_reviewer_idx ON public.helpr_task_reviews (reviewer_id);
ALTER TABLE public.helpr_task_reviews ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.helpr_task_reviews FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.helpr_task_reviews TO service_role;
-- No client SELECT: the blind period is enforced where the stars are read (get_public_profile_stats).

-- is_seed at birth (B16's rule): a review on a seed task is seed data.
CREATE OR REPLACE FUNCTION public.helpr_task_reviews_seed()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
BEGIN
  NEW.is_seed := COALESCE((SELECT t.is_seed FROM public.helpr_tasks t WHERE t.id = NEW.task_id), false);
  RETURN NEW;
END;
$fn$;
REVOKE ALL ON FUNCTION public.helpr_task_reviews_seed() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_helpr_task_reviews_seed ON public.helpr_task_reviews;
CREATE TRIGGER trg_helpr_task_reviews_seed BEFORE INSERT ON public.helpr_task_reviews
  FOR EACH ROW EXECUTE FUNCTION public.helpr_task_reviews_seed();

-- Q807: an account whose email is unconfirmed cannot write the new table either.
DO $do$
BEGIN
  IF to_regprocedure('public.attach_unconfirmed_email_gate()') IS NOT NULL THEN
    PERFORM public.attach_unconfirmed_email_gate();
  END IF;
END
$do$;

CREATE OR REPLACE FUNCTION public.helpr_task_review_open(p_task_id uuid)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
BEGIN
  IF p_task_id IS NULL THEN
    RETURN false;
  END IF;
  IF v_uid IS NULL THEN
    RETURN false;
  END IF;
  RETURN EXISTS (
    SELECT 1 FROM public.helpr_tasks t
     WHERE t.id = p_task_id
       AND t.customer_id = v_uid
       AND t.status = 'confirmed'
       AND t.helpr_id IS NOT NULL
       AND t.helpr_id <> v_uid
       AND t.confirmed_at IS NOT NULL
       AND t.confirmed_at > now() - interval '14 days'
       AND COALESCE(NOT public.are_users_blocked(v_uid, t.helpr_id), false)
       AND NOT EXISTS (SELECT 1 FROM public.helpr_task_reviews r WHERE r.task_id = t.id));
END;
$fn$;
REVOKE ALL ON FUNCTION public.helpr_task_review_open(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.helpr_task_review_open(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.helpr_task_leave_review(p_task_id uuid, p_stars integer, p_comment text)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  t public.helpr_tasks;
  v_id uuid;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  IF p_task_id IS NULL THEN
    RAISE EXCEPTION 'task_not_found' USING ERRCODE = 'PT404';
  END IF;
  SELECT * INTO t FROM public.helpr_tasks WHERE id = p_task_id;
  -- Only the buyer reviews, and only a Helpr who is someone else; anyone else learns nothing about the task.
  IF NOT FOUND OR t.customer_id IS DISTINCT FROM v_uid OR t.helpr_id IS NULL OR t.helpr_id = v_uid
     OR COALESCE(public.are_users_blocked(v_uid, t.helpr_id), true) THEN
    RAISE EXCEPTION 'task_not_found' USING ERRCODE = 'PT404';
  END IF;
  -- Declutter's (or Shops') switch, as every other helpr_task_* write checks it.
  PERFORM public.helpr_task_source_require_feature(t.source_kind);
  IF t.status <> 'confirmed' OR t.confirmed_at IS NULL THEN
    RAISE EXCEPTION 'not_handed_over' USING ERRCODE = '55000', HINT = 'Reviews open after "I got it".';
  END IF;
  IF t.confirmed_at <= now() - interval '14 days' THEN
    RAISE EXCEPTION 'review_window_closed' USING ERRCODE = '55000', HINT = 'Reviews close 14 days after the delivery.';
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
  INSERT INTO public.helpr_task_reviews (task_id, reviewer_id, reviewee_id, stars, comment)
  VALUES (t.id, v_uid, t.helpr_id, p_stars, p_comment)
  ON CONFLICT (task_id) DO NOTHING
  RETURNING id INTO v_id;
  IF v_id IS NULL THEN
    RAISE EXCEPTION 'already_reviewed' USING ERRCODE = '23505';
  END IF;
  RETURN v_id;
END;
$fn$;
REVOKE ALL ON FUNCTION public.helpr_task_leave_review(uuid, integer, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.helpr_task_leave_review(uuid, integer, text) TO authenticated, service_role;

-- RESTATED from 20261208040000_declutter_reviews_badges_close_and_notify.sql (newest); one arm added, marked CHANGED.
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
    UNION ALL
    -- CHANGED (DEC-207, small call S9): the buyer's review of the delivery Helpr counts in the Helpr's one star rating,
    -- under the Declutter review's blind rule: public 14 days after "I got it" (the Helpr reviews nobody back, so the
    -- "both reviewed" arm never applies), never a removed, test, seed or same-person review; never a poster review.
    SELECT t.user_id, hr.stars::integer, false
    FROM target t
    JOIN public.helpr_task_reviews hr ON hr.reviewee_id = t.user_id
    JOIN public.helpr_tasks ht ON ht.id = hr.task_id
    WHERE ht.status = 'confirmed'
      AND ht.confirmed_at <= now() - interval '14 days'
      AND hr.removed_at IS NULL
      AND hr.is_seed IS NOT TRUE
      AND ht.is_seed IS NOT TRUE
      AND NOT public.is_test_member(hr.reviewer_id)
      AND NOT public.is_test_member(hr.reviewee_id)
      AND NOT public.profile_review_same_person(hr.reviewer_id, hr.reviewee_id)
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

