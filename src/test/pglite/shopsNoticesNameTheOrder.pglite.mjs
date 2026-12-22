#!/usr/bin/env node
/**
 * PGlite proof for 20261221210904_shops_notices_name_and_open_the_order.sql (SHO-488 + SHO-489).
 *
 *   node src/test/pglite/shopsNoticesNameTheOrder.pglite.mjs                     # ALL PASS (migration 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/shopsNoticesNameTheOrder.pglite.mjs  # RED: no item, bare list link
 *
 * 1. New order, Order accepted, Your order is ready, Order cancelled by the shop and Payment sent quote the item, and
 *    the buyer's name the shop.
 * 2. Each opens its own order: '/shops/orders?order=<id>' or '/shops/dashboard?order=<id>'.
 * 3. shops_admin_set_hidden is patched where it stands, whichever version is there, and stays bare-free on a re-run.
 * The functions start as their newest definitions before this migration; the schema and stubs are
 * sho244OrderNoticeWords.pglite.mjs's, plus the columns the later steps read.
 */
import os from "node:os";
import { readFileSync } from "node:fs";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG_DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const THIS = process.env.MIGRATION_PATH ?? MIG_DIR + "20261221210904_shops_notices_name_and_open_the_order.sql";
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
  full_name text, first_name text, last_name text, onboarding_fee_paid boolean, onboarding_fee_charged_at timestamptz);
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
  handover_mode text DEFAULT 'in_person', decline_reason text, created_at timestamptz DEFAULT now(),
  capture_last_error text, card_fee_cents integer, payment_plan text DEFAULT 'full_hold', balance_cents integer,
  is_digital boolean DEFAULT false, is_seed boolean DEFAULT false);
CREATE TABLE public.shop_order_lines (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid, item_id uuid, variant_id uuid,
  title text, kind text, quantity integer, line_cents integer, at_buyer boolean DEFAULT false,
  n serial, created_at timestamptz DEFAULT clock_timestamp());
CREATE TABLE public.shop_cottage_sales (owner_id uuid, source_ref uuid UNIQUE, amount_cents integer, is_seed boolean);
CREATE FUNCTION public.declutter_card_fee_estimate(integer) RETURNS integer LANGUAGE sql AS 'SELECT 30';
CREATE FUNCTION public.shop_delivery_open_task(uuid) RETURNS void LANGUAGE sql AS 'SELECT NULL::void';
CREATE FUNCTION public.log_cron_defect(text, text, text, jsonb DEFAULT NULL) RETURNS void LANGUAGE sql AS 'SELECT NULL::void';
CREATE TABLE public.shop_handovers (order_id uuid PRIMARY KEY, ready_at timestamptz, ready_photo_path text, confirmed_at timestamptz, problem_at timestamptz);
CREATE FUNCTION public.declutter_notice_ref(uuid) RETURNS void LANGUAGE sql AS 'SELECT NULL::void';
CREATE FUNCTION public.job_visit_first_name(uuid, text) RETURNS text LANGUAGE sql AS $f$ SELECT 'Ana' $f$;
CREATE TABLE public.shop_refunds (id uuid DEFAULT gen_random_uuid(), order_id uuid, refund_cents integer);
CREATE TABLE public.shop_payouts (id uuid DEFAULT gen_random_uuid(), order_id uuid, amount_cents integer);
CREATE FUNCTION public.shop_write_refund(p uuid, w text, n text) RETURNS public.shop_refunds LANGUAGE sql AS
  $f$ INSERT INTO public.shop_refunds (order_id, refund_cents) VALUES (p, 2500) RETURNING * $f$;
CREATE FUNCTION public.shop_return_stock(uuid) RETURNS void LANGUAGE sql AS 'SELECT NULL::void';
CREATE FUNCTION public.contact_leak_reason(text) RETURNS text LANGUAGE sql AS 'SELECT NULL::text';
CREATE FUNCTION public.shops_admin_set_hidden(p_order uuid) RETURNS void LANGUAGE plpgsql AS $f$
DECLARE o public.shop_orders;
BEGIN
  SELECT * INTO o FROM public.shop_orders WHERE id = p_order;
  PERFORM public.declutter_notify(o.buyer_id, 'payment', 'Hidden', 'x', '/shops/orders', o.seller_id);
END $f$;
CREATE TABLE public.notices (n serial, user_id uuid, title text, message text, link text);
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
RETURNS void LANGUAGE sql AS $f$ INSERT INTO public.notices (user_id, title, message, link) VALUES (p_user, p_title, p_message, p_link) $f$;
INSERT INTO public.shops (id, owner_id, name) VALUES ('${SHOP}', '${SELLER}', 'Pie Shop');
INSERT INTO public.profiles (user_id) VALUES ('${BUYER}'), ('${SELLER}');
`);
await db.exec("SET check_function_bodies = off");
await db.exec(fnFrom("20261217023052_shops_order_notices_retire.sql", "shop_mark_order_held"));
await db.exec(fnFrom("20261217025000_shops_captured_words_name_the_gift.sql", "shop_order_captured"));
await db.exec(fnFrom("20261112081213_shops_notice_words_s011_s017.sql", "shops_mark_ready"));
await db.exec(fnFrom("20261112200351_shops_card_cost_words.sql", "shops_shop_cancel_order"));
await db.exec(fnFrom("20261217013358_shops_payout_notice_words.sql", "shop_payout_sent_notice"));
await db.exec("CREATE TRIGGER pay AFTER INSERT ON public.shop_payouts FOR EACH ROW EXECUTE FUNCTION public.shop_payout_sent_notice()");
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
  await q(`UPDATE public.shop_order_lines SET created_at = now() + n * interval '1 second' WHERE order_id = '${id}'`);
  return id;
};
const hold = async (oid) => (await q(`SELECT public.shop_mark_order_held(o.stripe_checkout_session_id, 'pi_' || o.id, o.items_cents + o.delivery_cents, 0, false) AS r
  FROM public.shop_orders o WHERE o.id = '${oid}'`))[0].r;
const last = async (title) => (await q(`SELECT message, link FROM public.notices WHERE title = '${title}' ORDER BY n DESC LIMIT 1`))[0] ?? { message: "", link: "" };
const says = (n, id, page, words, name) => {
  check(n.message.startsWith(words) || new RegExp(`^${words}`).test(n.message), `SHO-489: ${name} names the order`, n.message);
  check(n.link === `/shops/${page}?order=${id}`, `SHO-488: ${name} opens its order`, n.link);
};
try {
  await q(`UPDATE public.profiles SET full_name = 'Ana Pierre' WHERE user_id = '${BUYER}'`);
  const id = await awaiting(`${TODAY} + 3`, { lines: [["Pecan pralines", 2, "made"], ["Soap", 1, "made"], ["Candle", 1, "made"]] });
  const what = '2 × "Pecan pralines" and 2 more';
  const [{ day }] = await q(`SELECT to_char(ready_date, 'FMMonth FMDD') AS day FROM public.shop_orders WHERE id = '${id}'`);
  await hold(id);
  says(await last("New order"), id, "dashboard", `.+ ordered ${what} for .+ \\(\\$24\\.00 for you\\)\\. Accept or decline by \\w{3} \\d`, "New order");
  await q(`UPDATE public.shop_orders SET status = 'accepted', total_cents = 2500 WHERE id = '${id}'`);
  await q(`SELECT public.shop_order_captured('${id}', 80)`);
  says(await last("Order accepted"), id, "orders", `Pie Shop accepted your order of ${what} for ${day}. Your card was charged $25.00. Open Shops > Orders`, "Order accepted");
  await q(`SELECT set_config('test.uid', '${SELLER}', false)`);
  await q(`SELECT public.shops_mark_ready('${id}', NULL)`);
  says(await last("Your order is ready"), id, "orders", `Pie Shop: Your order of ${what} for ${day} is ready to pick up`, "Ready");
  await q(`INSERT INTO public.shop_payouts (order_id, amount_cents) VALUES ('${id}', 2300)`);
  says(await last("Payment sent"), id, "dashboard", `$23.00 for your order of ${what} (${day}) is on its way to your bank.`, "Payment sent");
  await q(`SELECT public.shops_shop_cancel_order('${id}', 'Oven broke')`);
  const gone = await last("Order cancelled by the shop");
  says(gone, id, "orders", `Pie Shop: your order of ${what} for ${day} was cancelled by the shop. All $25.00`, "Cancelled by the shop");
  check(gone.message.endsWith("Their note: Oven broke"), "the shop's own note still ends the notice", gone.message);
  check((await last("Order cancelled")).link === `/shops/dashboard?order=${id}`, "SHO-488: the shop's own cancel notice opens the order");
  await q(`SELECT public.shops_admin_set_hidden('${id}')`);
  check((await last("Hidden")).link === `/shops/orders?order=${id}`, "SHO-488: the hidden-shop notice is patched in place");
  const [none] = skip ? [{ w: "" }] : await q(`SELECT public.shop_order_item_words(gen_random_uuid()) || public.shop_order_shop_words(gen_random_uuid()) AS w`);
  check(none.w === '"Shops order"The shop', "an order with no lines or shop still reads as words", none.w);
  const [acl] = skip ? [{ a: true }] : await q(`SELECT has_function_privilege('authenticated', 'public.shop_order_item_words(uuid)', 'EXECUTE')
    OR has_function_privilege('anon', 'public.shop_order_shop_words(uuid)', 'EXECUTE') AS a`);
  check(acl.a === false, "members cannot call the wording helpers");
} catch (e) { check(false, `threw: ${e.message}`); }
console.log(failures ? `\n${failures} FAIL` : "\nALL PASS");
process.exit(failures ? 1 : 0);
