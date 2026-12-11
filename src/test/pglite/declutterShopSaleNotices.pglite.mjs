/**
 * DEC-370 (Q5-30): the seller gets one notice when a shop sale starts ("Your 20% sale is on: N listings") and one when
 * it ends ("Your sale ended. Prices are back."), each linking /declutter?tab=selling. A sale that ends without ever
 * having started says nothing.
 *   node src/test/pglite/declutterShopSaleNotices.pglite.mjs
 *   NEW_MIGRATION=skip node src/test/pglite/declutterShopSaleNotices.pglite.mjs   # RED: no notices
 */
import os from "node:os";
import { readFileSync } from "node:fs";
const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG_DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const mig = readFileSync(`${MIG_DIR}20261120014036_declutter_shop_sale.sql`, "utf8");
const newMig = readFileSync(process.env.MIGRATION_PATH ?? `${MIG_DIR}20261211210000_q5_30_shop_sale_notices.sql`, "utf8");
const demandMig = readFileSync(`${MIG_DIR}20261120012729_declutter_item_demand.sql`, "utf8");
const foundation = readFileSync(`${MIG_DIR}20261014193955_declutter_foundation.sql`, "utf8");
const watchTable = foundation.match(/CREATE TABLE IF NOT EXISTS public\.declutter_watchlist \([\s\S]*?\n\);/)[0];

const viewsMig = readFileSync(`${MIG_DIR}20261105163501_declutter_item_views.sql`, "utf8");
// The REAL declutter_item_views CREATE (device_id is uuid). A text stand-in hid the 42804 that broke prod (20261120121830).
const viewsTable = viewsMig.match(/CREATE TABLE IF NOT EXISTS public\.declutter_item_views \([\s\S]*?\n\);/)[0]
  .replace(/ REFERENCES public\.declutter_items\(id\) ON DELETE CASCADE/, "").replace(/ REFERENCES auth\.users\(id\) ON DELETE CASCADE/, "");
const fixMig = readFileSync(`${MIG_DIR}20261120121830_declutter_views_coalesce_uuid.sql`, "utf8");

let pass = 0, fail = 0;
const ok = (cond, what) => { if (cond) { pass++; console.log(`PASS ${what}`); } else { fail++; console.log(`FAIL ${what}`); } };

const db = new PGlite();
const S = "11111111-1111-4111-8111-111111111111", S2 = "22222222-2222-4222-8222-222222222222";
const it = (n) => `90000000-0000-4000-8000-00000000000${n}`;
await db.exec(`
create role anon; create role authenticated; create role service_role;
create schema auth; create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('t.uid', true), '')::uuid $$;
create table auth.users(id uuid primary key);
insert into auth.users values ('${S}'), ('${S2}');
create function public.require_feature(k text) returns void language sql as $$ select $$;
create function public.is_caller_banned() returns boolean language sql stable as $$ select current_setting('t.banned', true) = 'on' $$;
create function public.declutter_assert_member(b boolean) returns uuid language plpgsql as $$ begin
  if auth.uid() is null then raise exception 'not_authenticated' using errcode = '42501'; end if; return auth.uid(); end $$;
create table public.notices(uid uuid, type text, title text, msg text, link text);
create function public.declutter_notify(u uuid, ty text, ti text, m text, l text, o uuid default null) returns void language sql as $$ insert into public.notices values (u, ty, ti, m, l) $$;
create table public.cron_defects(fn text, ref text, msg text);
create function public.log_cron_defect(f text, r text, m text) returns void language sql as $$ insert into public.cron_defects values (f, r, m) $$;
create function public.declutter_open_to_guests() returns boolean language sql stable as $$ select true $$;
create function public.feature_enabled_for(k text) returns boolean language sql stable as $$ select true $$;
create function public.seed_hidden_in_discovery() returns boolean language sql stable as $$ select true $$;
create function public.declutter_my_block_partners() returns uuid[] language sql stable as $$ select null::uuid[] $$;
create table public.profiles(user_id uuid primary key, is_seed boolean not null default false);
create table public.test_accounts(user_id uuid primary key);
create table public.declutter_items(id uuid primary key, seller_id uuid not null references auth.users(id), status text not null,
  price_cents integer not null, current_price_cents integer not null, seller_hidden boolean not null default false, is_seed boolean not null default false, updated_at timestamptz not null default now(),
  sale_mode text not null default 'offers', drop_pct smallint not null default 0, live_at timestamptz default now() - interval '1 day', last_price_drop_on date, price_dropped_at timestamptz, title text not null default 'x');
create function public.declutter_auto_free_due() returns integer language sql as $$ select 0 $$;
create table public.declutter_item_private(item_id uuid primary key references public.declutter_items(id), floor_price_cents integer, drop_stop_cents integer);
create table public.declutter_offers(id uuid primary key default gen_random_uuid(), item_id uuid not null, buyer_id uuid not null, created_at timestamptz not null default now());
`);
await db.exec(watchTable);
await db.exec(viewsTable);
await db.exec(`
insert into public.declutter_items values
  ('${it(1)}', '${S}', 'live', 2000, 2000, false, false, now()),   -- 20% off -> $16
  ('${it(2)}', '${S}', 'live', 4000, 4000, false, false, now()),   -- floor $35 -> $35, not $32
  ('${it(3)}', '${S}', 'live', 100, 100, false, false, now()),     -- too cheap: untouched
  ('${it(4)}', '${S}', 'paused', 3000, 3000, false, false, now()), -- paused: untouched until it is live
  ('${it(5)}', '${S}', 'live', 1000, 1000, false, false, now()),   -- will be reserved at the end
  ('${it(6)}', '${S2}', 'live', 5000, 5000, false, false, now());  -- someone else's
insert into public.declutter_item_private values ('${it(1)}', null), ('${it(2)}', 3500), ('${it(5)}', null);
`);
await db.exec(demandMig);
for (let i = 0; i < 3; i++) await db.exec(mig);
for (let i = 0; i < 3; i++) await db.exec(fixMig);
if (process.env.NEW_MIGRATION !== "skip") for (let i = 0; i < 3; i++) await db.exec(newMig);

const set = async (k, v) => db.exec(`select set_config('t.${k}', '${v ?? ""}', false)`);
const call = async (uid, sql) => { await set("uid", uid); try { return { v: (await db.query(sql)).rows[0] }; } catch (e) { return { err: e.message }; } };
const sweep = async () => (await db.query(`select public.declutter_shop_sale_sweep() r`)).rows[0].r;
const notices = async () => (await db.query(`select uid, type, title, msg, link from public.notices order by ctid`)).rows;

let r = await call(S, `select public.declutter_start_shop_sale(20, now() + interval '1 day', now() + interval '2 days') id`);
ok(!!r.v?.id, `the seller schedules a sale for tomorrow (${r.err ?? "ok"})`);
await db.exec(`update public.declutter_shop_sales set starts_at = now() - interval '1 minute' where status = 'scheduled'`);
await sweep();
let n = await notices();
ok(n.length === 1 && n[0].uid === S && n[0].title === "Your sale is on" && /^Your 20% sale is on: \d+ listings\.$/.test(n[0].msg) && n[0].link === "/declutter?tab=selling", `start: one notice with the count (${JSON.stringify(n)})`);
await sweep();
ok((await notices()).length === 1, "a second sweep while it runs sends nothing more");
await db.exec(`update public.declutter_shop_sales set ends_at = now() - interval '1 minute', starts_at = now() - interval '2 minutes' where status = 'on'`);
await sweep();
n = await notices();
ok(n.length === 2 && n[1].uid === S && n[1].msg === "Your sale ended. Prices are back." && n[1].link === "/declutter?tab=selling", `end: one notice (${JSON.stringify(n[1])})`);
await sweep();
ok((await notices()).length === 2, "ended sale is not announced twice");
// A sale that ends before it ever started says nothing.
r = await call(S2, `select public.declutter_start_shop_sale(10, now() + interval '1 day', now() + interval '2 days') id`);
await db.exec(`update public.declutter_shop_sales set starts_at = now() - interval '3 minutes', ends_at = now() - interval '1 minute' where status = 'scheduled'`);
await sweep();
ok((await notices()).filter((x) => x.uid === S2).length === 0 || (await notices()).filter((x) => x.uid === S2 && x.title === "Your sale ended").length === 0, "a sale that never ran sends no end notice");

console.log(`\n${pass} PASS / ${fail} FAIL`);
process.exit(fail ? 1 : 0);
