-- Fix queue 12-03, packet Q1-24 (SHO-252, works): a Helpr's "I can't deliver this" on a Shops delivery ran
-- Declutter-only SQL.
--
-- helpr_task_cant_finish (newest: 20261203193644) read `SELECT * INTO o FROM declutter_orders WHERE id = t.source_id`
-- for every task. For a shop_delivery task that finds no row, so o was all NULL:
--   - 'damaged' / 'other' inserted declutter_problems with order_id NULL (NOT NULL): the Helpr got a generic error and
--     could not report at all;
--   - every other reason moved the task to waiting_fix or returning (and 'cant_finish' struck the Helpr), sent the
--     notices to NULL members (declutter_notify drops them), so neither the buyer nor the shop was told, and Shops has
--     no buyer fix panel and no shop "it's back" panel; 24 to 48 hours later helpr_task_sweep's stuck step inserted
--     declutter_problems(order_id = the shop order id), a foreign key error logged by the cron, every run, with no
--     admin told.
--
-- The launch version (finding's own minimal fix): for a shop_delivery task EVERY reason opens the problem on the
-- order's shop_handovers row (problem_at / problem_note, the same hold the Helpr's "the shop wasn't there" uses in
-- shop_delivery_on_task_event), so:
--   - Louisiana Helpr decides it in Admin > Shops orders with the money held: shop_complete_handover refuses
--     anything but an admin while problem_at is set, and helpr_task_customer_confirm's "I got it" goes through it;
--   - helpr_task_source_held('shop_delivery', order) is now true, so the Helpr's card hides the report button
--     (problem_open), a second report answers problem_open, and every helpr_task_sweep step skips the task;
--   - the task never gets a stuck_stage, so no Declutter-only clock (waiting_fix, returning, awaiting_choice) and none of
--     the Declutter-only buyer/seller panels run for it; no strike here (the admin decides who was at fault);
--   - the buyer is told with a /shops/orders link, the shop with /shops/dashboard, and every admin (test parties
--     skipped, owner rule 2026-10-30) with /admin.
-- The Declutter path below the new branch is restated VERBATIM from 20261203193644.
--
-- MONEY: no amount changes; a Shops payout is held for an admin (it was already held only by accident). AUTHZ: same
-- signature, same grants, same membership check before any lock.
-- REPLAY-SAFE: CREATE OR REPLACE on the same signature; REVOKE/GRANT restated and idempotent. Every table and function
-- the body reads exists in files that sort earlier.
-- Proof: src/test/pglite/shopsHelprCantFinish.pglite.mjs (applied 3x; NEW_MIGRATION=skip is red).
-- Guard: src/test/fixQueue1203/q1-24.test.tsx.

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
      '/shops/orders', v_uid);
    PERFORM public.declutter_notify(so.seller_id, 'warning', 'This delivery is on hold',
      format('The Helpr can''t finish the delivery of %s. Louisiana Helpr looks at it and tells you what it decides. Your payout waits until then.', t.title),
      '/shops/dashboard', v_uid);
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
          'A Helpr with an item reported a problem on a delivery. The money is held until you decide it.', '/admin');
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
$function$
;

REVOKE ALL ON FUNCTION public.helpr_task_cant_finish(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.helpr_task_cant_finish(uuid, text, text) TO authenticated, service_role;
