-- JOB-163 (Jobs deep audit 12-03): the RLS policy "Helpers can create applications" is dead.
--
-- 20261004184135_applications_insert_rpc_only.sql revoked INSERT on public.applications from PUBLIC, anon and
-- authenticated (Q1009): an application is written only by the SECURITY DEFINER RPCs (apply_to_job,
-- claim_series_dates, complete_direct_offer_accept), which run as postgres and never read the caller's policy.
-- The audit re-read prod (information_schema.column_privileges): authenticated holds SELECT and
-- UPDATE(attachment_urls, decline_reason, message, status) only, no INSERT. So the INSERT policy admits nothing,
-- yet reads like a live door to anyone auditing RLS, and would silently re-open direct inserts (skipping the rate
-- ladder, its advisory lock and the funding gate) the day someone re-grants INSERT. Dropping it changes nothing a
-- member can do today.
--
-- REPLAY-SAFETY: DROP POLICY IF EXISTS, guarded on the table existing.
DO $$
BEGIN
  IF to_regclass('public.applications') IS NOT NULL THEN
    DROP POLICY IF EXISTS "Helpers can create applications" ON public.applications;
  END IF;
END $$;
