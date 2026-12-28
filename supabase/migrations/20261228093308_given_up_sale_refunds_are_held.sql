-- A Declutter sale refund that gave up is on Held for review, and can be settled there (ADM-15, audit 2026-12-27)
--
-- After 12 failed tries a sale refund stays 'failed'. The buyer reads "our team is sending it by hand", but the held list
-- had a gave-up part for delivery refunds, pay-raise refunds, delivery Helpr pay, shop payouts and shop refunds, and none
-- for this one, so Payouts said nothing was held. It is listed now, and "Mark settled by hand" takes it. Both functions are
-- restated from 20261221210907 with only that added. A row still being retried is not listed and not settled.
CREATE OR REPLACE FUNCTION public.admin_payouts_held_for_review()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
BEGIN
  IF NOT public.has_role((SELECT auth.uid()), 'admin') THEN
    RAISE EXCEPTION 'admin_only' USING ERRCODE = '42501';
  END IF;
  RETURN (SELECT COALESCE(jsonb_agg(held.h || jsonb_build_object(
      'payee_account', (SELECT pr.stripe_account_id FROM public.profiles pr WHERE pr.user_id = (held.h ->> 'payee_id')::uuid),
      -- DEC-301: a held Declutter payout names the sale. The group of these two kinds is 'declutter_order_<order id>'.
      'order_id', CASE WHEN held.h ->> 'kind' IN ('declutter', 'declutter_manager') THEN substring(held.h ->> 'stripe_group' FROM 17) END,
      'items', CASE WHEN held.h ->> 'kind' IN ('declutter', 'declutter_manager')
                    THEN public.declutter_order_items_named(substring(held.h ->> 'stripe_group' FROM 17)::uuid) END,
      'sibling_refs', (SELECT COALESCE(jsonb_agg(to_jsonb(sb) ORDER BY sb.ref), '[]'::jsonb) FROM (
          SELECT 'declutter' AS kind, x.id, x.stripe_transfer_id AS ref, x.amount_cents FROM public.declutter_payouts x
           WHERE x.seller_id = (held.h ->> 'payee_id')::uuid AND x.stripe_transfer_id IS NOT NULL
          UNION ALL
          SELECT 'helpr_task', x.id, x.stripe_transfer_id, x.amount_cents FROM public.helpr_task_payouts x
           WHERE x.helpr_id = (held.h ->> 'payee_id')::uuid AND x.stripe_transfer_id IS NOT NULL
          UNION ALL
          SELECT 'shop', x.id, x.stripe_transfer_id, x.amount_cents FROM public.shop_payouts x JOIN public.shop_orders so ON so.id = x.order_id
           WHERE so.seller_id = (held.h ->> 'payee_id')::uuid AND x.stripe_transfer_id IS NOT NULL
          UNION ALL
          SELECT 'declutter_manager', x.id, x.stripe_transfer_id, x.amount_cents FROM public.declutter_manager_payouts x
           WHERE x.manager_id = (held.h ->> 'payee_id')::uuid AND x.stripe_transfer_id IS NOT NULL
          LIMIT 20) sb))
    ORDER BY held.h ->> 'held_at'), '[]'::jsonb) FROM (
    SELECT to_jsonb(x) AS h FROM (
      SELECT 'declutter' AS kind, p.id, p.seller_id AS payee_id, p.amount_cents, p.review_reason AS reason, p.review_held_at AS held_at,
             'declutter_order_' || p.order_id::text AS stripe_group, false AS gave_up
        FROM public.declutter_payouts p WHERE p.status = 'held_for_review'
      UNION ALL
      -- Manager mode: the manager's share, sent in the same order's transfer group as the seller's payout.
      SELECT 'declutter_manager', p.id, p.manager_id, p.amount_cents, p.review_reason, p.review_held_at,
             'declutter_order_' || p.order_id::text, false
        FROM public.declutter_manager_payouts p WHERE p.status = 'held_for_review'
      UNION ALL
      -- The REAL transfer group a Helpr's delivery payout is sent in: its Declutter order's.
      SELECT 'helpr_task', p.id, p.helpr_id, p.amount_cents, p.review_reason, p.review_held_at,
             CASE WHEN t.source_kind = 'declutter_delivery' THEN 'declutter_order_' || t.source_id::text
                  WHEN t.source_kind = 'shop_delivery' THEN 'shop_order_' || t.source_id::text END, false
        FROM public.helpr_task_payouts p LEFT JOIN public.helpr_tasks t ON t.id = p.task_id WHERE p.status = 'held_for_review'
      UNION ALL
      -- Q1931: a Helpr's delivery pay that used its 12 tries (helpr_task_payouts_due takes attempts < 12): it is
      -- sent by hand in Stripe and recorded here, or it stays 'failed' (and blocks the Helpr's deletion) for good.
      SELECT 'helpr_task', p.id, p.helpr_id, p.amount_cents, 'gave_up: ' || COALESCE(p.last_error, 'no error recorded'), p.created_at,
             CASE WHEN t.source_kind = 'declutter_delivery' THEN 'declutter_order_' || t.source_id::text
                  WHEN t.source_kind = 'shop_delivery' THEN 'shop_order_' || t.source_id::text END, true
        FROM public.helpr_task_payouts p LEFT JOIN public.helpr_tasks t ON t.id = p.task_id
       WHERE p.status = 'failed' AND p.attempts >= 12
      UNION ALL
      SELECT 'shop', p.id, o.seller_id, p.amount_cents, p.review_reason, p.review_held_at, 'shop_order_' || p.order_id::text, false
        FROM public.shop_payouts p JOIN public.shop_orders o ON o.id = p.order_id WHERE p.status = 'held_for_review'
      UNION ALL
      SELECT 'declutter_refund', r.id, o.buyer_id, r.refund_cents, r.review_reason, r.review_held_at, r.stripe_payment_intent_id, false
        FROM public.declutter_refunds r LEFT JOIN public.declutter_orders o ON o.id = r.order_id WHERE r.status = 'held_for_review'
      UNION ALL
      -- CHANGED (ADM-15): a sale refund that used its 12 tries (declutter_refunds_due takes attempts < 12). The buyer was
      -- told our team is sending it by hand (declutter_refund_gave_up_check), and nothing in admin listed it.
      -- The amount is what is still owed: the gift part comes off only when it really went back (declutter_gift_restores), so
      -- a gift that could not be given back shows. Nothing owed any more = not listed.
      SELECT 'declutter_refund', r.id, o.buyer_id, r.refund_cents - COALESCE(g.restore_cents, 0), 'gave_up: ' || COALESCE(r.last_error, 'no error recorded'), r.created_at,
             r.stripe_payment_intent_id, true
        FROM public.declutter_refunds r LEFT JOIN public.declutter_orders o ON o.id = r.order_id
        LEFT JOIN public.declutter_gift_restores g ON g.refund_key = 'declutter_refund:' || r.id::text
       WHERE r.status = 'failed' AND r.attempts >= 12 AND r.refund_cents > COALESCE(g.restore_cents, 0)
      UNION ALL
      SELECT 'delivery_refund', d.id, o.buyer_id, d.refund_cents, d.review_reason, d.review_held_at, d.stripe_payment_intent_id, false
        FROM public.declutter_delivery_refunds d LEFT JOIN public.declutter_orders o ON o.id = d.order_id WHERE d.status = 'held_for_review'
      UNION ALL
      -- Q1931: a delivery-fee refund that used its 12 tries (declutter_delivery_refunds_due takes attempts < 12).
      SELECT 'delivery_refund', d.id, o.buyer_id, d.refund_cents, 'gave_up: ' || COALESCE(d.last_error, 'no error recorded'), d.created_at,
             d.stripe_payment_intent_id, true
        FROM public.declutter_delivery_refunds d LEFT JOIN public.declutter_orders o ON o.id = d.order_id
       WHERE d.status = 'failed' AND d.attempts >= 12
      UNION ALL
      -- Q1931 (raise refunds): a delivery pay-raise refund that used its 12 tries (declutter_delivery_raise_refunds_due
      -- takes refund_attempts < 12). A raise is its own payment, so the Stripe reference is the raise's PaymentIntent.
      SELECT 'raise_refund', g.id, o.buyer_id, g.refund_cents, 'gave_up: ' || COALESCE(g.refund_last_error, 'no error recorded'),
             g.created_at, g.stripe_payment_intent_id, true
        FROM public.declutter_delivery_raises g LEFT JOIN public.declutter_orders o ON o.id = g.order_id
       WHERE g.status = 'refunding' AND g.refund_attempts >= 12
      UNION ALL
      -- Shops: an app refund held because a refund made in Stripe stands on its order.
      SELECT 'shop_refund', r.id, o.buyer_id, r.refund_cents - r.gift_refund_cents, r.review_reason, r.review_held_at, r.stripe_payment_intent_id, false
        FROM public.shop_refunds r JOIN public.shop_orders o ON o.id = r.order_id WHERE r.status = 'held_for_review'
      UNION ALL
      -- SHO-441: a shop payout that used its 12 tries (shop_payouts_due takes attempts < 12). It is paid by hand in
      -- Stripe and recorded here; before this it stayed 'failed' for good with no way to record the hand payment.
      SELECT 'shop', p.id, o.seller_id, p.amount_cents, 'gave_up: ' || COALESCE(p.last_error, 'no error recorded'), p.created_at,
             'shop_order_' || p.order_id::text, true
        FROM public.shop_payouts p JOIN public.shop_orders o ON o.id = p.order_id
       WHERE p.status = 'failed' AND p.attempts >= 12
      UNION ALL
      -- SHO-441: a Shops refund that used its 12 tries (shop_refunds_due takes attempts < 12).
      SELECT 'shop_refund', r.id, o.buyer_id, r.refund_cents - r.gift_refund_cents, 'gave_up: ' || COALESCE(r.last_error, 'no error recorded'), r.created_at,
             r.stripe_payment_intent_id, true
        FROM public.shop_refunds r JOIN public.shop_orders o ON o.id = r.order_id
       WHERE r.status = 'failed' AND r.attempts >= 12
    ) x) held);
END;
$fn$;
REVOKE ALL ON FUNCTION public.admin_payouts_held_for_review() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_payouts_held_for_review() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.admin_payout_settle_by_hand(p_kind text, p_id uuid, p_ref text, p_amount_cents integer, p_note text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_note text := btrim(COALESCE(p_note, ''));
  v_ref text := btrim(COALESCE(p_ref, ''));
  v_stripe text;
  v_other text;
  v_status text;
  v_pi text;
  v_adopted boolean := false;
  v_payout boolean := p_kind IN ('declutter', 'helpr_task', 'shop', 'declutter_manager');
  v_succeeded boolean;
  v_refund_cents integer;
  v_card_cents integer;
  v_hand_cents integer;
  v_order uuid;
  v_attempts integer;
  o public.shop_orders;
  v_payee uuid;
  v_paid_order uuid;
  v_for text;
  v_link text;
BEGIN
  IF v_uid IS NULL OR NOT public.has_role(v_uid, 'admin') THEN
    RAISE EXCEPTION 'admin_only' USING ERRCODE = '42501';
  END IF;
  IF char_length(v_note) NOT BETWEEN 1 AND 500 THEN
    RAISE EXCEPTION 'invalid_note' USING ERRCODE = '22023', HINT = 'Say how it was settled, in under 500 characters.';
  END IF;
  IF p_amount_cents IS NULL OR p_amount_cents <= 0 THEN
    RAISE EXCEPTION 'invalid_amount' USING ERRCODE = '22023', HINT = 'Enter the amount it was settled for.';
  END IF;
  IF v_ref ~* '^other:' THEN
    v_other := left(btrim(regexp_replace(v_ref, '^other:', '', 'i')), 300);
    IF char_length(v_other) < 3 THEN
      RAISE EXCEPTION 'invalid_stripe_ref' USING ERRCODE = '22023', HINT = 'Say how it was paid outside Stripe, after "other:".';
    END IF;
  ELSIF (v_payout AND v_ref ~ '^(tr|po)_[A-Za-z0-9]+$') OR (NOT v_payout AND v_ref ~ '^(re|pyr)_[A-Za-z0-9]+$') THEN
    v_stripe := v_ref;
  ELSE
    RAISE EXCEPTION 'invalid_stripe_ref' USING ERRCODE = '22023',
      HINT = 'A Stripe transfer / payout id (tr_..., po_...) for a payout, a refund id (re_...) for a refund, or "other: how it was paid".';
  END IF;
  -- Shops: the order row lock first (one lock order for every Shops money path: the order,
  -- then its refund / payout rows, then hand-refund rows).
  IF p_kind = 'shop' THEN
    SELECT order_id INTO v_order FROM public.shop_payouts WHERE id = p_id;
  ELSIF p_kind = 'shop_refund' THEN
    SELECT order_id INTO v_order FROM public.shop_refunds WHERE id = p_id;
  END IF;
  IF v_order IS NOT NULL THEN
    SELECT * INTO o FROM public.shop_orders WHERE id = v_order FOR UPDATE;
  END IF;
  IF p_kind = 'declutter' THEN
    SELECT status INTO v_status FROM public.declutter_payouts WHERE id = p_id FOR UPDATE;
  ELSIF p_kind = 'helpr_task' THEN
    SELECT status, attempts INTO v_status, v_attempts FROM public.helpr_task_payouts WHERE id = p_id FOR UPDATE;
  ELSIF p_kind = 'shop' THEN
    SELECT status, attempts INTO v_status, v_attempts FROM public.shop_payouts WHERE id = p_id FOR UPDATE;
  ELSIF p_kind = 'declutter_refund' THEN
    -- CHANGED (ADM-15): on a given-up one the gift part comes off only when it really went back, as the list shows it.
    SELECT r.status, r.refund_cents - CASE WHEN r.status = 'failed' THEN COALESCE((SELECT g.restore_cents FROM public.declutter_gift_restores g
                                                                                   WHERE g.refund_key = 'declutter_refund:' || r.id::text), 0) ELSE 0 END,
           r.attempts, r.stripe_payment_intent_id, r.refund_cents - r.gift_refund_cents
      INTO v_status, v_refund_cents, v_attempts, v_pi, v_card_cents
      FROM public.declutter_refunds r WHERE r.id = p_id FOR UPDATE;
  ELSIF p_kind = 'delivery_refund' THEN
    SELECT status, refund_cents, attempts, stripe_payment_intent_id, refund_cents - gift_refund_cents
      INTO v_status, v_refund_cents, v_attempts, v_pi, v_card_cents
      FROM public.declutter_delivery_refunds WHERE id = p_id FOR UPDATE;
  ELSIF p_kind = 'raise_refund' THEN
    SELECT status, refund_cents, refund_attempts INTO v_status, v_refund_cents, v_attempts
      FROM public.declutter_delivery_raises WHERE id = p_id FOR UPDATE;
  ELSIF p_kind = 'shop_refund' THEN
    SELECT status, refund_cents - gift_refund_cents, attempts INTO v_status, v_refund_cents, v_attempts FROM public.shop_refunds WHERE id = p_id FOR UPDATE;
  ELSIF p_kind = 'declutter_manager' THEN
    SELECT status INTO v_status FROM public.declutter_manager_payouts WHERE id = p_id FOR UPDATE;
  ELSE
    RAISE EXCEPTION 'invalid_kind' USING ERRCODE = '22023';
  END IF;
  -- Q1931: a Declutter delivery row that used its 12 tries ('failed', attempts >= 12: no queue offers it again)
  -- is settled here too; a row still being retried is not.
  IF v_status IS DISTINCT FROM 'held_for_review'
     -- SHO-441: a Shops payout or refund that used its 12 tries is settled here too.
     AND NOT (p_kind IN ('helpr_task', 'delivery_refund', 'shop', 'shop_refund', 'declutter_refund') AND v_status = 'failed' AND v_attempts >= 12)
     -- Q1931 (raise refunds): a raise refund keeps 'refunding' while it is retried; only one past its 12 tries.
     AND NOT (p_kind = 'raise_refund' AND v_status = 'refunding' AND v_attempts >= 12) THEN
    RAISE EXCEPTION 'not_held_for_review' USING ERRCODE = '55000';
  END IF;
  -- Shops refund (run-3 review #2/#3): a Stripe refund id is checked WITH Stripe first, so it goes
  -- only through shop-checkout's admin_settle_held_refund (service-only shops_admin_settle_held_refund);
  -- here only "other: ...", and only for the WHOLE refund the row owes (CHECK shop_refunds_settled_in_full).
  IF p_kind = 'shop_refund' AND v_stripe IS NOT NULL THEN
    RAISE EXCEPTION 'stripe_check_required' USING ERRCODE = '22023',
      HINT = 'Settle a Shops refund with a Stripe refund id from Payouts held for review: it is checked with Stripe first.';
  END IF;
  IF p_kind = 'shop_refund' AND p_amount_cents <> v_refund_cents THEN
    RAISE EXCEPTION 'settle_amount_differs' USING ERRCODE = '22023',
      HINT = format('A Shops refund is settled only for its whole amount, $%s.', to_char(v_refund_cents / 100.0, 'FM999999990.00'));
  END IF;
  -- Q1931 (raise refunds): a raise row has only 'refunded' after 'refunding' (no settled-by-hand state), and it
  -- goes back to the buyer's card: so only a Stripe refund id, for exactly the refund the row owes.
  IF p_kind = 'raise_refund' AND v_stripe IS NULL THEN
    RAISE EXCEPTION 'stripe_refund_required' USING ERRCODE = '22023',
      HINT = 'A pay-raise refund goes back to the card: refund it in Stripe and give the re_... id.';
  END IF;
  IF p_kind = 'raise_refund' AND p_amount_cents <> v_refund_cents THEN
    RAISE EXCEPTION 'settle_amount_differs' USING ERRCODE = '22023',
      HINT = format('A pay-raise refund is settled only for its whole amount, $%s.', to_char(v_refund_cents / 100.0, 'FM999999990.00'));
  END IF;
  -- ADM-15: a Stripe refund pays the card part only. While the gift part is still owed it can't close the row; "other: ..."
  -- for the whole amount can, and says how both parts went back.
  IF p_kind = 'declutter_refund' AND v_stripe IS NOT NULL AND v_status = 'failed' AND v_refund_cents > v_card_cents THEN
    RAISE EXCEPTION 'settle_gift_part_owed' USING ERRCODE = '22023',
      HINT = 'Part of this was a gift card and has not gone back yet. Settle the whole amount with "other: ..." and say how both parts were paid.';
  END IF;
  -- A transfer on a payout / a refund (re_ or pyr_) on a refund: 'succeeded' with that id (the
  -- ledgers and the webhooks know it). A Stripe payout id or money paid outside Stripe:
  -- 'settled_by_hand'.
  v_succeeded := v_stripe IS NOT NULL AND (NOT v_payout OR v_stripe ~ '^tr_');
  -- A refund reaches 'succeeded' only for the WHOLE amount owed: a short Stripe refund would
  -- close the row (and count as refunded) while the buyer is still owed the rest.
  IF NOT v_payout AND v_succeeded AND p_amount_cents < COALESCE(v_refund_cents, 0) THEN
    RAISE EXCEPTION 'settle_amount_short' USING ERRCODE = '22023',
      HINT = 'Refund the rest in Stripe first, then record the full amount.';
  END IF;
  IF v_stripe IS NOT NULL THEN
    -- A Dashboard refund the hand-refund ledger recorded with no row, on THIS row's payment, is
    -- the refund that settled it: adopted (linked), not refused. CHANGED (ADM-15): so is one the webhook already put on
    -- this very row as too short, which a part gift refund always is (it compares the card money with the whole).
    IF p_kind = 'declutter_refund' THEN
      UPDATE public.declutter_hand_refunds SET refund_row_id = p_id, hand_outcome = 'settled'
       WHERE stripe_refund_id = v_stripe AND stripe_payment_intent_id = v_pi AND (refund_row_id IS NULL OR refund_row_id = p_id) AND failed_at IS NULL
         AND NOT EXISTS (SELECT 1 FROM public.payout_settlements s WHERE s.stripe_ref = v_stripe);
      v_adopted := FOUND;
    ELSIF p_kind = 'delivery_refund' THEN
      -- CHANGED (review 2026-12-28): the same for a delivery refund. The webhook puts every Dashboard refund in the ledger,
      -- so its id read as already used. Taken when nothing else was settled with it; the ledger row itself is left as it is
      -- (its refund_row_id names sale refunds only).
      SELECT h.amount_cents INTO v_hand_cents FROM public.declutter_hand_refunds h
       WHERE h.stripe_refund_id = v_stripe AND h.stripe_payment_intent_id = v_pi AND h.failed_at IS NULL AND h.hand_outcome = 'recorded'
         AND NOT EXISTS (SELECT 1 FROM public.payout_settlements s WHERE s.stripe_ref = v_stripe)
         AND NOT EXISTS (SELECT 1 FROM public.declutter_refunds r WHERE r.stripe_refund_ref = v_stripe)
         AND NOT EXISTS (SELECT 1 FROM public.declutter_delivery_refunds d WHERE d.stripe_refund_ref = v_stripe)
         AND NOT EXISTS (SELECT 1 FROM public.declutter_orders so WHERE so.setup_fee_refund_id = v_stripe)
       FOR UPDATE OF h;
      v_adopted := FOUND;
      IF v_adopted AND v_hand_cents < v_card_cents THEN
        RAISE EXCEPTION 'settle_amount_short' USING ERRCODE = '22023',
          HINT = 'That Stripe refund is for less than this delivery refund owes the card. Refund the rest in Stripe first.';
      END IF;
    END IF;
    IF NOT v_adopted AND public.money_ref_in_use(v_stripe) THEN
      RAISE EXCEPTION 'ref_already_used' USING ERRCODE = '23505',
        HINT = 'That Stripe id is already recorded on another payout or refund. Check you have the right one.';
    END IF;
  END IF;
  INSERT INTO public.payout_settlements (stripe_ref, off_stripe_note, row_kind, row_id, amount_cents)
  VALUES (v_stripe, v_other, p_kind, p_id, p_amount_cents);
  IF p_kind = 'declutter_refund' AND v_stripe IS NOT NULL AND NOT v_adopted THEN
    INSERT INTO public.declutter_hand_refunds (stripe_refund_id, stripe_payment_intent_id, order_id, refund_row_id, amount_cents,
                                               livemode, hand_outcome)
    SELECT v_stripe, r.stripe_payment_intent_id, r.order_id, r.id, p_amount_cents, COALESCE(r.payment_livemode, true), 'settled'
      FROM public.declutter_refunds r WHERE r.id = p_id;
  END IF;
  IF p_kind = 'declutter' THEN
    UPDATE public.declutter_payouts SET status = CASE WHEN v_succeeded THEN 'succeeded' ELSE 'settled_by_hand' END,
           stripe_transfer_id = CASE WHEN v_succeeded THEN v_stripe ELSE stripe_transfer_id END,
           settled_by_hand_ref = v_ref, settled_by_hand_cents = p_amount_cents, settled_by_hand_note = v_note, executed_at = now()
     WHERE id = p_id;
  ELSIF p_kind = 'helpr_task' THEN
    UPDATE public.helpr_task_payouts SET status = CASE WHEN v_succeeded THEN 'succeeded' ELSE 'settled_by_hand' END,
           stripe_transfer_id = CASE WHEN v_succeeded THEN v_stripe ELSE stripe_transfer_id END,
           settled_by_hand_ref = v_ref, settled_by_hand_cents = p_amount_cents, settled_by_hand_note = v_note, executed_at = now()
     WHERE id = p_id;
  ELSIF p_kind = 'shop' THEN
    UPDATE public.shop_payouts SET status = CASE WHEN v_succeeded THEN 'succeeded' ELSE 'settled_by_hand' END,
           stripe_transfer_id = CASE WHEN v_succeeded THEN v_stripe ELSE stripe_transfer_id END,
           settled_by_hand_ref = v_ref, settled_by_hand_cents = p_amount_cents, settled_by_hand_note = v_note, executed_at = now()
     WHERE id = p_id;
  ELSIF p_kind = 'declutter_refund' THEN
    UPDATE public.declutter_refunds SET status = CASE WHEN v_succeeded THEN 'succeeded' ELSE 'settled_by_hand' END,
           stripe_refund_ref = CASE WHEN v_succeeded THEN v_stripe ELSE stripe_refund_ref END,
           settled_by_hand_ref = v_ref, settled_by_hand_cents = p_amount_cents, settled_by_hand_note = v_note, executed_at = now()
     WHERE id = p_id;
  ELSIF p_kind = 'delivery_refund' THEN
    UPDATE public.declutter_delivery_refunds SET status = CASE WHEN v_succeeded THEN 'succeeded' ELSE 'settled_by_hand' END,
           stripe_refund_ref = CASE WHEN v_succeeded THEN v_stripe ELSE stripe_refund_ref END,
           settled_by_hand_ref = v_ref, settled_by_hand_cents = p_amount_cents, settled_by_hand_note = v_note, executed_at = now()
     WHERE id = p_id;
  ELSIF p_kind = 'raise_refund' THEN
    -- The same end state as declutter_delivery_raise_refund_executed's success (20261021185418).
    UPDATE public.declutter_delivery_raises SET status = 'refunded', stripe_refund_ref = v_stripe, refunded_at = now(),
           refund_last_error = NULL, updated_at = now()
     WHERE id = p_id;
  ELSIF p_kind = 'declutter_manager' THEN
    UPDATE public.declutter_manager_payouts SET status = CASE WHEN v_succeeded THEN 'succeeded' ELSE 'settled_by_hand' END,
           stripe_transfer_id = CASE WHEN v_succeeded THEN v_stripe ELSE stripe_transfer_id END,
           settled_by_hand_ref = v_ref, settled_by_hand_cents = p_amount_cents, settled_by_hand_note = v_note, executed_at = now()
     WHERE id = p_id;
  ELSIF p_kind = 'shop_refund' THEN
    -- Only "other: ..." reaches here (above): settled by hand, never 'succeeded'.
    UPDATE public.shop_refunds SET status = 'settled_by_hand',
           settled_by_hand_ref = v_ref, settled_by_hand_cents = p_amount_cents, settled_by_hand_note = v_note, executed_at = now()
     WHERE id = p_id;
  ELSE
    RAISE EXCEPTION 'invalid_kind' USING ERRCODE = '22023';
  END IF;
  -- DEC-294: payout_held_check told the payee "we will tell you when it is on its way", and nothing did. A payout
  -- settled here tells its payee now, naming what it was for where we know it.
  IF v_payout THEN
    IF p_kind = 'declutter' THEN
      SELECT seller_id, order_id INTO v_payee, v_paid_order FROM public.declutter_payouts WHERE id = p_id;
    ELSIF p_kind = 'declutter_manager' THEN
      SELECT manager_id, order_id INTO v_payee, v_paid_order FROM public.declutter_manager_payouts WHERE id = p_id;
    ELSIF p_kind = 'helpr_task' THEN
      SELECT p.helpr_id, NULLIF(btrim(t.title), '') INTO v_payee, v_for
        FROM public.helpr_task_payouts p LEFT JOIN public.helpr_tasks t ON t.id = p.task_id WHERE p.id = p_id;
    ELSIF p_kind = 'shop' THEN
      v_payee := o.seller_id;
    END IF;
    IF v_paid_order IS NOT NULL THEN
      v_for := NULLIF(btrim(public.declutter_order_items_named(v_paid_order)), '');
    END IF;
    v_link := CASE WHEN p_kind = 'declutter' AND v_paid_order IS NOT NULL THEN '/declutter?tab=selling&order=' || v_paid_order::text
                   ELSE '/profile?tab=earnings' END;
    IF v_payee IS NOT NULL THEN
      PERFORM public.declutter_notify(v_payee, 'payment', 'Your payout was sent',
        CASE WHEN v_for IS NOT NULL
          THEN format('Louisiana Helpr paid you $%s for %s.', to_char(p_amount_cents / 100.0, 'FM999999990.00'), v_for)
          ELSE format('Louisiana Helpr paid you $%s.', to_char(p_amount_cents / 100.0, 'FM999999990.00')) END,
        v_link);
    END IF;
  END IF;
  DELETE FROM public.payout_payee_waits WHERE payout_kind = p_kind AND payout_id = p_id;
  INSERT INTO public.admin_audit_log (admin_id, action, target_type, target_id, details)
  VALUES (v_uid, 'admin_payout_settle_by_hand', p_kind, p_id::text,
          jsonb_build_object('note', v_note, 'ref', v_ref, 'amount_cents', p_amount_cents, 'adopted_hand_refund', v_adopted));
  RETURN jsonb_build_object('result', 'settled', 'kind', p_kind, 'id', p_id, 'adopted_hand_refund', v_adopted,
    'status', CASE WHEN p_kind = 'raise_refund' THEN 'refunded' WHEN v_succeeded THEN 'succeeded' ELSE 'settled_by_hand' END);
END;
$fn$;
REVOKE ALL ON FUNCTION public.admin_payout_settle_by_hand(text, uuid, text, integer, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_payout_settle_by_hand(text, uuid, text, integer, text) TO authenticated, service_role;
