-- SHO-301 (Q1284, owner decision 2026-12-22): "Admins get a part-refund button."
-- A part refund gives the buyer some of the item price back, with the buyer fee and the tax that went with it. The shop
-- keeps the rest: its unsent pay is made smaller, or, once that pay is on its way, the part comes out of its next pay.
-- A refund made by hand in Stripe after the shop was paid now also comes out of the shop's next pay.
CREATE TABLE IF NOT EXISTS public.shop_refund_parts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES public.shop_orders(id) ON DELETE RESTRICT,
  request_id uuid NOT NULL UNIQUE,
  stripe_payment_intent_id text NOT NULL CHECK (stripe_payment_intent_id ~ '^pi_'),
  reason text NOT NULL CHECK (reason IN ('damaged', 'missing', 'not_as_described', 'late', 'other')),
  note text NOT NULL CHECK (char_length(note) BETWEEN 1 AND 500),
  items_cents integer NOT NULL CHECK (items_cents > 0),
  premium_cents integer NOT NULL CHECK (premium_cents >= 0),
  tax_cents integer NOT NULL CHECK (tax_cents >= 0),
  refund_cents integer NOT NULL CHECK (refund_cents > 0),
  gift_refund_cents integer NOT NULL DEFAULT 0 CHECK (gift_refund_cents = 0),
  shop_share_from text NOT NULL CHECK (shop_share_from IN ('payout', 'next_pay')),
  given_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'succeeded', 'failed')),
  stripe_refund_id text UNIQUE CHECK (stripe_refund_id ~ '^(re|pyr)_'),
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 100),
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  last_error text,
  executed_at timestamptz,
  is_seed boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT shop_refund_parts_total CHECK (refund_cents = items_cents + premium_cents + tax_cents),
  CONSTRAINT shop_refund_parts_sent_has_id CHECK (status <> 'succeeded' OR stripe_refund_id IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS shop_refund_parts_order ON public.shop_refund_parts (order_id);
CREATE INDEX IF NOT EXISTS shop_refund_parts_due ON public.shop_refund_parts (next_attempt_at) WHERE status <> 'succeeded';
CREATE INDEX IF NOT EXISTS shop_refund_parts_given_by ON public.shop_refund_parts (given_by);
ALTER TABLE public.shop_refund_parts ENABLE ROW LEVEL SECURITY;
DO $gate$
BEGIN
  IF to_regprocedure('public.attach_unconfirmed_email_gate()') IS NOT NULL THEN
    PERFORM public.attach_unconfirmed_email_gate();
  END IF;
END $gate$;
REVOKE ALL ON TABLE public.shop_refund_parts FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.shop_refund_parts TO service_role;
COMMENT ON TABLE public.shop_refund_parts IS 'Part refunds an admin gave on a Shops order. Server only.';
DROP TRIGGER IF EXISTS trg_shop_refund_parts_seed ON public.shop_refund_parts;
CREATE TRIGGER trg_shop_refund_parts_seed BEFORE INSERT ON public.shop_refund_parts
  FOR EACH ROW EXECUTE FUNCTION public.shop_money_rows_seed();

-- A part refund has no row of its own in the older debt columns, like the shipping kinds.
ALTER TABLE public.declutter_seller_fee_debts DROP CONSTRAINT IF EXISTS declutter_fee_debts_one_source;
ALTER TABLE public.declutter_seller_fee_debts ADD CONSTRAINT declutter_fee_debts_one_source CHECK (
  (source_kind = 'refund_card_fee' AND refund_id = source_ref AND num_nonnulls(refund_id, shop_refund_id, raise_id) = 1)
  OR (source_kind = 'shop_refund_card_fee' AND shop_refund_id = source_ref AND num_nonnulls(refund_id, shop_refund_id, raise_id) = 1)
  OR (source_kind = 'raise_card_fee' AND raise_id = source_ref AND num_nonnulls(refund_id, shop_refund_id, raise_id) = 1)
  OR (source_kind IN ('ship_label', 'ship_adjustment', 'ship_hazmat_fee', 'ship_void_rejected',
                      'shop_part_refund', 'shop_hand_refund')
      AND num_nonnulls(refund_id, shop_refund_id, raise_id) = 0));

-- The part of the item price a shop is not paid because it went back to the buyer before its pay was made.
CREATE OR REPLACE FUNCTION public.shop_refund_parts_items_cents(p_order_id uuid)
RETURNS integer
LANGUAGE sql
STABLE
SET search_path TO 'public', 'pg_temp'
AS $fn$
  SELECT COALESCE(sum(t.items_cents), 0)::integer FROM public.shop_refund_parts t
   WHERE t.order_id = p_order_id AND t.shop_share_from = 'payout';
$fn$;
REVOKE ALL ON FUNCTION public.shop_refund_parts_items_cents(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.shop_refund_parts_items_cents(uuid) TO service_role;


-- What a part refund of p_items_cents of the item price comes to: the same share of the buyer fee on the items (never
-- the fee on delivery) and of the tax. The sale tax is on the items and that fee, so the whole part is taxed money.
CREATE OR REPLACE FUNCTION public.shop_refund_part_amounts(p_order_id uuid, p_items_cents integer)
RETURNS TABLE (items_cents integer, premium_cents integer, tax_cents integer, refund_cents integer,
               items_left_cents integer, card_left_cents integer)
LANGUAGE sql
STABLE
SET search_path TO 'public', 'pg_temp'
AS $fn$
  WITH o AS (
    SELECT so.id, so.items_cents AS items, so.tax_cents AS tax,
           so.premium_cents - CASE WHEN so.fulfillment = 'shop_delivers'
             THEN greatest(so.premium_cents - (round(so.items_cents * 0.05)::integer + 70), 0) ELSE 0 END AS fee,
           so.total_cents - COALESCE(so.gift_cents, 0)
             - COALESCE((SELECT sum(d.refund_cents - d.gift_refund_cents) FROM public.shop_delivery_refunds d WHERE d.order_id = so.id), 0)
             - COALESCE((SELECT sum(h.amount_cents) FROM public.shop_hand_refunds h WHERE h.order_id = so.id AND h.failed_at IS NULL), 0) AS card,
           COALESCE((SELECT sum(t.items_cents) FROM public.shop_refund_parts t WHERE t.order_id = so.id), 0)::integer AS given_items,
           COALESCE((SELECT sum(t.refund_cents) FROM public.shop_refund_parts t WHERE t.order_id = so.id), 0)::integer AS given
      FROM public.shop_orders so WHERE so.id = p_order_id
  ), f AS (
    SELECT o.*, round(p_items_cents::numeric * o.fee / o.items)::integer AS fee_part FROM o
  ), t AS (
    SELECT f.*, round(f.tax::numeric * (p_items_cents + f.fee_part) / (f.items + f.fee))::integer AS tax_part FROM f
  )
  SELECT p_items_cents, t.fee_part, t.tax_part, p_items_cents + t.fee_part + t.tax_part,
         t.items - t.given_items, (t.card - t.given)::integer
    FROM t;
$fn$;
REVOKE ALL ON FUNCTION public.shop_refund_part_amounts(uuid, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.shop_refund_part_amounts(uuid, integer) TO service_role;


-- Why this order cannot have a part refund right now, or NULL when it can.
CREATE OR REPLACE FUNCTION public.shop_refund_part_block(o public.shop_orders)
RETURNS text
LANGUAGE sql
STABLE
SET search_path TO 'public', 'pg_temp'
AS $fn$
  SELECT CASE
    WHEN o.captured_at IS NULL OR o.stripe_payment_intent_id IS NULL THEN 'order_not_charged_yet'
    WHEN public.shop_order_two_charges(o) OR o.payment_plan = 'deposit_50' THEN 'part_refund_two_payments'
    WHEN EXISTS (SELECT 1 FROM public.shop_refunds r WHERE r.order_id = o.id) THEN 'order_already_refunded'
    WHEN o.chargeback_at IS NOT NULL OR public.shop_order_unaccounted_hand_refund(o.id) THEN 'part_refund_decide_by_hand'
    WHEN o.status = 'handed_over' THEN NULL
    WHEN o.status = 'accepted' AND EXISTS (SELECT 1 FROM public.shop_handovers h
           WHERE h.order_id = o.id AND (h.problem_at IS NOT NULL OR h.no_show_at IS NOT NULL)) THEN NULL
    WHEN o.status = 'accepted' THEN 'part_refund_wait_for_handover'
    ELSE 'order_final' END;
$fn$;
REVOKE ALL ON FUNCTION public.shop_refund_part_block(public.shop_orders) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.shop_refund_part_block(public.shop_orders) TO service_role;


CREATE OR REPLACE FUNCTION public.shops_admin_refund_part_preview(p_order_id uuid, p_items_cents integer)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  o public.shop_orders;
  a record;
  v_block text;
BEGIN
  IF v_uid IS NULL OR NOT public.has_role(v_uid, 'admin') THEN
    RAISE EXCEPTION 'admin_only' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO o FROM public.shop_orders WHERE id = p_order_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'order_not_found' USING ERRCODE = 'PT404';
  END IF;
  v_block := public.shop_refund_part_block(o);
  SELECT * INTO a FROM public.shop_refund_part_amounts(o.id, greatest(COALESCE(p_items_cents, 0), 0));
  IF v_block IS NULL AND COALESCE(p_items_cents, 0) > 0 AND (p_items_cents >= a.items_left_cents OR a.refund_cents > a.card_left_cents) THEN
    v_block := 'part_refund_too_big';
  END IF;
  RETURN jsonb_build_object('blocked', v_block, 'items_cents', a.items_cents, 'premium_cents', a.premium_cents,
    'tax_cents', a.tax_cents, 'refund_cents', a.refund_cents, 'items_left_cents', a.items_left_cents);
END;
$fn$;
REVOKE ALL ON FUNCTION public.shops_admin_refund_part_preview(uuid, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_admin_refund_part_preview(uuid, integer) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.shops_admin_refund_part(p_order_id uuid, p_items_cents integer, p_reason text, p_note text,
  p_request_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  o public.shop_orders;
  p public.shop_payouts;
  t public.shop_refund_parts;
  a record;
  v_note text := btrim(COALESCE(p_note, ''));
  v_block text;
  v_from text := 'payout';
BEGIN
  IF v_uid IS NULL OR NOT public.has_role(v_uid, 'admin') THEN
    RAISE EXCEPTION 'admin_only' USING ERRCODE = '42501';
  END IF;
  IF EXISTS (SELECT 1 FROM public.shop_orders x WHERE x.id = p_order_id AND v_uid IN (x.buyer_id, x.seller_id)) THEN
    RAISE EXCEPTION 'own_case' USING ERRCODE = '42501', HINT = 'Another admin must decide this.';
  END IF;
  IF char_length(v_note) NOT BETWEEN 1 AND 500 THEN
    RAISE EXCEPTION 'invalid_note' USING ERRCODE = '22023', HINT = 'Say why, in under 500 characters.';
  END IF;
  IF p_request_id IS NULL OR COALESCE(p_items_cents, 0) <= 0
     OR p_reason IS NULL OR p_reason NOT IN ('damaged', 'missing', 'not_as_described', 'late', 'other') THEN
    RAISE EXCEPTION 'invalid_refund' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO o FROM public.shop_orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'order_not_found' USING ERRCODE = 'PT404';
  END IF;
  -- The same press twice (a double tap, a retry after a lost answer) is one refund.
  SELECT * INTO t FROM public.shop_refund_parts WHERE request_id = p_request_id;
  IF FOUND THEN
    IF t.order_id <> o.id OR t.items_cents <> p_items_cents THEN
      RAISE EXCEPTION 'invalid_refund' USING ERRCODE = '22023';
    END IF;
  ELSE
    v_block := public.shop_refund_part_block(o);
    IF v_block IS NOT NULL THEN
      RAISE EXCEPTION USING MESSAGE = v_block, ERRCODE = '23514';
    END IF;
    SELECT * INTO a FROM public.shop_refund_part_amounts(o.id, p_items_cents);
    IF p_items_cents >= a.items_left_cents OR a.refund_cents > a.card_left_cents THEN
      RAISE EXCEPTION 'part_refund_too_big' USING ERRCODE = '23514', HINT = 'For everything, use the full refund.';
    END IF;
    IF o.status = 'handed_over' THEN
      SELECT * INTO p FROM public.shop_payouts WHERE order_id = o.id FOR UPDATE;
      -- Pay that nobody has tried to send, and that is not due this moment, is made smaller. Any other pay may already
      -- be on its way to Stripe, so the shop's share comes out of its next pay instead.
      IF p.id IS NOT NULL AND p.status IN ('pending', 'held_for_review') AND p.attempts = 0 AND NOT p.send_tried
         AND p.stripe_transfer_id IS NULL AND (p.status = 'held_for_review' OR p.next_attempt_at > now())
         AND p.amount_cents > p_items_cents
         AND NOT EXISTS (SELECT 1 FROM public.payout_send_marks m WHERE m.payout_kind = 'shop' AND m.payout_id = p.id) THEN
        UPDATE public.shop_payouts SET items_cents = items_cents - p_items_cents, amount_cents = amount_cents - p_items_cents
         WHERE id = p.id;
      ELSE
        v_from := 'next_pay';
      END IF;
    END IF;
    INSERT INTO public.shop_refund_parts (order_id, request_id, stripe_payment_intent_id, reason, note, items_cents,
                                          premium_cents, tax_cents, refund_cents, shop_share_from, given_by)
    VALUES (o.id, p_request_id, o.stripe_payment_intent_id, p_reason, v_note, a.items_cents,
            a.premium_cents, a.tax_cents, a.refund_cents, v_from, v_uid)
    RETURNING * INTO t;
    IF v_from = 'next_pay' THEN
      INSERT INTO public.declutter_seller_fee_debts (seller_id, source_kind, source_ref, amount_cents, remaining_cents)
      VALUES (o.seller_id, 'shop_part_refund', t.id, t.items_cents, t.items_cents);
    END IF;
    -- A reported problem or a missed pickup is decided by the part refund: the order finishes and the shop is paid the rest.
    IF o.status = 'accepted' THEN
      PERFORM public.shop_complete_handover(o.id, 'admin');
    END IF;
    INSERT INTO public.admin_audit_log (admin_id, action, target_type, target_id, details)
    VALUES (v_uid, 'shops_admin_refund_part', 'shop_order', o.id::text,
            jsonb_build_object('note', v_note, 'reason', p_reason, 'items_cents', t.items_cents, 'refund_cents', t.refund_cents,
                               'part_id', t.id, 'shop_share_from', v_from));
    PERFORM public.declutter_notify(o.buyer_id, 'payment', 'Part of your order refunded',
      format('%s: you get $%s back for part of your order of %s. Card refunds usually show up in 5 to 10 business days.',
             public.shop_order_shop_words(o.id), to_char(t.refund_cents / 100.0, 'FM999999990.00'),
             public.shop_order_item_words(o.id)),
      '/shops/orders?order=' || o.id::text, o.seller_id);
    PERFORM public.declutter_notify(o.seller_id, 'payment', 'Part of an order refunded',
      CASE WHEN v_from = 'payout'
           THEN format('Louisiana Helpr gave the buyer part of the price back for %s. Your pay for this order is $%s less.',
                       public.shop_order_item_words(o.id), to_char(t.items_cents / 100.0, 'FM999999990.00'))
           ELSE format('Louisiana Helpr gave the buyer part of the price back for %s. $%s comes out of your next pay.',
                       public.shop_order_item_words(o.id), to_char(t.items_cents / 100.0, 'FM999999990.00')) END,
      '/shops/dashboard?order=' || o.id::text, o.buyer_id);
  END IF;
  RETURN jsonb_build_object('refund_id', t.id, 'order_id', o.id, 'buyer_id', o.buyer_id, 'seller_id', o.seller_id,
    'payment_intent_id', t.stripe_payment_intent_id, 'refund_cents', t.refund_cents, 'livemode', o.payment_livemode,
    'checkout_session_id', o.stripe_checkout_session_id, 'attempts', t.attempts, 'status', t.status,
    'items_cents', t.items_cents, 'shop_share_from', t.shop_share_from);
END;
$fn$;
REVOKE ALL ON FUNCTION public.shops_admin_refund_part(uuid, integer, text, text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_admin_refund_part(uuid, integer, text, text, uuid) TO authenticated, service_role;

-- The two sides read the part refunds of their own order; the admin's note stays private.
CREATE OR REPLACE FUNCTION public.shops_my_order_refund_parts(p_order_id uuid)
RETURNS TABLE (id uuid, created_at timestamptz, items_cents integer, refund_cents integer, status text, from_next_pay boolean)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
  SELECT t.id, t.created_at, t.items_cents, CASE WHEN o.buyer_id = (SELECT auth.uid()) THEN t.refund_cents END,
         t.status, t.shop_share_from = 'next_pay'
    FROM public.shop_refund_parts t JOIN public.shop_orders o ON o.id = t.order_id
   WHERE t.order_id = p_order_id AND (SELECT auth.uid()) IN (o.buyer_id, o.seller_id)
   ORDER BY t.created_at, t.id;
$fn$;
REVOKE ALL ON FUNCTION public.shops_my_order_refund_parts(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_my_order_refund_parts(uuid) TO authenticated, service_role;

-- A whole refund is sized on everything the buyer paid. After a part was given it would pay the buyer twice, so it stops.
CREATE OR REPLACE FUNCTION public.shop_refund_not_after_part()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
BEGIN
  IF EXISTS (SELECT 1 FROM public.shop_refund_parts t WHERE t.order_id = NEW.order_id) THEN
    RAISE EXCEPTION 'part_already_refunded' USING ERRCODE = '23514',
      HINT = 'Part of this order was already refunded. Refund another part instead.';
  END IF;
  RETURN NEW;
END;
$fn$;
REVOKE ALL ON FUNCTION public.shop_refund_not_after_part() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_shop_refund_not_after_part ON public.shop_refunds;
CREATE TRIGGER trg_shop_refund_not_after_part BEFORE INSERT ON public.shop_refunds
  FOR EACH ROW EXECUTE FUNCTION public.shop_refund_not_after_part();

CREATE OR REPLACE FUNCTION public.shop_refund_parts_due(p_limit integer)
RETURNS TABLE (refund_id uuid, order_id uuid, buyer_id uuid, seller_id uuid, payment_intent_id text, refund_cents integer,
               livemode boolean, checkout_session_id text, attempts integer, reversals integer)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
  SELECT r.id, r.order_id, o.buyer_id, o.seller_id, r.stripe_payment_intent_id, r.refund_cents, o.payment_livemode,
         o.stripe_checkout_session_id, r.attempts, 0
    FROM public.shop_refund_parts r
    JOIN public.shop_orders o ON o.id = r.order_id
   WHERE r.status IN ('pending', 'failed') AND r.next_attempt_at <= now() AND r.attempts < 12
     -- A charge refunded by hand in Stripe is decided by a person first (section 13 of 20261019071055).
     AND NOT public.shop_order_unaccounted_hand_refund(r.order_id)
   ORDER BY r.next_attempt_at
   LIMIT least(greatest(COALESCE(p_limit, 20), 1), 100);
$fn$;
REVOKE ALL ON FUNCTION public.shop_refund_parts_due(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.shop_refund_parts_due(integer) TO service_role;

CREATE OR REPLACE FUNCTION public.shop_refund_part_executed(p_refund_id uuid, p_stripe_refund_id text, p_succeeded boolean,
  p_error text)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_status text;
BEGIN
  IF p_succeeded IS NULL OR (p_succeeded AND (p_stripe_refund_id IS NULL OR p_stripe_refund_id !~ '^(re|pyr)_')) THEN
    RAISE EXCEPTION 'invalid_refund' USING ERRCODE = '22023';
  END IF;
  UPDATE public.shop_refund_parts
     SET status = CASE WHEN p_succeeded THEN 'succeeded' ELSE 'failed' END,
         stripe_refund_id = CASE WHEN p_succeeded THEN p_stripe_refund_id ELSE stripe_refund_id END,
         executed_at = now(),
         last_error = CASE WHEN p_succeeded THEN NULL ELSE left(p_error, 500) END,
         attempts = CASE WHEN p_succeeded THEN attempts ELSE least(attempts + 1, 100) END,
         next_attempt_at = CASE WHEN p_succeeded THEN next_attempt_at
                                ELSE now() + least(interval '10 minutes' * power(2, least(attempts, 8)), interval '1 day') END
   WHERE id = p_refund_id AND status IN ('pending', 'failed')
  RETURNING status INTO v_status;
  IF NOT FOUND THEN
    SELECT status INTO v_status FROM public.shop_refund_parts WHERE id = p_refund_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'refund_not_found' USING ERRCODE = 'PT404';
    END IF;
  END IF;
  RETURN v_status;
END;
$fn$;
REVOKE ALL ON FUNCTION public.shop_refund_part_executed(uuid, text, boolean, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.shop_refund_part_executed(uuid, text, boolean, text) TO service_role;

CREATE OR REPLACE FUNCTION public.shop_refund_part_reversed(p_id uuid, p_stripe_refund_id text, p_why text)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_attempts integer;
BEGIN
  UPDATE public.shop_refund_parts
     SET status = 'failed', stripe_refund_id = NULL, attempts = least(attempts + 1, 100), next_attempt_at = now(),
         last_error = left('Stripe moved refund ' || COALESCE(p_stripe_refund_id, '?') || ' to ' || COALESCE(p_why, 'failed'), 500)
   WHERE id = p_id AND stripe_refund_id = p_stripe_refund_id AND status = 'succeeded'
  RETURNING attempts INTO v_attempts;
  IF NOT FOUND THEN
    RETURN 'unchanged';
  END IF;
  RETURN CASE WHEN v_attempts >= 12 THEN 'gave_up' ELSE 'reopened' END;
END;
$fn$;
REVOKE ALL ON FUNCTION public.shop_refund_part_reversed(uuid, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.shop_refund_part_reversed(uuid, text, text) TO service_role;

-- Restated from 20261222200301_sho321_shop_delivery_fee_back.sql.
CREATE OR REPLACE FUNCTION public.shop_order_shop_cents(o public.shop_orders)
RETURNS integer
LANGUAGE sql
STABLE
SET search_path TO 'public', 'pg_temp'
AS $fn$
  SELECT CASE WHEN public.shop_order_balance_open(o)
              THEN o.items_cents - o.items_cents / 2
              ELSE o.items_cents + CASE WHEN o.fulfillment = 'shop_delivers'
                     AND NOT EXISTS (SELECT 1 FROM public.shop_delivery_refunds d WHERE d.order_id = o.id AND d.reason = 'no_trip') THEN o.delivery_cents ELSE 0 END
                   - public.shop_refund_parts_items_cents(o.id) END;
$fn$;
REVOKE ALL ON FUNCTION public.shop_order_shop_cents(shop_orders) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.shop_order_shop_cents(shop_orders) TO service_role;

-- Restated from 20261221210907_shops_refund_gift_share.sql.
CREATE OR REPLACE FUNCTION public.shop_order_refunds_recorded_cents(p_order_id uuid)
RETURNS integer
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
  SELECT (COALESCE((SELECT sum(t.refund_cents) FROM public.shop_refund_parts t  -- NEW (SHO-301)
                     WHERE t.order_id = o.id AND t.stripe_payment_intent_id = o.stripe_payment_intent_id
                       AND t.status = 'succeeded'), 0)
        + COALESCE((SELECT sum(d.refund_cents - d.gift_refund_cents) FROM public.shop_delivery_refunds d
                     WHERE d.order_id = o.id AND d.stripe_payment_intent_id = o.stripe_payment_intent_id
                       AND d.status = 'succeeded'), 0)
        + COALESCE((SELECT sum(r.refund_cents - r.gift_refund_cents) FROM public.shop_refunds r
                     WHERE r.order_id = o.id AND r.stripe_payment_intent_id = o.stripe_payment_intent_id
                       AND r.status = 'succeeded'), 0))::integer
    FROM public.shop_orders o WHERE o.id = p_order_id;
$fn$;
REVOKE ALL ON FUNCTION public.shop_order_refunds_recorded_cents(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.shop_order_refunds_recorded_cents(uuid) TO service_role;

-- Restated from 20261222200302_sho263_300_364_problem_windows.sql. CHANGED (SHO-301): less the parts already given back.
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
  v_debt := public.declutter_consume_fee_debt(o.seller_id, 'shop_order_' || o.id::text, (o.items_cents + CASE WHEN o.fulfillment = 'shop_delivers' THEN o.delivery_cents ELSE 0 END - public.shop_refund_parts_items_cents(o.id)));
  INSERT INTO public.shop_payouts (order_id, items_cents, debt_cents, amount_cents, status, next_attempt_at)
  VALUES (o.id, (o.items_cents + CASE WHEN o.fulfillment = 'shop_delivers' THEN o.delivery_cents ELSE 0 END - public.shop_refund_parts_items_cents(o.id)), v_debt, (o.items_cents + CASE WHEN o.fulfillment = 'shop_delivers' THEN o.delivery_cents ELSE 0 END - public.shop_refund_parts_items_cents(o.id)) - v_debt,
          CASE WHEN (o.items_cents + CASE WHEN o.fulfillment = 'shop_delivers' THEN o.delivery_cents ELSE 0 END - public.shop_refund_parts_items_cents(o.id)) - v_debt = 0 THEN 'nothing_due' ELSE 'pending' END,
          -- CHANGED (SHO-263): after the buyer's own "I got it" the money waits 24 hours, so a problem can still be reported.
          now() + CASE WHEN p_how = 'buyer' THEN interval '24 hours' ELSE interval '0' END)
  ON CONFLICT (order_id) DO NOTHING
  RETURNING id INTO v_payout;
  -- The clock finishing an order is not a pickup anybody saw: say so (money review of 201265b4c).
  -- S011 (Shops audit 11-12): the amount the payout will really send. The one-time setup fee comes out of the first
  -- payout (shop_payout_take_setup_fee: same amount and same "never under $1" skip).
  v_send := (o.items_cents + CASE WHEN o.fulfillment = 'shop_delivers' THEN o.delivery_cents ELSE 0 END - public.shop_refund_parts_items_cents(o.id)) - v_debt;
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

-- Restated from 20261221210907_shops_refund_gift_share.sql.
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
  v_share integer;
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
  -- NEW (SHO-301): the shop was already paid, so its share of the refund comes out of its next pay. Never more than it
  -- was paid for this order, over all the refunds made by hand on it.
  IF v_outcome = 'recorded_after_payout' THEN
    v_share := least(round(p_amount_cents::numeric * p.items_cents / greatest(o.total_cents - COALESCE(o.gift_cents, 0), 1))::integer,
      p.items_cents - COALESCE((SELECT sum(d.amount_cents) FROM public.declutter_seller_fee_debts d
                                 WHERE d.source_kind = 'shop_hand_refund' AND d.waived_at IS NULL
                                   AND d.source_ref IN (SELECT md5(h.stripe_refund_id)::uuid FROM public.shop_hand_refunds h WHERE h.order_id = o.id)), 0)
      - COALESCE((SELECT sum(t.items_cents) FROM public.shop_refund_parts t WHERE t.order_id = o.id AND t.shop_share_from = 'next_pay'), 0));
    IF v_share > 0 THEN
      INSERT INTO public.declutter_seller_fee_debts (seller_id, source_kind, source_ref, amount_cents, remaining_cents)
      VALUES (o.seller_id, 'shop_hand_refund', md5(p_stripe_refund_id)::uuid, v_share, v_share)
      ON CONFLICT (source_kind, source_ref) DO NOTHING;
      PERFORM public.declutter_notify(o.seller_id, 'payment', 'An order was refunded',
        format('Louisiana Helpr refunded the buyer for %s after you were paid. $%s comes out of your next pay.',
               public.shop_order_item_words(o.id), to_char(v_share / 100.0, 'FM999999990.00')),
        '/shops/dashboard?order=' || o.id::text, o.buyer_id);
    END IF;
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
REVOKE ALL ON FUNCTION public.shop_record_hand_refund(text, text, integer, boolean, text, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.shop_record_hand_refund(text, text, integer, boolean, text, uuid, text) TO service_role;

-- Restated from 20261019071055_shops_refunds_cancels_strikes.sql.
CREATE OR REPLACE FUNCTION public.shop_hand_refund_failed(p_stripe_refund_id text)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_order uuid;
  h public.shop_hand_refunds;
  r public.shop_refunds;
  v_why text := left('refund made in Stripe ' || p_stripe_refund_id || ' FAILED; the buyer is not repaid: decide by hand', 300);
BEGIN
  SELECT order_id INTO v_order FROM public.shop_hand_refunds WHERE stripe_refund_id = p_stripe_refund_id;
  IF NOT FOUND THEN
    RETURN 'not_shops';
  END IF;
  PERFORM 1 FROM public.shop_orders WHERE id = v_order FOR UPDATE;
  SELECT * INTO r FROM public.shop_refunds WHERE order_id = v_order FOR UPDATE;
  SELECT * INTO h FROM public.shop_hand_refunds WHERE stripe_refund_id = p_stripe_refund_id FOR UPDATE;
  IF h.failed_at IS NOT NULL THEN
    RETURN 'already';
  END IF;
  UPDATE public.shop_hand_refunds SET failed_at = now() WHERE stripe_refund_id = p_stripe_refund_id;
  -- NEW (SHO-301): the buyer did not get this money, so the shop does not owe its share of it.
  UPDATE public.declutter_seller_fee_debts
     SET waived_at = now(), waived_cents = remaining_cents, remaining_cents = 0, waive_note = 'The refund failed in Stripe'
   WHERE source_kind = 'shop_hand_refund' AND source_ref = md5(p_stripe_refund_id)::uuid AND waived_at IS NULL;
  -- Never reopened to a queue automatically (rule A): the order stays held; a person decides.
  PERFORM public.shop_hold_order_for_hand_refund(v_order, v_why);
  IF h.outcome = 'settled' AND r.id IS NOT NULL AND h.shop_refund_id = r.id AND r.status = 'succeeded'
     AND r.stripe_refund_id = p_stripe_refund_id THEN
    UPDATE public.shop_refunds
       SET status = 'held_for_review', stripe_refund_id = NULL, review_held_at = now(), review_reason = v_why,
           settled_by_hand_ref = NULL, settled_by_hand_cents = NULL, settled_by_hand_note = NULL, held_notified_at = NULL,
           executed_at = NULL
     WHERE id = r.id;
    UPDATE public.payout_settlements SET voided_at = now(), voided_reason = v_why
     WHERE row_kind = 'shop_refund' AND row_id = r.id AND stripe_ref = p_stripe_refund_id AND voided_at IS NULL;
    RETURN 'reopened_held';
  END IF;
  RETURN 'marked_failed';
END;
$fn$;
REVOKE ALL ON FUNCTION public.shop_hand_refund_failed(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.shop_hand_refund_failed(text) TO service_role;
