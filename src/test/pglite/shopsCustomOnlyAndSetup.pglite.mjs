#!/usr/bin/env node
/**
 * PGlite proof for 20261203154755_shops_custom_only_and_setup.sql (SHO-153 + SHO-322, fix queue 12-03 Q1-02).
 *
 *   node src/test/pglite/shopsCustomOnlyAndSetup.pglite.mjs                    # ALL PASS (migration 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/shopsCustomOnlyAndSetup.pglite.mjs # RED: the newest CREATEs before it
 *
 * SHO-153: a custom-only shop (offers_selling off, custom orders on) takes a request, sends a price, and the buyer
 * orders it. SHO-322: with no pickup address or no open day, the request and the price are refused, and
 * shops_get_shop says takes_custom = false; with both, true.
 *
 * Stubbed, and said so: tables cut to the columns read; auth.uid() from a setting; require_feature, is_caller_banned,
 * shops_assert_owner_eligible, are_users_blocked, shop_visible_to, shop_owner_sell_block_reason, shop_day_count,
 * shop_active_strike_count, member_under_18, contact_leak_reason, declutter_notify, shop_item_required_statements,
 * declutter_buyer_fee_cents, shop_cottage_would_reach, shop_owner_rating and shop_badges are fixed stubs.
 */
import os from "node:os";
import { readFileSync } from "node:fs";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG_DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const THIS = process.env.MIGRATION_PATH ?? MIG_DIR + "20261203154755_shops_custom_only_and_setup.sql";
const skip = process.env.NEW_MIGRATION === "skip";
let failures = 0;
const check = (ok, name, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${!ok && detail ? `  (${detail})` : ""}`); if (!ok) failures++; };
const U = (n) => `9b0b9b0c-0000-0000-0000-${String(n).padStart(12, "0")}`;
const BUYER = U(1), SELLER = U(2), SHOP = U(3), SELLER2 = U(4), SHOP2 = U(5), SELLER3 = U(6), SHOP3 = U(7);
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
CREATE TABLE public.shops (id uuid PRIMARY KEY, owner_id uuid, name text, daily_order_cap smallint, hidden_at timestamptz,
  paused boolean DEFAULT false, custom_orders text DEFAULT 'full_hold', offers_selling boolean DEFAULT true,
  offers_quotes boolean DEFAULT true, cancel_policy text DEFAULT 'flexible', about text, category text,
  parishes_served text[] DEFAULT '{}', area_label text, storefront boolean DEFAULT false, pin_lat numeric, pin_lng numeric,
  sos_number text, hidden_reason text, created_at timestamptz DEFAULT now());
CREATE TABLE public.shop_hours (shop_id uuid, weekday smallint, opens_local time DEFAULT '09:00', closes_local time DEFAULT '17:00');
CREATE TABLE public.shop_pickup_addresses (shop_id uuid PRIMARY KEY, owner_id uuid, line1 text);
CREATE TABLE public.shop_follows (shop_id uuid, user_id uuid);
CREATE TABLE public.shop_photos (id uuid, shop_id uuid, photo_kind text, storage_path text, position integer);
CREATE TABLE public.shop_item_subtypes (slug text PRIMARY KEY, kind text);
INSERT INTO public.shop_item_subtypes VALUES ('woodwork', 'made');
CREATE TABLE public.shop_custom_requests (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), shop_id uuid, buyer_id uuid, status text,
  description text DEFAULT 'A bench', wanted_date date, quote_cents integer, quote_note text, subtype text, statements text[],
  statements_at timestamptz, quoted_at timestamptz, expires_at timestamptz, updated_at timestamptz, order_id uuid,
  payment_plan text DEFAULT 'full_hold', created_at timestamptz DEFAULT now());
CREATE TABLE public.shop_cottage_confirmations (owner_id uuid, limit_year integer);
CREATE TABLE public.shop_orders (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), shop_id uuid, buyer_id uuid, seller_id uuid,
  status text DEFAULT 'awaiting_hold', ready_date date, cancel_policy text, note text, items_cents integer, premium_cents integer,
  tax_cents integer, total_cents integer, payment_plan text, captured_at timestamptz, close_reason text, closed_at timestamptz,
  stripe_checkout_session_id text, is_seed boolean DEFAULT false, created_at timestamptz DEFAULT now());
CREATE TABLE public.shop_order_lines (order_id uuid, item_id uuid, variant_id uuid, variant_label text, title text, kind text,
  unit_cents integer, quantity integer, line_cents integer, custom_request_id uuid, is_seed boolean);
CREATE FUNCTION public.require_feature(text) RETURNS void LANGUAGE sql AS 'SELECT NULL::void';
CREATE FUNCTION public.is_caller_banned() RETURNS boolean LANGUAGE sql AS 'SELECT false';
CREATE FUNCTION public.shops_assert_owner_eligible() RETURNS uuid LANGUAGE sql AS 'SELECT auth.uid()';
CREATE FUNCTION public.are_users_blocked(uuid, uuid) RETURNS boolean LANGUAGE sql AS 'SELECT false';
CREATE FUNCTION public.shop_visible_to(uuid, uuid) RETURNS boolean LANGUAGE sql AS 'SELECT true';
CREATE FUNCTION public.shop_owner_sell_block_reason(uuid) RETURNS text LANGUAGE sql AS 'SELECT NULL::text';
CREATE FUNCTION public.shop_day_count(uuid, date, text[]) RETURNS integer LANGUAGE sql AS 'SELECT 0';
CREATE FUNCTION public.shop_active_strike_count(uuid) RETURNS integer LANGUAGE sql AS 'SELECT 0';
CREATE FUNCTION public.member_under_18(uuid) RETURNS boolean LANGUAGE sql AS 'SELECT false';
CREATE FUNCTION public.contact_leak_reason(text) RETURNS text LANGUAGE sql AS 'SELECT NULL::text';
CREATE FUNCTION public.shop_item_required_statements(text, text) RETURNS text[] LANGUAGE sql AS $f$ SELECT ARRAY['ok'] $f$;
CREATE FUNCTION public.declutter_buyer_fee_cents(integer) RETURNS integer LANGUAGE sql AS 'SELECT 0';
CREATE FUNCTION public.shop_local_today() RETURNS date LANGUAGE sql AS 'SELECT current_date';
CREATE FUNCTION public.shop_cottage_year() RETURNS integer LANGUAGE sql AS 'SELECT 2026';
CREATE FUNCTION public.shop_cottage_would_reach(uuid, bigint) RETURNS boolean LANGUAGE sql AS 'SELECT false';
CREATE FUNCTION public.declutter_notify(uuid, text, text, text, text, uuid DEFAULT NULL) RETURNS void LANGUAGE sql AS 'SELECT NULL::void';
CREATE FUNCTION public.shop_owner_rating(uuid) RETURNS TABLE (rating numeric, review_count integer) LANGUAGE sql AS 'SELECT NULL::numeric, 0';
CREATE FUNCTION public.shop_badges(uuid) RETURNS jsonb LANGUAGE sql AS $f$ SELECT '[]'::jsonb $f$;
-- SHOP: custom orders only (selling off), with a pickup address and open days. SHOP2: no pickup address. SHOP3: no open day.
INSERT INTO public.shops (id, owner_id, name, offers_selling) VALUES
  ('${SHOP}', '${SELLER}', 'Benches', false), ('${SHOP2}', '${SELLER2}', 'No address', true), ('${SHOP3}', '${SELLER3}', 'No days', true);
INSERT INTO public.shop_hours (shop_id, weekday) SELECT s, d FROM unnest(ARRAY['${SHOP}', '${SHOP2}']::uuid[]) s, generate_series(0, 6) d;
INSERT INTO public.shop_pickup_addresses VALUES ('${SHOP}', '${SELLER}', '12 Home St'), ('${SHOP3}', '${SELLER3}', '3 Oak St');
`);
await db.exec(fnFrom("20261112224850_shops_custom_request_reopen.sql", "shops_send_custom_request"));
await db.exec(fnFrom("20261112080238_shops_custom_order_cottage_limit.sql", "shops_quote_custom_request"));
await db.exec(fnFrom("20261112080238_shops_custom_order_cottage_limit.sql", "shops_order_custom_quote"));
await db.exec(fnFrom("20261103055505_declutter_shops_homes_messages_not_found_is_404.sql", "shops_get_shop"));
if (!skip) {
  const mig = readFileSync(THIS, "utf8");
  for (let k = 1; k <= 3; k++) await db.exec(mig);
}
const q = async (s) => (await db.query(s)).rows;
const as = (u) => db.exec(`SELECT set_config('test.uid', '${u}', false)`);
const tryQ = async (s) => { try { return { rows: await q(s) }; } catch (e) { return { error: e.message }; } };
const send = async (shop) => { await as(BUYER); return tryQ(`SELECT public.shops_send_custom_request('${shop}', 'A cedar bench', NULL) AS id`); };
const quote = async (rid, seller) => { await as(seller); return tryQ(`SELECT public.shops_quote_custom_request('${rid}', 15000, NULL, 'woodwork', ARRAY['ok'])`); };
const order = async (rid, shop) => { await as(BUYER); return tryQ(`SELECT public.shops_order_custom_quote('${rid}', '${shop}', current_date + 3, NULL) AS o`); };
const rawRequest = async (shop) => (await q(`INSERT INTO public.shop_custom_requests (shop_id, buyer_id, status) VALUES ('${shop}', '${BUYER}', 'requested') RETURNING id`))[0].id;
const takes = async (shop) => { await as(BUYER); const r = await tryQ(`SELECT public.shops_get_shop('${shop}') AS s`); return r.rows?.[0]?.s?.takes_custom; };
try {
  // SHO-153: custom-only shop, all the way to an order.
  const sent = await send(SHOP);
  check(!sent.error, "SHO-153 a custom-only shop takes a buyer's request", sent.error);
  const rid = sent.rows?.[0]?.id ?? (await rawRequest(SHOP));
  const quoted = await quote(rid, SELLER);
  check(!quoted.error, "SHO-153 the custom-only shop sends its price", quoted.error);
  if (quoted.error) await q(`UPDATE public.shop_custom_requests SET status = 'quoted', quote_cents = 15000, subtype = 'woodwork', statements = ARRAY['ok'], expires_at = now() + interval '7 days' WHERE id = '${rid}'`);
  const ordered = await order(rid, SHOP);
  check(!ordered.error, "SHO-153 the buyer orders the custom-only shop's price", ordered.error);
  check((await takes(SHOP)) === true, "SHO-322 shops_get_shop says a set-up custom shop takes custom orders");

  // SHO-322: no pickup address, then no open day.
  for (const [shop, seller, what] of [[SHOP2, SELLER2, "no pickup address"], [SHOP3, SELLER3, "no open day"]]) {
    const s = await send(shop);
    check(/custom_orders_off/.test(s.error ?? ""), `SHO-322 a request to a shop with ${what} is refused`, s.error ?? "sent");
    const qq = await quote(await rawRequest(shop), seller);
    check(/custom_orders_need_setup/.test(qq.error ?? ""), `SHO-322 a price from a shop with ${what} is refused (custom_orders_need_setup)`, qq.error ?? "quoted");
    check((await takes(shop)) === false, `SHO-322 shops_get_shop says a shop with ${what} takes no custom orders`);
  }
  // The switch still rules: off is off, even fully set up.
  await q(`UPDATE public.shops SET custom_orders = 'off' WHERE id = '${SHOP}'`);
  check(/custom_orders_off/.test((await send(SHOP)).error ?? ""), "custom orders switched off still refuse a request");
  check((await takes(SHOP)) === false, "custom orders switched off: takes_custom is false");
} catch (e) { check(false, `threw: ${e.message}`); }
console.log(failures ? `\n${failures} FAIL` : "\nALL PASS");
process.exit(failures ? 1 : 0);
