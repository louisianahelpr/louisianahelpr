#!/usr/bin/env node
/**
 * PGlite proof for 20261211200300_q5_09_dec368_whole_dollar_sale_prices (Q5-09 DEC-368): bulk % off and the shop sale
 * write whole-dollar prices.
 *
 *   node src/test/pglite/declutterWholeDollarSales.pglite.mjs                     # ALL PASS (migration applied 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/declutterWholeDollarSales.pglite.mjs  # RED: the OLD bodies write odd cents
 *
 * The two functions are the real bodies from the migration files; the tables are trimmed stand-ins. pglite is loaded
 * from ~/.lh-pglite.
 */
import os from "node:os";
import { readFileSync } from "node:fs";
const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG_DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const skip = process.env.NEW_MIGRATION === "skip";
const cut = (src, re) => { const m = src.match(re); if (!m) throw new Error(`not found: ${re}`); return m[0]; };
const fnRe = (name) => new RegExp(`CREATE OR REPLACE FUNCTION public\\.${name}\\([\\s\\S]*?\\n\\$fn\\$;`);
const sql = skip
  ? cut(readFileSync(`${MIG_DIR}20261120015456_declutter_bulk_and_away.sql`, "utf8"), fnRe("declutter_bulk_discount")) + "\n" +
    cut(readFileSync(`${MIG_DIR}20261120014036_declutter_shop_sale.sql`, "utf8"), fnRe("declutter_shop_sale_apply"))
  : readFileSync(process.env.MIGRATION_PATH ?? `${MIG_DIR}20261211200300_q5_09_dec368_whole_dollar_sale_prices.sql`, "utf8");

let pass = 0, fail = 0;
const ok = (cond, what) => { if (cond) { pass++; console.log(`PASS ${what}`); } else { fail++; console.log(`FAIL ${what}`); } };
const db = new PGlite();
const S = "11111111-1111-4111-8111-111111111111";
const it = (n) => `90000000-0000-4000-8000-00000000000${n}`;
await db.exec(`
create role anon; create role authenticated; create role service_role;
create schema auth; create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('t.uid', true), '')::uuid $$;
create table auth.users(id uuid primary key); insert into auth.users values ('${S}');
create function public.require_feature(k text) returns void language sql as $$ select $$;
create function public.is_caller_banned() returns boolean language sql stable as $$ select false $$;
create function public.declutter_assert_member(b boolean) returns uuid language sql as $$ select auth.uid() $$;
create table public.declutter_items(id uuid primary key, seller_id uuid not null, status text not null, current_price_cents integer not null, updated_at timestamptz not null default now());
create table public.declutter_item_private(item_id uuid primary key, floor_price_cents integer);
create table public.declutter_shop_sales(id uuid primary key default gen_random_uuid(), seller_id uuid not null, status text not null, percent_off integer not null);
create table public.declutter_shop_sale_items(sale_id uuid not null, item_id uuid not null, before_cents integer, sale_cents integer, restored_at timestamptz);
`);
for (let i = 0; i < 3; i++) await db.exec(sql);
const price = async (n) => (await db.query(`select current_price_cents c from public.declutter_items where id='${it(n)}'`)).rows[0].c;
const seed = async () => {
  await db.exec(`truncate public.declutter_items, public.declutter_item_private, public.declutter_shop_sales, public.declutter_shop_sale_items;
  insert into public.declutter_items values ('${it(1)}','${S}','live',3900), ('${it(2)}','${S}','live',2500), ('${it(3)}','${S}','live',2500), ('${it(4)}','${S}','live',200);
  insert into public.declutter_item_private values ('${it(3)}', 2350);`);
};
await seed();
await db.exec(`set t.uid = '${S}'`);
await db.query(`select public.declutter_bulk_discount(array['${it(1)}','${it(2)}','${it(3)}','${it(4)}']::uuid[], 15)`);
ok(await price(1) === 3300, "bulk: $39 at 15% is $33 (whole dollars, not $33.15)");
ok(await price(2) === 2100, "bulk: $25 at 15% is $21 (floored, not $21.25)");
ok(await price(3) === 2400, "bulk: never under the lowest price ($23.50 rounds up to $24)");
ok(await price(4) === 100, "bulk: $2 at 15% stays at the $1 minimum");
await seed();
await db.query(`select public.declutter_bulk_discount(array['${it(2)}']::uuid[], 10)`);
ok(await price(2) === 2200, "bulk: $25 at 10% is $22 (floored, not $22.50)");
await seed();
const sale = (await db.query(`insert into public.declutter_shop_sales(seller_id,status,percent_off) values ('${S}','on',15) returning id`)).rows[0].id;
await db.query(`select public.declutter_shop_sale_apply('${sale}')`);
ok(await price(1) === 3300 && await price(2) === 2100, "shop sale: whole dollars ($33, $21)");
ok(await price(3) === 2400, "shop sale: never under the lowest price");
const rows = (await db.query(`select item_id, before_cents, sale_cents from public.declutter_shop_sale_items order by item_id`)).rows;
ok(rows.every((r) => r.sale_cents % 100 === 0), "shop sale: every recorded sale price is whole dollars");
console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
