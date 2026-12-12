-- FTUD-147 / FTUD-149 / FTUD-150 (Declutter first-time-user audit 12-11): Declutter chat alerts.
--
-- FTUD-147: Settings files Declutter chat alerts under "New messages", but their push followed "Buying & selling"
--   (type declutter_sales). fan_out_push_on_notification (restated from 20261209214121) now checks the member's
--   `messages` switch for the four chat titles. The email side moves the same way in send-notification-email
--   (_shared/notificationTypes.ts notificationEmailRoute). Type, link, bell and the email trigger are unchanged.
-- FTUD-149: one "Thanks, enjoy!" set off the instant alert, a 15-minute reminder, a 2-hour reminder and an email.
--   sweep_declutter_talk_reminders (restated from 20261211190100) now sends ONE reminder per unread run (no 2-hour
--   rung, a second message in a row adds nothing), none once the order is handed over (or not paid) or the handover
--   chat's pair holds nothing in the cart, in softer words: '{Name} wrote to you about "{item}". Reply when you get
--   a chance.' (Spanish shape in _shared/noticeEs.ts).
-- FTUD-150: helpr_task_send_message (restated from 20261211190100) links a Declutter delivery's chat alert with
--   &delivery_talk=<task id>, and DeliveryTalkButton opens that chat. Shop deliveries keep their Shops links.
-- REPLAY-SAFETY: CREATE OR REPLACE only; every object read exists in every earlier world.
-- Proof: src/test/pglite/ftudDeclutterChatAlerts.pglite.mjs. Guard: src/test/ftudDeclutterChatAlerts.test.ts.

CREATE OR REPLACE FUNCTION public.fan_out_push_on_notification()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  prefs public.notification_preferences;
  pref_col text;
  pref_value boolean;
  supabase_url text;
  service_role_key text;
  v_rem_kind text;
  v_rem_always boolean;
  v_rem_col text;
BEGIN
  SELECT * INTO prefs FROM public.notification_preferences WHERE user_id = NEW.user_id;

  -- Self-heal. The old code skipped the WHOLE gate when the row was absent,
  -- so `push_enabled = false` went unhonoured for the 85% of accounts that had
  -- none. Materialising the defaults keeps the DB column defaults as the one
  -- definition of "default" instead of restating them here. After the backfill
  -- in this migration this branch should effectively never run.
  IF prefs.user_id IS NULL THEN
    INSERT INTO public.notification_preferences (user_id)
    VALUES (NEW.user_id)
    ON CONFLICT (user_id) DO NOTHING;

    SELECT * INTO prefs FROM public.notification_preferences WHERE user_id = NEW.user_id;
  END IF;

  -- Master switch, now checked unconditionally.
  IF prefs.user_id IS NOT NULL AND prefs.push_enabled IS NOT TRUE THEN
    RETURN NEW;
  END IF;

  -- Job reminders (owner 2026-10-29, 20261030031059): an always-on reminder
  -- pushes even with its category off ("Always on" in Settings); a switchable
  -- one follows its own Job reminders switch, not the category.
  SELECT r.kind, r.always_on, r.pref_column INTO v_rem_kind, v_rem_always, v_rem_col
    FROM public.job_reminder_kind(NEW.type, NEW.title, NEW.message) r;

  IF v_rem_kind IS NOT NULL AND v_rem_always IS TRUE THEN
    NULL;
  -- CHANGED 20261209214121 (JOB-611): the member's own "Send a test" (template 'test', create-notification) checks
  -- the device, not an unrelated category switch ('info' is filed under "Helpr's progress"). Push off (above) and
  -- quiet hours (send-push-notification) still apply, and create-notification says when either held it.
  ELSIF NEW.type = 'info' AND NEW.title = 'Test from Helpr' THEN
    NULL;
  -- CHANGED (FTUD-147): a Declutter chat alert (order, handover or delivery chat, and its unread reminder) follows the
  -- member's "New messages" switch, the switch Settings files it under, not "Buying & selling".
  ELSIF NEW.type = 'declutter_sales' AND NEW.title IN ('New message about your order', 'New message about a handover',
                                                       'New message about a delivery', 'Unread message') THEN
    IF prefs.messages IS NOT TRUE THEN
      RETURN NEW;
    END IF;
  ELSIF v_rem_kind IS NOT NULL AND v_rem_col IS NOT NULL THEN
    EXECUTE format('SELECT ($1).%I', v_rem_col) INTO pref_value USING prefs;
    IF pref_value IS NOT TRUE THEN
      RETURN NEW;
    END IF;
  ELSE
    SELECT pref_column INTO pref_col
      FROM public.notification_type_pref_map
      WHERE type = NEW.type;

    IF pref_col IS NULL THEN
      -- Every value permitted by notifications_type_check now has a map row, so
      -- reaching this means someone widened the CHECK without widening the map.
      -- Announce it rather than silently sending past the user's preferences —
      -- that silence is exactly how 43.9% of notifications came to ignore the
      -- gate. Still sends: failing closed here would mute admin operator alerts,
      -- which are 81% of the affected volume.
      RAISE WARNING 'fan_out_push_on_notification: notification type % has no notification_type_pref_map row — push sent WITHOUT a category check (notification %)', NEW.type, NEW.id;
    ELSE
      EXECUTE format('SELECT ($1).%I', pref_col) INTO pref_value USING prefs;
      IF pref_value IS NOT TRUE THEN
        RETURN NEW;
      END IF;
    END IF;
  END IF;

  -- STABLE helpers — Postgres caches result across rows within a single
  -- statement, so a 1000-row broadcast insert decrypts vault once, not 1000x.
  supabase_url := public.get_supabase_url();
  service_role_key := public.get_service_role_key();

  IF supabase_url IS NULL OR service_role_key IS NULL THEN
    RAISE WARNING 'fan_out_push_on_notification: vault secrets missing — push skipped for notification %', NEW.id;
    RETURN NEW;
  END IF;

  PERFORM net.http_post(
    url := supabase_url || '/functions/v1/send-push-notification',
    headers := jsonb_build_object(
      'Authorization', 'Bearer ' || service_role_key,
      'Content-Type', 'application/json'
    ),
    body := jsonb_build_object(
      'user_id', NEW.user_id,
      'title', NEW.title,
      'body', NEW.message,
      'link', NEW.link,
      'thread_id', NEW.type
    )
  );

  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION public.fan_out_push_on_notification() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fan_out_push_on_notification() TO service_role;


CREATE OR REPLACE FUNCTION public.sweep_declutter_talk_reminders(p_now timestamptz DEFAULT now())
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  r record;
  v_sent integer := 0;
  v_rung smallint;
  v_day_start timestamptz := date_trunc('day', p_now AT TIME ZONE 'America/Chicago') AT TIME ZONE 'America/Chicago';
  v_today integer;
BEGIN
  IF public.unread_reminder_quiet(p_now) THEN
    RETURN 0;
  END IF;
  -- One row per (chat, recipient): the OLDEST message to them that is still unread and at least 15 minutes old.
  FOR r IN
    WITH msgs AS (
      SELECT 'order'::text AS kind, t.id AS talk_id, m.id, m.created_at, m.sender_id, o.id AS order_id,
             o.buyer_id AS buyer_id, o.seller_id AS seller_id,
             CASE WHEN m.sender_side = 'buyer' THEN o.seller_id ELSE o.buyer_id END AS to_id,
             CASE WHEN m.sender_side = 'buyer' THEN t.seller_read_at ELSE t.buyer_read_at END AS read_at,
             m.sender_side AS from_side,
             CASE WHEN m.sender_side = 'buyer' THEN '/declutter?tab=selling&order_talk=' ELSE '/declutter?tab=buying&order_talk=' END
               || o.id::text AS link
        FROM public.declutter_order_talk_messages m
        JOIN public.declutter_order_talks t ON t.id = m.talk_id
        JOIN public.declutter_orders o ON o.id = t.order_id
      UNION ALL
      SELECT 'handover', h.id, m.id, m.created_at, m.sender_id, NULL::uuid, h.buyer_id, h.seller_id,
             CASE WHEN m.sender_id = h.buyer_id THEN h.seller_id ELSE h.buyer_id END,
             CASE WHEN m.sender_id = h.buyer_id THEN h.seller_read_at ELSE h.buyer_read_at END,
             CASE WHEN m.sender_id = h.buyer_id THEN 'buyer' ELSE 'seller' END,
             CASE WHEN m.sender_id = h.buyer_id THEN '/declutter?tab=selling&talk=' ELSE '/declutter?tab=buying&talk=' END
               || h.id::text
        FROM public.declutter_handover_talk_messages m
        JOIN public.declutter_handover_talks h ON h.id = m.talk_id
    ), mine AS (
      SELECT 'order'::text AS kind, m.talk_id, m.sender_id, m.created_at FROM public.declutter_order_talk_messages m
      UNION ALL
      SELECT 'handover', m.talk_id, m.sender_id, m.created_at FROM public.declutter_handover_talk_messages m
    )
    SELECT DISTINCT ON (x.kind, x.talk_id, x.to_id) x.*, x.kind || ':' || x.talk_id::text AS conv
      FROM msgs x
     WHERE x.to_id IS NOT NULL AND x.sender_id IS NOT NULL AND x.sender_id <> x.to_id
       AND x.created_at <= p_now - interval '15 minutes'
       AND x.created_at > p_now - interval '7 days'
       AND (x.read_at IS NULL OR x.created_at > x.read_at)
       -- A reply reads it.
       AND NOT EXISTS (SELECT 1 FROM mine y WHERE y.kind = x.kind AND y.talk_id = x.talk_id AND y.sender_id = x.to_id
                         AND y.created_at > x.created_at)
       AND NOT COALESCE(public.are_users_blocked(x.sender_id, x.to_id), false)
       -- CHANGED (FTUD-149): nothing after the handover. An order chat only while the order is paid and not handed over;
       -- a handover chat only while the pair still holds an item in the cart.
       AND (x.kind <> 'order' OR EXISTS (SELECT 1 FROM public.declutter_orders o2
                                          WHERE o2.id = x.order_id AND o2.status = 'paid' AND o2.handed_over_at IS NULL))
       AND (x.kind <> 'handover' OR EXISTS (SELECT 1 FROM public.declutter_cart_items c2
                                             WHERE c2.buyer_id = x.buyer_id AND c2.seller_id = x.seller_id
                                               AND c2.status = 'in_cart'))
     ORDER BY x.kind, x.talk_id, x.to_id, x.created_at
  LOOP
    -- CHANGED (FTUD-149): one reminder per unread run of messages, never a second one at 2 hours. The oldest unread
    -- message stands for the whole run, so a second message in a row brings no new reminder; a message the member already
    -- had a reminder about (any rung, earlier worlds included) is done.
    IF EXISTS (SELECT 1 FROM public.declutter_talk_reminder_sends s
                WHERE s.user_id = r.to_id AND s.message_id = r.id) THEN
      CONTINUE;
    END IF;
    v_rung := 1;
    SELECT count(*) INTO v_today FROM public.declutter_talk_reminder_sends s
     WHERE s.user_id = r.to_id AND s.conversation = r.conv AND s.sent_at >= v_day_start;
    IF v_today >= 2 THEN
      CONTINUE;
    END IF;
    INSERT INTO public.declutter_talk_reminder_sends (user_id, message_id, kind, conversation, rung, sent_at)
    VALUES (r.to_id, r.id, r.kind, r.conv, v_rung, p_now)
    ON CONFLICT DO NOTHING;
    -- The two rungs differ in words, so an exact-duplicate filter never drops the second. Never the words themselves.
    -- DEC-473: name who is waiting and which item (an order's own lines; a handover chat's held cart lines).
    PERFORM public.declutter_notify(r.to_id, 'declutter_sales', 'Unread message',
      -- CHANGED (FTUD-149): softer words, no "waiting on you".
      public.declutter_talk_who(r.sender_id, r.to_id, r.from_side)
        || ' wrote to you about '
        || CASE WHEN r.kind = 'order' THEN public.declutter_order_items_named(r.order_id)
                ELSE public.declutter_pair_items_named(r.buyer_id, r.seller_id) END
        || '. Reply when you get a chance.',
      r.link, r.sender_id);
    v_sent := v_sent + 1;
  END LOOP;
  RETURN v_sent;
END;
$fn$;
REVOKE ALL ON FUNCTION public.sweep_declutter_talk_reminders(timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sweep_declutter_talk_reminders(timestamptz) TO service_role;


CREATE OR REPLACE FUNCTION public.helpr_task_send_message(p_task_id uuid, p_body text)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  t public.helpr_tasks;
  v_side text;
  v_body text := btrim(COALESCE(p_body, ''));
  v_quiet boolean;
  v_id uuid;
  v_to uuid;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  -- Membership before any lock: a stranger never locks someone else's delivery.
  IF NOT EXISTS (SELECT 1 FROM public.helpr_tasks x WHERE x.id = p_task_id
                   AND x.source_kind IN ('declutter_delivery', 'shop_delivery')
                   AND v_uid IN (x.helpr_id, x.customer_id, x.pickup_contact_id)) THEN
    RAISE EXCEPTION 'task_not_found' USING ERRCODE = 'PT404';
  END IF;
  t := public.helpr_task_lock(p_task_id);
  PERFORM public.helpr_task_source_require_feature(t.source_kind);
  v_side := CASE WHEN t.helpr_id = v_uid THEN 'helpr' WHEN t.customer_id = v_uid THEN 'buyer' WHEN t.pickup_contact_id = v_uid THEN 'seller' END;
  IF v_side IS NULL THEN
    RAISE EXCEPTION 'task_not_found' USING ERRCODE = 'PT404';
  END IF;
  IF t.helpr_id IS NULL OR t.status NOT IN ('accepted', 'picked_up', 'delivered') THEN
    RAISE EXCEPTION 'talk_closed' USING ERRCODE = '22023', HINT = 'This chat has ended.';
  END IF;
  -- A blocked pair never reaches each other here, on either side of a three-way chat.
  IF EXISTS (SELECT 1 FROM unnest(ARRAY[t.helpr_id, t.customer_id, t.pickup_contact_id]) AS other(id)
              WHERE other.id IS NOT NULL AND other.id <> v_uid AND public.are_users_blocked(v_uid, other.id)) THEN
    RAISE EXCEPTION 'talk_blocked' USING ERRCODE = '42501';
  END IF;
  IF char_length(v_body) < 1 OR char_length(v_body) > 1000 THEN
    RAISE EXCEPTION 'invalid_message' USING ERRCODE = '22023', HINT = 'Write a message of up to 1,000 characters.';
  END IF;
  IF (SELECT count(*) FROM public.helpr_task_talk_messages m
       WHERE m.task_id = t.id AND m.sender_id = v_uid AND m.created_at > now() - interval '1 hour') >= 30 THEN
    RAISE EXCEPTION 'message_rate_limited' USING ERRCODE = '42501', HINT = 'Slow down a little, then send again.';
  END IF;
  -- Money review 10-31 (2): only this run's messages keep a sender quiet, so a new Helpr is told of the first message
  -- the buyer or seller sends them, even one sent minutes after a message to the Helpr before.
  v_quiet := EXISTS (SELECT 1 FROM public.helpr_task_talk_messages m
                      WHERE m.task_id = t.id AND m.sender_id = v_uid AND m.created_at >= t.accepted_at
                        AND m.created_at > now() - interval '15 minutes');
  INSERT INTO public.helpr_task_talk_messages (task_id, sender_id, sender_side, body)
  VALUES (t.id, v_uid, v_side, v_body)
  RETURNING id INTO v_id;
  -- Tell the other two, at most once per 15 minutes from one sender, never with the words themselves.
  IF NOT v_quiet THEN
    FOREACH v_to IN ARRAY ARRAY[t.helpr_id, t.customer_id, t.pickup_contact_id] LOOP
      IF v_to IS NOT NULL AND v_to <> v_uid THEN
        -- DEC-471: a Shops buyer or shop hears of a shop delivery's chat under Shops' own 'Shop messages' switch, not
        -- Declutter's 'Buying & selling'. The Helpr's notice links to their Declutter delivery work, so it keeps the
        -- Declutter kind.
        PERFORM public.declutter_notify(v_to,
          CASE WHEN t.source_kind = 'shop_delivery' AND v_to IS DISTINCT FROM t.helpr_id THEN 'shops_messages' ELSE 'declutter_sales' END,
          'New message about a delivery',
          format('The %s sent a message about the delivery of "%s".',
                 CASE WHEN v_side = 'helpr' THEN 'Helpr' WHEN v_side = 'seller' AND t.source_kind = 'shop_delivery' THEN 'shop' ELSE v_side END, t.title),
          -- CHANGED (FTUD-150): a Declutter delivery's alert opens its chat (&delivery_talk=<task>) over the card it sits on.
          CASE WHEN v_to = t.helpr_id THEN '/declutter?tab=deliver' || CASE WHEN t.source_kind = 'declutter_delivery' THEN '&delivery_talk=' || t.id::text ELSE '' END
               WHEN t.source_kind = 'shop_delivery' AND v_to = t.customer_id THEN '/shops/orders'
               WHEN t.source_kind = 'shop_delivery' THEN '/shops/dashboard'
               -- DEC-469: the buyer and the seller land on their order, not the bare tab (source_id is the Declutter order).
               WHEN v_to = t.customer_id THEN '/declutter?tab=buying' || CASE WHEN t.source_kind = 'declutter_delivery' THEN '&order=' || t.source_id::text || '&delivery_talk=' || t.id::text ELSE '' END
               ELSE '/declutter?tab=selling' || CASE WHEN t.source_kind = 'declutter_delivery' THEN '&order=' || t.source_id::text || '&delivery_talk=' || t.id::text ELSE '' END END,
          v_uid);
      END IF;
    END LOOP;
  END IF;
  RETURN v_id;
END;
$fn$;
REVOKE ALL ON FUNCTION public.helpr_task_send_message(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.helpr_task_send_message(uuid, text) TO authenticated, service_role;

