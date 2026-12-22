-- Owner 2026-12-22 (docs/OWNER-DECISIONS.md, SHOPS MONEY): "The shop is paid 24 hours after handover. A reported no-show
-- waits 48 hours, with an "I was there" button for the buyer, before any pay or strike."
--   SHO-300/SHO-364: shops_report_no_show only writes shop_handovers.no_show_at and tells both sides. The buyer's
--   shops_contest_no_show turns it into a problem our team decides. Unanswered, shop_handover_sweep closes it
--   (shop_settle_no_show: cancelled, shop paid, strike). A contested one paid by an admin gives the strike then.
--   SHO-263: the buyer's "I got it" starts a 24-hour wait on the shop's payout. shops_report_problem_after_handover
--   takes the order back out of "handed over" while no money was sent, so the same problem steps apply.
ALTER TABLE public.shop_handovers ADD COLUMN IF NOT EXISTS no_show_at timestamptz;
ALTER TABLE public.shop_handovers ADD COLUMN IF NOT EXISTS reported_after_at timestamptz;
GRANT SELECT (no_show_at, reported_after_at) ON TABLE public.shop_handovers TO authenticated;
GRANT SELECT (next_attempt_at) ON TABLE public.shop_payouts TO authenticated;

-- Restated from 20261221210904_shops_notices_name_and_open_the_order.sql.
CREATE OR REPLACE FUNCTION public.shops_report_no_show(p_order_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  o public.shop_orders;
  v_said timestamptz;
  v_by text;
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
  -- CHANGED (SHO-300/SHO-364, owner 2026-12-22): nothing is paid and nobody gets a strike yet. The buyer has 48 hours to
  -- tap "I was there" (shops_contest_no_show); if they say nothing, shop_handover_sweep closes it (shop_settle_no_show).
  SELECT h.no_show_at INTO v_said FROM public.shop_handovers h WHERE h.order_id = o.id;
  IF v_said IS NULL THEN
    INSERT INTO public.shop_handovers (order_id, no_show_at) VALUES (o.id, now())
    ON CONFLICT (order_id) DO UPDATE SET no_show_at = now() WHERE public.shop_handovers.no_show_at IS NULL;
    v_by := to_char((now() + interval '48 hours') AT TIME ZONE 'America/Chicago', 'FMDay, FMMonth FMDD at FMHH12:MI AM');
    PERFORM public.declutter_notify(o.buyer_id, 'warning',
      CASE WHEN public.shop_order_is_service(o.id) THEN 'The shop says you missed your appointment'
           WHEN o.fulfillment = 'shop_delivers' THEN 'The shop says you missed your delivery'
           ELSE 'The shop says you missed your pickup' END,
      format('This is about your order for %s. If you were there, tap "I was there" on the order by %s, and our team looks at it. If we don''t hear from you by then, nothing is refunded, the shop is paid, and you get a Shops strike.',
             to_char(o.ready_date, 'FMMonth FMDD'), v_by),
      '/shops/orders?order=' || o.id::text, o.seller_id);
    PERFORM public.declutter_notify(o.seller_id, 'payment', 'No-show reported',
      format('We asked the buyer about your order for %s. If they don''t answer by %s, you are paid for it. If they say they were there, our team looks at it first.',
             to_char(o.ready_date, 'FMMonth FMDD'), v_by),
      '/shops/dashboard?order=' || o.id::text, o.buyer_id);
  END IF;
  RETURN jsonb_build_object('result', 'no_show', 'order_id', o.id, 'refund_id', NULL, 'refund_cents', 0);
END;
$fn$;
REVOKE ALL ON FUNCTION public.shops_report_no_show(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_report_no_show(uuid) TO authenticated, service_role;

-- The no-show nobody answered: what shops_report_no_show used to do at once. Service role only (the sweep).
CREATE OR REPLACE FUNCTION public.shop_settle_no_show(p_order_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  o public.shop_orders;
  h public.shop_handovers;
  v_owed integer;
BEGIN
  o := public.shop_lock_open_charged_order(p_order_id, false);
  SELECT * INTO h FROM public.shop_handovers WHERE order_id = o.id FOR UPDATE;
  IF (h.no_show_at + interval '48 hours' <= now() AND h.shop_confirmed_at IS NULL AND h.confirmed_at IS NULL) IS NOT TRUE THEN
    RAISE EXCEPTION 'no_show_not_due' USING ERRCODE = '55000';
  END IF;
  UPDATE public.shop_orders SET status = 'cancelled', close_reason = 'buyer_no_show', closed_at = now()
   WHERE id = o.id AND status = 'accepted';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'order_not_open' USING ERRCODE = '55000';
  END IF;
  v_owed := public.shop_owe_shop(o.id);
  PERFORM public.shop_give_strike(o.buyer_id, 'buyer', 'buyer_no_show', o.id);
  -- Delivery (20261106180902): a shop-delivered order was not received, not "not picked up".
  PERFORM public.declutter_notify(o.buyer_id, 'warning',
    CASE WHEN public.shop_order_is_service(o.id) THEN 'Missed appointment' WHEN o.fulfillment = 'shop_delivers' THEN 'Missed delivery' ELSE 'Missed pickup' END,
    CASE WHEN public.shop_order_is_service(o.id) THEN
      -- S049: a service's words (no pickup, nothing delivered).
      format('The shop says you weren''t there for your order on %s. A missed appointment counts as a late cancel: nothing is refunded and the shop is paid. You didn''t answer in 48 hours, so it is final. If you were there, contact Louisiana Helpr support.',
             to_char(o.ready_date, 'FMMonth FMDD'))
    WHEN o.fulfillment = 'shop_delivers' THEN
      -- S019 (Shops audit 11-12): the words read backwards ("says you didn't receive it ... if you did receive it").
      format('The shop says you weren''t there for the delivery of your order for %s. A missed delivery counts as a late cancel: nothing is refunded and the shop is paid. You didn''t answer in 48 hours, so it is final. If you were there, contact Louisiana Helpr support.',
             to_char(o.ready_date, 'FMMonth FMDD'))
    ELSE
      format('The shop says you did not pick up your order for %s. A missed pickup counts as a late cancel: nothing is refunded and the shop is paid. You didn''t answer in 48 hours, so it is final. If you did pick it up, contact Louisiana Helpr support.',
             to_char(o.ready_date, 'FMMonth FMDD'))
    END,
    '/shops/orders?order=' || o.id::text, o.seller_id);
  PERFORM public.declutter_notify(o.seller_id, 'payment', 'No-show recorded',
    format('The buyer didn''t answer in 48 hours, so you are paid for the order ($%s).', to_char(v_owed / 100.0, 'FM999999990.00')),
    '/shops/dashboard?order=' || o.id::text, o.buyer_id);
  RETURN jsonb_build_object('result', 'no_show', 'order_id', o.id);
END;
$fn$;

REVOKE ALL ON FUNCTION public.shop_settle_no_show(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.shop_settle_no_show(uuid) TO service_role;

-- The buyer's "I was there": within 48 hours of the shop's report. It opens a problem (the shop and admins are told
-- by shops_report_not_received), so nobody is paid and no strike is given until our team decides.
CREATE OR REPLACE FUNCTION public.shops_contest_no_show(p_order_id uuid, p_note text DEFAULT NULL, p_photo_path text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  o public.shop_orders;
  h public.shop_handovers;
  v_note text := btrim(COALESCE(p_note, ''));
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
  SELECT * INTO h FROM public.shop_handovers WHERE order_id = o.id FOR UPDATE;
  IF h.no_show_at IS NOT NULL AND h.problem_at IS NOT NULL THEN
    RETURN jsonb_build_object('result', 'reported', 'order_id', o.id);  -- a double tap
  END IF;
  IF (o.status = 'accepted' AND h.no_show_at + interval '48 hours' > now()) IS NOT TRUE THEN
    RAISE EXCEPTION 'no_show_answer_closed' USING ERRCODE = '55000',
      HINT = 'The 48 hours to answer are over. If you were there, contact support.';
  END IF;
  IF char_length(v_note) > 400 THEN
    RAISE EXCEPTION 'invalid_note' USING ERRCODE = '22023', HINT = 'Keep it under 400 characters.';
  END IF;
  RETURN public.shops_report_not_received(o.id,
    'The buyer says they were there (answer to the shop''s no-show report).' || CASE WHEN v_note = '' THEN '' ELSE ' ' || v_note END,
    p_photo_path);
END;
$fn$;

REVOKE ALL ON FUNCTION public.shops_contest_no_show(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_contest_no_show(uuid, text, text) TO authenticated, service_role;

-- "Something's wrong" in the 24 hours after "I got it". Only while the payout was never tried: the row is taken back,
-- any card cost it paid down is owed again, and the order is open again with a problem on it.
CREATE OR REPLACE FUNCTION public.shops_report_problem_after_handover(p_order_id uuid, p_note text, p_photo_path text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  o public.shop_orders;
  h public.shop_handovers;
  p public.shop_payouts;
  v_ref text;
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
  SELECT * INTO h FROM public.shop_handovers WHERE order_id = o.id FOR UPDATE;
  IF o.status = 'accepted' AND h.reported_after_at IS NOT NULL AND h.problem_at IS NOT NULL THEN
    RETURN jsonb_build_object('result', 'reported', 'order_id', o.id);  -- a double tap
  END IF;
  IF h.problem_withdrawn_at IS NOT NULL THEN
    RAISE EXCEPTION 'withdrawn_report' USING ERRCODE = '55000',
      HINT = 'You took this report back, so it can''t be sent again. To tell us more, contact support.';
  END IF;
  SELECT * INTO p FROM public.shop_payouts WHERE order_id = o.id FOR UPDATE;
  IF (o.status = 'handed_over' AND NOT o.is_digital AND h.confirmed_how = 'buyer'
      AND o.handed_over_at > now() - interval '24 hours'
      AND p.id IS NOT NULL AND p.status IN ('pending', 'nothing_due') AND p.attempts = 0 AND NOT p.send_tried
      AND NOT EXISTS (SELECT 1 FROM public.payout_send_marks m WHERE m.payout_kind = 'shop' AND m.payout_id = p.id)) IS NOT TRUE THEN
    RAISE EXCEPTION 'problem_window_closed' USING ERRCODE = '55000',
      HINT = 'The 24 hours to report a problem are over. Contact support and we will help.';
  END IF;
  v_ref := 'shop_order_' || o.id::text;
  PERFORM pg_advisory_xact_lock(hashtextextended('declutter_fee_debt:' || o.seller_id::text, 0));
  UPDATE public.declutter_seller_fee_debts d SET remaining_cents = d.remaining_cents + x.back
    FROM (SELECT debt_id, sum(deducted_cents)::integer AS back FROM public.declutter_fee_debt_deductions
           WHERE payout_ref = v_ref GROUP BY debt_id) x
   WHERE d.id = x.debt_id AND d.seller_id = o.seller_id;
  DELETE FROM public.declutter_fee_debt_deductions WHERE payout_ref = v_ref;
  DELETE FROM public.shop_payouts WHERE id = p.id;
  UPDATE public.shop_orders SET status = 'accepted', handed_over_at = NULL, closed_at = NULL, close_reason = NULL
   WHERE id = o.id AND status = 'handed_over';
  UPDATE public.shop_handovers SET confirmed_at = NULL, confirmed_how = NULL, reported_after_at = now()
   WHERE order_id = o.id;
  RETURN public.shops_report_not_received(o.id, p_note, p_photo_path);
END;
$fn$;

REVOKE ALL ON FUNCTION public.shops_report_problem_after_handover(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_report_problem_after_handover(uuid, text, text) TO authenticated, service_role;

-- Restated from 20261221210904_shops_notices_name_and_open_the_order.sql.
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
      AND (public.shop_local_today() >= o.ready_date OR h.ready_at IS NOT NULL OR h.reported_after_at IS NOT NULL)) IS NOT TRUE THEN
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
    CASE WHEN h.no_show_at IS NOT NULL THEN
      format('The buyer says they were there for the order for %s. Louisiana Helpr will look at it before anyone is paid.',
             to_char(o.ready_date, 'FMMonth FMDD'))
    WHEN public.shop_order_is_service(o.id) OR h.reported_after_at IS NOT NULL THEN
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

-- Restated from 20261222070202_ftu1456_add_your_bank_notice_words.sql.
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
          -- CHANGED (SHO-263): after the buyer's own "I got it" the money waits 24 hours, so a problem can still be reported.
          now() + CASE WHEN p_how = 'buyer' THEN interval '24 hours' ELSE interval '0' END)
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
        format('Add your bank in You › Money to get your $%s. We send it as soon as you do.', to_char((v_send - v_setup_fee) / 100.0, 'FM999990.00'))
          || public.setup_fee_later_words(v_fee_later)
      -- CHANGED (owner 2026-11-20): no ID check for Shops, so a shop's payout never waits on it and the
      -- "Verify your ID in Settings" branch is gone.
      -- CHANGED (SHO-286): owed, not "on its way": nothing is sent yet (holds and the money job's turn may still
      -- apply); "Payment sent" says when it really goes out.
      ELSE format(CASE WHEN p_how = 'buyer' THEN '$%s is owed to you%s. We send it in 24 hours, once the buyer''s time to report a problem is over.'
                           ELSE '$%s is owed to you%s. We send it to your payout account shortly.' END, to_char((v_send - v_setup_fee) / 100.0, 'FM999990.00'),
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
        WHEN public.shop_order_is_service(o.id) THEN 'The work is done. If something is wrong, tap "Something''s wrong" on the order within 24 hours; after that the shop is paid. Thank you for buying local.'
        WHEN o.fulfillment IN ('shop_delivers', 'helpr_delivers') THEN 'The delivery is done. If something is wrong, tap "Something''s wrong" on the order within 24 hours; after that the shop is paid. Thank you for buying local.'
        ELSE 'The pickup is done. If something is wrong, tap "Something''s wrong" on the order within 24 hours; after that the shop is paid. Thank you for buying local.' END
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

-- Restated from 20261209061500_shops_problem_side_and_withdraw.sql.
CREATE OR REPLACE FUNCTION public.shop_handover_photo_access(p_name text, p_write boolean)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_order uuid;
  v_folder text;
BEGIN
  IF v_uid IS NULL OR p_name IS NULL OR p_write IS NULL
     -- Exactly <uid>/shops/<handover|problem|side>/<order>/<file>: no extra or empty segments.
     OR array_length(string_to_array(p_name, '/'), 1) IS DISTINCT FROM 5
     OR split_part(p_name, '/', 2) IS DISTINCT FROM 'shops'
     OR split_part(p_name, '/', 3) NOT IN ('handover', 'problem', 'side')  -- CHANGED (SHO-255): 'side'
     OR split_part(p_name, '/', 4) !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
     OR split_part(p_name, '/', 5) = '' THEN
    RETURN false;
  END IF;
  v_order := split_part(p_name, '/', 4)::uuid;
  v_folder := split_part(p_name, '/', 3);
  -- NEW (S018): the buyer's problem photo.
  IF v_folder = 'problem' THEN
    IF p_write THEN
      -- Only the buyer, into their own folder, while shops_report_not_received would take a report.
      RETURN split_part(p_name, '/', 1) = v_uid::text
         AND NOT public.is_caller_banned()
         AND EXISTS (SELECT 1 FROM public.shop_orders o
                       LEFT JOIN public.shop_handovers h ON h.order_id = o.id
                      WHERE o.id = v_order AND o.buyer_id = v_uid
                        AND o.captured_at IS NOT NULL AND h.problem_at IS NULL
                        AND ((o.status = 'accepted'
                              AND (public.shop_local_today() >= o.ready_date OR h.ready_at IS NOT NULL))
                          -- NEW (SHO-263): or in the 24 hours after the buyer's "I got it".
                          OR (o.status = 'handed_over' AND h.confirmed_how = 'buyer'
                              AND o.handed_over_at > now() - interval '24 hours')));
    END IF;
    -- Read: the uploader and an admin; never the shop.
    RETURN split_part(p_name, '/', 1) = v_uid::text OR public.has_role(v_uid, 'admin');
  END IF;
  -- NEW (SHO-255): the shop's photo for its side of an open problem.
  IF v_folder = 'side' THEN
    IF p_write THEN
      -- Only the shop, into its own folder, while a problem on its own order is open (shops_add_problem_side's rule).
      RETURN split_part(p_name, '/', 1) = v_uid::text
         AND NOT public.is_caller_banned()
         AND EXISTS (SELECT 1 FROM public.shop_orders o
                       JOIN public.shop_handovers h ON h.order_id = o.id
                      WHERE o.id = v_order AND o.seller_id = v_uid
                        AND o.status = 'accepted' AND h.problem_at IS NOT NULL);
    END IF;
    -- Read: the uploader and an admin; never the buyer (as the buyer's problem photo is never the shop's).
    RETURN split_part(p_name, '/', 1) = v_uid::text OR public.has_role(v_uid, 'admin');
  END IF;
  IF p_write THEN
    -- Only the shop, into its own folder, for its own charged order not yet handed over.
    RETURN split_part(p_name, '/', 1) = v_uid::text
       AND EXISTS (SELECT 1 FROM public.shop_orders o
                    WHERE o.id = v_order AND o.seller_id = v_uid AND o.status = 'accepted' AND o.captured_at IS NOT NULL);
  END IF;
  RETURN public.has_role(v_uid, 'admin')
      OR EXISTS (SELECT 1 FROM public.shop_orders o
                  WHERE o.id = v_order AND (o.buyer_id = v_uid OR o.seller_id = v_uid));
END;
$fn$;
REVOKE ALL ON FUNCTION public.shop_handover_photo_access(text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shop_handover_photo_access(text, boolean) TO authenticated, service_role;

-- Restated from 20261221210904_shops_notices_name_and_open_the_order.sql.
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
  ON CONFLICT (order_id) DO UPDATE SET shop_confirmed_at = now(), no_show_at = NULL  -- SHO-300: the shop takes its no-show report back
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

-- Restated from 20261216121600_shops_admin_own_case.sql.
CREATE OR REPLACE FUNCTION public.shops_admin_pay_shop(p_order_id uuid, p_note text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  o public.shop_orders;
  v_note text := btrim(COALESCE(p_note, ''));
  v_out jsonb;
  v_no_show boolean;
BEGIN
  IF v_uid IS NULL OR NOT public.has_role(v_uid, 'admin') THEN
    RAISE EXCEPTION 'admin_only' USING ERRCODE = '42501';
  END IF;
  -- NEW (SHO-421): never on an order the admin is part of.
  IF EXISTS (SELECT 1 FROM public.shop_orders x WHERE x.id = p_order_id AND v_uid IN (x.buyer_id, x.seller_id)) THEN
    RAISE EXCEPTION 'own_case' USING ERRCODE = '42501', HINT = 'Another admin must decide this.';
  END IF;
  IF char_length(v_note) NOT BETWEEN 1 AND 500 THEN
    RAISE EXCEPTION 'invalid_note' USING ERRCODE = '22023', HINT = 'Say why, in under 500 characters.';
  END IF;
  o := public.shop_lock_open_charged_order(p_order_id, true);
  SELECT h.no_show_at IS NOT NULL INTO v_no_show FROM public.shop_handovers h WHERE h.order_id = o.id;
  v_out := public.shop_complete_handover(o.id, 'admin');
  -- NEW (SHO-300/SHO-364): our team decided the no-show for the shop, so the buyer's strike is given now, not before.
  IF v_no_show THEN
    PERFORM public.shop_give_strike(o.buyer_id, 'buyer', 'buyer_no_show', o.id);
  END IF;
  INSERT INTO public.admin_audit_log (admin_id, action, target_type, target_id, details)
  VALUES (v_uid, 'shops_admin_pay_shop', 'shop_order', o.id::text, jsonb_build_object('note', v_note));
  RETURN v_out;
END;
$fn$;
REVOKE ALL ON FUNCTION public.shops_admin_pay_shop(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_admin_pay_shop(uuid, text) TO authenticated, service_role;

-- Restated from 20261222200301_sho321_shop_delivery_fee_back.sql.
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
  -- NEW (SHO-300): a reported no-show is answered with "I was there", not cancelled around.
  IF EXISTS (SELECT 1 FROM public.shop_handovers h WHERE h.order_id = o.id AND h.no_show_at IS NOT NULL) THEN
    RAISE EXCEPTION 'no_show_reported' USING ERRCODE = '55000',
      HINT = 'The shop says you missed this order. If you were there, tap "I was there".';
  END IF;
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
  -- NEW (SHO-321): the shop's own delivery fee goes back when no trip was made. Written before the shop's pay is
  -- worked out, so shop_owe_shop leaves it out.
  INSERT INTO public.shop_delivery_refunds (order_id, stripe_payment_intent_id, reason, refund_cents)
  SELECT o.id, o.stripe_payment_intent_id, 'no_trip', public.shop_untaken_delivery_cents(o.id)
   WHERE public.shop_untaken_delivery_cents(o.id) > 0
  ON CONFLICT (order_id) DO NOTHING;
  v_owed := public.shop_owe_shop(o.id);
  -- NEW (SHO-309): a Helpr delivery nobody picked up yet goes back on its own (trg_shop_orders_close_helpr_task wrote
  -- the row during the UPDATE above), so the buyer's words and the answer say so instead of "nothing is refunded".
  SELECT COALESCE(d.refund_cents, 0) INTO v_delivery FROM public.shop_delivery_refunds d WHERE d.order_id = o.id;
  v_delivery := COALESCE(v_delivery, 0);
  PERFORM public.declutter_notify(o.seller_id, 'payment', 'Order cancelled late',
    -- CHANGED (SHO-318): says the shop doesn't hand it over.
    format('The buyer cancelled the order for %s after your refund time, so you are paid for it ($%s). You don''t need to hand it over.' ||
           CASE WHEN o.fulfillment = 'shop_delivers' AND v_delivery > 0 THEN ' What the buyer paid for delivery went back to them, since you hadn''t driven yet.' ELSE '' END,
           to_char(o.ready_date, 'FMMonth FMDD'), to_char(v_owed / 100.0, 'FM999999990.00')),
    '/shops/dashboard?order=' || o.id::text, o.buyer_id);
  PERFORM public.declutter_notify(o.buyer_id, 'info', 'Order cancelled',
    -- CHANGED (SHO-309): with a delivery refund the order is not refunded, but the delivery money is.
    CASE WHEN v_delivery > 0 AND o.fulfillment = 'shop_delivers'
      THEN format('You cancelled after the shop''s cancel-for-a-refund time, so the shop is paid for the items. The $%s you paid for delivery is coming back to you, since no trip was made.', to_char(v_delivery / 100.0, 'FM999999990.00'))
      WHEN v_delivery > 0
      THEN 'You cancelled after the shop''s cancel-for-a-refund time, so the order isn''t refunded and the shop is paid for it. Your delivery money is coming back separately.'
      ELSE 'You cancelled after the shop''s cancel-for-a-refund time, so nothing is refunded and the shop is paid.' END,
    '/shops/orders?order=' || o.id::text, o.seller_id);
  RETURN jsonb_build_object('result', 'cancelled_late', 'order_id', o.id, 'refund_id', NULL, 'refund_cents', 0,
                            'delivery_refund_cents', v_delivery);
END;
$function$;
REVOKE ALL ON FUNCTION public.shops_buyer_cancel_order(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_buyer_cancel_order(uuid, text) TO authenticated, service_role;

-- Restated from 20261221210904_shops_notices_name_and_open_the_order.sql.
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
  v_no_show integer := 0;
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
       AND h.problem_at IS NULL AND h.confirmed_at IS NULL AND h.no_show_at IS NULL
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
       AND h.problem_at IS NULL AND h.confirmed_at IS NULL AND h.no_show_at IS NULL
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
  -- (c) NEW (SHO-300/SHO-364): a no-show the buyer did not answer in 48 hours is final: the shop is paid, the buyer
  -- gets the strike.
  FOR r IN
    SELECT o.id FROM public.shop_orders o
      JOIN public.shop_handovers h ON h.order_id = o.id
     WHERE o.status = 'accepted' AND o.captured_at IS NOT NULL
       AND h.no_show_at + interval '48 hours' <= now()
       AND h.problem_at IS NULL AND h.confirmed_at IS NULL AND h.shop_confirmed_at IS NULL
     ORDER BY h.no_show_at, o.id LIMIT 200
  LOOP
    BEGIN
      PERFORM public.shop_settle_no_show(r.id);
      v_no_show := v_no_show + 1;
    EXCEPTION WHEN OTHERS THEN
      PERFORM public.log_cron_defect('shop_handover_sweep', r.id::text, SQLERRM);
    END;
  END LOOP;
  RETURN jsonb_build_object('auto_handed_over', v_auto, 'held_nudged', v_nudged, 'held_to_admin', v_to_admin, 'no_show_settled', v_no_show);
END;
$function$;
REVOKE ALL ON FUNCTION public.shop_handover_sweep() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.shop_handover_sweep() TO service_role;
