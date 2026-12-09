-- Fix queue 1203 Q4-10, DEC-135 review (merged duplicates): the seller's "Buyer paid" bell still had two open parts.
-- (1) A seller with no payouts set up (profiles.stripe_payouts_enabled not true) was never told to add a bank first;
-- only the "You sold" email said so (declutterSellerEmail.ts needsPayoutSetup). (2) It said "The buyer paid ..." where
-- other Declutter notices name the buyer (owner 11-11, "everywhere"; declutter_take_item, 20261208001000).
-- This restates the newest declutter_mark_order_paid (20261208002317_declutter_seller_paid_next_step.sql) VERBATIM,
-- with two marked changes ("CHANGED (DEC-135 review)"): the seller's notice names the buyer through member_display_name
-- unless declutter_names_hidden(buyer, seller) is true (then "The buyer", the old words), and when the seller's
-- payouts are not on it ends with one line to add a bank and links to /profile?tab=payment instead of Selling.
-- Nothing about money, refunds, payouts or booking changes; the buyer's notice is unchanged.
-- Spanish shapes: supabase/functions/_shared/noticeEs.ts. Proof: src/test/pglite/declutterSellerPaidNextStep.pglite.mjs.
--
-- REPLAY-SAFETY: CREATE OR REPLACE of the same signature; the grants are restated as they were.

CREATE OR REPLACE FUNCTION public.declutter_mark_order_paid(p_order_id uuid, p_payment_intent_id text, p_amount_cents integer,
  p_paid_at timestamptz, p_card_fee_cents integer)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  o record;
  v_lines integer;
  v_live integer;
  v_deadline timestamptz;
  v_refund uuid;
  v_reason text;
  v_found boolean;
  r record;
  v_void record;
  v_cant boolean;
  v_items_ok boolean;
  v_pickup text;
  -- CHANGED (DEC-135 review): who the seller's "Buyer paid" names, and whether their payouts are on.
  v_buyer_name text;
  v_payouts_on boolean;
  -- CHANGED (Q2106): a call with NO payment intent and 0 cents is the gift-paid step: redeem_gift_card_for_declutter_order
  -- calls it, in its own transaction, once the buyer's gift card covers the whole order. It never records a refund (no
  -- card money moved): any answer but 'paid' raises, so the redeem rolls back and the gift is untouched.
  v_gift_only boolean := p_payment_intent_id IS NULL;
BEGIN
  IF (v_gift_only AND p_amount_cents IS DISTINCT FROM 0)
     OR (NOT v_gift_only AND (p_payment_intent_id !~ '^pi_' OR p_amount_cents IS NULL OR p_amount_cents <= 0))
     OR p_paid_at IS NULL THEN
    RAISE EXCEPTION 'invalid_payment' USING ERRCODE = '22023';
  END IF;

  -- Lock order: items -> order -> lines.
  PERFORM 1 FROM public.declutter_items i
   WHERE i.id IN (SELECT c.item_id FROM public.declutter_cart_items c WHERE c.order_id = p_order_id)
   ORDER BY i.id FOR UPDATE;
  SELECT * INTO o FROM public.declutter_orders WHERE id = p_order_id FOR UPDATE;
  v_found := FOUND;
  -- A payment already answered with a refund keeps that answer (replays).
  SELECT r2.id INTO v_refund FROM public.declutter_refunds r2 WHERE r2.stripe_payment_intent_id = p_payment_intent_id;
  IF v_refund IS NOT NULL THEN
    RETURN public.declutter_refund_answer(v_refund);
  END IF;
  -- CHANGED (Q2106): the gift-paid step only ever pays an open order whose whole price its redeemed gift covers.
  IF v_gift_only AND (NOT v_found OR o.status <> 'awaiting_payment'
      OR o.gift_cents IS DISTINCT FROM o.total_cents + o.setup_fee_cents
      OR NOT EXISTS (SELECT 1 FROM public.gift_cards g WHERE g.id = o.gift_card_id AND g.declutter_order_id = o.id
                        AND g.status = 'redeemed')) THEN
    RAISE EXCEPTION 'gift_payment_not_payable' USING ERRCODE = 'P0001';
  END IF;
  IF NOT v_found THEN
    RETURN public.declutter_refund_answer(
      public.declutter_record_refund(NULL, p_payment_intent_id, 'order_missing', p_amount_cents, p_card_fee_cents));
  END IF;
  -- 141d: a replayed payment event for a HANDED-OVER sale is the same payment, never a new one to refund
  -- (before this it fell through to 'order_closed' and refunded the whole sale while the seller was paid).
  IF o.status IN ('paid', 'refunded', 'handed_over') THEN
    IF o.stripe_payment_intent_id IS NOT DISTINCT FROM p_payment_intent_id THEN
      RETURN jsonb_build_object('result', 'already_paid');
    END IF;
    RETURN public.declutter_refund_answer(
      public.declutter_record_refund(o.id, p_payment_intent_id, 'duplicate_payment', p_amount_cents, p_card_fee_cents));
  END IF;
  -- Q2352: the page charged the sale plus the one-time setup fee frozen on the order, or the sale alone: a page
  -- opened by a declutter-checkout that did not know the fee yet (the migration deploys before the edge,
  -- functions-deploy.yml waits for db-deploy; lh-money-escrow review of the Q2352 branch #1). Then the fee was
  -- not charged: it is marked so, nothing is claimed, and the account pays it at its next first-time step.
  -- CHANGED (Q2106): the card pays what the order's gift card did not (o.gift_cents, 0 with no gift). The
  -- setup-fee-not-known page predates gift cards at checkout, so it is only ever an order with no gift.
  IF p_amount_cents + o.gift_cents IS DISTINCT FROM o.total_cents + o.setup_fee_cents
     AND NOT (o.setup_fee_cents > 0 AND o.gift_cents = 0 AND p_amount_cents = o.total_cents) THEN
    RETURN public.declutter_refund_answer(
      public.declutter_record_refund(o.id, p_payment_intent_id, 'amount_mismatch', p_amount_cents, p_card_fee_cents));
  END IF;
  IF o.setup_fee_cents > 0 AND o.gift_cents = 0 AND p_amount_cents = o.total_cents AND o.setup_fee_state IS NULL THEN
    UPDATE public.declutter_orders SET setup_fee_state = 'not_charged' WHERE id = p_order_id;
  END IF;
  PERFORM 1 FROM public.declutter_cart_items c WHERE c.order_id = p_order_id ORDER BY c.item_id FOR UPDATE;
  SELECT min(c.checkout_by) INTO v_deadline FROM public.declutter_cart_items c WHERE c.order_id = p_order_id;
  -- Read once (lh-money-escrow review of 1da32feffe #3): can the seller sell.
  v_cant := public.declutter_seller_out(o.seller_id);

  IF o.status = 'superseded' THEN
    -- B40 (lh-money-escrow review 3b #2): the app expires the old page BEFORE
    -- a restarted checkout can replace it, and refuses to replace a page that
    -- was already paid, so a payment on an order the BUYER restarted means
    -- they went around the app: their own doing, the card fee is kept. A page
    -- that Stripe itself timed out ('session_expired') cannot take a payment;
    -- if one lands anyway, that is ours.
    RETURN public.declutter_refund_answer(
      public.declutter_record_refund(o.id, p_payment_intent_id,
        CASE WHEN o.close_reason = 'superseded' THEN 'buyer_restarted_checkout' ELSE 'superseded' END,
        p_amount_cents, p_card_fee_cents));
  END IF;

  IF o.status = 'expired' THEN
    IF o.close_reason IN ('seller_cancelled', 'seller_blocked') THEN
      -- Row 60: the seller backed out of a sale the buyer paid for. Paid before
      -- the cancel, or after it on a page the cancel should have closed (the
      -- app expires it; a seller who cancels around the app leaves it open):
      -- either way the seller caused it and pays the card fee (lh-money-escrow
      -- review 3b #5).
      v_reason := 'seller_backed_out';
    ELSIF o.close_reason = 'seller_out' THEN
      -- Owner 2026-10-17 (answer 7): the deadline sweep closed this checkout
      -- because the seller could no longer sell (banned, suspended, 3 Declutter
      -- strikes, an under-18 birthday or flagged business-like), and the buyer
      -- paid anyway: every cent back, and the card fee is the SELLER's debt.
      v_reason := 'seller_out';
    ELSIF o.close_reason = 'missed_checkout' AND v_deadline IS NOT NULL
          AND p_paid_at <= v_deadline + interval '1 hour' THEN
      -- B41: paid in time, recorded late. The strike goes. BUY-1: the sale no
      -- longer stands; the hold was released, so the payment is refunded in full.
      UPDATE public.declutter_strikes s
         SET removed_at = now()
       WHERE s.cart_line_id IN (SELECT c.id FROM public.declutter_cart_items c WHERE c.order_id = p_order_id)
         AND s.reason = 'missed_checkout' AND s.removed_at IS NULL;
      SELECT count(*), count(*) FILTER (WHERE c.status = 'missed') INTO v_lines, v_live
        FROM public.declutter_cart_items c WHERE c.order_id = p_order_id;
      -- The items part apart from the blocks part (lh-money-escrow review of
      -- 905501cb2 #1): whether the seller being out is the one thing that
      -- stops the sale is judged on the items alone, as path (c) does.
      v_items_ok := v_lines > 0 AND v_live = v_lines
        AND NOT EXISTS (SELECT 1 FROM public.declutter_cart_items c JOIN public.declutter_items i ON i.id = c.item_id
                         WHERE c.order_id = p_order_id AND i.status NOT IN ('live', 'paused'))
        AND NOT EXISTS (SELECT 1 FROM public.declutter_cart_items c
                          JOIN public.declutter_cart_items c2 ON c2.item_id = c.item_id AND c2.id <> c.id
                         WHERE c.order_id = p_order_id AND c2.status IN ('in_cart', 'paid'));
      -- BUY-1 (lead 10-31): the hold was already released (the item went back on sale and the offers it closed
      -- reopened), so the sale is never brought back. The strike still goes (paid in time). The buyer's notice is
      -- sent below, once the reason is known (CHANGED, Q1926 buyer half).
      -- Owner 2026-10-17 (answer 7): when the seller being out is the ONLY
      -- thing that stops the sale, the seller (not us) owes the card fee; the
      -- buyer still gets every cent. Anything else is ours.
      -- CHANGED (Q1926): a SELLER who blocked the buyer backed out, as on an open checkout (path c): the reason is
      -- seller_backed_out (the seller owes the card fee), not order_closed (we paid it). Like seller_out, only when
      -- the items alone would still let the sale stand; if they went to someone else the block stopped nothing.
      v_reason := CASE WHEN v_items_ok AND EXISTS (SELECT 1 FROM public.user_blocks b
                                                    WHERE b.blocker_id = o.seller_id AND b.blocked_id = o.buyer_id)
                       THEN 'seller_backed_out'
                       WHEN v_items_ok AND v_cant THEN 'seller_out'
                       -- CHANGED (Q1926 buyer half, owner 2026-11-03): a BUYER who blocked the seller ended the sale
                       -- themselves, as on an open checkout (path c): buyer_cancelled, the card fee is kept.
                       WHEN EXISTS (SELECT 1 FROM public.user_blocks b
                                     WHERE b.blocker_id = o.buyer_id AND b.blocked_id = o.seller_id)
                       THEN 'buyer_cancelled'
                       ELSE 'order_closed' END;
      -- CHANGED (Q1926 buyer half): "every cent" only when every cent comes back.
      PERFORM public.declutter_notify(o.buyer_id, 'payment', 'Your strike was removed',
        CASE WHEN v_reason = 'buyer_cancelled'
             THEN 'You paid in time, so the missed-checkout strike is gone. The item''s hold had already ended, so we''re refunding your payment. You blocked the seller, so the card cost isn''t refunded.'
             ELSE 'You paid in time, so the missed-checkout strike is gone. The hold on the item had already ended, so every cent is coming back to your card.' END,
        '/declutter?view=cart', o.seller_id);
      v_refund := public.declutter_record_refund(o.id, p_payment_intent_id, v_reason, p_amount_cents, p_card_fee_cents);
      IF v_reason = 'seller_out' THEN
        PERFORM public.declutter_seller_out_fee_notice(v_refund);
      END IF;
      RETURN public.declutter_refund_answer(v_refund);
    ELSE
      v_reason := 'order_closed';
    END IF;
    IF v_reason IS NOT NULL THEN
      v_refund := public.declutter_record_refund(o.id, p_payment_intent_id, v_reason, p_amount_cents, p_card_fee_cents);
      IF v_reason = 'seller_out' THEN
        PERFORM public.declutter_seller_out_fee_notice(v_refund);
      END IF;
      RETURN public.declutter_refund_answer(v_refund);
    END IF;
  END IF;

  IF o.status <> 'awaiting_payment' THEN
    RETURN public.declutter_refund_answer(
      public.declutter_record_refund(o.id, p_payment_intent_id, 'order_closed', p_amount_cents, p_card_fee_cents));
  END IF;
  SELECT count(*), count(*) FILTER (WHERE c.status = 'in_cart') INTO v_lines, v_live
    FROM public.declutter_cart_items c WHERE c.order_id = p_order_id;
  -- Every line must still be in the cart, every item still reserved, and the
  -- seller still able to sell to this buyer.
  v_items_ok := v_lines > 0 AND v_live = v_lines
     AND NOT EXISTS (SELECT 1 FROM public.declutter_cart_items c JOIN public.declutter_items i ON i.id = c.item_id
                      WHERE c.order_id = p_order_id AND i.status <> 'reserved');
  IF NOT v_items_ok
     OR v_cant
     OR EXISTS (SELECT 1 FROM public.user_blocks b
                 WHERE (b.blocker_id = o.seller_id AND b.blocked_id = o.buyer_id)
                    OR (b.blocker_id = o.buyer_id AND b.blocked_id = o.seller_id)) THEN
    -- CHANGED (Q2106): no card money moved on the gift-paid step, so nothing is refunded: refuse, and the redeem
    -- rolls back (the buyer keeps the gift and the order stays as it was).
    IF v_gift_only THEN
      RAISE EXCEPTION 'gift_payment_not_payable' USING ERRCODE = 'P0001';
    END IF;
    -- Who made it unpayable decides who bears the card fee (lh-authz-rls
    -- review 3b #1): a seller who blocked the buyer backed out (row 60); a
    -- BUYER who blocked the seller cancelled it themselves, so the card fee is
    -- kept (owner: never absorb a fee; otherwise blocking would be a free way to
    -- make us pay it); anything else is ours.
    v_reason := CASE WHEN EXISTS (SELECT 1 FROM public.user_blocks b
                                   WHERE b.blocker_id = o.seller_id AND b.blocked_id = o.buyer_id)
                     THEN 'seller_backed_out'
                     -- Owner 2026-10-17 (answer 7): a seller who can no longer
                     -- sell owes the card fee and the buyer gets every cent,
                     -- even if the buyer also blocked them; only when the
                     -- sale was otherwise still whole.
                     WHEN v_cant AND v_items_ok THEN 'seller_out'
                     WHEN EXISTS (SELECT 1 FROM public.user_blocks b
                                   WHERE b.blocker_id = o.buyer_id AND b.blocked_id = o.seller_id)
                     THEN 'buyer_cancelled'
                     ELSE 'order_closed' END;
    UPDATE public.declutter_orders SET status = 'expired', close_reason = 'not_payable', closed_at = now() WHERE id = p_order_id;
    UPDATE public.declutter_cart_items SET order_id = NULL WHERE order_id = p_order_id AND status = 'in_cart';
    v_refund := public.declutter_record_refund(o.id, p_payment_intent_id, v_reason, p_amount_cents, p_card_fee_cents);
    IF v_reason = 'seller_out' THEN
      PERFORM public.declutter_seller_out_fee_notice(v_refund);
    END IF;
    RETURN public.declutter_refund_answer(v_refund);
  END IF;
  UPDATE public.declutter_orders
     SET status = 'paid', paid_at = now(), stripe_paid_at = p_paid_at, stripe_payment_intent_id = p_payment_intent_id,
         -- CHANGED (Q2106): the card fee is the card's share only: none on a gift-paid order, and on a mixed order the
         -- estimate is of what the card paid. An order with no gift is exactly as before.
         card_fee_cents = CASE WHEN v_gift_only THEN 0
                               WHEN o.gift_cents > 0 THEN least(p_amount_cents, greatest(0, COALESCE(p_card_fee_cents, public.declutter_card_fee_estimate(p_amount_cents))))
                               ELSE least(o.total_cents, greatest(0, COALESCE(p_card_fee_cents, public.declutter_card_fee_estimate(o.total_cents)))) END
   WHERE id = p_order_id AND status = 'awaiting_payment';
  FOR r IN
    UPDATE public.declutter_cart_items c SET status = 'paid', closed_at = now()
     WHERE c.order_id = p_order_id AND c.status = 'in_cart'
    RETURNING c.item_id
  LOOP
    UPDATE public.declutter_items SET status = 'sold', updated_at = now()
     WHERE id = r.item_id AND status = 'reserved';
  END LOOP;
  -- B110 (owner 11-01): the pickup time the buyer chose at checkout is booked now, exactly as declutter_book_pickup's
  -- 'booked' branch (a 30-minute booking at the start, and the handover code), when it is still ahead and inside the
  -- 7-day deadline. One already past (a late payment) is not booked: the buyer picks a time after paying, as before.
  IF o.handover IN ('porch', 'pickup_home', 'meetup') AND o.pickup_slot_start IS NOT NULL
     AND o.pickup_slot_start > now() AND o.pickup_slot_start + interval '30 minutes' <= now() + interval '7 days' THEN
    INSERT INTO public.declutter_bookings (order_id, buyer_id, seller_id, slot_start, slot_end)
    VALUES (o.id, o.buyer_id, o.seller_id, o.pickup_slot_start, o.pickup_slot_start + interval '30 minutes')
    ON CONFLICT (order_id) DO NOTHING;
    INSERT INTO public.declutter_handovers (order_id, code) VALUES (o.id, public.declutter_new_handover_code())
    ON CONFLICT (order_id) DO NOTHING;
    v_pickup := public.declutter_pickup_time_words(o.id);
  END IF;
  -- CHANGED (DEC-135): the seller's "Buyer paid" gave no next step for a delivery, a seller delivery, a shipment or a
  -- pickup with no time booked yet, and never said a porch pickup's set-out photo is what gets them paid
  -- (declutter_porch_photo, 20261028235709). One plain next step per handover, added to the pickup words.
  v_pickup := NULLIF(concat_ws(' ', v_pickup,
    CASE
      WHEN o.handover = 'porch' AND v_pickup IS NOT NULL
        THEN 'Once it''s out, post a photo of it from Selling. That photo is how you get paid.'
      WHEN o.handover = 'meetup' AND v_pickup IS NULL
        THEN 'They pick a time to meet next, and we''ll tell you when they do.'
      WHEN o.handover IN ('porch', 'pickup_home') AND v_pickup IS NULL
        THEN 'They pick a pickup time next, and we''ll tell you when they do.'
      WHEN o.handover = 'delivery'
        THEN 'A Helpr picks it up from you and brings it to them. Open Selling to see when.'
      WHEN o.handover = 'seller_delivery'
        THEN 'You deliver it. Open Selling to see the day and time.'
      WHEN o.handover = 'ship'
        THEN 'Ship it as shown in Selling.'
    END), '');
  PERFORM public.declutter_notify(o.buyer_id, 'payment', 'Payment received',
    -- CHANGED (Q2106): what the buyer paid in all, the gift card's share included (p_amount_cents is the card's).
    format('You paid %s for %s. %s', public.declutter_price_text(p_amount_cents + o.gift_cents), public.declutter_order_items_named(p_order_id),
           public.declutter_paid_next_step(p_order_id)),
    '/declutter?view=cart', o.seller_id);
  -- CHANGED (DEC-135 review): name the buyer (owner 11-11), never across a block or a ban (declutter_names_hidden,
  -- as declutter_take_item does); a buyer with no name to show stays "The buyer". A seller whose payouts are not on is
  -- told to add a bank now, and the bell opens the payment tab (as the "You sold" email's needsPayoutSetup line does).
  IF NOT public.declutter_names_hidden(o.buyer_id, o.seller_id) THEN
    SELECT public.member_display_name(bp.full_name, NULL) INTO v_buyer_name FROM public.profiles bp WHERE bp.user_id = o.buyer_id;
  END IF;
  v_payouts_on := EXISTS (SELECT 1 FROM public.profiles sp WHERE sp.user_id = o.seller_id AND sp.stripe_payouts_enabled IS TRUE);
  PERFORM public.declutter_notify(o.seller_id, 'payment', 'Buyer paid',
    format('%s paid %s for %s. %sYou''re paid 24 hours after the handover.%s', COALESCE(NULLIF(v_buyer_name, ''), 'The buyer'),
           public.declutter_price_text(o.items_cents), public.declutter_order_items_named(p_order_id), COALESCE(v_pickup || ' ', ''),
           CASE WHEN v_payouts_on THEN '' ELSE ' Add your bank with Stripe now (about 5 minutes) so your money goes out right after the handover.' END),
    CASE WHEN v_payouts_on THEN '/declutter?view=selling' ELSE '/profile?tab=payment' END, o.buyer_id);
  PERFORM public.declutter_claim_setup_fee(p_order_id);
  RETURN jsonb_build_object('result', 'paid');
END;
$function$
;

REVOKE ALL ON FUNCTION public.declutter_mark_order_paid(uuid, text, integer, timestamptz, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.declutter_mark_order_paid(uuid, text, integer, timestamptz, integer) TO service_role;
