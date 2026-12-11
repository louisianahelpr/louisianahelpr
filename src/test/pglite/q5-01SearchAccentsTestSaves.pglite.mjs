#!/usr/bin/env node
/**
 * PGlite proof for 20261211190500_q5_01_search_accents_and_test_saves (Q5-01: DEC-022, DEC-025).
 *
 *   node src/test/pglite/q5-01SearchAccentsTestSaves.pglite.mjs                     # ALL PASS (migration applied 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/q5-01SearchAccentsTestSaves.pglite.mjs  # RED: the previous definitions
 *
 * DEC-022: declutter_search_matches agrees with searchMatch.ts on accent cases ("cafe" finds "Café", "nino" finds "niño").
 * DEC-025: a test account's save does not count in declutter_item_save_counts or declutter_item_demand.
 * The visibility helpers and tables are trimmed stand-ins with only the columns the functions read.
 * pglite is not a dependency (CLAUDE.md): loaded from ~/.lh-pglite.
 */
import os from "node:os";
import { readFileSync, readdirSync } from "node:fs";
import { matchesSearch } from "../../lib/declutter/searchMatch.ts";
const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG_DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const NEW_FILE = "20261211190500_q5_01_search_accents_and_test_saves.sql";
const mig = readFileSync(process.env.MIGRATION_PATH ?? MIG_DIR + NEW_FILE, "utf8");
const RED = process.env.NEW_MIGRATION === "skip";

/** The newest CREATE [OR REPLACE] FUNCTION public.<name>( in migrations sorting before NEW_FILE, any dollar tag. */
function definitionBefore(name) {
  let last = null;
  for (const f of readdirSync(MIG_DIR).filter((x) => x.endsWith(".sql") && x < NEW_FILE).sort()) {
    const sql = readFileSync(MIG_DIR + f, "utf8");
    for (const m of sql.matchAll(new RegExp(`CREATE\\s+(?:OR\\s+REPLACE\\s+)?FUNCTION\\s+public\\.${name}\\s*\\(`, "gi"))) {
      const rest = sql.slice(m.index);
      const tag = /\bAS\s+(\$\w*\$)/i.exec(rest);
      last = rest.slice(0, rest.indexOf(tag[1], tag.index + tag[0].length) + tag[1].length) + ";";
    }
  }
  return last;
}
const foundation = readFileSync(`${MIG_DIR}20261014193955_declutter_foundation.sql`, "utf8");
const watchTable = foundation.match(/CREATE TABLE IF NOT EXISTS public\.declutter_watchlist \([\s\S]*?\n\);/)[0];
const stem = definitionBefore("declutter_search_stem");

let pass = 0, fail = 0;
const ok = (cond, what) => { if (cond) { pass++; console.log(`PASS ${what}`); } else { fail++; console.log(`FAIL ${what}`); } };

const db = new PGlite();
const S = "11111111-1111-4111-8111-111111111111", REAL = "22222222-2222-4222-8222-222222222222";
const TEST = "33333333-3333-4333-8333-333333333333", SEEDM = "44444444-4444-4444-8444-444444444444", ME = "55555555-5555-4555-8555-555555555555";
const ITEM = "aaaaaaaa-0000-4000-8000-000000000001";
await db.exec(`
create role anon; create role authenticated; create role service_role;
create schema auth; create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('t.uid', true), '')::uuid $$;
create table auth.users(id uuid primary key);
insert into auth.users values ('${S}'), ('${REAL}'), ('${TEST}'), ('${SEEDM}'), ('${ME}');
create function public.declutter_open_to_guests() returns boolean language sql stable as $$ select true $$;
create function public.feature_enabled_for(k text) returns boolean language sql stable as $$ select true $$;
create function public.seed_hidden_in_discovery() returns boolean language sql stable as $$ select true $$;
create function public.declutter_my_block_partners() returns uuid[] language sql stable as $$ select '{}'::uuid[] $$;
create table public.profiles(user_id uuid primary key, is_seed boolean not null default false);
create table public.test_accounts(user_id uuid primary key);
insert into public.profiles values ('${S}', false), ('${REAL}', false), ('${TEST}', false), ('${SEEDM}', true), ('${ME}', false);
insert into public.test_accounts values ('${TEST}');
create table public.declutter_items(id uuid primary key, seller_id uuid not null references auth.users(id), status text not null, seller_hidden boolean not null default false, is_seed boolean not null default false, accepts_offers boolean not null default true, current_price_cents int not null default 500);
create table public.declutter_offers(item_id uuid, buyer_id uuid, created_at timestamptz default now());
create table public.declutter_item_views(item_id uuid, viewer_id uuid, device_id uuid, created_at timestamptz default now());
create table public.declutter_shop_sales(id uuid primary key, status text, percent_off int, ends_at timestamptz);
create table public.declutter_shop_sale_items(sale_id uuid, item_id uuid, restored_at timestamptz, sale_cents int);
create function public.is_test_member(p_user_id uuid) returns boolean language sql stable as $$
  select p_user_id is not null and (exists (select 1 from public.profiles p where p.user_id = p_user_id and p.is_seed is true) or exists (select 1 from public.test_accounts t where t.user_id = p_user_id)) $$;
${stem}
`);
await db.exec(watchTable);
await db.exec(`
insert into public.declutter_items (id, seller_id, status) values ('${ITEM}', '${S}', 'live');
insert into public.declutter_watchlist (user_id, item_id) values ('${REAL}', '${ITEM}'), ('${TEST}', '${ITEM}'), ('${SEEDM}', '${ITEM}'), ('${ME}', '${ITEM}');
`);
// The functions as they stood before this migration (the red run keeps them).
for (const n of ["declutter_search_matches", "declutter_item_demand", "declutter_item_save_counts"]) await db.exec(definitionBefore(n));
if (!RED) for (let i = 0; i < 3; i++) await db.exec(mig);

// DEC-022
const CASES = [
  ["cafe", "Café table", "", "other", true],
  ["café", "Cafe table", "", "other", true],
  ["nino", "Cuna de niño", "", "other", true],
  ["niño", "Cuna de nino", "", "other", true],
  ["niño", "Cuna de unicorn", "", "other", false], // the old split matched the fragments "ni" and "o"
  ["lámpara", "lampara de mesa", "", "other", true],
  ["mug blue", "Blue coffee mug", "", "kitchen", true],
  ["yoga", "Ýoga mat", "", "other", true],
  ["ÿoga", "yoga mat", "", "other", true],
  ["teapot", "Blue coffee mug", "", "kitchen", false],
];
for (const [q, ti, de, ca, want] of CASES) {
  const got = (await db.query(`select public.declutter_search_matches($1,$2,$3,$4) m`, [q, ti, de, ca])).rows[0].m;
  ok(got === want, `DEC-022 SQL: "${q}" vs "${ti}" = ${want} (got ${got})`);
  ok(matchesSearch(q, { title: ti, description: de, category: ca }) === want, `DEC-022 TS agrees: "${q}" vs "${ti}" = ${want}`);
}

// DEC-025
await db.exec(`select set_config('t.uid', '${ME}', false)`);
const demand = (await db.query(`select saves from public.declutter_item_demand(array['${ITEM}']::uuid[])`)).rows[0]?.saves;
ok(demand === 2, `DEC-025 demand: only the real members' saves count (got ${demand})`);
const counts = (await db.query(`select saves from public.declutter_item_save_counts(array['${ITEM}']::uuid[])`)).rows[0]?.saves;
ok(counts === 2, `DEC-025 save counts (member): test and seed savers left out (got ${counts})`);
await db.exec(`select set_config('t.uid', '', false)`);
const guest = (await db.query(`select saves from public.declutter_item_save_counts(array['${ITEM}']::uuid[])`)).rows[0]?.saves;
ok(guest === 2, `DEC-025 save counts (guest): test and seed savers left out (got ${guest})`);

// DEC-020: declutter_my_watch_gone lists only the caller's gone hearts, named when safe.
const goneMig = readFileSync(MIG_DIR + "20261211191500_q5_01_declutter_my_watch_gone.sql", "utf8");
await db.exec(`
create table public.declutter_cart_items(item_id uuid, buyer_id uuid, status text);
alter table public.declutter_items add column title text;
create function public.declutter_my_block_partners() returns uuid[] language sql stable as $$ select '{}'::uuid[] $$;
`.replace(/create function public.declutter_my_block_partners[^\n]*\n/, ""));
const SOLD = "aaaaaaaa-0000-4000-8000-000000000002", OFF = "aaaaaaaa-0000-4000-8000-000000000003", HID = "aaaaaaaa-0000-4000-8000-000000000004";
await db.exec(`
update public.declutter_items set title = 'Live lamp' where id = '${ITEM}';
insert into public.declutter_items (id, seller_id, status, title, seller_hidden) values
  ('${SOLD}', '${S}', 'sold', 'Oak chair', false), ('${OFF}', '${S}', 'removed', 'Old rug', false), ('${HID}', '${S}', 'removed', 'Hidden thing', true);
insert into public.declutter_watchlist (user_id, item_id) values ('${ME}', '${SOLD}'), ('${ME}', '${OFF}'), ('${ME}', '${HID}'), ('${REAL}', '${SOLD}');
`);
for (let i = 0; i < 2; i++) await db.exec(goneMig);
await db.exec(`select set_config('t.uid', '${ME}', false)`);
const gone = (await db.query(`select item_id, title, reason from public.declutter_my_watch_gone()`)).rows;
ok(gone.length === 3 && !gone.some((r) => r.item_id === ITEM), `DEC-020 only the 3 gone hearts, not the live one (got ${gone.length})`);
ok(gone.find((r) => r.item_id === SOLD)?.title === "Oak chair" && gone.find((r) => r.item_id === SOLD)?.reason === "sold", "DEC-020 sold item: title and reason sold");
ok(gone.find((r) => r.item_id === OFF)?.reason === "gone" && gone.find((r) => r.item_id === OFF)?.title === "Old rug", "DEC-020 removed item: reason gone");
ok(gone.find((r) => r.item_id === HID)?.title === null, "DEC-020 hidden seller's title is not shown");
await db.exec(`select set_config('t.uid', '', false)`);
ok((await db.query(`select 1 from public.declutter_my_watch_gone()`)).rows.length === 0, "DEC-020 a guest gets nothing");

console.log(`\n${pass} PASS / ${fail} FAIL`);
process.exit(fail ? 1 : 0);
