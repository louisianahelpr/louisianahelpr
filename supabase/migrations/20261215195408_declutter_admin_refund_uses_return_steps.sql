-- DEC-238 (Declutter deep audit 12-03, P11; owner Q16 pick A, 2026-12-15 "fix all 35, use your picks"): when our team
-- refunds a sale after the handover, the buyer is no longer told to give back an item they never got, and an item the
-- buyer still has comes back through the return steps the app already has.
--
-- Before: declutter_refund_after_handover's last branch (20261118002340) told the buyer "Please give the item back to
-- the seller" and the seller "The buyer gives the item back" on every admin refund (not_as_described, admin_no_fault,
-- admin_buyer_fault), including a "never got it" request the seller declined and a return the buyer had already
-- dropped off with a photo. The money went at once and nothing tracked the return.
--
-- After:
--   * declutter_admin_decide_problem (restated from 20261211000500): a full refund for an item reported not as
--     described or damaged, not yet brought back, puts the sale's refund request in 'returning' (a request is made if
--     the problem was reported without one) with admin_refund_reason = the decision's reason. Nothing is refunded yet;
--     the payout stays held (declutter_sale_final reads 'returning', below). Both sides are told what happens next.
--   * declutter_sale_final (restated from 20261026155251; review MUST-FIX 2026-12-15): a 'returning' request holds the
--     sale BEFORE the decided-sale check. Deciding the problem marks it 'decided', and declutter_sale_decided read that
--     as final, so declutter_payouts_due paid the seller while the return was pending and the refund on "I got it back"
--     then failed payout_already_sent. Only 'returning' moved up: it is a full refund already promised, and it always
--     ends (refunded, or handed to the team at the deadline). 'open' and 'offered' keep their place after the decided
--     check, so an admin's "pay the seller" is still final at once.
--     Every other full refund (the item never arrived, already brought back, a no-show, safety or other report) is
--     refunded at once as before, with no give-back line.
--   * declutter_refund_item_returned (restated from 20261103150842): marks the item back first, then refunds under
--     admin_refund_reason when our team decided it (its fault decides the card fee, as before), else as the seller's
--     own full refund.
--   * declutter_refund_request_sweep (restated from 20261211171158): at the return deadline, a return our team decided
--     is refunded (not sent back to the team); the seller's own returns still go to the team as before.
--   * declutter_refund_after_handover (restated from 20261118002340): the admin branch drops both give-back sentences
--     and says the item is back when it is. Amounts, fee policies and payouts are unchanged.
-- Replay-safe: ADD COLUMN IF NOT EXISTS, the CHECK dropped and re-added, CREATE OR REPLACE.
-- Proof: src/test/pglite/declutterAdminRefundReturn.pglite.mjs. Guard: src/test/declutterAdminRefundReturn.test.ts.

ALTER TABLE public.declutter_refund_requests ADD COLUMN IF NOT EXISTS admin_refund_reason text;
ALTER TABLE public.declutter_refund_requests DROP CONSTRAINT IF EXISTS declutter_refund_requests_admin_refund_reason;
ALTER TABLE public.declutter_refund_requests ADD CONSTRAINT declutter_refund_requests_admin_refund_reason
  CHECK (admin_refund_reason IS NULL OR admin_refund_reason IN ('not_as_described', 'admin_no_fault', 'admin_buyer_fault'));
COMMENT ON COLUMN public.declutter_refund_requests.admin_refund_reason IS
  'DEC-238: set when our team decided a full refund that waits for the item back; the refund is sent under this reason on "I got it back" or at the deadline.';

-- Restated from 20261026155251; the one change is marked CHANGED (DEC-238 review).
CREATE OR REPLACE FUNCTION public.declutter_sale_final(p_order_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
  SELECT COALESCE((
    SELECT CASE
             WHEN o.status <> 'handed_over' THEN true
             -- CHANGED (DEC-238 review): a return in progress (a full refund promised, waiting for the item) holds even
             -- a sale whose problem our team decided, so the seller is never paid before that refund goes out.
             WHEN EXISTS (SELECT 1 FROM public.declutter_refund_requests r
                           WHERE r.order_id = o.id AND r.status = 'returning') THEN false
             WHEN public.declutter_sale_decided(o.id) THEN true
             WHEN EXISTS (SELECT 1 FROM public.declutter_refund_requests r
                           WHERE r.order_id = o.id AND r.status IN ('open', 'offered', 'returning')) THEN false
             WHEN o.handed_over_at IS NULL THEN true
             ELSE now() >= greatest(o.handed_over_at + interval '24 hours',
                                    COALESCE((SELECT r.declined_at + interval '24 hours' FROM public.declutter_refund_requests r
                                               WHERE r.order_id = o.id AND r.status = 'declined'), o.handed_over_at))
                           + interval '10 minutes'
           END
      FROM public.declutter_orders o WHERE o.id = p_order_id), false);
$fn$;
REVOKE ALL ON FUNCTION public.declutter_sale_final(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.declutter_sale_final(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.declutter_refund_after_handover(p_order_id uuid, p_reason text, p_part_cents integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  o public.declutter_orders;
  v_reserved integer;
  v_paid integer;
  v_refund uuid;
  v_refunded integer;
  v_cents integer;
  v_title text;
  v_policy text;
  v_never_got_it boolean;
  -- Shipping S6 2g: the shipping a buyer-fault refund of a delivered parcel keeps back (the label was spent).
  v_ship integer := 0;
  -- CHANGED (Q1928 gap 3): the reason the refund is recorded under.
  v_fee_reason text := p_reason;
  -- CHANGED (DEC-238): the item is back with the seller (they confirmed it, or the buyer left it with a photo).
  v_item_back boolean;
BEGIN
  IF p_reason IS NULL OR p_reason NOT IN ('refund_request_full', 'refund_request_part', 'not_as_described', 'admin_no_fault', 'admin_buyer_fault', 'seller_no_show') THEN
    RAISE EXCEPTION 'invalid_reason' USING ERRCODE = '22023';
  END IF;
  o := public.declutter_lock_order(p_order_id);
  -- CHANGED (Q?giftclose): a gift-only order (no payment intent, gift_cents > 0) can be refunded too.
  IF o.status <> 'handed_over' OR (o.stripe_payment_intent_id IS NULL AND COALESCE(o.gift_cents, 0) <= 0) THEN
    RAISE EXCEPTION 'order_not_handed_over' USING ERRCODE = '55000';
  END IF;
  -- CHANGED (Q?giftclose): a gift-only order's refund row has no payment intent, so it is found by the order.
  IF EXISTS (SELECT 1 FROM public.declutter_refunds r
              WHERE r.stripe_payment_intent_id = o.stripe_payment_intent_id
                 OR (o.stripe_payment_intent_id IS NULL AND r.stripe_payment_intent_id IS NULL AND r.order_id = o.id)) THEN
    RAISE EXCEPTION 'already_refunded' USING ERRCODE = '55000';
  END IF;
  PERFORM 1 FROM public.declutter_payouts p WHERE p.order_id = o.id FOR UPDATE;
  IF NOT public.declutter_payout_unsent(o.id) THEN
    RAISE EXCEPTION 'payout_already_sent' USING ERRCODE = '55000',
      HINT = 'The seller was already paid for this sale. Louisiana Helpr settles it by hand.';
  END IF;
  -- CHANGED (BUY-25, owner 10-30): only declutter_answer_refund's "never got it" sends this reason here.
  v_never_got_it := p_reason = 'seller_no_show';
  -- A delivery fee that paid a Helpr for the trip stays with the Helpr (owner #5, B69).
  v_reserved := public.declutter_delivery_reserved_cents(o.id);
  -- CHANGED (Shipping S6 2g): an admin buyer-fault refund of a shipped order leaves its bought label's shipping out
  -- (spec 5.3: a spent label is whoever caused it; declutter_record_refund's keep_buyer_fee check counts shipping -
  -- shipping reserved, so passing the whole total raised refund_amount_unknown). Every other reason is unchanged.
  IF p_reason = 'admin_buyer_fault' THEN
    v_ship := COALESCE(public.declutter_shipping_reserved_cents(o.id), 0);
  END IF;
  v_paid := o.total_cents - v_reserved - v_ship;
  -- CHANGED (Q1928 gap 3, lead 11-02): a nobody's-fault refund while the seller can no longer sell is the seller's
  -- card fee (seller_out), as at payment (owner answer 7). The buyer's notice reads the policy, so it drops the
  -- card-network sentence by itself.
  IF p_reason = 'admin_no_fault' AND public.declutter_seller_out(o.seller_id) THEN
    v_fee_reason := 'seller_out';
  END IF;
  IF p_reason = 'refund_request_part' THEN
    -- Q1998: tax on a part refund is never guessed. Declutter charges no tax today (declutter-checkout refuses it).
    IF o.tax_cents <> 0 THEN
      RAISE EXCEPTION 'part_refund_unavailable' USING ERRCODE = '55000';
    END IF;
    IF p_part_cents IS NULL OR p_part_cents <= 0 OR p_part_cents >= o.items_cents THEN
      RAISE EXCEPTION 'invalid_amount' USING ERRCODE = '22023';
    END IF;
    -- CHANGED (Q?giftclose): the gift share of the agreed part goes back to the gift balance (all of it on a gift-only
    -- order, proportional on a mixed one: declutter_refund_gift_split), the rest to the card. It was all card, so a
    -- gift-only order broke the no-card CHECK and a mixed order asked Stripe for the gift's share too.
    INSERT INTO public.declutter_refunds (order_id, stripe_payment_intent_id, reason, fee_policy, paid_cents, card_fee_cents,
                                          kept_cents, refund_cents, gift_refund_cents)
    VALUES (o.id, o.stripe_payment_intent_id, 'refund_request_part', 'agreed_part', v_paid, 0, 0, p_part_cents,
            COALESCE(public.declutter_refund_gift_split(o.id, p_part_cents), 0))
    RETURNING id INTO v_refund;
    v_refunded := p_part_cents;
  ELSE
    -- CHANGED (Q1935, restored: 2g was restated from a base before 20261102040952): the card fee prorated to the part
    -- refunded. CHANGED (Q1928 gap 3): recorded under v_fee_reason.
    v_refund := public.declutter_record_refund(o.id, o.stripe_payment_intent_id, v_fee_reason, v_paid,
      public.declutter_card_fee_left(o.card_fee_cents, o.total_cents, v_reserved));
    -- The whole sale is undone for the seller: nothing of the item price is theirs, and the item goes back.
    -- A seller delivery's rate went back to the buyer with it (no Helpr was paid for the trip), so it
    -- leaves the seller's payout too: their payout for this sale is 0 (20261027153244).
    v_refunded := o.items_cents + CASE WHEN o.handover = 'seller_delivery' THEN o.delivery_cents ELSE 0 END;
    UPDATE public.declutter_items SET status = 'withdrawn', updated_at = now()
     WHERE id IN (SELECT c.item_id FROM public.declutter_cart_items c WHERE c.order_id = o.id AND c.status = 'paid')
       AND status = 'completed';
  END IF;
  PERFORM public.declutter_rebook_payout(o.id, v_refunded);
  v_item_back := EXISTS (SELECT 1 FROM public.declutter_refund_requests x
                          WHERE x.order_id = o.id AND (x.returned_at IS NOT NULL OR x.return_dropped_off_at IS NOT NULL));
  SELECT r.refund_cents, r.fee_policy INTO v_cents, v_policy FROM public.declutter_refunds r WHERE r.id = v_refund;
  SELECT string_agg(i.title, ', ' ORDER BY i.title) INTO v_title
    FROM public.declutter_cart_items c JOIN public.declutter_items i ON i.id = c.item_id WHERE c.order_id = o.id;
  -- CHANGED (Q?giftclose): declutter_refund_notice_names_gift names the gift balance for the row's gift share (a
  -- card-only refund's text comes back as is), as declutter_close_paid_order's notice does since 20261105052751.
  PERFORM public.declutter_notify(o.buyer_id, 'payment', 'Refund on its way', public.declutter_refund_notice_names_gift(v_refund,
    CASE WHEN p_reason = 'refund_request_part'
         THEN format('$%s is coming back to your card for "%s". Keep the item.', to_char(v_cents / 100.0, 'FM999990.00'), COALESCE(v_title, 'your item'))
         WHEN v_never_got_it
         THEN format('$%s is coming back to your card for "%s". The seller agreed you never got it.%s',
                     to_char(v_cents / 100.0, 'FM999990.00'), COALESCE(v_title, 'your item'),
                     CASE WHEN v_reserved > 0 THEN ' What you paid for delivery went to the Helpr who made the trip.' ELSE '' END)
         WHEN p_reason = 'refund_request_full'
         THEN format('$%s is coming back to your card for "%s". The seller confirmed they have the item back.%s%s',
                     to_char(v_cents / 100.0, 'FM999990.00'), COALESCE(v_title, 'your item'),
                     CASE WHEN v_policy = 'keep_card_fee' THEN ' That''s all you paid, less the card cost.' ELSE '' END,
                     CASE WHEN v_reserved > 0 THEN ' What you paid for delivery went to the Helpr who made the trip.' ELSE '' END)
         -- CHANGED (DEC-238, owner Q16 pick A): an admin refund never asks for the item back here. When the item is with
         -- the buyer, declutter_admin_decide_problem starts the return steps instead and this runs on "I got it back"
         -- or at the deadline; an item that never arrived has nothing to give back.
         ELSE format('$%s is coming back to your card for "%s".%s%s%s',
                     to_char(v_cents / 100.0, 'FM999990.00'), COALESCE(v_title, 'your item'),
                     CASE WHEN v_item_back THEN ' The seller has the item back.' ELSE '' END,
                     CASE WHEN p_reason = 'admin_buyer_fault' AND v_ship > 0
                          THEN format(' The $%s for shipping is not refunded: the parcel was sent.', to_char(v_ship / 100.0, 'FM999990.00'))
                          WHEN p_reason = 'admin_buyer_fault' THEN ''
                          WHEN v_policy = 'keep_card_fee' THEN ' That''s all you paid, less the card cost.'
                          ELSE '' END,
                     CASE WHEN v_reserved > 0 THEN ' What you paid for delivery went to the Helpr who made the trip.' ELSE '' END)
    END),
    '/declutter?view=cart', o.seller_id);
  PERFORM public.declutter_notify(o.seller_id, 'payment', 'Buyer refunded',
    CASE WHEN p_reason = 'refund_request_part'
         THEN format('The buyer got $%s back for "%s". It comes out of your payout for this sale.', to_char(v_cents / 100.0, 'FM999990.00'), COALESCE(v_title, 'your item'))
         WHEN v_never_got_it
         THEN format('You agreed the buyer never got "%s" and the buyer was refunded, so there is no payout for this sale.', COALESCE(v_title, 'your item'))
         WHEN p_reason = 'refund_request_full'
         THEN format('You have "%s" back and the buyer was refunded, so there is no payout for this sale.', COALESCE(v_title, 'your item'))
         -- CHANGED (DEC-238): no give-back sentence (see the buyer's notice above).
         ELSE format('The buyer was refunded for "%s", so there is no payout for this sale.%s', COALESCE(v_title, 'your item'),
                     CASE WHEN v_item_back THEN ' The item is back with you.' ELSE '' END)
    END,
    '/declutter?view=selling', o.buyer_id);
  RETURN public.declutter_refund_answer(v_refund) || jsonb_build_object('refunded_items_cents', v_refunded);
END;
$function$;
REVOKE ALL ON FUNCTION public.declutter_refund_after_handover(uuid, text, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.declutter_refund_after_handover(uuid, text, integer) TO service_role;

CREATE OR REPLACE FUNCTION public.declutter_refund_item_returned(p_request_id uuid, p_photo_path text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_order uuid;
  o public.declutter_orders;
  r public.declutter_refund_requests;
  v_out jsonb;
BEGIN
  PERFORM public.require_feature('declutter_refund_requests');
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  SELECT x.order_id INTO v_order FROM public.declutter_refund_requests x WHERE x.id = p_request_id;
  IF v_order IS NULL THEN
    RAISE EXCEPTION 'refund_not_found' USING ERRCODE = 'PT404';
  END IF;
  o := public.declutter_lock_order(v_order);
  IF public.declutter_order_side(o.buyer_id, o.seller_id, v_uid) IS DISTINCT FROM 'seller' THEN
    RAISE EXCEPTION 'refund_not_found' USING ERRCODE = 'PT404';
  END IF;
  SELECT * INTO r FROM public.declutter_refund_requests WHERE id = p_request_id FOR UPDATE;
  IF r.status <> 'returning' THEN
    RAISE EXCEPTION 'refund_already_answered' USING ERRCODE = '55000';
  END IF;
  -- The optional photo: the seller's own, in the order's return folder, from the camera now.
  p_photo_path := NULLIF(btrim(p_photo_path), '');
  IF p_photo_path IS NOT NULL THEN
    IF NOT public.declutter_return_photo_ok(o.id, v_uid, p_photo_path) THEN
      RAISE EXCEPTION 'photo_not_uploaded' USING ERRCODE = '22023';
    END IF;
    IF NOT public.handover_photo_is_fresh('declutter-handover', p_photo_path) THEN
      RAISE EXCEPTION 'photo_too_old' USING ERRCODE = '22023',
        HINT = 'Take a new photo now: a handover photo must be taken in the last 10 minutes.';
    END IF;
  END IF;
  -- No deadline on the seller's own confirmation: until the sweep hands it to an admin (status changes), the
  -- seller may still say the item is back, and the buyer is refunded.
  -- CHANGED (DEC-238): the item is marked back first, so the refund's notices say so; a return our team decided
  -- (admin_refund_reason) refunds under that decision's reason (its fault decides the card fee), not as the seller's own.
  UPDATE public.declutter_refund_requests SET returned_at = now(), returned_photo_path = p_photo_path WHERE id = r.id;
  v_out := public.declutter_refund_after_handover(o.id, COALESCE(r.admin_refund_reason, 'refund_request_full'), NULL);
  UPDATE public.declutter_refund_requests
     SET status = 'agreed', refund_id = (v_out->>'refund_id')::uuid, settled_at = now()
   WHERE id = r.id;
  RETURN v_out || jsonb_build_object('result', 'refunded');
END;
$fn$;

CREATE OR REPLACE FUNCTION public.declutter_refund_request_sweep()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  d record;
  r public.declutter_refund_requests;
  v_n integer := 0;
  -- CHANGED (DEC-238): returns our team decided, refunded at the deadline.
  v_refunded integer := 0;
  v_out jsonb;
BEGIN
  FOR d IN
    SELECT x.id, x.order_id FROM public.declutter_refund_requests x
     WHERE (x.status = 'open' AND x.answer_by <= now()) OR (x.status = 'offered' AND x.offer_answer_by <= now())
        OR (x.status = 'returning' AND x.return_by <= now() AND public.declutter_return_backstop_at(x) <= now())
     ORDER BY x.created_at
     LIMIT 200
  LOOP
    BEGIN
      PERFORM public.declutter_lock_order(d.order_id);
      SELECT * INTO r FROM public.declutter_refund_requests WHERE id = d.id FOR UPDATE;
      -- CHANGED (DEC-238, owner Q16 pick A): a return our team decided is not sent back to the team at its deadline:
      -- the refund goes out then (the seller did not confirm in time), under the decision's reason.
      IF r.status = 'returning' AND r.admin_refund_reason IS NOT NULL AND public.declutter_return_backstop_at(r) <= now() THEN
        v_out := public.declutter_refund_after_handover(d.order_id, r.admin_refund_reason, NULL);
        UPDATE public.declutter_refund_requests
           SET status = 'agreed', refund_id = (v_out->>'refund_id')::uuid, settled_at = now()
         WHERE id = r.id;
        v_refunded := v_refunded + 1;
      ELSIF (r.status = 'open' AND r.answer_by <= now()) OR (r.status = 'offered' AND r.offer_answer_by <= now())
         OR (r.status = 'returning' AND public.declutter_return_backstop_at(r) <= now()) THEN
        PERFORM public.declutter_refund_request_to_admin(r.id,
          CASE WHEN r.status = 'open' THEN 'the seller did not answer in 24 hours'
               WHEN r.status = 'returning' AND r.return_dropped_off_at IS NOT NULL
                 THEN 'the buyer dropped the item off with a photo but the seller did not confirm getting it back'
                      -- CHANGED (FTU-0850): the photo's place proves nothing while the seller's spot was unconfirmed.
                      || CASE WHEN r.return_spot_unchecked THEN '. Where the photo was taken was not checked: the map could not find the seller''s address'
                              ELSE '' END
               WHEN r.status = 'returning' THEN 'the seller agreed to a full refund but did not confirm getting the item back in time'
               ELSE format('the seller offered $%s back and the buyer did not answer in 24 hours', to_char(r.offer_cents / 100.0, 'FM999990.00')) END);
        v_n := v_n + 1;
      END IF;
    EXCEPTION WHEN OTHERS THEN
      -- One bad request never stops the rest; it is logged and retried next run (lh-money-escrow review, should-fix 3).
      PERFORM public.log_cron_defect('declutter_refund_request_sweep', d.id::text, SQLERRM);
    END;
  END LOOP;
  RETURN jsonb_build_object('to_admin', v_n, 'refunded', v_refunded);
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_refund_request_sweep() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.declutter_refund_request_sweep() TO service_role;

CREATE OR REPLACE FUNCTION public.declutter_admin_decide_problem(p_problem_id uuid, p_decision text, p_fault text,
  p_strike boolean, p_note text, p_false_report boolean DEFAULT false, p_part_cents integer DEFAULT NULL)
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
  v_out jsonb;
  v_task public.helpr_tasks;
  -- CHANGED (B45): the Helpr a 'helpr' fault falls on: the task's Helpr, or, once released, the one released.
  v_fault_helpr uuid;
  -- CHANGED (DEC-237): the strike's reason follows the problem, not only whose fault it was.
  v_strike_reason text;
  -- CHANGED (DEC-238): the sale's refund request, and whether this refund waits for the item to come back.
  v_rq public.declutter_refund_requests;
  v_return boolean := false;
BEGIN
  IF v_uid IS NULL OR NOT public.has_role(v_uid, 'admin') THEN
    RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501';
  END IF;
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  -- D2-14 (owner 2026-10-29: allow partial): 'refund_part' gives back exactly p_part_cents of the item price.
  IF p_decision IS NULL OR p_decision NOT IN ('refund_buyer', 'pay_seller', 'refund_part')
     OR (p_decision = 'refund_part') <> (p_part_cents IS NOT NULL)
     -- CHANGED (LEAD-ADMIN-HELPR-FAULT): 'helpr', the Helpr's fault in a delivery they never brought (checked below).
     OR p_fault IS NULL OR p_fault NOT IN ('seller', 'buyer', 'none', 'helpr')
     OR p_strike IS NULL OR (p_strike AND p_fault = 'none')
     -- AL-5: a false report is its own explicit choice, never NULL; its strike is the false-report strike, not a
     -- second one on top.
     OR p_false_report IS NULL OR (p_false_report AND p_strike) THEN
    RAISE EXCEPTION 'invalid_decision' USING ERRCODE = '22023';
  END IF;
  SELECT x.order_id INTO v_order FROM public.declutter_problems x WHERE x.id = p_problem_id;
  IF v_order IS NULL THEN
    RAISE EXCEPTION 'problem_not_found' USING ERRCODE = 'PT404';
  END IF;
  o := public.declutter_lock_order(v_order);
  IF v_uid IN (o.buyer_id, o.seller_id) THEN
    -- Another admin decides a sale you are part of (both reviews, 2026-10-15).
    RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501', HINT = 'Another admin must decide a sale you are part of.';
  END IF;
  -- Slice 5: the order's Helpr task, if any.
  SELECT t.* INTO v_task FROM public.declutter_order_deliveries od JOIN public.helpr_tasks t ON t.id = od.task_id
   WHERE od.order_id = o.id;
  v_fault_helpr := COALESCE(v_task.helpr_id, v_task.released_helpr_id);
  -- CHANGED (B45): nor a delivery you were released from.
  IF v_task.id IS NOT NULL AND (v_uid IS NOT DISTINCT FROM v_task.helpr_id OR v_uid IS NOT DISTINCT FROM v_task.released_helpr_id) THEN
    RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501', HINT = 'Another admin must decide a delivery you made.';
  END IF;
  SELECT * INTO p FROM public.declutter_problems WHERE id = p_problem_id FOR UPDATE;
  IF p.status <> 'open' THEN
    RAISE EXCEPTION 'problem_already_decided' USING ERRCODE = '55000';
  END IF;
  -- AL-5 (anti-lying #5, owner 2026-10-28): "The report was false" goes against the person who reported it. Only
  -- a buyer's or a seller's report (a Helpr's report is a delivery matter, struck on the Helpr's own record); the
  -- reporter's side is at fault; and the decision goes the other way: a buyer's false report pays the seller, a
  -- seller's false report refunds the buyer.
  IF p_false_report AND (p.reporter_side NOT IN ('buyer', 'seller') OR p.reporter_id IS NULL
                         OR p_fault IS DISTINCT FROM p.reporter_side
                         OR p_decision IS DISTINCT FROM CASE p.reporter_side WHEN 'buyer' THEN 'pay_seller' ELSE 'refund_buyer' END) THEN
    RAISE EXCEPTION 'false_report_mismatch' USING ERRCODE = '22023',
      HINT = 'A false report goes against whoever reported it: their side is at fault, and the decision goes the other way.';
  END IF;
  -- Slice 5 (lh-money-escrow review #1): refunding the buyer on a delivery the
  -- Helpr already has pays the Helpr for the trip (B69). For an item reported
  -- damaged or not received that would pay the Helpr who may have caused it,
  -- so the admin decides it explicitly instead: "Damaged in delivery" (row 43,
  -- declutter_admin_decide_delivery_damage: the Helpr is not paid) or
  -- "Pay the seller".
  -- B77: after a Helpr's "the seller wasn't there" the item never left the
  -- seller, so "Pay the seller" would close a sale the buyer never received
  -- (lh-money-escrow re-review #2). The admin refunds the buyer instead (whose
  -- fault decides the card fee); the item stays with the seller.
  IF p_decision = 'pay_seller' AND p.reporter_side = 'helpr' THEN
    -- CHANGED (BUY-36): those words are only true before the Helpr picked it up.
    IF v_task.status IN ('picked_up', 'delivered') THEN
      RAISE EXCEPTION 'delivery_decision_needed' USING ERRCODE = '55000',
        HINT = 'The Helpr has this item. Decide it as nobody''s fault, the Helpr''s fault, or damaged in delivery.';
    END IF;
    RAISE EXCEPTION 'delivery_decision_needed' USING ERRCODE = '55000',
      HINT = 'The item never left the seller. Refund the buyer, and say whose fault it was.';
  END IF;
  -- CHANGED (BUY-36): a delivery reported as can't finish is decided by fault too: a plain refund would pay the Helpr.
  IF p_decision IN ('refund_buyer', 'refund_part') AND v_task.status = 'picked_up' AND v_task.stuck_at IS NOT NULL THEN
    RAISE EXCEPTION 'delivery_decision_needed' USING ERRCODE = '55000',
      HINT = 'The Helpr has this item. Decide it as nobody''s fault, the Helpr''s fault, or damaged in delivery.';
  END IF;
  IF p_decision IN ('refund_buyer', 'refund_part') AND p.reason IN ('damaged', 'not_received')
     AND v_task.status IN ('picked_up', 'delivered') THEN
    RAISE EXCEPTION 'delivery_decision_needed' USING ERRCODE = '55000',
      HINT = 'The Helpr has this item. Decide it as damaged in delivery, or pay the seller.';
  END IF;
  -- CHANGED (LEAD-ADMIN-HELPR-FAULT, owner rule 10-30 "Helpr's fault, Helpr bears it"): a disputed "the Helpr didn't
  -- come" is decided as the Helpr's fault only as a full refund before the handover, on a delivery a Helpr took and
  -- never picked up. The buyer gets everything back, delivery included; the card fee is a debt on that Helpr, taken
  -- from their next payout (declutter_record_refund 'helpr_fault'); they are not paid; the strike is theirs. After a
  -- pickup the delivery is decided as can't finish (declutter_admin_decide_stuck_delivery) or as damaged.
  IF p_fault = 'helpr' AND (p_decision <> 'refund_buyer' OR o.status <> 'paid' OR p_false_report
                            OR v_task.id IS NULL OR v_fault_helpr IS NULL
                            -- CHANGED (B45, lead 10-31): or released after the Helpr didn't come and not taken again (back up
                            -- for another Helpr, helpr_id NULL): the released Helpr's id decides it.
                            OR NOT (v_task.status = 'accepted' OR (v_task.status = 'open' AND v_task.helpr_id IS NULL))) THEN
    RAISE EXCEPTION 'helpr_fault_not_possible' USING ERRCODE = '22023',
      HINT = 'The Helpr''s fault is a full refund, before the handover, on a delivery a Helpr took and never picked up.';
  END IF;
  -- D2-14: a part refund exists only after the handover (the buyer keeps the item; before it, the order is refunded
  -- in full or the sale goes ahead), above $0 and below the item price (declutter_refund_after_handover checks again).
  IF p_decision = 'refund_part' AND o.status <> 'handed_over' THEN
    RAISE EXCEPTION 'part_refund_after_handover_only' USING ERRCODE = '55000',
      HINT = 'A part refund is for an item the buyer keeps. Before the handover, refund in full or pay the seller.';
  END IF;
  IF p_decision = 'refund_part' AND (p_part_cents <= 0 OR p_part_cents >= o.items_cents) THEN
    RAISE EXCEPTION 'invalid_amount' USING ERRCODE = '22023',
      HINT = 'A part refund is above $0 and below the item price. To give it all back, choose Refund the buyer.';
  END IF;
  -- CHANGED (DEC-237): a seller at fault on a no-show (or an item the buyer never got before the handover) missed a
  -- pickup; on an item not as described or damaged, it wasn't as described. A buyer at fault on a no-show or "I didn't
  -- get it" before the handover didn't pick it up. Anything else (a safety report, "something else", any buyer fault
  -- after the handover) says plainly that our team decided it ('problem_decided'), never a thing that didn't happen.
  v_strike_reason := CASE
    WHEN p_fault = 'seller' AND (p.reason = 'no_show' OR (p.reason = 'not_received' AND o.status = 'paid')) THEN 'seller_no_show'
    WHEN p_fault = 'seller' AND p.reason IN ('not_as_described', 'damaged') THEN 'not_as_described'
    WHEN p_fault = 'buyer' AND o.status = 'paid' AND p.reason IN ('no_show', 'not_received') THEN 'not_picked_up'
    ELSE 'problem_decided' END;
  UPDATE public.declutter_problems
     SET status = 'decided', decision = p_decision, fault = p_fault, strike_given = p_strike,
         admin_note = left(p_note, 1000), decided_by = v_uid, decided_at = now()
   WHERE id = p.id;
  IF o.status = 'handed_over' THEN
    -- 141d: a problem reported in the window after the handover. The payout is still held (never sent).
    IF p_decision = 'refund_part' THEN
      -- D2-14: exactly the amount decided, the buyer keeps the item; the rest of the payout still goes to the seller.
      v_out := public.declutter_refund_after_handover(o.id, 'refund_request_part', p_part_cents);
    ELSIF p_decision = 'pay_seller' THEN
      v_out := jsonb_build_object('result', 'seller_keeps', 'order_id', o.id);
      PERFORM public.declutter_notify(o.buyer_id, 'payment', 'Sale is final',
        'We looked at both sides. The seller keeps the payment, and the sale is final.', '/declutter?view=cart', o.seller_id);
      PERFORM public.declutter_notify(o.seller_id, 'payment', 'Sale is final',
        'We looked at both sides. You keep the payment; we send it to your payout account.', '/declutter?view=selling', o.buyer_id);
    ELSE
      -- CHANGED (DEC-238, owner Q16 pick A, 2026-12-15): a full refund for an item the buyer still has (not as
      -- described or damaged) uses the return steps the app already has: the request goes to 'returning' with this
      -- decision's reason, and the refund is sent when the seller taps "I got it back" (declutter_refund_item_returned)
      -- or at the deadline (declutter_refund_request_sweep). No return when the item never arrived, or when the buyer
      -- already brought it back: refunded now, with no give-back line.
      SELECT * INTO v_rq FROM public.declutter_refund_requests WHERE order_id = o.id FOR UPDATE;
      v_return := p.reason IN ('not_as_described', 'damaged')
        AND v_rq.reason IS DISTINCT FROM 'not_received'
        AND v_rq.return_dropped_off_at IS NULL AND v_rq.returned_at IS NULL
        AND v_rq.status IS DISTINCT FROM 'agreed';
      IF v_return THEN
        PERFORM 1 FROM public.declutter_payouts x WHERE x.order_id = o.id FOR UPDATE;
        IF NOT public.declutter_payout_unsent(o.id) THEN
          RAISE EXCEPTION 'payout_already_sent' USING ERRCODE = '55000',
            HINT = 'The seller was already paid for this sale. Louisiana Helpr settles it by hand.';
        END IF;
        IF v_rq.id IS NULL THEN
          INSERT INTO public.declutter_refund_requests (order_id, reason, note, status, answer_by, return_agreed_at, return_by,
                                                        problem_id, is_seed, admin_refund_reason)
          VALUES (o.id, p.reason, 'Our team decided a refund once the item is back.', 'returning', now(), now(),
                  now() + interval '72 hours', p.id, COALESCE(o.is_seed, false),
                  CASE p_fault WHEN 'seller' THEN 'not_as_described' WHEN 'buyer' THEN 'admin_buyer_fault' ELSE 'admin_no_fault' END);
        ELSE
          UPDATE public.declutter_refund_requests
             SET status = 'returning', return_agreed_at = COALESCE(return_agreed_at, now()),
                 return_by = now() + interval '72 hours', problem_id = COALESCE(problem_id, p.id),
                 admin_refund_reason = CASE p_fault WHEN 'seller' THEN 'not_as_described' WHEN 'buyer' THEN 'admin_buyer_fault' ELSE 'admin_no_fault' END
           WHERE id = v_rq.id;
        END IF;
        v_out := jsonb_build_object('result', 'returning', 'order_id', o.id);
      ELSE
        v_out := public.declutter_refund_after_handover(o.id,
          CASE p_fault WHEN 'seller' THEN 'not_as_described' WHEN 'buyer' THEN 'admin_buyer_fault' ELSE 'admin_no_fault' END, NULL);
      END IF;
    END IF;
    IF p_strike THEN
      PERFORM public.declutter_give_strike(CASE WHEN p_fault = 'seller' THEN o.seller_id ELSE o.buyer_id END, p_fault,
        v_strike_reason, -- CHANGED (DEC-237)
        (SELECT c.item_id FROM public.declutter_cart_items c WHERE c.order_id = o.id ORDER BY c.id LIMIT 1),
        'Our team decided a reported problem on a Declutter sale against you.',
        (SELECT c.id FROM public.declutter_cart_items c WHERE c.order_id = o.id ORDER BY c.id LIMIT 1));
    END IF;
  ELSIF p_decision = 'pay_seller' THEN
    v_out := public.declutter_complete_handover(o.id, 'admin');
    IF p_strike THEN
      PERFORM public.declutter_give_strike(CASE WHEN p_fault = 'seller' THEN o.seller_id ELSE o.buyer_id END, p_fault,
        v_strike_reason, -- CHANGED (DEC-237)
        (SELECT c.item_id FROM public.declutter_cart_items c WHERE c.order_id = o.id ORDER BY c.id LIMIT 1),
        'Our team decided a reported problem on a Declutter sale against you.', NULL);
    END IF;
  ELSIF p_fault = 'helpr' THEN
    -- CHANGED (LEAD-ADMIN-HELPR-FAULT): the task fails first (it keeps its Helpr, so the refund's debt finds them, and
    -- declutter_close_paid_order neither pays nor reopens it), then the full refund.
    -- CHANGED (B45): a released task gets its released Helpr back first, so the refund's debt (declutter_record_refund
    -- reads the task's Helpr) falls on them and the task stops being offered to other Helprs.
    UPDATE public.helpr_tasks SET status = 'failed', helpr_id = v_fault_helpr, closed_at = now(), close_note = 'Decided as the Helpr''s fault', updated_at = now()
     WHERE id = v_task.id;
    PERFORM public.helpr_task_log(v_task.id, 'failed', v_uid, 'decided: helpr fault');
    IF p_strike THEN
      PERFORM public.helpr_task_give_job_strike(v_fault_helpr, 'delivery_no_show', v_task.id, 'Our team decided you did not come for a Helpr delivery');
    END IF;
    v_out := public.declutter_close_paid_order(o.id, 'helpr_fault', NULL, NULL, NULL);
    PERFORM public.declutter_notify(v_fault_helpr, 'warning', 'Delivery decided',
      format('Our team decided "%s" wasn''t delivered because of you. You are not paid for this delivery, and the buyer''s card cost comes out of your next payout.', v_task.title),
      '/declutter?tab=deliver', NULL);
  ELSE
    v_out := public.declutter_close_paid_order(o.id,
      CASE p_fault WHEN 'seller' THEN 'not_as_described' WHEN 'buyer' THEN 'admin_buyer_fault' ELSE 'admin_no_fault' END,
      CASE WHEN p_strike THEN p_fault END,
      v_strike_reason, -- CHANGED (DEC-237)
      'Our team decided a reported problem on a Declutter sale against you.');
  END IF;
  -- D2-5 (audit 1b #5): a refund request that came to the admin with this problem ends with the decision, so
  -- neither refund panel keeps saying "Louisiana Helpr is looking". A refund closes it as agreed (with the
  -- refund), paying the seller closes it as declined. Only on a handed-over sale: a request exists only there.
  IF o.status = 'handed_over' THEN
    UPDATE public.declutter_refund_requests
       SET status = CASE WHEN p_decision IN ('refund_buyer', 'refund_part') THEN 'agreed' ELSE 'declined' END,
           refund_id = CASE WHEN p_decision IN ('refund_buyer', 'refund_part') THEN (v_out->>'refund_id')::uuid ELSE refund_id END,
           settled_at = CASE WHEN p_decision IN ('refund_buyer', 'refund_part') THEN now() ELSE settled_at END,
           declined_at = CASE WHEN p_decision IN ('refund_buyer', 'refund_part') THEN declined_at ELSE now() END
     WHERE order_id = o.id AND problem_id = p.id AND status = 'to_admin';
  END IF;
  -- A2-14 (20261028223738): both sides are told the decision. The one path that already said it (a sale already
  -- handed over, "Pay the seller", above) is left as it is; every other path only sent the handover or refund
  -- notice, which never said Louisiana Helpr had decided. A refund's amount stays in its own notice.
  IF NOT (o.status = 'handed_over' AND p_decision = 'pay_seller') THEN
    PERFORM public.declutter_notify(o.buyer_id, 'payment',
      CASE WHEN o.paid_with = 'free' AND p_decision = 'pay_seller' THEN 'The free handover stands'
              WHEN o.paid_with = 'free' THEN 'Free pickup cancelled by our team'
              WHEN p_decision = 'pay_seller' THEN 'Sale is final'
              WHEN p_decision = 'refund_part' THEN 'Part refund on your Declutter order'
              ELSE 'Refund on your Declutter order' END,
      format('We looked at both sides of the problem with %s. %s', public.declutter_order_items_named(o.id),
        CASE WHEN o.paid_with = 'free' AND p_decision = 'pay_seller' THEN 'The handover stands.'
             WHEN o.paid_with = 'free' THEN 'This free pickup is cancelled.'
             WHEN p_decision = 'pay_seller' THEN 'The seller keeps the payment, and the sale is final.'
             WHEN p_decision = 'refund_part' THEN 'We are refunding you part of the price, and you keep the item. A separate notice says how much.'
             WHEN p_fault = 'helpr' THEN 'It was the Helpr''s fault, so all of your money is coming back, delivery included.'
             -- CHANGED (DEC-238): the refund waits for the item.
             WHEN v_return THEN 'We decided to refund you. Give the item back to the seller; message the seller from your order. Your refund is sent as soon as the seller confirms they have it, or in 3 days at the latest.'
             ELSE 'We are refunding you. A separate notice says how much.' END),
      '/declutter?tab=buying', o.seller_id);
    PERFORM public.declutter_notify(o.seller_id, 'payment',
      CASE WHEN o.paid_with = 'free' AND p_decision = 'pay_seller' THEN 'The free handover stands'
              WHEN o.paid_with = 'free' THEN 'Free pickup cancelled by our team'
              WHEN p_decision = 'pay_seller' THEN 'Sale is final'
              WHEN p_decision = 'refund_part' THEN 'Part refund on your Declutter order'
              ELSE 'Refund on your Declutter order' END,
      format('We looked at both sides of the problem with %s. %s', public.declutter_order_items_named(o.id),
        CASE WHEN o.paid_with = 'free' AND p_decision = 'pay_seller' THEN 'The handover stands.'
             WHEN o.paid_with = 'free' THEN 'This free pickup is cancelled.'
             WHEN p_decision = 'pay_seller' THEN 'You keep the payment.'
             WHEN p_decision = 'refund_part' THEN 'We are refunding the buyer part of the price; it comes out of your payout for this sale, and the buyer keeps the item.'
             WHEN v_return THEN 'We decided to refund the buyer, so this sale is cancelled. When the buyer gives the item back, tap "I got it back" and the refund is sent. If you don''t confirm within 3 days, the refund is sent anyway.'
             ELSE 'We are refunding the buyer, so this sale is cancelled.' END),
      '/declutter?tab=selling', o.buyer_id);
  END IF;
  -- AL-5: the reporter's Declutter strike for a proven false report (3 active strikes = locked out of Declutter,
  -- declutter_assert_member). Given after the decision, so a refusal above gives none; recorded on the problem
  -- (strike_given) and in the audit row.
  IF p_false_report THEN
    UPDATE public.declutter_problems SET strike_given = true WHERE id = p.id;
    PERFORM public.declutter_give_strike(p.reporter_id, p.reporter_side, 'false_report',
      (SELECT c.item_id FROM public.declutter_cart_items c WHERE c.order_id = o.id ORDER BY c.id LIMIT 1),
      'Louisiana Helpr looked at the problem you reported on a Declutter sale and found it was not true.', NULL);
  END IF;
  INSERT INTO public.admin_audit_log (admin_id, action, target_type, target_id, details)
  VALUES (v_uid, 'declutter_problem_decided', 'declutter_problem', p.id::text,
          jsonb_build_object('order_id', o.id, 'decision', p_decision, 'fault', p_fault, 'strike', p_strike,
                             'false_report', p_false_report, 'part_cents', p_part_cents, 'result', v_out));
  RETURN v_out;
END;
$function$
;
REVOKE ALL ON FUNCTION public.declutter_admin_decide_problem(uuid, text, text, boolean, text, boolean, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_admin_decide_problem(uuid, text, text, boolean, text, boolean, integer) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.declutter_refund_item_returned(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_refund_item_returned(uuid, text) TO authenticated, service_role;
