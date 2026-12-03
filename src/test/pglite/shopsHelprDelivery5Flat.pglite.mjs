#!/usr/bin/env node
/**
 * PGlite proof for 20261203192728_shops_helpr_delivery_5_flat.sql (P1, owner 12-03: "5 per package delivery").
 *   1. shop_helpr_delivery_price_cents: $5 flat up to 5 road miles for one package (extra items add nothing); past 5
 *      miles NULL when the shop ships, today's 600 + 150 x miles when it does not; NULL miles has no price.
 *   2. delivery_price_rule: rows that exist when the migration runs stay 'v1_per_mile' (also after replays); rows
 *      written after are 'v2'.
 *   3. The CHECKs branch on the rule: an old order keeps passing updates; a v2 order needs the v2 price and fee.
 *   4. shop_set_order_helpr_delivery: v2 freezes $5 and the fee on items + delivery (total moves with it); a v1 order
 *      freezes the old price and keeps its fee; past 5 miles a v2 order keeps today's per-mile price (no shop ships).
 *   5. shop_helpr_delivery_quote answers the same prices.
 *   6. helpr_task_fee_cents_for: 0 only for a shop_delivery task on a v2 Helpr order; helpr_task_create writes it, and
 *      helpr_task_confirm pays the Helpr the whole $5.
 *   7. A paid Declutter raise keeps its fee (declutter_delivery_raise_paid); its member notice keeps the 1027 words.
 *   8. declutter_delivery_price_cents and helpr_task_fee_cents (Jobs/Declutter fee) are untouched.
 *   9. The platform margin (buyer fee less the card fee of 2.9% + 30c on the whole charge, tax at 15%) is never
 *      negative for items $1 to $1,000 at every distance 1 to 50 miles.
 *  10. Members and anon cannot call the service functions.
 *
 *   node src/test/pglite/shopsHelprDelivery5Flat.pglite.mjs                     # ALL PASS (the migration applied 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/shopsHelprDelivery5Flat.pglite.mjs  # RED
 *   MIGRATION_PATH=<planted copy> node src/test/pglite/shopsHelprDelivery5Flat.pglite.mjs
 *
 * Stub schema in the columns these functions read; every function under proof is cut verbatim from its newest CREATE
 * (the older ones) or comes from the migration itself.
 */
import { readFileSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const url = (p) => new URL(`../../../supabase/migrations/${p}`, import.meta.url).pathname;
const MIGRATION = readFileSync(process.env.MIGRATION_PATH ?? url("20261203192728_shops_helpr_delivery_5_flat.sql"), "utf8");

/** The newest CREATE of a function in one older migration, verbatim (any dollar tag). */
function cutFn(file, name) {
  const s = readFileSync(url(file), "utf8");
  const at = s.lastIndexOf(`CREATE OR REPLACE FUNCTION public.${name}(`);
  if (at < 0) throw new Error(`${name} not in ${file}`);
  const tag = /AS\s+(\$[a-zA-Z_]*\$)/.exec(s.slice(at));
  const bodyStart = at + tag.index + tag[0].length;
  const end = s.indexOf(tag[1], bodyStart) + tag[1].length;
  return `${s.slice(at, end)};`;
}

const id = (n) => `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`;
const [BUYER, OWNER, HELPR, SHOP, DSELLER] = [1, 11, 21, 91, 31].map(id);
// The shop's private pickup point (Lafayette) and drop-offs at known crow-fly distances (declutter_road_miles estimate).
const [PLAT, PLNG] = [30.22412, -92.01987];

const SCHEMA = `
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN CREATE ROLE service_role; END IF;
END $$;
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
CREATE TABLE public.profiles (user_id uuid PRIMARY KEY, stripe_account_id text);
CREATE TABLE public.notifications (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, title text, message text);
CREATE FUNCTION public.declutter_notify(p_user uuid, p_type text, p_title text, p_message text, p_link text, p_other uuid)
RETURNS void LANGUAGE sql AS $$ INSERT INTO public.notifications (user_id, title, message) VALUES (p_user, p_title, p_message) $$;
CREATE FUNCTION public.declutter_consume_fee_debt(p_seller uuid, p_ref text, p_max int) RETURNS int LANGUAGE sql AS $$ SELECT 0 $$;
CREATE FUNCTION public.declutter_new_handover_code() RETURNS text LANGUAGE sql AS $$ SELECT '1234' $$;
CREATE TABLE public.shops (id uuid PRIMARY KEY, owner_id uuid UNIQUE, name text, helpr_delivery boolean NOT NULL DEFAULT false);
CREATE TABLE public.shop_pickup_addresses (shop_id uuid PRIMARY KEY, owner_id uuid NOT NULL, line1 text NOT NULL,
  line2 text, city text NOT NULL, postal_code text NOT NULL, lat numeric, lng numeric);
-- shop_orders in the columns and CHECKs of 20261018164442 + 20261106180902 + 20261106194913 (prod pg_get_constraintdef).
CREATE TABLE public.shop_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), buyer_id uuid, seller_id uuid, shop_id uuid,
  status text NOT NULL DEFAULT 'awaiting_hold', ready_date date NOT NULL DEFAULT '2026-12-10',
  items_cents int NOT NULL, premium_cents int NOT NULL, tax_cents int NOT NULL DEFAULT 0, total_cents int NOT NULL,
  stripe_checkout_session_id text, captured_at timestamptz, is_seed boolean NOT NULL DEFAULT false,
  fulfillment text NOT NULL DEFAULT 'pickup', delivery_cents int NOT NULL DEFAULT 0, delivery_miles numeric,
  CONSTRAINT shop_orders_premium_rule CHECK (premium_cents = round(items_cents * 0.05)::integer + 70),
  CONSTRAINT shop_orders_total CHECK (total_cents = items_cents + premium_cents + tax_cents + delivery_cents));
CREATE TABLE public.shop_order_delivery_addresses (order_id uuid PRIMARY KEY, buyer_id uuid, line1 text, line2 text,
  city text, postal_code text, lat numeric, lng numeric, is_seed boolean NOT NULL DEFAULT false);
CREATE TABLE public.declutter_route_miles (o_lat numeric NOT NULL, o_lng numeric NOT NULL, d_lat numeric NOT NULL,
  d_lng numeric NOT NULL, miles integer NOT NULL, minutes integer, source text NOT NULL DEFAULT 'apple',
  routed_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (o_lat, o_lng, d_lat, d_lng));
CREATE TABLE public.declutter_route_health (id boolean PRIMARY KEY DEFAULT true, miss_until timestamptz,
  misses integer NOT NULL DEFAULT 0, last_miss_at timestamptz);
CREATE TABLE public.helpr_tasks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), source_kind text NOT NULL
  CHECK (source_kind IN ('declutter_delivery', 'shop_delivery')), source_id uuid NOT NULL, status text NOT NULL DEFAULT 'open',
  size text NOT NULL, title text NOT NULL, pickup_area text, pickup_address text, pickup_lat numeric, pickup_lng numeric,
  dropoff_area text, dropoff_address text, dropoff_lat numeric, dropoff_lng numeric, trip_miles int,
  pay_cents int NOT NULL, fee_cents int NOT NULL CHECK (fee_cents >= 0), raised_cents int NOT NULL DEFAULT 0,
  customer_id uuid, pickup_contact_id uuid, helpr_id uuid, open_until timestamptz, latest_pickup_at timestamptz,
  dropoff_code text, is_seed boolean NOT NULL DEFAULT false, confirmed_at timestamptz, confirmed_by text,
  closed_at timestamptz, updated_at timestamptz,
  CONSTRAINT helpr_tasks_fee CHECK (fee_cents <= pay_cents), UNIQUE (source_kind, source_id));
CREATE TABLE public.helpr_task_payouts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), task_id uuid NOT NULL UNIQUE, helpr_id uuid, pay_cents int NOT NULL,
  fee_cents int NOT NULL, debt_cents int NOT NULL DEFAULT 0, amount_cents int NOT NULL, status text NOT NULL);
CREATE TABLE public.task_log (task_id uuid, event text, note text);
-- The delivery refund row shop_delivery_reserved_cents reads (20261106194913); its money flow is proved in
-- shopsHelprDelivery.pglite.mjs (part 9 on).
CREATE TABLE public.shop_delivery_refunds (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid NOT NULL UNIQUE,
  stripe_payment_intent_id text, reason text, refund_cents int NOT NULL);
CREATE FUNCTION public.helpr_task_log(p_task uuid, p_event text, p_actor uuid, p_note text) RETURNS void LANGUAGE sql AS
  $$ INSERT INTO public.task_log VALUES (p_task, p_event, p_note) $$;
CREATE FUNCTION public.helpr_task_source_held(p_kind text, p_source uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
-- A Declutter raise, in the columns declutter_delivery_raise_paid reads (20261021185418).
CREATE TABLE public.declutter_orders (id uuid PRIMARY KEY, buyer_id uuid);
CREATE TABLE public.declutter_delivery_raises (id uuid PRIMARY KEY, order_id uuid, task_id uuid, status text,
  raise_cents int, total_cents int, stripe_checkout_session_id text, stripe_payment_intent_id text, paid_cents int,
  paid_at timestamptz, livemode boolean, applied_at timestamptz, refund_reason text, refund_cents int,
  refund_next_attempt_at timestamptz, updated_at timestamptz);
CREATE FUNCTION public.helpr_task_lock(p_task uuid) RETURNS public.helpr_tasks LANGUAGE sql AS
  $$ SELECT * FROM public.helpr_tasks WHERE id = p_task $$;
CREATE FUNCTION public.declutter_delivery_raise_open(o public.declutter_orders, t public.helpr_tasks, p int)
  RETURNS boolean LANGUAGE sql AS $$ SELECT t.status = 'open' $$;
${cutFn("20261017055505_declutter_helpr_delivery.sql", "helpr_task_distance_m")}
${cutFn("20261104105545_declutter_road_miles_routed.sql", "declutter_road_miles")}
${cutFn("20261101175628_declutter_delivery_price_6_plus_150.sql", "declutter_delivery_price_cents")}
${cutFn("20261017055505_declutter_helpr_delivery.sql", "helpr_task_fee_cents")}
${cutFn("20261021181118_helpr_delivery_payout_round_down.sql", "helpr_payout_round_down_cents")}
${cutFn("20261014224914_declutter_slice3b_payments.sql", "declutter_card_fee_estimate")}
${cutFn("20261020024605_shipping_s1_data_model.sql", "declutter_buyer_fee_cents_ship")}
${cutFn("20261109224952_notices_card_fee_and_our_team.sql", "helpr_task_confirm")}
${cutFn("20261017055505_declutter_helpr_delivery.sql", "helpr_task_create")}
${cutFn("20261021185418_declutter_delivery_raise_pay.sql", "declutter_delivery_raise_paid")}
${cutFn("20261106223244_shops_helpr_delivery_quote.sql", "shop_helpr_delivery_quote")}
${cutFn("20261106194913_shops_helpr_delivery.sql", "shop_set_order_helpr_delivery")}
-- The fulfillment CHECK of 20261106194913, once the price function it calls exists.
DO $do$ BEGIN
  ALTER TABLE public.shop_orders ADD CONSTRAINT shop_orders_fulfillment
    CHECK ((fulfillment = 'pickup' AND delivery_cents = 0 AND delivery_miles IS NULL)
        OR (fulfillment = 'shop_delivers' AND delivery_miles BETWEEN 1 AND 50 AND delivery_cents % 100 = 0
            AND (delivery_cents = 0 OR delivery_cents BETWEEN 500 AND 15000))
        OR (fulfillment = 'helpr_delivers' AND delivery_miles BETWEEN 1 AND 50
            AND delivery_cents = public.declutter_delivery_price_cents(delivery_miles::integer, ARRAY['small'])));
END $do$;
`;

let failures = 0;
const ok = (cond, msg) => {
  if (cond) console.log(`PASS ${msg}`);
  else { failures++; console.log(`FAIL ${msg}`); }
};
async function refuses(db, sql, params, code) {
  try {
    await db.query(sql, params);
    return false;
  } catch (e) {
    return String(e.message).includes(code);
  }
}
const one = async (db, sql, params = []) => (await db.query(sql, params)).rows[0];

const db = new PGlite();
await db.exec(SCHEMA);
await db.exec(`
  INSERT INTO public.shops VALUES ('${SHOP}', '${OWNER}', 'Bayou Bakes', true);
  INSERT INTO public.shop_pickup_addresses VALUES ('${SHOP}', '${OWNER}', '705 W University Ave', NULL, 'Lafayette', '70506', ${PLAT}, ${PLNG});
  INSERT INTO public.profiles VALUES ('${HELPR}', 'acct_1');
`);
// The functions this migration must leave alone, as they were before it ran.
const srcOf = async (fn) => (await one(db, "SELECT prosrc FROM pg_proc WHERE proname = $1", [fn])).prosrc;
const declutterPriceBefore = await srcOf("declutter_delivery_price_cents");
const jobsFeeBefore = await srcOf("helpr_task_fee_cents");

// An order that already exists when the migration runs: a v1 Helpr delivery at today's price, 4 miles.
const OLD = id(501);
const oldItems = 2000, oldDelivery = 600 + 150 * 4, oldPremium = Math.round(oldItems * 0.05) + 70;
await db.query(`INSERT INTO public.shop_orders (id, buyer_id, seller_id, shop_id, items_cents, premium_cents, total_cents,
  fulfillment, delivery_cents, delivery_miles) VALUES ($1, $2, $3, $4, $5, $6, $7, 'helpr_delivers', $8, 4)`,
  [OLD, BUYER, OWNER, SHOP, oldItems, oldPremium, oldItems + oldPremium + oldDelivery, oldDelivery]);
// And an awaiting_hold pickup order frozen before the migration (its Helpr choice lands after it).
const OLD_OPEN = id(502);
await db.query(`INSERT INTO public.shop_orders (id, buyer_id, seller_id, shop_id, items_cents, premium_cents, total_cents)
  VALUES ($1, $2, $3, $4, 3000, 220, 3220)`, [OLD_OPEN, BUYER, OWNER, SHOP]);

const NEW_IDS = [];
if (process.env.NEW_MIGRATION !== "skip") {
  for (let i = 0; i < 3; i++) {
    await db.exec(MIGRATION);
    // A row written between replays must keep 'v2' through the next replay.
    const nid = id(600 + i);
    NEW_IDS.push(nid);
    await db.query(`INSERT INTO public.shop_orders (id, buyer_id, seller_id, shop_id, items_cents, premium_cents, total_cents)
      VALUES ($1, $2, $3, $4, 1000, 120, 1120)`, [nid, BUYER, OWNER, SHOP]);
  }
}

const price = async (miles, extra, ships) =>
  (await one(db, "SELECT public.shop_helpr_delivery_price_cents($1, $2, $3) AS c", [miles, extra, ships]))?.c;

// 1. The price table.
try {
  for (const m of [1, 2, 3, 4, 5]) {
    ok((await price(m, 0, false)) === 500, `${m} mi, shop does not ship: $5`);
    ok((await price(m, 0, true)) === 500, `${m} mi, shop ships: $5`);
  }
  for (const m of [6, 15, 50]) {
    ok((await price(m, 0, false)) === 600 + 150 * m, `${m} mi, shop does not ship: today's $6 + $1.50/mi (${600 + 150 * m})`);
    ok((await price(m, 0, true)) === null, `${m} mi, shop ships: no Helpr price (helpr_too_far)`);
  }
  for (const extra of [1, 4, 10]) ok((await price(3, extra, false)) === 500, `${extra} extra items add nothing (one package)`);
  ok((await price(8, 4, false)) === 600 + 150 * 8, "extra items add nothing past 5 miles either");
  ok((await price(0, 0, false)) === 500 && (await price(-3, 0, false)) === 500, "0 or negative miles count as 1 mile");
  ok((await price(null, 0, false)) === null, "NULL miles has no price");
  ok((await price(6, 0, null)) === 1500, "a NULL ships switch is 'does not ship' (the buyer keeps delivery)");
} catch (e) {
  ok(false, `price function: ${e.message}`);
}

// 2. The rule each row carries.
const ruleOf = async (oid) => (await one(db, "SELECT delivery_price_rule AS r FROM public.shop_orders WHERE id = $1", [oid]))?.r;
try {
  ok((await ruleOf(OLD)) === "v1_per_mile" && (await ruleOf(OLD_OPEN)) === "v1_per_mile",
    "rows that existed when it ran are v1_per_mile (after 3 replays)");
  const rules = [];
  for (const nid of NEW_IDS) rules.push(await ruleOf(nid));
  ok(rules.length === 3 && rules.every((r) => r === "v2"), `rows written after are v2, kept through replays (${rules})`);
} catch (e) {
  ok(false, `rule column: ${e.message}`);
}

// 3. The CHECKs.
try {
  await db.query("UPDATE public.shop_orders SET status = 'accepted' WHERE id = $1", [OLD]);
  ok((await one(db, "SELECT status FROM public.shop_orders WHERE id = $1", [OLD])).status === "accepted",
    "an old v1 Helpr order still passes an update (its old price and fee)");
} catch (e) {
  ok(false, `old order update: ${e.message}`);
}
const insertV2 = (items, premium, delivery, miles, rule = "v2") => db.query(
  `INSERT INTO public.shop_orders (buyer_id, seller_id, shop_id, items_cents, premium_cents, total_cents, fulfillment,
     delivery_cents, delivery_miles, delivery_price_rule) VALUES ($1, $2, $3, $4, $5, $6, 'helpr_delivers', $7, $8, $9)`,
  [BUYER, OWNER, SHOP, items, premium, items + premium + delivery, delivery, miles, rule]);
const v2fee = (items, delivery) => Math.round((items + delivery) * 0.05) + 70;
ok(await insertV2(2000, v2fee(2000, 500), 500, 3).then(() => true, () => false),
  "a v2 Helpr order at $5 with the fee on items + delivery passes");
ok(await refuses(db, `INSERT INTO public.shop_orders (buyer_id, shop_id, items_cents, premium_cents, total_cents, fulfillment,
  delivery_cents, delivery_miles) VALUES ($1, $2, 2000, ${v2fee(2000, 1200)}, ${2000 + v2fee(2000, 1200) + 1200}, 'helpr_delivers', 1200, 4)`,
  [BUYER, SHOP], "shop_orders_fulfillment"), "a v2 Helpr order at the old per-mile price under 5 miles is refused");
ok(await refuses(db, `INSERT INTO public.shop_orders (buyer_id, shop_id, items_cents, premium_cents, total_cents, fulfillment,
  delivery_cents, delivery_miles) VALUES ($1, $2, 2000, 170, 2670, 'helpr_delivers', 500, 3)`,
  [BUYER, SHOP], "shop_orders_premium_rule"), "a v2 Helpr order with the items-only fee is refused");
ok(await insertV2(2000, v2fee(2000, 1650), 1650, 7).then(() => true, () => false), "a v2 Helpr order past 5 miles at today's price passes");
ok(await refuses(db, `INSERT INTO public.shop_orders (buyer_id, shop_id, items_cents, premium_cents, total_cents, fulfillment,
  delivery_cents, delivery_miles, delivery_price_rule) VALUES ($1, $2, 2000, 170, 2670, 'helpr_delivers', 500, 3, 'v1_per_mile')`,
  [BUYER, SHOP], "shop_orders_fulfillment"), "a v1 Helpr order at $5 is refused (v1 keeps the old price)");
ok(await refuses(db, `INSERT INTO public.shop_orders (buyer_id, shop_id, items_cents, premium_cents, total_cents, delivery_price_rule)
  VALUES ($1, $2, 2000, 170, 2170, 'v3')`, [BUYER, SHOP], "shop_orders_delivery_price_rule"), "an unknown rule is refused");
ok(await refuses(db, `INSERT INTO public.shop_orders (buyer_id, shop_id, items_cents, premium_cents, total_cents)
  VALUES ($1, $2, 2000, 195, 2195)`, [BUYER, SHOP], "shop_orders_premium_rule"), "a v2 pickup order keeps the items-only fee");

// 4. The order's freeze. Drop-offs: NEAR estimates under 5 road miles; MID past 5.
const est = async ([lat, lng]) =>
  (await one(db, "SELECT greatest(1, public.declutter_road_miles($1, $2, $3, $4)) AS m", [PLAT, PLNG, lat, lng])).m;
const NEAR = [30.2400, -92.0300];
const MID = [30.3200, -92.0200];
const nearMiles = await est(NEAR);
const midMiles = await est(MID);
ok(nearMiles <= 5 && midMiles > 5 && midMiles <= 50, `fixture: near ${nearMiles} mi (<= 5), mid ${midMiles} mi (> 5)`);
const setHelpr = async (oid, [lat, lng]) => {
  try {
    return (await one(db, `SELECT public.shop_set_order_helpr_delivery($1, $2, '100 Main St', NULL, 'Lafayette', '70501', $3, $4) AS r`,
      [oid, BUYER, lat, lng])).r;
  } catch (e) {
    return { error: String(e.message) };
  }
};
const row = (oid) => one(db, "SELECT * FROM public.shop_orders WHERE id = $1", [oid]);
try {
  const v2near = NEW_IDS[0] ?? id(600);
  const r1 = await setHelpr(v2near, NEAR);
  const o1 = await row(v2near);
  ok(r1?.delivery_cents === 500 && o1?.delivery_cents === 500, `v2 within 5 miles freezes $5 (${r1?.delivery_cents ?? r1?.error})`);
  ok(o1?.premium_cents === v2fee(1000, 500) && r1?.premium_cents === v2fee(1000, 500),
    `v2 fee = round((items + delivery) x 5%) + 70c = ${v2fee(1000, 500)} (${o1?.premium_cents})`);
  ok(o1?.total_cents === 1000 + v2fee(1000, 500) + 500 && r1?.total_cents === o1?.total_cents, `the total moves with the fee (${o1?.total_cents})`);
  const v2mid = NEW_IDS[1] ?? id(601);
  const r2 = await setHelpr(v2mid, MID);
  ok(r2?.delivery_cents === 600 + 150 * midMiles, `v2 past 5 miles keeps today's price while no shop ships (${r2?.delivery_cents ?? r2?.error})`);
  ok((await row(v2mid))?.premium_cents === v2fee(1000, 600 + 150 * midMiles), "and its fee is on items + delivery");
  const r3 = await setHelpr(OLD_OPEN, NEAR);
  const o3 = await row(OLD_OPEN);
  ok(r3?.delivery_cents === 600 + 150 * nearMiles, `a v1 order frozen before the migration keeps the old price (${r3?.delivery_cents ?? r3?.error})`);
  ok(o3?.premium_cents === 220 && r3?.premium_cents === 220 && o3?.total_cents === 3220 + 600 + 150 * nearMiles,
    "a v1 order keeps its items-only fee and old total + delivery");
  ok((await setHelpr(NEW_IDS[2] ?? id(602), [29.9511, -90.0715]))?.error?.includes("delivery_too_far"), "past 50 miles is still refused");
} catch (e) {
  ok(false, `freeze: ${e.message}`);
}

// 5. The quote.
const quote = async ([lat, lng]) => {
  try {
    return (await one(db, "SELECT public.shop_helpr_delivery_quote($1, $2, $3) AS q", [SHOP, lat, lng])).q;
  } catch (e) {
    return { error: String(e.message) };
  }
};
const qn = await quote(NEAR);
ok(qn?.delivery_cents === 500 && qn?.delivery_miles === nearMiles, `quote within 5 miles: $5 (${qn?.delivery_cents ?? qn?.error})`);
const qm = await quote(MID);
ok(qm?.delivery_cents === 600 + 150 * midMiles, `quote past 5 miles: today's price (${qm?.delivery_cents ?? qm?.error})`);
ok(qn?.route !== undefined, "the quote still names an unrouted pair for routing");

// 6. The Helpr fee and pay.
const feeFor = async (kind, ref, pay) =>
  (await one(db, "SELECT public.helpr_task_fee_cents_for($1, $2, $3) AS f", [kind, ref, pay]))?.f;
try {
  const v2near = NEW_IDS[0] ?? id(600);
  ok((await feeFor("shop_delivery", v2near, 500)) === 0, "a v2 shop delivery takes no Helpr fee");
  ok((await feeFor("shop_delivery", OLD, oldDelivery)) === Math.round(oldDelivery * 0.05) + 70, "a v1 shop delivery keeps the fee");
  ok((await feeFor("shop_delivery", NEW_IDS[2] ?? id(602), 500)) === 95, "a v2 order that is not a Helpr delivery takes the fee");
  ok((await feeFor("declutter_delivery", v2near, 1200)) === 130, "a Declutter task keeps the fee (same id, other kind)");
  ok((await feeFor(null, v2near, 1200)) === 130 && (await feeFor("shop_delivery", id(999), 1200)) === 130,
    "a NULL kind or an unknown order takes the fee");
  ok((await feeFor("shop_delivery", null, 1200)) === 130, "a NULL order takes the fee");
  for (const pay of [100, 750, 1200, 4000, 15000]) {
    ok((await feeFor("declutter_delivery", id(1), pay)) === (await one(db, "SELECT public.helpr_task_fee_cents($1) AS f", [pay])).f,
      `Declutter fee at ${pay}c = helpr_task_fee_cents`);
  }
  const mk = async (kind, src, pay) => (await one(db, `SELECT public.helpr_task_create($1, $2, 'small', 'Order', 'Lafayette', 'a', 30, -92,
    'Lafayette', 'b', 30.1, -92.1, 3, $3, $4, $5, now() + interval '1 day', now() + interval '2 days', false) AS t`,
    [kind, src, pay, BUYER, OWNER])).t;
  const tNew = await mk("shop_delivery", v2near, 500);
  const tOld = await mk("shop_delivery", OLD, oldDelivery);
  const tDec = await mk("declutter_delivery", id(777), 1200);
  const fee = async (t) => (await one(db, "SELECT fee_cents FROM public.helpr_tasks WHERE id = $1", [t])).fee_cents;
  ok((await fee(tNew)) === 0, "helpr_task_create: a v2 shop task's fee is 0");
  ok((await fee(tOld)) === Math.round(oldDelivery * 0.05) + 70, "helpr_task_create: a v1 shop task keeps the fee");
  ok((await fee(tDec)) === 130, "helpr_task_create: a Declutter task keeps the fee");
  await db.query("UPDATE public.helpr_tasks SET status = 'delivered', helpr_id = $1 WHERE id IN ($2, $3)", [HELPR, tNew, tOld]);
  await db.query("SELECT public.helpr_task_confirm($1, 'auto', NULL)", [tNew]);
  await db.query("SELECT public.helpr_task_confirm($1, 'auto', NULL)", [tOld]);
  const paid = async (t) => (await one(db, "SELECT amount_cents FROM public.helpr_task_payouts WHERE task_id = $1", [t]))?.amount_cents;
  ok((await paid(tNew)) === 500, `the Helpr is paid the whole $5 (${await paid(tNew)})`);
  ok((await paid(tOld)) === Math.floor((oldDelivery - (Math.round(oldDelivery * 0.05) + 70)) / 100) * 100,
    `a v1 shop delivery pays as before (${await paid(tOld)})`);

  // 7. A paid Declutter raise: the fee stays on the original pay; the notice keeps the 1027 words.
  const DORD = id(801), RAISE = id(802);
  await db.query("INSERT INTO public.declutter_orders VALUES ($1, $2)", [DORD, BUYER]);
  await db.query(`INSERT INTO public.declutter_delivery_raises (id, order_id, task_id, status, raise_cents, total_cents,
    stripe_checkout_session_id) VALUES ($1, $2, $3, 'open', 300, 300, 'cs_1')`, [RAISE, DORD, tDec]);
  const rp = (await one(db, "SELECT public.declutter_delivery_raise_paid($1, $2, 'cs_1', 'pi_1', 300, false) AS r", [RAISE, DORD])).r;
  const td = await one(db, "SELECT pay_cents, fee_cents, raised_cents FROM public.helpr_tasks WHERE id = $1", [tDec]);
  ok(rp?.result === "applied" && td.pay_cents === 1500 && td.raised_cents === 300 && td.fee_cents === 130 && rp.fee_cents === 130,
    `a paid Declutter raise keeps the fee on the original pay (${JSON.stringify(td)})`);
  // A second raise: the fee still reads the ORIGINAL pay (1200), never the raised pay (1500).
  const RAISE2 = id(803);
  await db.query(`INSERT INTO public.declutter_delivery_raises (id, order_id, task_id, status, raise_cents, total_cents,
    stripe_checkout_session_id) VALUES ($1, $2, $3, 'open', 200, 200, 'cs_2')`, [RAISE2, DORD, tDec]);
  const rp2 = (await one(db, "SELECT public.declutter_delivery_raise_paid($1, $2, 'cs_2', 'pi_2', 200, false) AS r", [RAISE2, DORD])).r;
  const td2 = await one(db, "SELECT pay_cents, fee_cents, raised_cents FROM public.helpr_tasks WHERE id = $1", [tDec]);
  ok(rp2?.result === "applied" && td2.pay_cents === 1700 && td2.raised_cents === 500 && td2.fee_cents === 130 && rp2.fee_cents === 130,
    `a second raise still takes the fee on the original pay only (${JSON.stringify(td2)})`);
  const note = (await one(db, "SELECT message FROM public.notifications WHERE title = 'Delivery pay raised'"))?.message ?? "";
  ok(process.env.NEW_MIGRATION === "skip" || note.includes("the raise comes back with what you paid for delivery."),
    "the raise notice keeps 20261027172503's words");
} catch (e) {
  ok(false, `fees and pay: ${e.message}`);
}

// 8. Untouched.
ok((await srcOf("declutter_delivery_price_cents")) === declutterPriceBefore, "declutter_delivery_price_cents is untouched");
ok((await srcOf("helpr_task_fee_cents")) === jobsFeeBefore, "helpr_task_fee_cents (the Jobs/Declutter fee) is untouched");
ok((await one(db, "SELECT public.declutter_delivery_price_cents(4, ARRAY['small']) AS c")).c === 1200, "Declutter 4 mi small is still $12");

// 9. The platform margin sweep: premium - card fee (2.9% + 30c on the whole charge), tax at 15% on items + fee.
try {
  const sweep = await one(db, `
    WITH c AS (
      SELECT i AS items, m, public.shop_helpr_delivery_price_cents(m, 0, false) AS d
        FROM generate_series(100, 100000, 100) i, generate_series(1, 50) m
    ), f AS (
      SELECT items, m, d, round((items + d) * 0.05)::integer + 70 AS premium FROM c
    ), t AS (
      SELECT *, ceil((items + premium) * 0.15)::integer AS tax FROM f
    )
    SELECT count(*) AS n, min(premium - public.declutter_card_fee_estimate(items + premium + d + tax)) AS worst,
           count(*) FILTER (WHERE premium <> public.declutter_buyer_fee_cents_ship(items, d)) AS not_ship_rule
      FROM t`);
  ok(Number(sweep.n) === 1000 * 50, `sweep covers items $1 to $1,000 x 1 to 50 miles (${sweep.n})`);
  ok(Number(sweep.worst) >= 0, `the platform margin is never negative (worst ${sweep.worst}c)`);
  ok(Number(sweep.not_ship_rule) === 0, "the v2 fee is the shipping fee rule (declutter_buyer_fee_cents_ship) everywhere");
} catch (e) {
  ok(false, `sweep: ${e.message}`);
}

// 10. Grants.
try {
  for (const [fn, sig] of [["helpr_task_fee_cents_for", "text, uuid, integer"],
    ["shop_set_order_helpr_delivery", "uuid, uuid, text, text, text, text, numeric, numeric"],
    ["shop_helpr_delivery_quote", "uuid, numeric, numeric"], ["helpr_task_create",
      "text, uuid, text, text, text, text, numeric, numeric, text, text, numeric, numeric, integer, integer, uuid, uuid, timestamptz, timestamptz, boolean"],
    ["declutter_delivery_raise_paid", "uuid, uuid, text, text, integer, boolean"]]) {
    const g = await one(db, `SELECT has_function_privilege('authenticated', 'public.${fn}(${sig})', 'EXECUTE') AS a,
      has_function_privilege('anon', 'public.${fn}(${sig})', 'EXECUTE') AS n,
      has_function_privilege('service_role', 'public.${fn}(${sig})', 'EXECUTE') AS s`);
    ok(!g.a && !g.n && g.s, `${fn}: service role only`);
  }
  const p = await one(db, `SELECT has_function_privilege('anon', 'public.shop_helpr_delivery_price_cents(integer, integer, boolean)', 'EXECUTE') AS n,
    has_function_privilege('authenticated', 'public.shop_helpr_delivery_price_cents(integer, integer, boolean)', 'EXECUTE') AS a`);
  ok(!p.n && p.a, "the price function: not anon; authenticated as declutter_delivery_price_cents");
} catch (e) {
  ok(false, `grants: ${e.message}`);
}

console.log(failures === 0 ? "ALL PASS" : `${failures} FAILED`);
process.exit(failures === 0 ? 0 : 1);
