-- Messages audit 12-27: job notices that came twice, or came too late in the night.
--
-- MNO-12 helper_running_late: one tap on "Running late" sent the poster two alerts in the same second, one for the chat
--        line and one for the notice with the new arrival time. The chat line is still written; only the notice alerts
--        (notify_message_recipient reads the setting, 20261228084052).
-- MNO-11 sms_claim_due: a cancellation text written after 9 PM waited until 8 AM, so a Helpr due at 7 could already be
--        driving. It goes at once when the job starts within 12 hours. Only the first one of a night: the back-out
--        reminder repeats every 2 hours, and those texts keep waiting for the morning. The member's own quiet hours
--        still hold every text.
-- MNO-09 sweep_backout_notice_reminders: the reminder repeats until "Got it" is tapped (owner, Q1575) and never said so.
--        It says so now. Whether it should also pause at night is the owner's call: not changed here.
--
-- PATCHED IN PLACE, not restated: 20261226052721 changed sms_claim_due the same way, so the last full text of it in
-- these files is older than the live function. Each piece must be found or be there already; anything else stops the
-- migration. Replay-safe: a second run finds its own text. MONEY: none. AUTHZ: none (grants are untouched).
-- Proof: src/test/pglite/oneTapOneAlertAndNightCancels.pglite.mjs.

DO $migrate$
DECLARE
  r     record;
  v_oid oid;
  v_def text;
BEGIN
  FOR r IN
    SELECT * FROM (VALUES
      (10, 'helper_running_late',
           $old$  INSERT INTO public.messages (job_id, sender_id, receiver_id, content, read, is_system)
  VALUES (p_job_id, v_uid, v_job.customer_id,
          'Running about ' || p_minutes || ' minutes late. Sorry for the wait.', false, false);
$old$,
           $new$  -- CHANGED 20261228084053 (MNO-12): the notice below is the alert, so this line sends none of its own.
  PERFORM set_config('app.message_has_own_notice', 'on', true);
  INSERT INTO public.messages (job_id, sender_id, receiver_id, content, read, is_system)
  VALUES (p_job_id, v_uid, v_job.customer_id,
          'Running about ' || p_minutes || ' minutes late. Sorry for the wait.', false, false);
  PERFORM set_config('app.message_has_own_notice', '', true);
$new$),
      (20, 'sms_claim_due',
           $old$    v_urgent := r.kind IN ('job_offer', 'starting_soon');
$old$,
           $new$    -- CHANGED 20261228084053 (MNO-11): a cancelled job that starts within 12 hours is told now, not at 8 AM. Once:
    -- the back-out reminder repeats, and its later texts wait. A job with no start time counts from 8 AM of its day.
    v_urgent := r.kind IN ('job_offer', 'starting_soon')
      OR (r.kind = 'job_cancelled'
          AND EXISTS (SELECT 1 FROM public.jobs j
                       WHERE j.id = n.job_id AND j.date_needed IS NOT NULL
                         AND (j.date_needed + COALESCE(j.start_time, '08:00'::time)) AT TIME ZONE 'America/Chicago'
                             BETWEEN v_now AND v_now + interval '12 hours')
          AND NOT EXISTS (SELECT 1 FROM public.sms_messages m
                           WHERE m.user_id = r.user_id AND m.kind = 'job_cancelled' AND m.id <> r.id
                             AND m.status IN ('queued', 'sent') AND COALESCE(m.sent_at, m.created_at) > v_now - interval '12 hours'
                             -- Per job: a text from before this job was cancelled was about another one.
                             AND m.created_at >= COALESCE((SELECT max(b.created_at) FROM public.backout_notices b
                                                            WHERE b.job_id = n.job_id AND b.user_id = r.user_id), '-infinity'::timestamptz)));
$new$),
      (30, 'sweep_backout_notice_reminders',
           $old$    VALUES (r.user_id, v_text.title, v_text.message, 'warning', v_link)
$old$,
           $new$    -- CHANGED 20261228084053 (MNO-09): it says how to stop it.
    VALUES (r.user_id, v_text.title, v_text.message || ' Tap Got it on the job to stop these reminders.', 'warning', v_link)
$new$),
      (40, 'sweep_backout_notice_reminders',
           $old$         AND o.message IS NOT DISTINCT FROM v_text.message
$old$,
           $new$         AND o.message IN (v_text.message, v_text.message || ' Tap Got it on the job to stop these reminders.')
$new$)
    ) AS t(ord, fn, old_text, new_text)
    ORDER BY ord
  LOOP
    SELECT p.oid INTO v_oid
      FROM pg_proc p JOIN pg_namespace ns ON ns.oid = p.pronamespace
     WHERE ns.nspname = 'public' AND p.proname = r.fn;
    IF v_oid IS NULL THEN
      RAISE WARNING 'job notice alerts %: public.% does not exist, skipped', r.ord, r.fn;
      CONTINUE;
    END IF;
    v_def := pg_get_functiondef(v_oid);
    CONTINUE WHEN position(r.new_text in v_def) > 0; -- a replay
    IF position(r.old_text in v_def) = 0 THEN
      -- Fail closed: the function moved, and a silent skip would ship half.
      RAISE EXCEPTION 'job notice alerts %: the text to change is not in public.%', r.ord, r.fn;
    END IF;
    EXECUTE replace(v_def, r.old_text, r.new_text);
  END LOOP;
END
$migrate$;
