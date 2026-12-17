-- JOB-484 (audit 12-03): auto-resolve-disputes ran every 6 hours ('21 */6 * * *', 20260829010000), so a failed
-- agreement or Guarantee settlement could wait about 7 hours before any admin heard (its own STUCK_SPLIT_MINUTES is
-- 60, and refund-request-sweep says admins are reminded "after an hour"), and the 72-hour dispute clock escalated up
-- to 6 hours late. Hourly at :53 now (:21 every hour would crowd 15:21 past CRON_RESERVE_FLOOR); its admin reminders are already deduped per day (REMINDER_WINDOW_HOURS).
-- Replay-safe: a database without the job skips it.
-- Guard: src/test/autoResolveDisputesHourly.test.ts
DO $$
DECLARE
  v_jobid bigint;
BEGIN
  SELECT j.jobid INTO v_jobid FROM cron.job j WHERE j.jobname = 'auto-resolve-disputes';
  IF v_jobid IS NULL THEN
    RAISE NOTICE 'auto-resolve-disputes is not scheduled here, skipping';
    RETURN;
  END IF;
  PERFORM cron.alter_job(job_id := v_jobid, schedule := '53 * * * *');
END;
$$;
