-- JOB-173 (Jobs deep audit 12-03): a lapsed offer kept the job locked for up to an hour.
--
-- Unanswered offers were ended only by auto-expire-jobs (hourly, '0 * * * *'), which calls expire_unanswered_offers
-- and expire_pending_direct_offers. Answer windows can be 1 hour, and the cards read "Offer expired" the moment the
-- clock passes (offerClock.ts), yet until the next :00 run the job stayed 'accepted' with helper_id set. A poster who
-- tried to hire someone else got accept_application's job_not_open ("it may already be assigned"), which contradicts
-- their own card. On a same-day job that hour matters.
--
-- Both sweeps are set-based, idempotent and write their own notices (they act only on rows still past their
-- deadline, under a row lock), so they now ALSO run as their own pg_cron SQL job about every 5 minutes (never more than 6 apart)
-- (minutes picked where no start minute of the week goes past the cron reserve floor of 10, cronStartsSpreadAcrossMinutes; never :00). The hourly edge run keeps calling them as a
-- backstop and keeps the rest of its work. A run that expires nothing is the healthy state (exempt below).
--
-- The cron calls one wrapper, sweep_job_offer_expiry(), which returns both counts for cron_record_work (CJ-007).
--
-- REPLAY-SAFE: cron.schedule upserts by name; the expectation is upserted; both are skipped where pg_cron or the
-- registry table does not exist.
CREATE OR REPLACE FUNCTION public.sweep_job_offer_expiry()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $fn$
BEGIN
  RETURN jsonb_build_object('hire_offers', public.expire_unanswered_offers(),
                            'direct_offers', public.expire_pending_direct_offers());
END;
$fn$;
REVOKE ALL ON FUNCTION public.sweep_job_offer_expiry() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sweep_job_offer_expiry() TO service_role;

DO $do$
BEGIN
  IF to_regclass('public.cron_work_expectations') IS NOT NULL THEN
    INSERT INTO public.cron_work_expectations (jobname, expected_max_gap, note, work_visibility, work_exempt_reason)
    VALUES ('job-offer-expiry', interval '20 minutes',
            'JOB-173: every 5 minutes, ends Jobs offers whose answer window passed (expire_unanswered_offers, expire_pending_direct_offers), so the job reopens within minutes, not at the next hourly run.',
            'exempt',
            'Almost every run finds no offer past its window: nothing to expire is the healthy state, and each sweep files its own per-row failures in error_logs.')
    ON CONFLICT (jobname) DO UPDATE SET expected_max_gap = EXCLUDED.expected_max_gap, note = EXCLUDED.note,
      work_visibility = EXCLUDED.work_visibility, work_exempt_reason = EXCLUDED.work_exempt_reason;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'cron') THEN
    PERFORM cron.schedule('job-offer-expiry', '3,8,13,18,22,28,32,37,42,48,54,58 * * * *',
      $c$SELECT public.cron_record_work('job-offer-expiry', to_jsonb(public.sweep_job_offer_expiry()));$c$);
  END IF;
END
$do$;
