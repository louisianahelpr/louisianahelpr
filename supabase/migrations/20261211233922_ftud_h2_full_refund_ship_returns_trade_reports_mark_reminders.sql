-- Declutter first-time-user audit 12-11, FTUD-7, FTUD-9 and FTUD-11 (server side). FTUD-8, FTUD-10 and FTUD-45 are
-- copy and screens only.
--
-- FTUD-7: a full refund the seller agreed to ("Refund in full", then "I got it back": declutter_refund_item_returned ->
--   declutter_refund_after_handover('refund_request_full')) kept the card fee from the buyer (keep_card_fee), while our
--   team's own "not as described" decision gives the buyer everything and books the fee to the seller
--   (full_seller_pays_fee). So a buyer got more by asking us than by the seller agreeing, and "your money back" was not
--   all of it. declutter_record_refund now maps 'refund_request_full' to full_seller_pays_fee: the buyer gets back
--   everything paid (less only a delivery that paid a Helpr for the trip, as before) and the card fee is a debt out of
--   the seller's next sale's payout, with the "You owe from a refund" notice that debt already sends. A request is only
--   ever "Not as described" or "Damaged" when it reaches 'refund_request_full' ("Never got it" goes through
--   'seller_no_show', already full_seller_pays_fee). Newest body 20261105042758 verbatim otherwise.
--   declutter_full_refund_cents (what the form, the seller's "Refund in full" and the confirm say) follows: the whole
--   paid amount, except on an order whose whole refund already kept the card fee, where it keeps the old amount so
--   "refunded in full" (refund_cents >= this) stays true for that refund. Newest body 20261209171446 verbatim inside.
--   The buyer's "Refund on its way" notice reads the policy, so its "less the card cost" sentence drops by itself.
--   Measured on prod 12-11 (read only): no declutter_refunds row has reason 'refund_request_full' yet.
-- FTUD-9: a shipped order's refund request could only come back by a drop-off at the seller's door or the seller
--   driving to the buyer. declutter_ask_refund now refuses a shipped order (ship_refund_by_report): the buyer reports a
--   problem instead and our team sends a free return label (the admin return label, 20261103212046). Newest body
--   20261109224952 verbatim otherwise. The order card sends a shipped buyer to that form.
-- FTUD-11: at a door pickup or a meetup the seller must tap "Mark picked up" / "Mark handed over" to be paid, and the
--   only nudge came 24 hours after the time (declutter_handover_sweep (f)). A new sweep,
--   declutter_mark_handover_reminders(), tells the seller once per booked time, 3 hours after it, if neither side has
--   said anything. Same exclusions as (f): an open problem, a no-show report, test data, the member's Pickups switch
--   off. Free claims are left to (f): no money waits on them. A NEW function and cron job on purpose, so the handover
--   sweep and everything that quotes it stay as they are.
--
-- MONEY: FTUD-7 changes who pays the card fee on a seller-agreed full refund (buyer -> seller). Needs the
--   lh-money-escrow review. AUTHZ: unchanged; grants restated as the newest files left them.
-- REPLAY-SAFE: the policy CHECK is dropped and re-added in one DO block; CREATE OR REPLACE of the same signatures,
--   ADD COLUMN IF NOT EXISTS, cron.schedule by name.
-- Proof: src/test/pglite/ftudH2RefundShipReminders.pglite.mjs (NEW_MIGRATION=skip is RED). Guard: src/test/ftudH2AfterSale.test.tsx.

-- FTUD-7: the row CHECK that ties each reason to its policy says the same as declutter_record_refund below.
DO $do$
BEGIN
  -- DESTRUCTIVE-DDL-ACK: DROP CONSTRAINT public.declutter_refunds.declutter_refunds_policy
  -- ACK-REASON: re-added on the next line with the same mapping as 20261103203204 (= prod) except 'refund_request_full', which moves from keep_card_fee to full_seller_pays_fee, as declutter_record_refund's own CASE gives it below.
  -- ACK-DATA-LOSS: none; no rows are deleted or rewritten. Measured on prod 12-11 (read only): no declutter_refunds row has reason 'refund_request_full', so every row still validates.
  ALTER TABLE public.declutter_refunds DROP CONSTRAINT IF EXISTS declutter_refunds_policy;
  ALTER TABLE public.declutter_refunds ADD CONSTRAINT declutter_refunds_policy CHECK (
    fee_policy = CASE WHEN reason IN ('seller_backed_out', 'seller_out', 'seller_no_show', 'not_as_described', 'helpr_fault', 'ship_lost', 'refund_request_full') THEN 'full_seller_pays_fee'
                      WHEN reason IN ('buyer_cancelled', 'buyer_restarted_checkout', 'admin_no_fault') THEN 'keep_card_fee'
                      WHEN reason IN ('buyer_no_show', 'admin_buyer_fault') THEN 'keep_buyer_fee'
                      WHEN reason = 'refund_request_part' THEN 'agreed_part'
                      ELSE 'full_platform_absorbs' END);
END
$do$;

CREATE OR REPLACE FUNCTION public.declutter_record_refund(p_order_id uuid, p_payment_intent_id text, p_reason text,
  p_paid_cents integer, p_card_fee_cents integer)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_id uuid;
  v_policy text;
  v_fee integer;
  v_kept integer := 0;
  v_seller uuid;
  v_order record;
  v_own boolean;
  v_gift integer := 0;
  v_card_paid integer;
  v_refund integer;
  v_card_refund integer;
BEGIN
  -- CHANGED (Q2106 S3b): a gift-only order's payment has no payment intent; its one refund row is found by order.
  IF p_payment_intent_id IS NULL THEN
    SELECT r.id INTO v_id FROM public.declutter_refunds r
     WHERE r.order_id = p_order_id AND r.stripe_payment_intent_id IS NULL;
  ELSE
    SELECT r.id INTO v_id FROM public.declutter_refunds r WHERE r.stripe_payment_intent_id = p_payment_intent_id;
  END IF;
  IF v_id IS NOT NULL THEN
    RETURN v_id;
  END IF;
  -- CHANGED (FTUD-7, 12-11): a full refund the seller agreed to ('refund_request_full': the buyer asked for "Not as
  -- described" or "Damaged" and gives the item back) follows the team's rule for those reasons: the buyer gets
  -- everything back and the card fee is the seller's (out of their next sale's payout), as an admin's not_as_described
  -- decision already was. It kept the card fee from the buyer before, so a buyer got more by fighting than by agreeing.
  v_policy := CASE WHEN p_reason IN ('seller_backed_out', 'seller_out', 'seller_no_show', 'not_as_described', 'helpr_fault', 'ship_lost', 'refund_request_full') THEN 'full_seller_pays_fee'
                   WHEN p_reason IN ('buyer_cancelled', 'buyer_restarted_checkout', 'admin_no_fault') THEN 'keep_card_fee'
                   WHEN p_reason IN ('buyer_no_show', 'admin_buyer_fault') THEN 'keep_buyer_fee'
                   WHEN p_reason = 'refund_request_part' THEN 'agreed_part'
                   ELSE 'full_platform_absorbs' END;
  IF v_policy = 'agreed_part' THEN
    -- Only the offered amount is right for a part refund; this function cannot know it.
    RAISE EXCEPTION 'refund_amount_unknown' USING ERRCODE = '55000';
  END IF;
  -- CHANGED (Q2106 S3b): the gift share. Only the order's OWN payment carries the gift (a duplicate or mismatched card
  -- payment is card only). Of what was paid, the gift part is the order's gift net of earlier give-backs; the card
  -- part is the rest. Stripe's fee is on the CARD part only (lead 11-04), so the fee, estimated or passed, is capped at
  -- the card part, and a gift-only payment has none.
  v_own := p_order_id IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.declutter_orders o
     WHERE o.id = p_order_id AND o.stripe_payment_intent_id IS NOT DISTINCT FROM p_payment_intent_id);
  IF p_payment_intent_id IS NULL AND NOT v_own THEN
    -- No payment intent is only right for the order's own gift-only payment; anything else is a bug, never a guess.
    RAISE EXCEPTION 'refund_payment_unknown' USING ERRCODE = '55000';
  END IF;
  IF v_own THEN
    v_gift := least(p_paid_cents, greatest(0, COALESCE(public.declutter_order_gift_net_cents(p_order_id), 0)));
  END IF;
  v_card_paid := p_paid_cents - v_gift;
  IF p_payment_intent_id IS NULL AND v_card_paid <> 0 THEN
    RAISE EXCEPTION 'refund_payment_unknown' USING ERRCODE = '55000';
  END IF;
  v_fee := CASE WHEN v_card_paid <= 0 THEN 0
                ELSE least(v_card_paid, greatest(0, COALESCE(p_card_fee_cents, public.declutter_card_fee_estimate(v_card_paid)))) END;
  -- CHANGED (Q2404): the card fee is Stripe's fee on the WHOLE charge, and a charge that carried the one-time setup
  -- fee was total + setup fee. Whoever is billed for a refund of the SALE (the seller, or the buyer when the fee is
  -- kept) pays only the sale's share; the setup fee's share is the platform's own cost, as the setup fee is its own.
  -- The charge carried the fee when the payment being refunded is total + setup fee (a payment refused when it
  -- landed), or when the sale stood and the fee was charged with it (claimed, refund_due, refunded). A sale paid
  -- without it (not_charged, or no state yet and a payment of the sale alone) keeps the whole fee.
  IF v_policy IN ('full_seller_pays_fee', 'keep_card_fee') AND p_order_id IS NOT NULL THEN
    SELECT o.total_cents, o.setup_fee_cents, o.setup_fee_state INTO v_order
      FROM public.declutter_orders o WHERE o.id = p_order_id;
    IF COALESCE(v_order.setup_fee_cents, 0) > 0 AND COALESCE(v_order.total_cents, 0) > 0
       AND (p_paid_cents = v_order.total_cents + v_order.setup_fee_cents
            OR v_order.setup_fee_state IN ('claimed', 'refund_due', 'refunded')) THEN
      v_fee := round(v_fee::numeric * v_order.total_cents / (v_order.total_cents + v_order.setup_fee_cents))::integer;
    END IF;
  END IF;
  IF v_policy = 'keep_card_fee' THEN
    -- A refund is never zero: at least 1 cent goes back.
    v_fee := least(v_fee, p_paid_cents - 1);
    -- (Q2106 S3b: v_fee is already within the card part, so the kept fee never comes out of the gift.)
  ELSIF v_policy = 'keep_buyer_fee' THEN
    -- CHANGED (Shipping S6 2d): a shipped order's shipping is in its total; a bought label's shipping is split out of
    -- this refund (declutter_shipping_reserved_cents) and goes back on its own once the label is voided.
    SELECT o.items_cents, o.premium_cents, o.tax_cents, o.delivery_cents, o.shipping_cents INTO v_order
      FROM public.declutter_orders o WHERE o.id = p_order_id;
    IF v_order.premium_cents IS NULL OR v_order.premium_cents <= 0
       OR p_paid_cents IS DISTINCT FROM v_order.items_cents + v_order.premium_cents + v_order.tax_cents
                                        + v_order.delivery_cents - public.declutter_delivery_reserved_cents(p_order_id)
                                        + v_order.shipping_cents - public.declutter_shipping_reserved_cents(p_order_id) THEN
      -- Only a whole paid order can keep its fee; anything else is a bug, never a guess.
      RAISE EXCEPTION 'refund_amount_unknown' USING ERRCODE = '55000';
    END IF;
    v_kept := v_order.premium_cents;
  END IF;
  v_refund := CASE WHEN v_policy = 'keep_card_fee' THEN p_paid_cents - v_fee
                   WHEN v_policy = 'keep_buyer_fee' THEN p_paid_cents - v_kept
                   ELSE p_paid_cents END;
  -- CHANGED (Q2106 S3b): what is kept (the card fee, the buyer's fee) comes out of the CARD part first; the gift goes
  -- back whole unless the card part cannot cover what is kept.
  v_card_refund := greatest(0, v_card_paid - (p_paid_cents - v_refund));
  INSERT INTO public.declutter_refunds (order_id, stripe_payment_intent_id, reason, fee_policy, paid_cents, card_fee_cents,
                                        kept_cents, refund_cents, gift_refund_cents)
  VALUES (p_order_id, p_payment_intent_id, p_reason, v_policy, p_paid_cents, v_fee, v_kept, v_refund,
          v_refund - v_card_refund)
  -- No conflict target: the payment intent's UNIQUE or, with no payment intent, one gift-only row per order.
  ON CONFLICT DO NOTHING
  RETURNING id INTO v_id;
  IF v_id IS NULL THEN
    IF p_payment_intent_id IS NULL THEN
      SELECT r.id INTO v_id FROM public.declutter_refunds r
       WHERE r.order_id = p_order_id AND r.stripe_payment_intent_id IS NULL;
    ELSE
      SELECT r.id INTO v_id FROM public.declutter_refunds r WHERE r.stripe_payment_intent_id = p_payment_intent_id;
    END IF;
    RETURN v_id;
  END IF;
  IF v_policy = 'full_seller_pays_fee' AND v_fee > 0 THEN
    SELECT o.seller_id INTO v_seller FROM public.declutter_orders o WHERE o.id = p_order_id;
    -- CHANGED (BUY-36): on the Helpr's fault the Helpr owes it (owner 10-30), out of their next delivery or Declutter payout.
    IF p_reason = 'helpr_fault' THEN
      SELECT t.helpr_id INTO v_seller FROM public.helpr_tasks t WHERE t.source_kind = 'declutter_delivery' AND t.source_id = p_order_id;
    END IF;
    IF v_seller IS NOT NULL THEN
      -- CHANGED (Q1928 gap 2): a debt booked from an ESTIMATED fee (Stripe's balance transaction was not read, so no
      -- fee was passed) says so.
      INSERT INTO public.declutter_seller_fee_debts (seller_id, refund_id, amount_cents, remaining_cents, fee_estimated)
      VALUES (v_seller, v_id, v_fee, v_fee, p_card_fee_cents IS NULL)
      ON CONFLICT (refund_id) DO NOTHING;
      -- D2-6 (audit 1b #6): the seller is told when a refund leaves them owing money, and where it comes from.
      -- In words, never a fee name (the owner's rule: members see no fee words); the amount is what they owe.
      -- CHANGED (BUY-30): the notice names the item (no other party is passed, so the writer could not) and
      -- opens Selling by its tab address.
      -- CHANGED (Q2556): a payment that lands while the seller can't sell (reason seller_out, refused by
      -- declutter_mark_order_paid, so the order never took this payment as its own) is told by
      -- declutter_seller_out_fee_notice, which mark_order_paid calls right after on all three of its seller_out
      -- paths; telling it here too gave the seller two notices for one debt (spec owner answer 7: told once). A
      -- seller_out refund of the order's OWN payment (Q1928 gap 3: declutter_close_paid_order,
      -- declutter_refund_after_handover) has no other notice of the debt, so it is still told here.
      IF FOUND AND NOT (p_reason = 'seller_out'
                        AND NOT EXISTS (SELECT 1 FROM public.declutter_orders o
                                         WHERE o.id = p_order_id AND o.stripe_payment_intent_id = p_payment_intent_id)) THEN
        PERFORM public.declutter_notify(v_seller, 'declutter_refunds', 'You owe from a refund',
          -- BUY-36 (CHANGED): a Helpr's own fault comes out of their next payout, and opens their deliveries.
          CASE WHEN p_reason = 'helpr_fault'
               THEN format('This refund on %s leaves you owing $%s. It comes out of your next Declutter payout.',
                           public.declutter_order_items_named(p_order_id), to_char(v_fee / 100.0, 'FM999990.00'))
               ELSE format('This refund on %s leaves you owing $%s. It comes out of your next Declutter sale''s payout.',
                           public.declutter_order_items_named(p_order_id), to_char(v_fee / 100.0, 'FM999990.00')) END,
          CASE WHEN p_reason = 'helpr_fault' THEN '/declutter?tab=deliver' ELSE '/declutter?tab=selling' END, NULL);
      END IF;
    END IF;
  END IF;
  RETURN v_id;
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_record_refund(uuid, text, text, integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.declutter_record_refund(uuid, text, text, integer, integer) TO service_role;

CREATE OR REPLACE FUNCTION public.declutter_full_refund_cents(p_order_id uuid)
RETURNS integer
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
  -- CHANGED (FTUD-7): a seller-agreed full refund now gives back everything paid less only a delivery that paid a Helpr
  -- for the trip (declutter_record_refund's full_seller_pays_fee arm: refund_cents = paid). A whole refund already made
  -- that kept the card fee (keep_card_fee: an older seller-agreed one, or our team's nobody's-fault call) still reads its
  -- own smaller amount, so "refunded in full" (refundedInFull and the review reads: refund_cents >= this) stays true for it.
  SELECT CASE WHEN EXISTS (SELECT 1 FROM public.declutter_refunds r
                            WHERE r.order_id = p_order_id AND r.fee_policy = 'keep_card_fee')
              THEN (
  SELECT CASE WHEN y.paid <= 0 THEN 0 ELSE y.paid - least(y.fee, y.paid - 1) END
    FROM (SELECT x.paid,
                 CASE WHEN x.setup > 0 AND x.total > 0 AND x.setup_state IN ('claimed', 'refund_due', 'refunded')
                      THEN round(x.fee0::numeric * x.total / (x.total + x.setup))::integer
                      ELSE x.fee0 END AS fee
            FROM (SELECT w.paid, w.total, w.setup, w.setup_state,
                         CASE WHEN w.paid - w.gift <= 0 THEN 0
                              ELSE least(w.paid - w.gift, greatest(0, COALESCE(w.fee_left, public.declutter_card_fee_estimate(w.paid - w.gift)))) END AS fee0
                    FROM (SELECT o.total_cents - public.declutter_delivery_reserved_cents(o.id) AS paid,
                                 o.total_cents AS total,
                                 COALESCE(o.setup_fee_cents, 0) AS setup,
                                 o.setup_fee_state AS setup_state,
                                 public.declutter_card_fee_left(o.card_fee_cents, o.total_cents, public.declutter_delivery_reserved_cents(o.id)) AS fee_left,
                                 least(greatest(0, o.total_cents - public.declutter_delivery_reserved_cents(o.id)),
                                       greatest(0, COALESCE(public.declutter_order_gift_net_cents(o.id), 0))) AS gift
                            FROM public.declutter_orders o WHERE o.id = p_order_id) w) x) y
              )
              ELSE (SELECT greatest(0, o.total_cents - public.declutter_delivery_reserved_cents(o.id))
                      FROM public.declutter_orders o WHERE o.id = p_order_id) END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_full_refund_cents(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.declutter_full_refund_cents(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.declutter_ask_refund(p_order_id uuid, p_reason text, p_note text,
  p_photo_paths text[] DEFAULT '{}')
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  o public.declutter_orders;
  v_id uuid;
  v_path text;
BEGIN
  PERFORM public.require_feature('declutter_refund_requests');
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  o := public.declutter_lock_order(p_order_id);
  IF public.declutter_order_side(o.buyer_id, o.seller_id, v_uid) IS DISTINCT FROM 'buyer' THEN
    RAISE EXCEPTION 'item_not_found' USING ERRCODE = 'PT404';
  END IF;
  IF o.status <> 'handed_over' THEN
    RAISE EXCEPTION 'refund_before_handover' USING ERRCODE = '55000',
      HINT = 'You can ask for a refund once you have the item. Before that, report a problem.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.declutter_refund_requests r WHERE r.order_id = o.id) THEN
    RAISE EXCEPTION 'refund_already_asked' USING ERRCODE = '55000';
  END IF;
  -- CHANGED (FTUD-9, 12-11): a shipped order came by mail, so it can only go back by mail. A refund request's return
  -- ways are a drop-off at the seller's door or the seller coming for it, so a shipped buyer is sent to "Report a
  -- problem" instead: our team decides and sends a free return label.
  IF o.handover = 'ship' THEN
    RAISE EXCEPTION 'ship_refund_by_report' USING ERRCODE = '55000',
      HINT = 'It came by mail, so it goes back by mail. Report a problem and we send you a free return label.';
  END IF;
  IF o.handed_over_at IS NULL OR now() >= o.handed_over_at + interval '24 hours' OR public.declutter_sale_decided(o.id) THEN
    RAISE EXCEPTION 'refund_window_over' USING ERRCODE = '55000',
      HINT = 'The 24 hours to ask for a refund are over, so this sale is final.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.declutter_problems x WHERE x.order_id = o.id AND x.status = 'open') THEN
    RAISE EXCEPTION 'problem_open' USING ERRCODE = '55000',
      HINT = 'A problem was reported on this sale. Our team decides before anyone is paid.';
  END IF;
  PERFORM 1 FROM public.declutter_payouts p WHERE p.order_id = o.id FOR UPDATE;
  IF NOT public.declutter_payout_unsent(o.id) THEN
    RAISE EXCEPTION 'refund_window_over' USING ERRCODE = '55000',
      HINT = 'The 24 hours to ask for a refund are over, so this sale is final.';
  END IF;
  IF p_reason IS NULL OR p_reason NOT IN ('not_as_described', 'damaged', 'not_received') THEN
    RAISE EXCEPTION 'invalid_reason' USING ERRCODE = '22023';
  END IF;
  IF p_note IS NULL OR char_length(btrim(p_note)) NOT BETWEEN 1 AND 1000 THEN
    RAISE EXCEPTION 'note_required' USING ERRCODE = '22023', HINT = 'Tell the seller what''s wrong (up to 1,000 characters).';
  END IF;
  IF cardinality(COALESCE(p_photo_paths, '{}')) > 3 THEN
    RAISE EXCEPTION 'too_many_problem_photos' USING ERRCODE = '22023', HINT = 'Add up to 3 photos.';
  END IF;
  FOREACH v_path IN ARRAY COALESCE(p_photo_paths, '{}') LOOP
    IF v_path IS NULL
       OR split_part(v_path, '/', 1) IS DISTINCT FROM v_uid::text
       OR split_part(v_path, '/', 2) IS DISTINCT FROM 'declutter'
       OR split_part(v_path, '/', 3) IS DISTINCT FROM 'problem'
       OR split_part(v_path, '/', 4) IS DISTINCT FROM o.id::text
       OR split_part(v_path, '/', 5) = ''
       OR split_part(v_path, '/', 6) <> ''
       OR NOT EXISTS (SELECT 1 FROM storage.objects so WHERE so.bucket_id = 'declutter-handover' AND so.name = v_path) THEN
      RAISE EXCEPTION 'photo_not_uploaded' USING ERRCODE = '22023';
    END IF;
  END LOOP;
  INSERT INTO public.declutter_refund_requests (order_id, reason, note, answer_by, photo_paths)
  VALUES (o.id, p_reason, btrim(p_note), now() + interval '24 hours', COALESCE(p_photo_paths, '{}'))
  RETURNING id INTO v_id;
  -- BUY-30: the notice names the item and opens Selling (the retired ?view= link went).
  PERFORM public.declutter_notify(o.seller_id, 'warning', 'Refund request',
    format('The buyer asked for a refund on %s. Answer within 24 hours: refund it all, offer part, or say no. If you don''t answer, our team decides. Your payout waits until then.',
           public.declutter_order_items_named(o.id)),
    '/declutter?tab=selling', v_uid);
  RETURN jsonb_build_object('result', 'asked', 'request_id', v_id);
END;
$function$
;

REVOKE ALL ON FUNCTION public.declutter_ask_refund(uuid, text, text, text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_ask_refund(uuid, text, text, text[]) TO authenticated, service_role;

-- FTUD-11: the seller's early nudge to mark the handover.
ALTER TABLE public.declutter_bookings ADD COLUMN IF NOT EXISTS mark_reminded_slot_start timestamptz;
COMMENT ON COLUMN public.declutter_bookings.mark_reminded_slot_start IS
  'FTUD-11: the slot_start the seller was reminded, 3 hours after it, to tap Mark picked up / Mark handed over (NULL = none yet). A moved booking differs, so its new time gets its own reminder.';

CREATE OR REPLACE FUNCTION public.declutter_mark_handover_reminders()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  r record;
  v_n integer := 0;
BEGIN
  FOR r IN
    UPDATE public.declutter_bookings b SET mark_reminded_slot_start = b.slot_start
      FROM public.declutter_orders o
     WHERE o.id = b.order_id
       AND o.status = 'paid' AND o.handover IN ('pickup_home', 'meetup')
       AND COALESCE(o.paid_with, '') <> 'free'
       AND b.slot_start IS NOT NULL
       -- 3 hours after the booked time, and not for times long gone (the 24-hour nudge covers those).
       AND b.slot_start <= now() - interval '3 hours'
       AND b.slot_start > now() - interval '24 hours'
       AND b.mark_reminded_slot_start IS DISTINCT FROM b.slot_start
       -- Neither side has said anything: no "I got it", no "Picked up", no no-show report.
       AND NOT EXISTS (SELECT 1 FROM public.declutter_handovers h
                        WHERE h.order_id = o.id
                          AND (h.confirmed_at IS NOT NULL OR h.seller_confirmed_at IS NOT NULL
                               OR h.picked_up_at IS NOT NULL OR h.no_show_reported_at IS NOT NULL))
       AND NOT EXISTS (SELECT 1 FROM public.declutter_problems p WHERE p.order_id = o.id AND p.status = 'open')
       -- Owner rule: test data never reaches a member.
       AND o.is_seed IS NOT TRUE AND b.is_seed IS NOT TRUE
       AND NOT EXISTS (SELECT 1 FROM public.test_accounts t WHERE t.user_id IN (o.buyer_id, o.seller_id))
       AND NOT EXISTS (SELECT 1 FROM public.profiles pr WHERE pr.user_id IN (o.buyer_id, o.seller_id) AND pr.is_seed)
       -- The member's own Pickups switch: off means none of this.
       AND NOT EXISTS (SELECT 1 FROM public.notification_preferences np WHERE np.user_id = o.seller_id AND np.declutter_pickups IS FALSE)
    RETURNING o.id, o.seller_id, o.buyer_id, o.handover
  LOOP
    BEGIN
      PERFORM public.declutter_pickup_remind(r.seller_id,
        CASE WHEN r.handover = 'meetup' THEN 'Did you hand it over?' ELSE 'Did they pick it up?' END,
        format('If the buyer has %s, tap %s in your sale so you get paid. If they didn''t come, tell us there.',
               public.declutter_order_items_named(r.id),
               CASE WHEN r.handover = 'meetup' THEN '"Mark handed over"' ELSE '"Mark picked up"' END),
        format('/declutter?tab=selling&order=%s', r.id), r.buyer_id);
      v_n := v_n + 1;
    EXCEPTION WHEN OTHERS THEN
      -- The claim goes back, so the next run tries this one again; the others go on.
      UPDATE public.declutter_bookings SET mark_reminded_slot_start = NULL WHERE order_id = r.id;
      PERFORM public.log_cron_defect('declutter_mark_handover_reminders', 'order:' || r.id::text, SQLERRM);
    END;
  END LOOP;
  RETURN v_n;
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_mark_handover_reminders() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.declutter_mark_handover_reminders() TO service_role;

DO $do$
BEGIN
  IF to_regclass('public.cron_work_expectations') IS NOT NULL THEN
    INSERT INTO public.cron_work_expectations (jobname, expected_max_gap, note, work_visibility, work_exempt_reason)
    VALUES ('declutter-mark-handover-reminders', interval '1 hour',
            'Declutter FTUD-11: every 15 minutes, tells a door-pickup or meetup seller once, 3 hours after the booked time, to tap Mark picked up / Mark handed over so they get paid.',
            'exempt',
            'While no door pickup or meetup is 3 hours past its time with nobody having said anything, a run that reminds nobody is the healthy state.')
    ON CONFLICT (jobname) DO UPDATE SET expected_max_gap = EXCLUDED.expected_max_gap, note = EXCLUDED.note,
      work_visibility = EXCLUDED.work_visibility, work_exempt_reason = EXCLUDED.work_exempt_reason;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'cron') THEN
    PERFORM cron.schedule('declutter-mark-handover-reminders', '11-59/15 * * * *',
      $c$SELECT public.cron_record_work('declutter-mark-handover-reminders', to_jsonb(public.declutter_mark_handover_reminders()));$c$);
  END IF;
END
$do$;
