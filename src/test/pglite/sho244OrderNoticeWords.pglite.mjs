#!/usr/bin/env node
/**
 * PGlite proof for 20261216120200_sho244_order_notice_words.sql (SHO-244 + SHO-222).
 *
 *   node src/test/pglite/sho244OrderNoticeWords.pglite.mjs                     # ALL PASS (migration 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/sho244OrderNoticeWords.pglite.mjs  # RED: the old date-only words
 *
 * 1. The shop's "New order" names the first item and count (" and more" for more lines), the ready day, what the shop
 *    gets (its items plus its own delivery fee) and the answer-by weekday and time in Louisiana time.
 * 2. "Order accepted" says where to look next, by how the order is handed over.
 * 3. Nothing else moves: the hold, accept_by and the charge are the same as before.
 * The functions start as their newest definitions before this migration (20261203155133 shop_mark_order_held,
 * 20261206193851 shop_order_captured); the schema and stubs are shopsReadyDateBoundsTheAnswer.pglite.mjs's, plus the
 * columns and calls shop_order_captured reads.
 */
import os from "node:os";
import { readFileSync } from "node:fs";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG_DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const THIS = process.env.MIGRATION_PATH ?? MIG_DIR + "20261216120200_sho244_order_notice_words.sql";
const skip = process.env.NEW_MIGRATION === "skip";
let failures = 0;
const check = (ok, name, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${!ok && detail ? `  (${detail})` : ""}`); if (!ok) failures++; };
const U = (n) => `9b0b9b0c-0000-0000-0000-${String(n).padStart(12, "0")}`;
const BUYER = U(1), SELLER = U(2), SHOP = U(3);
function fnFrom(file, name) {
  const t = readFileSync(MIG_DIR + file, "utf8");
  const s = t.lastIndexOf(`CREATE OR REPLACE FUNCTION public.${name}(`);
  const tag = t.slice(s).match(/\nAS (\$[a-z_]*\$)/)[1];
  const open = t.indexOf(`\nAS ${tag}`, s) + 4 + tag.length;
  return t.slice(s, t.indexOf(`\n${tag}`, open) + 1 + tag.length) + ";";
}
const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $f$ SELECT nullif(current_setting('test.uid', true), '')::uuid $f$;
CREATE TABLE public.shops (id uuid PRIMARY KEY, owner_id uuid, name text, daily_order_cap smallint, hidden_at timestamptz);
CREATE TABLE public.profiles (user_id uuid PRIMARY KEY, ban_status text, auto_suspended_until timestamptz,
  onboarding_fee_paid boolean, onboarding_fee_charged_at timestamptz);
CREATE TABLE public.shop_items (id uuid PRIMARY KEY, title text, stock_count integer, updated_at timestamptz,
  preorder_ready_by date, preorder_goal_missed_at timestamptz, preorder_goal_by date, preorder_cap integer);
CREATE TABLE public.shop_item_variants (id uuid PRIMARY KEY, stock_count integer, updated_at timestamptz);
CREATE TABLE public.shop_cottage_settings (id boolean PRIMARY KEY DEFAULT true, cap_cents bigint);
CREATE TABLE public.shop_orders (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), shop_id uuid, buyer_id uuid, seller_id uuid,
  status text, close_reason text, closed_at timestamptz, ready_date date, stripe_checkout_session_id text,
  stripe_payment_intent_id text, payment_livemode boolean, items_cents integer DEFAULT 1000, premium_cents integer DEFAULT 0,
  delivery_cents integer DEFAULT 0, tax_cents integer DEFAULT 0, total_cents integer, gift_cents integer DEFAULT 0,
  setup_fee_cents integer DEFAULT 0, setup_fee_state text, held_at timestamptz, accept_by timestamptz, accepted_at timestamptz,
  captured_at timestamptz, preorder_item_id uuid, fulfillment text DEFAULT 'pickup', helpr_unfilled_at timestamptz,
  handover_mode text DEFAULT 'in_person', created_at timestamptz DEFAULT now(),
  capture_last_error text, card_fee_cents integer, payment_plan text DEFAULT 'full_hold', balance_cents integer,
  is_digital boolean DEFAULT false, is_seed boolean DEFAULT false);
CREATE TABLE public.shop_order_lines (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid, item_id uuid, variant_id uuid,
  title text, kind text, quantity integer, line_cents integer, at_buyer boolean DEFAULT false);
CREATE TABLE public.shop_cottage_sales (owner_id uuid, source_ref uuid UNIQUE, amount_cents integer, is_seed boolean);
CREATE FUNCTION public.declutter_card_fee_estimate(integer) RETURNS integer LANGUAGE sql AS 'SELECT 30';
CREATE FUNCTION public.shop_delivery_open_task(uuid) RETURNS void LANGUAGE sql AS 'SELECT NULL::void';
CREATE FUNCTION public.log_cron_defect(text, text, text, jsonb DEFAULT NULL) RETURNS void LANGUAGE sql AS 'SELECT NULL::void';
CREATE TABLE public.shop_handovers (order_id uuid, ready_at timestamptz);
CREATE TABLE public.notices (user_id uuid, title text, message text);
CREATE FUNCTION public.require_feature(text) RETURNS void LANGUAGE sql AS 'SELECT NULL::void';
CREATE FUNCTION public.is_caller_banned() RETURNS boolean LANGUAGE sql AS 'SELECT false';
CREATE FUNCTION public.shop_owner_sell_block_reason(uuid) RETURNS text LANGUAGE sql AS 'SELECT NULL::text';
CREATE FUNCTION public.are_users_blocked(uuid, uuid) RETURNS boolean LANGUAGE sql AS 'SELECT false';
CREATE FUNCTION public.shop_day_count(uuid, date, text[]) RETURNS integer LANGUAGE sql AS 'SELECT 0';
CREATE FUNCTION public.shop_cottage_sales_cents(uuid) RETURNS bigint LANGUAGE sql AS 'SELECT 0::bigint';
CREATE FUNCTION public.shop_local_today() RETURNS date LANGUAGE sql STABLE AS $f$ SELECT (now() AT TIME ZONE 'America/Chicago')::date $f$;
CREATE FUNCTION public.shop_order_is_service(p uuid) RETURNS boolean LANGUAGE sql AS
  $f$ SELECT EXISTS (SELECT 1 FROM public.shop_order_lines l WHERE l.order_id = p AND (l.kind = 'service' OR l.at_buyer)) $f$;
CREATE FUNCTION public.shop_owe_shop(uuid) RETURNS integer LANGUAGE sql AS 'SELECT 1000';
CREATE FUNCTION public.shop_give_strike(uuid, text, text, uuid) RETURNS void LANGUAGE sql AS 'SELECT NULL::void';
CREATE FUNCTION public.shop_lock_open_charged_order(p uuid, b boolean) RETURNS public.shop_orders LANGUAGE sql AS
  $f$ SELECT * FROM public.shop_orders WHERE id = p $f$;
CREATE FUNCTION public.declutter_notify(p_user uuid, p_type text, p_title text, p_message text, p_link text, p_other uuid DEFAULT NULL)
RETURNS void LANGUAGE sql AS $f$ INSERT INTO public.notices VALUES (p_user, p_title, p_message) $f$;
INSERT INTO public.shops (id, owner_id, name) VALUES ('${SHOP}', '${SELLER}', 'Pie Shop');
INSERT INTO public.profiles (user_id) VALUES ('${BUYER}'), ('${SELLER}');
`);
await db.exec(fnFrom("20261203155133_shops_ready_date_bounds_the_answer.sql", "shop_mark_order_held"));
await db.exec(fnFrom("20261206193851_shops_capture_falls_back_to_pickup.sql", "shop_order_captured"));
if (!skip) {
  const mig = readFileSync(THIS, "utf8");
  for (let k = 1; k <= 3; k++) await db.exec(mig);
}
const q = async (s) => (await db.query(s)).rows;
const TODAY = "public.shop_local_today()";
let n = 0;
const awaiting = async (readyExpr, cols = {}) => {
  n += 1;
  const id = (await q(`INSERT INTO public.shop_orders (shop_id, buyer_id, seller_id, status, ready_date, stripe_checkout_session_id, items_cents, delivery_cents, fulfillment)
    VALUES ('${SHOP}', '${BUYER}', '${SELLER}', 'awaiting_hold', ${readyExpr}, 'cs_${n}', ${cols.items ?? 2400}, ${cols.delivery ?? 0}, '${cols.fulfillment ?? "pickup"}') RETURNING id`))[0].id;
  for (const [title, qty, kind] of cols.lines ?? [["Pecan pralines", 2, "made"]]) {
    await q(`INSERT INTO public.shop_order_lines (order_id, title, kind, quantity, line_cents) VALUES ('${id}', '${title}', '${kind}', ${qty}, 1200)`);
  }
  return id;
};
const hold = async (oid) => (await q(`SELECT public.shop_mark_order_held(o.stripe_checkout_session_id, 'pi_' || o.id, o.items_cents + o.delivery_cents, 0, false) AS r
  FROM public.shop_orders o WHERE o.id = '${oid}'`))[0].r;
const newOrder = async () => (await q(`SELECT message FROM public.notices WHERE user_id = '${SELLER}' AND title = 'New order'`)).map((r) => r.message);
try {
  const one = await awaiting(`${TODAY} + 5`);
  const r1 = await hold(one);
  check(r1.result === "held", "the hold goes through as before", JSON.stringify(r1));
  const [o1] = await q(`SELECT accept_by, to_char(accept_by AT TIME ZONE 'America/Chicago', 'FMDy') AS wd,
    to_char(accept_by AT TIME ZONE 'America/Chicago', 'FMHH12:MI AM') AS tm, to_char(ready_date, 'FMMonth FMDD') AS day,
    accept_by > now() + interval '23 hours' AS full_day, status, total_cents FROM public.shop_orders WHERE id = '${one}'`);
  check(o1.status === "held" && o1.full_day === true && o1.total_cents === 2400, "status, the 24-hour window and the total are unchanged", JSON.stringify(o1));
  let words = await newOrder();
  check(words[0] === `New order: 2 × "Pecan pralines" for ${o1.day}, $24.00 for you. Accept or decline by ${o1.wd} ${o1.tm}, or it's cancelled and the buyer isn't charged.`,
    "SHO-244: New order names the item, the day, the shop's amount and the answer-by time", words[0]);

  const two = await awaiting(TODAY, { fulfillment: "shop_delivers", delivery: 500, lines: [["Candle", 1, "made"], ["Soap", 3, "made"]] });
  await hold(two);
  words = await newOrder();
  check(words.some((m) => /^New order: \d × "(Candle|Soap)" and more for .+, \$29\.00 for you\. Accept or decline by \w{3} \d{1,2}:\d{2} [AP]M, or it's cancelled and the buyer isn't charged\.$/.test(m)),
    "SHO-244: more lines read ' and more'; the shop's own delivery fee is in its amount; a same-day order's time is the end of the day", JSON.stringify(words));

  // 2. Order accepted: what happens next, by how it's handed over.
  const accepted = async (fulfillment, kind = "made") => {
    const id = await awaiting(`${TODAY} + 3`, { fulfillment, lines: [["Thing", 1, kind]] });
    await q(`UPDATE public.shop_orders SET status = 'accepted', total_cents = 2500 WHERE id = '${id}'`);
    await q(`SELECT public.shop_order_captured('${id}', 80)`);
    return (await q(`SELECT n.message FROM public.notices n WHERE n.user_id = '${BUYER}' AND n.title = 'Order accepted' ORDER BY ctid DESC LIMIT 1`))[0]?.message ?? "";
  };
  check((await accepted("pickup")).endsWith("and your card was charged $25.00. Open Shops > Orders to see where to pick it up."), "pickup: where to pick it up");
  check((await accepted("shop_delivers")).endsWith(" The shop brings it to you. Open Shops > Orders for the details."), "shop delivery: the shop brings it");
  check((await accepted("helpr_delivers")).endsWith(" A Helpr brings it to you. Open Shops > Orders to follow it."), "Helpr delivery: a Helpr brings it");
  check((await accepted("pickup", "service")).endsWith(" Open Shops > Orders for the details."), "service: the details");
  const [cap] = await q(`SELECT count(*)::int AS n FROM public.shop_orders WHERE captured_at IS NOT NULL AND card_fee_cents = 80`);
  check(cap.n === 4, "each capture records its card fee as before", JSON.stringify(cap));
} catch (e) { check(false, `threw: ${e.message}`); }
console.log(failures ? `\n${failures} FAIL` : "\nALL PASS");
process.exit(failures ? 1 : 0);
