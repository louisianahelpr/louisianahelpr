-- SHO-201 (owner 2026-12-22, docs/OWNER-DECISIONS.md "SHOPS MONEY": "the 5% is on items plus the shop's delivery
-- fee"). When the shop itself delivers, the buyer's fee is 5% of the items AND the delivery, plus 70 cents, as Terms
-- section 13b says. A Helpr delivery and pickup are unchanged. The rule accepts the older items-only fee too, so an
-- order asked before this landed can still be held, handed over or refunded.
-- Proof: src/test/pglite/shopsMoneyRules.pglite.mjs

ALTER TABLE public.shop_orders DROP CONSTRAINT IF EXISTS shop_orders_premium_rule;
ALTER TABLE public.shop_orders ADD CONSTRAINT shop_orders_premium_rule CHECK (
  premium_cents = round(items_cents * 0.05)::integer + 70
  OR (fulfillment = 'shop_delivers' AND premium_cents = round((items_cents + delivery_cents) * 0.05)::integer + 70));

-- Restated from 20261106180902_shops_delivery.sql.
CREATE OR REPLACE FUNCTION public.shop_set_order_delivery(p_order_id uuid, p_buyer uuid, p_line1 text, p_line2 text,
  p_city text, p_postal_code text, p_lat numeric, p_lng numeric)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  o public.shop_orders;
  s public.shops;
  v_miles integer;
  v_premium integer;
BEGIN
  SELECT * INTO o FROM public.shop_orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND OR p_buyer IS NULL OR o.buyer_id IS DISTINCT FROM p_buyer THEN
    RAISE EXCEPTION 'order_not_found' USING ERRCODE = 'PT404';
  END IF;
  IF o.status <> 'awaiting_hold' OR o.stripe_checkout_session_id IS NOT NULL OR o.fulfillment <> 'pickup' THEN
    RAISE EXCEPTION 'delivery_frozen' USING ERRCODE = '55000';
  END IF;
  SELECT * INTO s FROM public.shops WHERE id = o.shop_id;
  IF NOT FOUND OR NOT s.delivers THEN
    RAISE EXCEPTION 'shop_does_not_deliver' USING ERRCODE = '55000', HINT = 'This shop does not deliver. Choose pickup.';
  END IF;
  IF p_postal_code IS NULL OR p_postal_code !~ '^(70[013-8]|71[0-4])[0-9]{2}$' THEN
    RAISE EXCEPTION 'delivery_outside_louisiana' USING ERRCODE = '22023', HINT = 'Shops deliver in Louisiana only.';
  END IF;
  IF p_lat IS NULL OR p_lng IS NULL OR p_lat NOT BETWEEN 28 AND 34 OR p_lng NOT BETWEEN -95 AND -88 THEN
    RAISE EXCEPTION 'delivery_outside_louisiana' USING ERRCODE = '22023', HINT = 'Shops deliver in Louisiana only.';
  END IF;
  -- From the shop's public pin (2 decimals for a home maker): never its exact pickup address.
  v_miles := public.declutter_road_miles(s.pin_lat, s.pin_lng, p_lat, p_lng);
  IF v_miles IS NULL OR v_miles > s.delivery_radius_miles THEN
    RAISE EXCEPTION 'delivery_too_far' USING ERRCODE = '22023',
      HINT = format('This shop delivers within %s miles. Choose pickup.', s.delivery_radius_miles);
  END IF;
  INSERT INTO public.shop_order_delivery_addresses (order_id, buyer_id, line1, line2, city, postal_code, lat, lng, is_seed)
  VALUES (o.id, o.buyer_id, btrim(p_line1), NULLIF(btrim(COALESCE(p_line2, '')), ''), btrim(p_city), p_postal_code,
          p_lat, p_lng, o.is_seed);
  -- SHO-201: the 5% covers the shop's own delivery fee too.
  v_premium := round((o.items_cents + s.delivery_fee_cents) * 0.05)::integer + 70;
  UPDATE public.shop_orders
     SET fulfillment = 'shop_delivers', delivery_cents = s.delivery_fee_cents, delivery_miles = v_miles,
         premium_cents = v_premium,
         total_cents = total_cents + s.delivery_fee_cents + v_premium - premium_cents
   WHERE id = o.id;
  RETURN jsonb_build_object('order_id', o.id, 'delivery_cents', s.delivery_fee_cents, 'delivery_miles', v_miles,
                            'premium_cents', v_premium,
                            'total_cents', o.total_cents + s.delivery_fee_cents + v_premium - o.premium_cents);
END;
$fn$;
REVOKE ALL ON FUNCTION public.shop_set_order_delivery(uuid, uuid, text, text, text, text, numeric, numeric) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.shop_set_order_delivery(uuid, uuid, text, text, text, text, numeric, numeric) TO service_role;

-- Restated from 20261221210907_shops_refund_gift_share.sql.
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
           CASE WHEN p.paid - p.tax - p.delivery - p.delivery_fee > 0 THEN p.paid - p.tax - p.delivery - p.delivery_fee END AS taxed_base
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
                   -- SHO-201: the buyer fee's share on the shop's own delivery is not taxed, as the delivery is not. A
                   -- deposit alone holds the rounded-up half of it, like every other part.
                   CASE WHEN so.fulfillment <> 'shop_delivers' THEN 0
                        WHEN public.shop_order_balance_open(so) THEN x.fee_on_delivery - x.fee_on_delivery / 2
                        ELSE x.fee_on_delivery END AS delivery_fee,
                   COALESCE(so.gift_cents, 0) AS gift
              FROM public.shop_orders so
              CROSS JOIN LATERAL (SELECT greatest(so.premium_cents - (round(so.items_cents * 0.05)::integer + 70), 0) AS fee_on_delivery) x
             WHERE so.id = p_order_id) z) p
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
REVOKE ALL ON FUNCTION public.shop_refund_amounts(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.shop_refund_amounts(uuid, text) TO service_role;
