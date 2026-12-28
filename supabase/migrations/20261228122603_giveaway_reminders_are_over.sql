-- BDQ-14: the 25 Days reminders are over, so their 15-minute job stops.
--
-- Read on production on 2026-12-28: the last of its 7 reminders was due December 24 00:00 UTC and sent a minute later;
-- the job only looks 6 hours back, so every run since then can send nothing, and it reports "healthy" 96 times a day.
-- Nothing else calls giveaway_reminder_sweep(). The function, the 7 rows and the record of who was told stay: next
-- year's giveaway adds rows and one cron.schedule line. Its expectation row goes with it, or the dead-job watcher would
-- report it. Replay-safe.
DO $do$
BEGIN
  IF to_regclass('cron.job') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'giveaway-reminders') THEN
      PERFORM cron.unschedule('giveaway-reminders');
    END IF;
  END IF;
  IF to_regclass('public.cron_work_expectations') IS NOT NULL THEN
    DELETE FROM public.cron_work_expectations WHERE jobname = 'giveaway-reminders';
  END IF;
END
$do$;
