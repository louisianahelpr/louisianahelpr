-- SHO-488 / SHO-489 (Shops notices): a notice says which order it is about, and opens it.
--
-- SHO-488: every notice about ONE Shops order linked the bare list ('/shops/orders' or '/shops/dashboard'), so a shop
-- with ten orders had to find the right one. The link now carries the order ('?order=<id>'); the two pages open its
-- group, scroll to the card and ring it. Notices about the whole shop (a preorder goal, a strike, a custom request)
-- keep the bare link.
-- SHO-489: New order, Order accepted, ready, refunded, cancelled by the shop and Payment sent quoted no item, so every
-- email had the same bare subject (noticeSubject adds the quoted name). They now name the shop or buyer and the item.
--
-- Each function is its newest definition, changed only in its notice links and the words named above. No money, state or
-- access rule changes. shops_admin_set_hidden is patched in place at the end: another open change restates it.

-- What an order is of, for a notice: "Pecan pralines", or 2 × "Pecan pralines" and 2 more (items).
CREATE OR REPLACE FUNCTION public.shop_order_item_words(p_order_id uuid)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
  SELECT COALESCE(
    (SELECT format('%s"%s"%s', CASE WHEN x.quantity > 1 THEN x.quantity || ' × ' ELSE '' END, x.title, CASE WHEN x.n > 1 THEN format(' and %s more', x.n - 1) ELSE '' END)
       FROM (SELECT l.title, l.quantity, count(*) OVER () AS n FROM public.shop_order_lines l
              WHERE l.order_id = p_order_id ORDER BY l.created_at, l.id LIMIT 1) x),
    '"Shops order"')
$fn$;
REVOKE ALL ON FUNCTION public.shop_order_item_words(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.shop_order_item_words(uuid) TO service_role;

-- The shop's name for a notice that starts with it.
CREATE OR REPLACE FUNCTION public.shop_order_shop_words(p_order_id uuid)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
  SELECT COALESCE((SELECT NULLIF(btrim(s.name), '') FROM public.shop_orders o JOIN public.shops s ON s.id = o.shop_id
                    WHERE o.id = p_order_id), 'The shop')
$fn$;
REVOKE ALL ON FUNCTION public.shop_order_shop_words(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.shop_order_shop_words(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.helpr_task_cant_finish(p_task_id uuid, p_reason text, p_note text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  t public.helpr_tasks;
  o public.declutter_orders;
  so public.shop_orders;
  v_note text := NULLIF(btrim(COALESCE(p_note, '')), '');
  v_item text;
  v_problem uuid;
  a record;
  v_why text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  -- Membership before any lock (authz review 10-31): a stranger never locks someone else's delivery.
  IF NOT EXISTS (SELECT 1 FROM public.helpr_tasks x WHERE x.id = p_task_id AND x.helpr_id = v_uid) THEN
    RAISE EXCEPTION 'task_not_found' USING ERRCODE = 'PT404';
  END IF;
  t := public.helpr_task_lock(p_task_id);
  IF t.helpr_id IS DISTINCT FROM v_uid THEN
    RAISE EXCEPTION 'task_not_found' USING ERRCODE = 'PT404';
  END IF;
  IF t.status <> 'picked_up' THEN
    RAISE EXCEPTION 'not_picked_up_yet' USING ERRCODE = '55000', HINT = 'Take the "Picked up" photo first.';
  END IF;
  IF public.helpr_task_source_held(t.source_kind, t.source_id) THEN
    RAISE EXCEPTION 'problem_open' USING ERRCODE = '55000';
  END IF;
  IF t.stuck_stage IS NOT NULL AND t.stuck_stage <> 'retrying' THEN
    RAISE EXCEPTION 'already_reported' USING ERRCODE = '55000', HINT = 'You already reported this delivery. Follow the steps on it.';
  END IF;
  IF p_reason IS NULL OR p_reason NOT IN ('wrong_address', 'cant_get_in', 'nobody_there', 'wont_fit', 'cant_finish', 'damaged', 'other') THEN
    RAISE EXCEPTION 'invalid_reason' USING ERRCODE = '22023';
  END IF;
  IF p_reason IN ('damaged', 'other') AND v_note IS NULL THEN
    RAISE EXCEPTION 'note_required' USING ERRCODE = '22023', HINT = 'Tell us what happened (up to 1,000 characters).';
  END IF;
  IF char_length(COALESCE(v_note, '')) > 1000 THEN
    RAISE EXCEPTION 'note_required' USING ERRCODE = '22023', HINT = 'Tell us what happened (up to 1,000 characters).';
  END IF;
  -- NEW (SHO-252): a Shops delivery. Every reason opens the problem on the order's handover row: Louisiana Helpr
  -- decides in Admin > Shops orders, with the shop's payout held (shop_complete_handover refuses all but an admin).
  IF t.source_kind = 'shop_delivery' THEN
    -- No order lock: the task lock above is held, and the handover upsert is atomic (as the Helpr's "the shop wasn't
    -- there" in shop_delivery_on_task_event), so the lock order matches every other task step.
    SELECT * INTO so FROM public.shop_orders WHERE id = t.source_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'task_not_found' USING ERRCODE = 'PT404';
    END IF;
    v_why := CASE p_reason
      WHEN 'wrong_address' THEN 'the address or map pin is wrong'
      WHEN 'cant_get_in' THEN 'they can''t get in'
      WHEN 'nobody_there' THEN 'nobody was there and it can''t be left'
      WHEN 'wont_fit' THEN 'it won''t fit or isn''t safe to leave'
      WHEN 'cant_finish' THEN 'their vehicle broke down or they can''t finish it'
      WHEN 'damaged' THEN 'it got damaged'
      ELSE 'something else happened'
    END;
    PERFORM public.helpr_task_log(t.id, 'cant_finish', v_uid, p_reason);
    INSERT INTO public.shop_handovers (order_id, problem_at, problem_note, is_seed)
    VALUES (so.id, now(),
            left(format('The Helpr can''t finish the delivery: %s.', v_why) || COALESCE(' ' || v_note, ''), 500),
            so.is_seed)
    ON CONFLICT (order_id) DO UPDATE SET problem_at = COALESCE(public.shop_handovers.problem_at, EXCLUDED.problem_at),
                                         problem_note = COALESCE(public.shop_handovers.problem_note, EXCLUDED.problem_note);
    UPDATE public.helpr_tasks SET stuck_at = now(), stuck_reason = p_reason, stuck_note = v_note, updated_at = now() WHERE id = t.id;
    PERFORM public.declutter_notify(so.buyer_id, 'warning', 'Your delivery is on hold',
      format('The Helpr can''t finish the delivery of %s. Louisiana Helpr looks at it and tells you what it decides. The money stays held until then.', t.title),
      '/shops/orders?order=' || so.id::text, v_uid);
    PERFORM public.declutter_notify(so.seller_id, 'warning', 'This delivery is on hold',
      format('The Helpr can''t finish the delivery of %s. Louisiana Helpr looks at it and tells you what it decides. Your payout waits until then.', t.title),
      '/shops/dashboard?order=' || so.id::text, v_uid);
    -- Test stuff never reaches an admin (owner 2026-10-30; 20261030150104).
    IF NOT (t.is_seed OR so.is_seed OR public.is_test_subject(so.buyer_id) OR public.is_test_subject(so.seller_id) OR public.is_test_subject(t.helpr_id)) THEN
      FOR a IN SELECT DISTINCT ur.user_id FROM public.user_roles ur WHERE ur.role = 'admin' LOOP
        PERFORM public.declutter_notify(a.user_id, 'warning', 'Shops delivery problem reported',
          'A Helpr with a Shops order says they can''t finish the delivery. The shop''s payout is held until you decide it.', '/admin');
      END LOOP;
    END IF;
    RETURN jsonb_build_object('result', 'with_admin');
  END IF;
  SELECT * INTO o FROM public.declutter_orders WHERE id = t.source_id;
  v_item := public.declutter_order_items_named(o.id);
  PERFORM public.helpr_task_log(t.id, 'cant_finish', v_uid, p_reason);
  IF p_reason IN ('damaged', 'other') THEN
    -- Louisiana Helpr decides, with the money held.
    INSERT INTO public.declutter_problems (order_id, reporter_id, reporter_side, reason, note, photo_paths)
    VALUES (o.id, v_uid, 'helpr', p_reason, v_note, '{}')
    RETURNING id INTO v_problem;
    UPDATE public.helpr_tasks SET stuck_at = now(), stuck_reason = p_reason, stuck_note = v_note, updated_at = now() WHERE id = t.id;
    PERFORM public.declutter_notify(o.buyer_id, 'warning', 'Your delivery is on hold',
      format('The Helpr reported a problem with %s. Louisiana Helpr looks at it and tells you what it decides. The money stays held until then.', v_item),
      '/declutter?tab=buying', v_uid);
    PERFORM public.declutter_notify(o.seller_id, 'declutter_sales', 'This delivery is on hold',
      format('The Helpr reported a problem with %s. Louisiana Helpr looks at it and tells you what it decides. The money stays held until then.', v_item),
      '/declutter?tab=selling', v_uid);
    -- Test stuff never reaches an admin (owner 2026-10-30; 20261030150104).
    IF NOT (t.is_seed OR o.is_seed OR public.is_test_subject(o.buyer_id) OR public.is_test_subject(o.seller_id) OR public.is_test_subject(t.helpr_id)) THEN
      FOR a IN SELECT DISTINCT ur.user_id FROM public.user_roles ur WHERE ur.role = 'admin' LOOP
        PERFORM public.declutter_notify(a.user_id, 'warning', 'Declutter problem reported',
          'A Helpr with an item reported a problem on a delivery. The money is held until you decide it.', '/admin?view=declutter');
      END LOOP;
    END IF;
    RETURN jsonb_build_object('result', 'with_admin', 'problem_id', v_problem);
  END IF;
  IF p_reason = 'cant_finish' THEN
    UPDATE public.helpr_tasks
       SET stuck_at = now(), stuck_reason = p_reason, stuck_note = v_note, stuck_fault = 'helpr', stuck_stage = 'returning',
           stuck_return_by = now() + interval '48 hours', updated_at = now()
     WHERE id = t.id;
    PERFORM public.helpr_task_give_job_strike(v_uid, 'delivery_backed_out', t.id, 'Could not finish a Helpr delivery after picking it up');
    PERFORM public.declutter_notify(o.buyer_id, 'declutter_pickups', 'Your Helpr can''t finish this delivery',
      format('They have to take %s back to the seller within 48 hours. In Buying, choose a full refund, re-posting it for another Helpr, or collecting it from them.', v_item),
      '/declutter?tab=buying', v_uid);
    PERFORM public.declutter_notify(o.seller_id, 'declutter_sales', 'Your item is coming back',
      format('The Helpr can''t finish the delivery of %s and has to bring it back within 48 hours. Confirm in Selling when you have it.', v_item),
      '/declutter?tab=selling', v_uid);
    RETURN jsonb_build_object('result', 'returning', 'strike', true);
  END IF;
  -- Nobody's fault: one retry. A second report after it sends the item back.
  IF t.stuck_stage = 'retrying' THEN
    UPDATE public.helpr_tasks
       SET stuck_reason = p_reason, stuck_note = v_note, stuck_fault = 'none', stuck_stage = 'returning',
           stuck_return_by = now() + interval '48 hours', updated_at = now()
     WHERE id = t.id;
    PERFORM public.declutter_notify(o.buyer_id, 'declutter_pickups', 'The delivery couldn''t be finished',
      format('The Helpr tried again and couldn''t leave %s, so it goes back to the seller and the sale is cancelled. You get back what you paid, less what the delivery cost, which pays the Helpr for the trip, and less the card cost. If you disagree, report a problem in Buying.', v_item),
      '/declutter?tab=buying', v_uid);
    PERFORM public.declutter_notify(o.seller_id, 'declutter_sales', 'Your item is coming back',
      format('The Helpr couldn''t leave %s and brings it back within 48 hours. Confirm in Selling when you have it.', v_item),
      '/declutter?tab=selling', v_uid);
    RETURN jsonb_build_object('result', 'returning', 'strike', false);
  END IF;
  UPDATE public.helpr_tasks
     SET stuck_at = now(), stuck_reason = p_reason, stuck_note = v_note, stuck_fault = 'none', stuck_stage = 'waiting_fix',
         stuck_fix_by = now() + interval '24 hours', updated_at = now()
   WHERE id = t.id;
  -- CHANGED (FTU-0973, fix queue 12-03 Q1-07): the notice says what the Helpr reported, in the buyer-side words of the
  -- Buying fix panel (enDeclSell ddv.cf.r.*), so a buyer who acts from the notice knows what to fix.
  v_why := CASE p_reason
    WHEN 'wrong_address' THEN 'the address or map pin is wrong'
    WHEN 'cant_get_in' THEN 'they can''t get in, like a gate, a code or a locked building'
    WHEN 'nobody_there' THEN 'nobody was there and it can''t be left'
    WHEN 'wont_fit' THEN 'it won''t fit or isn''t safe to leave there'
  END;
  PERFORM public.declutter_notify(o.buyer_id, 'declutter_pickups', 'Your Helpr can''t get to you',
    format('Your Helpr says %s. This is about %s. Fix it in Buying within 24 hours, and they try once more. If it isn''t fixed, it goes back to the seller and the sale is cancelled.', v_why, v_item),
    '/declutter?tab=buying', v_uid);
  RETURN jsonb_build_object('result', 'waiting_fix', 'strike', false);
END;
$function$;
REVOKE ALL ON FUNCTION public.helpr_task_cant_finish(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.helpr_task_cant_finish(uuid, text, text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.helpr_task_seller_move_pickup(p_task_id uuid, p_pickup_slot_start timestamptz)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  t public.helpr_tasks;
  v_when text;
  v_what text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  t := public.helpr_task_lock(p_task_id);
  IF t.pickup_contact_id IS DISTINCT FROM v_uid THEN
    RAISE EXCEPTION 'task_not_found' USING ERRCODE = 'PT404';
  END IF;
  PERFORM public.helpr_task_source_require_feature(t.source_kind);
  IF t.status <> 'accepted' OR t.helpr_id IS NULL
     OR (t.handed_over_at IS NOT NULL AND t.handed_over_to = t.helpr_id) THEN
    RAISE EXCEPTION 'task_not_active' USING ERRCODE = '55000';
  END IF;
  IF public.helpr_task_source_held(t.source_kind, t.source_id) THEN
    RAISE EXCEPTION 'problem_open' USING ERRCODE = '55000';
  END IF;
  IF t.pickup_slot_start <= now() THEN
    RAISE EXCEPTION 'too_late' USING ERRCODE = '55000',
      HINT = 'The pickup time has started. Message the Helpr instead.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.helpr_task_events e
              WHERE e.task_id = t.id AND e.task_event = 'pickup_moved' AND e.actor_id = v_uid
                AND e.created_at >= t.accepted_at) THEN
    RAISE EXCEPTION 'already_moved' USING ERRCODE = '55000',
      HINT = 'You can move a Helpr''s pickup once.';
  END IF;
  IF p_pickup_slot_start IS NULL OR p_pickup_slot_start < now() + interval '2 hours'
     OR p_pickup_slot_start = t.pickup_slot_start
     OR p_pickup_slot_start + interval '30 minutes' > t.latest_pickup_at
     OR NOT public.helpr_task_source_slot_ok(t.source_kind, t.source_id, p_pickup_slot_start) THEN
    RAISE EXCEPTION 'invalid_slot' USING ERRCODE = '22023',
      HINT = 'Pick a new time at least 2 hours away, inside your pickup times.';
  END IF;
  UPDATE public.helpr_tasks SET pickup_slot_start = p_pickup_slot_start, updated_at = now()
   WHERE id = t.id AND status = 'accepted';
  PERFORM public.helpr_task_log(t.id, 'pickup_moved', v_uid, to_char(p_pickup_slot_start, 'YYYY-MM-DD"T"HH24:MI:SSOF'));
  v_when := to_char(p_pickup_slot_start AT TIME ZONE 'America/Chicago', 'Dy Mon FMDD at FMHH12:MI AM');
  PERFORM public.declutter_notify(t.helpr_id, 'info', 'Pickup time changed',
    format('The seller moved the pickup of %s to %s.', t.title, v_when),
    '/declutter?tab=deliver', v_uid);
  IF t.source_kind = 'declutter_delivery' THEN
    v_what := public.declutter_order_items_named(t.source_id);
    PERFORM public.declutter_notify(t.customer_id, 'info', 'Pickup time changed',
      format('The seller moved the Helpr''s pickup of %s to %s. Your delivery comes after that.', v_what, v_when),
      '/declutter?tab=buying', v_uid);
  ELSIF t.source_kind = 'shop_delivery' THEN
    PERFORM public.declutter_notify(t.customer_id, 'info', 'Pickup time changed',
      format('The shop moved the Helpr''s pickup of your order to %s. Your delivery comes after that.', v_when),
      '/shops/orders?order=' || t.source_id::text, v_uid);
  END IF;
  RETURN jsonb_build_object('result', 'moved', 'pickup_slot_start', p_pickup_slot_start);
END;
$fn$;
REVOKE ALL ON FUNCTION public.helpr_task_seller_move_pickup(p_task_id uuid, p_pickup_slot_start timestamp with time zone) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.helpr_task_seller_move_pickup(p_task_id uuid, p_pickup_slot_start timestamp with time zone) TO authenticated, service_role;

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
               WHEN t.source_kind = 'shop_delivery' AND v_to = t.customer_id THEN '/shops/orders?order=' || t.source_id::text
               WHEN t.source_kind = 'shop_delivery' THEN '/shops/dashboard?order=' || t.source_id::text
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

CREATE OR REPLACE FUNCTION public.helpr_task_sweep()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  r record;
  t public.helpr_tasks;
  v_unfilled integer := 0;
  v_noshow integer := 0;
  v_auto integer := 0;
  v_in_hand integer := 0;
  v_stuck integer := 0;
  v_o public.declutter_orders;
  a record;
  v_no_answer integer := 0;
  -- NEW (DEC-196, DEC-203): handed over but not marked picked up; pickup reminders.
  v_handed integer := 0;
  v_reminded integer := 0;
  v_key text;
  v_h integer;
BEGIN
  -- NEW (soldstates-5): the seller said the Helpr didn't come and the Helpr didn't answer in 24 hours. A strike, and a
  -- task still booked goes back up for another Helpr. The buyer's money is not refunded: the delivery goes on. An open
  -- problem on the order means Louisiana Helpr already has it: nothing here.
  FOR r IN SELECT x.id FROM public.helpr_tasks x
            WHERE x.seller_no_show_answer_by <= now() AND x.seller_no_show_answered_at IS NULL
              AND x.seller_no_show_settled_at IS NULL ORDER BY x.id LIMIT 200 LOOP
    BEGIN
      t := public.helpr_task_lock(r.id);
      IF t.seller_no_show_answer_by <= now() AND t.seller_no_show_answered_at IS NULL AND t.seller_no_show_settled_at IS NULL
         AND NOT EXISTS (SELECT 1 FROM public.declutter_problems p WHERE p.order_id = t.source_id AND p.status = 'open')
         AND NOT (t.source_kind = 'shop_delivery' AND EXISTS (SELECT 1 FROM public.shop_handovers h WHERE h.order_id = t.source_id AND h.problem_at IS NOT NULL)) THEN
        UPDATE public.helpr_tasks SET seller_no_show_settled_at = now(), updated_at = now() WHERE id = t.id;
        -- Review #4: only a Helpr still booked for it (picked up, cancelled or closed since: no strike).
        IF t.status = 'accepted' THEN
          PERFORM public.helpr_task_give_job_strike(t.helpr_id, 'delivery_no_show', t.id,
            'The seller said you didn''t come for a Helpr delivery pickup, and you didn''t answer within 24 hours');
          -- helpr_task_reopen clears the report, so the next Helpr starts clean (review #3).
          PERFORM public.helpr_task_reopen(t.id, 'helpr_no_show', t.helpr_id, 'the seller said the Helpr did not come; no answer in 24 h');
        END IF;
        v_no_answer := v_no_answer + 1;
      END IF;
    EXCEPTION WHEN OTHERS THEN
      PERFORM public.log_cron_defect('helpr_task_sweep', r.id::text, SQLERRM);
    END;
  END LOOP;
  FOR r IN SELECT x.id FROM public.helpr_tasks x WHERE x.status = 'open' AND x.open_until <= now() ORDER BY x.id LIMIT 200 LOOP
    BEGIN
      t := public.helpr_task_lock(r.id);
      -- An open problem freezes the task: the admin decides the money, never
      -- this sweep (lh-money-escrow re-review #1, 2026-10-16: the late
      -- fall-through close would otherwise refund under the no-fault rule and
      -- leave the problem undecidable).
      IF t.status = 'open' AND t.open_until <= now()
         AND NOT public.helpr_task_source_held(t.source_kind, t.source_id) THEN
        PERFORM public.helpr_task_close(t.id, 'unfilled', 'No Helpr took it in time');
        PERFORM public.helpr_task_source_event(t.id, 'unfilled', NULL);
        v_unfilled := v_unfilled + 1;
      END IF;
    EXCEPTION WHEN OTHERS THEN
      PERFORM public.log_cron_defect('helpr_task_sweep', r.id::text, SQLERRM);
    END;
  END LOOP;
  FOR r IN SELECT x.id FROM public.helpr_tasks x
            WHERE x.status = 'accepted' AND x.pickup_slot_start + interval '2 hours' <= now()
              -- NEW (DEC-196): a handed-over task already answered below is not read again every run.
              AND NOT (x.handed_over_to IS NOT NULL AND x.handed_over_to = x.helpr_id AND x.handover_nudged_for IS NOT DISTINCT FROM x.helpr_id)
            ORDER BY x.id LIMIT 200 LOOP
    BEGIN
      t := public.helpr_task_lock(r.id);
      -- A problem on the source (e.g. the Helpr's "the seller wasn't there")
      -- freezes the task: an admin decides, the Helpr is not a no-show.
      IF t.status = 'accepted' AND t.pickup_slot_start + interval '2 hours' <= now()
         AND NOT public.helpr_task_source_held(t.source_kind, t.source_id)
         AND t.handed_over_to IS NOT NULL AND t.handed_over_to = t.helpr_id THEN
        -- NEW (DEC-196): the seller tapped "Handed over" for this Helpr, so the item is in their car. Never a strike
        -- and never re-posted to a second Helpr. The Helpr is told once to tap Picked up (helpr_task_picked_up takes it
        -- at any distance now), and our team is told once (test data reaches no admin). No problem row: an open
        -- problem holds the task, and Picked up would then be refused.
        IF t.handover_nudged_for IS DISTINCT FROM t.helpr_id THEN
          UPDATE public.helpr_tasks SET handover_nudged_for = t.helpr_id WHERE id = t.id;
          PERFORM public.declutter_notify(t.helpr_id, 'warning', 'Tap Picked up on this delivery',
            format('The seller says they handed you "%s". Take the photo and tap Picked up on your route, wherever you are now.', t.title),
            '/declutter?tab=deliver', t.pickup_contact_id);
          IF NOT (t.is_seed OR public.is_test_subject(t.customer_id) OR public.is_test_subject(t.pickup_contact_id) OR public.is_test_subject(t.helpr_id)) THEN
            FOR a IN SELECT DISTINCT ur.user_id FROM public.user_roles ur WHERE ur.role = 'admin' LOOP
              PERFORM public.declutter_notify(a.user_id, 'warning', 'Handed over, not marked picked up',
                'The seller handed a delivery to the Helpr 2 hours ago and the Helpr hasn''t tapped Picked up. No strike was given.', '/admin?view=declutter');
            END LOOP;
          END IF;
          v_handed := v_handed + 1;
        END IF;
      ELSIF t.status = 'accepted' AND t.pickup_slot_start + interval '2 hours' <= now()
         AND NOT public.helpr_task_source_held(t.source_kind, t.source_id) THEN
        PERFORM public.helpr_task_reopen(t.id, 'helpr_no_show', t.helpr_id, 'not picked up 2 h after the pickup time');
        PERFORM public.helpr_task_give_job_strike(t.helpr_id, 'delivery_no_show', t.id,
          'Did not pick up a Helpr delivery within 2 hours of the pickup time');
        v_noshow := v_noshow + 1;
      END IF;
    EXCEPTION WHEN OTHERS THEN
      PERFORM public.log_cron_defect('helpr_task_sweep', r.id::text, SQLERRM);
    END;
  END LOOP;
  -- NEW (DEC-203): a reminder before a booked Helpr pickup, 24 hours and 1 hour ahead, to the Helpr and to the seller
  -- (a missed pickup costs the Helpr a strike, above). One per run per task: the nearest one due, and a 1-hour one marks
  -- the 24-hour one sent too, so "tomorrow" never comes after "in an hour". The marks belong to one Helpr and one pickup
  -- time (pickup_reminded_for): a re-post, a new Helpr or a moved pickup time starts with none sent. A Helpr who booked
  -- inside the window already knows the time: marked, not sent. The notices are strict, so one that cannot be written
  -- rolls its mark back and the next run retries it. A test task reaches nobody; a test counterpart never notifies a
  -- real member (declutter_notify_strict).
  FOR r IN SELECT x.id FROM public.helpr_tasks x
            WHERE x.status = 'accepted' AND x.helpr_id IS NOT NULL
              AND x.pickup_slot_start > now() AND x.pickup_slot_start <= now() + interval '24 hours'
              AND NOT (x.pickup_reminded_for IS NOT DISTINCT FROM (x.helpr_id::text || '@' || extract(epoch FROM x.pickup_slot_start)::bigint::text)
                       AND 1 = ANY (x.pickup_reminded_hours))
              AND x.is_seed IS NOT TRUE
            ORDER BY x.pickup_slot_start LIMIT 500 LOOP
    BEGIN
      t := public.helpr_task_lock(r.id);
      CONTINUE WHEN t.status <> 'accepted' OR t.helpr_id IS NULL OR t.pickup_slot_start IS NULL OR t.pickup_slot_start <= now()
        OR t.pickup_slot_start > now() + interval '24 hours' OR public.helpr_task_source_held(t.source_kind, t.source_id);
      v_key := t.helpr_id::text || '@' || extract(epoch FROM t.pickup_slot_start)::bigint::text;
      v_h := CASE WHEN t.pickup_slot_start <= now() + interval '1 hour' THEN 1 ELSE 24 END;
      CONTINUE WHEN t.pickup_reminded_for IS NOT DISTINCT FROM v_key AND v_h = ANY (t.pickup_reminded_hours);
      UPDATE public.helpr_tasks
         SET pickup_reminded_for = v_key,
             pickup_reminded_hours = CASE WHEN v_h = 1 THEN ARRAY[1, 24] ELSE ARRAY[24] END
       WHERE id = t.id;
      IF t.accepted_at IS NULL OR t.accepted_at <= t.pickup_slot_start - make_interval(hours => v_h) THEN
        PERFORM public.declutter_notify_strict(t.helpr_id, 'declutter_pickups', 'Pickup coming up',
          format('Pick up "%s" in %s on %s. Take the photo there when you have it.',
                 t.title, t.pickup_area, public.declutter_delivery_when(t.pickup_slot_start)),
          '/declutter?tab=deliver', t.pickup_contact_id);
        PERFORM public.declutter_notify_strict(t.pickup_contact_id, 'declutter_pickups', 'Helpr pickup coming up',
          CASE WHEN t.source_kind = 'shop_delivery'
               THEN format('A Helpr picks up the order on %s. Have it ready.', public.declutter_delivery_when(t.pickup_slot_start))
               ELSE format('A Helpr picks up "%s" on %s. Have it ready.', t.title, public.declutter_delivery_when(t.pickup_slot_start)) END,
          CASE WHEN t.source_kind = 'shop_delivery' THEN '/shops/dashboard?order=' || t.source_id::text ELSE '/declutter?tab=selling' END, t.helpr_id);
        v_reminded := v_reminded + 1;
      END IF;
    EXCEPTION WHEN OTHERS THEN
      PERFORM public.log_cron_defect('helpr_task_sweep', r.id::text, SQLERRM);
    END;
  END LOOP;
  FOR r IN SELECT x.id FROM public.helpr_tasks x
            WHERE x.status = 'delivered' AND x.delivered_at + interval '24 hours' <= now() ORDER BY x.id LIMIT 200 LOOP
    BEGIN
      t := public.helpr_task_lock(r.id);
      IF t.status = 'delivered' AND t.delivered_at + interval '24 hours' <= now()
         AND NOT public.helpr_task_source_held(t.source_kind, t.source_id) THEN
        PERFORM public.helpr_task_source_event(t.id, 'confirmed', 'auto');
        v_auto := v_auto + 1;
      END IF;
    EXCEPTION WHEN OTHERS THEN
      PERFORM public.log_cron_defect('helpr_task_sweep', r.id::text, SQLERRM);
    END;
  END LOOP;
  -- BUY-37: picked up, never marked delivered, nobody has said anything. Nudged 24 hours after the pickup, then weekly.
  -- No money moves and no strike: the money stays held (owner 10-30, "Nobody taps at all: hold the money"). An open
  -- problem means an admin already has it. Test data reaches nobody.
  FOR r IN SELECT x.id FROM public.helpr_tasks x
            WHERE x.status = 'picked_up' AND x.picked_up_at + interval '24 hours' <= now()
              AND x.stuck_stage IS NULL
              AND (x.in_hand_nudged_at IS NULL OR x.in_hand_nudged_at + interval '7 days' <= now())
              AND NOT public.helpr_task_source_held(x.source_kind, x.source_id)
              AND x.is_seed IS NOT TRUE
              AND NOT EXISTS (SELECT 1 FROM public.test_accounts ta WHERE ta.user_id IN (x.customer_id, x.pickup_contact_id, x.helpr_id))
              AND NOT EXISTS (SELECT 1 FROM public.profiles pr WHERE pr.user_id IN (x.customer_id, x.pickup_contact_id, x.helpr_id) AND pr.is_seed)
            ORDER BY x.id LIMIT 200 LOOP
    BEGIN
      t := public.helpr_task_lock(r.id);
      IF t.status = 'picked_up' AND t.picked_up_at + interval '24 hours' <= now()
         AND (t.in_hand_nudged_at IS NULL OR t.in_hand_nudged_at + interval '7 days' <= now())
         AND NOT public.helpr_task_source_held(t.source_kind, t.source_id) THEN
        UPDATE public.helpr_tasks SET in_hand_nudged_at = now() WHERE id = t.id;
        PERFORM public.helpr_task_source_event(t.id, 'still_in_hand', NULL);
        v_in_hand := v_in_hand + 1;
      END IF;
    EXCEPTION WHEN OTHERS THEN
      PERFORM public.log_cron_defect('helpr_task_sweep', r.id::text, SQLERRM);
    END;
  END LOOP;
  -- BUY-36: the clocks on a delivery the Helpr can't finish. A problem freezes them all: an admin decides.
  FOR r IN SELECT x.id FROM public.helpr_tasks x
            WHERE x.status = 'picked_up'
              AND ((x.stuck_stage = 'waiting_fix' AND x.stuck_fix_by <= now())
                OR (x.stuck_stage = 'returned' AND x.return_answer_by <= now())
                OR (x.stuck_stage IN ('returning', 'collecting') AND x.stuck_return_by <= now())
                OR (x.stuck_stage = 'awaiting_choice' AND x.stuck_choice_by <= now()))
              AND NOT public.helpr_task_source_held(x.source_kind, x.source_id)
            ORDER BY x.id LIMIT 200 LOOP
    BEGIN
      t := public.helpr_task_lock(r.id);
      CONTINUE WHEN t.status <> 'picked_up' OR public.helpr_task_source_held(t.source_kind, t.source_id);
      IF t.stuck_stage = 'waiting_fix' AND t.stuck_fix_by <= now() THEN
        -- Not fixed in 24 hours: as a failed retry.
        UPDATE public.helpr_tasks SET stuck_stage = 'returning', stuck_return_by = now() + interval '48 hours', updated_at = now() WHERE id = t.id;
        PERFORM public.declutter_notify(t.helpr_id, 'info', 'Take it back to the seller',
          format('The buyer didn''t fix the delivery of "%s". Take it back to the seller within 48 hours, and you''re paid for the trip.', t.title),
          '/declutter?tab=deliver', t.customer_id);
        PERFORM public.declutter_notify(t.customer_id, 'declutter_pickups', 'The delivery couldn''t be finished',
          format('"%s" goes back to the seller and the sale is cancelled. You get back what you paid, less what the delivery cost, which pays the Helpr for the trip, and less the card cost.', t.title),
          '/declutter?tab=buying', t.helpr_id);
        PERFORM public.declutter_notify(t.pickup_contact_id, 'declutter_sales', 'Your item is coming back',
          format('The Helpr couldn''t leave "%s" and brings it back within 48 hours. Confirm in Selling when you have it.', t.title),
          '/declutter?tab=selling', t.helpr_id);
        v_stuck := v_stuck + 1;
      ELSIF t.stuck_stage = 'returned' AND t.return_answer_by <= now() THEN
        PERFORM public.declutter_delivery_return_finish(t.id);
        v_stuck := v_stuck + 1;
      ELSIF (t.stuck_stage IN ('returning', 'collecting') AND t.stuck_return_by <= now())
         OR (t.stuck_stage = 'awaiting_choice' AND t.stuck_choice_by <= now()) THEN
        -- Nobody finished it: Louisiana Helpr decides, the money held, and no second strike.
        SELECT * INTO v_o FROM public.declutter_orders WHERE id = t.source_id;
        INSERT INTO public.declutter_problems (order_id, reporter_id, reporter_side, reason, note, photo_paths)
        VALUES (t.source_id, t.helpr_id, 'helpr', 'other',
                CASE WHEN t.stuck_stage = 'awaiting_choice' THEN 'The item is back with the seller, and the buyer hasn''t chosen a refund or re-posting in 48 hours.'
                     WHEN t.stuck_stage = 'collecting' THEN 'The buyer was going to collect the item from the Helpr, and 48 hours have passed without it being confirmed.'
                     ELSE 'The Helpr reported they couldn''t finish, and hasn''t brought the item back to the seller in 48 hours.' END,
                '{}');
        PERFORM public.declutter_notify(t.customer_id, 'declutter_pickups', 'Our team is looking at this delivery',
          format('About "%s". The money stays held until our team decides.', t.title), '/declutter?tab=buying', t.helpr_id);
        PERFORM public.declutter_notify(t.pickup_contact_id, 'declutter_sales', 'Our team is looking at this delivery',
          format('About "%s". The money stays held until our team decides.', t.title), '/declutter?tab=selling', t.helpr_id);
        PERFORM public.declutter_notify(t.helpr_id, 'warning', 'Our team is looking at this delivery',
          format('About "%s". Our team decides what happens next.', t.title), '/declutter?tab=deliver', NULL);
        -- A cron has no caller for the gate to read, so test data is skipped here too (20261030150104's rule).
        IF NOT (t.is_seed OR public.is_test_subject(t.customer_id) OR public.is_test_subject(t.pickup_contact_id) OR public.is_test_subject(t.helpr_id)) THEN
          FOR a IN SELECT DISTINCT ur.user_id FROM public.user_roles ur WHERE ur.role = 'admin' LOOP
            PERFORM public.declutter_notify(a.user_id, 'warning', 'Declutter delivery stuck',
              'A delivery a Helpr couldn''t finish has stalled. The money is held until you decide it.', '/admin?view=declutter');
          END LOOP;
        END IF;
        v_stuck := v_stuck + 1;
      END IF;
    EXCEPTION WHEN OTHERS THEN
      PERFORM public.log_cron_defect('helpr_task_sweep', r.id::text, SQLERRM);
    END;
  END LOOP;
  RETURN jsonb_build_object('unfilled', v_unfilled, 'helpr_no_show', v_noshow, 'auto_confirmed', v_auto,
                            'still_in_hand_nudged', v_in_hand, 'seller_report_unanswered', v_no_answer,
                            'stuck_steps', v_stuck, 'handed_over_not_picked_up', v_handed,
                            'pickup_reminders', v_reminded);
END;
$function$;
REVOKE ALL ON FUNCTION public.helpr_task_sweep() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.helpr_task_sweep() TO service_role;

CREATE OR REPLACE FUNCTION public.shop_balance_failed(p_order_id uuid, p_error text, p_buyer boolean)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  o public.shop_orders;
  v_buyer boolean;
BEGIN
  SELECT * INTO o FROM public.shop_orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'order_not_found' USING ERRCODE = 'PT404';
  END IF;
  IF o.payment_plan <> 'deposit_50' OR o.balance_payment_intent_id IS NOT NULL OR o.status <> 'accepted' THEN
    RETURN jsonb_build_object('result', 'nothing_owed', 'order_id', o.id);
  END IF;
  -- 11-07: the 3rd failed try of ANY kind is the buyer's to pay too, so a repeating error never runs out the clock.
  v_buyer := COALESCE(p_buyer, false) OR o.balance_attempts + 1 >= 3;
  UPDATE public.shop_orders
     SET balance_attempts = balance_attempts + 1, balance_last_error = left(COALESCE(p_error, ''), 300),
         balance_failed_at = CASE WHEN v_buyer THEN COALESCE(balance_failed_at, now()) ELSE balance_failed_at END
   WHERE id = o.id;
  IF v_buyer AND o.balance_failed_at IS NULL THEN
    PERFORM public.declutter_notify(o.buyer_id, 'warning', 'Pay the rest of your order',
      format('We could not charge the rest of your custom order ($%s) automatically. Pay it from your order by %s, or the order is cancelled as a late cancel: the deposit is not refunded.',
             to_char(o.balance_cents / 100.0, 'FM999990.00'), to_char(o.ready_date + 7, 'FMMonth FMDD')),
      '/shops/orders?order=' || o.id::text, o.seller_id);
    PERFORM public.declutter_notify(o.seller_id, 'info', 'Waiting on the rest of a payment',
      format('The rest of the custom order for %s did not go through automatically. We asked them to pay it. Hand it over only once it is paid.',
             to_char(o.ready_date, 'FMMonth FMDD')),
      '/shops/dashboard?order=' || o.id::text, o.buyer_id);
  END IF;
  RETURN jsonb_build_object('result', CASE WHEN v_buyer THEN 'buyer_pays' ELSE 'will_retry' END, 'order_id', o.id);
END;
$fn$;
REVOKE ALL ON FUNCTION public.shop_balance_failed(uuid, text, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.shop_balance_failed(uuid, text, boolean) TO service_role;

CREATE OR REPLACE FUNCTION public.shop_balance_lapse_sweep()
RETURNS TABLE (order_id uuid, buyer_id uuid, seller_id uuid, payment_intent_id text, owed_cents integer)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  r record;
  o public.shop_orders;
  v_owed integer;
BEGIN
  FOR r IN
    SELECT x.id FROM public.shop_orders x
     WHERE x.payment_plan = 'deposit_50' AND x.status = 'accepted' AND x.captured_at IS NOT NULL
       AND x.balance_payment_intent_id IS NULL
       AND now() >= ((x.ready_date + 8)::timestamp AT TIME ZONE 'America/Chicago')
     ORDER BY x.ready_date, x.id LIMIT 200
  LOOP
    BEGIN
      SELECT * INTO o FROM public.shop_orders WHERE id = r.id FOR UPDATE;
      -- Re-read under the lock: paid or closed in the meantime -> skipped.
      CONTINUE WHEN o.status <> 'accepted' OR o.balance_payment_intent_id IS NOT NULL;
      UPDATE public.shop_orders SET status = 'cancelled', close_reason = 'buyer_cancelled_late', closed_at = now(),
                                    balance_lapsed_at = now()
       WHERE id = o.id AND status = 'accepted';
      v_owed := public.shop_owe_shop(o.id);
      PERFORM public.shop_give_strike(o.buyer_id, 'buyer', 'buyer_cancelled_late', o.id);
      PERFORM public.declutter_notify(o.buyer_id, 'warning', 'Custom order cancelled',
        format('The rest of your custom order for %s was not paid within 7 days of the ready date, so the order is cancelled as a late cancel. The deposit is not refunded, except its sales tax%s.',
               to_char(o.ready_date, 'FMMonth FMDD'),
               CASE WHEN o.fulfillment = 'shop_delivers' AND o.delivery_cents > 0 THEN ' and its share of the delivery price' ELSE '' END),
        '/shops/orders?order=' || o.id::text, o.seller_id);
      PERFORM public.declutter_notify(o.seller_id, 'payment', 'Custom order cancelled',
        format('The buyer did not pay the rest of the custom order for %s, so it is cancelled. You are paid for the deposit ($%s). Do not hand it over.',
               to_char(o.ready_date, 'FMMonth FMDD'), to_char(v_owed / 100.0, 'FM999999990.00')),
        '/shops/dashboard?order=' || o.id::text, o.buyer_id);
      order_id := o.id; buyer_id := o.buyer_id; seller_id := o.seller_id;
      payment_intent_id := o.stripe_payment_intent_id; owed_cents := v_owed;
      RETURN NEXT;
    EXCEPTION WHEN OTHERS THEN
      -- One bad order never stops the rest; logged and retried next run.
      PERFORM public.log_cron_defect('shop_balance_lapse_sweep', r.id::text, SQLERRM);
    END;
  END LOOP;
END;
$fn$;
REVOKE ALL ON FUNCTION public.shop_balance_lapse_sweep() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.shop_balance_lapse_sweep() TO service_role;

CREATE OR REPLACE FUNCTION public.shop_balance_paid(p_order_id uuid, p_payment_intent_id text, p_card_fee_cents integer,
  p_amount_cents integer)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  o public.shop_orders;
BEGIN
  IF p_payment_intent_id IS NULL OR p_payment_intent_id !~ '^pi_' OR p_amount_cents IS NULL OR p_amount_cents <= 0 THEN
    RAISE EXCEPTION 'invalid_payment' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO o FROM public.shop_orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'order_not_found' USING ERRCODE = 'PT404';
  END IF;
  IF o.balance_payment_intent_id = p_payment_intent_id THEN
    RETURN jsonb_build_object('result', 'already_paid', 'order_id', o.id);
  END IF;
  IF o.payment_plan <> 'deposit_50' OR o.balance_payment_intent_id IS NOT NULL OR o.status <> 'accepted' THEN
    RETURN jsonb_build_object('result', 'refund', 'order_id', o.id,
      'reason', CASE WHEN o.balance_payment_intent_id IS NOT NULL THEN 'paid_twice' ELSE 'order_not_open' END);
  END IF;
  -- 11-07: only exactly the rest owed is the rest; any other amount is given back, never recorded.
  IF p_amount_cents IS DISTINCT FROM o.balance_cents THEN
    RETURN jsonb_build_object('result', 'refund', 'order_id', o.id, 'reason', 'amount_differs');
  END IF;
  UPDATE public.shop_orders
     SET balance_payment_intent_id = p_payment_intent_id, balance_captured_at = now(),
         balance_card_fee_cents = CASE WHEN p_card_fee_cents >= 0 THEN p_card_fee_cents END,
         balance_failed_at = NULL, balance_last_error = NULL
   WHERE id = o.id;
  PERFORM public.declutter_notify(o.buyer_id, 'payment', 'Order paid in full',
    format('The rest of your custom order ($%s) is paid. The shop can hand it over now.', to_char(o.balance_cents / 100.0, 'FM999990.00')),
    '/shops/orders?order=' || o.id::text, o.seller_id);
  PERFORM public.declutter_notify(o.seller_id, 'payment', 'Custom order paid in full',
    format('The rest of the custom order for %s is paid. You can hand it over.', to_char(o.ready_date, 'FMMonth FMDD')),
    '/shops/dashboard?order=' || o.id::text, o.buyer_id);
  RETURN jsonb_build_object('result', 'paid', 'order_id', o.id);
END;
$fn$;
REVOKE ALL ON FUNCTION public.shop_balance_paid(uuid, text, integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.shop_balance_paid(uuid, text, integer, integer) TO service_role;

CREATE OR REPLACE FUNCTION public.shop_complete_handover(p_order_id uuid, p_how text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  o public.shop_orders;
  v_debt integer;
  v_payout uuid;
  v_send integer;
  v_setup_fee integer := 0;
  v_fee_later integer := 0;
  -- NEW (SHO-251): the order's Helpr task, when a Helpr delivers it.
  v_task public.helpr_tasks;
  -- NEW (SHO-450/SHO-452): an admin finished an order whose problem report was open.
  v_reported boolean := false;
BEGIN
  -- Never 'shop': the shop cannot complete its own order (owner 2026-10-18 ~21:00Z).
  IF p_how IS NULL OR p_how NOT IN ('buyer', 'auto', 'admin') THEN
    RAISE EXCEPTION 'invalid_method' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO o FROM public.shop_orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'order_not_found' USING ERRCODE = 'P0002';
  END IF;
  IF o.status = 'handed_over' THEN
    RETURN jsonb_build_object('result', 'already_handed_over', 'order_id', o.id);
  END IF;
  IF o.status <> 'accepted' OR o.captured_at IS NULL THEN
    RAISE EXCEPTION 'order_not_charged_yet' USING ERRCODE = '55000',
      HINT = 'This order is not charged yet, so it cannot be handed over.';
  END IF;
  -- CHANGED (digital, owner 11-08): a download is final 72 hours after its charge (the sweep, 'auto'), or by an admin.
  -- The buyer's "I got it" and the shop's taps do not apply to a file.
  IF o.is_digital AND p_how = 'buyer' THEN
    RAISE EXCEPTION 'digital_no_pickup' USING ERRCODE = '55000', HINT = 'A download has no pickup to confirm.';
  END IF;
  IF o.is_digital AND p_how = 'auto' AND o.captured_at + interval '72 hours' > now() THEN
    RAISE EXCEPTION 'too_soon' USING ERRCODE = '55000', HINT = 'A download is paid out 72 hours after the sale.';
  END IF;
  IF p_how <> 'admin' AND EXISTS (SELECT 1 FROM public.shop_handovers h WHERE h.order_id = o.id AND h.problem_at IS NOT NULL) THEN
    RAISE EXCEPTION 'problem_open' USING ERRCODE = '55000',
      HINT = 'A problem was reported on this order. Our team decides before anyone is paid.';
  END IF;
  -- NEW (SHO-251, 20261203155644): a Helpr delivery closes its task with the order, Declutter's block from
  -- declutter_complete_handover (20261120184430) as it is: a Helpr who picked it up or dropped it off is confirmed and
  -- paid (helpr_task_confirm writes the one helpr_task_payouts row); an admin decision on a delivery nobody made
  -- cancels the task and gives the delivery price back; anything else is refused, never a paid order with a Helpr
  -- still on the way.
  IF o.fulfillment = 'helpr_delivers' AND o.helpr_unfilled_at IS NULL THEN
    SELECT * INTO v_task FROM public.helpr_tasks
     WHERE source_kind = 'shop_delivery' AND source_id = o.id FOR UPDATE;
    IF v_task.status IN ('picked_up', 'delivered') THEN
      -- NEW (SHO-251 review): the clock finishes a Helpr delivery only 24 hours after the drop-off, the buyer's
      -- promised window to report a problem (helpr_task_sweep's own rule). Not dropped off yet: the money stays held
      -- (BUY-37, "Nobody taps at all: hold the money"). shop_handover_sweep no longer calls here for a Helpr delivery
      -- (below), so this is the backstop for any other 'auto' caller.
      IF p_how = 'auto' AND v_task.status = 'picked_up' THEN
        RAISE EXCEPTION 'delivery_not_done' USING ERRCODE = '55000',
          HINT = 'The Helpr has not dropped the order off yet.';
      END IF;
      IF p_how = 'auto' AND (v_task.delivered_at IS NULL OR v_task.delivered_at + interval '24 hours' > now()) THEN
        RAISE EXCEPTION 'too_soon' USING ERRCODE = '55000',
          HINT = 'A Helpr delivery is final 24 hours after the drop-off.';
      END IF;
      PERFORM public.helpr_task_confirm(v_task.id,
        CASE p_how WHEN 'buyer' THEN 'customer' WHEN 'admin' THEN 'admin' ELSE 'auto' END, NULL);
    -- BUY-36: or the buyer collected it from a Helpr who couldn't finish (helpr_task_customer_confirm failed the task,
    -- unpaid, and gave the delivery price back); or an admin's decision that failed the task itself.
    ELSIF v_task.status = 'confirmed' OR (p_how = 'admin' AND v_task.status = 'failed')
          OR (v_task.status = 'failed' AND v_task.stuck_stage = 'collecting') THEN
      NULL;
    ELSIF p_how = 'admin' AND (v_task.id IS NULL OR v_task.status IN ('open', 'accepted')) THEN
      IF v_task.id IS NOT NULL THEN
        PERFORM public.helpr_task_close(v_task.id, 'cancelled', 'The order was decided without a delivery');
      END IF;
      IF public.shop_delivery_reserved_cents(o.id) = 0 THEN
        PERFORM public.shop_delivery_refund(o.id, 'delivery_not_done');
        PERFORM public.declutter_notify(o.buyer_id, 'payment', 'Delivery money coming back',
          format('No Helpr delivered your order, so the $%s you paid for delivery is coming back to your card.',
                 to_char(o.delivery_cents / 100.0, 'FM999990.00')),
          '/shops/orders?order=' || o.id::text, o.seller_id);
      END IF;
    ELSE
      RAISE EXCEPTION 'delivery_not_done' USING ERRCODE = '55000',
        HINT = 'The Helpr has not picked the order up yet.';
    END IF;
  END IF;
  INSERT INTO public.shop_handovers (order_id) VALUES (o.id) ON CONFLICT (order_id) DO NOTHING;
  UPDATE public.shop_handovers SET confirmed_at = now(), confirmed_how = p_how WHERE order_id = o.id AND confirmed_at IS NULL;
  UPDATE public.shop_orders
     SET status = 'handed_over', close_reason = 'handed_over', handed_over_at = now(), closed_at = now()
   WHERE id = o.id AND status = 'accepted';
  -- Delivery (20261106180902, 20261106194913): the shop is paid its items, and its own delivery fee only when IT
  -- delivered (shop_delivers); a Helpr's pay comes from helpr_task_payouts. shop_payouts.items_cents carries what
  -- the shop is owed, so shop_payouts_amount (amount = items - debt) is unchanged.
  -- The seller's card-fee debt (Declutter and Shops share one ledger) comes out first.
  v_debt := public.declutter_consume_fee_debt(o.seller_id, 'shop_order_' || o.id::text, (o.items_cents + CASE WHEN o.fulfillment = 'shop_delivers' THEN o.delivery_cents ELSE 0 END));
  INSERT INTO public.shop_payouts (order_id, items_cents, debt_cents, amount_cents, status, next_attempt_at)
  VALUES (o.id, (o.items_cents + CASE WHEN o.fulfillment = 'shop_delivers' THEN o.delivery_cents ELSE 0 END), v_debt, (o.items_cents + CASE WHEN o.fulfillment = 'shop_delivers' THEN o.delivery_cents ELSE 0 END) - v_debt,
          CASE WHEN (o.items_cents + CASE WHEN o.fulfillment = 'shop_delivers' THEN o.delivery_cents ELSE 0 END) - v_debt = 0 THEN 'nothing_due' ELSE 'pending' END,
          now())
  ON CONFLICT (order_id) DO NOTHING
  RETURNING id INTO v_payout;
  -- The clock finishing an order is not a pickup anybody saw: say so (money review of 201265b4c).
  -- S011 (Shops audit 11-12): the amount the payout will really send. The one-time setup fee comes out of the first
  -- payout (shop_payout_take_setup_fee: same amount and same "never under $1" skip).
  v_send := (o.items_cents + CASE WHEN o.fulfillment = 'shop_delivers' THEN o.delivery_cents ELSE 0 END) - v_debt;
  IF v_send > 0 THEN
    v_setup_fee := COALESCE(public.declutter_setup_fee_from_payout_cents(o.seller_id), 0);
    IF v_setup_fee <= 0 OR v_send - v_setup_fee < 100
       OR EXISTS (SELECT 1 FROM public.profiles pr WHERE pr.user_id = o.seller_id AND pr.onboarding_fee_paid IS TRUE) THEN
      v_setup_fee := 0;
    END IF;
    -- NEW (S011 money note, 20261112093000): another unsent payout of this account (a shop order, a Declutter sale or a
    -- Helpr task) may be sent first and take the fee, so this notice does not subtract it; it says which payout pays it.
    IF v_setup_fee > 0 AND public.setup_fee_other_payout_first(o.seller_id, v_payout, v_setup_fee) THEN
      v_fee_later := v_setup_fee;
      v_setup_fee := 0;
    END IF;
  END IF;
  PERFORM public.declutter_notify(o.seller_id, 'payment', CASE WHEN o.is_digital THEN 'Download sale final' WHEN p_how = 'buyer' AND public.shop_order_is_service(o.id) THEN 'Order done' WHEN p_how = 'buyer' THEN 'Order picked up' ELSE 'Order finished' END,
    CASE
      WHEN v_send = 0 THEN
        format('This order paid off the $%s card cost you owed, so there is nothing to send.', to_char(v_debt / 100.0, 'FM999990.00'))
      -- CHANGED (SHO-071): "on its way" only when Stripe has turned payouts on for the account. An account that was
      -- started and never finished, or that Stripe refused, has an id but cannot be paid (declutter-money defers it),
      -- so it reads the setup words too.
      WHEN NOT EXISTS (SELECT 1 FROM public.profiles pr WHERE pr.user_id = o.seller_id AND pr.stripe_payouts_enabled IS TRUE) THEN
        format('Set up payouts in You › Money to get your $%s. We send it as soon as you do.', to_char((v_send - v_setup_fee) / 100.0, 'FM999990.00'))
          || public.setup_fee_later_words(v_fee_later)
      -- CHANGED (owner 2026-11-20): no ID check for Shops, so a shop's payout never waits on it and the
      -- "Verify your ID in Settings" branch is gone.
      -- CHANGED (SHO-286): owed, not "on its way": nothing is sent yet (holds and the money job's turn may still
      -- apply); "Payment sent" says when it really goes out.
      ELSE format('$%s is owed to you%s. We send it to your payout account shortly.', to_char((v_send - v_setup_fee) / 100.0, 'FM999990.00'),
        CASE
          WHEN v_debt > 0 AND v_setup_fee > 0 THEN format(' ($%s card cost you owed and the one-time $%s setup fee were taken out)',
                                                           to_char(v_debt / 100.0, 'FM999990.00'), to_char(v_setup_fee / 100.0, 'FM999990.00'))
          WHEN v_debt > 0 THEN format(' ($%s card cost you owed was taken out)', to_char(v_debt / 100.0, 'FM999990.00'))
          WHEN v_setup_fee > 0 THEN format(' (the one-time $%s setup fee was taken out)', to_char(v_setup_fee / 100.0, 'FM999990.00'))
          ELSE ''
        END) || public.setup_fee_later_words(v_fee_later)
    END,
    -- CHANGED (SHO-071): the setup words open the payout screen (the Shop tab has no payout setting of its own).
    CASE WHEN v_send > 0 AND NOT EXISTS (SELECT 1 FROM public.profiles pr WHERE pr.user_id = o.seller_id AND pr.stripe_payouts_enabled IS TRUE)
         THEN '/profile?tab=payment' ELSE '/shops/dashboard?order=' || o.id::text END, o.buyer_id);
  -- CHANGED (digital): the buyer already has the download (told at the charge); nothing more to say.
  IF o.is_digital THEN
    RETURN jsonb_build_object('result', 'handed_over', 'order_id', o.id, 'payout_id', v_payout, 'by', p_how);
  END IF;
  -- NEW (SHO-450/SHO-452): an admin who decides an open problem for the shop says so to the buyer: their report was
  -- looked at, which order, and where to go if something is still wrong (the admin's own note stays in the audit log).
  v_reported := p_how = 'admin' AND EXISTS (SELECT 1 FROM public.shop_handovers h WHERE h.order_id = o.id AND h.problem_at IS NOT NULL);
  PERFORM public.declutter_notify(o.buyer_id, 'payment', CASE WHEN p_how = 'buyer' THEN 'Enjoy your order' WHEN v_reported THEN 'We looked into your report' ELSE 'Order finished' END,
    CASE p_how
      -- S017 (Shops audit 11-12): a service is done, a delivery delivered; a Helpr delivery confirms 24 h after delivered_at.
      WHEN 'buyer' THEN CASE
        WHEN public.shop_order_is_service(o.id) THEN 'The work is done and the order is final. Thank you for buying local.'
        WHEN o.fulfillment IN ('shop_delivers', 'helpr_delivers') THEN 'The delivery is done and the order is final. Thank you for buying local.'
        ELSE 'The pickup is done and the order is final. Thank you for buying local.' END
      -- H5: the clock only runs after the shop said it was handed over (or left out with a photo).
      WHEN 'auto' THEN CASE
        WHEN public.shop_order_is_service(o.id) THEN 'Nobody reported a problem in the 48 hours after the shop marked the work done, so the order is final and the shop is paid.'
        WHEN o.fulfillment = 'helpr_delivers' AND o.helpr_unfilled_at IS NULL THEN 'Nobody reported a problem in the 24 hours after your Helpr delivered the order, so the order is final and the shop is paid.'
        WHEN o.fulfillment = 'shop_delivers' THEN 'Nobody reported a problem in the 48 hours after the shop said your order was delivered, so the order is final and the shop is paid.'
        -- CHANGED (SHO-280): a left-out order's clock runs from the shop's ready photo (shop_handover_sweep), not a tap.
        WHEN o.handover_mode = 'porch' THEN 'Nobody reported a problem in the 48 hours after the shop''s ready photo, so the order is final and the shop is paid.'
        ELSE 'Nobody reported a problem in the 48 hours after the shop said your order was handed over, so the order is final and the shop is paid.' END
      -- CHANGED (SHO-450/SHO-452): with a report open, the buyer reads that it was looked into, for which order.
      ELSE CASE WHEN v_reported
        THEN format('We looked into the problem reported on your %s order from "%s" and paid the shop. If something is still wrong, contact Louisiana Helpr support.',
                    to_char(o.ready_date, 'Dy, Mon FMDD'),
                    COALESCE((SELECT sh.name FROM public.shops sh WHERE sh.id = o.shop_id), 'the shop'))
        ELSE 'Louisiana Helpr finished this order, and the shop is paid.' END
    END,
    '/shops/orders?order=' || o.id::text, o.seller_id);
  RETURN jsonb_build_object('result', 'handed_over', 'order_id', o.id, 'payout_id', v_payout, 'by', p_how);
END;
$function$;
REVOKE ALL ON FUNCTION public.shop_complete_handover(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.shop_complete_handover(uuid, text) TO service_role;

CREATE OR REPLACE FUNCTION public.shop_delivery_on_task_event(p_order_id uuid, p_task uuid, p_event text, p_by text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  o public.shop_orders;
  t public.helpr_tasks;
  v_when text;
BEGIN
  SELECT * INTO o FROM public.shop_orders WHERE id = p_order_id;
  SELECT * INTO t FROM public.helpr_tasks WHERE id = p_task;
  v_when := to_char(t.pickup_slot_start AT TIME ZONE 'America/Chicago', 'Dy Mon FMDD at FMHH12:MI AM');
  IF p_event = 'accepted' THEN
    PERFORM public.declutter_notify(o.buyer_id, 'payment', 'A Helpr took your delivery',
      format('A Helpr picks up your order from the shop %s. They leave it at your door with a photo.', v_when),
      '/shops/orders?order=' || o.id::text, t.helpr_id);
    PERFORM public.declutter_notify(o.seller_id, 'payment', 'Helpr pickup booked',
      format('A Helpr picks up the order %s. Have it ready.', v_when), '/shops/dashboard?order=' || o.id::text, t.helpr_id);
  ELSIF p_event = 'released' THEN
    PERFORM public.declutter_notify(o.buyer_id, 'info', 'Finding another Helpr',
      'Your Helpr can''t make it. Your delivery is back up for another Helpr.', '/shops/orders?order=' || o.id::text, NULL);
    PERFORM public.declutter_notify(o.seller_id, 'info', 'Pickup time cancelled',
      'The Helpr can''t make it. You''ll be told the new pickup time.', '/shops/dashboard?order=' || o.id::text, NULL);
  ELSIF p_event = 'picked_up' THEN
    PERFORM public.declutter_notify(o.buyer_id, 'payment', 'Your order is on its way',
      'The Helpr picked up your order. They leave it at your door with a photo; tap "I got it" when you have it.',
      '/shops/orders?order=' || o.id::text, t.helpr_id);
    PERFORM public.declutter_notify(o.seller_id, 'payment', 'Picked up',
      'The Helpr picked up the order. You''re paid when the buyer has it.', '/shops/dashboard?order=' || o.id::text, t.helpr_id);
  ELSIF p_event = 'delivered' THEN
    PERFORM public.declutter_notify(o.buyer_id, 'payment', 'Delivered',
      'The Helpr left your order at the drop-off address. Tap "I got it", or report a problem within 24 hours.',
      '/shops/orders?order=' || o.id::text, t.helpr_id);
  ELSIF p_event = 'confirmed' THEN
    -- The drop-off IS the handover: the shop is paid its items (and the Helpr, by helpr_task_confirm).
    RETURN public.shop_complete_handover(o.id,
      CASE p_by WHEN 'customer' THEN 'buyer' WHEN 'code' THEN 'buyer' WHEN 'admin' THEN 'admin' ELSE 'auto' END);
  ELSIF p_event = 'unfilled' THEN
    -- No Helpr in time (Declutter's row 40): the delivery price goes back in full, and the order becomes a pickup at
    -- the shop (shop_delivery_refunds, reason no_helpr; a later refund of the order leaves it out: reserved).
    IF o.status = 'accepted' AND o.helpr_unfilled_at IS NULL THEN
      PERFORM public.shop_delivery_refund(o.id, 'no_helpr');
      UPDATE public.shop_orders SET helpr_unfilled_at = now() WHERE id = o.id;
      PERFORM public.declutter_notify(o.buyer_id, 'payment', 'No Helpr took your delivery',
        format('No Helpr took the delivery of your order. The $%s you paid for delivery is coming back to your card. Pick it up at the shop instead.',
               to_char(o.delivery_cents / 100.0, 'FM999990.00')),
        '/shops/orders?order=' || o.id::text, o.seller_id);
      PERFORM public.declutter_notify(o.seller_id, 'payment', 'The buyer will pick it up',
        'No Helpr took the delivery of this order. The buyer picks it up at the shop instead.', '/shops/dashboard?order=' || o.id::text, o.buyer_id);
    END IF;
    RETURN jsonb_build_object('result', 'unfilled');
  ELSIF p_event = 'pickup_no_show' THEN
    -- The Helpr says the shop was not there: a problem on the handover holds the money for an admin.
    INSERT INTO public.shop_handovers (order_id, problem_at, problem_note, is_seed)
    VALUES (o.id, now(), left(format('The Helpr says the shop wasn''t there for the pickup at %s (%s m from the pickup address).',
                                     v_when, COALESCE(NULLIF(split_part(p_by, '|', 1), ''), '?')), 500), o.is_seed)
    ON CONFLICT (order_id) DO UPDATE SET problem_at = COALESCE(public.shop_handovers.problem_at, EXCLUDED.problem_at),
                                         problem_note = COALESCE(public.shop_handovers.problem_note, EXCLUDED.problem_note);
    PERFORM public.declutter_notify(o.seller_id, 'info', 'The Helpr couldn''t pick up',
      'The Helpr says you weren''t there to hand over the order. Louisiana Helpr will look at it and decide; the money waits until then.',
      '/shops/dashboard?order=' || o.id::text, t.helpr_id);
    PERFORM public.declutter_notify(o.buyer_id, 'info', 'Your delivery is on hold',
      'The Helpr couldn''t pick up your order from the shop. Louisiana Helpr will look at it and decide; you''ll be told.',
      '/shops/orders?order=' || o.id::text, t.helpr_id);
    RETURN jsonb_build_object('result', 'reported');
  END IF;
  RETURN jsonb_build_object('result', p_event);
END;
$fn$;
REVOKE ALL ON FUNCTION public.shop_delivery_on_task_event(uuid, uuid, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.shop_delivery_on_task_event(uuid, uuid, text, text) TO service_role;

CREATE OR REPLACE FUNCTION public.shop_digital_mark_paid(p_session_id text, p_payment_intent_id text,
  p_amount_total integer, p_tax_cents integer, p_livemode boolean, p_billing_matches boolean)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  o public.shop_orders;
  v_fee_charged boolean;
  v_won boolean;
BEGIN
  IF p_payment_intent_id IS NULL OR p_payment_intent_id !~ '^pi_' THEN
    RAISE EXCEPTION 'invalid_payment' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO o FROM public.shop_orders WHERE stripe_checkout_session_id = p_session_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('result', 'cancel_hold', 'reason', 'order_missing');
  END IF;
  IF NOT o.is_digital THEN
    RAISE EXCEPTION 'not_digital' USING ERRCODE = '22023';
  END IF;
  IF o.status IN ('accepted', 'handed_over', 'refunded', 'partially_refunded') AND o.stripe_payment_intent_id = p_payment_intent_id THEN
    RETURN jsonb_build_object('result', 'already_accepted', 'order_id', o.id, 'captured', o.captured_at IS NOT NULL,
                              'capture_attempts', o.capture_attempts);
  END IF;
  IF o.status <> 'awaiting_hold' THEN
    IF o.stripe_payment_intent_id IS NULL AND o.status IN ('declined', 'expired', 'cancelled', 'superseded') THEN
      UPDATE public.shop_orders SET stripe_payment_intent_id = p_payment_intent_id, payment_livemode = p_livemode
       WHERE id = o.id;
      PERFORM public.declutter_notify(o.buyer_id, 'info', 'Order already closed',
        'This order had already closed when your payment went through, so nothing was charged and the hold on your card is released.',
        '/shops/orders?order=' || o.id::text, o.seller_id);
    END IF;
    RETURN jsonb_build_object('result', 'cancel_hold', 'reason', 'order_closed', 'order_id', o.id);
  END IF;
  -- Review 11-08: the tax was figured at the billing address the buyer typed in the app; the card that paid must
  -- carry that address (stripe-webhook compares the page's billing state and ZIP with the ones the tax used). If not,
  -- nothing is charged: the hold goes back and the buyer buys again, so the address that pays is the one taxed.
  IF p_billing_matches IS NOT TRUE THEN
    UPDATE public.shop_orders SET status = 'expired', close_reason = 'amount_mismatch', closed_at = now(),
                                  stripe_payment_intent_id = p_payment_intent_id, payment_livemode = p_livemode
     WHERE id = o.id;
    PERFORM public.declutter_notify(o.buyer_id, 'info', 'Please buy again',
      'The card''s billing address was not the address you typed for the sales tax, so nothing was charged and the hold on your card is released. Buy again and type the card''s billing address.',
      '/shops/' || o.shop_id::text, o.seller_id);
    RETURN jsonb_build_object('result', 'cancel_hold', 'reason', 'billing_address_mismatch', 'order_id', o.id);
  END IF;
  -- The page carries items + fee + tax (+ the frozen setup fee). No delivery on a download.
  v_fee_charged := o.setup_fee_cents > 0 AND p_tax_cents IS NOT NULL
    AND p_amount_total + o.gift_cents IS NOT DISTINCT FROM o.items_cents + o.premium_cents + p_tax_cents + o.setup_fee_cents;
  -- Q2105 step 2: the gift was sized on the tax shop-checkout worked out and wrote (tax_cents); a page that
  -- names any other tax does not add up.
  IF (o.gift_cents > 0 AND p_tax_cents IS DISTINCT FROM o.tax_cents)
     OR p_tax_cents IS NULL OR p_tax_cents < 0 OR o.delivery_cents <> 0
     OR (NOT v_fee_charged AND p_amount_total + o.gift_cents IS DISTINCT FROM o.items_cents + o.premium_cents + p_tax_cents) THEN
    UPDATE public.shop_orders SET status = 'expired', close_reason = 'amount_mismatch', closed_at = now(),
                                  stripe_payment_intent_id = p_payment_intent_id, payment_livemode = p_livemode
     WHERE id = o.id;
    PERFORM public.declutter_notify(o.buyer_id, 'info', 'Order could not go through',
      'Something did not add up with the payment for this download, so nothing was charged and the hold on your card is released. Please try again.',
      '/shops/orders?order=' || o.id::text, o.seller_id);
    RETURN jsonb_build_object('result', 'cancel_hold', 'reason', 'amount_mismatch', 'order_id', o.id);
  END IF;
  -- H4-fee: the one-winner claim, exactly as shop_mark_order_held.
  IF v_fee_charged THEN
    UPDATE public.profiles
       SET onboarding_fee_paid = true, onboarding_fee_charged_at = now()
     WHERE user_id = o.buyer_id AND onboarding_fee_paid IS NOT TRUE
    RETURNING onboarding_fee_paid INTO v_won;
    IF v_won IS NOT TRUE THEN
      UPDATE public.shop_orders SET status = 'expired', close_reason = 'amount_mismatch', closed_at = now(),
                                    setup_fee_state = 'paid_elsewhere',
                                    stripe_payment_intent_id = p_payment_intent_id, payment_livemode = p_livemode
       WHERE id = o.id;
      PERFORM public.declutter_notify(o.buyer_id, 'info', 'Please buy again',
        'You already paid the one-time account setup fee, so this page should not have included it. Nothing was charged and the hold on your card is released. Buy again and the fee will not be on it.',
        '/shops/' || o.shop_id::text, o.seller_id);
      RETURN jsonb_build_object('result', 'cancel_hold', 'reason', 'setup_fee_paid_elsewhere', 'order_id', o.id);
    END IF;
  END IF;
  -- Held and accepted in one step (shop_orders_accept_window wants held_at and accept_by together).
  UPDATE public.shop_orders
     SET status = 'accepted', stripe_payment_intent_id = p_payment_intent_id, payment_livemode = p_livemode,
         tax_cents = p_tax_cents,
         total_cents = p_amount_total + o.gift_cents - CASE WHEN v_fee_charged THEN o.setup_fee_cents ELSE 0 END,
         setup_fee_state = CASE WHEN v_fee_charged THEN 'claimed' WHEN o.setup_fee_cents > 0 THEN 'not_charged' ELSE NULL END,
         held_at = now(), accept_by = now(), accepted_at = now()
   WHERE id = o.id;
  RETURN jsonb_build_object('result', 'accepted', 'order_id', o.id, 'captured', false, 'capture_attempts', 0);
END;
$fn$;
REVOKE ALL ON FUNCTION public.shop_digital_mark_paid(text, text, integer, integer, boolean, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.shop_digital_mark_paid(text, text, integer, integer, boolean, boolean) TO service_role;

CREATE OR REPLACE FUNCTION public.shop_handover_sweep()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  r record;
  a record;
  v_auto integer := 0;
  v_nudged integer := 0;
  v_to_admin integer := 0;
  v_test boolean;
BEGIN
  -- (a) The shop said it is done and the buyer said nothing for 48 hours: the shop is paid. In person: the
  -- "Handed over" tap. Left out: the ready photo, counted from the later of the photo and the ready date's start.
  -- CHANGED (digital, owner 11-08): a download paid 72 hours ago with no problem reported is final and its shop is
  -- paid; a shop's "handed over" tap never shortens those 72 hours. A download has no handover row until it is
  -- finished, so the join is a LEFT JOIN (a made order still needs the shop's tap, which needs the row).
  FOR r IN
    SELECT o.id FROM public.shop_orders o
      LEFT JOIN public.shop_handovers h ON h.order_id = o.id
     WHERE o.status = 'accepted' AND o.captured_at IS NOT NULL
       AND h.problem_at IS NULL AND h.confirmed_at IS NULL
       AND ((NOT o.is_digital
             AND ((o.handover_mode = 'in_person' AND h.shop_confirmed_at IS NOT NULL
             AND h.shop_confirmed_at + interval '48 hours' <= now())
         OR (o.handover_mode = 'porch' AND h.ready_photo_path IS NOT NULL
             AND greatest(h.ready_at, (o.ready_date::timestamp AT TIME ZONE 'America/Chicago')) + interval '48 hours' <= now())))
         OR (o.is_digital AND o.captured_at + interval '72 hours' <= now()))
       -- NEW (SHO-251 review, 20261203155644): a Helpr delivery is finished by helpr_task_sweep alone, 24 hours after
       -- the Helpr's drop-off, the way declutter_handover_sweep leaves delivery orders out. The shop's ready photo is
       -- not the buyer having it.
       AND NOT (o.fulfillment = 'helpr_delivers' AND o.helpr_unfilled_at IS NULL)
     ORDER BY o.ready_date, o.id LIMIT 200
  LOOP
    BEGIN
      -- shop_complete_handover re-reads the row under its lock and refuses an open problem.
      IF (public.shop_complete_handover(r.id, 'auto') ->> 'result') = 'handed_over' THEN
        v_auto := v_auto + 1;
      END IF;
    EXCEPTION WHEN OTHERS THEN
      -- One bad order never stops the rest; it is logged and retried next run.
      PERFORM public.log_cron_defect('shop_handover_sweep', r.id::text, SQLERRM);
    END;
  END LOOP;
  -- (b) Nobody has said anything 24 hours after the ready date: the money stays held. Both sides are nudged, then
  -- weekly; at 60 days every admin is told once. No money moves here.
  FOR r IN
    SELECT o.id, o.buyer_id, o.seller_id, o.handover_mode, o.ready_date, o.is_seed, o.fulfillment,
           -- CHANGED (SHO-264): a service is "Mark complete" / "It's done", never "Handed over" / "I got it".
           public.shop_order_is_service(o.id) AS is_service,
           h.held_nudged_at, h.held_admin_at,
           ((o.ready_date + 1)::timestamp AT TIME ZONE 'America/Chicago') AS held_from
      FROM public.shop_orders o
      LEFT JOIN public.shop_handovers h ON h.order_id = o.id
     WHERE o.status = 'accepted' AND o.captured_at IS NOT NULL
       AND h.problem_at IS NULL AND h.confirmed_at IS NULL
       AND ((o.handover_mode = 'in_person' AND h.shop_confirmed_at IS NULL)
         OR (o.handover_mode = 'porch' AND h.ready_photo_path IS NULL))
       -- CHANGED (digital): nobody hands a download over, so nobody is nudged about it.
       AND NOT o.is_digital
       -- CHANGED (SHO-264): a Helpr delivery is the Helpr sweep's (helpr_task_sweep): the shop has no "Handed over"
       -- (helpr_delivers_handover refuses it) and the Helpr is still inside its pickup window, so neither side is told
       -- to tap or report anything here. One that fell back to pickup (helpr_unfilled_at set) is nudged as a pickup.
       AND NOT (o.fulfillment = 'helpr_delivers' AND o.helpr_unfilled_at IS NULL) -- (b) SHO-264
       AND ((o.ready_date + 1)::timestamp AT TIME ZONE 'America/Chicago') + interval '24 hours' <= now()
       AND (h.held_nudged_at IS NULL OR h.held_nudged_at + interval '7 days' <= now()
            OR (h.held_admin_at IS NULL
                AND ((o.ready_date + 1)::timestamp AT TIME ZONE 'America/Chicago') + interval '60 days' <= now()))
       -- Owner rule: test data never reaches a member or admin.
       AND o.is_seed IS NOT TRUE
       AND NOT EXISTS (SELECT 1 FROM public.test_accounts t WHERE t.user_id IN (o.buyer_id, o.seller_id))
       AND NOT EXISTS (SELECT 1 FROM public.profiles pr WHERE pr.user_id IN (o.buyer_id, o.seller_id) AND pr.is_seed)
     ORDER BY o.ready_date, o.id LIMIT 200
  LOOP
    BEGIN
      INSERT INTO public.shop_handovers (order_id) VALUES (r.id) ON CONFLICT (order_id) DO NOTHING;
      IF r.held_admin_at IS NULL AND r.held_from + interval '60 days' <= now() THEN
        -- H5 review note: like Declutter's system problem (20261102084222), the order gets an open problem, so it
        -- sits in admin > Shops orders' problems with the reason, and no tap pays or refunds it until an admin decides.
        UPDATE public.shop_handovers
           SET held_admin_at = now(), held_nudged_at = now(),
               problem_at = COALESCE(problem_at, now()),
               problem_note = COALESCE(problem_note,
                 'Nobody has said anything about this handover for 60 days, so the money is still held. Neither side confirmed it or reported a problem. Decide who gets the money.')
         WHERE order_id = r.id;
        PERFORM public.declutter_notify(r.buyer_id, 'payment', 'Louisiana Helpr is looking at this order',
          'Nobody has confirmed this handover for 60 days. The money stays held until our team decides. To tell our team your side, contact Louisiana Helpr support.',
          '/shops/orders?order=' || r.id::text, r.seller_id);
        PERFORM public.declutter_notify(r.seller_id, 'payment', 'Louisiana Helpr is looking at this order',
          'Nobody has confirmed this handover for 60 days. The money stays held until our team decides. To tell our team your side, contact Louisiana Helpr support.',
          '/shops/dashboard?order=' || r.id::text, r.buyer_id);
        v_test := public.is_test_subject(r.buyer_id) OR public.is_test_subject(r.seller_id);
        IF NOT v_test THEN
          FOR a IN SELECT DISTINCT ur.user_id FROM public.user_roles ur WHERE ur.role = 'admin' LOOP
            PERFORM public.declutter_notify(a.user_id, 'warning', 'Shops order held 60 days',
              'Nobody has confirmed a paid Shops handover for 60 days. The money is held until you decide it: pay the shop or refund the buyer.', '/admin?view=shops');  -- CHANGED (SHO-449)
          END LOOP;
        END IF;
        v_to_admin := v_to_admin + 1;
      ELSE
        UPDATE public.shop_handovers SET held_nudged_at = now() WHERE order_id = r.id;
        -- CHANGED (SHO-264): each side is told the button it actually has.
        PERFORM public.declutter_notify(r.buyer_id, 'payment', 'Did you get your order?',
          CASE WHEN r.is_service
            THEN 'If the work is done, tap "It''s done" on the order in Shops. If not, report it there. Your money stays held until one of you says.'
            ELSE 'If you have it, tap "I got it" on the order in Shops. If not, report it there. Your money stays held until one of you says.' END,
          '/shops/orders?order=' || r.id::text, r.seller_id);
        PERFORM public.declutter_notify(r.seller_id, 'payment', 'Did the buyer get this order?',
          CASE WHEN r.is_service
            THEN 'If the work is done, tap "Mark complete" on the order. You aren''t paid until one of you says.'
            WHEN r.fulfillment = 'shop_delivers'
            THEN 'If it''s delivered, tap "Handed over" on the order. You aren''t paid until one of you says.'
            WHEN r.handover_mode = 'porch'
            THEN 'If it''s out, take the ready photo on the order. You aren''t paid until one of you says.'
            ELSE 'If they have it, tap "Handed over" on the order. You aren''t paid until one of you says.' END,
          '/shops/dashboard?order=' || r.id::text, r.buyer_id);
        v_nudged := v_nudged + 1;
      END IF;
    EXCEPTION WHEN OTHERS THEN
      PERFORM public.log_cron_defect('shop_handover_sweep', r.id::text, SQLERRM);
    END;
  END LOOP;
  RETURN jsonb_build_object('auto_handed_over', v_auto, 'held_nudged', v_nudged, 'held_to_admin', v_to_admin);
END;
$function$;
REVOKE ALL ON FUNCTION public.shop_handover_sweep() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.shop_handover_sweep() TO service_role;

CREATE OR REPLACE FUNCTION public.shop_helpr_answer_no_show(p_task_id uuid, p_note text, p_photo_path text DEFAULT NULL)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  t public.helpr_tasks;
  o public.shop_orders;
  h public.shop_handovers;
  a record;
  v_note text := btrim(COALESCE(p_note, ''));
  v_leak text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  -- SHO-004: Shops off still lets the booked Helpr answer an open "didn't come" report, so no strike lands on a
  -- Helpr who could not answer.
  IF NOT public.feature_enabled_for('shops') AND NOT EXISTS (
       SELECT 1 FROM public.helpr_tasks x
         JOIN public.shop_orders so ON so.id = x.source_id
        WHERE x.id = p_task_id AND x.source_kind = 'shop_delivery' AND x.helpr_id = v_uid
          AND x.seller_no_show_reported_at IS NOT NULL AND x.seller_no_show_settled_at IS NULL
          AND so.status = 'accepted') THEN
    PERFORM public.require_feature('shops');
  END IF;
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  t := public.helpr_task_lock(p_task_id);
  IF t.helpr_id IS DISTINCT FROM v_uid OR t.source_kind IS DISTINCT FROM 'shop_delivery' THEN
    RAISE EXCEPTION 'task_not_found' USING ERRCODE = 'PT404';
  END IF;
  IF t.seller_no_show_reported_at IS NULL OR t.seller_no_show_settled_at IS NOT NULL THEN
    RAISE EXCEPTION 'no_show_not_reported' USING ERRCODE = '55000';
  END IF;
  SELECT * INTO o FROM public.shop_orders WHERE id = t.source_id FOR UPDATE;
  -- The same answer sent again (a double tap) answers the same.
  IF t.seller_no_show_answered_at IS NOT NULL THEN
    SELECT * INTO h FROM public.shop_handovers WHERE order_id = o.id;
    IF h.problem_at IS NOT NULL AND h.problem_note = left(format('The Helpr answers the shop''s "didn''t come" report: %s', v_note), 500) THEN
      RETURN o.id;
    END IF;
    RAISE EXCEPTION 'already_answered' USING ERRCODE = '55000',
      HINT = 'You already answered. Louisiana Helpr looks at both sides and tells you what it decides.';
  END IF;
  IF now() >= t.seller_no_show_answer_by THEN
    RAISE EXCEPTION 'no_show_answer_late' USING ERRCODE = '55000', HINT = 'The 24 hours to answer are over.';
  END IF;
  IF char_length(v_note) NOT BETWEEN 1 AND 1000 THEN
    RAISE EXCEPTION 'note_required' USING ERRCODE = '22023', HINT = 'Tell us what happened (up to 1,000 characters).';
  END IF;
  -- As every Shops note (shops_report_not_received): no contact details.
  v_leak := public.contact_leak_reason(v_note);
  IF v_leak IS NOT NULL THEN
    RAISE EXCEPTION USING ERRCODE = 'check_violation',
      MESSAGE = v_leak || ' in the note. Keep phone numbers, emails and websites out; Louisiana Helpr does not allow contact details in Shops.';
  END IF;
  -- The proof photo: one from the Helpr's own task folder (the helpr-tasks bucket, as every task photo), any age.
  IF p_photo_path IS NOT NULL AND NOT (split_part(p_photo_path, '/', 1) = v_uid::text
       AND split_part(p_photo_path, '/', 2) = 'task'
       AND split_part(p_photo_path, '/', 3) = t.id::text
       AND split_part(p_photo_path, '/', 4) <> ''
       AND split_part(p_photo_path, '/', 5) = ''
       AND EXISTS (SELECT 1 FROM storage.objects so WHERE so.bucket_id = 'helpr-tasks' AND so.name = p_photo_path)) THEN
    RAISE EXCEPTION 'photo_not_uploaded' USING ERRCODE = '22023';
  END IF;
  -- The hold: a handover problem on the order (an admin decides it), as the Helpr's own "the shop wasn't there".
  -- A problem already open keeps its own note; the answer is still recorded, so the Helpr gets no strike.
  -- NEW (20261107035259): the answer photo goes on the problem, so an admin sees it beside the note. Only when this
  -- answer opens the problem: a problem already open keeps its own note AND its own photo (never a Helpr's photo
  -- shown beside someone else's words).
  INSERT INTO public.shop_handovers (order_id, problem_at, problem_note, problem_photo_path, is_seed)
  VALUES (o.id, now(), left(format('The Helpr answers the shop''s "didn''t come" report: %s', v_note), 500), p_photo_path, o.is_seed)
  ON CONFLICT (order_id) DO UPDATE SET problem_at = COALESCE(public.shop_handovers.problem_at, EXCLUDED.problem_at),
                                       problem_note = COALESCE(public.shop_handovers.problem_note, EXCLUDED.problem_note),
                                       problem_photo_path = CASE WHEN public.shop_handovers.problem_at IS NULL
                                                                 THEN EXCLUDED.problem_photo_path
                                                                 ELSE public.shop_handovers.problem_photo_path END;
  UPDATE public.helpr_tasks SET seller_no_show_answered_at = now(), updated_at = now() WHERE id = t.id;
  PERFORM public.helpr_task_log(t.id, 'seller_no_show_answer', v_uid,
    left(v_note, 200) || CASE WHEN p_photo_path IS NULL THEN '' ELSE ' | photo ' || p_photo_path END);
  PERFORM public.declutter_notify(o.seller_id, 'warning', 'The Helpr answered your report',
    'About your order. Louisiana Helpr looks at both sides and tells you what it decides. The money stays held until then.',
    '/shops/dashboard?order=' || o.id::text, NULL);
  -- Owner rule: test data never reaches an admin.
  IF NOT (o.is_seed OR public.is_test_subject(o.buyer_id) OR public.is_test_subject(o.seller_id) OR public.is_test_subject(v_uid)) THEN
    FOR a IN SELECT DISTINCT ur.user_id FROM public.user_roles ur WHERE ur.role = 'admin' LOOP
      PERFORM public.declutter_notify(a.user_id, 'warning', 'Shops pickup problem reported',
        'A shop reported that the Helpr didn''t come, and the Helpr answered. The money is held until you decide it.', '/admin?view=shops');  -- CHANGED (SHO-449)
    END LOOP;
  END IF;
  RETURN o.id;
END;
$fn$;
REVOKE ALL ON FUNCTION public.shop_helpr_answer_no_show(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shop_helpr_answer_no_show(uuid, text, text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.shop_mark_order_held(p_session_id text, p_payment_intent_id text,
  p_amount_total integer, p_tax_cents integer, p_livemode boolean)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  o public.shop_orders;
  v_cap smallint;
  v_shop_name text;
  v_shop uuid;
  v_fee_charged boolean;
  v_won boolean;
  v_pre public.shop_items;
  v_pre_units integer;
  v_pre_home_food bigint;
  v_accept_by timestamptz;
BEGIN
  IF p_payment_intent_id IS NULL OR p_payment_intent_id !~ '^pi_' THEN
    RAISE EXCEPTION 'invalid_payment' USING ERRCODE = '22023';
  END IF;
  -- Lock order: the SHOP row first, then the order, the same order as
  -- shops_request_order (shop FOR SHARE, then the buyer's unpaid order), so a
  -- buyer asking again while their old page's payment lands cannot deadlock
  -- (lh-money-escrow re-review, 2026-10-18).
  SELECT shop_id INTO v_shop FROM public.shop_orders WHERE stripe_checkout_session_id = p_session_id;
  IF v_shop IS NOT NULL THEN
    PERFORM 1 FROM public.shops WHERE id = v_shop FOR UPDATE;
  END IF;
  SELECT * INTO o FROM public.shop_orders WHERE stripe_checkout_session_id = p_session_id FOR UPDATE;
  IF NOT FOUND THEN
    -- No row to record the hold on: the webhook cancels it now, and a failure
    -- there throws so Stripe redelivers the event.
    RETURN jsonb_build_object('result', 'cancel_hold', 'reason', 'order_missing');
  END IF;
  IF o.status IN ('held', 'accepted', 'handed_over', 'refunded') AND o.stripe_payment_intent_id = p_payment_intent_id THEN
    RETURN jsonb_build_object('result', 'already_held', 'order_id', o.id);
  END IF;
  IF o.status <> 'awaiting_hold' THEN
    -- The order closed while the buyer was on the page (asked again, withdrew,
    -- or the 2-hour unpaid sweep ran before a late webhook). The hold is
    -- recorded on the closed row, so shop_holds_to_release retries the cancel
    -- if the webhook's own cancel fails, and the buyer is told.
    IF o.stripe_payment_intent_id IS NULL AND o.status IN ('declined', 'expired', 'cancelled', 'superseded') THEN
      UPDATE public.shop_orders SET stripe_payment_intent_id = p_payment_intent_id, payment_livemode = p_livemode
       WHERE id = o.id;
      PERFORM public.declutter_notify(o.buyer_id, 'info', 'Order already closed',
        'This order had already closed when your payment went through, so nothing was charged and the hold on your card is released.',
        '/shops/orders?order=' || o.id::text, o.seller_id);
    END IF;
    RETURN jsonb_build_object('result', 'cancel_hold', 'reason', 'order_closed', 'order_id', o.id);
  END IF;
  -- Delivery (20261106180902): the page also carries the order's frozen delivery fee (0 for a pickup).
  -- H4-fee: the page carries the frozen setup fee on top of total (items + fee + tax), or, for a page opened
  -- before shop-checkout learned the fee, total alone (then nothing is claimed: not_charged).
  v_fee_charged := o.setup_fee_cents > 0 AND p_tax_cents IS NOT NULL
    AND p_amount_total + o.gift_cents IS NOT DISTINCT FROM o.items_cents + o.premium_cents + o.delivery_cents + p_tax_cents + o.setup_fee_cents;
  -- Q2105 step 2: the gift was sized on the tax shop-checkout worked out and wrote (tax_cents); a page that
  -- names any other tax does not add up.
  IF (o.gift_cents > 0 AND p_tax_cents IS DISTINCT FROM o.tax_cents)
     OR p_tax_cents IS NULL OR p_tax_cents < 0
     OR (NOT v_fee_charged AND p_amount_total + o.gift_cents IS DISTINCT FROM o.items_cents + o.premium_cents + o.delivery_cents + p_tax_cents) THEN
    UPDATE public.shop_orders SET status = 'expired', close_reason = 'amount_mismatch', closed_at = now(),
                                  stripe_payment_intent_id = p_payment_intent_id, payment_livemode = p_livemode
     WHERE id = o.id;
    PERFORM public.declutter_notify(o.buyer_id, 'info', 'Order could not go through',
      'Something did not add up with the payment for this order, so nothing was charged and the hold on your card is released. Please order again.',
      '/shops/orders?order=' || o.id::text, o.seller_id);
    RETURN jsonb_build_object('result', 'cancel_hold', 'reason', 'amount_mismatch', 'order_id', o.id);
  END IF;
  -- CHANGED (SHO-191, 12-03): a hold that lands after its ready date has passed (a page opened late in the evening, paid
  -- after midnight) goes back at no cost; no shop can answer for a day that is over. Preorders check their own date below.
  IF o.preorder_item_id IS NULL AND o.ready_date < public.shop_local_today() THEN
    UPDATE public.shop_orders SET status = 'expired', close_reason = 'order_closed', closed_at = now(),
                                  stripe_payment_intent_id = p_payment_intent_id, payment_livemode = p_livemode
     WHERE id = o.id;
    PERFORM public.declutter_notify(o.buyer_id, 'info', 'Order could not go through',
      'Your ready date passed before the shop could answer, so nothing was charged and the hold on your card is released.',
      '/shops/' || o.shop_id::text, o.seller_id);
    RETURN jsonb_build_object('result', 'cancel_hold', 'reason', 'ready_date_passed', 'order_id', o.id);
  END IF;
  -- The day may have filled while the buyer was on the page. The shop row is
  -- locked so two holds landing at once cannot both take the last slot.
  SELECT daily_order_cap, name INTO v_cap, v_shop_name FROM public.shops WHERE id = o.shop_id FOR UPDATE;
  -- Preorders (20261108184654): a preorder is never counted against the day (shop_day_count skips them), so its
  -- own ready-by date is never "full".
  IF o.preorder_item_id IS NULL AND v_cap IS NOT NULL
     AND public.shop_day_count(o.seller_id, o.ready_date, ARRAY['held', 'accepted', 'handed_over']) >= v_cap THEN
    UPDATE public.shop_orders SET status = 'expired', close_reason = 'day_full', closed_at = now(),
                                  stripe_payment_intent_id = p_payment_intent_id, payment_livemode = p_livemode
     WHERE id = o.id;
    PERFORM public.declutter_notify(o.buyer_id, 'info', 'That day filled up',
      'Another order took the last spot that day, so nothing was charged and the hold on your card was released. Pick another day.',
      '/shops/' || o.shop_id::text, o.seller_id);
    RETURN jsonb_build_object('result', 'cancel_hold', 'reason', 'day_full', 'order_id', o.id);
  END IF;
  -- Preorders: the item row is locked (every preorder hold of this item queues here), then the preorder must still be
  -- open (not missed, not past its goal deadline or ready-by) and the cap must still fit this order. Otherwise the hold
  -- goes back at no cost.
  IF o.preorder_item_id IS NOT NULL THEN
    SELECT * INTO v_pre FROM public.shop_items WHERE id = o.preorder_item_id FOR UPDATE;
    v_pre_units := public.shop_preorder_units(o.preorder_item_id, false);
    IF v_pre.id IS NULL OR v_pre.preorder_ready_by IS DISTINCT FROM o.ready_date OR v_pre.preorder_goal_missed_at IS NOT NULL
       OR v_pre.preorder_ready_by < public.shop_local_today()
       OR (v_pre.preorder_goal_by IS NOT NULL AND v_pre.preorder_goal_by < public.shop_local_today())
       OR (v_pre.preorder_cap IS NOT NULL
           AND v_pre_units + (SELECT COALESCE(sum(l.quantity), 0)::integer FROM public.shop_order_lines l WHERE l.order_id = o.id) > v_pre.preorder_cap) THEN
      UPDATE public.shop_orders SET status = 'expired', close_reason = 'order_closed', closed_at = now(),
                                    stripe_payment_intent_id = p_payment_intent_id, payment_livemode = p_livemode
       WHERE id = o.id;
      PERFORM public.declutter_notify(o.buyer_id, 'info', 'Preorder closed',
        'This preorder filled up or closed while you were paying, so nothing was charged and the hold on your card is released.',
        '/shops/' || o.shop_id::text, o.seller_id);
      RETURN jsonb_build_object('result', 'cancel_hold', 'reason', 'preorder_closed', 'order_id', o.id);
    END IF;
    -- Q345: a block between the buyer and the shop since the preorder was asked for: never accepted (accepting it is
    -- the shop's yes), the hold goes back at no cost, and the words say nothing of who blocked whom. A refusal, not a
    -- RAISE: this runs in the webhook, where the hold must still be released (hireRefusedAcrossBlock: CANCEL_HOLD_HIRES).
    IF public.are_users_blocked(o.buyer_id, o.seller_id) THEN
      UPDATE public.shop_orders SET status = 'expired', close_reason = 'order_closed', closed_at = now(),
                                    stripe_payment_intent_id = p_payment_intent_id, payment_livemode = p_livemode
       WHERE id = o.id;
      PERFORM public.declutter_notify(o.buyer_id, 'info', 'Preorder closed',
        'This preorder can''t go through, so nothing was charged and the hold on your card is released.',
        '/shops/orders?order=' || o.id::text, o.seller_id);
      RETURN jsonb_build_object('result', 'cancel_hold', 'reason', 'order_closed', 'order_id', o.id);
    END IF;
    -- S003 (Shops audit 11-12, High): the hold IS the shop's yes for a preorder, so it runs shops_accept_order's
    -- checks here: the shop not hidden, the owner able to sell (shop_owner_sell_block_reason), the buyer not banned,
    -- and the home-food yearly limit with THIS order in it (sales so far + accepted orders not yet charged + this
    -- order's home-food lines <= the cap; the shop row is locked above, so two holds cannot both fit). Any miss: the
    -- hold goes back at no cost, in words that never say which check failed.
    SELECT COALESCE(sum(l.line_cents), 0) INTO v_pre_home_food FROM public.shop_order_lines l
     WHERE l.order_id = o.id AND l.kind = 'home_food';
    IF EXISTS (SELECT 1 FROM public.shops s WHERE s.id = o.shop_id AND s.hidden_at IS NOT NULL)
       OR public.shop_owner_sell_block_reason(o.seller_id) IS NOT NULL
       OR o.buyer_id IS NULL
       OR EXISTS (SELECT 1 FROM public.profiles pr
                   WHERE pr.user_id = o.buyer_id
                     AND pr.ban_status IN ('banned', 'temp_banned', 'permanently_banned')
                     AND (pr.ban_status <> 'temp_banned' OR pr.auto_suspended_until IS NULL OR pr.auto_suspended_until > now()))
       OR (v_pre_home_food > 0 AND (
             (SELECT c.cap_cents FROM public.shop_cottage_settings c WHERE c.id) IS NULL
             OR public.shop_cottage_sales_cents(o.seller_id)
                + (SELECT COALESCE(sum(ol.line_cents), 0) FROM public.shop_orders x
                     JOIN public.shop_order_lines ol ON ol.order_id = x.id AND ol.kind = 'home_food'
                    WHERE x.seller_id = o.seller_id AND x.status = 'accepted' AND x.captured_at IS NULL AND x.id <> o.id)
                -- S033: "equal $100,000 or more" ends the exemption, so reaching the limit is refused too.
                + v_pre_home_food >= (SELECT c.cap_cents FROM public.shop_cottage_settings c WHERE c.id))) THEN
      UPDATE public.shop_orders SET status = 'expired', close_reason = 'order_closed', closed_at = now(),
                                    stripe_payment_intent_id = p_payment_intent_id, payment_livemode = p_livemode
       WHERE id = o.id;
      PERFORM public.declutter_notify(o.buyer_id, 'info', 'Preorder closed',
        'This preorder can''t go through, so nothing was charged and the hold on your card is released.',
        '/shops/orders?order=' || o.id::text, o.seller_id);
      RETURN jsonb_build_object('result', 'cancel_hold', 'reason', 'order_closed', 'order_id', o.id);
    END IF;
  END IF;
  -- H4-fee: the one-winner claim. Lost (the account paid the fee elsewhere while the buyer was on the page): the hold
  -- goes back at no cost and the buyer orders again without it, so the fee is never charged twice.
  IF v_fee_charged THEN
    UPDATE public.profiles
       SET onboarding_fee_paid = true, onboarding_fee_charged_at = now()
     WHERE user_id = o.buyer_id AND onboarding_fee_paid IS NOT TRUE
    RETURNING onboarding_fee_paid INTO v_won;
    IF v_won IS NOT TRUE THEN
      UPDATE public.shop_orders SET status = 'expired', close_reason = 'amount_mismatch', closed_at = now(),
                                    setup_fee_state = 'paid_elsewhere',
                                    stripe_payment_intent_id = p_payment_intent_id, payment_livemode = p_livemode
       WHERE id = o.id;
      PERFORM public.declutter_notify(o.buyer_id, 'info', 'Please order again',
        'You already paid the one-time account setup fee, so this order''s page should not have included it. Nothing was charged and the hold on your card is released. Order again and the fee will not be on it.',
        '/shops/' || o.shop_id::text, o.seller_id);
      RETURN jsonb_build_object('result', 'cancel_hold', 'reason', 'setup_fee_paid_elsewhere', 'order_id', o.id);
    END IF;
  END IF;
  -- CHANGED (SHO-191): the shop answers within 24 hours or by the end of the ready date, whichever comes first, so an
  -- order is never accepted (and charged) for a day that is already over. A preorder is accepted at once below.
  v_accept_by := CASE WHEN o.preorder_item_id IS NULL
                      THEN LEAST(now() + interval '24 hours', ((o.ready_date + 1)::timestamp AT TIME ZONE 'America/Chicago'))
                      ELSE now() + interval '24 hours' END;
  UPDATE public.shop_orders
     SET status = 'held', stripe_payment_intent_id = p_payment_intent_id, payment_livemode = p_livemode,
         tax_cents = p_tax_cents,
         -- H4-fee: total_cents stays the sale; the fee lives in setup_fee_cents.
         total_cents = p_amount_total + o.gift_cents - CASE WHEN v_fee_charged THEN o.setup_fee_cents ELSE 0 END,
         setup_fee_state = CASE WHEN v_fee_charged THEN 'claimed' WHEN o.setup_fee_cents > 0 THEN 'not_charged' ELSE NULL END,
         held_at = now(), accept_by = v_accept_by
   WHERE id = o.id;
  -- Preorders: the shop said yes when it opened the preorder, so the order is accepted at once and the webhook captures
  -- it right away (shop_captures_due picks up a capture that did not answer): the buyer pays in full at order (owner
  -- 11-08).
  IF o.preorder_item_id IS NOT NULL THEN
    UPDATE public.shop_orders SET status = 'accepted', accepted_at = now() WHERE id = o.id;
    PERFORM public.declutter_notify(o.seller_id, 'new_offers', 'New preorder',
      format('A new preorder for "%s" came in, ready by %s.', v_pre.title, to_char(o.ready_date, 'FMMonth FMDD')),
      '/shops/dashboard?order=' || o.id::text, o.buyer_id);
    RETURN jsonb_build_object('result', 'held', 'order_id', o.id, 'preorder', true);
  END IF;
  -- CHANGED (SHO-244 / SHO-222 / SHO-489): the shop's push and email say who ordered, what, for which day, what the shop
  -- gets for it and the answer-by time (Louisiana), and what happens with no answer. The amount is the shop's own (items,
  -- plus its own delivery fee), the figure the dashboard card shows, never the buyer's total.
  PERFORM public.declutter_notice_ref(o.id); -- CHANGED (SHO-492): retired once the shop answers
  PERFORM public.declutter_notify(o.seller_id, 'new_offers', 'New order',
    format('%s ordered %s for %s ($%s for you). Accept or decline by %s %s, or it''s cancelled and the buyer isn''t charged.',
           public.job_visit_first_name(o.buyer_id, 'A buyer'), public.shop_order_item_words(o.id),
           to_char(o.ready_date, 'FMDy, FMMon FMDD'),
           to_char((o.items_cents + CASE WHEN o.fulfillment = 'shop_delivers' THEN COALESCE(o.delivery_cents, 0) ELSE 0 END) / 100.0, 'FM999999990.00'),
           to_char(v_accept_by AT TIME ZONE 'America/Chicago', 'FMDy'),
           to_char(v_accept_by AT TIME ZONE 'America/Chicago', 'FMHH12:MI AM')),
    '/shops/dashboard?order=' || o.id::text, o.buyer_id);
  PERFORM public.declutter_notify(o.buyer_id, 'info', 'Order sent',
    CASE WHEN v_accept_by < now() + interval '24 hours'
         THEN format('Your card is held, not charged. %s has until the end of %s to accept; you are charged only if they do.',
                     COALESCE(v_shop_name, 'The shop'), to_char(o.ready_date, 'FMMonth FMDD'))
         ELSE format('Your card is held, not charged. %s has 24 hours to accept; you are charged only if they do.', COALESCE(v_shop_name, 'The shop'))
    END,
    '/shops/orders?order=' || o.id::text, o.seller_id);
  RETURN jsonb_build_object('result', 'held', 'order_id', o.id);
END;
$fn$;
REVOKE ALL ON FUNCTION public.shop_mark_order_held(text, text, integer, integer, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.shop_mark_order_held(text, text, integer, integer, boolean) TO service_role;

CREATE OR REPLACE FUNCTION public.shop_order_capture_failed(p_order_id uuid, p_error text, p_final boolean)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  o public.shop_orders;
BEGIN
  SELECT * INTO o FROM public.shop_orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND OR o.status <> 'accepted' OR o.captured_at IS NOT NULL THEN
    RETURN jsonb_build_object('result', 'nothing_to_do');
  END IF;
  IF NOT COALESCE(p_final, false) AND now() < o.held_at + interval '6 days' THEN
    UPDATE public.shop_orders SET capture_attempts = capture_attempts + 1, capture_last_error = left(p_error, 500),
                                  capture_last_attempt_at = now()
     WHERE id = o.id;
    RETURN jsonb_build_object('result', 'will_retry', 'attempts', o.capture_attempts + 1);
  END IF;
  -- Stock back (items, then variants, locked in id order like shops_accept_order).
  PERFORM public.shop_return_stock(o.id);
  UPDATE public.shop_orders
     SET status = 'cancelled',
         close_reason = CASE WHEN COALESCE(p_final, false) THEN 'hold_lost' ELSE 'capture_gave_up' END,
         closed_at = now(),
         hold_released_at = CASE WHEN COALESCE(p_final, false) THEN now() ELSE NULL END,
         capture_attempts = capture_attempts + 1, capture_last_error = left(p_error, 500), capture_last_attempt_at = now()
   WHERE id = o.id;
  PERFORM public.declutter_notify(o.buyer_id, 'payment', 'Order could not go through',
    'Your card could not be charged for this order, so it is cancelled. Nothing was charged, and any hold on your card is released.',
    '/shops/orders?order=' || o.id::text, o.seller_id);
  PERFORM public.declutter_notify(o.seller_id, 'warning', 'Order cancelled',
    format('The buyer''s card could not be charged for the order for %s, so it is cancelled. Do not make it.',
           to_char(o.ready_date, 'FMMonth FMDD')),
    '/shops/dashboard?order=' || o.id::text, o.buyer_id);
  RETURN jsonb_build_object('result', 'cancelled', 'order_id', o.id);
END;
$fn$;
REVOKE ALL ON FUNCTION public.shop_order_capture_failed(uuid, text, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.shop_order_capture_failed(uuid, text, boolean) TO service_role;

CREATE OR REPLACE FUNCTION public.shop_order_captured(p_order_id uuid, p_card_fee_cents integer)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  o public.shop_orders;
  v_home_food integer;
  v_fee integer;
  v_paid integer;
  v_task_err text; -- CHANGED (SHO-257)
  v_gift integer; -- CHANGED (SHO-485)
  v_card integer; -- CHANGED (SHO-485)
  v_fee_words text; -- CHANGED (SHO-485)
BEGIN
  SELECT * INTO o FROM public.shop_orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'order_not_found' USING ERRCODE = 'PT404';
  END IF;
  IF o.captured_at IS NOT NULL THEN
    RETURN jsonb_build_object('result', 'already_captured', 'order_id', o.id);
  END IF;
  IF o.status <> 'accepted' THEN
    RAISE EXCEPTION 'order_not_accepted' USING ERRCODE = '55000';
  END IF;
  -- H4-fee: what the card paid on top of the sale (0 unless this order holds the account's fee).
  v_fee := CASE WHEN o.setup_fee_state = 'claimed' THEN o.setup_fee_cents ELSE 0 END;
  v_paid := CASE WHEN o.payment_plan = 'deposit_50' THEN o.total_cents - COALESCE(o.balance_cents, 0) ELSE o.total_cents END;
  -- CHANGED (SHO-485): total_cents includes what the buyer's gift balance paid (shop_mark_order_held: total_cents =
  -- amount_total + gift_cents - fee), so the card paid total + setup fee - gift. The words say what each one paid.
  v_gift := GREATEST(COALESCE(o.gift_cents, 0), 0);
  v_card := GREATEST(o.total_cents + v_fee - v_gift, 0);
  v_fee_words := CASE WHEN v_fee > 0
    THEN format(', including the one-time $%s account setup fee (charged once per account)', to_char(v_fee / 100.0, 'FM999990.00'))
    ELSE '' END;
  UPDATE public.shop_orders
     SET captured_at = now(), capture_last_error = NULL,
         -- CHANGED (S053): Stripe's fee is on the whole charge (the sale part it carries + the buyer's one-time setup
         -- fee). Only the sale part's share is recorded, so a refund that keeps the card fee, or a shop that cancels,
         -- never pays Stripe's fee on Helpr's own setup fee: fee x paid / (paid + setup fee), rounded, at most paid.
         -- paid is the sale part of THIS charge: the whole total, or a deposit order's deposit (total - balance; the
         -- balance is its own charge with its own fee, balance_card_fee_cents). No setup fee: the fee as read.
         card_fee_cents = least(v_paid, round(
           COALESCE(p_card_fee_cents, public.declutter_card_fee_estimate(v_paid + v_fee))::numeric
           * v_paid / NULLIF(v_paid + v_fee, 0))::integer)
   WHERE id = o.id;
  -- L8: the app counts its own home-food sales (once per order: source_ref UNIQUE).
  SELECT COALESCE(sum(line_cents), 0)::integer INTO v_home_food FROM public.shop_order_lines
   WHERE order_id = o.id AND kind = 'home_food';
  IF v_home_food > 0 THEN
    INSERT INTO public.shop_cottage_sales (owner_id, source_ref, amount_cents, is_seed)
    VALUES (o.seller_id, o.id, v_home_food, o.is_seed)
    ON CONFLICT (source_ref) DO NOTHING;
  END IF;
  -- CHANGED (digital): a download is ready the moment it is paid; the buyer is told so, and the shop is told of the
  -- sale (shop_digital_mark_paid already sent nothing: the charge is what makes it a sale).
  IF o.is_digital THEN
    PERFORM public.declutter_notify(o.buyer_id, 'payment', 'Your download is ready',
      -- CHANGED (SHO-485): a gift balance that paid part or all of it is named.
      CASE WHEN v_gift = 0 THEN
        format('You paid $%s%s. Open Shops > Orders and tap Download. It stays there for as long as you have an account.',
               to_char((o.total_cents + v_fee) / 100.0, 'FM999999990.00'), v_fee_words)
      WHEN v_card = 0 THEN
        format('Your gift balance paid all $%s. Open Shops > Orders and tap Download. It stays there for as long as you have an account.',
               to_char((o.total_cents + v_fee) / 100.0, 'FM999999990.00'))
      ELSE
        format('$%s came from your gift balance and $%s was charged to your card%s. Open Shops > Orders and tap Download. It stays there for as long as you have an account.',
               to_char(v_gift / 100.0, 'FM999999990.00'), to_char(v_card / 100.0, 'FM999999990.00'), v_fee_words)
      END,
      '/shops/orders?order=' || o.id::text, o.seller_id);
    -- The email (lead default) rides on this notifications row: trg_email_shop_download_ready (below) mails it after
    -- the row passes notifications_seed_boundary, so a seed or test subject never emails a real person.
    PERFORM public.declutter_notify(o.seller_id, 'payment', 'You sold a download',
      'A buyer bought one of your downloads. You are paid 72 hours after the sale unless the buyer reports a problem with the file.',
      '/shops/dashboard?order=' || o.id::text, o.buyer_id);
    RETURN jsonb_build_object('result', 'captured', 'order_id', o.id, 'digital', true);
  END IF;
  PERFORM public.declutter_notify(o.buyer_id, 'payment', 'Order accepted',
    -- CHANGED (SHO-489): the shop and the item are named, so the email says which order.
    format('%s accepted your order of %s for %s. ', public.shop_order_shop_words(o.id), public.shop_order_item_words(o.id),
           to_char(o.ready_date, 'FMMonth FMDD'))
    -- CHANGED (SHO-485): a gift balance that paid part or all of it is named; "your card was charged" only for the card.
    || CASE WHEN v_gift = 0 THEN
      format('Your card was charged $%s%s.', to_char((o.total_cents + v_fee) / 100.0, 'FM999999990.00'), v_fee_words)
    WHEN v_card = 0 THEN
      format('Your gift balance paid all $%s.', to_char((o.total_cents + v_fee) / 100.0, 'FM999999990.00'))
    ELSE
      format('$%s came from your gift balance and $%s was charged to your card%s.',
             to_char(v_gift / 100.0, 'FM999999990.00'), to_char(v_card / 100.0, 'FM999999990.00'), v_fee_words)
    END
    -- CHANGED (SHO-244): what happens next, so a newcomer knows where to look.
    || CASE WHEN public.shop_order_is_service(o.id) THEN ' Open Shops > Orders for the details.'
            WHEN o.fulfillment = 'helpr_delivers' THEN ' A Helpr brings it to you. Open Shops > Orders to follow it.'
            WHEN o.fulfillment = 'shop_delivers' THEN ' The shop brings it to you. Open Shops > Orders for the details.'
            ELSE ' Open Shops > Orders to see where to pick it up.' END,
    '/shops/orders?order=' || o.id::text, o.seller_id);
  -- Helpr delivery (20261106194913): the charged order gets its Helpr task now.
  IF o.fulfillment = 'helpr_delivers' THEN
    -- CHANGED (SHO-257): a task that cannot open (no pickup point after an address edit, a missing drop-off) no longer
    -- undoes the capture. The card is already charged, so the order is recorded as paid and becomes a pickup at the
    -- shop, like an unfilled delivery: the delivery price goes back and both sides are told.
    BEGIN
      PERFORM public.shop_delivery_open_task(o.id);
    EXCEPTION WHEN OTHERS THEN
      v_task_err := SQLERRM;
      BEGIN
        IF o.delivery_cents > 0 AND o.stripe_payment_intent_id IS NOT NULL THEN
          PERFORM public.shop_delivery_refund(o.id, 'no_helpr');
        END IF;
        UPDATE public.shop_orders SET helpr_unfilled_at = now() WHERE id = o.id AND helpr_unfilled_at IS NULL;
        PERFORM public.declutter_notify(o.buyer_id, 'payment', 'Pick up your order at the shop',
          CASE WHEN o.delivery_cents > 0
            THEN format('A Helpr delivery couldn''t be set up for your order. The $%s you paid for delivery is coming back to your card. Pick it up at the shop instead.',
                        to_char(o.delivery_cents / 100.0, 'FM999990.00'))
            ELSE 'A Helpr delivery couldn''t be set up for your order. Pick it up at the shop instead.' END,
          '/shops/orders?order=' || o.id::text, o.seller_id);
        PERFORM public.declutter_notify(o.seller_id, 'payment', 'The buyer will pick it up',
          'A Helpr delivery couldn''t be set up for this order, so the buyer picks it up at the shop instead. Check your pickup address in your shop settings.',
          '/shops/dashboard?order=' || o.id::text, o.buyer_id);
      EXCEPTION WHEN OTHERS THEN
        v_task_err := v_task_err || ' | fallback: ' || SQLERRM;
      END;
      PERFORM public.log_cron_defect('shop_order_captured', o.id::text, v_task_err,
        jsonb_build_object('order_id', o.id, 'step', 'shop_delivery_open_task'));
      RETURN jsonb_build_object('result', 'captured', 'order_id', o.id, 'delivery', 'pickup_instead');
    END;
  END IF;
  RETURN jsonb_build_object('result', 'captured', 'order_id', o.id);
END;
$fn$;
REVOKE ALL ON FUNCTION public.shop_order_captured(uuid, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.shop_order_captured(uuid, integer) TO service_role;

CREATE OR REPLACE FUNCTION public.shop_order_sweep()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  o record;
  v_no_answer integer := 0;
  v_unpaid integer;
BEGIN
  FOR o IN
    UPDATE public.shop_orders SET status = 'expired', close_reason = 'no_answer', closed_at = now()
     WHERE status = 'held' AND accept_by < now()
    RETURNING id, buyer_id, seller_id, ready_date
  LOOP
    v_no_answer := v_no_answer + 1;
    PERFORM public.declutter_notify(o.buyer_id, 'info', 'Order not answered',
      'The shop did not answer in time, so the order dropped. Nothing was charged, and the hold on your card is released.',
      '/shops/orders?order=' || o.id::text, o.seller_id);
    PERFORM public.declutter_notify(o.seller_id, 'warning', 'Order dropped',
      format('You did not answer the order for %s in time, so it dropped.', to_char(o.ready_date, 'FMMonth FMDD')),
      '/shops/dashboard?order=' || o.id::text, o.buyer_id);
  END LOOP;
  UPDATE public.shop_orders SET status = 'expired', close_reason = 'page_unpaid', closed_at = now()
   WHERE status = 'awaiting_hold' AND created_at < now() - interval '2 hours';
  GET DIAGNOSTICS v_unpaid = ROW_COUNT;
  RETURN jsonb_build_object('no_answer', v_no_answer, 'page_unpaid', v_unpaid);
END;
$fn$;
REVOKE ALL ON FUNCTION public.shop_order_sweep() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.shop_order_sweep() TO service_role;

CREATE OR REPLACE FUNCTION public.shop_orders_close_helpr_task()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  t public.helpr_tasks;
  v_refund uuid;
BEGIN
  IF NEW.fulfillment = 'helpr_delivers' AND OLD.status = 'accepted' AND NEW.status NOT IN ('accepted', 'handed_over') THEN
    SELECT * INTO t FROM public.helpr_tasks
     WHERE source_kind = 'shop_delivery' AND source_id = NEW.id FOR UPDATE;
    IF t.id IS NOT NULL AND t.status IN ('picked_up', 'delivered') THEN
      PERFORM public.helpr_task_confirm(t.id, 'admin', NULL);
    ELSIF t.id IS NOT NULL AND t.status IN ('open', 'accepted') THEN
      PERFORM public.helpr_task_close(t.id, 'cancelled', 'The shop order was closed: ' || COALESCE(NEW.close_reason, NEW.status));
    END IF;
    -- The shop is paid and the buyer refunded nothing (shop_owe_shop): the delivery nobody made goes back alone.
    IF NEW.status = 'cancelled' AND NEW.close_reason IN ('buyer_cancelled_late', 'buyer_no_show')
       AND NEW.captured_at IS NOT NULL AND public.shop_delivery_reserved_cents(NEW.id) = 0 THEN
      v_refund := public.shop_delivery_refund(NEW.id, 'delivery_not_done');
      PERFORM public.declutter_notify(NEW.buyer_id, 'payment', 'Delivery money coming back',
        format('No Helpr had picked up your order, so the $%s you paid for delivery is coming back to your card.',
               to_char(NEW.delivery_cents / 100.0, 'FM999990.00')),
        '/shops/orders?order=' || NEW.id::text, NEW.seller_id);
    END IF;
  END IF;
  RETURN NEW;
END;
$fn$;
REVOKE ALL ON FUNCTION public.shop_orders_close_helpr_task() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.shop_payout_sent_notice()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_seller uuid;
  v_ready date;
  v_title text;
BEGIN
  SELECT o.seller_id, o.ready_date INTO v_seller, v_ready FROM public.shop_orders o WHERE o.id = NEW.order_id;
  IF v_seller IS NULL THEN
    RETURN NULL;
  END IF;
  -- CHANGED (SHO-286): the notice (and its email) names the order, so a shop with several can match it: the ready
  -- date and the first line's title.
  SELECT l.title INTO v_title FROM public.shop_order_lines l WHERE l.order_id = NEW.order_id ORDER BY l.created_at, l.id LIMIT 1;
  PERFORM public.declutter_notify(v_seller, 'shops_orders', 'Payment sent',
    CASE WHEN v_title IS NULL OR v_ready IS NULL
      THEN format('$%s for your Shops order is on its way to your bank. Most banks show it in 2 to 5 business days.',
                  to_char(NEW.amount_cents / 100.0, 'FM999990.00'))
      ELSE format('$%s for your order of %s (%s) is on its way to your bank. Most banks show it in 2 to 5 business days.',
                  to_char(NEW.amount_cents / 100.0, 'FM999990.00'), public.shop_order_item_words(NEW.order_id),
                  to_char(v_ready, 'FMMonth FMDD')) END,
    '/shops/dashboard?order=' || NEW.order_id::text, NULL);
  RETURN NULL;
END;
$fn$;
REVOKE ALL ON FUNCTION public.shop_payout_sent_notice() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.shop_payout_take_setup_fee(p_payout_id uuid)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  p public.shop_payouts;
  v_seller uuid;
  v_ready date;
  v_fee integer;
  v_won boolean;
  v_amount integer;
BEGIN
  SELECT * INTO p FROM public.shop_payouts WHERE id = p_payout_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'payout_not_found' USING ERRCODE = 'PT404';
  END IF;
  -- A row a send was ever tried for keeps its amount, even after an admin release put attempts back to 0: its
  -- Stripe key may already carry the old amount.
  IF p.status NOT IN ('pending', 'failed') OR p.setup_fee_cents > 0 OR p.attempts > 0 OR p.send_tried
     OR EXISTS (SELECT 1 FROM public.payout_send_marks m WHERE m.payout_kind = 'shop' AND m.payout_id = p.id) THEN
    RETURN p.amount_cents;
  END IF;
  SELECT o.seller_id, o.ready_date INTO v_seller, v_ready FROM public.shop_orders o WHERE o.id = p.order_id;
  IF v_seller IS NULL THEN
    RETURN p.amount_cents;
  END IF;
  v_fee := public.declutter_setup_fee_from_payout_cents(v_seller);
  IF v_fee <= 0 OR p.amount_cents - v_fee < 100 THEN
    RETURN p.amount_cents;
  END IF;
  UPDATE public.profiles
     SET onboarding_fee_paid = true, onboarding_fee_charged_at = now()
   WHERE user_id = v_seller AND onboarding_fee_paid IS NOT TRUE
  RETURNING onboarding_fee_paid INTO v_won;
  IF v_won IS NOT TRUE THEN
    RETURN p.amount_cents;
  END IF;
  v_amount := p.amount_cents - v_fee;
  UPDATE public.shop_payouts
     SET setup_fee_cents = v_fee, debt_cents = debt_cents + v_fee, amount_cents = v_amount
   WHERE id = p.id;
  PERFORM public.declutter_notify(v_seller, 'payment', 'One-time setup fee taken',
    format('We took the one-time $%s account setup fee from your payout for the order for %s, so $%s is on its way. It is never charged again.',
           to_char(v_fee / 100.0, 'FM999990.00'), to_char(v_ready, 'FMMonth FMDD'), to_char(v_amount / 100.0, 'FM999990.00')),
    '/shops/dashboard?order=' || p.order_id::text, NULL);
  RETURN v_amount;
END;
$fn$;
REVOKE ALL ON FUNCTION public.shop_payout_take_setup_fee(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.shop_payout_take_setup_fee(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.shop_pickup_address_changed_tell_buyers()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  o record;
BEGIN
  IF NEW.line1 IS NOT DISTINCT FROM OLD.line1 AND NEW.line2 IS NOT DISTINCT FROM OLD.line2
     AND NEW.city IS NOT DISTINCT FROM OLD.city AND NEW.postal_code IS NOT DISTINCT FROM OLD.postal_code THEN
    RETURN NEW;
  END IF;
  FOR o IN
    SELECT so.id, so.buyer_id, so.seller_id, so.ready_date
      FROM public.shop_orders so
     WHERE so.shop_id = NEW.shop_id
       AND so.seller_id = NEW.owner_id
       AND so.status = 'accepted'
       AND public.shop_local_today() <= so.ready_date + 7
       AND NOT so.is_digital
       AND (so.fulfillment = 'pickup' OR (so.fulfillment = 'helpr_delivers' AND so.helpr_unfilled_at IS NOT NULL))
       AND NOT EXISTS (SELECT 1 FROM public.shop_order_lines l WHERE l.order_id = so.id AND l.at_buyer)
  LOOP
    PERFORM public.declutter_notify(o.buyer_id, 'info', 'Pickup address changed',
      format('The shop changed its pickup address for your order for %s. Open the order to see the new address before you go.',
             to_char(o.ready_date, 'FMMonth FMDD')),
      '/shops/orders?order=' || o.id::text, o.seller_id);
  END LOOP;
  RETURN NEW;
END;
$fn$;
REVOKE ALL ON FUNCTION public.shop_pickup_address_changed_tell_buyers() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.shop_preorder_sweep()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  it record;
  c record;
  o public.shop_orders;
  r public.shop_refunds;
  v_now_local date := (now() AT TIME ZONE 'America/Chicago')::date;
  v_met integer := 0;
  v_missed integer := 0;
  v_missed_refunds integer := 0;
  v_warned integer := 0;
  v_late_refunds integer := 0;
  v_ended integer := 0;
BEGIN
  -- Goal met (paid units only).
  FOR it IN
    SELECT i.id, i.title, i.owner_id, i.preorder_goal, i.preorder_ready_by FROM public.shop_items i
     WHERE i.preorder_goal IS NOT NULL AND i.preorder_goal_met_at IS NULL AND i.preorder_goal_missed_at IS NULL
       AND public.shop_preorder_units(i.id, true) >= i.preorder_goal
     ORDER BY i.id LIMIT 100
  LOOP
    BEGIN
      UPDATE public.shop_items SET preorder_goal_met_at = now()
       WHERE id = it.id AND preorder_goal_met_at IS NULL AND preorder_goal_missed_at IS NULL;
      IF NOT FOUND THEN CONTINUE; END IF;
      PERFORM public.declutter_notify(it.owner_id, 'payment', 'Preorder goal reached',
        format('"%s" reached its goal of %s. Make it by %s.', it.title, it.preorder_goal, to_char(it.preorder_ready_by, 'FMMonth FMDD')),
        '/shops/dashboard', NULL);
      FOR c IN
        SELECT so.id, so.buyer_id FROM public.shop_orders so
         WHERE so.preorder_item_id = it.id AND so.status = 'accepted' AND so.captured_at IS NOT NULL
      LOOP
        PERFORM public.declutter_notify(c.buyer_id, 'info', 'Your preorder is happening',
          format('"%s" reached its goal, so the shop is making it. It is ready by %s.', it.title, to_char(it.preorder_ready_by, 'FMMonth FMDD')),
          '/shops/orders?order=' || c.id::text, it.owner_id);
      END LOOP;
      v_met := v_met + 1;
    EXCEPTION WHEN OTHERS THEN
      PERFORM public.log_cron_defect('shop_preorder_sweep', it.id::text, 'goal met: ' || SQLERRM);
    END;
  END LOOP;

  -- Goal missed: the goal date has ended (Louisiana time) and the goal is not met.
  FOR it IN
    SELECT i.id, i.title, i.owner_id, i.preorder_goal, i.preorder_goal_by FROM public.shop_items i
     WHERE i.preorder_goal IS NOT NULL AND i.preorder_goal_met_at IS NULL AND i.preorder_goal_missed_at IS NULL
       AND i.preorder_goal_by < v_now_local
     ORDER BY i.id LIMIT 100
  LOOP
    BEGIN
      -- One last count under the item lock: a goal reached on its last day is met, not missed.
      PERFORM 1 FROM public.shop_items WHERE id = it.id FOR UPDATE;
      IF public.shop_preorder_units(it.id, true) >= it.preorder_goal THEN
        UPDATE public.shop_items SET preorder_goal_met_at = now() WHERE id = it.id AND preorder_goal_met_at IS NULL;
        CONTINUE;
      END IF;
      UPDATE public.shop_items SET preorder_goal_missed_at = now() WHERE id = it.id AND preorder_goal_missed_at IS NULL;
      PERFORM public.declutter_notify(it.owner_id, 'warning', 'Preorder goal not reached',
        format('"%s" did not reach %s by %s, so every buyer is refunded in full. You do not need to make it.',
               it.title, it.preorder_goal, to_char(it.preorder_goal_by, 'FMMonth FMDD')),
        '/shops/dashboard', NULL);
      v_missed := v_missed + 1;
    EXCEPTION WHEN OTHERS THEN
      PERFORM public.log_cron_defect('shop_preorder_sweep', it.id::text, 'goal missed: ' || SQLERRM);
    END;
  END LOOP;
  FOR c IN
    SELECT so.id FROM public.shop_orders so JOIN public.shop_items i ON i.id = so.preorder_item_id
     WHERE i.preorder_goal_missed_at IS NOT NULL AND so.status = 'accepted' AND so.captured_at IS NOT NULL
       AND NOT EXISTS (SELECT 1 FROM public.shop_handovers h WHERE h.order_id = so.id AND h.problem_at IS NOT NULL)
       AND NOT EXISTS (SELECT 1 FROM public.shop_refunds x WHERE x.order_id = so.id)
     ORDER BY so.id LIMIT 200
  LOOP
    BEGIN
      o := public.shop_lock_open_charged_order(c.id, false);
      UPDATE public.shop_orders SET status = 'refunded', close_reason = 'preorder_goal_missed', closed_at = now()
       WHERE id = o.id AND status = 'accepted';
      r := public.shop_write_refund(o.id, 'preorder_goal_missed', NULL);
      PERFORM public.declutter_notify(o.buyer_id, 'payment', 'Preorder refunded',
        format('%s: the preorder of %s did not reach its goal, so all $%s is on its way back to your card. Card refunds usually show up in 5 to 10 business days.',
               public.shop_order_shop_words(o.id), public.shop_order_item_words(o.id),
               to_char(r.refund_cents / 100.0, 'FM999999990.00')),
        '/shops/orders?order=' || o.id::text, o.seller_id);
      v_missed_refunds := v_missed_refunds + 1;
    EXCEPTION WHEN OTHERS THEN
      PERFORM public.log_cron_defect('shop_preorder_sweep', c.id::text, 'goal missed refund: ' || SQLERRM);
    END;
  END LOOP;

  -- Late warning: ready-by + 4 days has started, an open paid preorder is not marked ready.
  FOR it IN
    SELECT i.id, i.title, i.owner_id, i.preorder_ready_by FROM public.shop_items i
     WHERE i.preorder_ready_by IS NOT NULL AND i.preorder_late_warned_at IS NULL
       AND ((i.preorder_ready_by + 4)::timestamp AT TIME ZONE 'America/Chicago') <= now()
       AND EXISTS (SELECT 1 FROM public.shop_orders so
                    LEFT JOIN public.shop_handovers h ON h.order_id = so.id
                    WHERE so.preorder_item_id = i.id AND so.status = 'accepted' AND h.ready_at IS NULL)
     ORDER BY i.id LIMIT 100
  LOOP
    BEGIN
      UPDATE public.shop_items SET preorder_late_warned_at = now() WHERE id = it.id AND preorder_late_warned_at IS NULL;
      PERFORM public.declutter_notify(it.owner_id, 'warning', 'Preorder is late',
        format('"%s" was due by %s. Mark each order ready by %s, or those buyers are refunded automatically and the card cost on each refund comes out of your next payout.',
               it.title, to_char(it.preorder_ready_by, 'FMMonth FMDD'), to_char(it.preorder_ready_by + 7, 'FMMonth FMDD')),
        '/shops/dashboard', NULL);
      v_warned := v_warned + 1;
    EXCEPTION WHEN OTHERS THEN
      PERFORM public.log_cron_defect('shop_preorder_sweep', it.id::text, 'late warning: ' || SQLERRM);
    END;
  END LOOP;

  -- Late: 7 days after ready-by has ended, a paid preorder the shop never marked ready is refunded in full.
  FOR c IN
    SELECT so.id FROM public.shop_orders so JOIN public.shop_items i ON i.id = so.preorder_item_id
      LEFT JOIN public.shop_handovers h ON h.order_id = so.id
     WHERE so.status = 'accepted' AND so.captured_at IS NOT NULL AND h.ready_at IS NULL AND h.problem_at IS NULL
       AND ((so.ready_date + 8)::timestamp AT TIME ZONE 'America/Chicago') <= now()
       AND NOT EXISTS (SELECT 1 FROM public.shop_refunds x WHERE x.order_id = so.id)
     ORDER BY so.id LIMIT 200
  LOOP
    BEGIN
      o := public.shop_lock_open_charged_order(c.id, false);
      IF EXISTS (SELECT 1 FROM public.shop_handovers h WHERE h.order_id = o.id AND h.ready_at IS NOT NULL) THEN
        CONTINUE;  -- marked ready since the scan
      END IF;
      UPDATE public.shop_orders SET status = 'refunded', close_reason = 'preorder_shop_late', closed_at = now()
       WHERE id = o.id AND status = 'accepted';
      r := public.shop_write_refund(o.id, 'preorder_shop_late', NULL);
      PERFORM public.declutter_notify(o.buyer_id, 'payment', 'Preorder refunded',
        format('%s: your preorder of %s was not ready within 7 days of %s, so all $%s is on its way back to your card.',
               public.shop_order_shop_words(o.id), public.shop_order_item_words(o.id),
               to_char(o.ready_date, 'FMMonth FMDD'), to_char(r.refund_cents / 100.0, 'FM999999990.00')),
        '/shops/orders?order=' || o.id::text, o.seller_id);
      PERFORM public.declutter_notify(o.seller_id, 'warning', 'Preorder refunded',
        format('The preorder due by %s was not marked ready within 7 days, so the buyer was refunded in full. $%s the card company kept comes out of your next payout.',
               to_char(o.ready_date, 'FMMonth FMDD'), to_char(r.card_fee_cents / 100.0, 'FM999990.00')),
        '/shops/dashboard?order=' || o.id::text, o.buyer_id);
      v_late_refunds := v_late_refunds + 1;
    EXCEPTION WHEN OTHERS THEN
      PERFORM public.log_cron_defect('shop_preorder_sweep', c.id::text, 'late refund: ' || SQLERRM);
    END;
  END LOOP;

  -- CHANGED (SHO-356): an ended preorder (its goal was missed, or its ready-by day is over) with no preorder order still
  -- open goes back to being an ordinary item, and its shop is told once (clearing the fields is the stamp). Last, so an
  -- order this run refunded no longer counts as open. The rule is shop_order_lines_preorder_guard's.
  FOR it IN
    SELECT i.id, i.title, i.owner_id FROM public.shop_items i
     WHERE i.preorder_ready_by IS NOT NULL
       AND (i.preorder_goal_missed_at IS NOT NULL OR i.preorder_ready_by < v_now_local)
       AND NOT EXISTS (SELECT 1 FROM public.shop_orders so WHERE so.preorder_item_id = i.id
                        AND so.status IN ('awaiting_hold', 'held', 'accepted'))
     ORDER BY i.id LIMIT 100
  LOOP
    BEGIN
      -- Re-checked under the item lock (shops_set_item_preorder and shops_push_preorder_date take it too).
      PERFORM 1 FROM public.shop_items WHERE id = it.id FOR UPDATE;
      UPDATE public.shop_items i
         SET preorder_ready_by = NULL, preorder_set_on = NULL, preorder_goal = NULL, preorder_goal_by = NULL,
             preorder_cap = NULL, preorder_moved_at = NULL, preorder_goal_met_at = NULL, preorder_goal_missed_at = NULL,
             preorder_late_warned_at = NULL, updated_at = now()
       WHERE i.id = it.id AND i.preorder_ready_by IS NOT NULL
         AND (i.preorder_goal_missed_at IS NOT NULL OR i.preorder_ready_by < v_now_local)
         AND NOT EXISTS (SELECT 1 FROM public.shop_orders so WHERE so.preorder_item_id = i.id
                          AND so.status IN ('awaiting_hold', 'held', 'accepted'));
      IF NOT FOUND THEN CONTINUE; END IF;
      PERFORM public.declutter_notify(it.owner_id, 'info', 'Preorder ended',
        left(format('Your preorder for "%s" ended. It''s a normal item again. Start a new preorder any time.', it.title), 1000),
        '/shops/mine', NULL);
      v_ended := v_ended + 1;
    EXCEPTION WHEN OTHERS THEN
      PERFORM public.log_cron_defect('shop_preorder_sweep', it.id::text, 'preorder ended: ' || SQLERRM);
    END;
  END LOOP;

  RETURN jsonb_build_object('goal_met', v_met, 'goal_missed', v_missed, 'goal_missed_refunds', v_missed_refunds,
                            'late_warned', v_warned, 'late_refunds', v_late_refunds, 'ended', v_ended);
END;
$function$;
REVOKE ALL ON FUNCTION public.shop_preorder_sweep() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.shop_preorder_sweep() TO service_role;

CREATE OR REPLACE FUNCTION public.shop_record_hand_refund(p_payment_intent_id text, p_stripe_refund_id text,
  p_amount_cents integer, p_livemode boolean, p_how text, p_admin uuid, p_note text)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  o public.shop_orders;
  r public.shop_refunds;
  p public.shop_payouts;
  v_prior public.shop_hand_refunds;
  v_covered bigint;
  v_outcome text;
  v_full boolean;
BEGIN
  IF p_payment_intent_id IS NULL OR p_payment_intent_id !~ '^pi_'
     OR p_stripe_refund_id IS NULL OR p_stripe_refund_id !~ '^(re|pyr)_[A-Za-z0-9]+$'
     OR p_amount_cents IS NULL OR p_amount_cents <= 0 OR p_how IS NULL OR p_how NOT IN ('webhook', 'admin') THEN
    RAISE EXCEPTION 'invalid_hand_refund' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO v_prior FROM public.shop_hand_refunds h WHERE h.stripe_refund_id = p_stripe_refund_id;
  IF FOUND THEN
    RETURN CASE WHEN v_prior.stripe_payment_intent_id = p_payment_intent_id THEN 'already' ELSE 'recorded_other_order' END;
  END IF;
  -- The order row lock first (every Shops money path takes it).
  -- 11-07: an order paid in two charges is found by the rest's PaymentIntent too, so a refund made by hand there is
  -- recorded and holds the order exactly like one on the deposit (option B: such refunds are only ever made by hand).
  SELECT * INTO o FROM public.shop_orders
   WHERE stripe_payment_intent_id = p_payment_intent_id
      OR (balance_payment_intent_id = p_payment_intent_id AND payment_plan = 'deposit_50')
   ORDER BY (stripe_payment_intent_id = p_payment_intent_id) DESC LIMIT 1 FOR UPDATE;
  IF NOT FOUND THEN
    RETURN 'not_shops';
  END IF;
  SELECT * INTO r FROM public.shop_refunds WHERE order_id = o.id FOR UPDATE;
  IF r.id IS NOT NULL AND r.stripe_refund_id = p_stripe_refund_id THEN
    RETURN 'already';
  END IF;
  v_covered := p_amount_cents + COALESCE((SELECT sum(h.amount_cents) FROM public.shop_hand_refunds h
                                           WHERE h.order_id = o.id AND h.failed_at IS NULL), 0);
  -- CHANGED (SHO-448): full is judged against the whole charge, the setup fee included when it carried one.
  v_full := v_covered >= o.total_cents + (CASE WHEN o.setup_fee_state IN ('claimed', 'put_back') THEN COALESCE(o.setup_fee_cents, 0) ELSE 0 END);
  IF o.captured_at IS NULL THEN
    v_outcome := 'recorded_not_charged';
  ELSIF r.id IS NOT NULL THEN
    v_outcome := CASE WHEN r.status = 'succeeded' THEN 'recorded_row_already_settled' ELSE 'recorded_refund_held' END;
  ELSE
    SELECT * INTO p FROM public.shop_payouts WHERE order_id = o.id FOR UPDATE;
    v_outcome := CASE WHEN p.id IS NOT NULL AND p.status IN ('succeeded', 'settled_by_hand') THEN 'recorded_after_payout'
                      WHEN v_full THEN 'closed_refunded' ELSE 'closed_partially_refunded' END;
  END IF;
  INSERT INTO public.shop_hand_refunds (stripe_refund_id, stripe_payment_intent_id, order_id, shop_refund_id, amount_cents,
                                        livemode, recorded_how, recorded_by, outcome, note)
  VALUES (p_stripe_refund_id, p_payment_intent_id, o.id, r.id, p_amount_cents, p_livemode, p_how, p_admin, v_outcome,
          NULLIF(btrim(COALESCE(p_note, '')), ''));
  -- Rule A: the whole order is held (its unsent app refund and its unsent payout).
  PERFORM public.shop_hold_order_for_hand_refund(o.id,
    format('refunded_by_hand: %s ($%s) was refunded in Stripe; decide this row by hand',
           p_stripe_refund_id, to_char(p_amount_cents / 100.0, 'FM999999990.00')));
  IF r.id IS NOT NULL OR v_outcome = 'recorded_not_charged' THEN
    RETURN v_outcome;
  END IF;
  -- No app refund: the order closes (whatever it was), and the shop is not paid by any clock.
  IF o.status = 'accepted' THEN
    PERFORM public.shop_return_stock(o.id);
    DELETE FROM public.shop_cottage_sales WHERE source_ref = o.id;
  END IF;
  IF o.status IN ('accepted', 'handed_over', 'cancelled', 'partially_refunded') THEN
    UPDATE public.shop_orders
       SET status = CASE WHEN v_full THEN 'refunded' ELSE 'partially_refunded' END,
           close_reason = 'refunded_by_hand', closed_at = COALESCE(closed_at, now())
     WHERE id = o.id;
  END IF;
  IF v_outcome <> 'recorded_after_payout' THEN
    PERFORM public.declutter_notify(o.seller_id, 'warning', 'Order refunded',
      format('Louisiana Helpr refunded the order for %s to the buyer, so it is not paid out for now. Louisiana Helpr will tell you what happens next.',
             to_char(o.ready_date, 'FMMonth FMDD')),
      '/shops/dashboard?order=' || o.id::text, o.buyer_id);
  END IF;
  -- NEW (SHO-310): the buyer is told too, with the amount and when it shows up (emailed by the /shops/orders refund rule).
  IF v_outcome IN ('closed_refunded', 'closed_partially_refunded') THEN
    PERFORM public.declutter_notify(o.buyer_id, 'payment', 'Order refunded',
      format('%s: Louisiana Helpr refunded $%s of your order of %s. Card refunds usually show up in 5 to 10 business days.',
             public.shop_order_shop_words(o.id), to_char(p_amount_cents / 100.0, 'FM999999990.00'),
             public.shop_order_item_words(o.id)),
      '/shops/orders?order=' || o.id::text, o.seller_id);
  END IF;
  RETURN v_outcome;
END;
$fn$;
REVOKE ALL ON FUNCTION public.shop_record_hand_refund(text, text, integer, boolean, text, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.shop_record_hand_refund(text, text, integer, boolean, text, uuid, text) TO service_role;

CREATE OR REPLACE FUNCTION public.shop_refund_reopen_or_hold(p_refund_id uuid, p_stripe_refund_id text, p_why text)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  r public.shop_refunds;
  v_buyer uuid;
  v_seller uuid;
  v_shop text;
BEGIN
  SELECT * INTO r FROM public.shop_refunds
   WHERE id = p_refund_id AND status = 'succeeded' AND stripe_refund_id = p_stripe_refund_id
   FOR UPDATE;
  IF NOT FOUND THEN
    RETURN 'unchanged';
  END IF;
  -- First failure: a fresh run of tries under new keys (shop-refund-<id>-v<reversals>), as before. Second failure, or a
  -- card Stripe says can never take a refund: stop and hold for a person.
  IF r.reversals + 1 < 2
     AND COALESCE(p_why, '') !~ '(expired_or_canceled_card|lost_or_stolen_card)' THEN
    UPDATE public.shop_refunds
       SET status = 'failed', stripe_refund_id = NULL, next_attempt_at = now(),
           attempts = 0, reversals = least(reversals + 1, 100),
           last_error = left('Stripe reversed refund ' || COALESCE(p_stripe_refund_id, '?') || ' (' || COALESCE(p_why, 'no reason given') || ')', 500)
     WHERE id = r.id;
    RETURN 'reopened';
  END IF;
  UPDATE public.shop_refunds
     SET status = 'held_for_review', stripe_refund_id = NULL, reversals = least(reversals + 1, 100),
         review_reason = left('refund_failed: ' || COALESCE(p_why, 'no reason given'), 300), review_held_at = now(),
         last_error = left('Stripe reversed refund ' || COALESCE(p_stripe_refund_id, '?') || ' (' || COALESCE(p_why, 'no reason given') || ')', 500)
   WHERE id = r.id;
  SELECT o.buyer_id, o.seller_id, s.name INTO v_buyer, v_seller, v_shop
    FROM public.shop_orders o LEFT JOIN public.shops s ON s.id = o.shop_id
   WHERE o.id = r.order_id;
  IF v_buyer IS NOT NULL THEN
    PERFORM public.declutter_notify(v_buyer, 'payment', 'Your refund did not go through',
      format('Your bank couldn''t take the $%s refund for your order from %s. Louisiana Helpr is sending it another way and will tell you when it''s done.',
             to_char(r.refund_cents / 100.0, 'FM999999990.00'), COALESCE(v_shop, 'the shop')),
      '/shops/orders?order=' || r.order_id::text, v_seller);
  END IF;
  RETURN 'held';
END;
$fn$;
REVOKE ALL ON FUNCTION public.shop_refund_reopen_or_hold(uuid, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.shop_refund_reopen_or_hold(uuid, text, text) TO service_role;

CREATE OR REPLACE FUNCTION public.shop_refund_sweep()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  c record;
  o public.shop_orders;
  r public.shop_refunds;
  a record;
  v_done integer := 0;
BEGIN
  FOR c IN
    SELECT so.id FROM public.shop_orders so
      LEFT JOIN public.shop_handovers h ON h.order_id = so.id
     WHERE so.status = 'accepted' AND so.captured_at IS NOT NULL AND so.handover_mode = 'porch'
       -- Preorders (20261108184654) run on their own clock: 7 days after ready-by (shop_preorder_sweep).
       AND so.preorder_item_id IS NULL
       AND h.ready_photo_path IS NULL AND h.problem_at IS NULL
       AND ((so.ready_date + 1)::timestamp AT TIME ZONE 'America/Chicago') + interval '3 days' <= now()
     ORDER BY so.ready_date, so.id LIMIT 100
  LOOP
    BEGIN
      o := public.shop_lock_open_charged_order(c.id, false);
      -- Re-read under the lock: a photo posted since the scan wins.
      IF EXISTS (SELECT 1 FROM public.shop_handovers h WHERE h.order_id = o.id AND h.ready_photo_path IS NOT NULL) THEN
        CONTINUE;
      END IF;
      UPDATE public.shop_orders SET status = 'refunded', close_reason = 'no_ready_photo', closed_at = now()
       WHERE id = o.id AND status = 'accepted';
      r := public.shop_write_refund(o.id, 'no_ready_photo', NULL);
      PERFORM public.shop_give_strike(o.seller_id, 'shop', 'no_ready_photo', o.id);
      PERFORM public.declutter_notify(o.buyer_id, 'payment', 'Order refunded',
        format('%s: your order of %s for %s was never marked ready, so all $%s is on its way back to your card.',
               public.shop_order_shop_words(o.id), public.shop_order_item_words(o.id),
               to_char(o.ready_date, 'FMMonth FMDD'), to_char(r.refund_cents / 100.0, 'FM999999990.00')),
        '/shops/orders?order=' || o.id::text, o.seller_id);
      PERFORM public.declutter_notify(o.seller_id, 'warning', 'Order refunded',
        -- CHANGED (S010 leftover, F089 plain words, no number): "card processing cost", never "card fee".
        format('You never posted the ready photo for the order for %s, so the buyer was refunded in full. The card processing cost comes out of your next payout, and it counts as a Shops strike.',
               to_char(o.ready_date, 'FMMonth FMDD')),
        '/shops/dashboard?order=' || o.id::text, o.buyer_id);
      -- Test stuff never reaches an admin (owner 2026-10-30): a cron has no
      -- signed-in member and the link is bare '/admin', so the skip is here.
      IF NOT (o.is_seed OR public.is_test_subject(o.buyer_id) OR public.is_test_subject(o.seller_id)) THEN
        FOR a IN SELECT DISTINCT ur.user_id FROM public.user_roles ur WHERE ur.role = 'admin' LOOP
          PERFORM public.declutter_notify(a.user_id, 'warning', 'Shops order refunded by the clock',
            'A left-out Shops order had no ready photo 3 days after its date, so the buyer was refunded and the shop got a strike.', '/admin');
        END LOOP;
      END IF;
      v_done := v_done + 1;
    EXCEPTION WHEN OTHERS THEN
      PERFORM public.log_cron_defect('shop_refund_sweep', c.id::text, SQLERRM);
    END;
  END LOOP;
  RETURN jsonb_build_object('no_ready_photo_refunded', v_done);
END;
$fn$;
REVOKE ALL ON FUNCTION public.shop_refund_sweep() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.shop_refund_sweep() TO service_role;

CREATE OR REPLACE FUNCTION public.shop_report_helpr_no_show(p_order_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  o public.shop_orders;
  t public.helpr_tasks;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  -- SHO-004: Shops off still lets the shop of an open order say its Helpr didn't come, so the money is not stuck.
  IF NOT public.feature_enabled_for('shops') AND NOT EXISTS (
       SELECT 1 FROM public.shop_orders so
        WHERE so.id = p_order_id AND so.seller_id = v_uid
          AND so.status IN ('held', 'accepted')) THEN
    PERFORM public.require_feature('shops');
  END IF;
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO o FROM public.shop_orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND OR o.seller_id IS DISTINCT FROM v_uid THEN
    RAISE EXCEPTION 'order_not_found' USING ERRCODE = 'PT404';
  END IF;
  IF o.status <> 'accepted' OR o.captured_at IS NULL OR o.fulfillment IS DISTINCT FROM 'helpr_delivers'
     OR o.helpr_unfilled_at IS NOT NULL THEN
    RAISE EXCEPTION 'not_a_helpr_delivery' USING ERRCODE = '55000';
  END IF;
  SELECT x.* INTO t FROM public.helpr_tasks x
   WHERE x.source_kind = 'shop_delivery' AND x.source_id = o.id FOR UPDATE;
  IF t.id IS NULL THEN
    RAISE EXCEPTION 'not_a_helpr_delivery' USING ERRCODE = '55000';
  END IF;
  -- A second tap answers the same.
  IF t.seller_no_show_reported_at IS NOT NULL THEN
    RETURN jsonb_build_object('result', 'helpr_told', 'answer_by', t.seller_no_show_answer_by);
  END IF;
  IF EXISTS (SELECT 1 FROM public.shop_handovers h WHERE h.order_id = o.id AND h.problem_at IS NOT NULL) THEN
    RAISE EXCEPTION 'problem_open' USING ERRCODE = '55000';
  END IF;
  IF t.status <> 'accepted' OR t.helpr_id IS NULL OR t.pickup_slot_start IS NULL THEN
    RAISE EXCEPTION 'no_helpr_booked' USING ERRCODE = '55000',
      HINT = 'No Helpr is booked for this pickup now.';
  END IF;
  -- The shop already tapped "Handed over" to this Helpr, so the Helpr came.
  IF t.handed_over_at IS NOT NULL AND t.handed_over_to IS NOT DISTINCT FROM t.helpr_id THEN
    RAISE EXCEPTION 'already_handed_over' USING ERRCODE = '55000',
      HINT = 'You said you handed it over to this Helpr. If something is wrong, report a problem.';
  END IF;
  IF now() < t.pickup_slot_start + interval '15 minutes' THEN
    RAISE EXCEPTION 'too_early' USING ERRCODE = '55000', HINT = 'Wait 15 minutes after the pickup time.';
  END IF;
  UPDATE public.helpr_tasks
     SET seller_no_show_reported_at = now(), seller_no_show_answer_by = now() + interval '24 hours', updated_at = now()
   WHERE id = t.id
  RETURNING * INTO t;
  PERFORM public.helpr_task_log(t.id, 'seller_no_show_report', v_uid, 'the shop says the Helpr did not come');
  PERFORM public.declutter_notify(t.helpr_id, 'declutter_pickups', 'The shop says you didn''t come',
    format('About "%s". Answer within 24 hours in Deliver, with a photo if you have one. If you don''t, you get a strike and the delivery goes to another Helpr.',
           t.title),
    '/declutter?tab=deliver', o.seller_id);
  PERFORM public.declutter_notify(o.buyer_id, 'payment', 'The shop says the Helpr didn''t come',
    'About your order. Your money stays held while the Helpr answers. We''ll tell you what happens next.',
    '/shops/orders?order=' || o.id::text, NULL);
  RETURN jsonb_build_object('result', 'helpr_told', 'answer_by', t.seller_no_show_answer_by);
END;
$fn$;
REVOKE ALL ON FUNCTION public.shop_report_helpr_no_show(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shop_report_helpr_no_show(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.shop_review_tell_reviewee()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  o public.shop_orders%ROWTYPE;
  v_owner uuid;
  v_back boolean;
BEGIN
  IF NEW.is_seed OR NEW.reviewee_id IS NULL THEN
    RETURN NULL;
  END IF;
  IF public.is_test_subject(NEW.reviewee_id) OR (NEW.reviewer_id IS NOT NULL AND public.is_test_subject(NEW.reviewer_id)) THEN
    RETURN NULL;
  END IF;
  SELECT * INTO o FROM public.shop_orders WHERE id = NEW.order_id;
  SELECT owner_id INTO v_owner FROM public.shops WHERE id = NEW.shop_id;
  -- Has the reviewee already left theirs (the other side's row on this order)?
  v_back := EXISTS (SELECT 1 FROM public.shop_reviews r WHERE r.order_id = NEW.order_id AND r.reviewer_side <> NEW.reviewer_side);
  PERFORM public.declutter_notify(
    NEW.reviewee_id, 'info', 'You got a review',
    CASE WHEN v_back THEN 'See it on your order.'
         WHEN o.handed_over_at IS NOT NULL
           THEN format('Leave yours to see it now, or it shows on %s.',
                       to_char(((o.handed_over_at + interval '14 days') AT TIME ZONE 'America/Chicago')::date, 'FMMon FMDD'))
         ELSE 'Leave yours to see it now.' END,
    CASE WHEN NEW.reviewee_id = v_owner THEN '/shops/dashboard?order=' || o.id::text ELSE '/shops/orders?order=' || o.id::text END,
    NEW.reviewer_id);
  RETURN NULL;
END;
$fn$;
REVOKE ALL ON FUNCTION public.shop_review_tell_reviewee() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.shops_admin_refund_order(p_order_id uuid, p_reason text, p_note text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  o public.shop_orders;
  r public.shop_refunds;
  v_note text := btrim(COALESCE(p_note, ''));
BEGIN
  IF v_uid IS NULL OR NOT public.has_role(v_uid, 'admin') THEN
    RAISE EXCEPTION 'admin_only' USING ERRCODE = '42501';
  END IF;
  -- NEW (SHO-421): never on an order the admin is part of.
  IF EXISTS (SELECT 1 FROM public.shop_orders x WHERE x.id = p_order_id AND v_uid IN (x.buyer_id, x.seller_id)) THEN
    RAISE EXCEPTION 'own_case' USING ERRCODE = '42501', HINT = 'Another admin must decide this.';
  END IF;
  IF p_reason IS NULL OR p_reason NOT IN ('problem_shop_fault', 'problem_no_fault', 'problem_our_mistake', 'shop_removed') THEN
    RAISE EXCEPTION 'invalid_reason' USING ERRCODE = '22023';
  END IF;
  IF char_length(v_note) NOT BETWEEN 1 AND 500 THEN
    RAISE EXCEPTION 'invalid_note' USING ERRCODE = '22023', HINT = 'Say why, in under 500 characters.';
  END IF;
  o := public.shop_lock_open_charged_order(p_order_id, true);
  UPDATE public.shop_orders SET status = 'refunded', close_reason = 'admin_refunded', closed_at = now()
   WHERE id = o.id AND status = 'accepted';
  r := public.shop_write_refund(o.id, p_reason, v_note);
  IF p_reason = 'problem_shop_fault' THEN
    PERFORM public.shop_give_strike(o.seller_id, 'shop', 'problem_shop_fault', o.id);
  END IF;
  INSERT INTO public.admin_audit_log (admin_id, action, target_type, target_id, details)
  VALUES (v_uid, 'shops_admin_refund_order', 'shop_order', o.id::text,
          jsonb_build_object('reason', p_reason, 'note', v_note, 'refund_cents', r.refund_cents, 'refund_id', r.id));
  PERFORM public.declutter_notify(o.buyer_id, 'payment', 'Order refunded',
    format('%s: Louisiana Helpr refunded your order of %s for %s. $%s is on its way back to your card%s. Card refunds usually show up in 5 to 10 business days.',
           public.shop_order_shop_words(o.id), public.shop_order_item_words(o.id),
           to_char(o.ready_date, 'FMMonth FMDD'), to_char(r.refund_cents / 100.0, 'FM999999990.00'),
           CASE WHEN r.kept_cents > 0 THEN ', less the card cost' || CASE WHEN r.tax_kept_cents > 0 THEN ' and the sales tax on it' ELSE '' END ELSE '' END),
    '/shops/orders?order=' || o.id::text, o.seller_id);
  PERFORM public.declutter_notify(o.seller_id, 'warning', 'Order refunded',
    format('Louisiana Helpr refunded the order for %s to the buyer, so it is not paid out.', to_char(o.ready_date, 'FMMonth FMDD'))
      || CASE WHEN r.fee_policy = 'full_shop_pays_fee'
              THEN format(' The $%s card cost comes out of your next payout.', to_char(r.card_fee_cents / 100.0, 'FM999990.00')) ELSE '' END
      || CASE WHEN p_reason = 'problem_shop_fault' THEN ' It counts as a Shops strike.' ELSE '' END,
    '/shops/dashboard?order=' || o.id::text, o.buyer_id);
  RETURN jsonb_build_object('result', 'refunded', 'order_id', o.id, 'refund_id', r.id, 'refund_cents', r.refund_cents);
END;
$function$;
REVOKE ALL ON FUNCTION public.shops_admin_refund_order(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_admin_refund_order(uuid, text, text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.shops_buyer_cancel_order(p_order_id uuid, p_expect text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  o public.shop_orders;
  v_until timestamptz;
  v_free boolean;
  r public.shop_refunds;
  v_owed integer;
  v_delivery integer := 0;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  -- SHO-311 reverted in the landing train: who may cancel for a refund is a money rule, kept as it was (owner call).
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  IF p_expect IS NULL OR p_expect NOT IN ('free', 'late') THEN
    RAISE EXCEPTION 'invalid_expect' USING ERRCODE = '22023';
  END IF;
  -- 1. The row lock FIRST (the ready tap and the clock take the same lock).
  SELECT * INTO o FROM public.shop_orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND OR o.buyer_id IS DISTINCT FROM v_uid THEN
    RAISE EXCEPTION 'order_not_found' USING ERRCODE = 'PT404';
  END IF;
  o := public.shop_lock_open_charged_order(o.id, false);
  -- 2. ONE reading of the window, under the lock.
  v_until := public.shop_order_free_cancel_until(o.id);
  v_free := v_until IS NOT NULL AND now() < v_until;
  IF (p_expect = 'free') IS DISTINCT FROM v_free THEN
    RAISE EXCEPTION 'cancel_terms_changed' USING ERRCODE = '55000',
      HINT = 'The cancel-for-a-refund time for this order has changed. Look again before cancelling.';
  END IF;
  -- 3. Recorded on the order before commit; Stripe runs after it.
  IF v_free THEN
    UPDATE public.shop_orders SET status = 'refunded', close_reason = 'buyer_cancelled_free', closed_at = now()
     WHERE id = o.id AND status = 'accepted';
    r := public.shop_write_refund(o.id, 'buyer_cancelled', NULL);
    PERFORM public.shop_return_stock(o.id);
    PERFORM public.declutter_notify(o.seller_id, 'warning', 'Order cancelled',
      -- CHANGED (SHO-318): says the items went back into the shop's stock (shop_return_stock above).
      format('The buyer cancelled the order for %s inside your refund time. Don''t make it; the items went back into your stock.', to_char(o.ready_date, 'FMMonth FMDD')),
      '/shops/dashboard?order=' || o.id::text, o.buyer_id);
    PERFORM public.declutter_notify(o.buyer_id, 'payment', 'Order cancelled',
      -- CHANGED (SHO-314): the buyer's one name for the kept money, "a small card processing cost" (the dialog's
      -- words); the tax clause read as if the order's sales tax were kept.
      format('$%s is on its way back to your card. A small card processing cost isn''t refunded. Card refunds usually show up in 5 to 10 business days.',
             to_char(r.refund_cents / 100.0, 'FM999999990.00')),
      '/shops/orders?order=' || o.id::text, o.seller_id);
    RETURN jsonb_build_object('result', 'cancelled_free', 'order_id', o.id, 'refund_id', r.id, 'refund_cents', r.refund_cents);
  END IF;
  UPDATE public.shop_orders SET status = 'cancelled', close_reason = 'buyer_cancelled_late', closed_at = now()
   WHERE id = o.id AND status = 'accepted';
  v_owed := public.shop_owe_shop(o.id);
  -- NEW (SHO-309): a Helpr delivery nobody picked up yet goes back on its own (trg_shop_orders_close_helpr_task wrote
  -- the row during the UPDATE above), so the buyer's words and the answer say so instead of "nothing is refunded".
  SELECT COALESCE(d.refund_cents, 0) INTO v_delivery FROM public.shop_delivery_refunds d WHERE d.order_id = o.id;
  v_delivery := COALESCE(v_delivery, 0);
  PERFORM public.declutter_notify(o.seller_id, 'payment', 'Order cancelled late',
    -- CHANGED (SHO-318): says the shop doesn't hand it over.
    format('The buyer cancelled the order for %s after your refund time, so you are paid for it ($%s). You don''t need to hand it over.',
           to_char(o.ready_date, 'FMMonth FMDD'), to_char(v_owed / 100.0, 'FM999999990.00')),
    '/shops/dashboard?order=' || o.id::text, o.buyer_id);
  PERFORM public.declutter_notify(o.buyer_id, 'info', 'Order cancelled',
    -- CHANGED (SHO-309): with a delivery refund the order is not refunded, but the delivery money is.
    CASE WHEN v_delivery > 0
      THEN 'You cancelled after the shop''s cancel-for-a-refund time, so the order isn''t refunded and the shop is paid for it. Your delivery money is coming back separately.'
      ELSE 'You cancelled after the shop''s cancel-for-a-refund time, so nothing is refunded and the shop is paid.' END,
    '/shops/orders?order=' || o.id::text, o.seller_id);
  RETURN jsonb_build_object('result', 'cancelled_late', 'order_id', o.id, 'refund_id', NULL, 'refund_cents', 0,
                            'delivery_refund_cents', v_delivery);
END;
$function$;
REVOKE ALL ON FUNCTION public.shops_buyer_cancel_order(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_buyer_cancel_order(uuid, text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.shops_cancel_order_request(p_order_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  o public.shop_orders;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO o FROM public.shop_orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND OR o.buyer_id IS DISTINCT FROM v_uid THEN
    RAISE EXCEPTION 'order_not_found' USING ERRCODE = 'PT404';
  END IF;
  IF o.status = 'cancelled' THEN
    RETURN jsonb_build_object('result', 'already_cancelled', 'order_id', o.id);
  END IF;
  IF o.status IN ('accepted', 'handed_over') THEN
    RAISE EXCEPTION 'order_accepted' USING ERRCODE = '55000',
      HINT = 'The shop already accepted this order; its cancel policy applies.';
  END IF;
  IF o.status NOT IN ('awaiting_hold', 'held') THEN
    RAISE EXCEPTION 'order_not_open' USING ERRCODE = '55000';
  END IF;
  UPDATE public.shop_orders SET status = 'cancelled', close_reason = 'buyer_cancelled', closed_at = now() WHERE id = o.id;
  IF o.status = 'held' THEN
    PERFORM public.declutter_notify(o.seller_id, 'info', 'Order withdrawn',
      format('The buyer withdrew their order for %s before you answered.', to_char(o.ready_date, 'FMMonth FMDD')),
      '/shops/dashboard?order=' || o.id::text, o.buyer_id);
  END IF;
  RETURN jsonb_build_object('result', 'cancelled', 'order_id', o.id);
END;
$fn$;
REVOKE ALL ON FUNCTION public.shops_cancel_order_request(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_cancel_order_request(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.shops_cancel_preorder(p_order_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  o public.shop_orders;
  r public.shop_refunds;
  v_reason text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  -- No ban check and no switch check: cancelling only lets the buyer's money go (as shop-checkout's cancel, L91).
  SELECT * INTO o FROM public.shop_orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND OR o.buyer_id IS DISTINCT FROM v_uid OR o.preorder_item_id IS NULL THEN
    RAISE EXCEPTION 'order_not_found' USING ERRCODE = 'PT404';
  END IF;
  o := public.shop_lock_open_charged_order(o.id, false);
  IF EXISTS (SELECT 1 FROM public.shop_handovers h WHERE h.order_id = o.id AND h.ready_at IS NOT NULL) THEN
    RAISE EXCEPTION 'preorder_ready' USING ERRCODE = '55000',
      HINT = 'The shop already marked this order ready, so it can no longer be cancelled.';
  END IF;
  -- Money review 11-08: a cancel that lands after the sweep's own trigger is filed as the sweep would file it, so the
  -- shop carries the card fee: the goal-missed stamp is set (the sweep refunds every paid order of the item), or the
  -- late refund time (end of ready-by + 7, Louisiana time) has passed. Then a pushed date; else the buyer's own cancel.
  v_reason := CASE
    WHEN EXISTS (SELECT 1 FROM public.shop_items i WHERE i.id = o.preorder_item_id AND i.preorder_goal_missed_at IS NOT NULL)
      THEN 'preorder_goal_missed'
    WHEN ((o.ready_date + 8)::timestamp AT TIME ZONE 'America/Chicago') <= now() THEN 'preorder_shop_late'
    WHEN o.preorder_moved_at IS NOT NULL THEN 'preorder_date_moved'
    ELSE 'preorder_buyer_cancelled' END;
  UPDATE public.shop_orders SET status = 'refunded',
         close_reason = CASE WHEN v_reason = 'preorder_buyer_cancelled' THEN 'preorder_cancelled' ELSE v_reason END,
         closed_at = now()
   WHERE id = o.id AND status = 'accepted';
  r := public.shop_write_refund(o.id, v_reason, NULL);
  PERFORM public.declutter_notify(o.seller_id, 'warning', 'Preorder cancelled',
    -- Money review (S2-019 should-fix 1): the shop is told it carries the card processing cost on this refund.
    format('A buyer cancelled their preorder for %s. They get a full refund, and the small card processing cost comes out of your next payout.', to_char(o.ready_date, 'FMMonth FMDD')), '/shops/dashboard?order=' || o.id::text, o.buyer_id);
  PERFORM public.declutter_notify(o.buyer_id, 'payment', 'Preorder cancelled',
    format('$%s is on its way back to your card%s. Card refunds usually show up in 5 to 10 business days.',
           to_char(r.refund_cents / 100.0, 'FM999999990.00'),
           CASE WHEN r.kept_cents > 0 THEN ', less what the card company kept' ELSE '' END
           || CASE WHEN r.tax_kept_cents > 0 THEN ' and the sales tax on it' ELSE '' END),
    '/shops/orders?order=' || o.id::text, o.seller_id);
  RETURN jsonb_build_object('result', 'cancelled', 'order_id', o.id, 'refund_id', r.id, 'refund_cents', r.refund_cents);
END;
$fn$;
REVOKE ALL ON FUNCTION public.shops_cancel_preorder(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_cancel_preorder(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.shops_decline_order(p_order_id uuid, p_reason text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  o public.shop_orders;
  v_reason text := NULLIF(btrim(COALESCE(p_reason, '')), '');
  v_leak text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  IF char_length(v_reason) > 200 THEN
    RAISE EXCEPTION 'invalid_reason' USING ERRCODE = '22023', HINT = 'Keep the reason under 200 characters.';
  END IF;
  v_leak := public.contact_leak_reason(v_reason);
  IF v_leak IS NOT NULL THEN
    RAISE EXCEPTION USING ERRCODE = 'check_violation',
      MESSAGE = v_leak || ' in the reason. Keep phone numbers, emails and websites out; Louisiana Helpr does not allow contact details in Shops.';
  END IF;
  SELECT * INTO o FROM public.shop_orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND OR o.seller_id IS DISTINCT FROM v_uid THEN
    RAISE EXCEPTION 'order_not_found' USING ERRCODE = 'PT404';
  END IF;
  IF o.status = 'declined' THEN
    RETURN jsonb_build_object('result', 'already_declined', 'order_id', o.id);
  END IF;
  IF o.status <> 'held' THEN
    RAISE EXCEPTION 'order_not_open' USING ERRCODE = '55000', HINT = 'This order is no longer waiting for an answer.';
  END IF;
  UPDATE public.shop_orders SET status = 'declined', close_reason = 'declined', decline_reason = v_reason, closed_at = now()
   WHERE id = o.id;
  PERFORM public.declutter_notify(o.buyer_id, 'info', 'Order declined',
    'The shop could not take this order. Nothing was charged, and the hold on your card is released.'
      || CASE WHEN v_reason IS NOT NULL THEN ' Their note: ' || v_reason ELSE '' END,
    '/shops/orders?order=' || o.id::text, o.seller_id);
  RETURN jsonb_build_object('result', 'declined', 'order_id', o.id);
END;
$fn$;
REVOKE ALL ON FUNCTION public.shops_decline_order(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_decline_order(uuid, text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.shops_mark_handed_over(p_order_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  o public.shop_orders;
  h public.shop_handovers;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO o FROM public.shop_orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND OR o.seller_id IS DISTINCT FROM v_uid THEN
    RAISE EXCEPTION 'order_not_found' USING ERRCODE = 'PT404';
  END IF;
  IF o.status = 'handed_over' THEN
    RETURN jsonb_build_object('result', 'already_handed_over', 'order_id', o.id);
  END IF;
  IF o.status <> 'accepted' OR o.captured_at IS NULL THEN
    RAISE EXCEPTION 'order_not_charged_yet' USING ERRCODE = '55000',
      HINT = 'The buyer''s card is not charged yet, so this order cannot be handed over.';
  END IF;
  -- S015 (Shops audit 11-12): on a Helpr-delivered order the Helpr's drop-off is the handover (the buyer's or the
  -- task's confirm completes it), so the shop's own "Handed over" tap would start the 48-hour auto-pay even if the
  -- Helpr never delivered. Refused, unless no Helpr took it and it became a pickup (helpr_unfilled_at).
  IF o.fulfillment = 'helpr_delivers' AND o.helpr_unfilled_at IS NULL THEN
    RAISE EXCEPTION 'helpr_delivers_handover' USING ERRCODE = '55000',
      HINT = 'A Helpr delivers this order. It finishes when the buyer has it, so there is nothing to mark.';
  END IF;
  IF o.handover_mode = 'porch' THEN
    RAISE EXCEPTION 'porch_uses_photo' USING ERRCODE = '22023',
      HINT = 'This order is left out for pickup. Take the ready photo instead; it tells the buyer.';
  END IF;
  -- SHO-376 reverted in the landing train: an early handover starts the payout clock early, a money-timing change
  -- for the owner to decide. Every order (preorders too) still waits for its ready date, as on origin/main.
  IF public.shop_local_today() < o.ready_date THEN
    RAISE EXCEPTION 'not_ready_date_yet' USING ERRCODE = '55000',
      HINT = 'You can mark it handed over from the ready date on.';
  END IF;
  SELECT * INTO h FROM public.shop_handovers WHERE order_id = o.id;
  IF h.problem_at IS NOT NULL THEN
    RAISE EXCEPTION 'problem_open' USING ERRCODE = '55000',
      HINT = 'The buyer reported a problem with this order. Louisiana Helpr looks at it before anyone is paid.';
  END IF;
  IF h.shop_confirmed_at IS NOT NULL THEN
    RETURN jsonb_build_object('result', 'already_marked', 'order_id', o.id);
  END IF;
  INSERT INTO public.shop_handovers (order_id, shop_confirmed_at) VALUES (o.id, now())
  ON CONFLICT (order_id) DO UPDATE SET shop_confirmed_at = now()
   WHERE public.shop_handovers.shop_confirmed_at IS NULL AND public.shop_handovers.confirmed_at IS NULL;
  -- S017 (Shops audit 11-12): a service is "done" ("It's done" / "Something's wrong"), a shop delivery "delivered".
  PERFORM public.declutter_notify(o.buyer_id, 'payment',
    CASE WHEN public.shop_order_is_service(o.id) THEN 'The shop says the work is done' ELSE 'The shop says you have your order' END,
    CASE
      WHEN public.shop_order_is_service(o.id) THEN
        format('The shop marked your order for %s as done. If it is, tap "It''s done". If something''s wrong, tap "Something''s wrong" within 48 hours; after that the shop is paid.',
               to_char(o.ready_date, 'FMMonth FMDD'))
      WHEN o.fulfillment = 'shop_delivers' THEN
        format('The shop marked your order for %s as delivered. If you have it, tap "I got it". If you didn''t get it, tap "I didn''t get it" within 48 hours; after that the shop is paid.',
               to_char(o.ready_date, 'FMMonth FMDD'))
      ELSE
        format('The shop marked your order for %s as handed over. If you have it, tap "I got it". If you didn''t get it, tap "I didn''t get it" within 48 hours; after that the shop is paid.',
               to_char(o.ready_date, 'FMMonth FMDD'))
    END,
    '/shops/orders?order=' || o.id::text, o.seller_id);
  RETURN jsonb_build_object('result', 'marked', 'order_id', o.id);
END;
$fn$;
REVOKE ALL ON FUNCTION public.shops_mark_handed_over(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_mark_handed_over(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.shops_mark_ready(p_order_id uuid, p_photo_path text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  o public.shop_orders;
  v_was_ready timestamptz;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO o FROM public.shop_orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND OR o.seller_id IS DISTINCT FROM v_uid THEN
    RAISE EXCEPTION 'order_not_found' USING ERRCODE = 'PT404';
  END IF;
  IF o.status = 'handed_over' THEN
    RETURN jsonb_build_object('result', 'already_handed_over', 'order_id', o.id);
  END IF;
  IF o.status <> 'accepted' OR o.captured_at IS NULL THEN
    RAISE EXCEPTION 'order_not_charged_yet' USING ERRCODE = '55000',
      HINT = 'The buyer''s card is not charged yet. Mark the order ready once it is.';
  END IF;
  IF p_photo_path IS NULL AND o.handover_mode = 'in_person' THEN
    NULL;  -- in person: the photo is optional
  ELSIF p_photo_path IS NULL
     OR split_part(p_photo_path, '/', 1) IS DISTINCT FROM v_uid::text
     OR split_part(p_photo_path, '/', 2) IS DISTINCT FROM 'shops'
     OR split_part(p_photo_path, '/', 3) IS DISTINCT FROM 'handover'
     OR split_part(p_photo_path, '/', 4) IS DISTINCT FROM o.id::text
     OR split_part(p_photo_path, '/', 5) = ''
     OR split_part(p_photo_path, '/', 6) <> ''
     OR NOT EXISTS (SELECT 1 FROM storage.objects so WHERE so.bucket_id = 'shop-handover' AND so.name = p_photo_path) THEN
    RAISE EXCEPTION 'photo_not_uploaded' USING ERRCODE = '22023', HINT = 'Take a photo of the order first.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.shop_handovers h WHERE h.order_id = o.id AND h.problem_at IS NOT NULL) THEN
    RAISE EXCEPTION 'problem_open' USING ERRCODE = '55000',
      HINT = 'The buyer reported a problem with this order. Louisiana Helpr looks at it before anyone is paid.';
  END IF;
  SELECT h.ready_at INTO v_was_ready FROM public.shop_handovers h WHERE h.order_id = o.id;
  -- A retake replaces the photo but keeps the first ready time (the clock never moves later) and tells nobody again.
  INSERT INTO public.shop_handovers (order_id, ready_photo_path, ready_at) VALUES (o.id, p_photo_path, now())
  ON CONFLICT (order_id) DO UPDATE
    SET ready_photo_path = COALESCE(EXCLUDED.ready_photo_path, public.shop_handovers.ready_photo_path),
        ready_at = COALESCE(public.shop_handovers.ready_at, EXCLUDED.ready_at)
   WHERE public.shop_handovers.confirmed_at IS NULL;
  IF v_was_ready IS NOT NULL THEN
    RETURN jsonb_build_object('result', 'ready', 'order_id', o.id);
  END IF;
  -- H5 review note: the ready notice says the buyer's 48 hours. Left out, they run from the later of this photo and
  -- the start of the ready date (shop_handover_sweep (a)), so the notice names that exact moment, Louisiana time.
  PERFORM public.declutter_notify(o.buyer_id, 'payment', 'Your order is ready',
    -- CHANGED (SHO-489): starts with the shop's name and quotes the item.
    public.shop_order_shop_words(o.id) || ': ' || CASE WHEN o.handover_mode = 'porch'
      THEN format('Your order of %s for %s is left out for you. Tap "I got it" when you have it. If it isn''t there, tap "I didn''t get it" by %s; after that the shop is paid.',
                  public.shop_order_item_words(o.id), to_char(o.ready_date, 'FMMonth FMDD'),
                  to_char((greatest(now(), (o.ready_date::timestamp AT TIME ZONE 'America/Chicago')) + interval '48 hours') AT TIME ZONE 'America/Chicago',
                          'FMDay, FMMonth FMDD at FMHH12:MI AM'))
      -- S017 (Shops audit 11-12): a service, a shop delivery or a Helpr delivery is not "ready to pick up at the shop".
      WHEN public.shop_order_is_service(o.id) THEN format('The shop is ready for your order of %s for %s. Once the work is done, tap "It''s done". Once the shop marks it done, you have 48 hours to tap "Something''s wrong" if it isn''t; after that the shop is paid.', public.shop_order_item_words(o.id), to_char(o.ready_date, 'FMMonth FMDD'))
      WHEN o.fulfillment = 'shop_delivers' THEN format('Your order of %s for %s is ready, and the shop will deliver it. Tap "I got it" when you have it. Once the shop marks it delivered, you have 48 hours to tap "I didn''t get it" if you don''t have it; after that the shop is paid.', public.shop_order_item_words(o.id), to_char(o.ready_date, 'FMMonth FMDD'))
      WHEN o.fulfillment = 'helpr_delivers' AND o.helpr_unfilled_at IS NULL THEN format('Your order of %s for %s is ready, and a Helpr will deliver it.', public.shop_order_item_words(o.id), to_char(o.ready_date, 'FMMonth FMDD'))
      ELSE format('Your order of %s for %s is ready to pick up at the shop. Tap "I got it" when you have it. Once the shop marks it handed over, you have 48 hours to tap "I didn''t get it" if you don''t have it; after that the shop is paid.', public.shop_order_item_words(o.id), to_char(o.ready_date, 'FMMonth FMDD'))
    END,
    '/shops/orders?order=' || o.id::text, o.seller_id);
  RETURN jsonb_build_object('result', 'ready', 'order_id', o.id);
END;
$fn$;
REVOKE ALL ON FUNCTION public.shops_mark_ready(p_order_id uuid, p_photo_path text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_mark_ready(p_order_id uuid, p_photo_path text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.shops_push_preorder_date(p_item_id uuid, p_new_ready_by date)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  i public.shop_items;
  o record;
  v_n integer := 0;
BEGIN
  PERFORM public.require_feature('shops');
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO i FROM public.shop_items WHERE id = p_item_id FOR UPDATE;
  IF NOT FOUND OR i.owner_id IS DISTINCT FROM v_uid THEN
    RAISE EXCEPTION 'item_not_found' USING ERRCODE = 'PT404';
  END IF;
  IF i.preorder_ready_by IS NULL OR i.preorder_goal_missed_at IS NOT NULL THEN
    RAISE EXCEPTION 'not_a_preorder' USING ERRCODE = '55000', HINT = 'This item has no running preorder.';
  END IF;
  IF i.preorder_moved_at IS NOT NULL THEN
    RAISE EXCEPTION 'preorder_already_moved' USING ERRCODE = '55000', HINT = 'The ready-by date can be moved only once.';
  END IF;
  IF ((i.preorder_ready_by + 8)::timestamp AT TIME ZONE 'America/Chicago') <= now() THEN
    RAISE EXCEPTION 'preorder_too_late' USING ERRCODE = '55000', HINT = 'It is too late to move this date.';
  END IF;
  IF p_new_ready_by IS NULL OR p_new_ready_by <= i.preorder_ready_by OR p_new_ready_by > i.preorder_ready_by + 30
     OR p_new_ready_by - i.preorder_set_on > 150 THEN
    RAISE EXCEPTION 'preorder_push_range' USING ERRCODE = '22023', HINT = 'Move it later by at most 30 days.';
  END IF;
  UPDATE public.shop_items SET preorder_ready_by = p_new_ready_by, preorder_moved_at = now(),
                               preorder_late_warned_at = NULL, updated_at = now()
   WHERE id = i.id;
  FOR o IN
    SELECT so.id, so.buyer_id FROM public.shop_orders so
     WHERE so.preorder_item_id = i.id AND so.status IN ('held', 'accepted')
     ORDER BY so.id FOR UPDATE
  LOOP
    UPDATE public.shop_orders SET ready_date = p_new_ready_by, preorder_moved_at = now() WHERE id = o.id;
    PERFORM public.declutter_notify(o.buyer_id, 'payment', 'Preorder date moved',
      format('The shop moved "%s" to ready by %s. If that does not work for you, cancel it from your order for a full refund.',
             i.title, to_char(p_new_ready_by, 'FMMonth FMDD')),
      '/shops/orders?order=' || o.id::text, v_uid);
    v_n := v_n + 1;
  END LOOP;
  RETURN jsonb_build_object('result', 'moved', 'item_id', i.id, 'ready_by', p_new_ready_by, 'orders', v_n);
END;
$fn$;
REVOKE ALL ON FUNCTION public.shops_push_preorder_date(uuid, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_push_preorder_date(uuid, date) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.shops_report_digital_problem(p_order_id uuid, p_reason text, p_note text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  o public.shop_orders;
  a record;
  v_note text := btrim(COALESCE(p_note, ''));
  v_leak text;
  v_label text;
BEGIN
  -- SHO-004: Shops off still lets the buyer report a paid download inside its 72-hour window (a refund path).
  IF NOT public.feature_enabled_for('shops') AND NOT EXISTS (
       SELECT 1 FROM public.shop_orders so
        WHERE so.id = p_order_id AND v_uid IS NOT NULL AND so.buyer_id = v_uid
          AND so.status = 'accepted' AND so.captured_at IS NOT NULL
          AND so.captured_at + interval '72 hours' > now()) THEN
    PERFORM public.require_feature('shops');
  END IF;
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  v_label := CASE p_reason WHEN 'broken' THEN 'The file is broken or will not open'
                           WHEN 'not_as_described' THEN 'The file is not what the listing described' END;
  IF v_label IS NULL THEN
    RAISE EXCEPTION 'invalid_reason' USING ERRCODE = '22023';
  END IF;
  IF char_length(v_note) NOT BETWEEN 1 AND 500 THEN
    RAISE EXCEPTION 'invalid_note' USING ERRCODE = '22023', HINT = 'Say what is wrong, in under 500 characters.';
  END IF;
  v_leak := public.contact_leak_reason(v_note);
  IF v_leak IS NOT NULL THEN
    RAISE EXCEPTION USING ERRCODE = 'check_violation',
      MESSAGE = v_leak || ' in the note. Keep phone numbers, emails and websites out; Louisiana Helpr does not allow contact details in Shops.';
  END IF;
  SELECT * INTO o FROM public.shop_orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND OR o.buyer_id IS DISTINCT FROM v_uid OR NOT o.is_digital THEN
    RAISE EXCEPTION 'order_not_found' USING ERRCODE = 'PT404';
  END IF;
  IF o.status <> 'accepted' OR o.captured_at IS NULL OR o.captured_at + interval '72 hours' <= now() THEN
    RAISE EXCEPTION 'order_not_open' USING ERRCODE = '55000',
      HINT = 'A problem with a download can be reported in the 72 hours after you buy it. After that, contact support.';
  END IF;
  -- SHO-354: one report per order. The order row lock above serializes two taps; a second report notifies nobody.
  IF EXISTS (SELECT 1 FROM public.shop_handovers h WHERE h.order_id = o.id AND h.problem_at IS NOT NULL) THEN
    RAISE EXCEPTION 'already_reported' USING ERRCODE = '55000',
      HINT = 'You already reported this. Louisiana Helpr is looking at it.';
  END IF;
  -- NEW (SHO-255 review): a report the buyer took back (shops_withdraw_problem) is not sent again. The withdraw clears
  -- problem_at and leaves a download open for its 72-hour sweep, so without this a buyer could report, take it back and
  -- report again, each time telling the shop and every admin.
  IF EXISTS (SELECT 1 FROM public.shop_handovers h WHERE h.order_id = o.id AND h.problem_withdrawn_at IS NOT NULL) THEN
    RAISE EXCEPTION 'withdrawn_report' USING ERRCODE = '55000',
      HINT = 'You took this report back, so it can''t be sent again. To tell us more, contact support.';
  END IF;
  INSERT INTO public.shop_handovers (order_id, problem_at, problem_note) VALUES (o.id, now(), v_label || ': ' || v_note)
  ON CONFLICT (order_id) DO UPDATE SET problem_at = COALESCE(public.shop_handovers.problem_at, now()),
                                       problem_note = COALESCE(public.shop_handovers.problem_note, EXCLUDED.problem_note);
  PERFORM public.declutter_notify(o.seller_id, 'warning', 'Problem reported with a download',
    v_label || '. Louisiana Helpr will look at it before anyone is paid. To tell our team your side, contact Louisiana Helpr support.',
    '/shops/dashboard?order=' || o.id::text, o.buyer_id);
  -- Every admin is told; test data never reaches one (owner rule).
  IF NOT (o.is_seed OR public.is_test_subject(o.buyer_id) OR public.is_test_subject(o.seller_id)) THEN
    FOR a IN SELECT DISTINCT ur.user_id FROM public.user_roles ur WHERE ur.role = 'admin' LOOP
      PERFORM public.declutter_notify(a.user_id, 'warning', 'Shops download problem reported',
        'A buyer says a paid Shops download is broken or not as described. The shop''s payout is held until you decide it.', '/admin?view=shops');  -- CHANGED (SHO-449)
    END LOOP;
  END IF;
  RETURN jsonb_build_object('result', 'reported', 'order_id', o.id);
END;
$fn$;
REVOKE ALL ON FUNCTION public.shops_report_digital_problem(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_report_digital_problem(uuid, text, text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.shops_report_no_show(p_order_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  o public.shop_orders;
  v_owed integer;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO o FROM public.shop_orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND OR o.seller_id IS DISTINCT FROM v_uid THEN
    RAISE EXCEPTION 'order_not_found' USING ERRCODE = 'PT404';
  END IF;
  o := public.shop_lock_open_charged_order(o.id, false);
  -- S004 (Shops audit 11-12, High): a Helpr-delivered order's handover is the Helpr's drop-off, not the buyer coming
  -- to the shop, so the shop can never call it the buyer's no-show (a Helpr who never came would strike the buyer and
  -- pay the shop). Only an order that fell back to pickup (no Helpr took it: helpr_unfilled_at) can be one.
  IF o.fulfillment = 'helpr_delivers' AND o.helpr_unfilled_at IS NULL THEN
    RAISE EXCEPTION 'helpr_delivery_no_show' USING ERRCODE = '55000',
      HINT = 'A Helpr delivers this order, so it can''t be a buyer no-show. If the Helpr didn''t come, report it on the order.';
  END IF;
  IF o.handover_mode <> 'in_person' THEN
    RAISE EXCEPTION 'not_in_person' USING ERRCODE = '55000',
      HINT = 'A left-out order cannot be a no-show; it finishes on its own after the ready date.';
  END IF;
  -- Only an order the shop marked ready (/code-review of shops-m3-v1 #2): a shop
  -- that never said "it's ready" cannot say the buyer failed to come for it.
  -- S049 (Shops audit 11-12): a service or at-home order has no ready tap (its step is "Mark complete"), so it can be a
  -- no-show without one, once its day is over (checked below), as a goods order needs its ready mark.
  IF NOT public.shop_order_is_service(o.id)
     AND NOT EXISTS (SELECT 1 FROM public.shop_handovers h WHERE h.order_id = o.id AND h.ready_at IS NOT NULL) THEN
    RAISE EXCEPTION 'not_ready' USING ERRCODE = '55000',
      HINT = 'Mark the order ready first. A no-show can only be reported for an order you had ready.';
  END IF;
  -- CHANGED (SHO-260, 12-03): the shop said it handed the order over, so it can't now say the buyer never came. If the
  -- buyer says they didn't get it, that is a problem report Louisiana Helpr decides.
  IF EXISTS (SELECT 1 FROM public.shop_handovers h WHERE h.order_id = o.id AND h.shop_confirmed_at IS NOT NULL) THEN
    RAISE EXCEPTION 'already_marked_handed_over' USING ERRCODE = '55000',
      HINT = 'You said you handed it over. If the buyer says they didn''t get it, Louisiana Helpr decides.';
  END IF;
  IF now() < ((o.ready_date + 1)::timestamp AT TIME ZONE 'America/Chicago') THEN
    RAISE EXCEPTION 'too_early_for_no_show' USING ERRCODE = '55000',
      HINT = 'You can report a no-show once the ready date is over.';
  END IF;
  -- (SHO-191, 12-03): an order accepted after its ready date ended can't be the buyer's no-show; the buyer
  -- could not have come on a day that was over before the shop said yes. (Accepted that morning is fine.)
  IF o.accepted_at >= ((o.ready_date + 1)::timestamp AT TIME ZONE 'America/Chicago') THEN
    RAISE EXCEPTION 'accepted_after_ready_date' USING ERRCODE = '55000',
      HINT = 'This order was accepted after its ready date, so it can''t be a no-show. Cancel it so the buyer is refunded.';
  END IF;
  UPDATE public.shop_orders SET status = 'cancelled', close_reason = 'buyer_no_show', closed_at = now()
   WHERE id = o.id AND status = 'accepted';
  v_owed := public.shop_owe_shop(o.id);
  PERFORM public.shop_give_strike(o.buyer_id, 'buyer', 'buyer_no_show', o.id);
  -- Delivery (20261106180902): a shop-delivered order was not received, not "not picked up".
  PERFORM public.declutter_notify(o.buyer_id, 'warning',
    CASE WHEN public.shop_order_is_service(o.id) THEN 'Missed appointment' WHEN o.fulfillment = 'shop_delivers' THEN 'Missed delivery' ELSE 'Missed pickup' END,
    CASE WHEN public.shop_order_is_service(o.id) THEN
      -- S049: a service's words (no pickup, nothing delivered).
      format('The shop says you weren''t there for your order on %s. A missed appointment counts as a late cancel: nothing is refunded and the shop is paid. If you were there, contact Louisiana Helpr support.',
             to_char(o.ready_date, 'FMMonth FMDD'))
    WHEN o.fulfillment = 'shop_delivers' THEN
      -- S019 (Shops audit 11-12): the words read backwards ("says you didn't receive it ... if you did receive it").
      format('The shop says you weren''t there for the delivery of your order for %s. A missed delivery counts as a late cancel: nothing is refunded and the shop is paid. If you were there, contact Louisiana Helpr support.',
             to_char(o.ready_date, 'FMMonth FMDD'))
    ELSE
      format('The shop says you did not pick up your order for %s. A missed pickup counts as a late cancel: nothing is refunded and the shop is paid. If you did pick it up, contact Louisiana Helpr support.',
             to_char(o.ready_date, 'FMMonth FMDD'))
    END,
    '/shops/orders?order=' || o.id::text, o.seller_id);
  PERFORM public.declutter_notify(o.seller_id, 'payment', 'No-show recorded',
    format('You are paid for the order ($%s).', to_char(v_owed / 100.0, 'FM999999990.00')),
    '/shops/dashboard?order=' || o.id::text, o.buyer_id);
  RETURN jsonb_build_object('result', 'no_show', 'order_id', o.id, 'refund_id', NULL, 'refund_cents', 0);
END;
$fn$;
REVOKE ALL ON FUNCTION public.shops_report_no_show(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_report_no_show(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.shops_report_not_received(p_order_id uuid, p_note text, p_photo_path text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  o public.shop_orders;
  h public.shop_handovers;
  a record;
  v_note text := btrim(COALESCE(p_note, ''));
  v_leak text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  IF char_length(v_note) NOT BETWEEN 1 AND 500 THEN
    RAISE EXCEPTION 'invalid_note' USING ERRCODE = '22023', HINT = 'Say what happened, in under 500 characters.';
  END IF;
  v_leak := public.contact_leak_reason(v_note);
  IF v_leak IS NOT NULL THEN
    RAISE EXCEPTION USING ERRCODE = 'check_violation',
      MESSAGE = v_leak || ' in the note. Keep phone numbers, emails and websites out; Louisiana Helpr does not allow contact details in Shops.';
  END IF;
  SELECT * INTO o FROM public.shop_orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND OR o.buyer_id IS DISTINCT FROM v_uid THEN
    RAISE EXCEPTION 'order_not_found' USING ERRCODE = 'PT404';
  END IF;
  SELECT * INTO h FROM public.shop_handovers WHERE order_id = o.id FOR UPDATE;
  -- Open: a charged order not handed over yet, from its ready date (or the
  -- shop's ready tap). Once the buyer said "I got it" or the clock finished it,
  -- the order is final.
  IF (o.status = 'accepted' AND o.captured_at IS NOT NULL
      AND (public.shop_local_today() >= o.ready_date OR h.ready_at IS NOT NULL)) IS NOT TRUE THEN
    RAISE EXCEPTION 'order_not_open' USING ERRCODE = '55000',
      HINT = 'Only a paid order that is due and not picked up can be reported here.';
  END IF;
  -- NEW (SHO-255 review): a report the buyer took back is not sent again. A pickup or delivery is finished by the
  -- withdraw (shops_confirm_pickup), so this only matters for a download, which the withdraw leaves open for its sweep.
  IF h.problem_withdrawn_at IS NOT NULL THEN
    RAISE EXCEPTION 'withdrawn_report' USING ERRCODE = '55000',
      HINT = 'You took this report back, so it can''t be sent again. To tell us more, contact support.';
  END IF;
  -- NEW (S018): the photo, when given, is the caller's own uploaded problem photo for THIS order (exactly
  -- <buyer>/shops/problem/<order>/<file>, the shop-handover bucket).
  IF p_photo_path IS NOT NULL AND NOT (array_length(string_to_array(p_photo_path, '/'), 1) = 5
       AND split_part(p_photo_path, '/', 1) = v_uid::text
       AND split_part(p_photo_path, '/', 2) = 'shops'
       AND split_part(p_photo_path, '/', 3) = 'problem'
       AND split_part(p_photo_path, '/', 4) = o.id::text
       AND split_part(p_photo_path, '/', 5) <> ''
       AND char_length(p_photo_path) <= 300
       AND EXISTS (SELECT 1 FROM storage.objects so WHERE so.bucket_id = 'shop-handover' AND so.name = p_photo_path)) THEN
    RAISE EXCEPTION 'photo_not_uploaded' USING ERRCODE = '22023', HINT = 'That photo didn''t finish uploading. Try again.';
  END IF;
  -- The photo goes on the row only when this report opens the problem (an open problem keeps its own note and photo).
  INSERT INTO public.shop_handovers (order_id, problem_at, problem_note, problem_photo_path) VALUES (o.id, now(), v_note, p_photo_path)
  ON CONFLICT (order_id) DO UPDATE SET problem_at = COALESCE(public.shop_handovers.problem_at, now()),
                                       problem_note = COALESCE(public.shop_handovers.problem_note, EXCLUDED.problem_note),
                                       problem_photo_path = CASE WHEN public.shop_handovers.problem_at IS NULL
                                                                 THEN EXCLUDED.problem_photo_path
                                                                 ELSE public.shop_handovers.problem_photo_path END;
  -- S017 (Shops audit 11-12): a service has no pickup, and a delivery is not picked up.
  PERFORM public.declutter_notify(o.seller_id, 'warning',
    CASE WHEN public.shop_order_is_service(o.id) THEN 'Problem reported'
         WHEN o.fulfillment IN ('shop_delivers', 'helpr_delivers') THEN 'Delivery problem reported'
         ELSE 'Pickup problem reported' END,
    CASE WHEN public.shop_order_is_service(o.id) THEN
      format('The buyer says something is wrong with the order for %s. Louisiana Helpr will look at it before anyone is paid.',
             to_char(o.ready_date, 'FMMonth FMDD'))
    ELSE
      format('The buyer says they did not get the order for %s. Louisiana Helpr will look at it before anyone is paid.',
             to_char(o.ready_date, 'FMMonth FMDD'))
    END,
    '/shops/dashboard?order=' || o.id::text, o.buyer_id);
  -- Every admin is told (as Declutter's problem reports, 20261017055502): the money waits for them.
  -- NEW (S048): test data never reaches one (owner rule), the same explicit skip as the download alert (20261108185110).
  IF NOT (o.is_seed OR public.is_test_subject(o.buyer_id) OR public.is_test_subject(o.seller_id)) THEN
    FOR a IN SELECT DISTINCT ur.user_id FROM public.user_roles ur WHERE ur.role = 'admin' LOOP
      -- CHANGED (SHO-292): the alert names what went wrong: a service, a delivery or a pickup (it said pickup for all).
      PERFORM public.declutter_notify(a.user_id, 'warning',
        CASE WHEN public.shop_order_is_service(o.id) THEN 'Shops service problem reported'
             WHEN o.fulfillment IN ('shop_delivers', 'helpr_delivers') THEN 'Shops delivery problem reported'
             ELSE 'Shops pickup problem reported' END,
        CASE WHEN public.shop_order_is_service(o.id)
               THEN 'A buyer says something is wrong with a paid Shops service. The shop''s payout is held until you decide it.'
             WHEN o.fulfillment IN ('shop_delivers', 'helpr_delivers')
               THEN 'A buyer says they did not get a paid Shops delivery. The shop''s payout is held until you decide it.'
             ELSE 'A buyer says they did not get a paid Shops order. The shop''s payout is held until you decide it.' END,
        '/admin?view=shops');
    END LOOP;
  END IF;
  RETURN jsonb_build_object('result', 'reported', 'order_id', o.id);
END;
$fn$;
REVOKE ALL ON FUNCTION public.shops_report_not_received(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_report_not_received(uuid, text, text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.shops_shop_cancel_order(p_order_id uuid, p_reason text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  o public.shop_orders;
  r public.shop_refunds;
  v_reason text := NULLIF(btrim(COALESCE(p_reason, '')), '');
  v_leak text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  IF char_length(v_reason) > 200 THEN
    RAISE EXCEPTION 'invalid_reason' USING ERRCODE = '22023', HINT = 'Keep the reason under 200 characters.';
  END IF;
  v_leak := public.contact_leak_reason(v_reason);
  IF v_leak IS NOT NULL THEN
    RAISE EXCEPTION USING ERRCODE = 'check_violation',
      MESSAGE = v_leak || ' in the reason. Keep phone numbers, emails and websites out; Louisiana Helpr does not allow contact details in Shops.';
  END IF;
  SELECT * INTO o FROM public.shop_orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND OR o.seller_id IS DISTINCT FROM v_uid THEN
    RAISE EXCEPTION 'order_not_found' USING ERRCODE = 'PT404';
  END IF;
  o := public.shop_lock_open_charged_order(o.id, false);
  UPDATE public.shop_orders SET status = 'refunded', close_reason = 'shop_cancelled', decline_reason = v_reason, closed_at = now()
   WHERE id = o.id AND status = 'accepted';
  r := public.shop_write_refund(o.id, 'shop_cancelled', v_reason);
  PERFORM public.shop_return_stock(o.id);
  PERFORM public.shop_give_strike(o.seller_id, 'shop', 'shop_cancelled', o.id);
  PERFORM public.declutter_notify(o.buyer_id, 'payment', 'Order cancelled by the shop',
    format('%s: your order of %s for %s was cancelled by the shop. All $%s is on its way back to your card; card refunds usually show up in 5 to 10 business days.',
           public.shop_order_shop_words(o.id), public.shop_order_item_words(o.id),
           to_char(o.ready_date, 'FMMonth FMDD'), to_char(r.refund_cents / 100.0, 'FM999999990.00'))
      || CASE WHEN v_reason IS NOT NULL THEN ' Their note: ' || v_reason ELSE '' END,
    '/shops/orders?order=' || o.id::text, o.seller_id);
  PERFORM public.declutter_notify(o.seller_id, 'warning', 'Order cancelled',
    -- CHANGED (S010 leftover, F089 plain words, no number): the same words as the shop's cancel dialog.
    'You cancelled an accepted order. The buyer gets everything back, the card processing cost comes out of your next payout, and it counts as a Shops strike.',
    '/shops/dashboard?order=' || o.id::text, o.buyer_id);
  RETURN jsonb_build_object('result', 'cancelled', 'order_id', o.id, 'refund_id', r.id, 'refund_cents', r.refund_cents);
END;
$fn$;
REVOKE ALL ON FUNCTION public.shops_shop_cancel_order(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_shop_cancel_order(uuid, text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.sweep_needs_you_reminders(p_now timestamptz DEFAULT now())
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  r record;
  v_sent integer := 0;
  v_rung smallint;
  v_day_start timestamptz := date_trunc('day', p_now AT TIME ZONE 'America/Chicago') AT TIME ZONE 'America/Chicago';
  v_by text;
  v_title text;
  v_body text;
  -- CHANGED (SHO-226): the last half hour before quiet hours (8:20 to 8:50 PM Louisiana time), and when they end.
  v_last_call boolean := (p_now AT TIME ZONE 'America/Chicago')::time >= time '20:20';
  v_night_end timestamptz := (((p_now AT TIME ZONE 'America/Chicago')::date + 1) + time '08:00') AT TIME ZONE 'America/Chicago';
BEGIN
  IF public.needs_you_reminder_quiet(p_now) THEN
    RETURN 0;
  END IF;

  FOR r IN
    -- An open offer: the side it waits on answers by respond_by.
    SELECT 'offer'::text AS step, o.id AS ref_id, o.respond_by AS deadline,
           CASE WHEN o.awaiting = 'seller' THEN o.seller_id ELSE o.buyer_id END AS to_id,
           CASE WHEN o.awaiting = 'seller' THEN o.buyer_id ELSE o.seller_id END AS other_id,
           o.awaiting AS side,
           COALESCE(NULLIF(btrim(i.title), ''), 'your Declutter item') AS what,
           -- CHANGED (DEC-461): the order a notice is about (none for an offer).
           NULL::uuid AS order_id
      FROM public.declutter_offers o
      LEFT JOIN public.declutter_items i ON i.id = o.item_id
     WHERE o.status = 'open' AND o.awaiting IN ('seller', 'buyer')
       AND o.respond_by IS NOT NULL AND o.respond_by > p_now AND o.respond_by <= p_now + interval '12 hours'
       AND COALESCE(o.is_seed, false) = false
    UNION ALL
    -- A refund request waiting on the seller's answer, or a refund offer waiting on the buyer's.
    SELECT CASE WHEN q.status = 'open' THEN 'refund_answer' ELSE 'refund_offer' END,
           q.id,
           CASE WHEN q.status = 'open' THEN q.answer_by ELSE q.offer_answer_by END,
           CASE WHEN q.status = 'open' THEN d.seller_id ELSE d.buyer_id END,
           CASE WHEN q.status = 'open' THEN d.buyer_id ELSE d.seller_id END,
           CASE WHEN q.status = 'open' THEN 'seller' ELSE 'buyer' END,
           COALESCE((SELECT NULLIF(btrim(i2.title), '') FROM public.declutter_cart_items c
                       JOIN public.declutter_items i2 ON i2.id = c.item_id
                      WHERE c.order_id = d.id ORDER BY c.created_at, c.id LIMIT 1), 'your Declutter item'),
           d.id -- CHANGED (DEC-461)
      FROM public.declutter_refund_requests q
      JOIN public.declutter_orders d ON d.id = q.order_id
     WHERE COALESCE(q.is_seed, false) = false
       AND ((q.status = 'open' AND q.answer_by > p_now AND q.answer_by <= p_now + interval '12 hours')
         OR (q.status = 'offered' AND q.offer_answer_by > p_now AND q.offer_answer_by <= p_now + interval '12 hours'))
    UNION ALL
    -- CHANGED (DEC-242): an item coming back on a full refund ('returning') goes to our team at
    -- declutter_return_backstop_at. Before then, the side the return waits on: the buyer while a drop-off has no photo
    -- or a collect has no address, else the seller (the item is at their door, or it is theirs to collect).
    SELECT 'refund_return', q.id, public.declutter_return_backstop_at(q),
           CASE WHEN (q.return_way = 'drop_off' AND q.return_dropped_off_at IS NULL)
                  OR (q.return_way = 'collect' AND q.return_address IS NULL) THEN d.buyer_id ELSE d.seller_id END,
           CASE WHEN (q.return_way = 'drop_off' AND q.return_dropped_off_at IS NULL)
                  OR (q.return_way = 'collect' AND q.return_address IS NULL) THEN d.seller_id ELSE d.buyer_id END,
           CASE WHEN (q.return_way = 'drop_off' AND q.return_dropped_off_at IS NULL)
                  OR (q.return_way = 'collect' AND q.return_address IS NULL) THEN 'buyer' ELSE 'seller' END
             || ':' || q.return_way,
           COALESCE((SELECT NULLIF(btrim(i2.title), '') FROM public.declutter_cart_items c
                       JOIN public.declutter_items i2 ON i2.id = c.item_id
                      WHERE c.order_id = d.id ORDER BY c.created_at, c.id LIMIT 1), 'your Declutter item'),
           d.id
      FROM public.declutter_refund_requests q
      JOIN public.declutter_orders d ON d.id = q.order_id
     WHERE COALESCE(q.is_seed, false) = false
       AND q.status = 'returning' AND q.return_way IN ('drop_off', 'collect') AND q.returned_at IS NULL
       AND public.declutter_return_backstop_at(q) > p_now
       AND public.declutter_return_backstop_at(q) <= p_now + interval '12 hours'
    UNION ALL
    -- CHANGED (DEC-242): the buyer said the seller didn't show (or deliver). The seller has until no_show_answer_by to
    -- answer, or declutter_handover_sweep (e) refunds the buyer in full and gives the seller a strike. Answered = an
    -- open problem on the order, as the sweep reads it.
    SELECT 'no_show_answer', d.id, h.no_show_answer_by, d.seller_id, d.buyer_id,
           CASE WHEN d.handover = 'seller_delivery' THEN 'seller:delivery' ELSE 'seller:pickup' END,
           COALESCE((SELECT NULLIF(btrim(i2.title), '') FROM public.declutter_cart_items c
                       JOIN public.declutter_items i2 ON i2.id = c.item_id
                      WHERE c.order_id = d.id ORDER BY c.created_at, c.id LIMIT 1), 'your Declutter item'),
           d.id
      FROM public.declutter_handovers h
      JOIN public.declutter_orders d ON d.id = h.order_id
     WHERE d.status = 'paid' AND d.is_seed IS NOT TRUE
       AND h.no_show_reported_at IS NOT NULL
       AND h.no_show_answer_by > p_now AND h.no_show_answer_by <= p_now + interval '12 hours'
       AND NOT EXISTS (SELECT 1 FROM public.declutter_problems p WHERE p.order_id = d.id AND p.status = 'open')
    UNION ALL
    -- S016 (Shops audit 11-12): a Shops order waiting on the shop's answer by accept_by (24 h after the hold), or it drops.
    SELECT 'shop_order', so.id, so.accept_by, so.seller_id, so.buyer_id, 'seller',
           COALESCE(NULLIF(btrim(sh.name), ''), 'your shop'),
           NULL::uuid -- CHANGED (DEC-461)
      FROM public.shop_orders so
      JOIN public.shops sh ON sh.id = so.shop_id
     WHERE so.status = 'held' AND so.accept_by IS NOT NULL
       AND so.accept_by > p_now
       -- CHANGED (SHO-226): or, at last call, an order whose remaining rung windows fall overnight.
       AND (so.accept_by <= p_now + interval '12 hours'
            OR (v_last_call AND so.accept_by <= v_night_end + interval '2 hours'))
       AND COALESCE(so.is_seed, false) = false
  LOOP
    CONTINUE WHEN r.to_id IS NULL;
    IF r.deadline <= p_now + interval '2 hours' THEN
      v_rung := 2;
    ELSIF r.step = 'shop_order' AND v_last_call AND r.deadline <= v_night_end THEN
      -- CHANGED (SHO-226): its last 2 hours are all overnight, so "Order drops soon" goes now.
      v_rung := 2;
    ELSIF r.step = 'shop_order' AND v_last_call AND r.deadline <= v_night_end + interval '30 minutes'
          AND EXISTS (SELECT 1 FROM public.needs_you_reminder_sends s
                       WHERE s.user_id = r.to_id AND s.step = r.step AND s.ref_id = r.ref_id
                         AND s.deadline = r.deadline AND s.rung >= 1) THEN
      -- CHANGED (SHO-226, review): it drops by 8:30 AM, so the morning would leave minutes (or, by 8:02, no run at
      -- all) for "Order drops soon". Once "Answer the new order" is out, it goes at the next last-call run instead.
      v_rung := 2;
    ELSE
      v_rung := 1;
    END IF;
    CONTINUE WHEN EXISTS (SELECT 1 FROM public.needs_you_reminder_sends s
                           WHERE s.user_id = r.to_id AND s.step = r.step AND s.ref_id = r.ref_id
                             AND s.deadline = r.deadline AND s.rung >= v_rung);
    -- At most 2 per member per item per Louisiana day (a reset deadline does not buy more).
    CONTINUE WHEN (SELECT count(*) FROM public.needs_you_reminder_sends s
                    WHERE s.user_id = r.to_id AND s.step = r.step AND s.ref_id = r.ref_id
                      AND s.sent_at >= v_day_start) >= 2;

    v_by := to_char(r.deadline AT TIME ZONE 'America/Chicago', 'FMHH12:MI AM')
            || CASE WHEN (r.deadline AT TIME ZONE 'America/Chicago')::date = (p_now AT TIME ZONE 'America/Chicago')::date
                    THEN ' today' ELSE ' tomorrow' END;
    IF r.step = 'offer' THEN
      v_title := CASE WHEN v_rung = 1 THEN 'Answer the offer' ELSE 'Offer closes soon' END;
      v_body := CASE WHEN r.side = 'seller'
        THEN format('An offer on "%s" is waiting on you. Next: accept, counter or decline by %s, or it expires.', r.what, v_by)
        ELSE format('The seller answered your offer on "%s". Next: accept, counter or decline by %s, or it expires.', r.what, v_by) END;
    ELSIF r.step = 'shop_order' THEN
      v_title := CASE WHEN v_rung = 1 THEN 'Answer the new order' ELSE 'Order drops soon' END;
      v_body := format('A new order at %s is waiting on you. Next: accept or decline it by %s, or it drops and the buyer''s hold is released.', r.what, v_by);
    ELSIF r.step = 'refund_answer' THEN
      v_title := CASE WHEN v_rung = 1 THEN 'Answer the refund request' ELSE 'Refund request closes soon' END;
      v_body := format('The buyer asked for a refund on "%s". Next: answer by %s, or our team decides.', r.what, v_by);
    ELSIF r.step = 'refund_offer' THEN -- CHANGED (DEC-242): was the ELSE; two steps follow it now
      v_title := CASE WHEN v_rung = 1 THEN 'Answer the refund offer' ELSE 'Refund offer closes soon' END;
      v_body := format('The seller offered part of a refund on "%s". Next: take it or ask our team to decide by %s, or our team decides.', r.what, v_by);
    ELSIF r.step = 'refund_return' THEN
      -- CHANGED (DEC-242)
      IF r.side = 'buyer:drop_off' THEN
        v_title := CASE WHEN v_rung = 1 THEN 'Bring the item back' ELSE 'Return closes soon' END;
        v_body := format('Your refund on "%s" waits on the item going back. Next: drop it off at the seller''s address and take the photo there by %s, or our team decides.', r.what, v_by);
      ELSIF r.side = 'buyer:collect' THEN
        v_title := CASE WHEN v_rung = 1 THEN 'Send your return address' ELSE 'Return closes soon' END;
        v_body := format('The seller is coming to get "%s". Next: send the address they pick it up from by %s, or our team decides.', r.what, v_by);
      ELSIF r.side = 'seller:collect' THEN
        v_title := CASE WHEN v_rung = 1 THEN 'Pick up the return' ELSE 'Return closes soon' END;
        v_body := format('You said you''d pick up "%s" from the buyer. Next: get it and tap I got it back by %s, or our team decides.', r.what, v_by);
      ELSE
        v_title := CASE WHEN v_rung = 1 THEN 'Confirm the return' ELSE 'Return closes soon' END;
        v_body := format('The buyer dropped off "%s" at your address. Next: tap I got it back by %s, or our team decides.', r.what, v_by);
      END IF;
    ELSIF r.step = 'no_show_answer' THEN
      -- CHANGED (DEC-242)
      v_title := CASE WHEN v_rung = 1 THEN 'Answer the no-show report' ELSE 'No-show answer due soon' END;
      v_body := format(CASE WHEN r.side = 'seller:delivery'
          THEN 'The buyer says "%s" wasn''t delivered. Next: answer by %s, or the buyer gets everything back and it counts against you.'
          ELSE 'The buyer says you didn''t show for "%s". Next: answer by %s, or the buyer gets everything back and it counts against you.' END,
        r.what, v_by);
    END IF;

    BEGIN
      INSERT INTO public.needs_you_reminder_sends (user_id, step, ref_id, deadline, rung, sent_at)
      VALUES (r.to_id, r.step, r.ref_id, r.deadline, v_rung, p_now);
      -- CHANGED (DEC-461): each notice opens the thing it is about and is retired once that moves on
      -- (declutter_notice_ref -> declutter_retire_ref_notices). The order is set for THIS notice only, so an earlier
      -- order in the same run never lends its &order= to a later one.
      PERFORM public.declutter_notice_about(r.order_id);
      -- CHANGED (SHO-492): the shop's order reminders carry the order too (ref_id = shop_orders.id), so
      -- trg_shop_orders_retire_notices marks them read once the order leaves 'held'.
      PERFORM public.declutter_notice_ref(CASE WHEN r.step = 'no_show_answer' THEN r.order_id ELSE r.ref_id END);
      IF r.step = 'offer' THEN
        PERFORM public.declutter_notify_strict(r.to_id, 'declutter_offers', v_title, v_body,
          CASE WHEN r.side = 'seller' THEN '/declutter?tab=selling' ELSE '/declutter?tab=buying' END, r.other_id);
      ELSIF r.step = 'shop_order' THEN
        -- Filed under the shop's Orders switch (declutter_notice_type: a /shops link is a Shops kind).
        PERFORM public.declutter_notify_strict(r.to_id, 'new_offers', v_title, v_body, '/shops/dashboard?order=' || r.ref_id::text, r.other_id);
      ELSIF r.step = 'no_show_answer' THEN
        -- CHANGED (DEC-242)
        PERFORM public.declutter_notify_strict(r.to_id, 'declutter_pickups', v_title, v_body, '/declutter?tab=selling', r.other_id);
      ELSE
        PERFORM public.declutter_notify_strict(r.to_id, 'declutter_refunds', v_title, v_body,
          CASE WHEN r.side LIKE 'seller%' THEN '/declutter?tab=selling' ELSE '/declutter?tab=buying' END, r.other_id);
      END IF;
      PERFORM public.declutter_notice_about(NULL); -- CHANGED (DEC-461)
      v_sent := v_sent + 1;
    EXCEPTION WHEN OTHERS THEN
      -- The claim above rolls back with the notice, so the next run retries; recorded where ops reads.
      PERFORM public.log_cron_defect('sweep_needs_you_reminders', r.step || ':' || r.ref_id::text, SQLERRM,
        jsonb_build_object('user_id', r.to_id, 'step', r.step, 'ref_id', r.ref_id, 'rung', v_rung));
    END;
  END LOOP;
  RETURN v_sent;
END;
$function$;
REVOKE ALL ON FUNCTION public.sweep_needs_you_reminders(timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sweep_needs_you_reminders(timestamptz) TO service_role;

-- shops_admin_set_hidden (the two notices about one order): patched where it stands, so either version of it is kept.
DO $patch$
DECLARE
  v_def text;
  v_new text;
BEGIN
  SELECT pg_get_functiondef(p.oid) INTO v_def FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
   WHERE n.nspname = 'public' AND p.proname = 'shops_admin_set_hidden' LIMIT 1;
  IF v_def IS NULL THEN
    RETURN;
  END IF;
  v_new := replace(replace(v_def,
    '''/shops/orders'', o.seller_id)', '''/shops/orders?order='' || o.id::text, o.seller_id)'),
    '''/shops/orders'', c.seller_id)', '''/shops/orders?order='' || c.id::text, c.seller_id)');
  IF v_new IS DISTINCT FROM v_def THEN
    EXECUTE v_new;
  END IF;
END
$patch$;
