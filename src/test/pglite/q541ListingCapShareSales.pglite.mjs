#!/usr/bin/env node
/**
 * PGlite proof for *_q5_41_helpr_listing_cap_and_share_sales (fix queue 12-03, Q5-41).
 *   DEC-554: declutter_helpr_create_listing refuses the 101st waiting listing on a job ('too_many_listings') and the
 *            31st new one in an hour from a Helpr ('listing_rate_limited'); decided or old rows don't count.
 *   DEC-557: declutter_manager_share_sales gives the seller and the manager (only them) the sale's items total,
 *            item count and first item title.
 *
 *   npx tsx src/test/pglite/q541ListingCapShareSales.pglite.mjs                  # the migration applied 3x
 *   NEW_MIGRATION=skip npx tsx src/test/pglite/q541ListingCapShareSales.pglite.mjs   # RED: the bodies before it
 *
 * World: jobs, declutter_items, the private row, the link table, the share/order/cart tables; the NEWEST real body of
 * declutter_list_for_seller_job and declutter_helpr_create_listing (before this migration when skipping). Stubs, said
 * so: require_feature, is_caller_banned (false), declutter_area_label_problem (null).
 */
import os from "node:os";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { effectiveDefs } from "../helpers/effectiveFunctionDefs.ts";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const DIR = fileURLToPath(new URL("../../../supabase/migrations/", import.meta.url));
const FILE = readdirSync(DIR).find((f) => f.endsWith("_q5_41_helpr_listing_cap_and_share_sales.sql"));
const SKIP = process.env.NEW_MIGRATION === "skip";
const FIX = readFileSync(DIR + FILE, "utf8");
if (SKIP) console.log("NEW_MIGRATION=skip: the bodies before this migration (expect FAILs)");
const DEFS = effectiveDefs(DIR, SKIP ? { before: FILE } : { before: FILE });
const real = (n) => {
  const d = DEFS.get(n);
  if (!d) throw new Error(`no definition of ${n}`);
  const open = /\bAS\s+(\$\w*\$)/i.exec(d.stmt);
  return `${d.stmt.slice(0, d.stmt.indexOf(open[1], open.index + open[0].length) + open[1].length)};`;
};
let failures = 0;
const check = (name, ok, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`); if (!ok) failures++; };
const U = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const S = U(1), H = U(2), H2 = U(3), M = U(4), X = U(5);

const db = new PGlite();
await db.exec(`
  create role anon; create role authenticated; create role service_role;
  create schema auth;
  create table auth.users (id uuid primary key);
  insert into auth.users values ('${S}'), ('${H}'), ('${H2}'), ('${M}'), ('${X}');
  create function auth.uid() returns uuid language sql stable as $f$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $f$;
  create type public.job_category as enum ('declutter_help', 'other');
  create table public.jobs (id uuid primary key default gen_random_uuid(), customer_id uuid, helper_id uuid,
    category public.job_category, status text, location text, latitude double precision, longitude double precision);
  create table public.declutter_items (id uuid primary key default gen_random_uuid(), seller_id uuid, sale_mode text, status text, title text,
    description text, category text, condition_stars int, delivery_size text, price_cents int, current_price_cents int,
    area_label text, area_lat numeric, area_lng numeric);
  create table public.declutter_item_private (item_id uuid, seller_id uuid, floor_price_cents int, pickup_address text, pickup_lat double precision, pickup_lng double precision);
  create table public.declutter_listed_for_seller (item_id uuid primary key references public.declutter_items(id) on delete cascade,
    job_id uuid not null references public.jobs(id), helpr_id uuid not null, seller_id uuid not null,
    created_at timestamptz not null default now(), sent_at timestamptz, decided_at timestamptz);
  create table public.declutter_orders (id uuid primary key default gen_random_uuid(), buyer_id uuid, seller_id uuid, items_cents int not null);
  create table public.declutter_cart_items (id uuid primary key default gen_random_uuid(), item_id uuid, order_id uuid, created_at timestamptz not null default now());
  create table public.declutter_order_manager_shares (order_id uuid primary key, seller_id uuid, manager_id uuid);
  create function public.require_feature(text) returns void language sql as $f$ select $f$;
  create function public.is_caller_banned() returns boolean language sql as $f$ select false $f$;
  create function public.declutter_area_label_problem(text, text) returns text language sql as $f$ select null::text $f$;
  ${real("declutter_list_for_seller_job")}
  ${real("declutter_helpr_create_listing")}
`);
if (!SKIP) for (let i = 0; i < 3; i++) await db.exec(FIX);
if (!SKIP) console.log(`applied ${FILE} 3x`);
const as = (uid) => db.exec(`select set_config('request.jwt.claim.sub', '${uid ?? ""}', false)`);
const one = async (sql) => { try { return (await db.query(sql)).rows[0]; } catch (e) { return { error: String(e.message).split("\n")[0] }; } };
const job = async (helper) => (await db.query(`insert into public.jobs (customer_id, helper_id, category, status, location, latitude, longitude)
  values ('${S}', '${helper}', 'declutter_help', 'accepted', 'x', 30.4, -91.1) returning id`)).rows[0].id;
const create = (j) => one(`select public.declutter_helpr_create_listing('${j}', 't', 'd', 'furniture', 4, 'large', 1000, 500, 'Mid-City') as id`);

// DEC-554: the per-job cap
const j1 = await job(H);
await db.exec(`insert into public.declutter_items (id, seller_id, status, title) select gen_random_uuid(), '${S}', 'draft', 'old' from generate_series(1, 99)`);
await db.exec(`insert into public.declutter_listed_for_seller (item_id, job_id, helpr_id, seller_id, created_at)
  select id, '${j1}', '${H}', '${S}', now() - interval '2 days' from public.declutter_items`);
await as(H);
const r100 = await create(j1);
check("DEC-554: the 100th waiting listing on a job is accepted", !!r100.id && !r100.error, r100.error ?? "");
const r101 = await create(j1);
check("DEC-554: the 101st is refused too_many_listings", /too_many_listings/.test(r101.error ?? ""), r101.error ?? "created");
await db.exec(`update public.declutter_items set status = 'live' where id in (select item_id from public.declutter_listed_for_seller where job_id = '${j1}' limit 5)`);
const r101b = await create(j1);
check("DEC-554: listings the seller already decided free up room", !!r101b.id && !r101b.error, r101b.error ?? "");

// DEC-554: the hourly rate
const j2 = await job(H2);
await as(H2);
let made = 0, last = {};
for (let i = 0; i < 31; i++) { last = await create(j2); if (last.id) made++; else break; }
check("DEC-554: a Helpr gets 30 new listings an hour, then listing_rate_limited", made === 30 && /listing_rate_limited/.test(last.error ?? ""), `made=${made} ${last.error ?? ""}`);

// DEC-557: what a share was a share of
const o = (await db.query(`insert into public.declutter_orders (buyer_id, seller_id, items_cents) values ('${X}', '${S}', 4000) returning id`)).rows[0].id;
const it1 = (await db.query(`insert into public.declutter_items (seller_id, status, title) values ('${S}', 'sold', 'Oak dresser') returning id`)).rows[0].id;
const it2 = (await db.query(`insert into public.declutter_items (seller_id, status, title) values ('${S}', 'sold', 'Lamp') returning id`)).rows[0].id;
await db.exec(`insert into public.declutter_cart_items (item_id, order_id, created_at) values ('${it1}', '${o}', now() - interval '1 minute'), ('${it2}', '${o}', now())`);
await db.exec(`insert into public.declutter_order_manager_shares values ('${o}', '${S}', '${M}')`);
const q = `select * from public.declutter_manager_share_sales(array['${o}']::uuid[])`;
await as(M);
const mRow = await one(q);
check("DEC-557: the manager sees items total, count and first title", mRow.items_cents === 4000 && mRow.item_count === 2 && mRow.first_title === "Oak dresser", JSON.stringify(mRow));
await as(S);
const sRow = await one(q);
check("DEC-557: the seller sees the same", sRow.items_cents === 4000, JSON.stringify(sRow));
await as(X);
const xRow = await one(q);
check("DEC-557: the buyer (not a party to the share) sees nothing", xRow === undefined, JSON.stringify(xRow));
await as(null);
const nRow = await one(q);
check("DEC-557: signed out is refused", /not_authenticated/.test(nRow.error ?? ""), nRow.error ?? "");
await as(M);
const none = await one(`select * from public.declutter_manager_share_sales(null)`);
check("DEC-557: a null list returns nothing, not an error", none === undefined, JSON.stringify(none));
console.log(failures ? `\n${failures} FAILED` : "\nall passed");
process.exit(failures ? 1 : 0);
