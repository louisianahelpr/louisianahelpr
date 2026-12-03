-- SHOP CHAT WORKS FOR TEST ACCOUNTS ON THE TEST SHOP, AND A REPLY AFTER A READ
-- ALWAYS NOTIFIES (fix queue 12-03, Q1-04: SHO-002 and SHO-384).
--
-- SHO-002, what was broken: every shop chat RPC (shops_open_talk,
-- shops_send_talk_message, shops_talk_view, shops_open_order_talk,
-- shops_open_request_talk) gated on shop_state_ok(), which hides any is_seed
-- shop while seed_jobs_hidden_publicly() is on. 20261114233422 gave the
-- test-account carve-out to shop_visible_to() only. So on prod a test account
-- could see the Helpr Test Shop and order from it, but Message and Request a
-- quote answered shop_not_found, and an accepted test order's chat was closed.
-- The fix: a new internal helper shop_state_ok_for(shop, viewer). It is
-- shop_state_ok with only the seed clause relaxed for a viewer the launch
-- switch does not hide test rows from (seed_hidden_for = false: an enrolled
-- test account). It never relaxes hidden_at or the owner's standing, so the
-- owner of an admin-hidden shop or an owner with 3 strikes is still refused
-- (shop_visible_to's owner branch would not be: that is why it is not used).
-- A real member still gets shop_not_found on a test shop.
--
-- SHO-384, what was broken: shops_send_talk_message told the other side only
-- when its *_notified_at was empty or older than 15 minutes; reading the chat
-- never reset that. A buyer's 10:05 answer to the owner's 10:03 reply (owner
-- notified at 10:00 and read since) sent no push and no bell. The fix: also
-- notify when the other side's *_read_at is at or after its *_notified_at.
-- And suppress_exact_duplicate_notification (20260912045624, its only CREATE)
-- dropped a second identical "A shopper sent X a message." to the same link
-- within 10 minutes, so it now exempts 'shops_messages' the way it exempts
-- 'message' (each notice reports a different message).
--
-- Bodies: each function is restated verbatim from its newest CREATE
-- (shops_open_talk 20261105185006, shops_send_talk_message and
-- shops_open_order_talk 20261105225245, shops_talk_view and
-- shops_open_request_talk 20261112223654, suppress_exact_duplicate_notification
-- 20260912045624; none has a later regexp rewrite), with only the lines marked
-- CHANGED (SHO-002 / SHO-384) different. Grants restated as those files left
-- them; the helper is service_role only, like shop_state_ok.
--
-- Replay-safe: CREATE OR REPLACE only; every function called exists before
-- this file. PGlite proof: src/test/pglite/shopsTalkTestAccountsAndReadNotices.pglite.mjs.

-- SHO-002: shop_state_ok, with the test-shop clause relaxed only for a viewer who sees test rows.
CREATE OR REPLACE FUNCTION public.shop_state_ok_for(p_shop_id uuid, p_viewer uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
  SELECT COALESCE((
    SELECT s.hidden_at IS NULL
       AND public.shop_owner_in_good_standing(s.owner_id)
       AND (NOT s.is_seed
            OR NOT public.seed_jobs_hidden_publicly()
            OR (p_viewer IS NOT NULL AND NOT public.seed_hidden_for(p_viewer)))
      FROM public.shops s WHERE s.id = p_shop_id), false);
$fn$;
REVOKE ALL ON FUNCTION public.shop_state_ok_for(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.shop_state_ok_for(uuid, uuid) TO service_role;

-- CHANGED (SHO-002): shop_state_ok_for(..., v_uid) in place of shop_state_ok(...).
CREATE OR REPLACE FUNCTION public.shops_open_talk(p_shop_id uuid)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_owner uuid;
  v_id uuid;
BEGIN
  PERFORM public.require_feature('shops');
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  SELECT owner_id INTO v_owner FROM public.shops WHERE id = p_shop_id;
  IF v_owner IS NULL OR NOT public.shop_state_ok_for(p_shop_id, v_uid) THEN
    RAISE EXCEPTION 'shop_not_found' USING ERRCODE = 'PT404';
  END IF;
  IF v_owner = v_uid THEN
    RAISE EXCEPTION 'own_shop' USING ERRCODE = '22023';
  END IF;
  IF public.are_users_blocked(v_uid, v_owner) THEN
    RAISE EXCEPTION 'talk_blocked' USING ERRCODE = '42501';
  END IF;
  INSERT INTO public.shop_talks (shop_id, buyer_id) VALUES (p_shop_id, v_uid)
  ON CONFLICT (shop_id, buyer_id) DO NOTHING;
  SELECT id INTO v_id FROM public.shop_talks WHERE shop_id = p_shop_id AND buyer_id = v_uid;
  RETURN v_id;
END;
$fn$;
REVOKE ALL ON FUNCTION public.shops_open_talk(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_open_talk(uuid) TO authenticated, service_role;

-- CHANGED (SHO-002): shop_state_ok_for(..., v_uid) in place of shop_state_ok(...).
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
      format('%s answered you.', s.name), '/shops/' || s.id::text || '?talk=' || t.id::text, v_uid);
    UPDATE public.shop_talks SET buyer_notified_at = now() WHERE id = t.id;
  END IF;
  RETURN v_id;
END;
$fn$;
REVOKE ALL ON FUNCTION public.shops_send_talk_message(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_send_talk_message(uuid, text) TO authenticated, service_role;

-- CHANGED (SHO-002): shop_state_ok_for(..., v_uid) in place of shop_state_ok(...).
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
  PERFORM public.require_feature('shops');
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

-- CHANGED (SHO-002): shop_state_ok_for(..., v_uid) in place of shop_state_ok(...).
CREATE OR REPLACE FUNCTION public.shops_open_order_talk(p_order_id uuid)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  o public.shop_orders%ROWTYPE;
  v_owner uuid;
  v_id uuid;
BEGIN
  PERFORM public.require_feature('shops');
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO o FROM public.shop_orders WHERE id = p_order_id;
  IF FOUND THEN
    SELECT owner_id INTO v_owner FROM public.shops WHERE id = o.shop_id;
  END IF;
  -- Only the order's buyer or the shop's owner; a stranger, a gone shop or a deleted buyer reads as not found.
  IF o.id IS NULL OR v_owner IS NULL OR o.buyer_id IS NULL
     OR (v_uid IS DISTINCT FROM o.buyer_id AND v_uid IS DISTINCT FROM v_owner) THEN
    RAISE EXCEPTION 'order_not_found' USING ERRCODE = 'PT404';
  END IF;
  IF o.buyer_id = v_owner THEN
    RAISE EXCEPTION 'own_shop' USING ERRCODE = '22023';
  END IF;
  -- lh-authz-rls note (db407dedb9): no new thread for a shop the shop-state rule hides (hidden, a test shop while test
  -- data is hidden, the owner's standing). An existing thread still reads, closed, from Messages.
  IF NOT public.shop_state_ok_for(o.shop_id, v_uid) THEN
    RAISE EXCEPTION 'talk_closed' USING ERRCODE = '22023', HINT = 'This shop is not on Helpr right now.';
  END IF;
  IF public.are_users_blocked(o.buyer_id, v_owner) THEN
    RAISE EXCEPTION 'talk_blocked' USING ERRCODE = '42501';
  END IF;
  INSERT INTO public.shop_talks (shop_id, buyer_id) VALUES (o.shop_id, o.buyer_id)
  ON CONFLICT (shop_id, buyer_id) DO NOTHING;
  SELECT id INTO v_id FROM public.shop_talks WHERE shop_id = o.shop_id AND buyer_id = o.buyer_id;
  RETURN v_id;
END;
$fn$;
REVOKE ALL ON FUNCTION public.shops_open_order_talk(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_open_order_talk(uuid) TO authenticated, service_role;

-- CHANGED (SHO-002): shop_state_ok_for(..., v_uid) in place of shop_state_ok(...).
CREATE OR REPLACE FUNCTION public.shops_open_request_talk(p_request_id uuid)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  q public.shop_custom_requests%ROWTYPE;
  v_owner uuid;
  v_id uuid;
BEGIN
  PERFORM public.require_feature('shops');
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO q FROM public.shop_custom_requests WHERE id = p_request_id;
  IF FOUND THEN
    SELECT owner_id INTO v_owner FROM public.shops WHERE id = q.shop_id;
  END IF;
  -- Only the request's buyer or the shop's owner; a stranger or a gone shop reads as not found.
  IF q.id IS NULL OR v_owner IS NULL OR q.buyer_id IS NULL
     OR (v_uid IS DISTINCT FROM q.buyer_id AND v_uid IS DISTINCT FROM v_owner) THEN
    RAISE EXCEPTION 'request_not_found' USING ERRCODE = 'PT404';
  END IF;
  IF q.buyer_id = v_owner THEN
    RAISE EXCEPTION 'own_shop' USING ERRCODE = '22023';
  END IF;
  IF NOT public.shop_state_ok_for(q.shop_id, v_uid) THEN
    RAISE EXCEPTION 'talk_closed' USING ERRCODE = '22023', HINT = 'This shop is not on Helpr right now.';
  END IF;
  IF public.are_users_blocked(q.buyer_id, v_owner) THEN
    RAISE EXCEPTION 'talk_blocked' USING ERRCODE = '42501';
  END IF;
  INSERT INTO public.shop_talks (shop_id, buyer_id) VALUES (q.shop_id, q.buyer_id)
  ON CONFLICT (shop_id, buyer_id) DO NOTHING;
  SELECT id INTO v_id FROM public.shop_talks WHERE shop_id = q.shop_id AND buyer_id = q.buyer_id;
  RETURN v_id;
END;
$fn$;
REVOKE ALL ON FUNCTION public.shops_open_request_talk(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_open_request_talk(uuid) TO authenticated, service_role;

-- SHO-384: a shop chat notice reports a different message each time, like a 'message' notice; never drop it as a
-- duplicate. Otherwise verbatim from 20260912045624.
CREATE OR REPLACE FUNCTION public.suppress_exact_duplicate_notification()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  -- Chat bodies are user text; identical consecutive messages are legitimate.
  -- CHANGED (SHO-384, 20261203154420): a shop chat notice too.
  IF NEW.type IS NOT DISTINCT FROM 'message' OR NEW.type IS NOT DISTINCT FROM 'shops_messages' THEN
    RETURN NEW;
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.notifications n
    WHERE n.user_id = NEW.user_id
      AND n.created_at > now() - INTERVAL '10 minutes'
      AND n.type    IS NOT DISTINCT FROM NEW.type
      AND n.title   IS NOT DISTINCT FROM NEW.title
      AND n.message IS NOT DISTINCT FROM NEW.message
      AND n.link    IS NOT DISTINCT FROM NEW.link
  ) THEN
    INSERT INTO public.notification_dedupe_suppressions (user_id, type, title, link)
    VALUES (NEW.user_id, NEW.type, NEW.title, NEW.link);
    RETURN NULL;  -- skip the INSERT
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.suppress_exact_duplicate_notification() FROM PUBLIC, anon;
