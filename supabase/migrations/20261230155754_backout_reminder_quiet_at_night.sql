-- Owner, 2026-12-30 (question 32; audit MNO-09): "someone backed out, tap Got it" repeated every 2 hours all night until it
-- was tapped (her earlier rule, Q1575). It is quiet from 9 PM to 8 AM in Louisiana now, and goes on after 8 AM.
--
-- WHAT STILL GOES AT NIGHT: a job that starts before 9 AM of the morning ahead (or later this same night), because by 8 AM
-- it is too late to change plans. A job with no start time is never one of those: it is "any time that day".
-- THE FIRST NOTICE is not touched: record_backout_notice still tells the person at once, day or night.
-- NO START TIME: the reminders stopped at the midnight that starts the day, so a night pause would have been their end.
-- Such a job is now reminded until its day is over (8 AM to 9 PM), which is when the rest of the server calls it past
-- (20261102100421). It still begins 24 hours before that midnight, as before.
--
-- RESTATED from the live function (pg_get_functiondef, 2026-12-30), so it carries backout_notice_text_now (20261226052718)
-- and the "Tap Got it" line (20261228084053). Only the marked lines change. The push, the text and the email all come from
-- the INSERT, so all three are quiet together. MONEY: none. AUTHZ: unchanged (server only).
-- Replay-safe: CREATE OR REPLACE. Proof: src/test/pglite/backoutReminderQuietAtNight.pglite.mjs and
-- src/test/pglite/sweepCentralStartClock.pglite.mjs. Guard: src/test/backoutReminderQuietAtNight.test.ts.

CREATE OR REPLACE FUNCTION public.sweep_backout_notice_reminders()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $fn$
DECLARE
  r record;
  v_text record;
  v_sent integer := 0;
  v_link text;
  v_new uuid;
  -- CHANGED (owner 2026-12-30): the Louisiana clock. Night is 9 PM to 8 AM; its morning ahead is 3 hours later's date.
  v_local timestamp := now() AT TIME ZONE 'America/Chicago';
  v_night boolean := v_local::time >= '21:00'::time OR v_local::time < '08:00'::time;
  v_early_until timestamp := (v_local + interval '3 hours')::date + '09:00'::time;
BEGIN
  -- A notice whose job closed after it was written has nothing left to say.
  PERFORM public.close_moot_backout_notices(NULL);

  FOR r IN
    SELECT n.id, n.user_id, n.backout_kind, n.actor_name, n.created_at AS notice_at, j.id AS job_id, j.title, j.customer_id,
           CASE WHEN j.parent_job_id IS NOT NULL THEN j.date_needed END AS visit_date
      FROM public.backout_notices n
      JOIN public.jobs j ON j.id = n.job_id
     WHERE n.acknowledged_at IS NULL
       AND public.backout_notice_applies(n.backout_kind, j.status::text)
       AND n.created_at < now() - interval '30 minutes'
       AND (n.last_push_at IS NULL OR n.last_push_at < now() - interval '2 hours')
       AND j.date_needed IS NOT NULL
       AND (j.date_needed + COALESCE(j.start_time, '00:00'::time)) AT TIME ZONE 'America/Chicago' <= now() + interval '24 hours'
       -- CHANGED (owner 2026-12-30): with no start time it goes on through the day itself.
       AND (CASE WHEN j.start_time IS NULL THEN (j.date_needed + 1) + '00:00'::time ELSE j.date_needed + j.start_time END)
           AT TIME ZONE 'America/Chicago' >= now()
       -- CHANGED (owner 2026-12-30): quiet at night, unless the job starts before 9 AM.
       AND (NOT v_night OR (j.start_time IS NOT NULL AND j.date_needed + j.start_time < v_early_until))
     FOR UPDATE OF n SKIP LOCKED
  LOOP
    SELECT * INTO v_text FROM public.backout_notice_text_now(r.backout_kind, r.actor_name, r.title, r.visit_date, public.job_reopen_state(r.job_id));
    v_link := CASE WHEN r.user_id = r.customer_id THEN '/posts?job=' ELSE '/jobs?job=' END || r.job_id::text;
    v_new := NULL;
    -- Every repeat is still a new row: its INSERT is what sends the push, the SMS and the email, unchanged.
    INSERT INTO public.notifications (user_id, title, message, type, link)
    -- 20261228084053 (MNO-09): it says how to stop it.
    VALUES (r.user_id, v_text.title, v_text.message || ' Tap Got it on the job to stop these reminders.', 'warning', v_link)
    RETURNING id INTO v_new;
    -- 20261209212000 (JOB-423): one bell row per back-out. The earlier identical rows of this notice go,
    -- so the bell keeps only the newest, unread, with the newest time.
    IF v_new IS NOT NULL THEN
      DELETE FROM public.notifications o
       WHERE o.user_id = r.user_id
         AND o.id <> v_new
         AND o.link IS NOT DISTINCT FROM v_link
         AND o.title IS NOT DISTINCT FROM v_text.title
         AND o.message IN (v_text.message, v_text.message || ' Tap Got it on the job to stop these reminders.')
         AND o.created_at >= r.notice_at - interval '1 minute';
    END IF;
    UPDATE public.backout_notices SET last_push_at = now() WHERE id = r.id;
    v_sent := v_sent + 1;
  END LOOP;
  RETURN v_sent;
END;
$fn$;
REVOKE ALL ON FUNCTION public.sweep_backout_notice_reminders() FROM PUBLIC, anon, authenticated;
