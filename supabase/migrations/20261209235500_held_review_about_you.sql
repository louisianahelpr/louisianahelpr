-- JOB-376 (Jobs deep audit 12-03, fix queue Q4-72, part 3): on a Done card the member being reviewed never saw that a
-- review about them was waiting. The "new review" notice told them once ("<First L.> reviewed you ... It unlocks once
-- you review them too, or in 14 days."), but the card itself said nothing, and the reviews SELECT policy hides a held
-- row from its reviewee, so the app could not read it.
--
-- job_reviews_held_for_me(job) answers, for the signed-in caller only, which reviews ABOUT them on this job are still
-- held: the reviewer's id and the day it shows (feedback_visible_at). Held means the pair is not complete (the caller
-- has not reviewed that reviewer on this job, the same pair rule set_review_visibility and notify_user_on_review use)
-- and it is not live yet. No rating, no words, no tags: only what the held notice already tells them.
--
-- NULL job, signed out, or nothing held: no rows. Replay-safe: CREATE OR REPLACE, grants restated.
-- Proof: src/test/pglite/q472HeldReviewAboutYou.pglite.mjs (3x replay; NEW_MIGRATION=skip RED).

CREATE OR REPLACE FUNCTION public.job_reviews_held_for_me(p_job_id uuid)
RETURNS TABLE(reviewer_id uuid, shows_at timestamptz)
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
BEGIN
  IF p_job_id IS NULL OR v_uid IS NULL THEN
    RETURN;
  END IF;
  RETURN QUERY
    SELECT r.reviewer_id, COALESCE(r.feedback_visible_at, r.created_at + INTERVAL '14 days')
      FROM public.reviews r
     WHERE r.job_id = p_job_id
       AND r.reviewee_id = v_uid
       AND r.reviewer_id IS NOT NULL
       AND r.reviewer_id <> v_uid
       AND r.status = 'published'
       AND (r.feedback_visible_at IS NULL OR r.feedback_visible_at > now())
       AND NOT EXISTS (
         SELECT 1 FROM public.reviews mine
          WHERE mine.job_id = p_job_id
            AND mine.reviewer_id = v_uid
            AND mine.reviewee_id = r.reviewer_id
       )
     ORDER BY 2;
END
$fn$;

REVOKE ALL ON FUNCTION public.job_reviews_held_for_me(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.job_reviews_held_for_me(uuid) TO authenticated, service_role;
