-- SHOPS HELPR DELIVERY: $5 A PACKAGE, AND THE HELPR KEEPS ALL OF IT (P1, database).
--
-- Owner decision (Lexi, Thu Dec 3 2026 ~1:38 PM, pop-up on the Shops Helpr delivery price; she said "$6 + $1.50 a
-- mile" costs more than shipping): "5 per package delivery". This is built in place of the spec's option A bands
-- ($8 / $12, +$1 an extra item); see "Shops shipping 1203/Shops shipping + social links - build spec.md", "### P1:".
--
-- What changes (Shops Helpr delivery only):
--   1. shop_orders.delivery_price_rule: 'v1_per_mile' on every row that exists when this runs (the default it is
--      added with), 'v2' on every row written after (the default it is left with). Old orders keep their rule.
--   2. shop_helpr_delivery_price_cents(p_miles, p_extra_items, p_shop_ships), IMMUTABLE, small packages:
--        up to 5 road miles: 500 flat for one package (one shop order to one door, any number of items;
--                            p_extra_items adds nothing);
--        past 5 miles:       NULL ('helpr_too_far') when the shop ships, and today's 600 + 150 x miles when it does
--                            not, so no buyer loses delivery. Shop shipping is not live (S1 adds the shop's switch),
--                            so today every caller passes p_shop_ships = false.
--        NULL miles:         NULL (no distance, no price; every caller refuses NULL miles first).
--      Large / XL keep today's rule (Shops price everything as small today). declutter_delivery_price_cents and
--      Declutter's screens are UNTOUCHED; Jobs fees are untouched.
--   3. The table CHECKs branch on the rule, so an old order never fails a later update:
--        shop_orders_fulfillment  'helpr_delivers': v1_per_mile = declutter_delivery_price_cents(miles, '{small}')
--                                 as before; v2 = shop_helpr_delivery_price_cents(miles, 0, false).
--        shop_orders_premium_rule v2 AND 'helpr_delivers': round((items + delivery) x 5%) + 70c (the same as a
--                                 shipped order, declutter_buyer_fee_cents_ship); every other order: round(items x 5%)
--                                 + 70c as before.
--   4. shop_helpr_delivery_quote (RESTATED, newest 20261106223244) prices by shop_helpr_delivery_price_cents: a quote
--      is always for a new (v2) order.
--   5. shop_set_order_helpr_delivery (RESTATED, newest 20261106194913) branches on the order's rule: v2 freezes the
--      new price and the v2 buyer fee (premium_cents and total_cents move together, and the answer carries
--      premium_cents so shop-checkout checks the right fee); v1_per_mile is exactly as before.
--   6. helpr_task_fee_cents_for(p_source_kind, p_source_ref, p_pay): 0 only for a 'shop_delivery' task whose order
--      is a v2 Helpr delivery (the Helpr keeps the whole price); every other task keeps helpr_task_fee_cents. A NULL
--      or unknown kind takes the fee (never gives money away by accident). Service role only.
--      Used in helpr_task_create (RESTATED, newest 20261017055505) and in both raise-pay sites of
--      declutter_delivery_raise_paid (RESTATED, newest CREATE 20261021185418 plus the one member-notice literal
--      20261027172503 rewrote with pg_get_functiondef; restated WITH that rewrite, so the notice does not go back).
--      A raise only ever exists for a Declutter task, so its fee is unchanged; the call just reads the right rule.
--   The payout keeps the Jobs round-down (helpr_payout_round_down_cents): $5 pays $5.00; a v2 fallback past 5 miles
--   with no fee (e.g. 7 mi = $16.50) pays $16.00.
--   7. A delivery nobody made gives back its whole share (review of P1, 12-03): shop_delivery_refund_cents(order) is
--      the delivery price on v1_per_mile (as before) and, on v2, the delivery price plus the 5% the buyer fee took on
--      it. shop_delivery_refund (unfilled 'no_helpr', and 'delivery_not_done' from the close trigger and from
--      shop_complete_handover 20261203155644) writes it; shop_delivery_reserved_cents reserves it (refunded, or the
--      Helpr picked the order up and earned the trip), so shop_refund_amounts never gives it back twice; and
--      shops_order_cancel_quote quotes it on a late cancel. Restated from 20261106194913 (prod md5 matched). No tax
--      share: shop-checkout bills the fee share as its own NONTAXABLE line, out of Stripe Tax, like the delivery, so a
--      delivery refund (delivery + share) is untaxed money and rightly reverses no tax (chargeRefunded.ts taxRefunds).
--      The notices that name "the $X you paid for delivery" say the refund row's amount (20261203230657), and that
--      migration also leaves the share out of shop_refund_amounts' taxed base.
--
-- DEPLOY ORDER: this depends on the shop-checkout change in the same commit being live FIRST. db-deploy runs before
-- functions-deploy, and the OLD shop-checkout compares the order's fee with the fee frozen before the Helpr setter ran:
-- on a v2 Helpr order (whose fee this setter moves) it closes the checkout with "try again" (500, no money moves).
-- The NEW shop-checkout works on the old SQL (no premium_cents answered: the frozen fee stands). Dispatch
-- functions-deploy for shop-checkout before this migration lands, or accept the gap while Shops is testers-only.
--
-- Bodies restated: each verified the same as prod's pg_get_functiondef (read-only md5 of prosrc, whitespace removed,
-- 2026-12-03) before the lines marked NEW were added. No migration after 20261202015407 (prod's newest) touches them.
-- MONEY: yes (lh-money-escrow). AUTHZ: two service-only readers (helpr_task_fee_cents_for, shop_delivery_refund_cents),
-- one pure price function granted like declutter_delivery_price_cents, one new column (SELECT to authenticated, like
-- the other shop_orders columns); every restated function keeps the grants its newest CREATE left.
-- REPLAY-SAFE: ADD COLUMN IF NOT EXISTS (so a replay never resets old rows), SET DEFAULT, DROP CONSTRAINT IF EXISTS
-- then ADD, CREATE OR REPLACE; grants by role name.
-- PGlite proofs: src/test/pglite/shopsHelprDelivery5Flat.pglite.mjs (3x; NEW_MIGRATION=skip red) and the money flow
-- in src/test/pglite/shopsHelprDelivery.pglite.mjs (part 9 on: this migration applied 3x over the 11-06 one; capture,
-- task, unfilled refund, late cancel, cancel quote, refund amounts, Helpr payout on v2; v1 rows through their updates).

-- 1. The rule each order was priced under.
ALTER TABLE public.shop_orders ADD COLUMN IF NOT EXISTS delivery_price_rule text NOT NULL DEFAULT 'v1_per_mile';
ALTER TABLE public.shop_orders ALTER COLUMN delivery_price_rule SET DEFAULT 'v2';
GRANT SELECT (delivery_price_rule) ON TABLE public.shop_orders TO authenticated;

-- 2. The price.
CREATE OR REPLACE FUNCTION public.shop_helpr_delivery_price_cents(p_miles integer, p_extra_items integer, p_shop_ships boolean)
RETURNS integer
LANGUAGE sql
IMMUTABLE
SET search_path TO 'public', 'pg_temp'
AS $fn$
  -- One package (one shop order to one door): p_extra_items adds nothing (owner 12-03, "5 per package delivery").
  SELECT CASE WHEN p_miles IS NULL THEN NULL
              WHEN greatest(p_miles, 1) <= 5 THEN 500
              WHEN COALESCE(p_shop_ships, false) THEN NULL
              ELSE 600 + 150 * greatest(p_miles, 1) END;
$fn$;
REVOKE ALL ON FUNCTION public.shop_helpr_delivery_price_cents(integer, integer, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shop_helpr_delivery_price_cents(integer, integer, boolean) TO authenticated, service_role;

-- 3. The CHECKs read the order's own rule.
DO $do$
BEGIN
  ALTER TABLE public.shop_orders DROP CONSTRAINT IF EXISTS shop_orders_delivery_price_rule;
  ALTER TABLE public.shop_orders ADD CONSTRAINT shop_orders_delivery_price_rule
    CHECK (delivery_price_rule IN ('v1_per_mile', 'v2'));
  ALTER TABLE public.shop_orders DROP CONSTRAINT IF EXISTS shop_orders_fulfillment;
  ALTER TABLE public.shop_orders ADD CONSTRAINT shop_orders_fulfillment
    CHECK ((fulfillment = 'pickup' AND delivery_cents = 0 AND delivery_miles IS NULL)
        OR (fulfillment = 'shop_delivers' AND delivery_miles BETWEEN 1 AND 50 AND delivery_cents % 100 = 0
            AND (delivery_cents = 0 OR delivery_cents BETWEEN 500 AND 15000))
        OR (fulfillment = 'helpr_delivers' AND delivery_miles BETWEEN 1 AND 50
            AND ((delivery_price_rule = 'v1_per_mile'
                  AND delivery_cents = public.declutter_delivery_price_cents(delivery_miles::integer, ARRAY['small']))
              OR (delivery_price_rule = 'v2'
                  AND delivery_cents = COALESCE(public.shop_helpr_delivery_price_cents(delivery_miles::integer, 0, false), -1)))));
  ALTER TABLE public.shop_orders DROP CONSTRAINT IF EXISTS shop_orders_premium_rule;
  ALTER TABLE public.shop_orders ADD CONSTRAINT shop_orders_premium_rule
    CHECK (premium_cents = CASE WHEN delivery_price_rule = 'v2' AND fulfillment = 'helpr_delivers'
                                THEN round((items_cents + delivery_cents) * 0.05)::integer + 70
                                ELSE round(items_cents * 0.05)::integer + 70 END);
END
$do$;

-- 6. Who pays the Helpr fee.
CREATE OR REPLACE FUNCTION public.helpr_task_fee_cents_for(p_source_kind text, p_source_ref uuid, p_pay integer)
RETURNS integer
LANGUAGE sql
STABLE
SET search_path TO 'public', 'pg_temp'
AS $fn$
  SELECT CASE WHEN p_source_kind = 'shop_delivery'
                   AND EXISTS (SELECT 1 FROM public.shop_orders o
                                WHERE o.id = p_source_ref AND o.fulfillment = 'helpr_delivers'
                                  AND o.delivery_price_rule = 'v2')
              THEN 0
              ELSE public.helpr_task_fee_cents(p_pay) END;
$fn$;
REVOKE ALL ON FUNCTION public.helpr_task_fee_cents_for(text, uuid, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.helpr_task_fee_cents_for(text, uuid, integer) TO service_role;

-- 4. The quote (RESTATED from 20261106223244).
CREATE OR REPLACE FUNCTION public.shop_helpr_delivery_quote(p_shop_id uuid, p_lat numeric, p_lng numeric)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  s public.shops;
  a public.shop_pickup_addresses;
  v_miles integer;
  v_route jsonb := NULL;
  -- NEW (owner 12-03): the price, by shop_helpr_delivery_price_cents.
  v_cents integer;
BEGIN
  SELECT * INTO s FROM public.shops WHERE id = p_shop_id;
  SELECT * INTO a FROM public.shop_pickup_addresses WHERE shop_id = p_shop_id;
  IF s.id IS NULL OR NOT s.helpr_delivery OR a.lat IS NULL THEN
    RAISE EXCEPTION 'shop_no_helpr_delivery' USING ERRCODE = '55000',
      HINT = 'This shop does not offer Helpr delivery. Choose pickup.';
  END IF;
  IF p_lat IS NULL OR p_lng IS NULL OR p_lat NOT BETWEEN 28 AND 34 OR p_lng NOT BETWEEN -95 AND -88 THEN
    RAISE EXCEPTION 'delivery_outside_louisiana' USING ERRCODE = '22023', HINT = 'Shops deliver in Louisiana only.';
  END IF;
  -- The same measure shop_set_order_helpr_delivery freezes.
  v_miles := greatest(1, public.declutter_road_miles(a.lat, a.lng, p_lat, p_lng));
  IF v_miles IS NULL OR v_miles > 50 THEN
    RAISE EXCEPTION 'delivery_too_far' USING ERRCODE = '22023',
      HINT = 'A Helpr delivers within 50 miles of the shop. Choose pickup.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.declutter_route_miles r
                  WHERE r.o_lat = a.lat AND r.o_lng = a.lng AND r.d_lat = p_lat AND r.d_lng = p_lng
                    AND r.routed_at > now() - interval '180 days')
     AND NOT EXISTS (SELECT 1 FROM public.declutter_route_health h WHERE h.miss_until > now()) THEN
    v_route := jsonb_build_object('o_lat', a.lat, 'o_lng', a.lng, 'd_lat', p_lat, 'd_lng', p_lng);
  END IF;
  -- NEW (owner 12-03): $5 a package up to 5 road miles; past that today's per-mile price, because no shop ships yet
  -- (S1 adds the shop's ship switch; until then p_shop_ships is false). Once one ships, past 5 miles has no Helpr
  -- price: refused as helpr_too_far, but only once the miles are routed (or routing is paused), so an estimate that
  -- runs long never refuses a drop-off Apple would route inside 5 miles; until then the answer names the pair to route.
  v_cents := public.shop_helpr_delivery_price_cents(v_miles, 0, false);
  IF v_cents IS NULL AND v_route IS NULL THEN
    RAISE EXCEPTION 'helpr_too_far' USING ERRCODE = '22023',
      HINT = 'Too far for a Helpr to bring. Choose shipping instead.';
  END IF;
  RETURN jsonb_build_object('delivery_miles', v_miles,
                            'delivery_cents', v_cents,
                            'route', v_route);
END;
$fn$;
REVOKE ALL ON FUNCTION public.shop_helpr_delivery_quote(uuid, numeric, numeric) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.shop_helpr_delivery_quote(uuid, numeric, numeric) TO service_role;

-- 5. The order's freeze (RESTATED from 20261106194913).
CREATE OR REPLACE FUNCTION public.shop_set_order_helpr_delivery(p_order_id uuid, p_buyer uuid, p_line1 text, p_line2 text,
  p_city text, p_postal_code text, p_lat numeric, p_lng numeric)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  o public.shop_orders;
  s public.shops;
  a public.shop_pickup_addresses;
  v_miles integer;
  v_cents integer;
  -- NEW (owner 12-03): the buyer fee this order freezes (v2 takes 5% of the delivery too).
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
  SELECT * INTO a FROM public.shop_pickup_addresses WHERE shop_id = o.shop_id;
  IF s.id IS NULL OR NOT s.helpr_delivery OR a.lat IS NULL THEN
    RAISE EXCEPTION 'shop_no_helpr_delivery' USING ERRCODE = '55000',
      HINT = 'This shop does not offer Helpr delivery. Choose pickup.';
  END IF;
  IF p_postal_code IS NULL OR p_postal_code !~ '^(70[013-8]|71[0-4])[0-9]{2}$'
     OR p_lat IS NULL OR p_lng IS NULL OR p_lat NOT BETWEEN 28 AND 34 OR p_lng NOT BETWEEN -95 AND -88 THEN
    RAISE EXCEPTION 'delivery_outside_louisiana' USING ERRCODE = '22023', HINT = 'Shops deliver in Louisiana only.';
  END IF;
  -- The Helpr's real trip: the shop's pickup point to the drop-off (the point is never shown to anyone).
  v_miles := greatest(1, public.declutter_road_miles(a.lat, a.lng, p_lat, p_lng));
  IF v_miles IS NULL OR v_miles > 50 THEN
    RAISE EXCEPTION 'delivery_too_far' USING ERRCODE = '22023',
      HINT = 'A Helpr delivers within 50 miles of the shop. Choose pickup.';
  END IF;
  -- NEW (owner 12-03): priced by the order's own rule. v2 (every order written after 20261203192728): $5 a package
  -- up to 5 road miles, past that today's per-mile price while no shop ships (S1 passes the shop's switch), and the
  -- buyer fee on items + delivery, the same as shipping. v1_per_mile (older orders): exactly as before.
  IF o.delivery_price_rule = 'v2' THEN
    v_cents := public.shop_helpr_delivery_price_cents(v_miles, 0, false);
    IF v_cents IS NULL THEN
      RAISE EXCEPTION 'helpr_too_far' USING ERRCODE = '22023',
        HINT = 'Too far for a Helpr to bring. Choose shipping instead.';
    END IF;
    v_premium := round((o.items_cents + v_cents) * 0.05)::integer + 70;
  ELSE
    v_cents := public.declutter_delivery_price_cents(v_miles, ARRAY['small']);
    v_premium := o.premium_cents;
  END IF;
  INSERT INTO public.shop_order_delivery_addresses (order_id, buyer_id, line1, line2, city, postal_code, lat, lng, is_seed)
  VALUES (o.id, o.buyer_id, btrim(p_line1), NULLIF(btrim(COALESCE(p_line2, '')), ''), btrim(p_city), p_postal_code,
          p_lat, p_lng, o.is_seed);
  UPDATE public.shop_orders
     SET fulfillment = 'helpr_delivers', delivery_cents = v_cents, delivery_miles = v_miles,
         -- NEW (owner 12-03): the fee and the total move together (shop_orders_total).
         premium_cents = v_premium,
         total_cents = total_cents + v_cents + (v_premium - o.premium_cents)
   WHERE id = o.id;
  RETURN jsonb_build_object('order_id', o.id, 'delivery_cents', v_cents, 'delivery_miles', v_miles,
                            'premium_cents', v_premium,
                            'total_cents', o.total_cents + v_cents + (v_premium - o.premium_cents));
END;
$fn$;
REVOKE ALL ON FUNCTION public.shop_set_order_helpr_delivery(uuid, uuid, text, text, text, text, numeric, numeric) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.shop_set_order_helpr_delivery(uuid, uuid, text, text, text, text, numeric, numeric) TO service_role;

-- 6a. The task (RESTATED from 20261017055505).
CREATE OR REPLACE FUNCTION public.helpr_task_create(p_kind text, p_source uuid, p_size text, p_title text,
  p_pickup_area text, p_pickup_address text, p_pickup_lat numeric, p_pickup_lng numeric,
  p_dropoff_area text, p_dropoff_address text, p_dropoff_lat numeric, p_dropoff_lng numeric,
  p_trip_miles integer, p_pay_cents integer, p_customer uuid, p_pickup_contact uuid,
  p_open_until timestamptz, p_latest_pickup timestamptz, p_is_seed boolean)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_id uuid;
BEGIN
  INSERT INTO public.helpr_tasks (source_kind, source_id, size, title, pickup_area, pickup_address, pickup_lat, pickup_lng,
    dropoff_area, dropoff_address, dropoff_lat, dropoff_lng, trip_miles, pay_cents, fee_cents, customer_id,
    pickup_contact_id, open_until, latest_pickup_at, dropoff_code, is_seed)
  VALUES (p_kind, p_source, p_size, left(p_title, 300), p_pickup_area, p_pickup_address, p_pickup_lat, p_pickup_lng,
    p_dropoff_area, p_dropoff_address, p_dropoff_lat, p_dropoff_lng, greatest(COALESCE(p_trip_miles, 1), 1), p_pay_cents,
    -- NEW (owner 12-03): no Helpr fee on a v2 shop delivery; every other task as before.
    public.helpr_task_fee_cents_for(p_kind, p_source, p_pay_cents), p_customer, p_pickup_contact, p_open_until, p_latest_pickup,
    public.declutter_new_handover_code(), COALESCE(p_is_seed, false))
  ON CONFLICT (source_kind, source_id) DO NOTHING
  RETURNING id INTO v_id;
  IF v_id IS NULL THEN
    SELECT id INTO v_id FROM public.helpr_tasks WHERE source_kind = p_kind AND source_id = p_source;
    RETURN v_id;
  END IF;
  PERFORM public.helpr_task_log(v_id, 'created', NULL, NULL);
  RETURN v_id;
END;
$fn$;
REVOKE ALL ON FUNCTION public.helpr_task_create(text, uuid, text, text, text, text, numeric, numeric, text, text, numeric, numeric,
  integer, integer, uuid, uuid, timestamptz, timestamptz, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.helpr_task_create(text, uuid, text, text, text, text, numeric, numeric, text, text, numeric, numeric,
  integer, integer, uuid, uuid, timestamptz, timestamptz, boolean) TO service_role;

-- 6b. A paid raise (RESTATED from 20261021185418, with 20261027172503's notice literal).
CREATE OR REPLACE FUNCTION public.declutter_delivery_raise_paid(p_raise_id uuid, p_order_id uuid, p_session_id text,
  p_payment_intent_id text, p_amount_cents integer, p_livemode boolean)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  r public.declutter_delivery_raises;
  o public.declutter_orders;
  t public.helpr_tasks;
  v_reason text;
BEGIN
  IF p_payment_intent_id IS NULL OR p_payment_intent_id !~ '^pi_' OR p_amount_cents IS NULL OR p_amount_cents <= 0 THEN
    RAISE EXCEPTION 'invalid_payment' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO r FROM public.declutter_delivery_raises WHERE id = p_raise_id;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('result', 'unknown');
  END IF;
  IF r.order_id IS DISTINCT FROM p_order_id THEN
    RETURN jsonb_build_object('result', 'order_mismatch', 'raise_id', r.id);
  END IF;
  -- The order lock, then the task lock (helpr_task_lock), then the row.
  t := public.helpr_task_lock(r.task_id);
  SELECT * INTO r FROM public.declutter_delivery_raises WHERE id = p_raise_id FOR UPDATE;
  IF r.stripe_payment_intent_id IS NOT NULL THEN
    RETURN jsonb_build_object('result', CASE WHEN r.stripe_payment_intent_id = p_payment_intent_id THEN 'already' ELSE 'other_payment' END,
      'status', r.status, 'raise_id', r.id);
  END IF;
  IF r.stripe_checkout_session_id IS DISTINCT FROM p_session_id THEN
    RETURN jsonb_build_object('result', 'session_mismatch', 'raise_id', r.id);
  END IF;
  SELECT * INTO o FROM public.declutter_orders WHERE id = r.order_id;
  v_reason := CASE
    WHEN p_amount_cents <> r.total_cents THEN 'amount_mismatch'
    WHEN r.status = 'superseded' THEN 'page_replaced'
    WHEN NOT public.declutter_delivery_raise_open(o, t, 0) THEN 'not_waiting'
    WHEN t.raised_cents + r.raise_cents > 15000 THEN 'raise_limit'
  END;
  IF v_reason IS NULL THEN
    UPDATE public.helpr_tasks
       SET pay_cents = pay_cents + r.raise_cents,
           -- The Helpr gets the whole raise (owner 2026-10-22): the fee is on the ORIGINAL pay only
           -- (the SET reads the row before this UPDATE: pay_cents - raised_cents is the original pay).
           -- NEW (owner 12-03): the task's own fee rule (a raise is only ever on a Declutter task: unchanged).
           fee_cents = public.helpr_task_fee_cents_for(source_kind, source_id, pay_cents - raised_cents),
           raised_cents = raised_cents + r.raise_cents,
           updated_at = now()
     WHERE id = t.id AND status = 'open';
    IF NOT FOUND THEN
      -- Checked open under the lock just above: a miss is a bug, never a silent no-op.
      RAISE EXCEPTION 'task_not_active' USING ERRCODE = '55000';
    END IF;
    UPDATE public.declutter_delivery_raises
       SET status = 'applied', stripe_payment_intent_id = p_payment_intent_id, paid_cents = p_amount_cents, paid_at = now(),
           livemode = p_livemode, applied_at = now(), updated_at = now()
     WHERE id = r.id;
    PERFORM public.declutter_notify(o.buyer_id, 'payment', 'Delivery pay raised',
      format('Helprs now see $%s more for your delivery. If nobody takes it by %s, the raise comes back with what you paid for delivery.',
             to_char(r.raise_cents / 100.0, 'FM999990.00'),
             to_char(t.open_until AT TIME ZONE 'America/Chicago', 'Dy Mon FMDD at FMHH12:MI AM')),
      '/declutter?view=cart', NULL);
    RETURN jsonb_build_object('result', 'applied', 'raise_id', r.id, 'task_id', t.id,
      'pay_cents', t.pay_cents + r.raise_cents, 'fee_cents', public.helpr_task_fee_cents_for(t.source_kind, t.source_id, t.pay_cents - t.raised_cents));
  END IF;
  UPDATE public.declutter_delivery_raises
     SET status = 'refunding', stripe_payment_intent_id = p_payment_intent_id, paid_cents = p_amount_cents, paid_at = now(),
         livemode = p_livemode, refund_reason = v_reason, refund_cents = p_amount_cents, refund_next_attempt_at = now(),
         updated_at = now()
   WHERE id = r.id;
  PERFORM public.declutter_notify(o.buyer_id, 'payment', 'Your raise is coming back',
    format('The delivery was no longer waiting for a Helpr, so the $%s you paid to raise the pay is coming back to your card.',
           to_char(p_amount_cents / 100.0, 'FM999990.00')),
    '/declutter?view=cart', NULL);
  RETURN jsonb_build_object('result', 'refund', 'raise_id', r.id, 'reason', v_reason, 'refund_cents', p_amount_cents);
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_delivery_raise_paid(uuid, uuid, text, text, integer, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.declutter_delivery_raise_paid(uuid, uuid, text, text, integer, boolean) TO service_role;

-- 7. The delivery's whole share of the charge (review of P1, 12-03): what goes back when no Helpr makes the trip, and
--    what stays out of any later refund once it went back or once the Helpr picked the order up. v1_per_mile: the
--    delivery price, exactly as before. v2: the delivery price plus the 5% the buyer fee took on it
--    (premium - (round(items x 5%) + 70c)), so a buyer whose delivery never happened pays no fee on it. No sales tax
--    share: shop-checkout bills that fee share as its own NONTAXABLE line, out of the Stripe Tax calculation, so the
--    refund is untaxed money only and a delivery refund (metadata.shop_delivery_refund_id) rightly reverses no tax
--    (chargeRefunded.ts taxRefunds, _jobTaxCommit.ts); the order's own refund still gives every cent of tax back
--    (shop_refund_amounts reads paid - reserved, tax included).
CREATE OR REPLACE FUNCTION public.shop_delivery_refund_cents(o public.shop_orders)
RETURNS integer
LANGUAGE sql
IMMUTABLE
SET search_path TO 'public', 'pg_temp'
AS $fn$
  SELECT CASE WHEN o.fulfillment IS DISTINCT FROM 'helpr_delivers' OR COALESCE(o.delivery_cents, 0) <= 0 THEN 0
              WHEN o.delivery_price_rule = 'v2'
              THEN o.delivery_cents + greatest(0, o.premium_cents - (round(o.items_cents * 0.05)::integer + 70))
              ELSE o.delivery_cents END;
$fn$;
REVOKE ALL ON FUNCTION public.shop_delivery_refund_cents(public.shop_orders) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.shop_delivery_refund_cents(public.shop_orders) TO service_role;

-- 7a. RESTATED from 20261106194913 (prod md5 of prosrc matched, 2026-12-03): the reserved part is the delivery's
--     whole share (7), so shop_refund_amounts and shops_order_cancel_quote never give a v2 fee share back twice.
CREATE OR REPLACE FUNCTION public.shop_delivery_reserved_cents(p_order_id uuid)
RETURNS integer
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
  SELECT CASE
    WHEN o.fulfillment IS DISTINCT FROM 'helpr_delivers' OR o.delivery_cents <= 0 THEN 0
    -- NEW (12-03): the delivery's whole share (v1_per_mile: the delivery price, as before).
    WHEN EXISTS (SELECT 1 FROM public.shop_delivery_refunds d WHERE d.order_id = o.id) THEN public.shop_delivery_refund_cents(o)
    WHEN EXISTS (SELECT 1 FROM public.helpr_tasks t
                  WHERE t.source_kind = 'shop_delivery' AND t.source_id = o.id
                    AND t.status IN ('picked_up', 'delivered', 'confirmed')) THEN public.shop_delivery_refund_cents(o)
    ELSE 0 END
    FROM public.shop_orders o WHERE o.id = p_order_id;
$fn$;
REVOKE ALL ON FUNCTION public.shop_delivery_reserved_cents(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.shop_delivery_reserved_cents(uuid) TO service_role;

-- 7b. RESTATED from 20261106194913 (prod md5 matched): the refund row carries the delivery's whole share (7).
CREATE OR REPLACE FUNCTION public.shop_delivery_refund(p_order_id uuid, p_reason text)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  o public.shop_orders;
  v_id uuid;
BEGIN
  SELECT * INTO o FROM public.shop_orders WHERE id = p_order_id;
  IF NOT FOUND OR o.fulfillment <> 'helpr_delivers' OR o.delivery_cents <= 0
     OR o.captured_at IS NULL OR o.stripe_payment_intent_id IS NULL THEN
    RAISE EXCEPTION 'no_delivery_fee' USING ERRCODE = '55000';
  END IF;
  SELECT id INTO v_id FROM public.shop_delivery_refunds WHERE order_id = o.id;
  IF v_id IS NOT NULL THEN
    RETURN v_id;
  END IF;
  IF public.shop_delivery_reserved_cents(o.id) > 0 THEN
    RAISE EXCEPTION 'delivery_made' USING ERRCODE = '55000';
  END IF;
  INSERT INTO public.shop_delivery_refunds (order_id, stripe_payment_intent_id, reason, refund_cents)
  -- NEW (12-03): the delivery's whole share (v1_per_mile: o.delivery_cents, as before).
  VALUES (o.id, o.stripe_payment_intent_id, p_reason, public.shop_delivery_refund_cents(o))
  ON CONFLICT (order_id) DO NOTHING
  RETURNING id INTO v_id;
  IF v_id IS NULL THEN
    SELECT id INTO v_id FROM public.shop_delivery_refunds WHERE order_id = o.id;
  END IF;
  RETURN v_id;
END;
$fn$;
REVOKE ALL ON FUNCTION public.shop_delivery_refund(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.shop_delivery_refund(uuid, text) TO service_role;

-- 7c. RESTATED from 20261106194913 (prod md5 matched): a late cancel quotes what shop_delivery_refund will write.
CREATE OR REPLACE FUNCTION public.shops_order_cancel_quote(p_order_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  o public.shop_orders;
  v_until timestamptz;
  v_free boolean;
  a record;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO o FROM public.shop_orders WHERE id = p_order_id;
  IF NOT FOUND OR o.buyer_id IS DISTINCT FROM v_uid THEN
    RAISE EXCEPTION 'order_not_found' USING ERRCODE = 'PT404';
  END IF;
  IF o.status <> 'accepted' OR o.captured_at IS NULL
     OR EXISTS (SELECT 1 FROM public.shop_handovers h WHERE h.order_id = o.id AND h.problem_at IS NOT NULL) THEN
    RETURN jsonb_build_object('can_cancel', false);
  END IF;
  v_until := public.shop_order_free_cancel_until(o.id);
  v_free := v_until IS NOT NULL AND now() < v_until;
  -- The free cancel's figures are exactly what shop_write_refund will write.
  SELECT * INTO a FROM public.shop_refund_amounts(o.id, 'buyer_cancelled');
  RETURN jsonb_build_object('can_cancel', true, 'free', v_free,
    'free_until', CASE WHEN v_until IS NULL OR NOT isfinite(v_until) THEN NULL ELSE v_until END,
    'paid_cents', o.total_cents,
    -- Helpr delivery (20261106194913): a late cancel gives back the delivery no Helpr picked up yet.
    -- NEW (12-03): its whole share, as shop_delivery_refund writes it (v1_per_mile: the delivery price, as before).
    'refund_cents', CASE WHEN v_free THEN a.refund_cents
                         WHEN o.fulfillment = 'helpr_delivers' AND public.shop_delivery_reserved_cents(o.id) = 0
                         THEN public.shop_delivery_refund_cents(o) ELSE 0 END,
    'kept_cents', CASE WHEN v_free THEN a.kept_cents + a.tax_kept_cents
                       WHEN o.fulfillment = 'helpr_delivers' AND public.shop_delivery_reserved_cents(o.id) = 0
                       THEN o.total_cents - public.shop_delivery_refund_cents(o) ELSE o.total_cents END);
END;
$fn$;
REVOKE ALL ON FUNCTION public.shops_order_cancel_quote(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_order_cancel_quote(uuid) TO authenticated, service_role;
