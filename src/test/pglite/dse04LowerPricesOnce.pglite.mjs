#!/usr/bin/env node
/**
 * PGlite proof for 20261228120821_dse04_lower_prices_only_once.sql: the same "Lower prices" tap sent twice lowers once.
 * Runs over both versions of the cut (the whole-dollar one before 20261228061511, and the exact one in it), because this
 * migration works with either.
 *
 *   node src/test/pglite/dse04LowerPricesOnce.pglite.mjs                     # ALL PASS (migration 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/dse04LowerPricesOnce.pglite.mjs  # RED: the plain call cuts twice
 */
import os from "node:os";
import { existsSync, readFileSync } from "node:fs";
const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG_DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const read = (f) => readFileSync(`${MIG_DIR}${f}`, "utf8");
const cut = (src, name) => src.match(new RegExp(`CREATE OR REPLACE FUNCTION public\\.${name}\\([\\s\\S]*?\\n\\$fn\\$;`))[0];
const SAVER = cut(read("20261212030000_ftud_h3_saver_floor_sale_preview_cart_seller_trades_pickup.sql"), "declutter_saver_floor");
const EXACT = "20261228061511_dse02_dse04_percent_off_is_that_percent.sql";
const versions = [["whole dollars", cut(read("20261211200300_q5_09_dec368_whole_dollar_sale_prices.sql"), "declutter_bulk_discount"), 1800]];
if (existsSync(MIG_DIR + EXACT)) versions.push(["to the cent", cut(read(EXACT), "declutter_bulk_discount"), 1845]);

let pass = 0, fail = 0;
const ok = (cond, what) => { if (cond) { pass++; console.log(`PASS ${what}`); } else { fail++; console.log(`FAIL ${what}`); } };
const S = "11111111-1111-4111-8111-111111111111", T = "22222222-2222-4222-8222-222222222222";
const it = (n) => `90000000-0000-4000-8000-00000000000${n}`;
const skip = process.env.NEW_MIGRATION === "skip";

for (const [name, body, after] of versions) {
  const db = new PGlite();
  await db.exec(`
  create role anon; create role authenticated; create role service_role;
  create schema auth; create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('t.uid', true), '')::uuid $$;
  create function public.require_feature(k text) returns void language sql as $$ select $$;
  create function public.is_caller_banned() returns boolean language sql stable as $$ select false $$;
  create function public.declutter_assert_member(b boolean) returns uuid language sql as $$ select auth.uid() $$;
  create table public.declutter_items(id uuid primary key, seller_id uuid not null, status text not null, current_price_cents integer not null, drop_pct integer not null default 0, updated_at timestamptz not null default now());
  create table public.declutter_item_private(item_id uuid primary key, floor_price_cents integer);
  create table public.declutter_shop_sales(id uuid primary key default gen_random_uuid(), seller_id uuid not null, status text not null, percent_off integer not null);
  create table public.declutter_shop_sale_items(sale_id uuid not null, item_id uuid not null, before_cents integer, sale_cents integer, restored_at timestamptz);`);
  await db.exec(`${SAVER}\n${body}`);
  if (!skip) for (let i = 0; i < 3; i++) await db.exec(read("20261228120821_dse04_lower_prices_only_once.sql"));
  // 1 and 2 are the seller's, with a chosen lowest price well under; 3 is another member's.
  await db.exec(`insert into public.declutter_items (id, seller_id, status, current_price_cents) values ('${it(1)}','${S}','live',2050), ('${it(2)}','${S}','live',2050), ('${it(3)}','${T}','live',2050);
    insert into public.declutter_item_private values ('${it(1)}', 500), ('${it(2)}', 500), ('${it(3)}', 500); set t.uid = '${S}'`);
  const price = async (n) => (await db.query(`select current_price_cents c from public.declutter_items where id = '${it(n)}'`)).rows[0].c;
  const send = async (ids, seen, pct = 10) => {
    const a = `array[${ids.map((n) => `'${it(n)}'`).join(",")}]::uuid[]`;
    const sql = skip ? `public.declutter_bulk_discount(${a}, ${pct})` : `public.declutter_bulk_discount_once(${a}, array[${seen.join(",")}]::int[], ${pct})`;
    try { return (await db.query(`select ${sql} n`)).rows[0].n; } catch (e) { return String(e.message); }
  };
  ok(await send([1], [2050]) === 1 && await price(1) === after, `${name}: the first tap lowers it -> ${await price(1)}`);
  ok(await send([1], [2050]) === 0 && await price(1) === after, `${name}: the same tap sent again changes nothing -> ${await price(1)}`);
  ok(await send([1, 2], [2050, 2050]) === 1 && await price(1) === after && await price(2) === after, `${name}: sent again with one that had not gone through: only that one -> ${await price(1)}, ${await price(2)}`);
  ok(await send([1], [after]) === 1 && await price(1) < after, `${name}: a new tap on the price now shown still works -> ${await price(1)}`);
  if (!skip) {
    ok(await send([3], [2050]) === 0 && await price(3) === 2050, `${name}: another member's listing is never touched`);
    ok(/invalid_input/.test(await send([1, 2], [2050])), `${name}: a price for each listing, or refused`);
  }
}
console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
