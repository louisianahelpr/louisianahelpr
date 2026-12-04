-- A SHOP ORDER A HELPR DELIVERED PAYS THE HELPR AND CLOSES THE TASK
-- (fix queue 12-03, Q1-04: SHO-251).
--
-- What was broken: shop_complete_handover (newest 20261120203904, every
-- restatement since 20261106194913) never touched the order's helpr_tasks row,
-- unlike declutter_complete_handover. Only helpr_task_confirm writes a
-- helpr_task_payouts row, and no shop path called it. So:
--   1. Helpr taps Left at the door -> 24 h later helpr_task_sweep raises the
--      'confirmed' source event -> shop_delivery_on_task_event ->
--      shop_complete_handover('auto'): the order closed and the shop was paid,
--      but the task stayed 'delivered', the Helpr was never paid, and the sweep
--      picked the same task again every run.
--   2. The buyer's "I got it" (shops_confirm_pickup) went straight to
--      shop_complete_handover('buyer'), skipping the task: no Helpr pay, and no
--      BUY-39 "on the road is not I got it" rule (a booked Helpr still drove
--      over; a later 'unfilled' never refunded the delivery price). Even the
--      task's own buyer confirm (helpr_task_customer_confirm) only raised the
--      source event, so it never paid the Helpr either.
--   3. Admin "Pay the shop" left problem_at set, so helpr_task_source_held stayed
--      true and the delivered Helpr could never be confirmed or paid.
--
-- The fix: shop_complete_handover takes Declutter's block from
-- declutter_complete_handover (20261120184430) as it is: for a Helpr delivery
-- (helpr_unfilled_at IS NULL) it locks the task; picked_up or delivered ->
-- helpr_task_confirm (buyer -> 'customer', admin -> 'admin', which skips the
-- held check, else 'auto'); already confirmed, an admin decision on a failed
-- task, or BUY-36's collecting path -> nothing more; an admin decision on a
-- delivery nobody made -> the task is cancelled and the delivery price goes
-- back (shop_delivery_refund 'delivery_not_done', unless the delivery is
-- already reserved), with a notice to the buyer; anything else is refused with
-- delivery_not_done. That fixes the auto, the buyer-through-task and the admin
-- cases in one place. shops_confirm_pickup sends a Helpr delivery through
-- helpr_task_customer_confirm, so BUY-39 applies and the order finishes by the
-- task's confirm. A plain pickup or a shop delivery is unchanged.
--
-- Review of this fix (SHO-251, before it merged): shop_handover_sweep (newest 20261112073633) also calls
-- shop_complete_handover('auto') for every porch order 48 h after its ready photo, with no fulfillment filter, and a
-- porch shop can take a Helpr delivery. With the block above that would have confirmed and paid a Helpr still holding
-- the item, or cut the buyer's 24 hours after the drop-off short. So: an 'auto' finish of a Helpr delivery now needs
-- the task 'delivered' with delivered_at at least 24 hours ago (else delivery_not_done / too_soon), and
-- shop_handover_sweep's loop (a) leaves out a Helpr delivery (AND NOT (fulfillment = 'helpr_delivers' AND
-- helpr_unfilled_at IS NULL)), as declutter_handover_sweep leaves delivery out. helpr_task_sweep alone finishes it.
-- A delivery that went unfilled is a pickup at the shop, so the shop sweep still finishes that one.
--
-- Backfill: a shop_delivery task still picked_up or delivered whose order is
-- already handed_over is confirmed by 'admin' (helpr_task_confirm writes its one
-- payout row; ON CONFLICT keeps it to one). Prod had 0 shop orders on
-- 2026-12-03 (read-only count in the audit), so it is expected to touch nothing.
--
-- Bodies: restated verbatim from their newest CREATE (shop_complete_handover
-- 20261120203904, shops_confirm_pickup 20261112073633, shop_handover_sweep
-- 20261112073633; no later regexp rewrite), with only the lines marked NEW
-- (SHO-251) added. Grants restated as
-- those files left them.
--
-- Replay-safe: CREATE OR REPLACE; the backfill only acts on rows still out of
-- step, so a second run does nothing.
-- PGlite proof: src/test/pglite/shopsHelprDeliveryPaysTheHelpr.pglite.mjs.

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
          '/shops/orders', o.seller_id);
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
      WHEN NOT EXISTS (SELECT 1 FROM public.profiles pr WHERE pr.user_id = o.seller_id AND pr.stripe_account_id IS NOT NULL) THEN
        format('Set up payouts in Settings to get your $%s. We send it as soon as you do.', to_char((v_send - v_setup_fee) / 100.0, 'FM999990.00'))
          || public.setup_fee_later_words(v_fee_later)
      -- CHANGED (owner 2026-11-20): no ID check for Shops, so a shop's payout never waits on it and the
      -- "Verify your ID in Settings" branch is gone.
      ELSE format('$%s is on its way to your payout account%s.', to_char((v_send - v_setup_fee) / 100.0, 'FM999990.00'),
        CASE
          WHEN v_debt > 0 AND v_setup_fee > 0 THEN format(' ($%s card cost you owed and the one-time $%s setup fee were taken out)',
                                                           to_char(v_debt / 100.0, 'FM999990.00'), to_char(v_setup_fee / 100.0, 'FM999990.00'))
          WHEN v_debt > 0 THEN format(' ($%s card cost you owed was taken out)', to_char(v_debt / 100.0, 'FM999990.00'))
          WHEN v_setup_fee > 0 THEN format(' (the one-time $%s setup fee was taken out)', to_char(v_setup_fee / 100.0, 'FM999990.00'))
          ELSE ''
        END) || public.setup_fee_later_words(v_fee_later)
    END,
    '/shops/dashboard', o.buyer_id);
  -- CHANGED (digital): the buyer already has the download (told at the charge); nothing more to say.
  IF o.is_digital THEN
    RETURN jsonb_build_object('result', 'handed_over', 'order_id', o.id, 'payout_id', v_payout, 'by', p_how);
  END IF;
  PERFORM public.declutter_notify(o.buyer_id, 'payment', CASE WHEN p_how = 'buyer' THEN 'Enjoy your order' ELSE 'Order finished' END,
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
        ELSE 'Nobody reported a problem in the 48 hours after the shop said your order was handed over, so the order is final and the shop is paid.' END
      ELSE 'Louisiana Helpr finished this order, and the shop is paid.'
    END,
    '/shops/orders', o.seller_id);
  RETURN jsonb_build_object('result', 'handed_over', 'order_id', o.id, 'payout_id', v_payout, 'by', p_how);
END;
$function$;
REVOKE ALL ON FUNCTION public.shop_complete_handover(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.shop_complete_handover(uuid, text) TO service_role;

CREATE OR REPLACE FUNCTION public.shops_confirm_pickup(p_order_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  o public.shop_orders;
  v_task uuid;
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
  IF o.status = 'handed_over' THEN
    RETURN jsonb_build_object('result', 'already_handed_over', 'order_id', o.id);
  END IF;
  -- S002 (Shops audit 11-12, High): "I got it" pays the shop and makes the order final, so it waits until the ready
  -- day has started (Louisiana time), or the shop marked it ready, or the shop marked it handed over. Before that the
  -- buyer cannot have it, and one early tap would end every refund and problem path.
  IF o.status = 'accepted' AND o.ready_date IS NOT NULL
     AND public.shop_local_today() < o.ready_date
     AND NOT EXISTS (SELECT 1 FROM public.shop_handovers h
                      WHERE h.order_id = o.id AND (h.ready_at IS NOT NULL OR h.shop_confirmed_at IS NOT NULL)) THEN
    RAISE EXCEPTION 'not_ready_yet' USING ERRCODE = '55000',
      HINT = 'You can confirm once it''s ready.';
  END IF;
  -- NEW (SHO-251, 20261203155644): a Helpr delivery goes through its task, as Declutter's "I got it" does
  -- (helpr_task_customer_confirm): on the road is not "I got it" (BUY-39), and the task's confirm pays the Helpr, then
  -- finishes the order (helpr_task_source_event -> shop_delivery_on_task_event -> shop_complete_handover('buyer')).
  IF o.status = 'accepted' AND o.fulfillment = 'helpr_delivers' AND o.helpr_unfilled_at IS NULL THEN
    SELECT t.id INTO v_task FROM public.helpr_tasks t WHERE t.source_kind = 'shop_delivery' AND t.source_id = o.id;
    IF v_task IS NULL THEN
      RAISE EXCEPTION 'delivery_not_done' USING ERRCODE = '55000', HINT = 'The Helpr has not picked the order up yet.';
    END IF;
    RETURN public.helpr_task_customer_confirm(v_task);
  END IF;
  RETURN public.shop_complete_handover(o.id, 'buyer');
END;
$fn$;
REVOKE ALL ON FUNCTION public.shops_confirm_pickup(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_confirm_pickup(uuid) TO authenticated, service_role;

-- shop_handover_sweep: restated verbatim from its newest CREATE (20261112073633_shops_audit_highs.sql), with only the
-- line marked NEW (SHO-251 review) added to loop (a). Grants restated as 20261109224952 left them.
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
    SELECT o.id, o.buyer_id, o.seller_id, o.handover_mode, o.ready_date, o.is_seed,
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
          '/shops/orders', r.seller_id);
        PERFORM public.declutter_notify(r.seller_id, 'payment', 'Louisiana Helpr is looking at this order',
          'Nobody has confirmed this handover for 60 days. The money stays held until our team decides. To tell our team your side, contact Louisiana Helpr support.',
          '/shops/dashboard', r.buyer_id);
        v_test := public.is_test_subject(r.buyer_id) OR public.is_test_subject(r.seller_id);
        IF NOT v_test THEN
          FOR a IN SELECT DISTINCT ur.user_id FROM public.user_roles ur WHERE ur.role = 'admin' LOOP
            PERFORM public.declutter_notify(a.user_id, 'warning', 'Shops order held 60 days',
              'Nobody has confirmed a paid Shops handover for 60 days. The money is held until you decide it: pay the shop or refund the buyer.', '/admin');
          END LOOP;
        END IF;
        v_to_admin := v_to_admin + 1;
      ELSE
        UPDATE public.shop_handovers SET held_nudged_at = now() WHERE order_id = r.id;
        PERFORM public.declutter_notify(r.buyer_id, 'payment', 'Did you get your order?',
          'If you have it, tap "I got it" on the order in Shops. If not, report it there. Your money stays held until one of you says.',
          '/shops/orders', r.seller_id);
        PERFORM public.declutter_notify(r.seller_id, 'payment', 'Did the buyer get this order?',
          CASE WHEN r.handover_mode = 'porch'
            THEN 'If it''s out, take the ready photo on the order. You aren''t paid until one of you says.'
            ELSE 'If they have it, tap "Handed over" on the order. You aren''t paid until one of you says.' END,
          '/shops/dashboard', r.buyer_id);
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

-- Backfill (SHO-251): a Helpr who delivered a shop order that already finished is confirmed and paid once.
DO $do$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT t.id FROM public.helpr_tasks t JOIN public.shop_orders o ON o.id = t.source_id
     WHERE t.source_kind = 'shop_delivery' AND t.status IN ('picked_up', 'delivered') AND o.status = 'handed_over'
  LOOP
    PERFORM public.helpr_task_confirm(r.id, 'admin', NULL);
  END LOOP;
END
$do$;
