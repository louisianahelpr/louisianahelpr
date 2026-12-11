#!/usr/bin/env node
/**
 * PGlite proof for fix queue 1203, packet Q5-12 (DEC-101): 20261211120000_q5_12_my_offers_carry_accepts_offers.sql,
 * applied 3x for replay-safety.
 *
 *   node src/test/pglite/q512MyOffersAcceptsOffers.pglite.mjs                     # GREEN
 *   NEW_MIGRATION=skip node src/test/pglite/q512MyOffersAcceptsOffers.pglite.mjs  # RED: the old function, no accepts_offers
 *
 * The function before is the newest (20261210233000), read verbatim. Tables are stubs with only the columns the body reads;
 * declutter_names_hidden and member_display_name are stubs. pglite is loaded from ~/.lh-pglite (PGLITE_DIR overrides).
 */
import os from "node:os";
import { readFileSync } from "node:fs";
const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG_DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const mig = readFileSync(process.env.MIGRATION_PATH ?? `${MIG_DIR}20261211120000_q5_12_my_offers_carry_accepts_offers.sql`, "utf8");
const base = readFileSync(`${MIG_DIR}20261210233000_q4_94_declutter_saver_expiry_own_offer_buyer_out.sql`, "utf8");
const oldFn = base.match(/CREATE OR REPLACE FUNCTION public\.declutter_my_offers\(\)[\s\S]*?AS (\$[a-z_]*\$)\n[\s\S]*?\1;/)[0];

let pass = 0, fail = 0;
const ok = (cond, what) => { if (cond) { pass++; console.log(`PASS ${what}`); } else { fail++; console.log(`FAIL ${what}`); } };
const B = "11111111-1111-4111-8111-111111111111", S = "22222222-2222-4222-8222-222222222222";
const I_ON = "a0000000-0000-4000-8000-000000000001", I_OFF = "a0000000-0000-4000-8000-000000000002";
const O_ON = "c0000000-0000-4000-8000-000000000001", O_OFF = "c0000000-0000-4000-8000-000000000002";
const db = new PGlite();
await db.exec(`
create role anon; create role authenticated; create role service_role;
create schema auth; create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('t.uid', true), '')::uuid $$;
create function public.seed_hidden_in_discovery() returns boolean language sql stable as $$ select true $$;
create function public.declutter_names_hidden(a uuid, b uuid) returns boolean language sql stable as $$ select false $$;
create function public.member_display_name(n text) returns text language sql stable as $$ select split_part(n, ' ', 1) $$;
create table public.profiles(user_id uuid primary key, full_name text);
create table public.declutter_items(id uuid primary key, seller_id uuid, title text, current_price_cents int, is_seed boolean default false, status text default 'live', accepts_offers boolean not null default true);
create table public.declutter_item_private(item_id uuid primary key, floor_price_cents int);
create table public.declutter_wanted(id uuid primary key, user_id uuid, status text);
create table public.declutter_cart_items(id uuid primary key, buyer_id uuid);
create table public.declutter_offers(id uuid primary key, item_id uuid, buyer_id uuid, seller_id uuid, amount_cents int, awaiting text,
  status text, respond_by timestamptz, counter_count int, updated_at timestamptz, wanted_id uuid, close_reason text, voided_by_line uuid);
insert into profiles values ('${B}', 'Ann Smith'), ('${S}', 'Sam Seller');
insert into declutter_items(id, seller_id, title, current_price_cents, is_seed, accepts_offers) values ('${I_ON}', '${S}', 'Mug', 1500, false, true), ('${I_OFF}', '${S}', 'Chair', 4000, false, false);
insert into declutter_offers values
  ('${O_ON}', '${I_ON}', '${B}', '${S}', 1200, 'buyer', 'open', now() + interval '2 days', 1, now(), null, null, null),
  ('${O_OFF}', '${I_OFF}', '${B}', '${S}', 3000, 'buyer', 'open', now() + interval '2 days', 1, now(), null, null, null);
`);
await db.exec(oldFn);
if (process.env.NEW_MIGRATION !== "skip") for (let i = 0; i < 3; i++) await db.exec(mig);
await db.exec(`select set_config('t.uid', '${B}', false)`);
let rows = [];
try { rows = (await db.query(`select * from declutter_my_offers()`)).rows; } catch (e) { console.log(`  (read failed: ${e.message})`); }
const row = (id) => rows.find((r) => r.offer_id === id);
ok(row(O_ON)?.accepts_offers === true, "an item taking offers reads accepts_offers true");
ok(row(O_OFF)?.accepts_offers === false, "an item with offers turned off reads accepts_offers false");
ok(rows.length === 2, "both rows still come back");
const acl = (await db.query(`select proacl::text a, prosecdef d from pg_proc where oid = 'public.declutter_my_offers()'::regprocedure`)).rows[0];
ok(acl.d === true && !/(^|[{,])anon=/.test(acl.a) && !/(^|[{,])=X/.test(acl.a) && /authenticated=X/.test(acl.a), `still SECURITY DEFINER, anon/PUBLIC cannot run it (${acl.a})`);
console.log(`\n${pass} PASS / ${fail} FAIL`);
process.exit(fail ? 1 : 0);
