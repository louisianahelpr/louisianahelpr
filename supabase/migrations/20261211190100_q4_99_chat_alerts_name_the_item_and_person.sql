-- DEC-473 (Declutter audit 12-03, fix queue Q4-99): chat alerts name who wrote and which item.
--
-- Before: the unread-chat reminder said "The seller is waiting on your reply about your order." for every order, so a
-- member with two orders got the same email twice; the handover alert said "The buyer sent you a message about how to
-- hand over your Declutter sale." Neither named the item or the person.
-- Now (same three writers, restated from their newest definitions):
--   * sweep_declutter_talk_reminders (20261101200929): '{Name} is waiting on your reply about "{item}". Open the chat
--     to answer.' (2nd rung: 'is still waiting'). An order chat names the order's lines (declutter_order_items_named);
--     a handover chat names the pair's held cart lines (declutter_pair_items_named, fallback 'your Declutter item').
--   * declutter_send_handover_message (20261103055505): '{Name} sent you a message about picking up "{item}".'
--   * declutter_send_order_message (20261112060000): '{Name} sent you a message|photo about "{item}".'
-- NEW declutter_talk_who(sender, recipient, side): the sender's first name and initial, or 'The buyer' / 'The seller'
-- when a block or ban sits between the two (declutter_names_hidden, 20261112010100: the same hidden-name rule the other
-- seller notices use) or the sender has no name. The sweep runs with no auth.uid(), so it reads user_blocks directly.
-- Only copy moves: no message, read mark, rate limit, link or recipient changes.
-- REPLAY-SAFETY: CREATE OR REPLACE throughout; every object read exists in every earlier world.
-- DEC-469 (the delivery chat alert links to the order) is restated at the end.
-- Proof: src/test/pglite/q499TalkAlertsNameItem.pglite.mjs (DEC-473). Guard: src/test/fixQueue1203/q4-99-badge-notices.test.tsx.

CREATE OR REPLACE FUNCTION public.declutter_talk_who(p_sender uuid, p_recipient uuid, p_side text)
RETURNS text
LANGUAGE sql
STABLE
SET search_path TO 'public', 'pg_temp'
AS $fn$
  SELECT COALESCE(
    CASE WHEN p_sender IS NOT NULL AND p_recipient IS NOT NULL AND NOT public.declutter_names_hidden(p_sender, p_recipient)
         THEN (SELECT NULLIF(public.member_display_name(p.full_name, NULL), '') FROM public.profiles p WHERE p.user_id = p_sender)
    END,
    'The ' || CASE WHEN p_side = 'seller' THEN 'seller' ELSE 'buyer' END);
$fn$;
REVOKE ALL ON FUNCTION public.declutter_talk_who(uuid, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.declutter_talk_who(uuid, uuid, text) TO service_role;

-- The items a buyer holds from one seller (their in-cart lines), named for a notice: "Lamp" / "Lamp" and "Chair" /
-- "Lamp" and 2 more items. Never empty: no lines left reads "your Declutter item".
CREATE OR REPLACE FUNCTION public.declutter_pair_items_named(p_buyer uuid, p_seller uuid)
RETURNS text
LANGUAGE sql
STABLE
SET search_path TO 'public', 'pg_temp'
AS $fn$
  SELECT CASE count(*)
           WHEN 0 THEN 'your Declutter item'
           WHEN 1 THEN format('"%s"', (array_agg(i.title ORDER BY c.created_at, c.id))[1])
           WHEN 2 THEN format('"%s" and "%s"', (array_agg(i.title ORDER BY c.created_at, c.id))[1], (array_agg(i.title ORDER BY c.created_at, c.id))[2])
           ELSE format('"%s" and %s more items', (array_agg(i.title ORDER BY c.created_at, c.id))[1], count(*) - 1)
         END
    FROM public.declutter_cart_items c
    JOIN public.declutter_items i ON i.id = c.item_id
   WHERE c.buyer_id = p_buyer AND c.seller_id = p_seller AND c.status = 'in_cart';
$fn$;
REVOKE ALL ON FUNCTION public.declutter_pair_items_named(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.declutter_pair_items_named(uuid, uuid) TO service_role;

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
     ORDER BY x.kind, x.talk_id, x.to_id, x.created_at
  LOOP
    IF NOT EXISTS (SELECT 1 FROM public.declutter_talk_reminder_sends s
                    WHERE s.user_id = r.to_id AND s.message_id = r.id AND s.rung = 1) THEN
      v_rung := 1;
    ELSIF r.created_at <= p_now - interval '2 hours'
      AND NOT EXISTS (SELECT 1 FROM public.declutter_talk_reminder_sends s
                       WHERE s.user_id = r.to_id AND s.message_id = r.id AND s.rung = 2)
      AND EXISTS (SELECT 1 FROM public.declutter_talk_reminder_sends s
                   WHERE s.user_id = r.to_id AND s.message_id = r.id AND s.rung = 1
                     AND s.sent_at <= p_now - interval '1 hour') THEN
      v_rung := 2;
    ELSE
      CONTINUE;
    END IF;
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
      public.declutter_talk_who(r.sender_id, r.to_id, r.from_side)
        || CASE WHEN v_rung = 1 THEN ' is waiting on your reply about ' ELSE ' is still waiting on your reply about ' END
        || CASE WHEN r.kind = 'order' THEN public.declutter_order_items_named(r.order_id)
                ELSE public.declutter_pair_items_named(r.buyer_id, r.seller_id) END
        || '. Open the chat to answer.',
      r.link, r.sender_id);
    v_sent := v_sent + 1;
  END LOOP;
  RETURN v_sent;
END;
$fn$;
REVOKE ALL ON FUNCTION public.sweep_declutter_talk_reminders(timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sweep_declutter_talk_reminders(timestamptz) TO service_role;

CREATE OR REPLACE FUNCTION public.declutter_send_handover_message(p_talk_id uuid, p_body text)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid;
  v_talk public.declutter_handover_talks%ROWTYPE;
  v_id uuid;
  v_to uuid;
  v_body text := btrim(COALESCE(p_body, ''));
BEGIN
  PERFORM public.require_feature('declutter');
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  v_uid := (SELECT auth.uid());
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_talk FROM public.declutter_handover_talks t
   WHERE t.id = p_talk_id AND (t.buyer_id = v_uid OR t.seller_id = v_uid)
   FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'talk_not_found' USING ERRCODE = 'PT404';
  END IF;
  IF v_talk.closed_at IS NOT NULL OR v_talk.expires_at <= now() THEN
    RAISE EXCEPTION 'talk_closed' USING ERRCODE = '22023', HINT = 'This chat has ended.';
  END IF;
  IF public.are_users_blocked(v_talk.buyer_id, v_talk.seller_id) THEN
    RAISE EXCEPTION 'talk_blocked' USING ERRCODE = '42501';
  END IF;
  IF char_length(v_body) < 1 OR char_length(v_body) > 1000 THEN
    RAISE EXCEPTION 'invalid_message' USING ERRCODE = '22023', HINT = 'Write a message of up to 1,000 characters.';
  END IF;
  -- At most 30 messages an hour from one person in one talk.
  IF (SELECT count(*) FROM public.declutter_handover_talk_messages m
       WHERE m.talk_id = p_talk_id AND m.sender_id = v_uid AND m.created_at > now() - interval '1 hour') >= 30 THEN
    RAISE EXCEPTION 'message_rate_limited' USING ERRCODE = '42501', HINT = 'Slow down a little, then send again.';
  END IF;
  INSERT INTO public.declutter_handover_talk_messages (talk_id, sender_id, body)
  VALUES (p_talk_id, v_uid, v_body)
  RETURNING id INTO v_id;
  -- Tell the other side, at most once per 15 minutes, never with the words themselves.
  v_to := CASE WHEN v_uid = v_talk.buyer_id THEN v_talk.seller_id ELSE v_talk.buyer_id END;
  IF (v_to = v_talk.buyer_id AND (v_talk.buyer_notified_at IS NULL OR v_talk.buyer_notified_at < now() - interval '15 minutes'))
     OR (v_to = v_talk.seller_id AND (v_talk.seller_notified_at IS NULL OR v_talk.seller_notified_at < now() - interval '15 minutes')) THEN
    PERFORM public.declutter_notify(v_to, 'declutter_sales', 'New message about a handover',
      format('%s sent you a message about picking up %s.',
             public.declutter_talk_who(v_uid, v_to, CASE WHEN v_uid = v_talk.buyer_id THEN 'buyer' ELSE 'seller' END),
             public.declutter_pair_items_named(v_talk.buyer_id, v_talk.seller_id)),
      CASE WHEN v_to = v_talk.buyer_id THEN '/declutter?tab=buying&talk=' ELSE '/declutter?tab=selling&talk=' END || p_talk_id::text, v_uid);
    UPDATE public.declutter_handover_talks
       SET buyer_notified_at = CASE WHEN v_to = buyer_id THEN now() ELSE buyer_notified_at END,
           seller_notified_at = CASE WHEN v_to = seller_id THEN now() ELSE seller_notified_at END
     WHERE id = p_talk_id;
  END IF;
  RETURN v_id;
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_send_handover_message(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_send_handover_message(uuid, text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.declutter_send_order_message(p_order_id uuid, p_body text, p_photo_path text DEFAULT NULL)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  o public.declutter_orders;
  v_side text;
  v_talk public.declutter_order_talks%ROWTYPE;
  v_body text := btrim(COALESCE(p_body, ''));
  v_until timestamptz;
  v_to uuid;
  v_id uuid;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  -- Membership before any lock: a stranger never locks someone else's order.
  IF NOT EXISTS (SELECT 1 FROM public.declutter_orders x WHERE x.id = p_order_id AND (x.buyer_id = v_uid OR x.seller_id = v_uid)) THEN
    RAISE EXCEPTION 'item_not_found' USING ERRCODE = 'PT404';
  END IF;
  o := public.declutter_lock_order(p_order_id);
  v_side := public.declutter_order_side(o.buyer_id, o.seller_id, v_uid);
  IF v_side IS NULL THEN
    RAISE EXCEPTION 'item_not_found' USING ERRCODE = 'PT404';
  END IF;
  v_until := public.declutter_order_talk_until(o.id);
  IF v_until IS NULL THEN
    RAISE EXCEPTION 'order_not_paid' USING ERRCODE = '55000';
  END IF;
  IF v_until <= now() OR o.buyer_id IS NULL OR o.seller_id IS NULL THEN
    RAISE EXCEPTION 'talk_closed' USING ERRCODE = '22023', HINT = 'This chat has ended.';
  END IF;
  IF public.are_users_blocked(o.buyer_id, o.seller_id) THEN
    RAISE EXCEPTION 'talk_blocked' USING ERRCODE = '42501';
  END IF;
  -- CHANGED 20261112060000 (F389): a photo may go with no words.
  IF (char_length(v_body) < 1 AND p_photo_path IS NULL) OR char_length(v_body) > 1000 THEN
    RAISE EXCEPTION 'invalid_message' USING ERRCODE = '22023', HINT = 'Write a message of up to 1,000 characters.';
  END IF;
  INSERT INTO public.declutter_order_talks (order_id) VALUES (o.id) ON CONFLICT (order_id) DO NOTHING;
  SELECT * INTO v_talk FROM public.declutter_order_talks t WHERE t.order_id = o.id FOR UPDATE;
  -- At most 30 messages an hour from one person in one chat.
  IF (SELECT count(*) FROM public.declutter_order_talk_messages m
       WHERE m.talk_id = v_talk.id AND m.sender_id = v_uid AND m.created_at > now() - interval '1 hour') >= 30 THEN
    RAISE EXCEPTION 'message_rate_limited' USING ERRCODE = '42501', HINT = 'Slow down a little, then send again.';
  END IF;
  -- CHANGED 20261112060000 (F389): the photo is the caller's own 'talk' object for THIS order, uploaded, on no other message.
  IF p_photo_path IS NOT NULL AND (
       split_part(p_photo_path, '/', 1) IS DISTINCT FROM v_uid::text
       OR split_part(p_photo_path, '/', 2) IS DISTINCT FROM 'declutter'
       OR split_part(p_photo_path, '/', 3) IS DISTINCT FROM 'talk'
       OR split_part(p_photo_path, '/', 4) IS DISTINCT FROM o.id::text
       OR split_part(p_photo_path, '/', 5) = ''
       OR split_part(p_photo_path, '/', 6) <> ''
       OR NOT EXISTS (SELECT 1 FROM storage.objects so WHERE so.bucket_id = 'declutter-handover' AND so.name = p_photo_path)
       OR EXISTS (SELECT 1 FROM public.declutter_order_talk_messages x WHERE x.photo_path = p_photo_path)) THEN
    RAISE EXCEPTION 'photo_not_uploaded' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.declutter_order_talk_messages (talk_id, sender_id, sender_side, body, photo_path)
  VALUES (v_talk.id, v_uid, v_side, v_body, p_photo_path)
  RETURNING id INTO v_id;
  -- Tell the other side, at most once per 15 minutes, never with the words themselves; the item is named (Q2467).
  v_to := CASE WHEN v_side = 'buyer' THEN o.seller_id ELSE o.buyer_id END;
  IF (v_side = 'seller' AND (v_talk.buyer_notified_at IS NULL OR v_talk.buyer_notified_at < now() - interval '15 minutes'))
     OR (v_side = 'buyer' AND (v_talk.seller_notified_at IS NULL OR v_talk.seller_notified_at < now() - interval '15 minutes')) THEN
    PERFORM public.declutter_notify(v_to, 'declutter_sales', 'New message about your order',
      format('%s sent you a %s about %s.', public.declutter_talk_who(v_uid, v_to, v_side),
             CASE WHEN p_photo_path IS NULL THEN 'message' ELSE 'photo' END,
             public.declutter_order_items_named(o.id)),
      CASE WHEN v_side = 'seller' THEN '/declutter?tab=buying&order_talk=' ELSE '/declutter?tab=selling&order_talk=' END || o.id::text,
      v_uid);
    UPDATE public.declutter_order_talks
       SET buyer_notified_at = CASE WHEN v_side = 'seller' THEN now() ELSE buyer_notified_at END,
           seller_notified_at = CASE WHEN v_side = 'buyer' THEN now() ELSE seller_notified_at END
     WHERE id = v_talk.id;
  END IF;
  RETURN v_id;
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_send_order_message(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_send_order_message(uuid, text, text) TO authenticated, service_role;

-- DEC-469 (fix queue Q4-99): 'New message about a delivery' (helpr_task_send_message, restated from 20261203231748)
-- linked the buyer and the seller to the bare /declutter?tab=buying|selling, so the alert opened no order. It now adds
-- &order=<the delivery's Declutter order id> (helpr_tasks.source_id when source_kind = 'declutter_delivery'). Nothing
-- else in the function moves.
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
          CASE WHEN v_to = t.helpr_id THEN '/declutter?tab=deliver'
               WHEN t.source_kind = 'shop_delivery' AND v_to = t.customer_id THEN '/shops/orders'
               WHEN t.source_kind = 'shop_delivery' THEN '/shops/dashboard'
               -- DEC-469: the buyer and the seller land on their order, not the bare tab (source_id is the Declutter order).
               WHEN v_to = t.customer_id THEN '/declutter?tab=buying' || CASE WHEN t.source_kind = 'declutter_delivery' THEN '&order=' || t.source_id::text ELSE '' END
               ELSE '/declutter?tab=selling' || CASE WHEN t.source_kind = 'declutter_delivery' THEN '&order=' || t.source_id::text ELSE '' END END,
          v_uid);
      END IF;
    END LOOP;
  END IF;
  RETURN v_id;
END;
$fn$;
REVOKE ALL ON FUNCTION public.helpr_task_send_message(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.helpr_task_send_message(uuid, text) TO authenticated, service_role;
