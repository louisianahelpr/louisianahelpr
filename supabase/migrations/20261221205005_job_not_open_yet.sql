-- FTU-1757: a link to a posted job whose poster has not paid yet opened "This job isn't available. It may have been
-- filled, expired or taken down", which is not true of it: it opens to applicants the moment the poster pays.
--
-- job_not_open_yet(p_job_id) answers true only for a job the browse list (open_jobs_browse, 20261217110150) would show
-- this member once it is paid: open, not paid yet, its day not past, not a repeat visit, not offered to someone else,
-- no closed or seed poster, no block either way. False for everything else, so a taken down, filled, past or hidden job
-- says what it says today. Signed-in members only. One yes or no: never the job's words, price, place or poster.
--
-- SECURITY DEFINER because jobs RLS hides an unpaid job from everyone but its poster; STABLE; search_path pinned.
-- New function: CREATE OR REPLACE, grants restated, replay-safe.

CREATE OR REPLACE FUNCTION public.job_not_open_yet(p_job_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
  SELECT EXISTS (
    SELECT 1
      FROM public.jobs j
     WHERE j.id = p_job_id
       AND (SELECT auth.uid()) IS NOT NULL
       AND j.status::text = 'open'
       AND COALESCE(j.payment_status, 'unpaid') IN ('unpaid', 'abandoned', 'failed')
       AND j.parent_job_id IS NULL
       AND j.customer_id IS NOT NULL
       AND (j.date_needed IS NULL OR (CASE WHEN j.start_time IS NULL
             THEN ((COALESCE(j.date_window_end, j.date_needed) + 1)::timestamp without time zone AT TIME ZONE 'America/Chicago')
             ELSE ((COALESCE(j.date_window_end, j.date_needed) + j.start_time) AT TIME ZONE 'America/Chicago') END) > now())
       AND (j.offered_to_helper_id IS NULL OR j.offered_to_helper_id = (SELECT auth.uid()) OR j.direct_offer_status IN ('declined', 'expired'))
       AND (NOT j.is_seed OR NOT public.seed_hidden_in_discovery())
       AND NOT EXISTS (SELECT 1 FROM public.ban_settlement_queue q WHERE q.user_id = j.customer_id AND q.review_state = 'open')
       AND NOT EXISTS (SELECT 1 FROM public.user_blocks b
             WHERE (b.blocker_id = (SELECT auth.uid()) AND b.blocked_id = j.customer_id)
                OR (b.blocker_id = j.customer_id AND b.blocked_id = (SELECT auth.uid())))
  );
$fn$;

REVOKE ALL ON FUNCTION public.job_not_open_yet(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.job_not_open_yet(uuid) TO authenticated, service_role;
COMMENT ON FUNCTION public.job_not_open_yet(uuid) IS
  'FTU-1757: true when a posted job only waits on its poster''s payment, so the job page says it is not open yet instead of filled or taken down. Yes or no only.';
