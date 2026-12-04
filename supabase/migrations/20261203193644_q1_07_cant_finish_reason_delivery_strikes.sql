-- Fix queue 12-03, packet Q1-07, second pass (reviewer follow-ups on 20261203175650).
--
-- 1. FTU-0973 (works). When a Helpr reports wrong_address, cant_get_in, nobody_there or wont_fit, the buyer gets the
--    "Your Helpr can't get to you" notice and has 24 hours to fix it. The notice said only "About <item>. Fix it in
--    Buying within 24 hours", never what was wrong, so a buyer acting from the notice did not know what to fix. The
--    body now names the reason in the same buyer-side words the Buying fix panel uses (enDeclSell ddv.cf.r.*):
--    "Your Helpr says the address or map pin is wrong. This is about <item>. Fix it in Buying within 24 hours, ..."
--    Nothing else changes. Restated from its newest definition, 20261109224952_notices_card_fee_and_our_team.
--
-- 2. FTU-1262 / DEC-199 (trust). The Deliver tab never showed a Helpr how many delivery strikes they have, and the
--    Back out sheet could not say "This would be your second delivery strike". New read: helpr_my_delivery_strikes()
--    returns one integer, the count of the CALLER's own delivery_damage, delivery_backed_out and delivery_no_show rows
--    in user_violations. That is the same count helpr_task_give_job_strike (20261017055505) reads as v_prior to pick the
--    rung (warning, final_warning, pending_ban_review), and a reversed strike is a deleted row there too
--    (20260905025756), so the two agree.
--    - No argument: it reads auth.uid() only, so nobody can ask about another member. Only a count, never the
--      descriptions, the job or who reported it.
--    - SECURITY DEFINER because user_violations is not readable that way by members; STABLE; signed-out callers get
--      not_authenticated. EXECUTE to authenticated and service_role only.
-- AUTHZ: one new SECURITY DEFINER read of the caller's own rows (lh-authz-rls). MONEY: no.
--
-- Proof: src/test/pglite/q107CantFinishReasonStrikes.pglite.mjs (applied 3x; NEW_MIGRATION=skip is red).
-- Guard: src/test/fixQueue1203/q1-07.test.tsx.
-- REPLAY-SAFETY: CREATE OR REPLACE on the same signature for helpr_task_cant_finish and a new function with no earlier
-- definition; REVOKE/GRANT restated and idempotent. Every table and function the bodies read exists in files that
-- sort earlier.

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

CREATE OR REPLACE FUNCTION public.helpr_my_delivery_strikes()
 RETURNS integer
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  -- The same rows helpr_task_give_job_strike counts as v_prior.
  RETURN (SELECT count(*)::integer FROM public.user_violations v
           WHERE v.user_id = v_uid
             AND v.violation_type IN ('delivery_damage', 'delivery_backed_out', 'delivery_no_show'));
END;
$function$
;

REVOKE ALL ON FUNCTION public.helpr_my_delivery_strikes() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.helpr_my_delivery_strikes() TO authenticated, service_role;
