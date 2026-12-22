#!/usr/bin/env node
/**
 * PGlite proof for SHO-328 + SHO-350: 20261221210901_shops_custom_order_where_and_reopened.sql, applied 3x.
 *   A custom service priced "at the buyer's place" freezes at_buyer on its order line, so the pickup address is refused;
 *   an order that falls through stamps reopened_at on its request while the price is good, and a new order clears it.
 *
 *   node src/test/pglite/shopsCustomOrderWhere.pglite.mjs                     # ALL PASS
 *   NEW_MIGRATION=skip node src/test/pglite/shopsCustomOrderWhere.pglite.mjs  # RED: the bodies before it
 *
 * World: shops_quote_custom_request, shops_order_custom_quote, shops_my_custom_requests, the reopen and accepted
 * triggers, shop_order_line_snapshot_tax_kind and shops_order_pickup_address VERBATIM. member_display_name VERBATIM. Stubbed: tables cut to the
 * columns read; auth.uid() from a setting; every gate, fee, statement and limit helper is a fixed stub.
 */
import os from "node:os";
import { readFileSync } from "node:fs";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const FIX = "20261221210901_shops_custom_order_where_and_reopened.sql";
const skip = process.env.NEW_MIGRATION === "skip";

let failures = 0;
const check = (ok, name, got) => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok || got === undefined ? "" : ` -> ${typeof got === "string" ? got : JSON.stringify(got)}`}`);
  if (!ok) failures++;
};
function fnFrom(file, name) {
  const t = readFileSync(DIR + file, "utf8");
  const s = t.lastIndexOf(`CREATE OR REPLACE FUNCTION public.${name}(`);
  const tag = t.slice(s).match(/\n\s*AS (\$[a-z_]*\$)/)[1];
  const open = t.indexOf(`AS ${tag}`, s) + tag.length + 3;
  return `${t.slice(s, t.indexOf(tag, open) + tag.length)};`;
}
const U = (n) => `5a0b5a0c-0000-4000-8000-${String(n).padStart(12, "0")}`;
const BUYER = U(1), SELLER = U(2), SHOP = U(3);
const db = new PGlite();
// Sunday 2026-12-06. The shop fills orders Monday to Saturday.
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $f$ SELECT nullif(current_setting('test.uid', true), '')::uuid $f$;
CREATE TABLE public.shops (id uuid PRIMARY KEY, owner_id uuid, name text, daily_order_cap smallint, hidden_at timestamptz,
  paused boolean DEFAULT false, custom_orders text DEFAULT 'full_hold', cancel_policy text DEFAULT 'flexible');
CREATE TABLE public.shop_hours (shop_id uuid, weekday smallint);
CREATE TABLE public.shop_item_subtypes (slug text PRIMARY KEY, kind text, tax_kind text);
INSERT INTO public.shop_item_subtypes VALUES ('woodwork', 'made', NULL), ('fabric_cleaning', 'service', 'fabric_cleaning');
CREATE TABLE public.shop_custom_requests (id uuid PRIMARY KEY, shop_id uuid, buyer_id uuid, status text,
  description text DEFAULT 'A bench', wanted_date date, quote_cents integer, quote_note text, subtype text, statements text[],
  statements_at timestamptz, quoted_at timestamptz, expires_at timestamptz, updated_at timestamptz, closed_at timestamptz,
  order_id uuid, payment_plan text DEFAULT 'full_hold', closed_reason text, ready_from date, created_at timestamptz DEFAULT now());
CREATE TABLE public.shop_cottage_confirmations (owner_id uuid, limit_year integer);
CREATE TABLE public.shop_orders (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), shop_id uuid, buyer_id uuid, seller_id uuid,
  status text DEFAULT 'awaiting_hold', ready_date date, cancel_policy text, note text, items_cents integer, premium_cents integer,
  tax_cents integer, total_cents integer, payment_plan text, close_reason text, closed_at timestamptz,
  stripe_checkout_session_id text, is_seed boolean DEFAULT false, is_digital boolean DEFAULT false, fulfillment text DEFAULT 'pickup', helpr_unfilled_at timestamptz, created_at timestamptz DEFAULT now());
CREATE TABLE public.shop_order_lines (order_id uuid, item_id uuid, variant_id uuid, variant_label text, title text, kind text,
  unit_cents integer, quantity integer, line_cents integer, custom_request_id uuid, is_seed boolean, tax_kind text, at_buyer boolean DEFAULT false);
CREATE TABLE public.shop_items (id uuid PRIMARY KEY, subtype text, at_buyer boolean);
CREATE TABLE public.shop_pickup_addresses (shop_id uuid, owner_id uuid, line1 text, line2 text, city text, state_code text, postal_code text);
INSERT INTO public.shop_pickup_addresses VALUES ('${SHOP}', '${SELLER}', '1 Shop St', NULL, 'Lafayette', 'LA', '70501');
CREATE TABLE public.notes (who uuid, title text, body text);
CREATE FUNCTION public.require_feature(text) RETURNS void LANGUAGE sql AS 'SELECT NULL::void';
CREATE FUNCTION public.is_caller_banned() RETURNS boolean LANGUAGE sql AS 'SELECT false';
CREATE FUNCTION public.shops_assert_owner_eligible() RETURNS uuid LANGUAGE sql AS 'SELECT auth.uid()';
CREATE FUNCTION public.are_users_blocked(uuid, uuid) RETURNS boolean LANGUAGE sql AS $f$ SELECT COALESCE(current_setting('test.blocked', true), '') = 'yes' $f$;
CREATE FUNCTION public.shop_visible_to(uuid, uuid) RETURNS boolean LANGUAGE sql AS 'SELECT true';
CREATE FUNCTION public.shop_takes_custom(uuid) RETURNS boolean LANGUAGE sql AS 'SELECT true';
CREATE FUNCTION public.shop_owner_sell_block_reason(uuid) RETURNS text LANGUAGE sql AS 'SELECT NULL::text';
CREATE FUNCTION public.shop_day_count(uuid, date, text[]) RETURNS integer LANGUAGE sql AS 'SELECT 0';
CREATE FUNCTION public.shop_active_strike_count(uuid) RETURNS integer LANGUAGE sql AS 'SELECT 0';
CREATE FUNCTION public.member_under_18(uuid) RETURNS boolean LANGUAGE sql AS 'SELECT false';
CREATE FUNCTION public.contact_leak_reason(text) RETURNS text LANGUAGE sql AS 'SELECT NULL::text';
CREATE FUNCTION public.shop_item_required_statements(text, text) RETURNS text[] LANGUAGE sql AS $f$ SELECT ARRAY['ok'] $f$;
CREATE FUNCTION public.declutter_buyer_fee_cents(integer) RETURNS integer LANGUAGE sql AS 'SELECT 0';
CREATE FUNCTION public.shop_local_today() RETURNS date LANGUAGE sql STABLE AS $f$ SELECT DATE '2026-12-06' $f$;
CREATE FUNCTION public.shop_cottage_year() RETURNS integer LANGUAGE sql AS 'SELECT 2026';
CREATE FUNCTION public.shop_cottage_would_reach(uuid, bigint) RETURNS boolean LANGUAGE sql AS 'SELECT false';
CREATE FUNCTION public.declutter_notify(p_to uuid, p_type text, p_title text, p_body text, p_link text, p_other uuid)
  RETURNS void LANGUAGE sql AS $f$ INSERT INTO public.notes VALUES (p_to, p_title, p_body) $f$;
CREATE TABLE public.profiles (user_id uuid, full_name text);
INSERT INTO public.profiles VALUES ('${BUYER}', 'Pat Buyer');
CREATE FUNCTION public.declutter_names_hidden(a uuid, b uuid) RETURNS boolean LANGUAGE sql AS $f$ SELECT COALESCE(current_setting('test.hidden', true), '') = 'yes' $f$;
INSERT INTO public.shops (id, owner_id, name) VALUES ('${SHOP}', '${SELLER}', 'Benches by Bea');
INSERT INTO public.shop_hours SELECT '${SHOP}', d FROM generate_series(1, 6) d;
`);
await db.exec(fnFrom("20261121233442_member_display_name_skips_suffixes.sql", "member_display_name"));
await db.exec(fnFrom("20261217023142_shops_change_custom_price.sql", "shops_quote_custom_request"));
await db.exec(fnFrom("20261217022201_shops_custom_request_endings.sql", "shops_order_custom_quote"));
await db.exec(fnFrom("20261217021244_shops_audit_ml_sho05.sql", "shops_my_custom_requests"));
await db.exec(fnFrom("20261206213618_shops_custom_price_ready_from.sql", "shop_orders_custom_request_reopen"));
await db.exec(fnFrom("20261106205852_shops_custom_order_accept.sql", "shop_orders_custom_request_accepted"));
await db.exec(fnFrom("20261207114756_shops_service_at_buyer_every_service.sql", "shop_order_line_snapshot_tax_kind"));
await db.exec(fnFrom("20261203154334_shops_pickup_address_not_for_downloads.sql", "shops_order_pickup_address"));
await db.exec(`
CREATE TRIGGER t1 AFTER UPDATE OF status ON public.shop_orders FOR EACH ROW EXECUTE FUNCTION public.shop_orders_custom_request_reopen();
CREATE TRIGGER t2 AFTER UPDATE OF status ON public.shop_orders FOR EACH ROW EXECUTE FUNCTION public.shop_orders_custom_request_accepted();
CREATE TRIGGER t3 BEFORE INSERT ON public.shop_order_lines FOR EACH ROW EXECUTE FUNCTION public.shop_order_line_snapshot_tax_kind();`);
if (!skip) for (let n = 0; n < 3; n++) await db.exec(readFileSync(process.env.MIGRATION_PATH ?? DIR + FIX, "utf8"));

const as = (uid) => db.exec(`SELECT set_config('test.uid', '${uid}', false)`);
const tryQ = async (sql) => {
  try { return { row: (await db.query(sql)).rows[0] }; } catch (e) { return { err: `${e.message}${e.hint ? ` | ${e.hint}` : ""}` }; }
};
let seq = 100;
const priced = async (subtype, where) => {
  const id = U(seq++);
  await db.exec(`INSERT INTO public.shop_custom_requests (id, shop_id, buyer_id, status) VALUES ('${id}', '${SHOP}', '${BUYER}', 'requested')`);
  await as(SELLER);
  const r = await tryQ(`SELECT public.shops_quote_custom_request(p_request_id => '${id}', p_quote_cents => 4000, p_note => NULL,
    p_subtype => '${subtype}', p_statements => ARRAY['ok']${where === undefined ? "" : `, p_at_buyer => ${where}`}) AS r`);
  return { id, r };
};
const order = async (id) => {
  await as(BUYER);
  const o = await tryQ(`SELECT public.shops_order_custom_quote('${id}', '${SHOP}', '2026-12-18', '') AS r`);
  return o.row?.r?.order_id ?? o.err;
};
const lineAt = async (o) => (await tryQ(`SELECT at_buyer, tax_kind FROM public.shop_order_lines WHERE order_id = '${o}'`)).row;
// With the migration skipped an order can be refused; the checks then read RED instead of crashing on its error text.
const isId = (o) => /^[0-9a-f-]{36}$/.test(String(o));
const setOrder = async (o, status) => { if (isId(o)) await db.exec(`UPDATE public.shop_orders SET status = '${status}' WHERE id = '${o}'`); };
const pickup = async (o) => {
  if (!isId(o)) return -1;
  await db.exec(`UPDATE public.shop_orders SET status = 'accepted' WHERE id = '${o}'`);
  await as(BUYER);
  return (await db.query(`SELECT line1 FROM public.shops_order_pickup_address('${o}')`)).rows.length;
};
const mine = async (id) => {
  await as(BUYER);
  return (await tryQ("SELECT public.shops_my_custom_requests() AS r")).row?.r?.find((x) => x.id === id);
};

const home = await priced("fabric_cleaning", true);
check(!!home.r.row, "SHO-328 the shop prices work at the buyer's place", home.r);
check((await mine(home.id))?.at_buyer === true, "SHO-328 the list says where the work is done", await mine(home.id));
const nameFor = async (uid) => {
  await as(uid);
  return (await tryQ("SELECT public.shops_my_custom_requests() AS r")).row?.r?.find((x) => x.id === home.id)?.buyer_first_name;
};
check((await nameFor(SELLER)) === "Pat" && (await nameFor(BUYER)) === null, "SHO-334 the shop's side keeps the buyer's first name");
await db.exec("SELECT set_config('test.hidden', 'yes', false)");
check((await nameFor(SELLER)) === null, "SHO-334 no name when names are hidden (a ban)");
await db.exec("SELECT set_config('test.hidden', '', false)");
const o1 = await order(home.id);
const l1 = await lineAt(o1);
check(l1?.at_buyer === true && l1?.tax_kind === "fabric_cleaning", "SHO-328 the order line freezes at_buyer and keeps its tax kind", l1 ?? o1);
check((await pickup(o1)) === 0, "SHO-328 the buyer is never given the shop's pickup address for it");

const inShop = await priced("fabric_cleaning");
const o2 = await order(inShop.id);
check((await lineAt(o2))?.at_buyer === false, "an older app sends no place: at the shop, as before", o2);
check((await pickup(o2)) === 1, "and that buyer still reads the pickup address");
const goods = await priced("woodwork", true);
check((await mine(goods.id))?.at_buyer === false, "SHO-328 goods are never at the buyer's place, whatever was sent", await mine(goods.id));

const back = await priced("woodwork", false);
const o3 = await order(back.id);
await setOrder(o3, "held");
await setOrder(o3, "declined");
const reopened = await mine(back.id);
check(reopened?.status === "quoted" && !!reopened?.reopened_at, "SHO-350 the order fell through: the priced request says when it came back", reopened);
const o4 = await order(back.id);
await setOrder(o4, "held");
check((await mine(back.id))?.status === "accepted" && (await mine(back.id))?.reopened_at === null, "SHO-350 ordering again clears it", await mine(back.id));
await db.exec(`UPDATE public.shop_custom_requests SET expires_at = now() - interval '1 hour' WHERE id = '${back.id}'`);
await setOrder(o4, "declined");
const ended = await mine(back.id);
check(ended?.status === "expired" && ended?.reopened_at === null, "SHO-350 past its 7 days the price ended, so nothing says it is open", ended);
console.log(failures ? `\n${failures} FAILED` : "\nALL PASS");
process.exit(failures ? 1 : 0);
