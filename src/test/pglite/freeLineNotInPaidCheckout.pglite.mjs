#!/usr/bin/env node
/**
 * PGlite proof for *_ftu1761_paid_checkout_leaves_free_claims_out.sql (FTU-1761 follow-up): declutter_start_checkout takes
 * a seller's priced lines only when one is waiting. A free claim ($0, not a trade) of the same seller is its own free
 * checkout (declutter_checkout_free), never put in the paid order. Trades stay in (F350). Only free lines: free_order.
 *
 *   node src/test/pglite/freeLineNotInPaidCheckout.pglite.mjs                       # ALL PASS (both migrations 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/freeLineNotInPaidCheckout.pglite.mjs    # RED: the newest definition (20261203181503)
 *
 * World: the world of fixQueueQ105Review.pglite.mjs (same stubs, said there), with declutter_start_checkout as 20261203181503
 * left it (read from the migration, never retyped); this migration then runs verbatim 3x.
 */
import os from "node:os";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG_DIR = fileURLToPath(new URL("../../../supabase/migrations/", import.meta.url));
const find = (suffix) => {
  const f = readdirSync(MIG_DIR).find((x) => x.endsWith(suffix));
  if (!f) throw new Error(`${suffix} not found`);
  return f;
};
const FIX = find("_ftu1761_paid_checkout_leaves_free_claims_out.sql");
const FIX2 = find("_ftu1761_free_card_checkout_and_pricing.sql");
/** The LAST definition of `head` in `file`, any dollar-quote tag. */
function fnFrom(file, head) {
  const t = readFileSync(MIG_DIR + file, "utf8");
  const s = t.lastIndexOf(head);
  if (s < 0) throw new Error(`${head} not in ${file}`);
  const tag = t.slice(s).match(/\nAS (\$[a-z_]*\$)/)[1];
  const open = t.indexOf(`\nAS ${tag}`, s);
  return t.slice(s, t.indexOf(`${tag};`, open + tag.length + 4) + tag.length + 1);
}
const fnText = {
  buyerFee: fnFrom("20261015023613_declutter_buyer_fee_f1.sql", "CREATE OR REPLACE FUNCTION public.declutter_buyer_fee_cents("),
  holdLength: fnFrom("20261101030040_declutter_buy_now_30_minutes.sql", "CREATE OR REPLACE FUNCTION public.declutter_hold_length("),
  prevFree: fnFrom("20261120184430_declutter_no_id_no_setup_fee.sql", "CREATE OR REPLACE FUNCTION public.declutter_checkout_free("),
  prevQuote: fnFrom("20261103072510_declutter_checkout_reach_not_found_is_404.sql", "CREATE OR REPLACE FUNCTION public.declutter_delivery_quote("),
  prevOffer: fnFrom("20261103173728_q2390_haul_price_withdraw_guarantee_raise_refund_admin_delivery_cart_shops_rent_not_found_is_404.sql", "CREATE OR REPLACE FUNCTION public.declutter_seller_delivery_offer("),
  prevStart: fnFrom("20261203181503_declutter_pay_window_and_buyer_price_notices.sql", "CREATE OR REPLACE FUNCTION public.declutter_start_checkout("),
};

let failures = 0;
const check = (ok, name) => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}`); if (!ok) failures++; };
const U = (n) => `11111111-0000-0000-0000-0000000000${String(n).padStart(2, "0")}`;
const I = (n) => `22222222-0000-0000-0000-0000000000${String(n).padStart(2, "0")}`;
const O = (n) => `33333333-0000-0000-0000-0000000000${String(n).padStart(2, "0")}`;
const L = (n) => `44444444-0000-0000-0000-0000000000${String(n).padStart(2, "0")}`;
const SAM = U(1), ANN = U(2), CAL = U(3), EVE = U(4), GUS = U(5), SAL = U(6);

const db = await PGlite.create();
await db.exec(`
  CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
  CREATE SCHEMA auth;
  CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS
    $f$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $f$;
  CREATE TABLE public.profiles (user_id uuid PRIMARY KEY, full_name text, ban_status text, auto_suspended_until timestamptz,
    is_seed boolean NOT NULL DEFAULT false);
  CREATE TABLE public.user_blocks (blocker_id uuid, blocked_id uuid);
  CREATE TABLE public.test_accounts (user_id uuid);
  CREATE TABLE public.declutter_items (id uuid PRIMARY KEY, seller_id uuid, status text, title text, current_price_cents integer,
    accepts_offers boolean NOT NULL DEFAULT true, porch_ok boolean NOT NULL DEFAULT true, ship_preset text, handovers text[],
    is_seed boolean NOT NULL DEFAULT false, seller_hidden boolean NOT NULL DEFAULT false, updated_at timestamptz, delivery_size text);
  CREATE TABLE public.declutter_item_photos (item_id uuid, storage_path text, position integer);
  CREATE TABLE public.declutter_item_private (item_id uuid PRIMARY KEY, floor_price_cents integer, auto_offers boolean NOT NULL DEFAULT false);
  CREATE TABLE public.declutter_offers (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), item_id uuid, buyer_id uuid, seller_id uuid,
    amount_cents integer, awaiting text, status text NOT NULL DEFAULT 'open', respond_by timestamptz, wanted_id uuid,
    counter_count integer NOT NULL DEFAULT 0, saver_offer_id uuid, auto_liker boolean NOT NULL DEFAULT false,
    created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), closed_at timestamptz);
  CREATE TABLE public.declutter_offer_events (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), offer_id uuid, actor_side text,
    action text, amount_cents integer, created_at timestamptz NOT NULL DEFAULT now());
  CREATE TABLE public.declutter_saver_offer_sends (id uuid PRIMARY KEY, item_id uuid, seller_id uuid, percent_off integer,
    amount_cents integer, price_cents integer, sent_count integer, created_at timestamptz NOT NULL DEFAULT now());
  CREATE TABLE public.declutter_auto_liker_offers (item_id uuid PRIMARY KEY, percent_off smallint);
  CREATE TABLE public.declutter_watchlist (item_id uuid, user_id uuid, created_at timestamptz NOT NULL DEFAULT now());
  CREATE TABLE public.declutter_price_alerts (item_id uuid, user_id uuid, price_cents integer, sent_at timestamptz NOT NULL DEFAULT now());
  CREATE TABLE public.notifications (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, type text, title text, message text, link text);
  CREATE TABLE public.declutter_cart_items (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), item_id uuid, buyer_id uuid, seller_id uuid,
    price_cents integer, list_price_cents integer, source text, offer_id uuid, checkout_by timestamptz, status text NOT NULL DEFAULT 'in_cart',
    order_id uuid, item_title text, swap_id uuid, closed_at timestamptz, created_at timestamptz NOT NULL DEFAULT now());
  CREATE TABLE public.declutter_orders (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), buyer_id uuid, seller_id uuid, status text NOT NULL DEFAULT 'awaiting_payment',
    handover text, stripe_checkout_session_id text, items_cents integer, premium_cents integer, tax_cents integer, total_cents integer,
    delivery_cents integer NOT NULL DEFAULT 0, setup_fee_cents integer NOT NULL DEFAULT 0, bundle_discount_cents integer NOT NULL DEFAULT 0,
    shipping_cents integer NOT NULL DEFAULT 0, shipping_quote_id uuid, pickup_slot_start timestamptz, pickup_slot_end timestamptz,
    close_reason text, closed_at timestamptz, paid_with text, paid_at timestamptz, card_fee_cents integer NOT NULL DEFAULT 0);
  CREATE UNIQUE INDEX declutter_orders_one_awaiting ON public.declutter_orders (buyer_id, seller_id) WHERE status = 'awaiting_payment';
  CREATE TABLE public.declutter_order_deliveries (order_id uuid, dropoff_address text, dropoff_area text, dropoff_lat numeric,
    dropoff_lng numeric, road_miles numeric, size text, delivery_cents integer, task_id uuid);
  CREATE TABLE public.declutter_seller_deliveries (order_id uuid, buyer_id uuid, seller_id uuid, status text, slot_start timestamptz,
    slot_end timestamptz, held_until timestamptz, dropoff_address text, dropoff_area text, dropoff_lat numeric, dropoff_lng numeric,
    handoff text, updated_at timestamptz);
  CREATE TABLE public.declutter_order_meetups (order_id uuid, spot_id uuid, spot_name text, spot_address text, spot_lat numeric, spot_lng numeric);
  CREATE TABLE public.declutter_meetup_spots (id uuid PRIMARY KEY, name text, address text, lat numeric, lng numeric, active boolean);
  CREATE TABLE public.declutter_meetup_choices (buyer_id uuid, seller_id uuid, spot_id uuid);
  CREATE TABLE public.declutter_porch_places (id uuid PRIMARY KEY, seller_id uuid, label text, address text, area text, lat numeric,
    lng numeric, weekdays integer[], windows jsonb);
  CREATE TABLE public.declutter_porch_place_choices (buyer_id uuid, seller_id uuid, place_id uuid);
  CREATE TABLE public.declutter_order_porch_places (order_id uuid, seller_id uuid, place_id uuid, label text, address text, area text,
    lat numeric, lng numeric, weekdays integer[], windows jsonb);
  CREATE TABLE public.declutter_seller_flags (user_id uuid, business_like boolean);
  CREATE TABLE public.shipping_quotes (id uuid PRIMARY KEY, buyer_id uuid, seller_id uuid, expires_at timestamptz, cart_item_ids uuid[], rate_cents integer);
  -- The test's own drop-off (declutter_delivery_compute's stub reads it).
  CREATE TABLE public.t_dropoff (address text, miles numeric, cents integer);
  INSERT INTO public.t_dropoff VALUES ('12 Oak St, Lafayette', 4, 900);
  CREATE TABLE public.notes (user_id uuid, title text, message text, link text, at serial);

  CREATE FUNCTION public.require_feature(k text) RETURNS void LANGUAGE sql AS $f$ SELECT $f$;
  CREATE FUNCTION public.is_caller_banned() RETURNS boolean LANGUAGE sql AS $f$ SELECT false $f$;
  CREATE FUNCTION public.declutter_assert_member(b boolean) RETURNS uuid LANGUAGE sql AS $f$ SELECT auth.uid() $f$;
  CREATE FUNCTION public.are_users_blocked(a uuid, b uuid) RETURNS boolean LANGUAGE sql AS $f$ SELECT false $f$;
  CREATE FUNCTION public.declutter_seller_out(u uuid) RETURNS boolean LANGUAGE sql AS $f$ SELECT false $f$;
  CREATE FUNCTION public.declutter_member_out(u uuid) RETURNS boolean LANGUAGE sql AS $f$ SELECT false $f$;
  CREATE FUNCTION public.member_under_18(u uuid) RETURNS boolean LANGUAGE sql AS $f$ SELECT false $f$;
  CREATE FUNCTION public.feature_enabled_for_user(k text, u uuid) RETURNS boolean LANGUAGE sql AS $f$ SELECT true $f$;
  CREATE FUNCTION public.seed_hidden_in_discovery() RETURNS boolean LANGUAGE sql AS $f$ SELECT true $f$;
  CREATE FUNCTION public.declutter_handover_refused(l uuid[], h text) RETURNS boolean LANGUAGE sql AS $f$ SELECT false $f$;
  CREATE FUNCTION public.declutter_seller_delivery_rules() RETURNS jsonb LANGUAGE sql AS $f$ SELECT '{"hold_minutes": 31, "slot_minutes": 60}'::jsonb $f$;
  CREATE FUNCTION public.declutter_bundle_targets(p_seller uuid, p_lines uuid[])
    RETURNS TABLE (line_id uuid, target_cents integer, base_cents integer) LANGUAGE sql AS
    $f$ SELECT c.id, c.price_cents, c.price_cents FROM public.declutter_cart_items c WHERE c.id = ANY (p_lines) $f$;
  -- Lines-aware like the real one: a Sofa (large, delivery_size) in the lines adds $15 to the $9 base.
  CREATE FUNCTION public.declutter_delivery_compute(p_buyer uuid, p_seller uuid, p_lines uuid[])
    RETURNS TABLE (delivery_cents integer, dropoff_address text, dropoff_area text, dropoff_lat numeric, dropoff_lng numeric,
                   road_miles numeric, size text, base_cents integer, per_mile_cents integer, size_cents integer) LANGUAGE sql AS
    $f$ SELECT d.cents + CASE WHEN big.b THEN 1500 ELSE 0 END, d.address, 'Lafayette', 30.2::numeric, -92.0::numeric, d.miles,
               CASE WHEN big.b THEN 'large' ELSE 'small' END, d.cents, 0, CASE WHEN big.b THEN 1500 ELSE 0 END
          FROM public.t_dropoff d,
               LATERAL (SELECT COALESCE(bool_or(i.delivery_size = 'large'), false) AS b
                          FROM public.declutter_cart_items c JOIN public.declutter_items i ON i.id = c.item_id
                         WHERE c.buyer_id = p_buyer AND c.seller_id = p_seller
                           AND (CASE WHEN p_lines IS NULL THEN c.status = 'in_cart' AND c.checkout_by > now() ELSE c.id = ANY (p_lines) END)) big $f$;
  CREATE FUNCTION public.declutter_seller_delivery_check(p_buyer uuid, p_seller uuid, p_lines uuid[])
    RETURNS TABLE (reason text, rate_cents integer, base_rate_cents integer, free_over_cents integer, items_cents integer,
                   radius_miles integer, dropoff_area text, dropoff_address text, dropoff_lat numeric, dropoff_lng numeric) LANGUAGE sql AS
    $f$ SELECT CASE WHEN EXISTS (SELECT 1 FROM public.declutter_cart_items c JOIN public.declutter_items i ON i.id = c.item_id
                                  WHERE c.id = ANY (p_lines) AND i.delivery_size = 'large') THEN 'too_big' END,
               500, 500, NULL::integer, 3000, 10, 'Lafayette', '12 Oak St', 30.2::numeric, -92.0::numeric $f$;
  CREATE FUNCTION public.declutter_delivery_open_slots(p_seller uuid, p_except uuid) RETURNS SETOF timestamptz LANGUAGE sql AS
    $f$ SELECT now() + interval '2 days' $f$;
  CREATE FUNCTION public.member_display_name(a text, b text) RETURNS text LANGUAGE sql AS $f$ SELECT COALESCE(split_part(a, ' ', 1), b) $f$;
  CREATE FUNCTION public.declutter_lock_buyable_item(p_item uuid, p_uid uuid)
    RETURNS TABLE (o_seller_id uuid, o_price_cents integer, o_title text) LANGUAGE sql AS
    $f$ SELECT i.seller_id, i.current_price_cents, i.title FROM public.declutter_items i WHERE i.id = p_item $f$;
  -- Never reached (no seller delivery or shipping here); start_checkout's fee CASE names them.
  CREATE FUNCTION public.declutter_buyer_fee_cents_seller_delivery(a integer, b integer) RETURNS integer LANGUAGE sql AS $f$ SELECT NULL::integer $f$;
  CREATE FUNCTION public.declutter_buyer_fee_cents_ship(a integer, b integer) RETURNS integer LANGUAGE sql AS $f$ SELECT NULL::integer $f$;
  CREATE FUNCTION public.declutter_notice_ref(o uuid) RETURNS void LANGUAGE sql AS $f$ SELECT $f$;
  CREATE FUNCTION public.log_cron_defect(a text, b text, c text, d jsonb) RETURNS void LANGUAGE sql AS $f$ SELECT $f$;
  CREATE FUNCTION public.declutter_notify(p_user uuid, p_type text, p_title text, p_message text, p_link text, p_other uuid DEFAULT NULL)
    RETURNS void LANGUAGE sql AS $f$ INSERT INTO public.notes (user_id, title, message, link) VALUES (p_user, p_title, p_message, p_link) $f$;
  ${fnText.buyerFee}
  ${fnText.holdLength}
  ${fnText.prevStart}
  ${fnText.prevFree}
  ${fnText.prevQuote}
  ${fnText.prevOffer}

  INSERT INTO public.profiles (user_id, full_name) VALUES
    ('${SAM}', 'Sam Seller'), ('${ANN}', 'Ann Savoie'), ('${CAL}', 'Cal Comeaux'), ('${EVE}', 'Eve Evans'), ('${GUS}', 'Gus Guidry'),
    ('${SAL}', 'Sal Seller'), ('${U(7)}', 'B One'), ('${U(8)}', 'B Two'), ('${U(9)}', 'B Three'), ('${U(10)}', 'B Four'), ('${U(11)}', 'B Five'), ('${U(12)}', 'B Six');
  INSERT INTO public.declutter_items (id, seller_id, status, title, current_price_cents) VALUES
    ('${I(1)}', '${SAM}', 'reserved', 'Lamp', 2500), ('${I(2)}', '${SAM}', 'reserved', 'Rug', 4000),
    ('${I(3)}', '${SAL}', 'reserved', 'Chair', 3000),
    ('${I(4)}', '${SAM}', 'live', 'Desk', 4000), ('${I(5)}', '${SAM}', 'live', 'Mirror', 4000),
    ('${I(6)}', '${SAM}', 'live', 'Quilt', 2500), ('${I(7)}', '${SAM}', 'live', 'Bike', 2500),
    ('${I(8)}', '${SAM}', 'live', 'Table', 1500), ('${I(9)}', '${SAL}', 'reserved', 'Vase', 2500),
    ('${I(10)}', '${SAM}', 'reserved', 'Sofa', 0), ('${I(11)}', '${SAM}', 'reserved', 'Shelf', 3000), ('${I(12)}', '${SAM}', 'reserved', 'Plant', 0);
  UPDATE public.declutter_items SET delivery_size = 'large' WHERE id = '${I(10)}';
  INSERT INTO public.declutter_item_private (item_id, floor_price_cents, auto_offers) VALUES ('${I(5)}', 3000, true);
  INSERT INTO public.declutter_auto_liker_offers (item_id, percent_off) VALUES ('${I(7)}', 10);

  -- DEC-122. Ann's Buy now on the Lamp: made 45 min ago (30-min hold + 15), its page attached at the hold's end stretched
  -- checkout_by to the hold + 31 min (16 min from now). Helpr delivery to 12 Oak St, 4 miles, $9.
  INSERT INTO public.declutter_orders (id, buyer_id, seller_id, handover, stripe_checkout_session_id, items_cents, premium_cents,
                                       tax_cents, total_cents, delivery_cents)
  VALUES ('${O(1)}', '${ANN}', '${SAM}', 'delivery', 'cs_test_open', 2500, 195, 0, 3595, 900);
  INSERT INTO public.declutter_order_deliveries (order_id, dropoff_address, road_miles, delivery_cents)
  VALUES ('${O(1)}', '12 Oak St, Lafayette', 4, 900);
  INSERT INTO public.declutter_cart_items (id, item_id, buyer_id, seller_id, price_cents, source, checkout_by, order_id, created_at)
  VALUES ('${L(1)}', '${I(1)}', '${ANN}', '${SAM}', 2500, 'buy', now() + interval '16 minutes', '${O(1)}', now() - interval '45 minutes');
  -- Cal's Buy now on the Chair: the same times, but its order has NO page (the last try failed before Stripe).
  INSERT INTO public.declutter_orders (id, buyer_id, seller_id, handover, stripe_checkout_session_id, items_cents, premium_cents,
                                       tax_cents, total_cents, delivery_cents)
  VALUES ('${O(2)}', '${CAL}', '${SAL}', 'pickup_home', NULL, 3000, 220, 0, 3220, 0);
  INSERT INTO public.declutter_cart_items (id, item_id, buyer_id, seller_id, price_cents, source, checkout_by, order_id, created_at)
  VALUES ('${L(2)}', '${I(3)}', '${CAL}', '${SAL}', 3000, 'buy', now() + interval '16 minutes', '${O(2)}', now() - interval '45 minutes');
  -- Gus's Buy now on the Vase (review 2): 5 minutes old, its order's page open, Helpr delivery to 12 Oak St, 4 miles, $9.
  INSERT INTO public.declutter_orders (id, buyer_id, seller_id, handover, stripe_checkout_session_id, items_cents, premium_cents,
                                       tax_cents, total_cents, delivery_cents)
  VALUES ('${O(3)}', '${GUS}', '${SAL}', 'delivery', 'cs_test_gus', 2500, 195, 0, 3595, 900);
  INSERT INTO public.declutter_order_deliveries (order_id, dropoff_address, road_miles, delivery_cents)
  VALUES ('${O(3)}', '12 Oak St, Lafayette', 4, 900);
  INSERT INTO public.declutter_cart_items (id, item_id, buyer_id, seller_id, price_cents, source, checkout_by, order_id, created_at)
  VALUES ('${L(4)}', '${I(9)}', '${GUS}', '${SAL}', 2500, 'buy', now() + interval '25 minutes', '${O(3)}', now() - interval '5 minutes');
  -- Eve's Buy now on the Rug: 5 minutes old, no order yet (inside every window).
  INSERT INTO public.declutter_cart_items (id, item_id, buyer_id, seller_id, price_cents, source, checkout_by, created_at)
  VALUES ('${L(3)}', '${I(2)}', '${EVE}', '${SAM}', 4000, 'buy', now() + interval '25 minutes', now() - interval '5 minutes');
`);

const runs = process.env.NEW_MIGRATION === "skip" ? 0 : 3;
let applyError = null;
for (let i = 0; i < runs; i++) {
  try { await db.exec(readFileSync(MIG_DIR + FIX, "utf8")); } catch (e) { applyError = String(e.message ?? e); break; }
}
for (let i = 0; i < runs && applyError === null; i++) {
  try { await db.exec(readFileSync(MIG_DIR + FIX2, "utf8")); } catch (e) { applyError = String(e.message ?? e); }
}
check(applyError === null, `applied ${FIX} + ${FIX2} x${runs} -> ${applyError ?? "ok"}`);

const q = async (sql) => { try { return (await db.query(sql)).rows; } catch (e) { return { error: String(e.message ?? e) }; } };
const as = async (uid, sql) => { await db.query(`SELECT set_config('request.jwt.claim.sub', '${uid}', false)`); return q(sql); };
const last = async (uid, title) => (await db.query(`SELECT message FROM public.notes WHERE user_id = '${uid}' AND title = '${title.replace(/'/g, "''")}' ORDER BY at DESC LIMIT 1`)).rows[0]?.message ?? null;
const start = (uid, seller, handover) => as(uid, `SELECT * FROM public.declutter_start_checkout('${seller}', '${handover}')`);


const line = (id, item, buyer, seller, price, source) => db.exec(`INSERT INTO public.declutter_cart_items (id, item_id, buyer_id, seller_id, price_cents, source, swap_id, checkout_by, created_at)
  VALUES ('${id}', '${item}', '${buyer}', '${seller}', ${price}, '${source}', ${source === "swap" ? `'${I(40)}'` : "NULL"}, now() + interval '20 hours', now() - interval '1 minute')`);

// Mix: Eve (buyer) has a free claim (the Desk, $0) and an accepted-offer line (the Rug, $40) from Sam.
await q(`DELETE FROM public.declutter_cart_items WHERE buyer_id = '${EVE}'`);
await line(L(20), I(4), EVE, SAM, 0, "free");
await line(L(21), I(2), EVE, SAM, 4000, "offer");
const mix = await start(EVE, SAM, "pickup_home");
check(!mix.error && mix[0]?.items_cents === 4000, `FTU-1761 the paid order is the priced line only -> ${JSON.stringify(mix)}`);
const onOrder = await q(`SELECT item_title, id, order_id, price_cents FROM public.declutter_cart_items WHERE buyer_id = '${EVE}' ORDER BY price_cents`);
check(onOrder[0]?.order_id === null && onOrder[1]?.order_id === mix[0]?.order_id, `FTU-1761 the free claim is NOT on the paid order, the priced line is -> ${JSON.stringify(onOrder)}`);

// Only a free claim: unchanged, free_order.
await q(`DELETE FROM public.declutter_cart_items WHERE buyer_id = '${CAL}'`);
await line(L(22), I(5), CAL, SAM, 0, "free");
const only = await start(CAL, SAM, "pickup_home");
check(only?.error === "free_order", `all free: still free_order -> ${JSON.stringify(only)}`);

// A trade ($0, source swap) beside a priced line stays in the order, as before (F350).
await q(`DELETE FROM public.declutter_cart_items WHERE buyer_id = '${GUS}'`);
await line(L(23), I(6), GUS, SAM, 0, "swap");
await line(L(24), I(7), GUS, SAM, 2500, "buy");
const trade = await start(GUS, SAM, "pickup_home");
const tOn = await q(`SELECT count(*)::int n FROM public.declutter_cart_items WHERE buyer_id = '${GUS}' AND order_id IS NOT NULL`);
check(!trade.error && tOn[0]?.n === 2, `a trade line stays in the paid order -> ${JSON.stringify(trade)} ${JSON.stringify(tOn)}`);

// ---- FTU-1761 review: the free card's own checkout (declutter_checkout_free) and the pricing of the paid card. ----
const B = (n) => U(6 + n); // buyers 7..12
const free = (uid, h = "pickup_home") => as(uid, `SELECT public.declutter_checkout_free('${SAM}', '${h}') AS id`);
const ordersOf = (uid) => q(`SELECT id, status, paid_with, total_cents FROM public.declutter_orders WHERE buyer_id = '${uid}' ORDER BY paid_with NULLS FIRST`);
const linesOf = (uid) => q(`SELECT c.item_title, c.price_cents, c.status, c.order_id FROM public.declutter_cart_items c WHERE c.buyer_id = '${uid}' ORDER BY c.price_cents`);
const setup = async (uid, freeItem = I(12), paidItem = I(11), n = 0) => {
  await line(L(50 + n), freeItem, uid, SAM, 0, "free");
  await line(L(51 + n), paidItem, uid, SAM, 3000, "offer");
};

// 1. Free first: a free claim beside a priced line, no trade. The free card's checkout takes the $0 line only.
await setup(B(1));
const f1 = await free(B(1));
check(!f1.error && !!f1[0]?.id, `FTU-1761 free + priced: declutter_checkout_free takes the free line -> ${JSON.stringify(f1)}`);
const o1 = await ordersOf(B(1));
check(o1.length === 1 && o1[0].paid_with === "free" && o1[0].status === "paid" && o1[0].total_cents === 0, `a $0 paid order -> ${JSON.stringify(o1)}`);
const l1 = await linesOf(B(1));
check(l1[0]?.status === "paid" && l1[0]?.order_id === o1[0]?.id && l1[1]?.status === "in_cart" && l1[1]?.order_id === null,
  `it holds only the free line; the priced line stays in the cart -> ${JSON.stringify(l1)}`);
const p1 = await start(B(1), SAM, "pickup_home");
check(!p1.error && p1[0]?.items_cents === 3000, `the priced line still goes through declutter_start_checkout -> ${JSON.stringify(p1)}`);

// 2. Paid first: the paid card's order is open without a page; the free checkout leaves it alone.
await setup(B(2), I(12), I(11), 10);
const pa = await start(B(2), SAM, "pickup_home");
const f2 = await free(B(2));
const o2 = await ordersOf(B(2));
check(!pa.error && !f2.error && o2.length === 2 && o2.some((o) => o.paid_with === "free" && o.status === "paid") && o2.some((o) => o.id === pa[0]?.order_id && o.status === "awaiting_payment"),
  `paid first: the free order is made, the open paid order is not superseded -> ${JSON.stringify(f2)} ${JSON.stringify(o2)}`);

// 3. The paid card's order has its Stripe page open: the free card still works, the page stays.
await setup(B(3), I(12), I(11), 20);
const pb = await start(B(3), SAM, "pickup_home");
await q(`UPDATE public.declutter_orders SET stripe_checkout_session_id = 'cs_test_b3' WHERE id = '${pb[0]?.order_id}'`);
const f3 = await free(B(3));
const o3 = await ordersOf(B(3));
check(!f3.error && o3.some((o) => o.id === pb[0]?.order_id && o.status === "awaiting_payment") && o3.some((o) => o.paid_with === "free" && o.status === "paid"),
  `Pay tapped (page open): the free card still works and the page's order stays -> ${JSON.stringify(f3)} ${JSON.stringify(o3)}`);
const s3 = await q(`SELECT stripe_checkout_session_id AS s FROM public.declutter_orders WHERE id = '${pb[0]?.order_id}'`);
check(s3[0]?.s === "cs_test_b3", "the open page is untouched");

// 4. Only priced lines: still not_free_order.
await line(L(72), I(11), B(4), SAM, 3000, "offer");
const f4 = await free(B(4));
check(/not_free_order/.test(f4?.error ?? ""), `only priced lines: not_free_order -> ${JSON.stringify(f4)}`);

// 5. An open page whose order DOES hold the free line: today's refusal stays.
await q(`INSERT INTO public.declutter_orders (id, buyer_id, seller_id, handover, stripe_checkout_session_id, items_cents, total_cents)
  VALUES ('${O(9)}', '${B(5)}', '${SAM}', 'pickup_home', 'cs_test_b5', 3000, 3000)`);
await db.exec(`INSERT INTO public.declutter_cart_items (id, item_id, buyer_id, seller_id, price_cents, source, checkout_by, order_id, created_at)
  VALUES ('${L(74)}', '${I(12)}', '${B(5)}', '${SAM}', 0, 'free', now() + interval '20 hours', '${O(9)}', now() - interval '1 minute'),
         ('${L(75)}', '${I(11)}', '${B(5)}', '${SAM}', 3000, 'offer', now() + interval '20 hours', '${O(9)}', now() - interval '1 minute')`);
const f5 = await free(B(5));
check(/checkout_page_open/.test(f5?.error ?? ""), `the open page holds the free line: checkout_page_open -> ${JSON.stringify(f5)}`);

// 6. Pricing: a large free item (Sofa) beside a small paid one (Shelf). The quote equals what checkout charges.
await setup(B(6), I(10), I(11), 26);
const quote = await as(B(6), `SELECT (public.declutter_delivery_quote('${SAM}') ->> 'delivery_cents')::int AS c`);
const dco = await start(B(6), SAM, "delivery");
check(!dco.error && quote[0]?.c === dco[0]?.delivery_cents && dco[0]?.delivery_cents === 900,
  `FTU-1761 delivery_quote = delivery_cents of start_checkout, the free Sofa left out -> quote ${JSON.stringify(quote)} checkout ${JSON.stringify(dco)}`);
const offer = await as(B(6), `SELECT public.declutter_seller_delivery_offer('${SAM}') AS o`);
check(offer[0]?.o?.available === true && offer[0]?.o?.reason === null,
  `FTU-1761 seller delivery stays offered for the paid item (the free Sofa is left out) -> ${JSON.stringify(offer)}`);

await db.close();
console.log(failures ? `${failures} FAIL` : "ALL PASS");
process.exit(failures ? 1 : 0);
