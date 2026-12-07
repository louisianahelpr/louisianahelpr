-- JOB-604 (fix queue 12-03 Q1-22): blocking someone did not stop "<name> is waiting on your reply" reminders or
-- their old message alerts.
--
-- 1. sweep_unread_message_reminders (newest: 20261111194802, verbatim) checked thread_mutes but never user_blocks, so
--    a member who blocked a sender without opening their messages got "<blocked name> is waiting on your reply" 15
--    minutes later by bell, push and text, and again at 2 hours. The person who was blocked got the same about the
--    blocker. It now skips any conversation with a block either way.
-- 2. block_user_and_settle never touched messages or notifications, so the earlier 'message' bell rows (the
--    blocked person's first 80 characters) stayed unread in the bell and the Inbox badge, and tapping one opened a
--    dead chat. A new AFTER INSERT trigger on user_blocks deletes, both ways, the UNREAD 'message' notifications whose
--    link names the other person (notify_message_recipient and the sweep both write '...&userId=<sender>'), and marks
--    the unread messages between the two read, so neither the badge nor a later reminder counts them.
--    (enforce_message_non_sender_read_only keeps read as it was on a row the blocking member sent; their own
--    received rows are what flips.) A pending text for a deleted alert is then skipped by sms_claim_due itself
--    ('notification_missing', 20261112075428), so no text names the blocked person either.
--    Same shape as declutter_close_offers_across_block: the block itself never fails; a failure goes to error_logs.
--
-- Proof: src/test/pglite/blockStopsMessageReminders.pglite.mjs.

CREATE OR REPLACE FUNCTION public.sweep_unread_message_reminders(p_now timestamptz DEFAULT now())
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $fn$
DECLARE
  r record;
  v_sent integer := 0;
  v_rung smallint;
  v_day_start timestamptz := date_trunc('day', p_now AT TIME ZONE 'America/Chicago') AT TIME ZONE 'America/Chicago';
  v_today integer;
  v_name text;
  v_job_title text;
BEGIN
  IF public.unread_reminder_quiet(p_now) THEN
    RETURN 0;
  END IF;

  -- One row per conversation: its OLDEST unread message at least 15 minutes old.
  FOR r IN
    SELECT DISTINCT ON (m.receiver_id, m.job_id, m.sender_id)
           m.id, m.receiver_id, m.sender_id, m.job_id, m.created_at,
           m.job_id::text || ':' || m.sender_id::text AS conv
      FROM public.messages m
     WHERE m.read = false
       AND m.created_at <= p_now - interval '15 minutes'
       -- Older than a week is not a reminder, it is an archive.
       AND m.created_at > p_now - interval '7 days'
       AND m.job_id IS NOT NULL
       AND m.team_thread_user_id IS NULL
       AND COALESCE(m.is_system, false) = false
       AND COALESCE(m.flagged_hidden, false) = false
       AND m.sender_id IS NOT NULL AND m.receiver_id IS NOT NULL AND m.sender_id <> m.receiver_id
       AND NOT EXISTS (
         SELECT 1 FROM public.thread_mutes tm
          WHERE tm.user_id = m.receiver_id AND tm.job_id = m.job_id AND tm.other_user_id = m.sender_id
            AND (tm.mute_until IS NULL OR tm.mute_until > p_now))
       -- JOB-604 (20261206162525): a block, either way, ends the reminders about that person. Read from user_blocks
       -- directly: are_users_blocked answers NULL outside a member, server or trigger context.
       AND NOT EXISTS (
         SELECT 1 FROM public.user_blocks ub
          WHERE (ub.blocker_id = m.receiver_id AND ub.blocked_id = m.sender_id)
             OR (ub.blocker_id = m.sender_id AND ub.blocked_id = m.receiver_id))
     ORDER BY m.receiver_id, m.job_id, m.sender_id, m.created_at
  LOOP
    -- Which rung is due: the 15-minute one first; the 2-hour one only after it, at least 2 hours after the
    -- message and at least 1 hour after the first reminder (a message first reminded at 8 AM after a quiet
    -- night does not get its second one in the same run).
    IF NOT EXISTS (SELECT 1 FROM public.unread_message_reminder_sends s
                    WHERE s.user_id = r.receiver_id AND s.message_id = r.id AND s.rung = 1) THEN
      v_rung := 1;
    ELSIF r.created_at <= p_now - interval '2 hours'
      AND NOT EXISTS (SELECT 1 FROM public.unread_message_reminder_sends s
                       WHERE s.user_id = r.receiver_id AND s.message_id = r.id AND s.rung = 2)
      AND EXISTS (SELECT 1 FROM public.unread_message_reminder_sends s
                   WHERE s.user_id = r.receiver_id AND s.message_id = r.id AND s.rung = 1
                     AND s.sent_at <= p_now - interval '1 hour') THEN
      v_rung := 2;
    ELSE
      CONTINUE;
    END IF;

    -- At most 2 reminders per conversation per Louisiana day.
    SELECT count(*) INTO v_today FROM public.unread_message_reminder_sends s
     WHERE s.user_id = r.receiver_id AND s.conversation = r.conv AND s.sent_at >= v_day_start;
    IF v_today >= 2 THEN
      CONTINUE;
    END IF;

    SELECT public.member_display_name(full_name, 'Someone') INTO v_name FROM public.profiles WHERE user_id = r.sender_id;
    -- CHANGED 20261111194802 (F443): the reminder names the job the message is about.
    v_job_title := NULL;
    SELECT NULLIF(btrim(j.title), '') INTO v_job_title FROM public.jobs j WHERE j.id = r.job_id;
    INSERT INTO public.unread_message_reminder_sends (user_id, message_id, conversation, rung, sent_at)
    VALUES (r.receiver_id, r.id, r.conv, v_rung, p_now)
    ON CONFLICT DO NOTHING;
    INSERT INTO public.notifications (user_id, title, message, type, link, job_id)
    VALUES (
      r.receiver_id,
      'Unread message',
      -- The two rungs differ in words, so suppress_exact_duplicate_notification never drops the second.
      COALESCE(v_name, 'Someone') || CASE WHEN v_rung = 1 THEN ' is waiting on your reply' ELSE ' is still waiting on your reply' END
        || COALESCE(' about "' || v_job_title || '"', '') || '. Next: open the message and reply.',
      'message',
      '/messages?jobId=' || r.job_id::text || '&userId=' || r.sender_id::text,
      r.job_id
    );
    v_sent := v_sent + 1;
  END LOOP;
  RETURN v_sent;
END;
$fn$;
REVOKE ALL ON FUNCTION public.sweep_unread_message_reminders(timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sweep_unread_message_reminders(timestamptz) TO service_role;

CREATE OR REPLACE FUNCTION public.clear_message_alerts_across_block()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
BEGIN
  BEGIN
    DELETE FROM public.notifications n
     WHERE n.type = 'message'
       AND n.read IS NOT TRUE
       AND ((n.user_id = NEW.blocker_id AND n.link LIKE '%&userId=' || NEW.blocked_id::text)
         OR (n.user_id = NEW.blocked_id AND n.link LIKE '%&userId=' || NEW.blocker_id::text));

    UPDATE public.messages m
       SET read = true
     WHERE m.read = false
       AND ((m.receiver_id = NEW.blocker_id AND m.sender_id = NEW.blocked_id)
         OR (m.receiver_id = NEW.blocked_id AND m.sender_id = NEW.blocker_id));
  EXCEPTION WHEN OTHERS THEN
    BEGIN
      INSERT INTO public.error_logs (severity, message, tags, context)
      VALUES ('error', 'Message alerts not cleared across a block',
              jsonb_build_object('source', 'clear_message_alerts_across_block'),
              jsonb_build_object('blocker_id', NEW.blocker_id, 'blocked_id', NEW.blocked_id,
                                 'sqlstate', SQLSTATE, 'error', SQLERRM));
    EXCEPTION WHEN OTHERS THEN
      RAISE WARNING 'clear_message_alerts_across_block: % blocked %, alerts not cleared and the error_logs row failed: %',
        NEW.blocker_id, NEW.blocked_id, SQLERRM;
    END;
  END;
  RETURN NULL;
END;
$fn$;

REVOKE ALL ON FUNCTION public.clear_message_alerts_across_block() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_clear_message_alerts_across_block ON public.user_blocks;
CREATE TRIGGER trg_clear_message_alerts_across_block
  AFTER INSERT ON public.user_blocks
  FOR EACH ROW EXECUTE FUNCTION public.clear_message_alerts_across_block();
