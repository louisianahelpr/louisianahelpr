-- BDQ-05: an email that is waiting when our email sender has trouble waits, and goes out once when the sender is back.
--
-- What was there: process-email-queue counted every read of a message as a try. Five failed runs (25 to 30 minutes), or
-- 60 minutes of age, moved it to the dead pile, which nothing sends again. A receipt, a gift card email and a "you're
-- booked" all went that way (email_send_log: 50 rows on 2026-09-13, 30 rows on 2026-10-27).
--
-- Decision, in one place (email_queue_rule), so the worker and the tests read the same rule:
--   * Trouble at the sender never counts against a message. Only a refusal of THIS message (a bad address) does.
--   * Mail that must arrive (receipts, refunds, payouts, gift cards, support, account decisions, and any template this
--     rule does not know) waits up to 7 days, then goes to the dead pile, which alerts.
--   * News that stops helping has its own end (a reminder ends when the job starts, a "pickup in 1 hour" after an hour,
--     job news after 3 days, a job match or a summary after 1 day). Past it the message is dropped on purpose: logged
--     'suppressed' with the reason and counted in the run's result, never in the dead pile.
--   * Sign-in mail keeps its 15 minutes (email_send_state); its links end soon and the person can ask again.
--   * The most important mail goes first: sign-in, then reminders about today, then money, then job news, then the rest.
--
-- The bookkeeping lives in pgmq's own `headers` column (nobody else writes it here): refusals, sender_tries, waiting.
-- note_email_queue_waiting() tells the owner ONCE a day when real mail has waited more than 30 minutes for the sender,
-- and closes that alert itself when nothing waits any more.
--
-- read_email_batch keeps its name and arguments and only answers more columns, so the worker that is live while this
-- deploys keeps working. Replay-safe. Proof: src/test/pglite/emailQueueOutage.pglite.mjs.

ALTER TABLE public.email_send_state ALTER COLUMN transactional_email_ttl_minutes SET DEFAULT 10080;
UPDATE public.email_send_state SET transactional_email_ttl_minutes = 10080 WHERE transactional_email_ttl_minutes = 60;

CREATE OR REPLACE FUNCTION public.email_queue_rule(p_queue text, p_message jsonb, p_enqueued_at timestamptz)
RETURNS TABLE(importance integer, good_until timestamptz, lapse text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $fn$
DECLARE
  v_label  text := COALESCE(NULLIF(p_message ->> 'label', ''), p_message ->> 'template_name', '');
  -- send-notification-email's own note of what the notice is: the English title and the job it is about.
  v_title  text := COALESCE(p_message #>> '{notice,title}', '');
  v_job    text := p_message #>> '{notice,job_id}';
  v_start  timestamptz;
  v_status text;
  v_auth   integer;
  v_keep   integer;
  v_ends   text;
BEGIN
  SELECT s.auth_email_ttl_minutes, s.transactional_email_ttl_minutes INTO v_auth, v_keep
    FROM public.email_send_state s LIMIT 1;
  IF p_queue = 'auth_emails' THEN
    RETURN QUERY SELECT 0, p_enqueued_at + make_interval(mins => COALESCE(v_auth, 15)), 'dead'::text;
    RETURN;
  END IF;

  IF v_label LIKE 'notification\_%' THEN
    -- WHEN A NOTICE STOPS HELPING, by its title and not by its type: "2 hours left to choose a pickup" is filed under
    -- Declutter sales beside "Payment received". A new title must be put here or named as having no end of its own:
    -- src/test/emailTitlesHaveAnEnd.test.ts reads every title the code can email and fails on one in neither place.
    v_ends := CASE
      WHEN v_title IN ('Still on for tomorrow?', 'Still on for today?', 'Confirm you''ll be there', 'Please confirm',
                       'Your Helpr hasn''t confirmed yet', 'You''re both confirmed', 'You have a job today',
                       'Your job starts in 2 hours', 'Starting soon', 'Time to head out', 'Pick someone today',
                       'Your job expires soon', 'Your crew comes tomorrow', 'Your crew job is tomorrow', 'Job reposted')
        OR v_title LIKE '% confirmed the job'
        THEN 'start'
      WHEN v_title IN ('Pay soon to keep your item', 'Pickup in 1 hour', 'Porch pickup in 1 hour', 'Meetup in 1 hour',
                       'Your buyer is at the meeting spot', 'The seller is at the meeting spot')
        OR v_title LIKE 'Pickup at %' OR v_title LIKE 'Porch pickup at %' OR v_title LIKE 'Meetup at %'
        OR v_title LIKE '% within 30 minutes'
        THEN '1 hour'
      WHEN v_title IN ('Visit in 2 hours', 'Back on your job in 2 hours', 'Your Helpr is back in 2 hours',
                       '2 hours left to check out', '2 hours left to choose a pickup', 'Book a time to meet: 2 hours left',
                       'No delivery time yet: 2 hours left', 'Pick a delivery time: 2 hours left',
                       'Pick a pickup time: 2 hours left')
        THEN '2 hours'
      WHEN v_title IN ('Running late', 'Your buyer is on the way')
        OR v_title LIKE '% is on the way' OR v_title LIKE '% is on the way back' OR v_title LIKE '% has arrived'
        OR v_title LIKE '% is back at the job' OR v_title LIKE '% started working again'
        THEN '3 hours'
      WHEN v_title IN ('It''s on the porch: pick it up today', 'Confirm you''ll be back today',
                       'Your Helpr hasn''t confirmed today', 'Did you finish today?', 'Not marked done yet',
                       'Today is your fix day', 'Your permit runs out today', 'About 12 hours left',
                       'Trade offer: about 12 hours left', 'Pickup coming up', 'Helpr pickup coming up', 'Delivery coming up',
                       'Your move is tomorrow', 'Start time passed', 'Work has started', 'Arrival confirmed',
                       'Answer your job offer', 'Job offer closes soon', 'Offer closes soon', 'Guarantee answer due soon',
                       'Job refund request closes soon', 'Refund offer closes soon', 'Refund request closes soon',
                       'Return closes soon', 'No-show answer due soon', 'Order drops soon', 'Your fix is due soon',
                       'A quote is waiting on you', 'A counter-offer is waiting on you', 'Your item is on its way')
        OR v_title LIKE '% started work'
        THEN '12 hours'
      WHEN v_title IN ('Check out within 24 hours', 'Choose a pickup within 24 hours', 'Reserved for you: check out in 24 hours',
                       'Bundle accepted: pay within 24 hours', 'It''s yours: pick a pickup time',
                       'Trade accepted: pick a pickup time', 'Trade set: pick a pickup time',
                       'Trade accepted: choose a pickup within 48 hours',
                       'Pick a new delivery time', 'That day filled up', 'Answer the offer', 'Your Helpr can''t get to you',
                       'The seller says you didn''t come', 'The shop says you didn''t come',
                       'Answer the new order', 'Answer the refund offer', 'Answer the refund request',
                       'Answer the no-show report', 'Answer the Helpr Guarantee request', 'Answer the job refund request',
                       'Check the fix', 'Did your Helpr fix it?', 'Job day ended', 'Please review the work',
                       'Still have this delivery?', 'Is your delivery still coming?', 'Tap Picked up on this delivery',
                       'New job offer', 'You got a direct job offer!', 'New delivery near you', 'Delivery near you pays more',
                       'Delivery near you is open again', 'A free one near you', 'Save a card to get your bundle',
                       'Your Wanted post ends soon', 'Your permit runs out tomorrow')
        OR v_title LIKE 'Pick a pickup time by %' OR v_title LIKE 'Pick a delivery time by %' OR v_title LIKE 'Book a time to meet by %'
        THEN '24 hours'
    END;

    IF v_ends = 'start' THEN
      -- A job's own start: no use once it started, or once the job is over or off. "Job reposted" tells a Helpr not to go,
      -- which is just as true once that job is off.
      IF v_job ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
        SELECT (j.date_needed + COALESCE(j.start_time, '23:59:59'::time)) AT TIME ZONE 'America/Chicago', j.status::text
          INTO v_start, v_status FROM public.jobs j WHERE j.id = v_job::uuid;
      END IF;
      IF v_status IN ('cancelled', 'completed') AND v_title <> 'Job reposted' THEN
        v_start := p_enqueued_at;
      END IF;
      -- No start known (the job is gone, or has no date): a day. LEAST alone would skip the null and answer 3 days.
      RETURN QUERY SELECT 1, CASE WHEN v_start IS NULL THEN p_enqueued_at + interval '24 hours'
                                  ELSE LEAST(v_start, p_enqueued_at + interval '3 days') END, 'old_news'::text;
      RETURN;
    ELSIF v_ends IS NOT NULL THEN
      RETURN QUERY SELECT 1, p_enqueued_at + v_ends::interval, 'old_news'::text;
      RETURN;
    ELSIF v_label IN ('notification_payments', 'notification_financial_alerts', 'notification_shops_orders',
                      'notification_declutter_sales', 'notification_declutter_refunds', 'notification_system') THEN
      RETURN QUERY SELECT 2, p_enqueued_at + make_interval(mins => COALESCE(v_keep, 10080)), 'dead'::text;
      RETURN;
    ELSIF v_label IN ('notification_job_matches', 'notification_declutter_price_drops', 'notification_declutter_wanted') THEN
      RETURN QUERY SELECT 4, p_enqueued_at + interval '1 day', 'old_news'::text;
      RETURN;
    END IF;
    RETURN QUERY SELECT 3, p_enqueued_at + interval '3 days', 'old_news'::text;
    RETURN;
  END IF;

  IF v_label = 'admin_password_reset' THEN
    -- The link in it ends after an hour; the admin has to send a new one, so this one alerts.
    RETURN QUERY SELECT 1, p_enqueued_at + interval '1 hour', 'dead'::text;
  ELSIF v_label LIKE 'confirm\_reminder\_%' THEN
    RETURN QUERY SELECT 3, p_enqueued_at + interval '1 hour', 'old_news'::text;
  ELSIF v_label IN ('owner_daily_summary', 'admin_weekly_digest') OR v_label LIKE 'gift\_price\_%' THEN
    RETURN QUERY SELECT 4, p_enqueued_at + interval '1 day', 'old_news'::text;
  ELSIF v_label LIKE 'welcome\_%' OR v_label LIKE 'come\_back\_%'
        OR v_label IN ('re_engagement', 'signup_lead_reminder') THEN
    RETURN QUERY SELECT 5, p_enqueued_at + interval '3 days', 'old_news'::text;
  ELSE
    RETURN QUERY SELECT 2, p_enqueued_at + make_interval(mins => COALESCE(v_keep, 10080)), 'dead'::text;
  END IF;
END;
$fn$;
REVOKE ALL ON FUNCTION public.email_queue_rule(text, jsonb, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.email_queue_rule(text, jsonb, timestamptz) TO service_role;

-- The answer has more columns now, which CREATE OR REPLACE refuses: dropped and made again in this one transaction.
DROP FUNCTION IF EXISTS public.read_email_batch(text, integer, integer);
CREATE FUNCTION public.read_email_batch(queue_name text, batch_size integer, vt integer)
RETURNS TABLE(msg_id bigint, read_ct integer, message jsonb, enqueued_at timestamptz, good_until timestamptz, lapse text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $fn$
BEGIN
  IF queue_name NOT IN ('auth_emails', 'transactional_emails') THEN
    RAISE EXCEPTION 'unknown_email_queue' USING ERRCODE = '22023';
  END IF;
  -- pgmq.read's own shape (claim visible rows, SKIP LOCKED, hide them for vt seconds), in order of importance.
  RETURN QUERY EXECUTE format($q$
    WITH due AS (
      -- One that failed after three calls back by a working sender (wake_waiting_emails) goes last: two such at the
      -- front end every run of the worker, and nobody else's mail moves.
      SELECT m.msg_id, r.importance + CASE WHEN COALESCE((m.headers ->> 'wakes')::int, 0) >= 3 THEN 10 ELSE 0 END AS importance,
             r.good_until, r.lapse
        FROM pgmq.%1$I m
       CROSS JOIN LATERAL public.email_queue_rule(%2$L, m.message, m.enqueued_at) r
       WHERE m.vt <= clock_timestamp()
       ORDER BY 2, m.msg_id
       LIMIT $1
         FOR UPDATE OF m SKIP LOCKED
    ), taken AS (
      UPDATE pgmq.%1$I m
         SET vt = clock_timestamp() + make_interval(secs => $2),
             read_ct = m.read_ct + 1,
             headers = m.headers - 'waiting'
        FROM due
       WHERE m.msg_id = due.msg_id
      RETURNING m.msg_id, m.read_ct, m.message, m.enqueued_at, due.good_until, due.lapse, due.importance
    )
    SELECT t.msg_id, t.read_ct, t.message, t.enqueued_at, t.good_until, t.lapse FROM taken t ORDER BY t.importance, t.msg_id
  $q$, 'q_' || queue_name, queue_name) USING batch_size, vt;
END;
$fn$;
REVOKE ALL ON FUNCTION public.read_email_batch(text, integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.read_email_batch(text, integer, integer) TO service_role;

-- A send that did not work. p_refused: the sender said no to this message; answers how many times it has. Otherwise the
-- sender itself had trouble: the message waits a little longer each time (4, 9, 19, then 29 minutes; sign-in mail
-- always 4, one run of the worker) and is marked 'waiting' so wake_waiting_emails can call it back at once.
CREATE OR REPLACE FUNCTION public.defer_email(queue_name text, message_id bigint, refused boolean)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $fn$
DECLARE
  v_count integer;
BEGIN
  IF queue_name NOT IN ('auth_emails', 'transactional_emails') THEN
    RAISE EXCEPTION 'unknown_email_queue' USING ERRCODE = '22023';
  END IF;
  IF refused THEN
    EXECUTE format($q$
      UPDATE pgmq.%I m
         SET headers = COALESCE(m.headers, '{}'::jsonb)
                       || jsonb_build_object('refusals', COALESCE((m.headers ->> 'refusals')::int, 0) + 1),
             vt = clock_timestamp() + interval '4 minutes'
       WHERE m.msg_id = $1 RETURNING (m.headers ->> 'refusals')::int
    $q$, 'q_' || queue_name) INTO v_count USING message_id;
  ELSE
    EXECUTE format($q$
      UPDATE pgmq.%I m
         SET headers = COALESCE(m.headers, '{}'::jsonb)
                       || jsonb_build_object('waiting', true,
                                             'sender_tries', COALESCE((m.headers ->> 'sender_tries')::int, 0) + 1),
             vt = clock_timestamp() + make_interval(mins => CASE WHEN $2 THEN 4 ELSE
                    (ARRAY[4, 9, 19, 29])[LEAST(COALESCE((m.headers ->> 'sender_tries')::int, 0) + 1, 4)] END)
       WHERE m.msg_id = $1 RETURNING (m.headers ->> 'sender_tries')::int
    $q$, 'q_' || queue_name) INTO v_count USING message_id, queue_name = 'auth_emails';
  END IF;
  -- 0: the message is no longer in the queue (another run finished it).
  RETURN COALESCE(v_count, 0);
END;
$fn$;
REVOKE ALL ON FUNCTION public.defer_email(text, bigint, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.defer_email(text, bigint, boolean) TO service_role;

-- The sender took an email again: everything that was waiting for it is due now, so the next batch is again the most
-- important mail and not whatever was never tried. A message another run holds is not 'waiting' and is left alone. Three times at
-- most: one that keeps failing while the sender takes others is that message's own trouble, and waits its 29 minutes.
CREATE OR REPLACE FUNCTION public.wake_waiting_emails()
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $fn$
DECLARE
  v_n     integer;
  v_total integer := 0;
  v_queue text;
BEGIN
  FOREACH v_queue IN ARRAY ARRAY['q_auth_emails', 'q_transactional_emails'] LOOP
    EXECUTE format('UPDATE pgmq.%I SET vt = clock_timestamp(), headers = (headers - ''waiting'')
                            || jsonb_build_object(''wakes'', COALESCE((headers ->> ''wakes'')::int, 0) + 1)
                     WHERE headers ? ''waiting'' AND vt > clock_timestamp()
                       AND COALESCE((headers ->> ''wakes'')::int, 0) < 3', v_queue);
    GET DIAGNOSTICS v_n = ROW_COUNT;
    v_total := v_total + v_n;
  END LOOP;
  RETURN v_total;
END;
$fn$;
REVOKE ALL ON FUNCTION public.wake_waiting_emails() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.wake_waiting_emails() TO service_role;

CREATE OR REPLACE FUNCTION public.note_email_queue_waiting()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $fn$
DECLARE
  v_count  bigint;
  v_oldest timestamptz;
BEGIN
  -- Mail the sender has failed to take at least once, more than 30 minutes old, to a real person.
  SELECT count(*), min(w.enqueued_at) INTO v_count, v_oldest
    FROM (SELECT m.enqueued_at, m.message, m.headers FROM pgmq.q_auth_emails m
          UNION ALL
          SELECT m.enqueued_at, m.message, m.headers FROM pgmq.q_transactional_emails m) w
   WHERE w.headers ? 'sender_tries'
     AND w.enqueued_at < now() - interval '30 minutes'
     AND NOT public.is_seed_email(w.message ->> 'to');

  IF v_count = 0 THEN
    UPDATE public.ops_alert_ledger
       SET status = 'closed', closed_at = now(), updated_at = now(),
           closed_evidence = format('note_email_queue_waiting at %s: no email is waiting for the sender', now())
     WHERE source = 'email-sender-waiting' AND status <> 'closed';
    RETURN jsonb_build_object('waiting', 0, 'reported', false);
  END IF;

  -- Once a day while it lasts, not once a run.
  IF EXISTS (SELECT 1 FROM public.error_logs e
              WHERE COALESCE(e.tags ->> 'origin', '') <> 'client' AND e.tags ->> 'source' = 'email-sender-waiting'
                AND e.created_at > now() - interval '24 hours') THEN
    RETURN jsonb_build_object('waiting', v_count, 'reported', false);
  END IF;

  INSERT INTO public.error_logs (severity, message, tags, context)
  VALUES ('error',
          format('Emails are waiting: our email sender (Resend) is not taking them — %s waiting, the oldest since %s UTC. They are safe and go out by themselves when it works again. Check Resend''s status page, our API key and the daily limit.',
                 v_count, to_char(v_oldest AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI')),
          jsonb_build_object('source', 'email-sender-waiting', 'area', 'email'),
          jsonb_build_object('waiting', v_count, 'oldest_enqueued_at', v_oldest));
  RETURN jsonb_build_object('waiting', v_count, 'reported', true);
END;
$fn$;
REVOKE ALL ON FUNCTION public.note_email_queue_waiting() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.note_email_queue_waiting() TO service_role;
