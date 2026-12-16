-- SHOP CHATS: READING A CHAT CLEARS ITS NOTICES, A SHOP'S FIRST MESSAGE IS NOT
-- "ANSWERED YOU", AND FIRST MESSAGES TO SHOPS ARE CAPPED (deep audit Shops 12-03:
-- SHO-387, SHO-397, SHO-402).
--
-- SHO-387, what was broken: shops_mark_talk_read stamped only buyer_read_at /
-- shop_read_at. The bell notice for that chat ('New message for your shop' /
-- 'New message from a shop', and the unread reminders, all linking ?talk=<id>)
-- stayed unread, and the Messages badge adds the bell's unread count to the
-- unread shop chats, so one read message still counted (twice before the read,
-- once after), on the app icon too. The fix: the read also marks the caller's
-- own unread notices whose link carries this chat (?talk=<id> or &talk=<id>)
-- read. Only the caller's rows, only for a chat the caller is a side of.
--
-- SHO-397, what was broken: since Q1947 / S2-018 the shop can start the chat
-- from an order or request card, but the buyer's notice always said
-- '<Shop> answered you.'. Now '<Shop> sent you a message.' (title unchanged).
--
-- SHO-402, what was broken: the only limit was 30 messages an hour per chat,
-- so one member could message every shop on Helpr and every shop got a push.
-- Now a member's FIRST message in a chat is refused (message_rate_limited)
-- when they already started 20 or more chats in the last 24 hours that no
-- shop has answered. Answered chats and later messages are not counted.
--
-- Bodies: shops_mark_talk_read restated from its only CREATE (20261105185006);
-- shops_send_talk_message from its newest (20261203154420). Each change is
-- marked NEW / CHANGED. Replay-safe: CREATE OR REPLACE only; grants restated.

-- RESTATED from 20261105185006_shops_talk.sql (its only CREATE).
CREATE OR REPLACE FUNCTION public.shops_mark_talk_read(p_talk_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_side text;
BEGIN
  PERFORM public.require_feature('shops');
  v_side := public.shop_talk_side(p_talk_id, v_uid);
  IF v_side IS NULL THEN
    RAISE EXCEPTION 'talk_not_found' USING ERRCODE = 'PT404';
  END IF;
  UPDATE public.shop_talks
     SET buyer_read_at = CASE WHEN v_side = 'buyer' THEN now() ELSE buyer_read_at END,
         shop_read_at = CASE WHEN v_side = 'shop' THEN now() ELSE shop_read_at END
   WHERE id = p_talk_id;
  -- NEW (SHO-387): this chat's notices (new message, unread reminders) are read once the chat is.
  UPDATE public.notifications n
     SET read = true
   WHERE n.user_id = v_uid
     AND n.read = false
     AND n.link ~ ('[?&]talk=' || p_talk_id::text || '($|&)');
END;
$fn$;
REVOKE ALL ON FUNCTION public.shops_mark_talk_read(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_mark_talk_read(uuid) TO authenticated, service_role;

-- RESTATED from 20261203154420_shops_talk_test_accounts_and_read_aware_notices.sql (newest CREATE).
CREATE OR REPLACE FUNCTION public.shops_send_talk_message(p_talk_id uuid, p_body text)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  t public.shop_talks%ROWTYPE;
  s public.shops%ROWTYPE;
  v_side text;
  v_body text := btrim(COALESCE(p_body, ''));
  v_id uuid;
BEGIN
  PERFORM public.require_feature('shops');
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  -- Membership before any lock: a stranger never locks someone else's thread.
  v_side := public.shop_talk_side(p_talk_id, v_uid);
  IF v_side IS NULL THEN
    RAISE EXCEPTION 'talk_not_found' USING ERRCODE = 'PT404';
  END IF;
  SELECT * INTO t FROM public.shop_talks WHERE id = p_talk_id FOR UPDATE;
  SELECT * INTO s FROM public.shops WHERE id = t.shop_id;
  -- CHANGED (Q1947, lh-authz-rls note on b5-shops-h1): the whole shop-state rule (hidden, a test shop while test data
  -- is hidden, the owner's standing), not only hidden_at.
  IF NOT public.shop_state_ok_for(s.id, v_uid) THEN
    RAISE EXCEPTION 'talk_closed' USING ERRCODE = '22023', HINT = 'This shop is not on Helpr right now.';
  END IF;
  IF public.are_users_blocked(t.buyer_id, s.owner_id) THEN
    RAISE EXCEPTION 'talk_blocked' USING ERRCODE = '42501';
  END IF;
  IF char_length(v_body) < 1 OR char_length(v_body) > 1000 THEN
    RAISE EXCEPTION 'invalid_message' USING ERRCODE = '22023', HINT = 'Write a message of up to 1,000 characters.';
  END IF;
  IF (SELECT count(*) FROM public.shop_talk_messages m
       WHERE m.talk_id = t.id AND m.sender_id = v_uid AND m.created_at > now() - interval '1 hour') >= 30 THEN
    RAISE EXCEPTION 'message_rate_limited' USING ERRCODE = '42501', HINT = 'Slow down a little, then send again.';
  END IF;
  -- NEW (SHO-402): a member's first message to a shop is capped at 20 shops a day among chats the shop has not
  -- answered, so one member cannot message every shop on Helpr. A chat the shop has answered, and every later message
  -- in a chat already started, are not counted here (the 30-an-hour per-chat limit above still applies).
  IF v_side = 'buyer'
     AND NOT EXISTS (SELECT 1 FROM public.shop_talk_messages m WHERE m.talk_id = t.id)
     AND (SELECT count(*) FROM public.shop_talks ot
           WHERE ot.buyer_id = v_uid AND ot.id <> t.id
             AND NOT EXISTS (SELECT 1 FROM public.shop_talk_messages sm WHERE sm.talk_id = ot.id AND sm.sender_side = 'shop')
             AND (SELECT min(bm.created_at) FROM public.shop_talk_messages bm
                   WHERE bm.talk_id = ot.id AND bm.sender_side = 'buyer') > now() - interval '24 hours') >= 20 THEN
    RAISE EXCEPTION 'message_rate_limited' USING ERRCODE = '42501', HINT = 'Slow down a little, then send again.';
  END IF;
  INSERT INTO public.shop_talk_messages (talk_id, sender_id, sender_side, body)
  VALUES (t.id, v_uid, v_side, v_body)
  RETURNING id INTO v_id;
  -- The sender has read everything up to their own message.
  UPDATE public.shop_talks
     SET buyer_read_at = CASE WHEN v_side = 'buyer' THEN now() ELSE buyer_read_at END,
         shop_read_at = CASE WHEN v_side = 'shop' THEN now() ELSE shop_read_at END
   WHERE id = t.id;
  -- Tell the other side, at most once per 15 minutes, never with the words themselves.
  -- CHANGED (SHO-384, 20261203154420): also as soon as the other side has read the chat since its last notice, so a
  -- reply inside the 15 minutes after a read is never silent.
  IF v_side = 'buyer' AND (t.shop_notified_at IS NULL OR t.shop_notified_at < now() - interval '15 minutes'
                           OR COALESCE(t.shop_read_at, '-infinity'::timestamptz) >= t.shop_notified_at) THEN
    PERFORM public.declutter_notify(s.owner_id, 'info', 'New message for your shop',
      format('A shopper sent %s a message.', s.name), '/shops/' || s.id::text || '?talk=' || t.id::text, v_uid);
    UPDATE public.shop_talks SET shop_notified_at = now() WHERE id = t.id;
  ELSIF v_side = 'shop' AND (t.buyer_notified_at IS NULL OR t.buyer_notified_at < now() - interval '15 minutes'
                              OR COALESCE(t.buyer_read_at, '-infinity'::timestamptz) >= t.buyer_notified_at) THEN
    PERFORM public.declutter_notify(t.buyer_id, 'info', 'New message from a shop',
      -- CHANGED (SHO-397): the shop can start the chat (an order or request card), so never "answered you".
      format('%s sent you a message.', s.name), '/shops/' || s.id::text || '?talk=' || t.id::text, v_uid);
    UPDATE public.shop_talks SET buyer_notified_at = now() WHERE id = t.id;
  END IF;
  RETURN v_id;
END;
$fn$;
REVOKE ALL ON FUNCTION public.shops_send_talk_message(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_send_talk_message(uuid, text) TO authenticated, service_role;
