#!/usr/bin/env node
/**
 * PGlite proof for 20261211181500_q4_97_wanted_pairs_text_index.sql (fix queue, packet Q4-97, DEC-432).
 *
 *   node src/test/pglite/q497WantedPairsIndex.pglite.mjs                     # GREEN: new pairs
 *   NEW_MIGRATION=skip node src/test/pglite/q497WantedPairsIndex.pglite.mjs  # RED: old pairs (no search_tsv, no GIN)
 *
 * Same matches as before (a word match inside the radius, nothing outside it or on another word), and the text match
 * now reads the stored, indexed search_tsv. Real bodies: the two declutter_wanted_pairs definitions. The rest is stubbed.
 * pglite is not a dependency (CLAUDE.md): loaded from ~/.lh-pglite.
 */
import { readFileSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIGDIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const NEW = readFileSync(MIGDIR + "20261211181500_q4_97_wanted_pairs_text_index.sql", "utf8");
const OLD = readFileSync(MIGDIR + "20261030221255_declutter_wanted_match_and_manage.sql", "utf8");
const skip = process.env.NEW_MIGRATION === "skip";
let failures = 0;
const check = (name, ok, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
  if (!ok) failures++;
};
function fnBody(sql, name) {
  const start = sql.search(new RegExp(`CREATE OR REPLACE FUNCTION public\\.${name}\\(`));
  if (start < 0) throw new Error(`no ${name}`);
  const tag = sql.slice(start).match(/AS (\$[a-z_]*\$)/)[1];
  const open = sql.indexOf(tag, start);
  const close = sql.indexOf(`${tag};`, open + tag.length);
  return sql.slice(start, close + tag.length + 1);
}

const db = new PGlite();
await db.exec(`
create table declutter_wanted(id uuid primary key, user_id uuid, what text, category text, status text, expires_at timestamptz,
  area_lat numeric(5,2), area_lng numeric(5,2), radius_miles int, is_seed boolean default false);
create table declutter_items(id uuid primary key, seller_id uuid, title text, description text default '', category text,
  status text, area_lat numeric(5,2), area_lng numeric(5,2), is_seed boolean default false);
create table profiles(user_id uuid, is_seed boolean);
create table user_blocks(blocker_id uuid, blocked_id uuid);
create function declutter_miles(a numeric, b numeric, c numeric, d numeric) returns double precision language sql immutable as $$
  select 2 * 3958.8 * asin(least(1, sqrt(sin(radians((c - a)::float8) / 2) ^ 2
    + cos(radians(a::float8)) * cos(radians(c::float8)) * sin(radians((d - b)::float8) / 2) ^ 2))) $$;
create function declutter_wanted_tsquery(w text) returns tsquery language sql stable as $$ select plainto_tsquery('english', w) $$;
create function declutter_wanted_category_near(c text) returns text[] language sql stable as $$ select array[c] $$;
create function declutter_seller_out(u uuid) returns boolean language sql stable as $$ select false $$;
create function declutter_member_out(u uuid) returns boolean language sql stable as $$ select false $$;
create function member_under_18(u uuid) returns boolean language sql stable as $$ select false $$;
create function feature_enabled_for_user(k text, u uuid) returns boolean language sql stable as $$ select true $$;
`);
if (!skip) {
  await db.exec(`
  ALTER TABLE declutter_items ADD COLUMN search_tsv tsvector
    GENERATED ALWAYS AS (to_tsvector('english'::regconfig, coalesce(title, '') || ' ' || coalesce(description, ''))) STORED;
  CREATE INDEX declutter_items_search_tsv_idx ON declutter_items USING gin (search_tsv);`);
}
const SRC = skip ? OLD : NEW;
await db.exec(fnBody(SRC, "declutter_wanted_pairs").replace(/public\./g, ""));

const P = "11111111-1111-4111-8111-111111111111";
const S = "22222222-2222-4222-8222-222222222222";
const W = "33333333-3333-4333-8333-333333333333";
const i = (n) => `a0000000-0000-4000-8000-00000000000${n}`;
await db.exec(`
insert into declutter_wanted values ('${W}','${P}','kids bike','kids','open', now() + interval '5 days', 30.22, -92.02, 25);
insert into declutter_items(id, seller_id, title, description, category, status, area_lat, area_lng) values
 ('${i(1)}','${S}','Red kids bike','with training wheels','kids','live',30.22,-92.03),
 ('${i(2)}','${S}','Kids bike far away','','kids','live',32.50,-92.02),
 ('${i(3)}','${S}','Lamp','a nice lamp','kids','live',30.22,-92.03),
 ('${i(4)}','${S}','Kids bike sold','','kids','sold',30.22,-92.03),
 ('${i(5)}','${S}','Bike with a dent','','kids','live',30.30,-92.02);`);
const r = await db.query(`select item_id from declutter_wanted_pairs(null, '${W}', true) order by 1`);
const got = r.rows.map((x) => x.item_id);
check("matches the word inside the radius, not the far, sold or other-word listings", got.join() === i(1), got.join());
const u = await db.query(`select count(*)::int n from pg_indexes where indexname = 'declutter_items_search_tsv_idx'`);
check("the listings carry a GIN text index", u.rows[0].n === 1);
const src = (await db.query(`select prosrc from pg_proc where proname = 'declutter_wanted_pairs'`)).rows[0].prosrc;
check("pairs match on the stored search_tsv, not to_tsvector per row", /search_tsv/.test(src) && !/to_tsvector\(/.test(src));
console.log(failures ? `${failures} FAIL` : "ALL PASS");
process.exit(failures ? 1 : 0);
