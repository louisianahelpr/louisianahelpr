-- SHO-404 (Shops audit 12-03, lane ml-1216 sho-06): every shop chat RPC started with require_feature('shops'), so
-- with the Shops switch off a buyer whose order was accepted and waiting for pickup lost the only way to reach the
-- shop (and the shop its buyer). Owner decision L91 (local-shops-prep.md): switched off mid-order, accepted orders
-- finish. SHO-004 (20261207102228/20261207103300) opened the order reads and actions; this opens the order's chat.
--
--   shop_talk_has_open_order  NEW helper: the caller is the talk's buyer or the shop's owner, and that buyer has an
--                             order with that shop that is held, accepted or handed_over. Service-role only.
--   shops_talk_view, shops_send_talk_message, shops_mark_talk_read
--                             VERBATIM from their newest CREATE except the bare require_feature('shops'): it runs only
--                             when Shops is off for the caller AND the talk has no open order for them.
--   shops_my_talks            the same, when the caller has no open order as buyer or shop.
--
-- A stranger, a signed-out caller and a talk with no open order still get feature_disabled while Shops is off; every
-- later check (sign-in, banned, party, blocks, message rules) is unchanged. No money.
-- REPLAY-SAFETY: CREATE OR REPLACE only; grants restated.

CREATE OR REPLACE FUNCTION public.shop_talk_has_open_order(p_talk_id uuid, p_uid uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
  SELECT p_uid IS NOT NULL AND EXISTS (
    SELECT 1
      FROM public.shop_talks t
      JOIN public.shops s ON s.id = t.shop_id
      JOIN public.shop_orders so ON so.shop_id = t.shop_id AND so.buyer_id = t.buyer_id
     WHERE t.id = p_talk_id
       AND (t.buyer_id = p_uid OR s.owner_id = p_uid)
       AND so.status IN ('held', 'accepted', 'handed_over'));
$fn$;
REVOKE ALL ON FUNCTION public.shop_talk_has_open_order(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.shop_talk_has_open_order(uuid, uuid) TO service_role;

-- RESTATED VERBATIM from 20261203154420 (newest CREATE), paused-order carve-out added (NEW).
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
  SELECT COALESCE(jsonb_agg(jsonb_build_object('id', m.id, 'mine', m.sender_side = v_side, 'body', m.body, 'created_at', m.created_at)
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

-- RESTATED VERBATIM from 20261203154420 (newest CREATE), paused-order carve-out added (NEW).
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

-- RESTATED VERBATIM from 20261105185006 (newest CREATE), paused-order carve-out added (NEW).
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
  -- NEW (SHO-404): Shops off still lets the buyer or the shop of a talk with an open order (held, accepted or handed
  -- over) read and answer it, so an order can be finished (owner decision L91, same as SHO-004's order reads).
  IF NOT public.feature_enabled_for('shops') AND NOT public.shop_talk_has_open_order(p_talk_id, v_uid) THEN
    PERFORM public.require_feature('shops');
  END IF;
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

-- RESTATED VERBATIM from 20261112052501 (newest CREATE), paused-order carve-out added (NEW).
CREATE OR REPLACE FUNCTION public.shops_my_talks()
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
         WHERE t.buyer_id = v_uid OR s.owner_id = v_uid
         ORDER BY last.created_at DESC
         LIMIT 50) x), '[]'::jsonb);
END;
$fn$;
REVOKE ALL ON FUNCTION public.shops_my_talks() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_my_talks() TO authenticated, service_role;

