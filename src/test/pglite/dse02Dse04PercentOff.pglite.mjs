#!/usr/bin/env node
/**
 * PGlite proof for 20261228061511_dse02_dse04_percent_off_is_that_percent.sql: "Lower prices" and "Sale on all your listings"
 * take exactly the percent picked, and a lowest price nobody chose stops neither.
 *
 *   node src/test/pglite/dse02Dse04PercentOff.pglite.mjs                     # ALL PASS (migration 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/dse02Dse04PercentOff.pglite.mjs  # RED: the bodies before it
 */
import os from "node:os";
import { readFileSync } from "node:fs";
const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG_DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const read = (f) => readFileSync(`${MIG_DIR}${f}`, "utf8");
const cut = (src, name) => src.match(new RegExp(`CREATE OR REPLACE FUNCTION public\\.${name}\\([\\s\\S]*?\\n\\$fn\\$;`))[0];
const FTUD = read("20261212030000_ftud_h3_saver_floor_sale_preview_cart_seller_trades_pickup.sql");
const old = [cut(FTUD, "declutter_saver_floor"), cut(read("20261211200300_q5_09_dec368_whole_dollar_sale_prices.sql"), "declutter_bulk_discount"),
  cut(FTUD, "declutter_shop_sale_apply"), cut(FTUD, "declutter_shop_sale_preview")].join("\n");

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
create table public.declutter_items(id uuid primary key, seller_id uuid not null, status text not null, current_price_cents integer not null, drop_pct integer not null default 0, updated_at timestamptz not null default now());
create table public.declutter_item_private(item_id uuid primary key, floor_price_cents integer);
create table public.declutter_shop_sales(id uuid primary key default gen_random_uuid(), seller_id uuid not null, status text not null, percent_off integer not null);
create table public.declutter_shop_sale_items(sale_id uuid not null, item_id uuid not null, before_cents integer, sale_cents integer, restored_at timestamptz);
`);
await db.exec(old);
if (process.env.NEW_MIGRATION !== "skip") for (let i = 0; i < 3; i++) await db.exec(read("20261228061511_dse02_dse04_percent_off_is_that_percent.sql"));
const one = async (n) => (await db.query(`select i.current_price_cents c, p.floor_price_cents f from public.declutter_items i left join public.declutter_item_private p on p.item_id = i.id where i.id='${it(n)}'`)).rows[0];
// 1: $5 with a lowest price nobody chose (drops off, stored at the price). 2: $12, chosen lowest $11.50. 3: $39. 4: $2. 5: free.
const seed = async () => db.exec(`truncate public.declutter_items, public.declutter_item_private, public.declutter_shop_sales, public.declutter_shop_sale_items;
  insert into public.declutter_items (id, seller_id, status, current_price_cents, drop_pct) values ('${it(1)}','${S}','live',500,0), ('${it(2)}','${S}','live',1200,0), ('${it(3)}','${S}','live',3900,0), ('${it(4)}','${S}','live',200,0), ('${it(5)}','${S}','live',0,0);
  insert into public.declutter_item_private values ('${it(1)}', 500), ('${it(2)}', 1150), ('${it(3)}', 3900), ('${it(4)}', 200), ('${it(5)}', 0);`);
await db.exec(`set t.uid = '${S}'`);
const ALL = `array[${[1, 2, 3, 4, 5].map((n) => `'${it(n)}'`).join(",")}]::uuid[]`;
const prices = async () => [await one(1), await one(2), await one(3), await one(4), await one(5)].map((r) => r.c);
await seed();
const n = (await db.query(`select public.declutter_bulk_discount(${ALL}, 10) n`)).rows[0].n;
ok(n === 4 && JSON.stringify(await prices()) === "[450,1150,3510,180,0]", `DSE-02 bulk 10%: $5 is $4.50, $12 stops at its $11.50, $39 is $35.10 -> ${n} changed, ${JSON.stringify(await prices())}`);
ok((await one(1)).f === 450 && (await one(2)).f === 1150, "DSE-02 a lowest price nobody chose follows the price; a chosen one stays");
await db.query(`select public.declutter_bulk_discount(${ALL}, 10)`);
ok((await one(1)).c === 405, "a second cut works too");
await seed();
const preview = (await db.query("select public.declutter_shop_sale_preview(10) p")).rows[0].p;
const sale = (await db.query(`insert into public.declutter_shop_sales(seller_id,status,percent_off) values ('${S}','on',10) returning id`)).rows[0].id;
const m = (await db.query(`select public.declutter_shop_sale_apply('${sale}') n`)).rows[0].n;
ok(JSON.stringify(await prices()) === "[450,1150,3510,180,0]" && m === 4, `DSE-04 sale 10%: the same sum -> ${JSON.stringify(await prices())}`);
ok(preview.lowered === m, `the count said before Start is what happens -> ${JSON.stringify(preview)}`);
ok((await db.query("select count(*)::int c from public.declutter_shop_sale_items where before_cents > sale_cents")).rows[0].c === 4, "the sale keeps each price to put back");
await seed();
await db.query(`select public.declutter_bulk_discount(${ALL}, 50)`);
ok((await one(4)).c === 100, "never under $1");
console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
