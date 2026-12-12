-- Q5-43 (DEC-594, DEC-593). Restates the newest definitions (20261101042045, 20261105030604); only the lines named below change.
--   DEC-594: the overdue photo-check alert on the owner's bell no longer names internal jobs; plain words, points to Health.
--   DEC-593: a gift-card-only Declutter order records the funnel 'paid' step (it never reaches stripe-webhook).

CREATE OR REPLACE FUNCTION public.declutter_alert_overdue_checks()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_n integer := 0;
  v_titles text[] := ARRAY[]::text[];
  r record;
BEGIN
  -- No admin to tell: stamp nothing, so the listings are still alerted once one exists (review of 5fcb074cca).
  IF NOT EXISTS (SELECT 1 FROM public.user_roles ur WHERE ur.role = 'admin') THEN
    RETURN 0;
  END IF;
  FOR r IN
    SELECT i.id, i.title
      FROM public.declutter_items i
      JOIN public.declutter_item_private pv ON pv.item_id = i.id
     WHERE i.status IN ('live', 'reserved', 'sold')
       AND pv.ai_checked_at IS NULL
       AND i.live_at IS NOT NULL
       AND i.live_at < now() - interval '45 minutes'
       AND (pv.ai_check_cleared_at IS NULL OR pv.ai_check_cleared_at < now() - interval '45 minutes')
       AND (pv.ai_check_overdue_alerted_at IS NULL
            OR pv.ai_check_overdue_alerted_at < COALESCE(pv.ai_check_cleared_at, '-infinity'::timestamptz))
       AND (i.admin_approved_at IS NULL OR i.admin_approved_at < i.live_at)
       AND NOT i.is_seed
       AND NOT public.is_test_subject(i.seller_id)
     ORDER BY i.live_at
     FOR UPDATE OF pv SKIP LOCKED
  LOOP
    UPDATE public.declutter_item_private SET ai_check_overdue_alerted_at = now() WHERE item_id = r.id;
    v_n := v_n + 1;
    IF cardinality(v_titles) < 3 THEN
      v_titles := v_titles || format('"%s"', left(COALESCE(r.title, 'Untitled'), 60));
    END IF;
  END LOOP;

  IF v_n > 0 THEN
    INSERT INTO public.notifications (user_id, title, message, type, link)
    SELECT ur.user_id,
           'Declutter photo checks are not running',
           left(format('%s listing%s been for sale 45+ minutes without their photo check (%s%s). Our automatic checker may be stuck. Open Health to see it, or ask the team.',
                       v_n, CASE WHEN v_n = 1 THEN ' has' ELSE 's have' END,
                       array_to_string(v_titles, ', '), CASE WHEN v_n > cardinality(v_titles) THEN ', and more' ELSE '' END), 1000),
           'admin_alert',
           '/admin?view=health'
      FROM public.user_roles ur
     WHERE ur.role = 'admin'
       -- One open notice at a time: while the sweep stays down, an admin who has not read the last one gets no
       -- new one every 15 minutes (review of 5fcb074cca: up to 96 a day otherwise).
       AND NOT EXISTS (SELECT 1 FROM public.notifications n
                        WHERE n.user_id = ur.user_id
                          AND n.type = 'admin_alert'
                          AND n.title = 'Declutter photo checks are not running'
                          AND n.read = false);
  END IF;
  RETURN v_n;
END;
$function$;
REVOKE ALL ON FUNCTION public.declutter_alert_overdue_checks() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.declutter_alert_overdue_checks() TO service_role;

CREATE OR REPLACE FUNCTION public.redeem_gift_card_for_declutter_order(p_credit_id uuid, p_order_id uuid, p_user_id uuid,
  p_retired_session text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  o                  record;
  v_credit           record;
  v_cost_cents       integer;
  v_credit_cents     integer;
  v_applied_cents    integer;
  v_leftover_cents   integer;
  v_difference_cents integer;
  v_paid             jsonb;
BEGIN
  IF p_credit_id IS NULL OR p_order_id IS NULL OR p_user_id IS NULL THEN
    RAISE EXCEPTION 'p_credit_id, p_order_id and p_user_id are required' USING ERRCODE = '22023';
  END IF;
  -- Lock order: items -> order (declutter_mark_order_paid's), then the credit (the jobs order: what is paid for first).
  PERFORM 1 FROM public.declutter_items i
   WHERE i.id IN (SELECT c.item_id FROM public.declutter_cart_items c WHERE c.order_id = p_order_id)
   ORDER BY i.id FOR UPDATE;
  SELECT id, buyer_id, status, total_cents, setup_fee_cents, gift_cents, gift_card_id, stripe_checkout_session_id
    INTO o FROM public.declutter_orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found' USING ERRCODE = 'PT404';
  END IF;
  IF o.buyer_id IS DISTINCT FROM p_user_id THEN
    RAISE EXCEPTION 'This is not your order' USING ERRCODE = '42501';
  END IF;
  IF o.status <> 'awaiting_payment' THEN
    RAISE EXCEPTION 'This order can no longer be paid' USING ERRCODE = 'P0001';
  END IF;
  -- A card page opened for this order, other than the one the caller just closed, may still be paid: applying the
  -- gift now could charge the buyer twice (the jobs Q975 race 15 rule).
  IF o.stripe_checkout_session_id IS NOT NULL AND o.stripe_checkout_session_id IS DISTINCT FROM p_retired_session THEN
    RAISE EXCEPTION 'A card payment for this order is already open. Finish it or wait a moment, then use the gift.' USING ERRCODE = 'P0001';
  END IF;

  SELECT id, donor_id, recipient_id, recipient_email, amount, status, payment_status, category, message,
         job_id, declutter_order_id, expires_at
    INTO v_credit FROM public.gift_cards WHERE id = p_credit_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Gift not found' USING ERRCODE = 'PT404';
  END IF;
  IF v_credit.recipient_id IS NULL OR v_credit.recipient_id <> p_user_id THEN
    RAISE EXCEPTION 'This gift is not yours to redeem' USING ERRCODE = '42501';
  END IF;
  IF v_credit.payment_status IS DISTINCT FROM 'paid' THEN
    RAISE EXCEPTION 'This gift has not been funded yet' USING ERRCODE = 'P0001';
  END IF;
  IF v_credit.expires_at IS NOT NULL AND v_credit.expires_at < now() THEN
    RAISE EXCEPTION 'This gift has expired' USING ERRCODE = 'P0001';
  END IF;
  IF v_credit.status = 'reserved' THEN
    IF v_credit.declutter_order_id IS DISTINCT FROM p_order_id OR v_credit.job_id IS NOT NULL THEN
      RAISE EXCEPTION 'This gift is set aside for something else' USING ERRCODE = 'P0001';
    END IF;
  ELSIF v_credit.status NOT IN ('sent', 'available') THEN
    RAISE EXCEPTION 'This gift is no longer available' USING ERRCODE = 'P0001';
  END IF;

  v_cost_cents       := o.total_cents + o.setup_fee_cents;
  v_credit_cents     := round(v_credit.amount * 100)::int;
  v_applied_cents    := least(v_cost_cents, v_credit_cents);
  v_leftover_cents   := v_credit_cents - v_applied_cents;
  v_difference_cents := v_cost_cents - v_applied_cents;
  IF v_cost_cents <= 0 OR v_applied_cents <= 0 THEN
    RAISE EXCEPTION 'This gift has nothing left to spend' USING ERRCODE = 'P0001';
  END IF;
  -- Stripe refuses a card charge under 0.50 USD: refuse BEFORE anything is reserved (the jobs Q1213 rule).
  IF v_difference_cents > 0 AND v_difference_cents < 50 THEN
    RAISE EXCEPTION 'Your gift covers all but $%.% of this order, and a card payment has to be at least $0.50. Add or remove an item so the gift covers all of it, or leaves at least $0.50 to pay by card.',
      v_difference_cents / 100, lpad((v_difference_cents % 100)::text, 2, '0')
      USING ERRCODE = 'P0001';
  END IF;

  -- Another gift set aside for this order with no page open (a page that never opened): back to the buyer first.
  -- It was lowered when it was applied and its leftover is already the buyer's, so 'sent' at its amount conserves value.
  IF o.gift_card_id IS NOT NULL AND o.gift_card_id <> p_credit_id THEN
    UPDATE public.gift_cards SET status = 'sent', declutter_order_id = NULL
     WHERE id = o.gift_card_id AND status = 'reserved' AND declutter_order_id = p_order_id;
  END IF;

  -- The gift is lowered to what it pays; the leftover is split off now as the buyer's own child gift.
  UPDATE public.gift_cards
     SET status = CASE WHEN v_difference_cents = 0 THEN 'redeemed' ELSE 'reserved' END,
         redeemed_at = CASE WHEN v_difference_cents = 0 THEN now() ELSE redeemed_at END,
         declutter_order_id = p_order_id, amount = v_applied_cents::numeric / 100
   WHERE id = p_credit_id;
  IF v_leftover_cents > 0 THEN
    INSERT INTO public.gift_cards (donor_id, recipient_id, recipient_email, amount, status, payment_status, category,
                                   message, parent_credit_id, split_for_declutter_order_id)
    VALUES (v_credit.donor_id, v_credit.recipient_id, v_credit.recipient_email, v_leftover_cents::numeric / 100,
            'sent', 'paid', v_credit.category, v_credit.message, p_credit_id, p_order_id);
  END IF;
  UPDATE public.declutter_orders SET gift_cents = v_applied_cents, gift_card_id = p_credit_id,
         stripe_checkout_session_id = CASE WHEN stripe_checkout_session_id IS NOT DISTINCT FROM p_retired_session
                                           THEN NULL ELSE stripe_checkout_session_id END
   WHERE id = p_order_id;

  IF v_difference_cents > 0 THEN
    RETURN jsonb_build_object('outcome', 'needs_payment', 'difference_cents', v_difference_cents,
      'applied_cents', v_applied_cents, 'leftover_cents', v_leftover_cents);
  END IF;
  -- Covered in full: paid now, no card page. Any answer but 'paid' raised inside (the whole redeem rolls back).
  v_paid := public.declutter_mark_order_paid(p_order_id, NULL, 0, now(), 0);
  -- DEC-593: a gift-paid order never goes through stripe-webhook, which is what records 'paid' for card orders.
  -- Record it here so the buying funnel counts the sale (declutter_funnel_server_event skips test orders itself).
  PERFORM public.declutter_funnel_server_event('paid', p_order_id);
  RETURN jsonb_build_object('outcome', 'settled', 'applied_cents', v_applied_cents, 'leftover_cents', v_leftover_cents,
    'paid', v_paid);
END;
$fn$;
REVOKE ALL ON FUNCTION public.redeem_gift_card_for_declutter_order(uuid, uuid, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.redeem_gift_card_for_declutter_order(uuid, uuid, uuid, text) TO service_role;
