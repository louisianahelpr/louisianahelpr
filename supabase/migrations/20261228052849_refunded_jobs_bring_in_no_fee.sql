-- A refunded job brings in no fee (2026-12-27).
--
-- Since create-payment admin_refund_general closes a FINISHED job as completed / refunded (it can't become cancelled),
-- the two sums of our fees over completed jobs counted it: job_fee_revenue in owner_daily_summary_stats (the daily and
-- weekly admin emails) and revenue_30d in get_parish_activity (the admin's parish card). Both leave it out now. The
-- counts of finished jobs keep it: the work was done.
--
-- Restated from their newest CREATEs, 20261109162655 and 20261226052633, with that one condition added to each.
-- REPLAY-SAFETY: CREATE OR REPLACE, same signatures; grants restated.
-- Proof: src/test/pglite/adminRefundFinishedJob.pglite.mjs. Guard: src/test/refundedJobsBringInNoFee.test.ts.

SET lock_timeout = '3s';

CREATE OR REPLACE FUNCTION public.owner_daily_summary_stats(p_since timestamptz)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
  SELECT jsonb_build_object(
    'new_users', (
      SELECT count(*) FROM public.profiles p
       WHERE p.created_at >= p_since AND p.is_seed IS NOT TRUE AND NOT public.is_test_subject(p.user_id)),
    'jobs_posted', (
      SELECT count(*) FROM public.jobs j
       WHERE j.created_at >= p_since AND j.is_seed IS NOT TRUE AND NOT public.is_test_subject(j.customer_id)),
    'items_posted', (
      SELECT count(*) FROM public.declutter_items i
       WHERE i.live_at >= p_since AND i.is_seed IS NOT TRUE AND NOT public.is_test_subject(i.seller_id)),
    'jobs_completed', (
      SELECT count(*) FROM public.jobs j
       WHERE j.status = 'completed' AND j.updated_at >= p_since AND j.is_seed IS NOT TRUE
         AND NOT public.is_test_subject(j.customer_id) AND NOT public.is_test_subject(j.helper_id)),
    'job_fee_revenue', (
      SELECT coalesce(sum(j.platform_fee_amount), 0)::numeric(12,2) FROM public.jobs j
       WHERE j.status = 'completed' AND j.payment_status IS DISTINCT FROM 'refunded' AND j.updated_at >= p_since AND j.is_seed IS NOT TRUE
         AND NOT public.is_test_subject(j.customer_id) AND NOT public.is_test_subject(j.helper_id)),
    'items_sold', (
      SELECT count(*) FROM public.declutter_orders o
       WHERE o.paid_at >= p_since AND o.is_seed IS NOT TRUE
         AND NOT public.is_test_subject(o.buyer_id) AND NOT public.is_test_subject(o.seller_id)),
    'sales_cents', (
      SELECT coalesce(sum(o.total_cents), 0) FROM public.declutter_orders o
       WHERE o.paid_at >= p_since AND o.is_seed IS NOT TRUE
         AND NOT public.is_test_subject(o.buyer_id) AND NOT public.is_test_subject(o.seller_id)),
    'open_reports', (
      SELECT count(*) FROM public.reports r
       WHERE r.status = 'pending'
         AND NOT public.is_test_subject(r.reporter_id)
         AND NOT (r.reported_type = 'user' AND public.is_test_subject(r.reported_id))
         AND NOT (r.reported_type = 'job' AND EXISTS (
               SELECT 1 FROM public.jobs j WHERE j.id = r.reported_id
                  AND (j.is_seed IS TRUE OR public.is_test_subject(j.customer_id))))
         AND NOT (r.reported_type = 'message' AND EXISTS (
               SELECT 1 FROM public.messages m WHERE m.id = r.reported_id AND public.is_test_subject(m.sender_id)))),
    'failed_payouts', (
      SELECT count(*) FROM public.declutter_payouts d
       WHERE d.status = 'failed' AND d.is_seed IS NOT TRUE AND NOT public.is_test_subject(d.seller_id)),
    'member_errors', (
      SELECT count(*) FROM public.error_logs e
       WHERE e.created_at >= p_since AND e.severity IN ('error', 'fatal') AND e.user_id IS NOT NULL
         AND NOT (jsonb_typeof(e.tags) = 'object'
                  AND (coalesce(e.tags ->> 'seed', '') = 'true'
                       OR coalesce(e.tags ->> 'source', e.tags ->> 'area', '') LIKE '%-seed'))
         AND NOT public.is_test_subject(e.user_id)),
    'members_with_errors', (
      SELECT count(DISTINCT e.user_id) FROM public.error_logs e
       WHERE e.created_at >= p_since AND e.severity IN ('error', 'fatal') AND e.user_id IS NOT NULL
         AND NOT (jsonb_typeof(e.tags) = 'object'
                  AND (coalesce(e.tags ->> 'seed', '') = 'true'
                       OR coalesce(e.tags ->> 'source', e.tags ->> 'area', '') LIKE '%-seed'))
         AND NOT public.is_test_subject(e.user_id)),
    'top_sources', (
      SELECT coalesce(jsonb_agg(jsonb_build_object('source', t.source, 'signups', t.signups)
                                ORDER BY t.signups DESC, t.source), '[]'::jsonb)
        FROM (SELECT s.source, count(*) AS signups
                FROM public.member_signup_sources s
               WHERE s.recorded_at >= p_since AND NOT public.is_test_subject(s.user_id)
                 AND NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.user_id = s.user_id AND p.is_seed IS TRUE)
               GROUP BY s.source
               ORDER BY count(*) DESC, s.source
               LIMIT 5) t)
  );
$fn$;

REVOKE ALL ON FUNCTION public.owner_daily_summary_stats(timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.owner_daily_summary_stats(timestamptz) TO service_role;

CREATE OR REPLACE FUNCTION public.get_parish_activity(p_limit integer DEFAULT 5)
 RETURNS TABLE(parish text, active_jobs integer, completed_jobs_30d integer, revenue_30d numeric, helper_count integer)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  WITH job_stats AS (
    SELECT COALESCE(j.parish, 'Unknown') AS parish,
      COUNT(*) FILTER (WHERE j.status IN ('open','accepted','in_progress'))::int AS active_jobs,
      COUNT(*) FILTER (WHERE j.status = 'completed' AND COALESCE(j.poster_completed_at, j.helper_completed_at, j.updated_at) > now() - interval '30 days')::int AS completed_jobs_30d,
      COALESCE(SUM(CASE WHEN j.status = 'completed' AND j.payment_status IS DISTINCT FROM 'refunded' AND COALESCE(j.poster_completed_at, j.helper_completed_at, j.updated_at) > now() - interval '30 days' THEN COALESCE(j.platform_fee_amount, 0) + COALESCE(j.customer_fee_amount, 0) ELSE 0 END), 0)::numeric(10,2) AS revenue_30d
    FROM public.jobs j WHERE j.parish IS NOT NULL
      -- Q552: test jobs, their fees and their Helprs leave the card with the switch.
      AND (j.is_seed IS NOT TRUE OR NOT (SELECT public.seed_hidden_in_discovery()))
    GROUP BY COALESCE(j.parish, 'Unknown')
  ),
  helper_stats AS (
    SELECT p.parish, COUNT(*)::int AS helper_count
    FROM public.profiles p
    WHERE EXISTS (SELECT 1 FROM public.jobs jj WHERE jj.helper_id = p.user_id
                    AND (jj.is_seed IS NOT TRUE OR NOT (SELECT public.seed_hidden_in_discovery())))
      AND (p.is_seed IS NOT TRUE OR NOT (SELECT public.seed_hidden_in_discovery()))
      AND p.parish IS NOT NULL AND p.email_verified AND COALESCE(p.ban_status, 'active') = 'active'
    GROUP BY p.parish
  )
  SELECT js.parish, js.active_jobs, js.completed_jobs_30d,
         -- SEC-11: our income is an admin's to read; a member gets an empty column.
         CASE WHEN (SELECT public.has_role((SELECT auth.uid()), 'admin'::public.app_role)) THEN js.revenue_30d END AS revenue_30d,
         COALESCE(hs.helper_count, 0) AS helper_count
  FROM job_stats js LEFT JOIN helper_stats hs ON hs.parish = js.parish
  WHERE (js.active_jobs + js.completed_jobs_30d) > 0
  ORDER BY (js.active_jobs * 2 + js.completed_jobs_30d) DESC, js.parish LIMIT p_limit;
$function$;
REVOKE ALL ON FUNCTION public.get_parish_activity(integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_parish_activity(integer) TO authenticated, service_role;

RESET lock_timeout;
