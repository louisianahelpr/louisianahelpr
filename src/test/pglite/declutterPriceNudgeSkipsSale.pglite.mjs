#!/usr/bin/env node
/**
 * PGlite proof for 20261209190000_declutter_price_nudge_skips_shop_sale_and_floor (DEC-354, Declutter deep audit 12-03):
 * the "Drop the price?" nudge (sweep notice and Selling's To do count) never points at a listing in a running shop sale
 * or one already at its lowest price, and selling_home names the listings it counts (todo.price_drop_ids).
 *
 *   node src/test/pglite/declutterPriceNudgeSkipsSale.pglite.mjs                     # ALL PASS (migration applied 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/declutterPriceNudgeSkipsSale.pglite.mjs  # RED: the old bodies count both
 *   MIGRATION_PATH=<planted copy> node src/test/pglite/declutterPriceNudgeSkipsSale.pglite.mjs
 *
 * A stub world: the tables carry only the columns the functions read (as declutterPriceNudgeSweep.pglite.mjs and
 * declutterSellingHome.pglite.mjs); the older migrations are applied first, then this one. pglite is not a dependency
 * (CLAUDE.md): loaded from ~/.lh-pglite.
 */
import os from "node:os";
import { readFileSync } from "node:fs";
const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG_DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const read = (f) => readFileSync(`${MIG_DIR}${f}`, "utf8");
const mig = readFileSync(process.env.MIGRATION_PATH ?? `${MIG_DIR}20261209190000_declutter_price_nudge_skips_shop_sale_and_floor.sql`, "utf8");
const foundation = read("20261014193955_declutter_foundation.sql");
const watchTable = foundation.match(/CREATE TABLE IF NOT EXISTS public\.declutter_watchlist \([\s\S]*?\n\);/)[0]
  .replace(/REFERENCES public\.declutter_items\(id\) ON DELETE CASCADE/, "");
const viewsTable = read("20261105163501_declutter_item_views.sql").match(/CREATE TABLE IF NOT EXISTS public\.declutter_item_views \([\s\S]*?\n\);/)[0]
  .replace(/ REFERENCES public\.declutter_items\(id\) ON DELETE CASCADE/, "").replace(/ REFERENCES auth\.users\(id\) ON DELETE CASCADE/, "");

let pass = 0, fail = 0;
const ok = (cond, what) => { if (cond) { pass++; console.log(`PASS ${what}`); } else { fail++; console.log(`FAIL ${what}`); } };

const db = new PGlite();
const S = "11111111-1111-4111-8111-111111111111";
const SALE = "bbbbbbbb-0000-4000-8000-000000000001", ENDED = "bbbbbbbb-0000-4000-8000-000000000002";
const id = (n) => `a0000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
await db.exec(`
create role anon; create role authenticated; create role service_role;
create schema auth; create table auth.users(id uuid primary key); create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('t.uid', true), '')::uuid $$;
create table public.profiles(user_id uuid primary key, is_seed boolean not null default false);
create table public.test_accounts(user_id uuid primary key);
create table public.declutter_items(id uuid primary key, seller_id uuid, title text, status text, current_price_cents int,
  live_at timestamptz, is_seed boolean not null default false, sale_mode text, drop_pct smallint not null default 5);
create table public.declutter_item_private(item_id uuid primary key, floor_price_cents int, drops_stopped boolean not null default false);
create table public.declutter_offers(id uuid primary key default gen_random_uuid(), item_id uuid, status text);
create table public.declutter_cart_items(id uuid primary key default gen_random_uuid(), item_id uuid, status text);
create table public.declutter_orders(id uuid primary key default gen_random_uuid(), seller_id uuid, status text not null, paid_at timestamptz,
  items_cents integer not null default 0, bundle_discount_cents integer not null default 0);
create table public.declutter_saver_offer_sends(id uuid primary key default gen_random_uuid(), item_id uuid not null, created_at timestamptz not null default now());
-- The shop sale's per-listing mark (20261120014036), trimmed: an open row (restored_at null) is a running sale's price.
create table public.declutter_shop_sale_items(sale_id uuid not null, item_id uuid not null, restored_at timestamptz, primary key (sale_id, item_id));
create function public.feature_enabled_for_user(k text, u uuid) returns boolean language sql as $$ select true $$;
create function public.declutter_member_out(u uuid) returns boolean language sql as $$ select false $$;
create table notes(user_id uuid, link text);
create function public.declutter_notify(p_user uuid, p_type text, p_title text, p_message text, p_link text, p_other uuid default null)
  returns void language sql as $$ insert into notes values (p_user, p_link) $$;
create function public.log_cron_defect(a text, b text, c text) returns void language sql as $$ select null $$;
insert into profiles values ('${S}', false);
`);
await db.exec(watchTable);
await db.exec(viewsTable);
const old = "now() - interval '15 days'";
// n, cents, live_at, floor
const items = [
  [1, 4000, "now() - interval '20 days'", null], // due: the only one
  [2, 4000, old, null],                           // in a running shop sale: not due
  [3, 4000, old, 4000],                           // at its lowest price: not due
  [4, 4000, "now() - interval '16 days'", null],  // its sale ended (row restored): due again
];
for (const [n, c, at, floor] of items) {
  await db.exec(`insert into declutter_items values ('${id(n)}', '${S}', 'Item ${n}', 'live', ${c}, ${at}, false, 'offers', 0);
    insert into declutter_item_private values ('${id(n)}', ${floor ?? "null"}, false);`);
}
await db.exec(`insert into declutter_shop_sale_items values ('${SALE}', '${id(2)}', null), ('${ENDED}', '${id(4)}', now() - interval '1 day')`);

await db.exec(read("20261030141656_declutter_price_nudge_sweep.sql"));
await db.exec(read("20261120012050_declutter_selling_home.sql"));
await db.exec(read("20261120121830_declutter_views_coalesce_uuid.sql"));
if (process.env.NEW_MIGRATION !== "skip") for (let i = 0; i < 3; i++) await db.exec(mig);

await db.exec(`select set_config('t.uid', '${S}', false)`);
let h = {};
try { h = (await db.query(`select public.declutter_selling_home() r`)).rows[0].r; } catch (e) { ok(false, `selling home reads (${e.message})`); }
ok(h.todo?.price_drops === 2, `To do counts 2: not the shop sale listing, not the one at its lowest price (${h.todo?.price_drops})`);
ok(JSON.stringify(h.todo?.price_drop_ids) === JSON.stringify([id(1), id(4)]), `price_drop_ids names the same listings, oldest first (${JSON.stringify(h.todo?.price_drop_ids)})`);
ok(h.live_count === 4 && h.todo?.to_relist === 0, "the rest of the home is unchanged");

const r = (await db.query(`select public.declutter_price_nudge_sweep() r`)).rows[0].r;
const told = (await db.query(`select link from notes`)).rows.map((n) => n.link.match(/manage=([0-9a-f-]+)/)?.[1]).sort();
ok(JSON.stringify(told) === JSON.stringify([id(1), id(4)]), `the sweep never tells a listing in a running shop sale (${told.join(",")}; ${JSON.stringify(r)})`);

const fns = (await db.query(`select proname, proacl::text a, prosecdef d, proconfig::text c from pg_proc where proname in ('declutter_price_nudge_sweep','declutter_selling_home') order by proname`)).rows;
const sw = fns.find((f) => f.proname === "declutter_price_nudge_sweep"), hm = fns.find((f) => f.proname === "declutter_selling_home");
ok(sw?.d === true && /service_role=X/.test(sw?.a ?? "") && !/(anon|authenticated)=X/.test(sw?.a ?? ""), `sweep: definer, service role only (${sw?.a})`);
ok(hm?.d === true && /authenticated=X/.test(hm?.a ?? "") && !/anon=X/.test(hm?.a ?? "") && !/(^|[{,])=X/.test(hm?.a ?? ""), `selling home: definer, members only (${hm?.a})`);

console.log(`\n${pass} PASS / ${fail} FAIL`);
process.exit(fail ? 1 : 0);
