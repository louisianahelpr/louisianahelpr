-- SHO-307 (Shops final audit 12-21; Q2105, docs/NOT-LAUNCHED.md): a refund of a Shops order paid partly with a gift
-- card. DORMANT: SHOP_GIFT_CARDS stays off, no order has gift_cents > 0, and every card-only amount is unchanged.
--
-- Before: shop_refund_amounts sized the refund on the whole price and the whole of it was asked of a card charge that
-- only covered the remainder, so Stripe refused it, twelve times. Now, on Declutter's model (20261105042758):
--   refund_cents stays the TOTAL given back, so every amount and policy CHECK holds as it is;
--   gift_refund_cents (0..refund_cents) is the part that goes back to the buyer's gift balance; what is kept comes out
--   of the CARD part first, so the gift goes back whole unless the card part cannot cover it;
--   refund_cents - gift_refund_cents is all that is ever asked of Stripe. It cannot pass the charge:
--   refund_cents <= total + setup fee, and the charge was total + setup fee - gift.
-- The split and the give-back are triggers on the two refund tables, in the refund's own transaction, so no path that
-- writes a refund can forget them and no gift is ever given back twice (one card per refund, by key).

ALTER TABLE public.shop_refunds ADD COLUMN IF NOT EXISTS gift_refund_cents integer NOT NULL DEFAULT 0;
ALTER TABLE public.shop_delivery_refunds ADD COLUMN IF NOT EXISTS gift_refund_cents integer NOT NULL DEFAULT 0;
COMMENT ON COLUMN public.shop_refunds.gift_refund_cents IS
  'SHO-307: the part of refund_cents given back to the gift balance. The card refund is refund_cents - gift_refund_cents.';
COMMENT ON COLUMN public.shop_delivery_refunds.gift_refund_cents IS
  'SHO-307: the part of refund_cents given back to the gift balance. The card refund is refund_cents - gift_refund_cents.';

ALTER TABLE public.shop_refunds DROP CONSTRAINT IF EXISTS shop_refunds_gift_share;
ALTER TABLE public.shop_refunds ADD CONSTRAINT shop_refunds_gift_share
  CHECK (gift_refund_cents >= 0 AND gift_refund_cents <= refund_cents);
ALTER TABLE public.shop_delivery_refunds DROP CONSTRAINT IF EXISTS shop_delivery_refunds_gift_share;
ALTER TABLE public.shop_delivery_refunds ADD CONSTRAINT shop_delivery_refunds_gift_share
  CHECK (gift_refund_cents >= 0 AND gift_refund_cents <= refund_cents);
-- A refund with no card part has no Stripe refund to name.
ALTER TABLE public.shop_refunds DROP CONSTRAINT IF EXISTS shop_refunds_succeeded;
ALTER TABLE public.shop_refunds ADD CONSTRAINT shop_refunds_succeeded
  CHECK (status <> 'succeeded' OR stripe_refund_id IS NOT NULL OR gift_refund_cents = refund_cents);
ALTER TABLE public.shop_delivery_refunds DROP CONSTRAINT IF EXISTS shop_delivery_refunds_succeeded;
ALTER TABLE public.shop_delivery_refunds ADD CONSTRAINT shop_delivery_refunds_succeeded
  CHECK (status <> 'succeeded' OR stripe_refund_id IS NOT NULL OR gift_refund_cents = refund_cents);
-- A refund settled by hand is settled for the whole CARD part: the gift part is already back.
ALTER TABLE public.shop_refunds DROP CONSTRAINT IF EXISTS shop_refunds_settled_in_full;
ALTER TABLE public.shop_refunds ADD CONSTRAINT shop_refunds_settled_in_full
  CHECK (settled_by_hand_cents IS NULL OR settled_by_hand_cents = refund_cents - gift_refund_cents);

ALTER TABLE public.gift_cards ADD COLUMN IF NOT EXISTS restored_from_shop_order_id uuid;
ALTER TABLE public.gift_cards ADD COLUMN IF NOT EXISTS restored_shop_refund_key text;
COMMENT ON COLUMN public.gift_cards.restored_from_shop_order_id IS
  'SHO-307: the Shops order whose refund gave this balance back.';
COMMENT ON COLUMN public.gift_cards.restored_shop_refund_key IS
  'SHO-307: shop_refund:<id> or shop_delivery_refund:<id>. One card per refund, ever.';
CREATE UNIQUE INDEX IF NOT EXISTS gift_cards_restored_shop_refund_once
  ON public.gift_cards (restored_shop_refund_key) WHERE restored_shop_refund_key IS NOT NULL;

-- What refunds already gave back to the gift balance for an order.
CREATE OR REPLACE FUNCTION public.shop_order_gift_refunded_cents(p_order_id uuid)
RETURNS integer
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
  SELECT (COALESCE((SELECT sum(r.gift_refund_cents) FROM public.shop_refunds r WHERE r.order_id = p_order_id), 0)
        + COALESCE((SELECT sum(d.gift_refund_cents) FROM public.shop_delivery_refunds d WHERE d.order_id = p_order_id), 0))::integer;
$fn$;
REVOKE ALL ON FUNCTION public.shop_order_gift_refunded_cents(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.shop_order_gift_refunded_cents(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.shop_refund_split_gift()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_gift integer;
BEGIN
  -- Never taken from the writer: the split is figured here or it is 0.
  NEW.gift_refund_cents := 0;
  SELECT gift_cents INTO v_gift FROM public.shop_orders WHERE id = NEW.order_id;
  IF COALESCE(v_gift, 0) <= 0 THEN
    RETURN NEW;
  END IF;
  -- Two refunds of one order (its delivery, then the order) take turns, so they never share the same gift cents.
  PERFORM 1 FROM public.shop_orders WHERE id = NEW.order_id FOR UPDATE;
  NEW.gift_refund_cents := least(NEW.refund_cents, greatest(v_gift - public.shop_order_gift_refunded_cents(NEW.order_id), 0));
  IF NEW.gift_refund_cents = NEW.refund_cents THEN
    -- Nothing is asked of Stripe: this refund is done when the gift is back, which is this same transaction.
    NEW.status := 'succeeded';
    NEW.executed_at := now();
  END IF;
  RETURN NEW;
END;
$fn$;
REVOKE ALL ON FUNCTION public.shop_refund_split_gift() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.shop_refund_restore_gift()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
BEGIN
  IF NEW.gift_refund_cents <= 0 THEN
    RETURN NULL;
  END IF;
  -- The buyer's own new gift, from the card that paid. It never expires: it is money given back.
  INSERT INTO public.gift_cards (donor_id, recipient_id, recipient_email, amount, status, payment_status, category,
                                 message, occasion, design_id, parent_credit_id, restored_from_shop_order_id,
                                 restored_shop_refund_key, expires_at)
  SELECT g.donor_id, g.recipient_id, g.recipient_email, NEW.gift_refund_cents::numeric / 100, 'sent',
         COALESCE(g.payment_status, 'paid'), g.category, g.message, g.occasion, g.design_id, g.id, NEW.order_id,
         (CASE TG_TABLE_NAME WHEN 'shop_refunds' THEN 'shop_refund:' ELSE 'shop_delivery_refund:' END) || NEW.id::text, NULL
    FROM public.shop_orders o
    JOIN public.gift_cards g ON g.id = o.gift_card_id AND g.shop_order_id = o.id AND g.status = 'redeemed'
   WHERE o.id = NEW.order_id;
  IF NOT FOUND THEN
    -- Never a refund that says the gift is back when it is not: the whole refund is refused, loudly.
    RAISE EXCEPTION 'gift_credit_missing' USING ERRCODE = '55000';
  END IF;
  RETURN NULL;
END;
$fn$;
REVOKE ALL ON FUNCTION public.shop_refund_restore_gift() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS shop_refunds_split_gift ON public.shop_refunds;
CREATE TRIGGER shop_refunds_split_gift BEFORE INSERT ON public.shop_refunds
  FOR EACH ROW EXECUTE FUNCTION public.shop_refund_split_gift();
DROP TRIGGER IF EXISTS shop_refunds_restore_gift ON public.shop_refunds;
CREATE TRIGGER shop_refunds_restore_gift AFTER INSERT ON public.shop_refunds
  FOR EACH ROW EXECUTE FUNCTION public.shop_refund_restore_gift();
DROP TRIGGER IF EXISTS shop_delivery_refunds_split_gift ON public.shop_delivery_refunds;
CREATE TRIGGER shop_delivery_refunds_split_gift BEFORE INSERT ON public.shop_delivery_refunds
  FOR EACH ROW EXECUTE FUNCTION public.shop_refund_split_gift();
DROP TRIGGER IF EXISTS shop_delivery_refunds_restore_gift ON public.shop_delivery_refunds;
CREATE TRIGGER shop_delivery_refunds_restore_gift AFTER INSERT ON public.shop_delivery_refunds
  FOR EACH ROW EXECUTE FUNCTION public.shop_refund_restore_gift();

-- shop_refund_amounts: restated from 20261118060158_shops_refund_tax_on_taxed_base.sql; changes are marked SHO-307.
CREATE OR REPLACE FUNCTION public.shop_refund_amounts(p_order_id uuid, p_reason text)
RETURNS TABLE (fee_policy text, paid_cents integer, tax_cents integer, card_fee_cents integer,
               kept_cents integer, tax_kept_cents integer, refund_cents integer, setup_fee_refund_cents integer,
               taxed_base_cents integer)
LANGUAGE sql
STABLE
SET search_path TO 'public', 'pg_temp'
AS $fn$
  WITH o AS (
    -- Helpr delivery (20261106194913): the delivery price already given back, or earned by the Helpr who picked
    -- the order up, is never refunded again; the card fee is prorated to the part refunded (Declutter's rule,
    -- declutter_card_fee_left).
    -- Slice 2a: "paid" is what the order's payment really took: the deposit while a deposit order's rest is unpaid
    -- (its tax share is the tax less the rest's half; its delivery share is the delivery less the rest's half, and no
    -- more of the reserved delivery than that), otherwise the whole sale, exactly as before.
    SELECT p.paid - p.reserved AS total_cents, p.tax AS tax_cents,
           public.declutter_card_fee_left(
             -- SHO-307: the card fee is on what the card paid, so a gift's share is never charged one (gift 0 = as before).
             least(p.card_paid, COALESCE(p.card_fee_cents, public.declutter_card_fee_estimate(p.card_paid))),
             p.paid, p.reserved) AS fee,
           public.shop_refund_fee_policy(p_reason) AS policy,
           -- S035: the one-time setup fee this order's charge carried (claimed = charged with it).
           p.setup_fee AS setup_fee,
           -- Q2111: the money the tax was figured on (items + buyer fee): what was paid less the tax and less the
           -- delivery share, which carries no sales tax (reserved or not). NULL (the old paid-based reading) if that
           -- would not be positive, so a refund never fails on the table CHECK.
           CASE WHEN p.paid - p.tax - p.delivery > 0 THEN p.paid - p.tax - p.delivery END AS taxed_base
      FROM (SELECT z.*, greatest(z.paid - z.gift, 0) AS card_paid FROM (SELECT CASE WHEN public.shop_order_balance_open(so) THEN so.total_cents - so.balance_cents ELSE so.total_cents END AS paid,
                   CASE WHEN public.shop_order_balance_open(so) THEN so.tax_cents - so.tax_cents / 2 ELSE so.tax_cents END AS tax,
                   CASE WHEN public.shop_order_balance_open(so)
                        THEN least(public.shop_delivery_reserved_cents(so.id), so.delivery_cents - so.delivery_cents / 2)
                        ELSE public.shop_delivery_reserved_cents(so.id) END AS reserved,
                   -- 11-07 (money review change 1): a deposit order whose rest is paid was charged twice, and each
                   -- charge took its own card fee: the deposit's (recorded, else estimated on the deposit charge) plus
                   -- the rest's (recorded by shop_balance_paid, else estimated on the rest).
                   CASE WHEN public.shop_order_two_charges(so)
                        THEN COALESCE(so.card_fee_cents, public.declutter_card_fee_estimate(so.deposit_cents))
                             + COALESCE(so.balance_card_fee_cents, public.declutter_card_fee_estimate(so.balance_cents))
                        ELSE so.card_fee_cents END AS card_fee_cents,
                   CASE WHEN so.setup_fee_state = 'claimed' THEN so.setup_fee_cents ELSE 0 END AS setup_fee,
                   CASE WHEN public.shop_order_balance_open(so) THEN COALESCE(so.delivery_cents, 0) - COALESCE(so.delivery_cents, 0) / 2
                        ELSE COALESCE(so.delivery_cents, 0) END AS delivery,
                   COALESCE(so.gift_cents, 0) AS gift
              FROM public.shop_orders so WHERE so.id = p_order_id) z) p
  ), k AS (
    SELECT o.*, CASE WHEN o.policy = 'keep_card_fee' THEN o.fee ELSE 0 END AS kept,
           -- S035 (lead 11-12): a refund that is not the buyer's doing (the shop's fault, a missed preorder goal, our
           -- mistake) gives the setup fee back too, as the 11-11 Jobs no-show rule; a buyer's own cancel keeps it.
           CASE WHEN o.policy IN ('full_shop_pays_fee', 'full_platform_absorbs') THEN o.setup_fee ELSE 0 END AS fee_back
      FROM o
  )
  SELECT k.policy, k.total_cents, k.tax_cents, k.fee, k.kept, k.tax_kept,
         k.total_cents - k.kept - k.tax_kept + k.fee_back,
         k.fee_back,
         k.taxed_base
    FROM (SELECT k.*, CASE WHEN k.taxed_base IS NULL THEN public.shop_refund_tax_kept(k.kept, k.tax_cents, k.total_cents)
                           ELSE public.shop_refund_tax_kept_on_base(k.kept, k.tax_cents, k.taxed_base) END AS tax_kept
            FROM k) k;
$fn$;

-- shop_refunds_due: restated from 20261019071055_shops_refunds_cancels_strikes.sql; changes are marked SHO-307.
CREATE OR REPLACE FUNCTION public.shop_refunds_due(p_limit integer)
RETURNS TABLE (refund_id uuid, order_id uuid, buyer_id uuid, seller_id uuid, payment_intent_id text, refund_cents integer,
               livemode boolean, checkout_session_id text, attempts integer, reversals integer)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
  SELECT r.id, r.order_id, o.buyer_id, o.seller_id, r.stripe_payment_intent_id, r.refund_cents - r.gift_refund_cents, o.payment_livemode,
         o.stripe_checkout_session_id, r.attempts, r.reversals
    FROM public.shop_refunds r
    JOIN public.shop_orders o ON o.id = r.order_id
   WHERE r.status IN ('pending', 'failed') AND r.next_attempt_at <= now() AND r.attempts < 12
     AND r.gift_refund_cents < r.refund_cents
     AND NOT public.shop_order_unaccounted_hand_refund(r.order_id)
     -- The tap sends its own refund; the sweep only picks up one it did not finish.
     AND r.created_at <= now() - interval '2 minutes'
   ORDER BY r.next_attempt_at
   LIMIT least(greatest(COALESCE(p_limit, 20), 1), 100);
$fn$;

-- shop_refund_to_send: restated from 20261019071055_shops_refunds_cancels_strikes.sql; changes are marked SHO-307.
CREATE OR REPLACE FUNCTION public.shop_refund_to_send(p_refund_id uuid)
RETURNS TABLE (refund_id uuid, order_id uuid, buyer_id uuid, seller_id uuid, payment_intent_id text, refund_cents integer,
               livemode boolean, checkout_session_id text, attempts integer, reversals integer)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
  SELECT r.id, r.order_id, o.buyer_id, o.seller_id, r.stripe_payment_intent_id, r.refund_cents - r.gift_refund_cents, o.payment_livemode,
         o.stripe_checkout_session_id, r.attempts, r.reversals
    FROM public.shop_refunds r
    JOIN public.shop_orders o ON o.id = r.order_id
   WHERE r.id = p_refund_id AND r.status IN ('pending', 'failed')
     AND r.gift_refund_cents < r.refund_cents
     AND NOT public.shop_order_unaccounted_hand_refund(r.order_id);
$fn$;

-- shop_delivery_refunds_due: restated from 20261106194913_shops_helpr_delivery.sql; changes are marked SHO-307.
CREATE OR REPLACE FUNCTION public.shop_delivery_refunds_due(p_limit integer)
RETURNS TABLE (refund_id uuid, order_id uuid, buyer_id uuid, seller_id uuid, payment_intent_id text, refund_cents integer,
               livemode boolean, checkout_session_id text, attempts integer, reversals integer)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
  SELECT r.id, r.order_id, o.buyer_id, o.seller_id, r.stripe_payment_intent_id, r.refund_cents - r.gift_refund_cents, o.payment_livemode,
         o.stripe_checkout_session_id, r.attempts, 0
    FROM public.shop_delivery_refunds r
    JOIN public.shop_orders o ON o.id = r.order_id
   WHERE r.status IN ('pending', 'failed') AND r.next_attempt_at <= now() AND r.attempts < 12
     AND r.gift_refund_cents < r.refund_cents
     -- A charge refunded by hand in Stripe is decided by a person first (section 13 of 20261019071055).
     AND NOT public.shop_order_unaccounted_hand_refund(r.order_id)
   ORDER BY r.next_attempt_at
   LIMIT least(greatest(COALESCE(p_limit, 20), 1), 100);
$fn$;

-- shop_order_refunds_recorded_cents: restated from 20261106194913_shops_helpr_delivery.sql; changes are marked SHO-307.
CREATE OR REPLACE FUNCTION public.shop_order_refunds_recorded_cents(p_order_id uuid)
RETURNS integer
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
  SELECT (COALESCE((SELECT sum(d.refund_cents - d.gift_refund_cents) FROM public.shop_delivery_refunds d
                     WHERE d.order_id = o.id AND d.stripe_payment_intent_id = o.stripe_payment_intent_id
                       AND d.status = 'succeeded'), 0)
        + COALESCE((SELECT sum(r.refund_cents - r.gift_refund_cents) FROM public.shop_refunds r
                     WHERE r.order_id = o.id AND r.stripe_payment_intent_id = o.stripe_payment_intent_id
                       AND r.status = 'succeeded'), 0))::integer
    FROM public.shop_orders o WHERE o.id = p_order_id;
$fn$;

-- shop_payouts_due: restated from 20261118060659_shops_gift_payout_from_balance.sql; changes are marked SHO-307.
CREATE OR REPLACE FUNCTION public.shop_payouts_due(p_limit integer)
RETURNS TABLE (payout_id uuid, order_id uuid, buyer_id uuid, seller_id uuid, amount_cents integer,
               stripe_account_id text, payment_intent_id text, livemode boolean, checkout_session_id text, attempts integer,
               refunds_recorded_cents integer, balance_payment_intent_id text, deposit_shop_cents integer,
               gift_cents integer)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
  SELECT p.id, p.order_id, o.buyer_id, o.seller_id, p.amount_cents, pr.stripe_account_id, o.stripe_payment_intent_id,
         o.payment_livemode, o.stripe_checkout_session_id, p.attempts,
         public.shop_order_refunds_recorded_cents(o.id),
         -- 11-07: an order paid in two charges is paid out from both (one leg each), never the deposit alone.
         CASE WHEN public.shop_order_two_charges(o) THEN o.balance_payment_intent_id END,
         public.shop_order_deposit_shop_cents(o),
         -- Q2105 step 3: the gift card's share of the order (20261111015126); declutter-money sends a gift order's
         -- payout from the platform balance, never source_transaction (the card charge is smaller than the payout).
         -- SHO-307: net of what a refund already gave back to the gift balance (declutter_order_gift_net_cents' rule).
         greatest(COALESCE(o.gift_cents, 0) - public.shop_order_gift_refunded_cents(o.id), 0)
    FROM public.shop_payouts p
    JOIN public.shop_orders o ON o.id = p.order_id
    LEFT JOIN public.profiles pr ON pr.user_id = o.seller_id
   WHERE p.status IN ('pending', 'failed') AND p.next_attempt_at <= now() AND p.attempts < 12
     AND (o.status = 'handed_over'
          OR (o.status = 'cancelled' AND o.close_reason IN ('buyer_cancelled_late', 'buyer_no_show')))
     AND NOT EXISTS (SELECT 1 FROM public.shop_handovers h WHERE h.order_id = p.order_id AND h.problem_at IS NOT NULL
                       AND h.confirmed_how IS DISTINCT FROM 'admin')
     -- A charge refunded by hand in Stripe never pays the shop from here (section 13).
     AND NOT public.shop_order_unaccounted_hand_refund(p.order_id)
   ORDER BY p.next_attempt_at
   LIMIT least(greatest(COALESCE(p_limit, 20), 1), 100);
$fn$;

-- shops_admin_settle_held_refund: restated from 20261203162815_shops_gave_up_payouts_settle_by_hand.sql; changes are marked SHO-307.
CREATE OR REPLACE FUNCTION public.shops_admin_settle_held_refund(p_admin uuid, p_refund_id uuid, p_stripe_refund_id text,
  p_amount_cents integer, p_note text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_note text := btrim(COALESCE(p_note, ''));
  v_ref text := btrim(COALESCE(p_stripe_refund_id, ''));
  v_order uuid;
  o public.shop_orders;
  r public.shop_refunds;
  h public.shop_hand_refunds;
  v_adopted boolean := false;
BEGIN
  IF p_admin IS NULL OR NOT public.has_role(p_admin, 'admin') THEN
    RAISE EXCEPTION 'admin_only' USING ERRCODE = '42501';
  END IF;
  IF char_length(v_note) NOT BETWEEN 1 AND 500 THEN
    RAISE EXCEPTION 'invalid_note' USING ERRCODE = '22023', HINT = 'Say how it was settled, in under 500 characters.';
  END IF;
  IF v_ref !~ '^(re|pyr)_[A-Za-z0-9]+$' THEN
    RAISE EXCEPTION 'invalid_stripe_ref' USING ERRCODE = '22023', HINT = 'Paste the Stripe refund id (re_...).';
  END IF;
  SELECT order_id INTO v_order FROM public.shop_refunds WHERE id = p_refund_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'refund_not_found' USING ERRCODE = 'P0002';
  END IF;
  SELECT * INTO o FROM public.shop_orders WHERE id = v_order FOR UPDATE;
  SELECT * INTO r FROM public.shop_refunds WHERE id = p_refund_id FOR UPDATE;
  -- SHO-441: a refund that used its 12 tries ('failed', attempts >= 12: shop_refunds_due never offers it again) is
  -- settled with a refund made in Stripe too; a row still being retried is not.
  IF r.status IS DISTINCT FROM 'held_for_review' AND NOT (r.status = 'failed' AND r.attempts >= 12) THEN
    RAISE EXCEPTION 'not_held_for_review' USING ERRCODE = '55000';
  END IF;
  IF p_amount_cents IS NULL OR p_amount_cents < (r.refund_cents - r.gift_refund_cents) THEN
    RAISE EXCEPTION 'hand_refund_short' USING ERRCODE = '22023',
      HINT = 'That Stripe refund is less than this refund owes. Once the buyer has the rest, settle it with "other: <the refund ids>".';
  END IF;
  SELECT * INTO h FROM public.shop_hand_refunds WHERE stripe_refund_id = v_ref FOR UPDATE;
  IF FOUND THEN
    IF h.stripe_payment_intent_id <> r.stripe_payment_intent_id OR h.failed_at IS NOT NULL
       OR (h.shop_refund_id IS NOT NULL AND h.shop_refund_id <> r.id) THEN
      RAISE EXCEPTION 'ref_already_used' USING ERRCODE = '23505',
        HINT = 'That Stripe id is already recorded on another payout or refund. Check you have the right one.';
    END IF;
    UPDATE public.shop_hand_refunds SET shop_refund_id = r.id, outcome = 'settled' WHERE stripe_refund_id = v_ref;
    v_adopted := true;
  ELSIF public.money_ref_in_use(v_ref) THEN
    RAISE EXCEPTION 'ref_already_used' USING ERRCODE = '23505',
      HINT = 'That Stripe id is already recorded on another payout or refund. Check you have the right one.';
  ELSE
    INSERT INTO public.shop_hand_refunds (stripe_refund_id, stripe_payment_intent_id, order_id, shop_refund_id, amount_cents,
                                          livemode, recorded_how, recorded_by, outcome, note)
    VALUES (v_ref, r.stripe_payment_intent_id, o.id, r.id, p_amount_cents, o.payment_livemode, 'admin', p_admin, 'settled', v_note);
    -- Every new hand refund holds the order's unsent rows (run-3 review #5); this row is settled just below.
    PERFORM public.shop_hold_order_for_hand_refund(o.id,
      format('refunded_by_hand: %s ($%s) settled the app refund; decide this row by hand', v_ref,
             to_char(p_amount_cents / 100.0, 'FM999999990.00')));
  END IF;
  INSERT INTO public.payout_settlements (stripe_ref, off_stripe_note, row_kind, row_id, amount_cents)
  VALUES (v_ref, NULL, 'shop_refund', r.id, (r.refund_cents - r.gift_refund_cents));
  UPDATE public.shop_refunds
     SET status = 'succeeded', stripe_refund_id = v_ref, settled_by_hand_ref = v_ref, settled_by_hand_cents = (r.refund_cents - r.gift_refund_cents),
         settled_by_hand_note = v_note, executed_at = now()
   WHERE id = r.id;
  DELETE FROM public.payout_payee_waits WHERE payout_kind = 'shop_refund' AND payout_id = r.id;
  -- A Stripe refund LARGER than the row owes is allowed (the money already moved) but never quiet
  -- (run-3 review L2): the difference is the card fee and tax the app would have kept; it is audited
  -- here and shop-checkout pages ops (critical) with owed vs refunded.
  INSERT INTO public.admin_audit_log (admin_id, action, target_type, target_id, details)
  VALUES (p_admin, 'shops_admin_settle_held_refund', 'shop_refund', r.id::text,
          jsonb_build_object('stripe_refund_id', v_ref, 'stripe_amount_cents', p_amount_cents, 'owed_cents', (r.refund_cents - r.gift_refund_cents),
                             'over_refunded_cents', p_amount_cents - (r.refund_cents - r.gift_refund_cents), 'note', v_note, 'adopted_hand_refund', v_adopted));
  RETURN jsonb_build_object('result', 'settled', 'refund_id', r.id, 'adopted_hand_refund', v_adopted,
                            'owed_cents', (r.refund_cents - r.gift_refund_cents), 'over_refunded_cents', p_amount_cents - (r.refund_cents - r.gift_refund_cents));
END;
$fn$;

-- shop_refund_reopen_or_hold: restated from 20261221209004_shops_notices_name_and_open_the_order.sql; changes are marked SHO-307.
CREATE OR REPLACE FUNCTION public.shop_refund_reopen_or_hold(p_refund_id uuid, p_stripe_refund_id text, p_why text)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  r public.shop_refunds;
  v_buyer uuid;
  v_seller uuid;
  v_shop text;
BEGIN
  SELECT * INTO r FROM public.shop_refunds
   WHERE id = p_refund_id AND status = 'succeeded' AND stripe_refund_id = p_stripe_refund_id
   FOR UPDATE;
  IF NOT FOUND THEN
    RETURN 'unchanged';
  END IF;
  -- First failure: a fresh run of tries under new keys (shop-refund-<id>-v<reversals>), as before. Second failure, or a
  -- card Stripe says can never take a refund: stop and hold for a person.
  IF r.reversals + 1 < 2
     AND COALESCE(p_why, '') !~ '(expired_or_canceled_card|lost_or_stolen_card)' THEN
    UPDATE public.shop_refunds
       SET status = 'failed', stripe_refund_id = NULL, next_attempt_at = now(),
           attempts = 0, reversals = least(reversals + 1, 100),
           last_error = left('Stripe reversed refund ' || COALESCE(p_stripe_refund_id, '?') || ' (' || COALESCE(p_why, 'no reason given') || ')', 500)
     WHERE id = r.id;
    RETURN 'reopened';
  END IF;
  UPDATE public.shop_refunds
     SET status = 'held_for_review', stripe_refund_id = NULL, reversals = least(reversals + 1, 100),
         review_reason = left('refund_failed: ' || COALESCE(p_why, 'no reason given'), 300), review_held_at = now(),
         last_error = left('Stripe reversed refund ' || COALESCE(p_stripe_refund_id, '?') || ' (' || COALESCE(p_why, 'no reason given') || ')', 500)
   WHERE id = r.id;
  SELECT o.buyer_id, o.seller_id, s.name INTO v_buyer, v_seller, v_shop
    FROM public.shop_orders o LEFT JOIN public.shops s ON s.id = o.shop_id
   WHERE o.id = r.order_id;
  IF v_buyer IS NOT NULL THEN
    PERFORM public.declutter_notify(v_buyer, 'payment', 'Your refund did not go through',
      format('Your bank couldn''t take the $%s refund for your order from %s. Louisiana Helpr is sending it another way and will tell you when it''s done.',
             to_char((r.refund_cents - r.gift_refund_cents) / 100.0, 'FM999999990.00'), COALESCE(v_shop, 'the shop')),
      '/shops/orders?order=' || r.order_id::text, v_seller);
  END IF;
  RETURN 'held';
END;
$fn$;

-- shop_record_hand_refund: restated from 20261221209004_shops_notices_name_and_open_the_order.sql; changes are marked SHO-307.
CREATE OR REPLACE FUNCTION public.shop_record_hand_refund(p_payment_intent_id text, p_stripe_refund_id text,
  p_amount_cents integer, p_livemode boolean, p_how text, p_admin uuid, p_note text)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  o public.shop_orders;
  r public.shop_refunds;
  p public.shop_payouts;
  v_prior public.shop_hand_refunds;
  v_covered bigint;
  v_outcome text;
  v_full boolean;
BEGIN
  IF p_payment_intent_id IS NULL OR p_payment_intent_id !~ '^pi_'
     OR p_stripe_refund_id IS NULL OR p_stripe_refund_id !~ '^(re|pyr)_[A-Za-z0-9]+$'
     OR p_amount_cents IS NULL OR p_amount_cents <= 0 OR p_how IS NULL OR p_how NOT IN ('webhook', 'admin') THEN
    RAISE EXCEPTION 'invalid_hand_refund' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO v_prior FROM public.shop_hand_refunds h WHERE h.stripe_refund_id = p_stripe_refund_id;
  IF FOUND THEN
    RETURN CASE WHEN v_prior.stripe_payment_intent_id = p_payment_intent_id THEN 'already' ELSE 'recorded_other_order' END;
  END IF;
  -- The order row lock first (every Shops money path takes it).
  -- 11-07: an order paid in two charges is found by the rest's PaymentIntent too, so a refund made by hand there is
  -- recorded and holds the order exactly like one on the deposit (option B: such refunds are only ever made by hand).
  SELECT * INTO o FROM public.shop_orders
   WHERE stripe_payment_intent_id = p_payment_intent_id
      OR (balance_payment_intent_id = p_payment_intent_id AND payment_plan = 'deposit_50')
   ORDER BY (stripe_payment_intent_id = p_payment_intent_id) DESC LIMIT 1 FOR UPDATE;
  IF NOT FOUND THEN
    RETURN 'not_shops';
  END IF;
  SELECT * INTO r FROM public.shop_refunds WHERE order_id = o.id FOR UPDATE;
  IF r.id IS NOT NULL AND r.stripe_refund_id = p_stripe_refund_id THEN
    RETURN 'already';
  END IF;
  v_covered := p_amount_cents + COALESCE((SELECT sum(h.amount_cents) FROM public.shop_hand_refunds h
                                           WHERE h.order_id = o.id AND h.failed_at IS NULL), 0);
  -- CHANGED (SHO-448): full is judged against the whole charge, the setup fee included when it carried one.
  v_full := v_covered >= o.total_cents + (CASE WHEN o.setup_fee_state IN ('claimed', 'put_back') THEN COALESCE(o.setup_fee_cents, 0) ELSE 0 END)
            - COALESCE(o.gift_cents, 0);  -- SHO-307: the charge is what the gift did not pay
  IF o.captured_at IS NULL THEN
    v_outcome := 'recorded_not_charged';
  ELSIF r.id IS NOT NULL THEN
    v_outcome := CASE WHEN r.status = 'succeeded' THEN 'recorded_row_already_settled' ELSE 'recorded_refund_held' END;
  ELSE
    SELECT * INTO p FROM public.shop_payouts WHERE order_id = o.id FOR UPDATE;
    v_outcome := CASE WHEN p.id IS NOT NULL AND p.status IN ('succeeded', 'settled_by_hand') THEN 'recorded_after_payout'
                      WHEN v_full THEN 'closed_refunded' ELSE 'closed_partially_refunded' END;
  END IF;
  INSERT INTO public.shop_hand_refunds (stripe_refund_id, stripe_payment_intent_id, order_id, shop_refund_id, amount_cents,
                                        livemode, recorded_how, recorded_by, outcome, note)
  VALUES (p_stripe_refund_id, p_payment_intent_id, o.id, r.id, p_amount_cents, p_livemode, p_how, p_admin, v_outcome,
          NULLIF(btrim(COALESCE(p_note, '')), ''));
  -- Rule A: the whole order is held (its unsent app refund and its unsent payout).
  PERFORM public.shop_hold_order_for_hand_refund(o.id,
    format('refunded_by_hand: %s ($%s) was refunded in Stripe; decide this row by hand',
           p_stripe_refund_id, to_char(p_amount_cents / 100.0, 'FM999999990.00')));
  IF r.id IS NOT NULL OR v_outcome = 'recorded_not_charged' THEN
    RETURN v_outcome;
  END IF;
  -- No app refund: the order closes (whatever it was), and the shop is not paid by any clock.
  IF o.status = 'accepted' THEN
    PERFORM public.shop_return_stock(o.id);
    DELETE FROM public.shop_cottage_sales WHERE source_ref = o.id;
  END IF;
  IF o.status IN ('accepted', 'handed_over', 'cancelled', 'partially_refunded') THEN
    UPDATE public.shop_orders
       SET status = CASE WHEN v_full THEN 'refunded' ELSE 'partially_refunded' END,
           close_reason = 'refunded_by_hand', closed_at = COALESCE(closed_at, now())
     WHERE id = o.id;
  END IF;
  IF v_outcome <> 'recorded_after_payout' THEN
    PERFORM public.declutter_notify(o.seller_id, 'warning', 'Order refunded',
      format('Louisiana Helpr refunded the order for %s to the buyer, so it is not paid out for now. Louisiana Helpr will tell you what happens next.',
             to_char(o.ready_date, 'FMMonth FMDD')),
      '/shops/dashboard?order=' || o.id::text, o.buyer_id);
  END IF;
  -- NEW (SHO-310): the buyer is told too, with the amount and when it shows up (emailed by the /shops/orders refund rule).
  IF v_outcome IN ('closed_refunded', 'closed_partially_refunded') THEN
    PERFORM public.declutter_notify(o.buyer_id, 'payment', 'Order refunded',
      format('%s: Louisiana Helpr refunded $%s of your order of %s. Card refunds usually show up in 5 to 10 business days.',
             public.shop_order_shop_words(o.id), to_char(p_amount_cents / 100.0, 'FM999999990.00'),
             public.shop_order_item_words(o.id)),
      '/shops/orders?order=' || o.id::text, o.seller_id);
  END IF;
  RETURN v_outcome;
END;
$fn$;

-- admin_payout_settle_by_hand: restated from 20261203231748_payout_notices_say_what_happened.sql; changes are marked SHO-307.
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
    SELECT status, refund_cents INTO v_status, v_refund_cents FROM public.declutter_refunds WHERE id = p_id FOR UPDATE;
  ELSIF p_kind = 'delivery_refund' THEN
    SELECT status, refund_cents, attempts INTO v_status, v_refund_cents, v_attempts FROM public.declutter_delivery_refunds WHERE id = p_id FOR UPDATE;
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
     AND NOT (p_kind IN ('helpr_task', 'delivery_refund', 'shop', 'shop_refund') AND v_status = 'failed' AND v_attempts >= 12)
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
    -- the refund that settled it: adopted (linked), not refused.
    IF p_kind = 'declutter_refund' THEN
      SELECT r.stripe_payment_intent_id INTO v_pi FROM public.declutter_refunds r WHERE r.id = p_id;
      UPDATE public.declutter_hand_refunds SET refund_row_id = p_id, hand_outcome = 'settled'
       WHERE stripe_refund_id = v_stripe AND stripe_payment_intent_id = v_pi AND refund_row_id IS NULL AND failed_at IS NULL;
      v_adopted := FOUND;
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

-- admin_payouts_held_for_review: restated from 20261211220200_q5_24_held_payouts_name_the_sale.sql; changes are marked SHO-307.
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
