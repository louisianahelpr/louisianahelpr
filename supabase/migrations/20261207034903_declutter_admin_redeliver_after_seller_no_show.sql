-- DEC-204 (fix queue Q4-02, Declutter small call S8, built with the recommendation): after a Helpr's "the seller
-- wasn't there" report the admin could only refund the buyer (B77, declutter_admin_decide_problem refuses "Pay the
-- seller" there), so a wrong report or a seller who was a few minutes late always ended the sale. This adds the
-- admin's third answer, "Send it to another Helpr":
--
--   declutter_admin_redeliver_problem(p_problem_id, p_fault, p_strike, p_note)
--     * admins only (not a party to the sale, not the delivery's Helpr), like declutter_admin_decide_stuck_delivery;
--     * only a problem the Helpr reported (reporter_side 'helpr') with reason 'no_show', still open, on a paid order
--       whose delivery task is still taken and never picked up (status 'accepted');
--     * whose fault: 'seller' (the seller wasn't there) or 'none' (late, a mix-up); a strike only on the seller, as
--       the seller-no-show Declutter strike (declutter_give_strike 'seller_no_show');
--     * refused when the delivery deadline is too close for another Helpr to take it (latest_pickup_at minus the 2 h
--       helpr_task_reopen keeps, under 12 hours from now): the admin refunds the buyer instead;
--     * the problem is closed as 'redeliver' (the money hold lifts, the sale goes on), the task goes back up with the
--       same reset helpr_task_reopen does (open_until reset inside latest_pickup_at) but WITHOUT its
--       helpr_task_source_event 'released' (that would also tell buyer and seller "Your Helpr can't make it"); the
--       release is logged with NO actor (detail 'admin_redeliver'), so no back-out counter or "you backed out" filter
--       counts it against the reporting Helpr or the admin; buyer, seller and Helpr each get exactly one notice.
--   No money moves: nothing is refunded or paid here; the order stays 'paid' and the delivery fee stays with it.
--
-- declutter_problems.decision gains 'redeliver' (every value it had is kept).
--
-- Replay-safe: the constraint is dropped and re-added; CREATE OR REPLACE.
-- Proof: src/test/pglite/declutterAdminRedeliverAfterSellerNoShow.pglite.mjs (3x; NEW_MIGRATION=skip is red).
-- Guard: src/test/fixQueue1203/q4-02.test.tsx (DEC-204).

DO $do$
BEGIN
  -- DESTRUCTIVE-DDL-ACK: DROP CONSTRAINT public.declutter_problems.declutter_problems_decision_check
  -- ACK-REASON: re-added on the next line with every value it had plus 'redeliver' (DEC-204).
  -- ACK-DATA-LOSS: none; every existing row still validates.
  ALTER TABLE public.declutter_problems DROP CONSTRAINT IF EXISTS declutter_problems_decision_check;
  ALTER TABLE public.declutter_problems ADD CONSTRAINT declutter_problems_decision_check
    CHECK (decision IS NULL OR decision IN ('refund_buyer', 'pay_seller', 'delivery_damage', 'refund_part', 'redeliver'));
END
$do$;

CREATE OR REPLACE FUNCTION public.declutter_admin_redeliver_problem(p_problem_id uuid, p_fault text, p_strike boolean,
  p_note text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  p public.declutter_problems;
  o public.declutter_orders;
  v_order uuid;
  v_task public.helpr_tasks;
BEGIN
  IF v_uid IS NULL OR NOT public.has_role(v_uid, 'admin') THEN
    RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501';
  END IF;
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  IF p_fault IS NULL OR p_fault NOT IN ('seller', 'none') OR p_strike IS NULL OR (p_strike AND p_fault = 'none') THEN
    RAISE EXCEPTION 'invalid_decision' USING ERRCODE = '22023';
  END IF;
  SELECT x.order_id INTO v_order FROM public.declutter_problems x WHERE x.id = p_problem_id;
  IF v_order IS NULL THEN
    RAISE EXCEPTION 'problem_not_found' USING ERRCODE = 'PT404';
  END IF;
  o := public.declutter_lock_order(v_order);
  IF v_uid IN (o.buyer_id, o.seller_id) THEN
    RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501', HINT = 'Another admin must decide a sale you are part of.';
  END IF;
  SELECT t.* INTO v_task FROM public.declutter_order_deliveries od JOIN public.helpr_tasks t ON t.id = od.task_id
   WHERE od.order_id = o.id FOR UPDATE OF t;
  IF v_task.id IS NOT NULL AND (v_uid IS NOT DISTINCT FROM v_task.helpr_id OR v_uid IS NOT DISTINCT FROM v_task.released_helpr_id) THEN
    RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501', HINT = 'Another admin must decide a delivery you made.';
  END IF;
  SELECT * INTO p FROM public.declutter_problems WHERE id = p_problem_id FOR UPDATE;
  IF p.status <> 'open' THEN
    RAISE EXCEPTION 'problem_already_decided' USING ERRCODE = '55000';
  END IF;
  -- Only the Helpr's "the seller wasn't there", on a delivery still taken and never picked up.
  IF p.reporter_side IS DISTINCT FROM 'helpr' OR p.reason IS DISTINCT FROM 'no_show'
     OR v_task.id IS NULL OR v_task.status <> 'accepted' OR o.status <> 'paid' THEN
    RAISE EXCEPTION 'redeliver_not_possible' USING ERRCODE = '55000',
      HINT = 'Only a Helpr''s "the seller wasn''t there" report, on a paid delivery not picked up yet, can go to another Helpr.';
  END IF;
  IF v_task.latest_pickup_at - interval '2 hours' < now() + interval '12 hours' THEN
    RAISE EXCEPTION 'too_late_to_redeliver' USING ERRCODE = '55000',
      HINT = 'The pickup deadline is too close for another Helpr. Refund the buyer instead.';
  END IF;
  UPDATE public.declutter_problems
     SET status = 'decided', decision = 'redeliver', fault = p_fault, strike_given = p_strike,
         admin_note = left(p_note, 1000), decided_by = v_uid, decided_at = now()
   WHERE id = p.id;
  IF p_strike THEN
    PERFORM public.declutter_give_strike(o.seller_id, 'seller', 'seller_no_show',
      (SELECT c.item_id FROM public.declutter_cart_items c WHERE c.order_id = o.id ORDER BY c.id LIMIT 1),
      'Our team decided you weren''t there when a Helpr came to pick up a Declutter sale.', NULL);
  END IF;
  -- Back up for another Helpr. The same reset as helpr_task_reopen (newest body, 20261101020052: open_until inside
  -- latest_pickup_at, the reporting Helpr kept as released_helpr_id, the seller's old report cleared), done here
  -- instead of calling it, because helpr_task_reopen ends with helpr_task_source_event 'released', and that tells the
  -- buyer and seller "Your Helpr can't make it" (declutter_delivery_on_task_event). The notices below are the only ones.
  UPDATE public.helpr_tasks
     SET status = 'open', released_helpr_id = helpr_id, helpr_id = NULL, accepted_at = NULL, pickup_slot_start = NULL, releases = least(releases + 1, 100),
         open_until = least(greatest(open_until, now() + interval '24 hours'), latest_pickup_at - interval '2 hours'),
         wrong_codes = 0, updated_at = now(),
         seller_no_show_reported_at = NULL, seller_no_show_answer_by = NULL, seller_no_show_answered_at = NULL,
         seller_no_show_settled_at = NULL
   WHERE id = v_task.id AND status = 'accepted';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'task_not_active' USING ERRCODE = '55000';
  END IF;
  -- Logged with no actor: the back-out counters (helpr_task_accept's 3 in 7 days) and the "hide what you backed out of"
  -- filters match actor_id = the caller, so neither the reporting Helpr nor the deciding admin is counted. The admin is
  -- on record in admin_audit_log below.
  PERFORM public.helpr_task_log(v_task.id, 'released', NULL, 'admin_redeliver: decided to deliver again after the seller wasn''t there');
  PERFORM public.declutter_notify(o.buyer_id, 'declutter_pickups', 'Your delivery goes to another Helpr',
    format('We looked at the problem with %s. The sale goes ahead, and the delivery is back up for another Helpr. Your money waits until it''s delivered.',
           public.declutter_order_items_named(o.id)),
    '/declutter?tab=buying', o.seller_id);
  PERFORM public.declutter_notify(o.seller_id, 'declutter_pickups', 'A new Helpr will pick it up',
    format('We looked at the problem with %s. The sale goes ahead with another Helpr. You''ll be told the new pickup time, so please be there for it.%s',
           public.declutter_order_items_named(o.id),
           CASE WHEN p_strike THEN ' You got a strike because you weren''t there last time.' ELSE '' END),
    '/declutter?tab=selling', o.buyer_id);
  PERFORM public.declutter_notify(v_task.helpr_id, 'info', 'Delivery decided',
    format('We looked at your report on "%s" and put the delivery back up for another Helpr. Thanks for telling us.', v_task.title),
    '/declutter?tab=deliver', NULL);
  INSERT INTO public.admin_audit_log (admin_id, action, target_type, target_id, details)
  VALUES (v_uid, 'declutter_problem_decided', 'declutter_problem', p.id::text,
          jsonb_build_object('order_id', o.id, 'decision', 'redeliver', 'fault', p_fault, 'strike', p_strike, 'task_id', v_task.id));
  RETURN jsonb_build_object('result', 'redeliver', 'order_id', o.id, 'task_id', v_task.id);
END;
$function$
;

REVOKE ALL ON FUNCTION public.declutter_admin_redeliver_problem(uuid, text, boolean, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_admin_redeliver_problem(uuid, text, boolean, text) TO authenticated, service_role;
