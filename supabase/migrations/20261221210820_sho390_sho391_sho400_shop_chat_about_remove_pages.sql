-- SHO-390, SHO-391, SHO-400 (Shops audit, chat):
--   390: a shop chat message can carry the order or custom request it was written about, so a one-thread chat says
--        which item each question is on, and the notice names it.
--   391: an admin holding a report about a shop chat message can read the messages around it and take that one message
--        down. Its words are replaced for everyone; the report keeps the original as evidence.
--   400: the chat list pages past 50 chats, one side at a time, and the badge counts every chat.
-- Function bodies are restated from their newest definitions (20261217022619, 20261206172129); changes say NEW.
-- lh-check: re-runnable (IF NOT EXISTS, CREATE OR REPLACE, DROP FUNCTION IF EXISTS).

ALTER TABLE public.shop_talk_messages
  ADD COLUMN IF NOT EXISTS about_order_id uuid REFERENCES public.shop_orders(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS about_request_id uuid REFERENCES public.shop_custom_requests(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS removed_at timestamptz,
  ADD COLUMN IF NOT EXISTS removed_by uuid REFERENCES auth.users(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS shop_talk_messages_about_order_idx ON public.shop_talk_messages (about_order_id) WHERE about_order_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS shop_talk_messages_about_request_idx ON public.shop_talk_messages (about_request_id) WHERE about_request_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS shop_talk_messages_removed_by_idx ON public.shop_talk_messages (removed_by) WHERE removed_by IS NOT NULL;

-- The order or custom request a chat is about, or NULL when it is not between this chat's shop and buyer.
-- Called only by the functions below.
CREATE OR REPLACE FUNCTION public.shop_talk_about(p_talk_id uuid, p_order_id uuid, p_request_id uuid)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
  SELECT CASE
    WHEN p_order_id IS NOT NULL THEN (
      SELECT jsonb_build_object('kind', 'order', 'id', o.id, 'title', l.title, 'quantity', l.quantity, 'more', l.more,
                                'ready_date', o.ready_date, 'status', o.status)
        FROM public.shop_talks t
        JOIN public.shop_orders o ON o.shop_id = t.shop_id AND o.buyer_id = t.buyer_id
        CROSS JOIN LATERAL (
          SELECT x.title, x.quantity, (count(*) OVER () - 1)::integer AS more
            FROM public.shop_order_lines x WHERE x.order_id = o.id ORDER BY x.created_at, x.id LIMIT 1) l
       WHERE t.id = p_talk_id AND o.id = p_order_id)
    WHEN p_request_id IS NOT NULL THEN (
      SELECT jsonb_build_object('kind', 'request', 'id', r.id,
                                'title', CASE WHEN char_length(btrim(r.description)) > 60
                                              THEN rtrim(left(btrim(r.description), 57)) || '...' ELSE btrim(r.description) END,
                                'quantity', NULL, 'more', 0, 'ready_date', r.wanted_date, 'status', r.status)
        FROM public.shop_talks t
        JOIN public.shop_custom_requests r ON r.shop_id = t.shop_id AND r.buyer_id = t.buyer_id
       WHERE t.id = p_talk_id AND r.id = p_request_id)
  END
$fn$;
REVOKE ALL ON FUNCTION public.shop_talk_about(uuid, uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.shop_talk_about(uuid, uuid, uuid) TO service_role;

-- The pinned line over a chat opened from an order's or a request's card. Either side of the chat only.
CREATE OR REPLACE FUNCTION public.shops_talk_context(p_talk_id uuid, p_order_id uuid DEFAULT NULL, p_request_id uuid DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
BEGIN
  IF NOT public.feature_enabled_for('shops') AND NOT public.shop_talk_has_open_order(p_talk_id, v_uid) THEN
    PERFORM public.require_feature('shops');
  END IF;
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  IF public.shop_talk_side(p_talk_id, v_uid) IS NULL THEN
    RAISE EXCEPTION 'talk_not_found' USING ERRCODE = 'PT404';
  END IF;
  RETURN public.shop_talk_about(p_talk_id, p_order_id, p_request_id);
END;
$fn$;
REVOKE ALL ON FUNCTION public.shops_talk_context(uuid, uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_talk_context(uuid, uuid, uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.shops_talk_view(p_talk_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  t public.shop_talks%ROWTYPE;
  s public.shops%ROWTYPE;
  v_side text;
  v_messages jsonb;
BEGIN
  -- NEW (SHO-404): Shops off still lets the buyer or the shop of a talk with an open order (held, accepted or handed
  -- over) read and answer it, so an order can be finished (owner decision L91, same as SHO-004's order reads).
  IF NOT public.feature_enabled_for('shops') AND NOT public.shop_talk_has_open_order(p_talk_id, v_uid) THEN
    PERFORM public.require_feature('shops');
  END IF;
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  v_side := public.shop_talk_side(p_talk_id, v_uid);
  IF v_side IS NULL THEN
    RAISE EXCEPTION 'talk_not_found' USING ERRCODE = 'PT404';
  END IF;
  SELECT * INTO t FROM public.shop_talks WHERE id = p_talk_id;
  SELECT * INTO s FROM public.shops WHERE id = t.shop_id;
  SELECT COALESCE(jsonb_agg(jsonb_build_object('id', m.id, 'mine', m.sender_side = v_side, 'body', m.body, 'created_at', m.created_at,
                              -- NEW (SHO-391): taken down by Louisiana Helpr; body already holds the plain line.
                              'removed', m.removed_at IS NOT NULL,
                              -- NEW (SHO-390): what this message is about (an item's name), or null.
                              'about', public.shop_talk_about(t.id, m.about_order_id, m.about_request_id) ->> 'title')
                            ORDER BY m.created_at, m.id), '[]'::jsonb)
    INTO v_messages
    FROM public.shop_talk_messages m WHERE m.talk_id = t.id;
  RETURN jsonb_build_object(
    'talk_id', t.id,
    'shop_id', s.id,
    'side', v_side,
    -- The shop's name for the member; the member's first name for the shop (never a full name or an id).
    'other_label', CASE WHEN v_side = 'buyer' THEN s.name
                        -- CHANGED 20261112052501: no first name across a block or a ban (either side).
                        WHEN public.declutter_names_hidden(s.owner_id, t.buyer_id) THEN 'A shopper'
                        ELSE COALESCE(NULLIF(split_part(btrim((SELECT p.full_name FROM public.profiles p WHERE p.user_id = t.buyer_id)), ' ', 1), ''), 'A shopper') END,
    -- CHANGED (Q1947): the shop-state rule every viewer shares, as the send refuses by it.
    'open', public.shop_state_ok_for(s.id, v_uid) AND NOT public.are_users_blocked(t.buyer_id, s.owner_id),
    -- NEW (S2-026, 20261112223654): why a closed chat is closed, when the reason is the shop's own state (hidden,
    -- paused off Helpr, the owner's standing). A block is never named: it stays the plain "closed".
    'shop_off', NOT public.shop_state_ok_for(s.id, v_uid),
    'messages', v_messages);
END;
$fn$;
REVOKE ALL ON FUNCTION public.shops_talk_view(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_talk_view(uuid) TO authenticated, service_role;

-- The two new inputs have defaults, so the app already on phones keeps sending with two.
DROP FUNCTION IF EXISTS public.shops_send_talk_message(uuid, text);
CREATE OR REPLACE FUNCTION public.shops_send_talk_message(p_talk_id uuid, p_body text, p_about_order_id uuid DEFAULT NULL, p_about_request_id uuid DEFAULT NULL)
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
  v_about jsonb;
  v_about_words text := '';
BEGIN
  -- NEW (SHO-404): Shops off still lets the buyer or the shop of a talk with an open order (held, accepted or handed
  -- over) read and answer it, so an order can be finished (owner decision L91, same as SHO-004's order reads).
  IF NOT public.feature_enabled_for('shops') AND NOT public.shop_talk_has_open_order(p_talk_id, v_uid) THEN
    PERFORM public.require_feature('shops');
  END IF;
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
  -- NEW (SHO-390): the order or request the message is about, kept only when it belongs to this chat (the same shop and
  -- the same buyer). One that does not is dropped, and the message still goes.
  v_about := public.shop_talk_about(t.id, p_about_order_id, p_about_request_id);
  v_about_words := CASE v_about ->> 'kind'
    WHEN 'order' THEN ' about ' || (v_about ->> 'title')
    -- A custom request's title is the buyer's own words, so the notice names only what it is.
    WHEN 'request' THEN ' about a custom request'
    ELSE '' END;
  INSERT INTO public.shop_talk_messages (talk_id, sender_id, sender_side, body, about_order_id, about_request_id)
  VALUES (t.id, v_uid, v_side, v_body,
          CASE WHEN v_about ->> 'kind' = 'order' THEN p_about_order_id END,
          CASE WHEN v_about ->> 'kind' = 'request' THEN p_about_request_id END)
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
      format('A shopper sent %s a message%s.', s.name, v_about_words), '/shops/' || s.id::text || '?talk=' || t.id::text, v_uid);
    UPDATE public.shop_talks SET shop_notified_at = now() WHERE id = t.id;
  ELSIF v_side = 'shop' AND (t.buyer_notified_at IS NULL OR t.buyer_notified_at < now() - interval '15 minutes'
                              OR COALESCE(t.buyer_read_at, '-infinity'::timestamptz) >= t.buyer_notified_at) THEN
    PERFORM public.declutter_notify(t.buyer_id, 'info', 'New message from a shop',
      -- CHANGED (SHO-397): the shop can start the chat (an order or request card), so never "answered you".
      format('%s sent you a message%s.', s.name, v_about_words), '/shops/' || s.id::text || '?talk=' || t.id::text, v_uid);
    UPDATE public.shop_talks SET buyer_notified_at = now() WHERE id = t.id;
  END IF;
  RETURN v_id;
END;
$fn$;
REVOKE ALL ON FUNCTION public.shops_send_talk_message(uuid, text, uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_send_talk_message(uuid, text, uuid, uuid) TO authenticated, service_role;

DROP FUNCTION IF EXISTS public.shops_my_talks();
CREATE OR REPLACE FUNCTION public.shops_my_talks(p_before timestamptz DEFAULT NULL, p_before_id uuid DEFAULT NULL, p_side text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
BEGIN
  -- NEW (SHO-404): Shops off still lists the chats of a member with an open order as buyer or shop (owner decision L91).
  IF NOT public.feature_enabled_for('shops') AND NOT EXISTS (
       SELECT 1 FROM public.shop_orders so
        WHERE v_uid IS NOT NULL AND (so.buyer_id = v_uid OR so.seller_id = v_uid)
          AND so.status IN ('held', 'accepted', 'handed_over')) THEN
    PERFORM public.require_feature('shops');
  END IF;
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  IF p_side IS NOT NULL AND p_side NOT IN ('buyer', 'shop') THEN
    RAISE EXCEPTION 'invalid_side' USING ERRCODE = '22023';
  END IF;
  RETURN COALESCE((
    SELECT jsonb_agg(row_to_json(x)::jsonb ORDER BY x.last_at DESC, x.talk_id)
      FROM (
        SELECT t.id AS talk_id,
               CASE WHEN t.buyer_id = v_uid THEN 'buyer' ELSE 'shop' END AS side,
               CASE WHEN t.buyer_id = v_uid THEN s.name
                    -- CHANGED 20261112052501: no first name across a block or a ban (either side).
                    WHEN public.declutter_names_hidden(s.owner_id, t.buyer_id) THEN 'A shopper'
                    ELSE COALESCE(NULLIF(split_part(btrim((SELECT p.full_name FROM public.profiles p WHERE p.user_id = t.buyer_id)), ' ', 1), ''), 'A shopper') END AS other_label,
               last.created_at AS last_at,
               last.sender_side = CASE WHEN t.buyer_id = v_uid THEN 'buyer' ELSE 'shop' END AS last_mine,
               last.created_at > COALESCE(CASE WHEN t.buyer_id = v_uid THEN t.buyer_read_at ELSE t.shop_read_at END, '-infinity'::timestamptz)
                 AND last.sender_side <> CASE WHEN t.buyer_id = v_uid THEN 'buyer' ELSE 'shop' END AS unread
          FROM public.shop_talks t
          JOIN public.shops s ON s.id = t.shop_id
          CROSS JOIN LATERAL (
            SELECT m.created_at, m.sender_side FROM public.shop_talk_messages m
             WHERE m.talk_id = t.id ORDER BY m.created_at DESC, m.id DESC LIMIT 1) last
         WHERE (t.buyer_id = v_uid OR s.owner_id = v_uid)
           -- NEW (SHO-400): one side only, and the page after the last row the caller holds, in the list's own order.
           AND (p_side IS NULL OR (p_side = 'buyer') = (t.buyer_id = v_uid))
           AND (p_before IS NULL OR last.created_at < p_before
                OR (last.created_at = p_before AND p_before_id IS NOT NULL AND t.id > p_before_id))
         ORDER BY last.created_at DESC, t.id
         LIMIT 50) x), '[]'::jsonb);
END;
$fn$;
REVOKE ALL ON FUNCTION public.shops_my_talks(timestamptz, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_my_talks(timestamptz, uuid, text) TO authenticated, service_role;

-- SHO-400: every chat counted, not only the newest 50 (the Messages badge, Messages' chips, the shop's own row).
CREATE OR REPLACE FUNCTION public.shops_my_talks_summary()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
BEGIN
  -- NEW (SHO-404): Shops off still lists the chats of a member with an open order as buyer or shop (owner decision L91).
  IF NOT public.feature_enabled_for('shops') AND NOT EXISTS (
       SELECT 1 FROM public.shop_orders so
        WHERE v_uid IS NOT NULL AND (so.buyer_id = v_uid OR so.seller_id = v_uid)
          AND so.status IN ('held', 'accepted', 'handed_over')) THEN
    PERFORM public.require_feature('shops');
  END IF;
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  RETURN (
    SELECT jsonb_build_object(
             'total', count(*), 'unread', count(*) FILTER (WHERE x.unread),
             'shop_total', count(*) FILTER (WHERE x.side = 'shop'),
             'shop_unread', count(*) FILTER (WHERE x.side = 'shop' AND x.unread))
      FROM (
        SELECT me.side,
               last.sender_side <> me.side
                 AND last.created_at > COALESCE(CASE WHEN me.side = 'buyer' THEN t.buyer_read_at ELSE t.shop_read_at END, '-infinity'::timestamptz) AS unread
          FROM public.shop_talks t
          JOIN public.shops s ON s.id = t.shop_id
          CROSS JOIN LATERAL (SELECT CASE WHEN t.buyer_id = v_uid THEN 'buyer' ELSE 'shop' END AS side) me
          CROSS JOIN LATERAL (
            SELECT m.created_at, m.sender_side FROM public.shop_talk_messages m
             WHERE m.talk_id = t.id ORDER BY m.created_at DESC, m.id DESC LIMIT 1) last
         WHERE t.buyer_id = v_uid OR s.owner_id = v_uid) x);
END;
$fn$;
REVOKE ALL ON FUNCTION public.shops_my_talks_summary() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_my_talks_summary() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.sweep_shop_talk_reminders(p_now timestamptz DEFAULT now())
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
      SELECT t.id AS talk_id, m.id, m.created_at, m.sender_id, s.id AS shop_id, s.name AS shop_name, s.is_seed,
             CASE WHEN m.sender_side = 'buyer' THEN 'shop' ELSE 'buyer' END AS to_side,
             CASE WHEN m.sender_side = 'buyer' THEN s.owner_id ELSE t.buyer_id END AS to_id,
             CASE WHEN m.sender_side = 'buyer' THEN t.shop_read_at ELSE t.buyer_read_at END AS read_at,
             t.buyer_id, s.owner_id
        FROM public.shop_talk_messages m
        JOIN public.shop_talks t ON t.id = m.talk_id
        JOIN public.shops s ON s.id = t.shop_id
       WHERE m.removed_at IS NULL -- NEW (SHO-391): nobody is asked to answer a message that was taken down.
         AND m.created_at <= p_now - interval '15 minutes'
         AND m.created_at > p_now - interval '7 days'
    )
    SELECT DISTINCT ON (x.talk_id, x.to_id) x.*
      FROM msgs x
     WHERE x.to_id IS NOT NULL AND x.sender_id IS NOT NULL AND x.sender_id <> x.to_id
       AND (x.read_at IS NULL OR x.created_at > x.read_at)
       -- A reply reads it (by side: the shop's side is its owner, and a sender_id can be NULL).
       AND NOT EXISTS (SELECT 1 FROM public.shop_talk_messages y
                        WHERE y.talk_id = x.talk_id AND y.sender_side = x.to_side AND y.created_at > x.created_at)
       AND NOT COALESCE(public.are_users_blocked(x.buyer_id, x.owner_id), false)
       AND public.shop_state_ok(x.shop_id)
       AND NOT COALESCE(x.is_seed, false)
       AND NOT public.is_test_subject(x.to_id)
       AND public.feature_enabled_for_user('shops', x.to_id)
     ORDER BY x.talk_id, x.to_id, x.created_at
  LOOP
    IF NOT EXISTS (SELECT 1 FROM public.shop_talk_reminder_sends s
                    WHERE s.user_id = r.to_id AND s.message_id = r.id AND s.rung = 1) THEN
      v_rung := 1;
    ELSIF r.created_at <= p_now - interval '2 hours'
      AND NOT EXISTS (SELECT 1 FROM public.shop_talk_reminder_sends s
                       WHERE s.user_id = r.to_id AND s.message_id = r.id AND s.rung = 2)
      AND EXISTS (SELECT 1 FROM public.shop_talk_reminder_sends s
                   WHERE s.user_id = r.to_id AND s.message_id = r.id AND s.rung = 1
                     AND s.sent_at <= p_now - interval '1 hour') THEN
      v_rung := 2;
    ELSE
      CONTINUE;
    END IF;
    SELECT count(*) INTO v_today FROM public.shop_talk_reminder_sends s
     WHERE s.user_id = r.to_id AND s.talk_id = r.talk_id AND s.sent_at >= v_day_start;
    IF v_today >= 2 THEN
      CONTINUE;
    END IF;
    INSERT INTO public.shop_talk_reminder_sends (user_id, message_id, talk_id, rung, sent_at)
    VALUES (r.to_id, r.id, r.talk_id, v_rung, p_now)
    ON CONFLICT DO NOTHING;
    -- The two rungs differ in words, so an exact-duplicate filter never drops the second. Never the words themselves.
    PERFORM public.declutter_notify(r.to_id, 'shops_messages', 'Unread message',
      CASE WHEN r.to_side = 'shop'
           THEN 'A shopper is ' || CASE WHEN v_rung = 1 THEN 'waiting' ELSE 'still waiting' END
                || ' on your reply about ' || r.shop_name || '.'
           ELSE r.shop_name || ' is ' || CASE WHEN v_rung = 1 THEN 'waiting' ELSE 'still waiting' END
                || ' on your reply.' END
        || ' Next: open the message and reply.',
      '/shops/' || r.shop_id::text || '?talk=' || r.talk_id::text, r.sender_id);
    v_sent := v_sent + 1;
  END LOOP;
  RETURN v_sent;
END;
$fn$;
REVOKE ALL ON FUNCTION public.sweep_shop_talk_reminders(timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sweep_shop_talk_reminders(timestamptz) TO service_role;

-- SHO-391: the messages around a REPORTED one, for the admin working that report. Only a message somebody reported can
-- be read this way, and the rows say which side wrote each, never who.
CREATE OR REPLACE FUNCTION public.shops_admin_talk_context(p_message_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  m public.shop_talk_messages%ROWTYPE;
BEGIN
  IF v_uid IS NULL OR NOT public.has_role(v_uid, 'admin'::public.app_role) THEN
    RAISE EXCEPTION 'not_admin' USING ERRCODE = '42501';
  END IF;
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO m FROM public.shop_talk_messages WHERE id = p_message_id;
  IF NOT FOUND OR NOT EXISTS (SELECT 1 FROM public.reports r
                               WHERE r.reported_type = 'shop_talk_message' AND r.reported_id = p_message_id) THEN
    RAISE EXCEPTION 'message_not_reported' USING ERRCODE = '22023', HINT = 'Nobody has reported this message, or it is gone.';
  END IF;
  RETURN COALESCE((
    SELECT jsonb_agg(jsonb_build_object('id', x.id, 'side', x.sender_side, 'body', x.body, 'created_at', x.created_at,
                                        'reported', x.id = m.id, 'removed', x.removed_at IS NOT NULL)
                     ORDER BY x.created_at, x.id)
      FROM (
        (SELECT a.* FROM public.shop_talk_messages a
          WHERE a.talk_id = m.talk_id AND (a.created_at, a.id) <= (m.created_at, m.id)
          ORDER BY a.created_at DESC, a.id DESC LIMIT 6)
        UNION ALL
        (SELECT b.* FROM public.shop_talk_messages b
          WHERE b.talk_id = m.talk_id AND (b.created_at, b.id) > (m.created_at, m.id)
          ORDER BY b.created_at, b.id LIMIT 5)) x), '[]'::jsonb);
END;
$fn$;
REVOKE ALL ON FUNCTION public.shops_admin_talk_context(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_admin_talk_context(uuid) TO authenticated, service_role;

-- SHO-391: take one reported message down. The words go for both sides (and from their data copies); the report keeps
-- the copy it was filed with. Resolving the report stays the panel's own next step, as for a shop or an item.
CREATE OR REPLACE FUNCTION public.shops_admin_remove_talk_message(p_message_id uuid, p_report_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  m public.shop_talk_messages%ROWTYPE;
BEGIN
  IF v_uid IS NULL OR NOT public.has_role(v_uid, 'admin'::public.app_role) THEN
    RAISE EXCEPTION 'not_admin' USING ERRCODE = '42501';
  END IF;
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.reports r
                  WHERE r.id = p_report_id AND r.reported_type = 'shop_talk_message' AND r.reported_id = p_message_id) THEN
    RAISE EXCEPTION 'message_not_reported' USING ERRCODE = '22023', HINT = 'Nobody has reported this message, or it is gone.';
  END IF;
  SELECT * INTO m FROM public.shop_talk_messages WHERE id = p_message_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'message_not_reported' USING ERRCODE = '22023', HINT = 'Nobody has reported this message, or it is gone.';
  END IF;
  IF m.removed_at IS NOT NULL THEN
    RETURN false;
  END IF;
  UPDATE public.shop_talk_messages
     SET body = 'Removed by Louisiana Helpr', removed_at = now(), removed_by = v_uid
   WHERE id = m.id;
  INSERT INTO public.admin_audit_log (admin_id, action, target_type, target_id, details)
  VALUES (v_uid, 'shop_talk_message_removed', 'shop_talk_message', m.id::text,
          jsonb_build_object('report_id', p_report_id, 'talk_id', m.talk_id, 'sender_side', m.sender_side));
  RETURN true;
END;
$fn$;
REVOKE ALL ON FUNCTION public.shops_admin_remove_talk_message(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_admin_remove_talk_message(uuid, uuid) TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';
