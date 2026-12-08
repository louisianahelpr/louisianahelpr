-- JOB-550 (Jobs deep audit 12-03, packet Q4-19): a "Job cancelled" notice followed the wrong switch.
--
-- BROKEN: the same event was filed under three types, so it followed three different switches.
--   * notify_on_job_update (20261109231855), the back-out "Don't go" notice (backout_notice_text, 20261203192005),
--     the failed bank payment cancel (20261203202032) and the block cancel (20261206163412) write 'Job cancelled'
--     as type 'warning', so it landed under "Account and safety alerts".
--   * create-payment's support refund (index.ts, the Helpr half of admin_refund_general) writes it as 'info', so it
--     landed under "Helpr's progress".
--   * poster_cancel_job writes it as 'job_updates' ("Changes to my jobs").
-- Turning off "Helpr's progress" or "Account and safety alerts" dropped some cancellations and not others.
--
-- FIX (one BEFORE INSERT trigger, the one that already refiles the back-out titles):
--   * aa_notifications_job_notice_type RESTATED from 20261030215251 (newest CREATE TRIGGER). Its WHEN also matches
--     title 'Job cancelled' when the type is 'warning' or 'info'. The Declutter link check still applies, so a
--     Declutter "Job cancelled" is never touched. Only the lines marked CHANGED are new.
--   * notifications_job_notice_type RESTATED from 20261030215251 (newest CREATE). It still files the row under
--     job_updates. For a refiled 'Job cancelled' it also stamps the row id in the transaction setting
--     app.job_cancel_refiled.
--   * trg_email_jobs_notice RESTATED from 20261108214605 (newest CREATE TRIGGER), plus one condition: a row whose id
--     is in app.job_cancel_refiled is not emailed here. Why: jobs_notice_email_type emails 'Job cancelled' under
--     job_updates (poster_cancel_job's own row), and the refiled rows were never emailed by this trigger. The
--     back-out "Don't go" notice is already emailed by send_backout_email, so a second email would be a duplicate,
--     and the others never emailed before. Email behaviour is unchanged (the jobsNoticesEmail E2 guard holds).
--     An AFTER ROW trigger's WHEN is read right after its row is inserted, so the setting names that row.
--   * job_reminder_types: the always-on "Job cancelled, don't go" reminder is matched on 'job_updates' now, the type
--     the row is stored as. Otherwise job_reminder_kind would stop recognising it.
-- sms_kind_for is unchanged: its newest definition (20261206172242) already texts 'Job cancelled' under
-- 'job_updates' as job_cancelled, the same kind 'warning' had. The support-refund row was 'info' (texted as
-- job_update) and is now texted as job_cancelled.
-- Old rows are history and are not rewritten.
--
-- MONEY: none. AUTHZ: none new (grants restated as live). REPLAY-SAFE: CREATE OR REPLACE, DROP TRIGGER IF EXISTS,
-- an UPDATE that sets a fixed value. Proof: src/test/pglite/jobCancelledFollowsJobSwitch.pglite.mjs (3x, red with
-- NEW_MIGRATION=skip). Guard: src/test/fixQueue1203/q4-19.feed.test.tsx.

CREATE OR REPLACE FUNCTION public.notifications_job_notice_type()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public', 'pg_temp'
AS $fn$
BEGIN
  -- CHANGED 20261208013948 (JOB-550): a refiled 'Job cancelled' is marked so trg_email_jobs_notice leaves it alone.
  IF NEW.title = 'Job cancelled' THEN
    PERFORM set_config('app.job_cancel_refiled', NEW.id::text, true);
  END IF;
  NEW.type := 'job_updates';
  RETURN NEW;
END;
$fn$;

REVOKE ALL ON FUNCTION public.notifications_job_notice_type() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS aa_notifications_job_notice_type ON public.notifications;
CREATE TRIGGER aa_notifications_job_notice_type
  BEFORE INSERT ON public.notifications
  FOR EACH ROW
  WHEN (((NEW.type = 'warning'
          AND NEW.title IN ('Your Helpr cancelled', 'Your Helpr didn''t confirm', 'Offer declined', 'Offer expired',
                            'A dispute was opened', 'Job disputed',
                            'Your Helpr hasn''t confirmed yet', 'A Helpr on your crew hasn''t confirmed yet'))
         -- CHANGED 20261208013948 (JOB-550): every 'Job cancelled' follows Changes to my jobs.
         OR (NEW.type IN ('warning', 'info') AND NEW.title = 'Job cancelled'))
        AND COALESCE(NEW.link, '') NOT LIKE '/declutter%')
  EXECUTE FUNCTION public.notifications_job_notice_type();

DROP TRIGGER IF EXISTS trg_email_jobs_notice ON public.notifications;
CREATE TRIGGER trg_email_jobs_notice
  AFTER INSERT ON public.notifications
  FOR EACH ROW
  WHEN (public.jobs_notice_email_type(NEW.type, NEW.title) IS NOT NULL
        AND COALESCE(NEW.link, '') NOT LIKE '/declutter%'
        AND COALESCE(NEW.link, '') NOT LIKE '/admin%'
        -- CHANGED 20261208013948 (JOB-550): a refiled 'Job cancelled' keeps the email it had before (none here).
        AND COALESCE(current_setting('app.job_cancel_refiled', true), '') IS DISTINCT FROM NEW.id::text)
  EXECUTE FUNCTION public.email_jobs_notice();

-- JOB-550: the always-on "Don't go" reminder is recognised on the type its row is stored as.
DO $do$
BEGIN
  IF to_regclass('public.job_reminder_types') IS NOT NULL THEN
    UPDATE public.job_reminder_types
       SET match_type = 'job_updates'
     WHERE kind = 'job_cancelled';
  END IF;
END
$do$;
