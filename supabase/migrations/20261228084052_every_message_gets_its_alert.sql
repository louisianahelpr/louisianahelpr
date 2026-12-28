-- Messages audit 12-27: every message is mentioned to the person it is for, once.
--
-- MNO-07 notify_message_recipient: the app's own "Job update" line and "Unread message" reminder no longer silence what
--        the other person writes in the next 15 minutes. Two lines from the same person are still one alert while the
--        first is unread.
-- MNO-08 sweep_unread_message_reminders: a message written after a reminder gets its own; an old unread message no longer
--        hides every later one. Same limits as before (2 a day for one chat, nothing from 9 PM to 8 AM).
-- MNO-12 a chat line that comes with its own notice sends no second alert (helper_running_late, next migration).
-- MNO-20 an answer to a support ticket is one email, not two.
-- MNO-24 a voice note, photo, PDF or location is named in the alert; map numbers never reach a lock screen.
--
-- Both functions are the newest definitions (20261209214117) with the lines marked CHANGED 20261228084052. Replay-safe: CREATE OR
-- REPLACE. Proof: src/test/pglite/everyMessageGetsItsAlert.pglite.mjs.

CREATE OR REPLACE FUNCTION public.notify_message_recipient()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  sender_name text;
  sender_short text;
  preview text;
  preview_full text;
  v_link text;
  v_show_preview boolean;
  v_email_on boolean;
  v_job_title text;
  v_bell_title text;
BEGIN
  -- Skip self-sends (RLS blocks them but defense-in-depth)
  IF NEW.sender_id IS NULL OR NEW.receiver_id IS NULL OR NEW.sender_id = NEW.receiver_id THEN
    RETURN NEW;
  END IF;

  -- Skip messages flagged as hidden by scan_message_content (the off-
  -- platform-content scanner already created a fraud_flag for the
  -- sender; the recipient never sees these in their UI).
  IF NEW.flagged_hidden = true THEN
    RETURN NEW;
  END IF;

  -- CHANGED 20261228084052 (MNO-12): one tap on "Running late" writes this chat line AND a "Running late" notice with the new
  -- arrival time. helper_running_late sets this for its own chat line, in its own transaction, so the poster is told once.
  IF COALESCE(current_setting('app.message_has_own_notice', true), '') = 'on' THEN
    RETURN NEW;
  END IF;

  -- M4: a muted thread ("Hide alerts") gets no bell, no push and no email.
  -- A snooze that has ended is not a mute, as is_thread_muted and get_muted_threads read it.
  -- The unread count in Messages still moves; mute is not "ignore".
  IF NEW.job_id IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.thread_mutes tm
     WHERE tm.user_id = NEW.receiver_id
       AND tm.job_id = NEW.job_id
       AND tm.other_user_id = NEW.sender_id
       AND (tm.mute_until IS NULL OR tm.mute_until > now())
  ) THEN
    RETURN NEW;
  END IF;

  -- Look up sender's name (NULL-safe fallback to "Someone")
  SELECT public.member_display_name(full_name, 'Someone')
    INTO sender_name
    FROM public.profiles
    WHERE user_id = NEW.sender_id;
  sender_name := COALESCE(sender_name, 'Someone');

  -- "First L.": member_display_name above is formatName (src/lib/utils.ts) in SQL.
  sender_short := sender_name;

  -- Team thread: the staff side speaks as the team, never as one admin.
  IF NEW.team_thread_user_id IS NOT NULL AND NEW.sender_id <> NEW.team_thread_user_id THEN
    sender_short := 'Louisiana Helpr Team';
  END IF;

  -- Build preview. Attachment-only → "📎 Attachment"; text → first 80
  -- chars + ellipsis if longer.
  preview_full := COALESCE(NEW.content, '');
  IF length(trim(preview_full)) = 0 AND NEW.attachment_url IS NOT NULL THEN
    -- CHANGED 20261228084052 (MNO-24): say what it is.
    preview := CASE WHEN NEW.attachment_mime LIKE 'audio/%' THEN 'Voice note'
                    WHEN NEW.attachment_mime LIKE 'image/%' THEN 'Photo'
                    WHEN NEW.attachment_mime = 'application/pdf' THEN 'PDF'
                    ELSE '📎 Attachment' END;
  ELSIF preview_full LIKE '📍 Location: %' THEN
    -- CHANGED 20261228084052 (MNO-24): a shared location is bare map numbers, and never belongs on a lock screen.
    preview := 'Shared a location';
  ELSE
    IF length(preview_full) > 80 THEN
      preview := left(preview_full, 80) || '…';
    ELSE
      preview := preview_full;
    END IF;
  END IF;

  -- Skip empty messages with no attachment (defensive)
  IF length(trim(preview)) = 0 THEN
    RETURN NEW;
  END IF;

  -- CHANGED 20261111194802 (F443): a job's status row ("▶ Work started") names the job in the bell, so a member with
  -- several jobs can tell which one moved. A member's own words stay as written.
  IF COALESCE(NEW.is_system, false) AND NEW.job_id IS NOT NULL THEN
    SELECT NULLIF(btrim(j.title), '') INTO v_job_title FROM public.jobs j WHERE j.id = NEW.job_id;
    IF v_job_title IS NOT NULL THEN
      preview := preview || ': "' || v_job_title || '"';
    END IF;
  END IF;

  -- CHANGED 20261207173929 (fix queue 12-03 Q3-22):
  --   FTU-0469: a member's message in a job thread names the job too, in the bell title and the email, so a Helpr who
  --   applied to several jobs can tell which one it is about. The bell title stays short for a lock screen.
  --   FTU-0451: a status row is not a message from the poster: its bell is titled 'Job update' (the row's text
  --   already names the job), and it sends no "New message from ..." email (the bell stays: owner rule, never trim).
  IF v_job_title IS NULL AND NEW.job_id IS NOT NULL AND NEW.team_thread_user_id IS NULL THEN
    SELECT NULLIF(btrim(j.title), '') INTO v_job_title FROM public.jobs j WHERE j.id = NEW.job_id;
  END IF;
  v_bell_title := CASE
    WHEN COALESCE(NEW.is_system, false) AND NEW.job_id IS NOT NULL THEN 'Job update'
    WHEN v_job_title IS NOT NULL AND NEW.team_thread_user_id IS NULL THEN
      CASE WHEN length(sender_short || ' · "' || v_job_title || '"') > 60
           THEN left(sender_short || ' · "' || v_job_title, 58) || '…"'
           ELSE sender_short || ' · "' || v_job_title || '"' END
    ELSE sender_short
  END;

  -- IMPORTANT: link param is `jobId` (camelCase), matching
  -- searchParams.get("jobId") in src/pages/Messages.tsx. Earlier
  -- version used `job=` and broke deep-link auto-open.
  -- BOTH params. `jobId` stays camelCase to match searchParams.get("jobId");
  -- `userId` is the SENDER, who is the "other user" from the recipient's
  -- point of view. The client required both before it would auto-open a
  -- thread, so a jobId-only link always landed on the inbox instead.
  -- A team-thread row has no job: `teamThread=<the thread's user>` instead,
  -- still carrying `userId=<sender>` so the seed boundary can see the actor.
  v_link := CASE
    WHEN NEW.team_thread_user_id IS NOT NULL THEN
      '/messages?teamThread=' || NEW.team_thread_user_id::text
        || '&userId=' || COALESCE(NEW.sender_id::text, '')
    ELSE
      '/messages?jobId=' || COALESCE(NEW.job_id::text, '')
        || '&userId=' || COALESCE(NEW.sender_id::text, '')
  END;

  -- M6: at most one alert per conversation per 15 minutes (as Declutter order
  -- chat). The link names the conversation from the recipient's side. The lock
  -- makes two messages committed at the same moment take turns.
  PERFORM pg_advisory_xact_lock(hashtextextended('notify_message_recipient:' || NEW.receiver_id::text || v_link, 0));
  IF EXISTS (
    SELECT 1 FROM public.notifications n
     WHERE n.user_id = NEW.receiver_id
       AND n.type = 'message'
       AND n.link = v_link
       -- CHANGED 20261209214117 (JOB-541): only an alert still UNREAD holds the next one back. Once the member opened
       -- the chat (mark_message_notifications_read marks it read), the next reply alerts at once.
       AND n.read = false
       AND n.created_at > now() - interval '15 minutes'
       -- CHANGED 20261228084052 (MNO-07): what a person writes is held back only by an unread alert about a person's own message.
       -- The app's "Job update" line and "Unread message" reminder carry the same type and link, and used to silence the
       -- first message after a hire, a start or a finish.
       AND (COALESCE(NEW.is_system, false) OR n.title NOT IN ('Job update', 'Unread message'))
  ) THEN
    RETURN NEW;
  END IF;

  SELECT p.message_preview, p.email_messages
    INTO v_show_preview, v_email_on
    FROM public.notification_preferences p
   WHERE p.user_id = NEW.receiver_id;
  -- No row = the column defaults: previews on, message email on.
  v_show_preview := COALESCE(v_show_preview, true);
  v_email_on := COALESCE(v_email_on, true) AND NOT COALESCE(NEW.is_system, false)
    -- CHANGED 20261209214117 (JOB-542): a job chat's email waits for sweep_unread_message_reminders (15 minutes, still
    -- unread), so two people chatting live get no "New message" email for each line. A support (team) thread never
    -- reaches that sweep, so it is still emailed here at once.
    AND NEW.team_thread_user_id IS NOT NULL
    -- CHANGED 20261228084052 (MNO-20): an answer to a support ticket is emailed whole by admin-support-reply, which writes this
    -- message with the reply's own id; "New message from Louisiana Helpr Team" beside it was a second email for one answer.
    AND NOT EXISTS (SELECT 1 FROM public.support_replies sr WHERE sr.id = NEW.client_id);

  INSERT INTO public.notifications (user_id, title, message, type, link, read)
  VALUES (
    NEW.receiver_id,
    v_bell_title,
    CASE WHEN v_show_preview THEN preview ELSE 'Sent you a message.' END,
    'message',
    v_link,
    false
  );

  -- H1: the email. Never the words; send-notification-email re-checks the
  -- Email master and email_messages and the seed boundary itself.
  IF v_email_on THEN
    BEGIN
      PERFORM net.http_post(
        url := (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'supabase_url' LIMIT 1) || '/functions/v1/send-notification-email',
        headers := jsonb_build_object(
          'Content-Type', 'application/json',
          'Authorization', 'Bearer ' || (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'service_role_key' LIMIT 1)
        ),
        body := jsonb_build_object(
          'user_id', NEW.receiver_id,
          'title', 'New message from ' || sender_short,
          'message', sender_short || ' sent you a message'
            || CASE WHEN NEW.team_thread_user_id IS NULL THEN COALESCE(' about "' || v_job_title || '"', '') ELSE '' END
            || ' on Louisiana Helpr. Open the conversation to read it and reply.',
          'type', 'message',
          'link', v_link,
          'job_id', NEW.job_id
        )
      );
    EXCEPTION WHEN OTHERS THEN
      -- seed-policy: this logs a failed email queue for a message, not a money or job-state alert; it reads jobs only
      -- for the title (F443). A seed conversation's failed queue is the same defect as a real one, so both are logged.
      INSERT INTO public.error_logs (severity, message, tags, context)
      VALUES ('error', 'new-message email could not be queued',
              jsonb_build_object('source', 'notify_message_recipient'),
              jsonb_build_object('user_id', NEW.receiver_id::text, 'error', SQLERRM));
    END;
  END IF;

  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION public.notify_message_recipient() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.notify_message_recipient() TO service_role;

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
  v_email_on boolean;
BEGIN
  IF public.unread_reminder_quiet(p_now) THEN
    RETURN 0;
  END IF;

  -- One row per conversation, among its unread messages at least 15 minutes old.
  -- CHANGED 20261228084052 (MNO-08): it was always the OLDEST one, so once that had its two reminders every later message in the
  -- chat went without an email or a reminder for a week. Now: the oldest message written since the last first reminder
  -- (rung 1, the one with the email) of this chat; when there is none, the message that reminder was about, for its
  -- second one. So one email covers everything written before it, and whatever comes after gets its own. Still at most 2
  -- reminders a day for one chat, so at most 2 emails, and never between 9 PM and 8 AM.
  FOR r IN
    SELECT DISTINCT ON (m.receiver_id, m.job_id, m.sender_id)
           m.id, m.receiver_id, m.sender_id, m.job_id, m.created_at,
           m.job_id::text || ':' || m.sender_id::text AS conv
      FROM public.messages m
      LEFT JOIN LATERAL (
        SELECT s.sent_at, s.message_id FROM public.unread_message_reminder_sends s
         WHERE s.user_id = m.receiver_id AND s.rung = 1
           AND s.conversation = m.job_id::text || ':' || m.sender_id::text
         ORDER BY s.sent_at DESC
         LIMIT 1) last_first ON true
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
       -- CHANGED 20261209214117 (JOB-606): only a chat that can still be answered. A cancelled job closes its chats at
       -- once, a finished one 24 hours after (job_messaging_closes_at), and an applicant who was not hired is off the
       -- job (is_off_job, the rule that closes their composer), either side.
       AND (public.job_messaging_closes_at(m.job_id) IS NULL OR public.job_messaging_closes_at(m.job_id) > p_now)
       AND NOT public.is_off_job(m.job_id, m.receiver_id)
       AND NOT public.is_off_job(m.job_id, m.sender_id)
       -- CHANGED 20261228084052 (MNO-12): "Running late" told the poster in its own notice, written in the same
       -- transaction as this chat line (so at the same time): no "waiting on your reply" 15 minutes later.
       AND NOT EXISTS (
         SELECT 1 FROM public.notifications n
          WHERE n.user_id = m.receiver_id AND n.title = 'Running late' AND n.job_id = m.job_id AND n.created_at = m.created_at)
     ORDER BY m.receiver_id, m.job_id, m.sender_id,
              (m.created_at > COALESCE(last_first.sent_at, '-infinity'::timestamptz)) DESC,
              (m.id IS NOT DISTINCT FROM last_first.message_id) DESC,
              m.created_at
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

    -- CHANGED 20261209214117 (JOB-542): the job chat's "New message" email moved here from notify_message_recipient.
    -- It goes with the first reminder only, so it reaches someone who has not read the message after 15 minutes,
    -- inside the sweep's quiet hours and its 2-a-day cap. Never the words; send-notification-email re-checks the
    -- Email master, email_messages and the seed boundary itself.
    IF v_rung = 1 THEN
      SELECT p.email_messages INTO v_email_on FROM public.notification_preferences p WHERE p.user_id = r.receiver_id;
      IF COALESCE(v_email_on, true) THEN
        BEGIN
          PERFORM net.http_post(
            url := (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'supabase_url' LIMIT 1) || '/functions/v1/send-notification-email',
            headers := jsonb_build_object(
              'Content-Type', 'application/json',
              'Authorization', 'Bearer ' || (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'service_role_key' LIMIT 1)
            ),
            body := jsonb_build_object(
              'user_id', r.receiver_id,
              'title', 'New message from ' || COALESCE(v_name, 'Someone'),
              'message', COALESCE(v_name, 'Someone') || ' sent you a message'
                || COALESCE(' about "' || v_job_title || '"', '')
                || ' on Louisiana Helpr. Open the conversation to read it and reply.',
              'type', 'message',
              'link', '/messages?jobId=' || r.job_id::text || '&userId=' || r.sender_id::text,
              'job_id', r.job_id
            )
          );
        EXCEPTION WHEN OTHERS THEN
          -- seed-policy: a failed email queue for an unread message, not a money or job-state alert. A seed
          -- conversation's failed queue is the same defect as a real one, so both are logged.
          INSERT INTO public.error_logs (severity, message, tags, context)
          VALUES ('error', 'new-message email could not be queued',
                  jsonb_build_object('source', 'sweep_unread_message_reminders'),
                  jsonb_build_object('user_id', r.receiver_id::text, 'error', SQLERRM));
        END;
      END IF;
    END IF;
    v_sent := v_sent + 1;
  END LOOP;
  RETURN v_sent;
END;
$fn$;
REVOKE ALL ON FUNCTION public.sweep_unread_message_reminders(timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sweep_unread_message_reminders(timestamptz) TO service_role;
