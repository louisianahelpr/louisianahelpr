-- Fix queue 12-03 Q3-22: job-status rows in a chat, and the bell/email a chat row makes.
--
-- FTU-1732 (High, live-observed): helper_mark_on_the_way moves a job accepted -> in_progress, and the status trigger
--   posted "▶ Work started" at that instant, so the poster read that work began while the Helpr was still driving
--   (above the on-the-way and arrived rows). That move now writes no row; the thread's tracker rows say it.
-- FTU-0451 (High): JOB-539 (20261206162152) already sends the status rows only to the people on the job. What was
--   left: the hire row said "✓ Job awarded" (now "✓ Hired", the chip's word; the client reads both:
--   jobStatusAnnouncement.ts, SystemEventRow.tsx), and notify_message_recipient made each status row a bell titled
--   with the poster's name plus a "New message from <poster>" email nobody wrote. Now the bell reads 'Job update'
--   and no email is sent for a status row.
-- FTU-0469: a member's own message in a job thread names the job in the bell title ('Jane D. · "Mow the yard"', cut
--   to 60 characters) and in the email ('... sent you a message about "Mow the yard" on Louisiana Helpr.').
--
-- Newest definitions restated verbatim except the CHANGED blocks: insert_job_status_system_message from
-- 20261206162152, notify_message_recipient from 20261111194802. Trigger functions only; grants restated as before.
-- Proof: src/test/pglite/q322JobStatusRows.pglite.mjs.

CREATE OR REPLACE FUNCTION public.insert_job_status_system_message()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_content text;
BEGIN
  -- Only fire on meaningful status transitions
  IF OLD.status = NEW.status THEN RETURN NEW; END IF;

  -- Q1971 (20261017205845): a job cancelled because its bank payment failed
  -- writes no "✕ Job cancelled" thread row. That row notifies every thread
  -- participant as if the poster sent it (notify_message_recipient), which
  -- would tell an unconfirmed Helpr the owner chose not to tell, and tell a
  -- confirmed one twice. cancel_job_after_failed_bank_payment tells the
  -- people who should hear, in the right words.
  IF COALESCE(current_setting('app.payment_failed_cancel', true), '') = 'on' THEN RETURN NEW; END IF;

  -- Q262: an ownerless job (poster deleted, customer_id SET NULL) has nobody
  -- to attribute the row to, and messages.sender_id is NOT NULL.
  IF NEW.customer_id IS NULL THEN RETURN NEW; END IF;

  -- Compare on ::text so an unknown label degrades to NULL (no message)
  -- instead of raising an enum-cast error that would abort the transition.
  -- CHANGED 20261207173929 (fix queue 12-03 Q3-22):
  --   FTU-0451: the hire row says '✓ Hired', the word the chip and tracker use ("awarded" read as a contest won).
  --   FTU-1732: accepted -> in_progress is the Helpr tapping "I'm on my way" (helper_mark_on_the_way), not work
  --   starting, so it writes no row: the thread already shows "on the way" and "arrived" from the job's own stamps
  --   (jobSystemEvents.ts). A move back to in_progress from anything else (a dispute settled) still says so.
  v_content := CASE NEW.status::text
    WHEN 'accepted'    THEN '✓ Hired'
    WHEN 'in_progress' THEN '▶ Work started'
    WHEN 'completed'   THEN '✓ Job completed'
    WHEN 'cancelled'   THEN '✕ Job cancelled'
    WHEN 'disputed'    THEN '⚠ Dispute opened'
    ELSE NULL
  END;

  -- Expired is not cancelled (owner 10-31, OWNER-DECISIONS "Expired jobs are not cancellations"): a listing that
  -- auto-expire-jobs closed with no Helpr hired was never cancelled by anyone, and nobody but its poster may read it
  -- as Cancelled or Expired. This row is ONE row both parties read (and notify_message_recipient turns it into the
  -- receiver's bell), so it says what is true for both: the job is no longer open. The marker is the client's
  -- jobIsExpiredListing (src/lib/expiredListingInThread.ts): no Helpr, no cancelled_by (auto-expire-jobs never sets
  -- it; poster_cancel_job always does), and the sweep's reason. The poster's own pill says it expired.
  IF NEW.status::text = 'cancelled'
     AND NEW.helper_id IS NULL
     AND NEW.cancelled_by IS NULL
     AND COALESCE(NEW.cancellation_reason, '') LIKE 'Job listing expired%' THEN
    v_content := '✕ No longer open';
  END IF;

  -- CHANGED 20261207173929 (FTU-1732): "I'm on my way" (accepted -> in_progress) is not work starting: no row.
  IF NEW.status::text = 'in_progress' AND OLD.status::text = 'accepted' THEN v_content := NULL; END IF;

  IF v_content IS NULL THEN RETURN NEW; END IF;

  -- Insert one system message per unique participant in this job's threads.
  -- `sender_id = NEW.customer_id` (poster) satisfies the NOT NULL
  -- constraint on the column; `is_system=true` is what marks the row as
  -- system-generated in the UI, so poster-attribution here is a semantic
  -- no-op — both parties see the same system-styled row.
  -- Q262: a participant is NULL when that account was deleted
  -- (messages_receiver_id_fkey ON DELETE SET NULL); nobody to tell.
  -- Q713: a participant blocked with the poster (either direction) is
  -- skipped, with the block trigger's own predicate: otherwise its RAISE
  -- aborts the status change itself.
  -- Q1169: the send limit no longer counts notices, and a party can flip a
  -- job in_progress <-> disputed at will, so the notice brakes itself (and the
  -- notification and push each one fires). A participant is skipped when
  -- (a) their LATEST notice on this job already says this (nothing changed for
  -- them), or (b) they got 6 notices on this job in the last 10 minutes (an
  -- alternating loop). A real move back (X -> Y -> X) is still told: (a) looks
  -- at the latest notice, not at any recent one.
  -- "Latest" orders by created_at, the inserting transaction's start time. Every
  -- status RPC locks the jobs row FOR UPDATE first, so two moves on one job
  -- commit in the order they started (round-3 review, note 3).
  INSERT INTO messages (job_id, sender_id, receiver_id, content, read, is_system)
  SELECT DISTINCT
    NEW.id,
    NEW.customer_id,
    p.participant,
    v_content,
    false,
    true
  FROM (
    SELECT CASE WHEN m.sender_id = NEW.customer_id THEN m.receiver_id ELSE m.sender_id END AS participant
    FROM messages m
    WHERE m.job_id = NEW.id
      AND m.is_system = false
      AND m.sender_id IS NOT NULL
  ) p
  WHERE p.participant IS NOT NULL
    AND public.are_users_blocked(NEW.customer_id, p.participant) IS NOT TRUE
    -- JOB-539 (fix queue 12-03 Q1-22): only people still on the job hear about it. An applicant the poster wrote to
    -- and did not hire is off the job once their application is closed (is_off_job, the same rule that closes
    -- their composer), so no "✕ Job cancelled" or later row reaches them.
    AND NOT public.is_off_job(NEW.id, p.participant)
    -- Hired, started, finished and disputed are about the hired Helpr (or the crew) only. At the moment of the hire an
    -- unhired applicant's application can still be pending, so is_off_job alone would still tell them
    -- "✓ Job awarded" (and the chat chip would read Hired). The cancelled row still reaches every applicant who is
    -- on the job, because a job cancelled before anyone was hired is news for all of them.
    AND (
      NEW.status::text NOT IN ('accepted', 'in_progress', 'completed', 'disputed')
      OR p.participant = NEW.helper_id
      OR EXISTS (SELECT 1 FROM public.group_job_helpers g WHERE g.job_id = NEW.id AND g.helper_id = p.participant)
    )
    AND NOT EXISTS (
      SELECT 1 FROM (
        SELECT d.content FROM messages d
        WHERE d.job_id = NEW.id
          AND d.is_system
          AND d.receiver_id = p.participant
        ORDER BY d.created_at DESC
        LIMIT 1
      ) last
      WHERE last.content = v_content
    )
    AND (
      -- A final state is never capped (round-3 review): cancelled has no way
      -- out and completed only leaves through an admin, so neither can loop,
      -- and a capped one would leave the thread showing a live job.
      NEW.status::text IN ('cancelled', 'completed')
      OR (
        SELECT count(*) FROM messages d
        WHERE d.job_id = NEW.id
          AND d.is_system
          AND d.receiver_id = p.participant
          AND d.created_at > now() - interval '10 minutes'
      ) < 6
    )
  ON CONFLICT DO NOTHING;

  RETURN NEW;
END;
$function$;

-- A trigger function: the trigger machinery runs it, no role calls it.
REVOKE ALL ON FUNCTION public.insert_job_status_system_message() FROM PUBLIC, anon, authenticated;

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
    preview := '📎 Attachment';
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
       AND n.created_at > now() - interval '15 minutes'
  ) THEN
    RETURN NEW;
  END IF;

  SELECT p.message_preview, p.email_messages
    INTO v_show_preview, v_email_on
    FROM public.notification_preferences p
   WHERE p.user_id = NEW.receiver_id;
  -- No row = the column defaults: previews on, message email on.
  v_show_preview := COALESCE(v_show_preview, true);
  v_email_on := COALESCE(v_email_on, true) AND NOT COALESCE(NEW.is_system, false);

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

-- A trigger function: the trigger machinery runs it, no role calls it.
REVOKE ALL ON FUNCTION public.notify_message_recipient() FROM PUBLIC, anon, authenticated;
