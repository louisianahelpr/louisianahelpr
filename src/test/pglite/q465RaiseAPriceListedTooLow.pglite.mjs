#!/usr/bin/env node
/**
 * PGlite proof for 20261210230000_q4_65_raise_a_price_listed_too_low (fix queue 1203, packet Q4-65, FTU-0854).
 *
 *   node src/test/pglite/q465RaiseAPriceListedTooLow.pglite.mjs                    # AFTER: migration applied 3x
 *   NEW_MIGRATION=skip node src/test/pglite/q465RaiseAPriceListedTooLow.pglite.mjs # RED: the previous definition
 *
 * The "before" world runs declutter_set_listing_price's newest definition before this migration, cut from
 * 20261120015456_declutter_bulk_and_away.sql. declutter_offers is its real CREATE (20261014210518) plus the two
 * columns later migrations added (saver_offer_id, auto_liker). The other tables are trimmed stand-ins with the columns
 * the function reads; require_feature / is_caller_banned / declutter_assert_member are stubs driven by a setting.
 * pglite is not a dependency (CLAUDE.md): loaded from ~/.lh-pglite (PGLITE_DIR).
 */
import { readFileSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG_DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const read = (f) => readFileSync(MIG_DIR + f, "utf8");
const NEW = process.env.NEW_SQL_PATH
  ? readFileSync(process.env.NEW_SQL_PATH, "utf8")
  : read("20261210230000_q4_65_raise_a_price_listed_too_low.sql");
const cut = (src, re) => { const m = src.match(re); if (!m) throw new Error(`not found: ${re}`); return m[0]; };
const before = cut(read("20261120015456_declutter_bulk_and_away.sql"),
  /CREATE OR REPLACE FUNCTION public\.declutter_set_listing_price\([\s\S]*?\n\$fn\$;/);
const slice3 = read("20261014210518_declutter_slice3_offers_checkout.sql");

let failures = 0;
const check = (name, ok, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
  if (!ok) failures++;
};

const S = "11111111-1111-4111-8111-111111111111", B = "bbbbbbbb-1111-4111-8111-111111111111";
const it = (n) => `90000000-0000-4000-8000-0000000000${String(n).padStart(2, "0")}`;
const db = new PGlite();
await db.exec(`
create role anon; create role authenticated; create role service_role;
create schema auth; create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('t.uid', true), '')::uuid $$;
create table auth.users(id uuid primary key);
insert into auth.users values ('${S}'), ('${B}');
create function public.require_feature(k text) returns void language sql as $$ select $$;
create function public.is_caller_banned() returns boolean language sql stable as $$ select false $$;
create function public.declutter_assert_member(b boolean) returns uuid language plpgsql as $$ begin
  if auth.uid() is null then raise exception 'not_authenticated' using errcode = '42501'; end if; return auth.uid(); end $$;
create table public.declutter_items(id uuid primary key, seller_id uuid not null references auth.users(id),
  status text not null, price_cents integer not null, current_price_cents integer not null,
  updated_at timestamptz not null default now(),
  constraint declutter_items_current_le_price check (current_price_cents <= price_cents));
create table public.declutter_item_private(item_id uuid primary key references public.declutter_items(id), floor_price_cents integer,
  drops_stopped boolean not null default false, drop_stop_cents integer, updated_at timestamptz not null default now());
create table public.declutter_shop_sales(id uuid primary key default gen_random_uuid(), seller_id uuid not null, status text not null);
create table public.declutter_shop_sale_items(sale_id uuid not null references public.declutter_shop_sales(id), item_id uuid not null,
  restored_at timestamptz);
create table public.declutter_saver_offer_sends(id uuid primary key default gen_random_uuid(), item_id uuid not null);
create table public.declutter_item_price_drops(id serial primary key, item_id uuid not null, from_cents integer, to_cents integer);
create table public.declutter_cart_items(id uuid primary key default gen_random_uuid(), item_id uuid not null, status text not null);
`);
await db.exec(cut(slice3, /CREATE TABLE IF NOT EXISTS public\.declutter_offers \([\s\S]*?\n\);/));
await db.exec(`alter table public.declutter_offers add column saver_offer_id uuid, add column auto_liker boolean not null default false;`);

// Items, each listed at $5 (500), now $5, lowest $1. 1: untouched. 2: an open offer. 3: an expired saver offer.
// 4: an offer-to-savers send. 5: a cart line. 6: a recorded price drop. 7: in a shop sale. 8: a declined plain offer
// (a closed offer nobody acted on keeps the raise open). 9: paused, untouched. 10: an accepted offer.
const ids = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
await db.exec(`
insert into public.declutter_items (id, seller_id, status, price_cents, current_price_cents)
  select x, '${S}', case when x = '${it(9)}' then 'paused' else 'live' end, 500, 500 from unnest(array['${ids.map(it).join("','")}']::uuid[]) x;
insert into public.declutter_item_private (item_id, floor_price_cents) select id, 100 from public.declutter_items;
insert into public.declutter_offers (item_id, buyer_id, seller_id, amount_cents, awaiting, respond_by, status, saver_offer_id) values
  ('${it(2)}', '${B}', '${S}', 400, 'seller', now() + interval '48 hours', 'open', null),
  ('${it(3)}', '${B}', '${S}', 450, 'buyer', now() - interval '1 hour', 'expired', gen_random_uuid()),
  ('${it(8)}', '${B}', '${S}', 300, 'seller', now() - interval '1 hour', 'declined', null),
  ('${it(10)}', '${B}', '${S}', 450, 'seller', now() + interval '48 hours', 'accepted', null);
insert into public.declutter_saver_offer_sends (item_id) values ('${it(4)}');
insert into public.declutter_cart_items (item_id, status) values ('${it(5)}', 'in_cart');
insert into public.declutter_item_price_drops (item_id, from_cents, to_cents) values ('${it(6)}', 600, 500);
insert into public.declutter_shop_sales (id, seller_id, status) values ('aaaaaaaa-1111-4111-8111-111111111111', '${S}', 'ended');
insert into public.declutter_shop_sale_items (sale_id, item_id) values ('aaaaaaaa-1111-4111-8111-111111111111', '${it(7)}');
`);

if (process.env.NEW_MIGRATION === "skip") {
  console.log("NEW_MIGRATION=skip: running against the previous definition (expect FAILs)");
  await db.exec(before);
} else {
  for (let i = 0; i < 3; i++) await db.exec(NEW);
}

await db.exec(`select set_config('t.uid', '${S}', false)`);
const call = async (n, cents, floor = 100) => {
  try { return { v: (await db.query(`select public.declutter_set_listing_price('${it(n)}', ${cents}, ${floor}) p`)).rows[0].p }; }
  catch (e) { return { err: e.message }; }
};
const row = async (n) => (await db.query(`select price_cents p, current_price_cents c from public.declutter_items where id = '${it(n)}'`)).rows[0];

let r = await call(1, 5000);
let x = await row(1);
check("FTU-0854: an untouched listing at $5 goes up to $50", r.v === 5000, JSON.stringify(r));
check("FTU-0854: the raise is the new listed price too (no fake was-price)", x.p === 5000 && x.c === 5000, JSON.stringify(x));
r = await call(9, 2000);
x = await row(9);
check("FTU-0854: a paused untouched listing goes up too", r.v === 2000 && x.p === 2000 && x.c === 2000, JSON.stringify({ r, x }));
r = await call(8, 900);
check("FTU-0854: a declined offer nobody acted on keeps the raise open", r.v === 900, JSON.stringify(r));

for (const [n, why] of [[2, "an open offer"], [10, "an accepted offer"], [3, "a saver offer, even closed"], [4, "an offer-to-savers send"],
  [5, "a cart line"], [6, "a recorded price drop"], [7, "a shop sale still holding it"]]) {
  r = await call(n, 5000);
  x = await row(n);
  check(`FTU-0854: ${why} still refuses the raise (price_above_listed) and changes nothing`,
    /price_above_listed/.test(r.err ?? "") && x.p === 500 && x.c === 500, JSON.stringify({ r, x }));
}

// Unchanged behaviour: lowering keeps the listed price; going back up to it is allowed; the cap still holds.
r = await call(1, 3000);
x = await row(1);
check("lowering keeps the listed price (the was-price is real)", r.v === 3000 && x.p === 5000 && x.c === 3000, JSON.stringify(x));
r = await call(2, 300);
x = await row(2);
check("an item with an open offer can still be lowered", r.v === 300 && x.p === 500 && x.c === 300, JSON.stringify(x));
r = await call(2, 500);
check("and raised back up to its listed price", r.v === 500, JSON.stringify(r));
r = await call(1, 100001);
check("the $1,000 cap still holds", /invalid_price/.test(r.err ?? ""), JSON.stringify(r));
r = await call(1, 6000, 7000);
check("a lowest price above the new price is still refused", /invalid_floor_price/.test(r.err ?? "") && (await row(1)).p === 5000, JSON.stringify(r));

console.log(failures ? `${failures} FAIL` : "ALL PASS");
process.exit(failures ? 1 : 0);
