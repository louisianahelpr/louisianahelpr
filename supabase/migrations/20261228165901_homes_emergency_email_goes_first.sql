-- HOM-03 (homes audit 12-27) with BDQ-05: after trouble at the email sender, a rental emergency's email is the first to go.
--
-- What was there: "Emergency at your rental" was one more piece of job news. It waited behind sign-in and money mail, and
-- after 3 days it was dropped without anyone being told.
--
--   * email_queue_rule: that title, on a notification_job_updates email, comes before everything (importance -1), is kept as long as money mail (7 days), and
--     then goes to the dead pile, which alerts. Restated whole from 20261228115053 (its newest definition); every other
--     answer is the same, with these titles given an end. 12 hours, they are about today: "Last day for your listing" and
--     the Shops ones "Order due today", "Orders due today", "Your order is for today", "Last day for the ready photo" (sent
--     from 8 AM, ends at midnight). 24 hours: "The tenant can't do that time", and the Shops ones "Order due tomorrow",
--     "Orders due tomorrow", "Your order is for tomorrow", "Your order isn't ready yet", "This order isn't marked ready".
--   * read_emergency_emails: the worker empties sign-in mail before it opens the other queue, so being first in the other
--     queue is not enough. process-email-queue asks this one before both, for one batch, and goes on to the other
--     mail after two failures. One that failed after three calls back by a working sender is left to read_email_batch,
--     which puts it last.
--
--   * defer_email: while the sender is down an emergency is tried again every run (4 minutes, like sign-in mail). With the
--     29 minutes other mail waits, the first run after the outage would have sent somebody's receipt first. Restated from
--     20261228115053, one condition added.
--
-- MONEY: none. AUTHZ: server only, all three. REPLAY-SAFE: CREATE OR REPLACE; REVOKE/GRANT are idempotent.
-- Proof: src/test/pglite/emailQueueOutage.pglite.mjs, src/test/edge/processEmailQueueOutage.test.ts.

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
    -- CHANGED 20261228165901 (HOM-03): someone's home is flooding. First of all, and never dropped without an alert.
    IF v_label = 'notification_job_updates' AND v_title = 'Emergency at your rental' THEN
      RETURN QUERY SELECT -1, p_enqueued_at + make_interval(mins => COALESCE(v_keep, 10080)), 'dead'::text;
      RETURN;
    END IF;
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
                       'A quote is waiting on you', 'A counter-offer is waiting on you', 'Your item is on its way',
                       'Last day for your listing',
                       'Order due today', 'Orders due today', 'Your order is for today', 'Last day for the ready photo')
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
                       'Your Wanted post ends soon', 'Your permit runs out tomorrow', 'The tenant can''t do that time',
                       'Order due tomorrow', 'Orders due tomorrow', 'Your order is for tomorrow',
                       'Your order isn''t ready yet', 'This order isn''t marked ready')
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

-- read_email_batch's own claim (visible rows, SKIP LOCKED, hidden for vt seconds), for emergencies in transactional_emails.
CREATE OR REPLACE FUNCTION public.read_emergency_emails(batch_size integer, vt integer)
RETURNS TABLE(msg_id bigint, read_ct integer, message jsonb, enqueued_at timestamptz, good_until timestamptz, lapse text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $fn$
BEGIN
  RETURN QUERY EXECUTE $q$
    WITH due AS (
      SELECT m.msg_id, r.good_until, r.lapse
        FROM pgmq.q_transactional_emails m
       CROSS JOIN LATERAL public.email_queue_rule('transactional_emails', m.message, m.enqueued_at) r
       WHERE m.vt <= clock_timestamp() AND r.importance < 0
         AND COALESCE(NULLIF(m.message ->> 'label', ''), m.message ->> 'template_name') = 'notification_job_updates'
         AND m.message #>> '{notice,title}' = 'Emergency at your rental'
         AND COALESCE((m.headers ->> 'wakes')::int, 0) < 3
       -- The least tried first: a new emergency never waits behind ones that keep failing.
       ORDER BY COALESCE((m.headers ->> 'sender_tries')::int, 0), m.msg_id
       LIMIT $1
         FOR UPDATE OF m SKIP LOCKED
    ), taken AS (
      UPDATE pgmq.q_transactional_emails m
         SET vt = clock_timestamp() + make_interval(secs => $2),
             read_ct = m.read_ct + 1,
             headers = m.headers - 'waiting'
        FROM due
       WHERE m.msg_id = due.msg_id
      RETURNING m.msg_id, m.read_ct, m.message, m.enqueued_at, due.good_until, due.lapse, COALESCE((m.headers ->> 'sender_tries')::int, 0) AS tries
    )
    SELECT t.msg_id, t.read_ct, t.message, t.enqueued_at, t.good_until, t.lapse FROM taken t ORDER BY t.tries, t.msg_id
  $q$ USING batch_size, vt;
END;
$fn$;
REVOKE ALL ON FUNCTION public.read_emergency_emails(integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.read_emergency_emails(integer, integer) TO service_role;

-- A send that did not work (20261228115053 explains it). CHANGED only where marked.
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
    -- CHANGED 20261228165901 (HOM-03): a rental emergency (importance below 0) is tried every run too.
    EXECUTE format($q$
      UPDATE pgmq.%I m
         SET headers = COALESCE(m.headers, '{}'::jsonb)
                       || jsonb_build_object('waiting', true,
                                             'sender_tries', COALESCE((m.headers ->> 'sender_tries')::int, 0) + 1),
             vt = clock_timestamp() + make_interval(mins => CASE
                    WHEN $2 OR (SELECT r.importance < 0 FROM public.email_queue_rule('transactional_emails', m.message, m.enqueued_at) r)
                    THEN 4 ELSE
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
