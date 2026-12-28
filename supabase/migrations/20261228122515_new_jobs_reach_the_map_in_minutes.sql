-- BDQ-10: a real job posted without a place on the map gets one within 30 minutes, not within about a day.
--
-- What was there: backfill-job-geocode ran every 4 hours and picked 30 at random from a queue where all 117 jobs were
-- test jobs with made-up addresses (measured 2026-12-28), about 20 of them reached per run. A job with no position is
-- missing from the map, and its Helpr's phone cannot show they arrived.
--
-- The function now leaves test jobs out and takes the newest first; this runs it twice an hour, on two of the minutes the finished giveaway reminders gave back (20261228122603). An address that was
-- already tried for a day is asked for only on the run at :16 of every fourth hour (budget.ts jobsForThisRun), so the
-- address service is not asked the same hopeless question all day. An empty queue costs one read.
-- The same command as 20260830102806 gave it, and its 90-second limit. Replay-safe: cron.schedule replaces by name.
DO $do$
BEGIN
  IF to_regclass('public.cron_work_expectations') IS NOT NULL THEN
    UPDATE public.cron_work_expectations SET expected_max_gap = interval '2 hours' WHERE jobname = 'backfill-job-geocode';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'cron') THEN
    PERFORM cron.schedule('backfill-job-geocode', '16,46 * * * *', $c$SELECT public.cron_http_tag(q.request_id, 'backfill-job-geocode')
  FROM (
      SELECT net.http_post(
        url := (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'supabase_url')
               || '/functions/v1/backfill-job-geocode',
        headers := jsonb_build_object(
          'Authorization', 'Bearer ' || (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'service_role_key'),
          'Content-Type', 'application/json'
        ),
        body := '{}'::jsonb,
        timeout_milliseconds := 90000
      )
) AS q(request_id);$c$);
  END IF;
END
$do$;
