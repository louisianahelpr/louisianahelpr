#!/usr/bin/env node
/**
 * PGlite proof for 20261204084657_shops_orders_tab_name_in_notices.sql (SHO-380): the buyer's "Your download is ready"
 * notice says "Open Shops > Orders and tap Download", and buying a download twice answers "It is in Shops > Orders.";
 * nothing else changes (the charge words, the amounts, the card fee share, the grants). Stubs: the tables and helpers
 * the two functions call (the columns used).
 *
 *   node src/test/pglite/shopsOrdersTabName.pglite.mjs                    # ALL OK (migration applied 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/shopsOrdersTabName.pglite.mjs # red (the newest bodies before it)
 */
import { readFileSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const NEW_FILE = "20261204084657_shops_orders_tab_name_in_notices.sql";
const SQL = readFileSync(process.env.MIGRATION_PATH ?? `${DIR}${NEW_FILE}`, "utf8");
const skip = process.env.NEW_MIGRATION === "skip";

let failed = 0;
const ok = (name, cond, detail = "") => {
  if (cond) console.log(`OK   ${name}`);
  else { failed++; console.log(`FAIL ${name} ${detail}`); }
};
function stmt(sql, start, label) {
  const m = start.exec(sql);
  if (!m) throw new Error(`${label}: not found`);
  const tag = /\bAS (\$\w*\$)/.exec(sql.slice(m.index));
  const open = m.index + tag.index + tag[0].length;
  const end = sql.indexOf(tag[1], open);
  return `${sql.slice(m.index, end + tag[1].length)};`;
}

const U = (n) => `00000000-0000-4000-8000-0000000004${String(n).padStart(2, "0")}`;
const BUYER = U(1), SELLER = U(2), SHOP = U(3), ITEM = U(4);
const db = new PGlite();
await db.exec(`
  CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
  CREATE SCHEMA auth;
  CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT nullif(current_setting('test.uid', true), '')::uuid $$;
  CREATE TABLE public.shop_orders (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), buyer_id uuid, seller_id uuid, shop_id uuid,
    status text, captured_at timestamptz, capture_last_error text, card_fee_cents integer, items_cents integer,
    premium_cents integer, tax_cents integer, total_cents integer, setup_fee_state text, setup_fee_cents integer,
    is_digital boolean DEFAULT false, payment_plan text NOT NULL DEFAULT 'full_hold', balance_cents integer,
    ready_date date DEFAULT current_date, cancel_policy text, note text, close_reason text, closed_at timestamptz,
    stripe_checkout_session_id text, fulfillment text DEFAULT 'pickup', is_seed boolean DEFAULT false,
    created_at timestamptz DEFAULT now());
  CREATE TABLE public.shop_order_lines (order_id uuid, item_id uuid, title text, kind text, unit_cents integer,
    quantity integer, line_cents integer, is_seed boolean);
  CREATE TABLE public.shop_cottage_sales (owner_id uuid, source_ref uuid UNIQUE, amount_cents integer, is_seed boolean);
  CREATE TABLE public.shops (id uuid PRIMARY KEY, owner_id uuid, paused boolean DEFAULT false, offers_selling boolean DEFAULT true, cancel_policy text DEFAULT 'flexible');
  CREATE TABLE public.shop_items (id uuid PRIMARY KEY, shop_id uuid, kind text, status text, title text, price_cents integer);
  CREATE TABLE public.shop_item_files (item_id uuid, checked_at timestamptz);
  CREATE TABLE public.notes (who uuid, title text, body text, link text);
  CREATE FUNCTION public.declutter_notify(p_to uuid, p_type text, p_title text, p_body text, p_link text, p_other uuid)
    RETURNS void LANGUAGE sql AS $$ INSERT INTO public.notes VALUES (p_to, p_title, p_body, p_link) $$;
  CREATE FUNCTION public.shop_delivery_open_task(p uuid) RETURNS void LANGUAGE sql AS $$ SELECT $$;
  CREATE FUNCTION public.declutter_card_fee_estimate(p integer) RETURNS integer LANGUAGE sql AS $$ SELECT round(p * 0.029 + 30)::integer $$;
  CREATE FUNCTION public.require_feature(p text) RETURNS void LANGUAGE sql AS $$ SELECT $$;
  CREATE FUNCTION public.is_caller_banned() RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
  CREATE FUNCTION public.shop_active_strike_count(p uuid) RETURNS integer LANGUAGE sql AS $$ SELECT 0 $$;
  CREATE FUNCTION public.member_under_18(p uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
  CREATE FUNCTION public.shop_visible_to(s uuid, u uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT true $$;
  CREATE FUNCTION public.are_users_blocked(a uuid, b uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
  CREATE FUNCTION public.shop_owner_sell_block_reason(p uuid) RETURNS text LANGUAGE sql AS $$ SELECT NULL::text $$;
  CREATE FUNCTION public.shop_local_today() RETURNS date LANGUAGE sql AS $$ SELECT current_date $$;
  CREATE FUNCTION public.declutter_buyer_fee_cents(p integer) RETURNS integer LANGUAGE sql AS $$ SELECT 100 $$;
  INSERT INTO public.shops (id, owner_id) VALUES ('${SHOP}', '${SELLER}');
  INSERT INTO public.shop_items VALUES ('${ITEM}', '${SHOP}', 'digital', 'live', 'Crawfish boil planner', 900);
  INSERT INTO public.shop_item_files VALUES ('${ITEM}', now());
`);

if (skip) {
  await db.exec(stmt(readFileSync(`${DIR}20261108185110_shops_digital_checkout.sql`, "utf8"), /CREATE OR REPLACE FUNCTION public\.shops_request_digital_order\(/, "old request"));
  await db.exec(stmt(readFileSync(`${DIR}20261112095500_shops_card_fee_without_setup_fee.sql`, "utf8"), /CREATE OR REPLACE FUNCTION public\.shop_order_captured\(/, "old captured"));
} else {
  for (let i = 0; i < 3; i++) {
    let err = null;
    try { await db.exec(SQL); } catch (e) { err = e.message; }
    ok(`migration applies (run ${i + 1})`, !err, err ?? "");
  }
}

// The buyer asks for the download (a new order), the page is paid, then the capture tells them it is ready.
await db.exec(`SET test.uid = '${BUYER}'`);
const order = (await db.query(`SELECT (public.shops_request_digital_order($1)->>'order_id')::uuid AS id`, [ITEM])).rows[0].id;
ok("the first ask makes an order", !!order);
const row = (await db.query(`SELECT total_cents FROM public.shop_orders WHERE id = $1`, [order])).rows[0];
ok("amounts unchanged: total is the price plus the buyer fee (900 + 100)", row.total_cents === 1000, JSON.stringify(row));
await db.query(`UPDATE public.shop_orders SET status = 'accepted', setup_fee_state = 'claimed', setup_fee_cents = 200 WHERE id = $1`, [order]);
await db.query(`SELECT public.shop_order_captured($1, 40)`, [order]);
const ready = (await db.query(`SELECT body, link FROM public.notes WHERE who = $1 AND title = 'Your download is ready'`, [BUYER])).rows[0] ?? {};
ok("the ready notice says Shops > Orders", (ready.body ?? "").includes("Open Shops > Orders and tap Download."), ready.body);
ok("the ready notice never says My orders", !(ready.body ?? "").includes("My orders"), ready.body);
ok("the ready notice still names the full charge and the setup fee once per account",
  /You paid \$12\.00, including the one-time \$2\.00 account setup fee \(charged once per account\)\./.test(ready.body ?? ""), ready.body);
ok("the ready notice still opens /shops/orders", ready.link === "/shops/orders");
const fee = (await db.query(`SELECT card_fee_cents AS f FROM public.shop_orders WHERE id = $1`, [order])).rows[0].f;
ok("the card fee share is unchanged (40 x 1000/1200 = 33.3 -> 33)", fee === 33, `got ${fee}`);

// Asking again for a download already bought.
let hint = "", code = "";
try { await db.query(`SELECT public.shops_request_digital_order($1)`, [ITEM]); } catch (e) { hint = e.hint ?? ""; code = e.message; }
ok("buying it again is refused as already_bought", code.includes("already_bought"), code);
ok("the already_bought hint says Shops > Orders", hint === "You already bought this. It is in Shops > Orders.", hint);

const priv = async (role, fn) => (await db.query(`SELECT has_function_privilege($1, $2, 'EXECUTE') AS v`, [role, fn])).rows[0].v;
ok("members still cannot run shop_order_captured", (await priv("authenticated", "public.shop_order_captured(uuid, integer)")) === false);
ok("anon still cannot ask for a download", (await priv("anon", "public.shops_request_digital_order(uuid)")) === false);
ok("members can still ask for a download", (await priv("authenticated", "public.shops_request_digital_order(uuid)")) === true);

console.log(failed ? `\n${failed} FAIL` : "\nALL OK");
process.exit(failed ? 1 : 0);
