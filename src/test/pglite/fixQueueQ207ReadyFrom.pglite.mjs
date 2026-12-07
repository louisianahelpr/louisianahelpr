#!/usr/bin/env node
/**
 * PGlite proof for fix queue 1203, packet Q2-07, SHO-323: 20261206213618_shops_custom_price_ready_from.sql, applied 3x.
 *   The shop's price carries the first day it can be ready (tomorrow to 90 days out, an open day); the buyer can't order
 *   an earlier day; both sides' list returns it; a declined or unanswered order tells the buyer the price is still open.
 *
 *   node src/test/pglite/fixQueueQ207ReadyFrom.pglite.mjs                     # ALL PASS
 *   NEW_MIGRATION=skip node src/test/pglite/fixQueueQ207ReadyFrom.pglite.mjs  # RED: the bodies before it
 *
 * World: shops_quote_custom_request, shops_order_custom_quote, shops_my_custom_requests and
 * shop_orders_custom_request_reopen VERBATIM. Stubbed, and said so: tables cut to the columns read; auth.uid() from a
 * setting; every gate, fee, statement and limit helper is a fixed stub; are_users_blocked reads a setting;
 * declutter_notify records.
 */
import os from "node:os";
import { readFileSync } from "node:fs";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const FIX = "20261206213618_shops_custom_price_ready_from.sql";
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
CREATE TABLE public.shop_item_subtypes (slug text PRIMARY KEY, kind text);
INSERT INTO public.shop_item_subtypes VALUES ('woodwork', 'made');
CREATE TABLE public.shop_custom_requests (id uuid PRIMARY KEY, shop_id uuid, buyer_id uuid, status text,
  description text DEFAULT 'A bench', wanted_date date, quote_cents integer, quote_note text, subtype text, statements text[],
  statements_at timestamptz, quoted_at timestamptz, expires_at timestamptz, updated_at timestamptz, closed_at timestamptz,
  order_id uuid, payment_plan text DEFAULT 'full_hold', created_at timestamptz DEFAULT now());
CREATE TABLE public.shop_cottage_confirmations (owner_id uuid, limit_year integer);
CREATE TABLE public.shop_orders (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), shop_id uuid, buyer_id uuid, seller_id uuid,
  status text DEFAULT 'awaiting_hold', ready_date date, cancel_policy text, note text, items_cents integer, premium_cents integer,
  tax_cents integer, total_cents integer, payment_plan text, close_reason text, closed_at timestamptz,
  stripe_checkout_session_id text, is_seed boolean DEFAULT false, created_at timestamptz DEFAULT now());
CREATE TABLE public.shop_order_lines (order_id uuid, item_id uuid, variant_id uuid, variant_label text, title text, kind text,
  unit_cents integer, quantity integer, line_cents integer, custom_request_id uuid, is_seed boolean);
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
INSERT INTO public.shops (id, owner_id, name) VALUES ('${SHOP}', '${SELLER}', 'Benches by Bea');
INSERT INTO public.shop_hours SELECT '${SHOP}', d FROM generate_series(1, 6) d;
`);
const CUSTOM = "20261203154755_shops_custom_only_and_setup.sql";
const REOPEN = "20261112224850_shops_custom_request_reopen.sql";
await db.exec(fnFrom(CUSTOM, "shops_quote_custom_request"));
await db.exec(fnFrom(CUSTOM, "shops_order_custom_quote"));
await db.exec(fnFrom("20261115181026_shops_my_custom_requests_read_only.sql", "shops_my_custom_requests"));
await db.exec(fnFrom(REOPEN, "shop_orders_custom_request_reopen"));
await db.exec(`CREATE TRIGGER trg_shop_orders_custom_request_reopen AFTER UPDATE OF status ON public.shop_orders
  FOR EACH ROW EXECUTE FUNCTION public.shop_orders_custom_request_reopen()`);
if (!skip) for (let n = 0; n < 3; n++) await db.exec(readFileSync(DIR + FIX, "utf8"));

const as = (uid) => db.exec(`SELECT set_config('test.uid', '${uid}', false)`);
const tryQ = async (sql) => {
  try { return { row: (await db.query(sql)).rows[0] }; } catch (e) { return { err: `${e.message}${e.hint ? ` | ${e.hint}` : ""}` }; }
};
let seq = 100;
const ask = async () => {
  const id = U(seq++);
  await db.exec(`INSERT INTO public.shop_custom_requests (id, shop_id, buyer_id, status) VALUES ('${id}', '${SHOP}', '${BUYER}', 'requested')`);
  return id;
};
const quote = async (id, day) => {
  await as(SELLER);
  return tryQ(`SELECT public.shops_quote_custom_request(p_request_id => '${id}', p_quote_cents => 4000, p_note => NULL,
    p_subtype => 'woodwork', p_statements => ARRAY['ok']${day === undefined ? "" : `, p_ready_from => '${day}'`}) AS r`);
};
const order = async (id, day) => {
  await as(BUYER);
  return tryQ(`SELECT public.shops_order_custom_quote('${id}', '${SHOP}', '${day}', '') AS r`);
};

const a = await ask();
for (const [day, why] of [["2026-12-06", "today"], ["2027-03-08", "91+ days out"], ["2026-12-20", "a closed day (Sunday)"]]) {
  const r = await quote(a, day);
  check(/invalid_ready_from \| Pick the first day you can have it ready, on one of your open days\./.test(r.err ?? ""), `SHO-323 the shop can't say ready from ${why}`, r.err ?? "accepted");
}
const q = await quote(a, "2026-12-18");
check(q.row?.r?.ready_from === "2026-12-18", "SHO-323 the shop's price is sent with its ready-from day", q);
const note = (await db.query(`SELECT body FROM public.notes WHERE title = 'Your custom order has a price'`)).rows.at(-1);
check(note?.body === "Benches by Bea sent a price of $40.00 for your custom order, ready from December 18. It stands for 7 days.", "SHO-323 the buyer's notice names the day", note);
await as(BUYER);
const mine = (await tryQ("SELECT public.shops_my_custom_requests() AS r")).row?.r;
check(mine?.[0]?.ready_from === "2026-12-18", "SHO-323 the list returns the day", mine?.[0]);
const early = await order(a, "2026-12-07");
check(/ready_date_too_soon \| The shop can have it ready from December 18\./.test(early.err ?? ""), "SHO-323 ordering it for tomorrow is refused, naming the first day", early.err ?? "accepted");
const placed = await order(a, "2026-12-18");
check(!!placed.row?.r?.order_id, "SHO-323 the first day itself can be ordered", placed);

// An app version from before this sends no day: tomorrow on, as before.
const b = await ask();
const old = await quote(b);
check(!!old.row, "SHO-323 an older app's price (no day) still goes through", old);
check(!!(await order(b, "2026-12-07")).row, "SHO-323 and it can still be ordered for tomorrow");

// The shop can't take that day: the price is still open.
const held = async (id, orderId) => {
  await db.exec(`UPDATE public.shop_orders SET status = 'held' WHERE id = '${orderId}';
    UPDATE public.shop_custom_requests SET status = 'accepted', order_id = '${orderId}' WHERE id = '${id}'; DELETE FROM public.notes`);
};
const close = async (status) => {
  const id = await ask();
  const sent = await quote(id);
  const o = await order(id, "2026-12-18");
  if (!sent.row || !o.row) throw new Error(`setup: ${sent.err ?? o.err}`);
  await held(id, o.row.r.order_id);
  return { id, run: () => db.exec(`UPDATE public.shop_orders SET status = '${status}' WHERE id = '${o.row.r.order_id}'`) };
};
const told = async () => (await db.query("SELECT who, title, body FROM public.notes")).rows;
const STILL = "Benches by Bea's price is still open. Pick another day in Shops > Orders.";
for (const status of ["declined", "expired"]) {
  const c = await close(status);
  await c.run();
  const n = await told();
  check(n.length === 1 && n[0].who === BUYER && n[0].body === STILL, `SHO-323 order ${status}, price still good: the buyer hears they can pick another day`, n);
  check((await db.query(`SELECT status FROM public.shop_custom_requests WHERE id = '${c.id}'`)).rows[0].status === "quoted", `SHO-323 order ${status}: the request is priced again`);
}
{
  const c = await close("cancelled");
  await c.run();
  check((await told()).length === 0, "SHO-323 a buyer who cancelled it themselves is told nothing", await told());
}
for (const [what, on, off] of [
  ["across a block", "SELECT set_config('test.blocked', 'yes', false)", "SELECT set_config('test.blocked', '', false)"],
  ["while the shop is paused", "UPDATE public.shops SET paused = true", "UPDATE public.shops SET paused = false"],
  ["once custom orders are off", "UPDATE public.shops SET custom_orders = 'off'", "UPDATE public.shops SET custom_orders = 'full_hold'"],
]) {
  const c = await close("declined");
  await db.exec(on);
  await c.run();
  check((await told()).length === 0, `SHO-323 no "still open" notice ${what}`, await told());
  await db.exec(off);
}
{
  const c = await close("declined");
  await db.exec(`UPDATE public.shop_custom_requests SET expires_at = now() - interval '1 hour' WHERE id = '${c.id}'`);
  await c.run();
  const n = await told();
  check(n.length === 1 && n[0].title === "Custom order price ended", "SHO-323 past its 7 days the buyer still hears the price ended", n);
}
console.log(failures ? `\n${failures} FAILED` : "\nALL PASS");
process.exit(failures ? 1 : 0);
