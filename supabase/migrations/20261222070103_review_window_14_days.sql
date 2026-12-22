-- JOB-372 (audit 12-21): reviews close 14 days after a job is finished, not 30. The first review was already held back
-- for 14 days when the other side had not written one (set_review_visibility, unchanged), and with a 30-day window a
-- person could write a "blind" review after reading the one about them. With the window and the hold both 14 days, no
-- review can be written once a first one shows on its own.
--
--   reviews INSERT policy "Users can create reviews for eligible jobs" (20260925154606): the same people, statuses and
--     dispute rule; only the interval changes.
--   can_review_job (20260823200000): the same function; only the interval changes. It keeps its grants (service_role).
--
-- The app mirrors: REVIEW_WINDOW_DAYS in src/lib/reviewWindow.ts, src/components/messages/threadAgeOut.ts and
-- supabase/functions/_shared/reviewNagCopy.ts. Reviews already written are untouched. Shops and Declutter reviews have
-- their own windows and do not change.
-- MONEY: none. AUTHZ: narrower only (a review 14 to 30 days after the finish is refused).
-- Replay-safe: DROP POLICY IF EXISTS, CREATE OR REPLACE. Guard: src/test/reviewWindowIs14Days.test.ts.

DROP POLICY IF EXISTS "Users can create reviews for eligible jobs" ON public.reviews;
CREATE POLICY "Users can create reviews for eligible jobs" ON public.reviews
FOR INSERT WITH CHECK (
  (SELECT auth.uid()) = reviewer_id
  AND EXISTS (
    SELECT 1 FROM jobs j
    WHERE j.id = reviews.job_id
      AND (
        -- A single-helper job: the poster and the hired Helpr, each way.
        ((j.customer_id = (SELECT auth.uid()) AND j.helper_id = reviews.reviewee_id)
          OR (j.helper_id = (SELECT auth.uid()) AND j.customer_id = reviews.reviewee_id))
        -- A crew (Q407): the poster and each member, each way.
        OR (j.is_group_job IS TRUE
            AND ((j.customer_id = (SELECT auth.uid())
                  AND public.group_member_slot(j.id, reviews.reviewee_id) IS NOT NULL)
              OR (public.group_member_slot(j.id, (SELECT auth.uid())) IS NOT NULL
                  AND j.customer_id = reviews.reviewee_id)))
      )
      AND j.status = 'completed'::job_status
      AND j.payment_status IN ('released', 'payout_pending')
      AND (j.has_active_dispute = false OR j.dispute_resolved_at IS NOT NULL)
      AND COALESCE(j.poster_completed_at, j.helper_completed_at, j.updated_at) > now() - interval '14 days'
  )
);

CREATE OR REPLACE FUNCTION public.can_review_job(_job_id uuid, _reviewer_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT EXISTS (
    SELECT 1 FROM public.jobs j
    WHERE j.id = _job_id
      AND (j.customer_id = _reviewer_id OR j.helper_id = _reviewer_id)
      AND j.status = 'completed'
      AND j.payment_status = 'released'
      -- An UNRESOLVED, ACTIVE dispute blocks review. A resolved one does not:
      -- the parties are exactly who should be able to speak once it is settled.
      AND (j.has_active_dispute = false OR j.dispute_resolved_at IS NOT NULL)
      AND COALESCE(j.poster_completed_at, j.helper_completed_at, j.updated_at) > now() - interval '14 days'
      AND NOT EXISTS (
        SELECT 1 FROM public.reviews r
        WHERE r.job_id = _job_id AND r.reviewer_id = _reviewer_id
      )
  );
$function$;

REVOKE ALL ON FUNCTION public.can_review_job(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.can_review_job(uuid, uuid) TO service_role;
