#!/usr/bin/env node
/**
 * PGlite proof for 20261206172031_declutter_wanted_for_answer_exact_miles.sql (fix queue 12-03, Q1-26):
 *   DEC-414: a seller's Wanted alert reads the post by the EXACT miles the match and the reply use. The prod pair from
 *            the finding (a 5-mile post at 30.24,-92.04; a listing at 30.29,-92.08; 4.2 mi apart, 8 mi snapped): browse
 *            drops it, declutter_wanted_for_answer returns it. Every other rule still gives zero rows.
 *   DEC-413: declutter_my_reply_listings returns the caller's own listing's lowest price when its price drops.
 *
 *   node src/test/pglite/declutterWantedForAnswer.pglite.mjs                       # ALL OK (migration applied 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/declutterWantedForAnswer.pglite.mjs    # red: the checks need it
 *   MIGRATION_PATH=<planted copy> node src/test/pglite/declutterWantedForAnswer.pglite.mjs
 *
 * Stubs are shaped as the migrations read them; declutter_miles, declutter_wanted_snap_miles, declutter_wanted_browse
 * and declutter_my_reply_listings come verbatim from the migrations that last defined them. pglite: ~/.lh-pglite.
 */
import os from "node:os";
import { readFileSync } from "node:fs";
const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG_DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const mig = readFileSync(process.env.MIGRATION_PATH ?? `${MIG_DIR}20261206172031_declutter_wanted_for_answer_exact_miles.sql`, "utf8");
const pick = (file, name) => {
  const src = readFileSync(`${MIG_DIR}${file}`, "utf8");
  const all = [...src.matchAll(new RegExp(`CREATE OR REPLACE FUNCTION public\\.${name}\\([^)]*\\)\\s*RETURNS[\\s\\S]*?AS (\\$[a-z_]*\\$)\\n[\\s\\S]*?\\1;`, "g"))];
  if (all.length === 0) throw new Error(`${name} not found in ${file}`);
  return all[all.length - 1][0];
};
const db = new PGlite();
const SELLER = "22222222-2222-4222-8222-222222222222", POSTER = "11111111-1111-4111-8111-111111111111", OTHER = "33333333-3333-4333-8333-333333333333";
const NEAR = "a0000000-0000-4000-8000-000000000001", FAR = "a0000000-0000-4000-8000-000000000002", THEIRS = "a0000000-0000-4000-8000-000000000003";
const FLAT = "a0000000-0000-4000-8000-000000000004";
const W = "b0000000-0000-4000-8000-000000000001";
await db.exec(`
create role anon; create role authenticated; create role service_role;
create schema auth; create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('t.uid', true), '')::uuid $$;
create table off_keys(k text);
create function require_feature(k text) returns void language plpgsql as $$ begin if exists(select 1 from off_keys where off_keys.k = require_feature.k) then raise exception 'feature_disabled' using errcode='42501'; end if; end $$;
create table bad(user_id uuid); create table blocks(a uuid, b uuid); create table outs(user_id uuid); create table minors(user_id uuid); create table hidden(user_id uuid);
create table seedhide(on_ boolean); insert into seedhide values (true); create table testers(user_id uuid);
create function is_caller_banned() returns boolean language sql as $$ select exists(select 1 from bad where user_id = auth.uid()) $$;
create function declutter_assert_member(p boolean) returns uuid language plpgsql as $$ begin if auth.uid() is null then raise exception 'not_authenticated' using errcode='42501'; end if; return auth.uid(); end $$;
create function are_users_blocked(a uuid, b uuid) returns boolean language sql as $$ select exists(select 1 from blocks where (blocks.a=$1 and blocks.b=$2) or (blocks.a=$2 and blocks.b=$1)) $$;
create function declutter_member_out(u uuid) returns boolean language sql as $$ select exists(select 1 from outs where user_id = u) $$;
create function member_under_18(u uuid) returns boolean language sql as $$ select exists(select 1 from minors where user_id = u) $$;
create function declutter_seller_hidden(u uuid) returns boolean language sql as $$ select exists(select 1 from hidden where user_id = u) $$;
create function seed_hidden_from_caller() returns boolean language sql as $$ select (select on_ from seedhide) and not exists(select 1 from testers where user_id = auth.uid()) $$;
create function seed_hidden_for(u uuid) returns boolean language sql as $$ select (select on_ from seedhide) and not exists(select 1 from testers where user_id = u) $$;
create function member_display_name(n text) returns text language sql as $$ select split_part(n, ' ', 1) || ' ' || left(split_part(n, ' ', 2), 1) || '.' $$;
create table profiles(user_id uuid primary key, full_name text, anonymized_at timestamptz);
insert into profiles values ('${POSTER}', 'Ann Broussard'), ('${SELLER}', 'Sam Guidry'), ('${OTHER}', 'Xan Thibodeaux');
create table declutter_items(id uuid primary key, seller_id uuid, status text, current_price_cents int, title text, is_seed boolean default false,
  drop_pct smallint not null default 5, area_lat numeric(5,2), area_lng numeric(6,2), created_at timestamptz default now());
create table declutter_item_private(item_id uuid primary key, seller_id uuid, floor_price_cents integer);
-- The finding's prod pair: 4.2 mi exact, 8 mi snapped. FAR is ~69 mi north. THEIRS is another seller's.
insert into declutter_items values ('${NEAR}', '${SELLER}', 'live', 10000, 'Crib', false, 5, 30.29, -92.08, now() - interval '2 min');
insert into declutter_items values ('${FAR}', '${SELLER}', 'live', 10000, 'Crib far', false, 5, 31.29, -92.08, now() - interval '1 min');
insert into declutter_items values ('${THEIRS}', '${OTHER}', 'live', 10000, 'Crib theirs', false, 5, 30.29, -92.08);
insert into declutter_items values ('${FLAT}', '${SELLER}', 'live', 5000, 'Crib no drops', false, 0, 30.29, -92.08, now());
insert into declutter_item_private values ('${NEAR}', '${SELLER}', 8000), ('${FAR}', '${SELLER}', 6000), ('${THEIRS}', '${OTHER}', 7000), ('${FLAT}', '${SELLER}', 5000);
create table declutter_wanted(id uuid primary key default gen_random_uuid(), user_id uuid, what text, category text, max_price_cents int, radius_miles smallint,
  area_lat numeric, area_lng numeric, status text default 'open', expires_at timestamptz default now() + interval '30 days', is_seed boolean default false,
  public boolean default true, photo_paths text[] default '{}', photos_cleared text[] default '{}', created_at timestamptz default now());
insert into declutter_wanted (id, user_id, what, category, max_price_cents, radius_miles, area_lat, area_lng, photo_paths, photos_cleared)
  values ('${W}', '${POSTER}', 'crib', 'baby', 6000, 5, 30.24, -92.04, '{p/a.jpg,p/b.jpg}', '{p/b.jpg}');
create table declutter_offers(id uuid primary key default gen_random_uuid(), item_id uuid, seller_id uuid, wanted_id uuid, status text default 'open');
`);
await db.exec(pick("20261016053541_declutter_wanted_price_hint.sql", "declutter_miles"));
await db.exec(pick("20261021031757_declutter_wanted_public_replies.sql", "declutter_wanted_snap_miles"));
await db.exec(pick("20261030225143_declutter_wanted_report_block_photo_check.sql", "declutter_wanted_browse"));
await db.exec(pick("20261103061500_homes_declutter_helpr_reads_not_found_is_404.sql", "declutter_my_reply_listings"));
const skip = process.env.NEW_MIGRATION === "skip";
if (!skip) for (let i = 1; i <= 3; i++) await db.exec(mig);

let fails = 0;
const ok = (name, cond, extra = "") => { console.log(`${cond ? "PASS" : "FAIL"} ${name}${extra ? ` (${extra})` : ""}`); if (!cond) fails++; };
const as = async (uid, sql) => {
  await db.exec(`select set_config('t.uid', '${uid ?? ""}', false)`);
  try { return { rows: (await db.query(sql)).rows }; } catch (e) { return { error: e.message }; }
};
const forAnswer = (uid, w = W, item = NEAR) => as(uid, `select * from declutter_wanted_for_answer('${w}', '${item}')`);

// The bug, as measured on prod: exact 4.2 mi (matched, a reply is accepted), snapped 8 (browse drops it).
const exact = (await db.query(`select round(declutter_miles(30.24, -92.04, 30.29, -92.08)::numeric, 1) as m`)).rows[0].m;
const snapped = (await db.query(`select declutter_wanted_snap_miles(30.29, -92.08, 30.24, -92.04) as m`)).rows[0].m;
ok("the finding's pair: exact 4.2 mi, snapped 8 mi", String(exact) === "4.2" && snapped === 8, `${exact} / ${snapped}`);
const browse = await as(SELLER, `select id from declutter_wanted_browse(30.29, -92.08)`);
ok("browse from the listing's point still drops the post (privacy snap kept)", !browse.error && browse.rows.length === 0, JSON.stringify(browse));

// DEC-414: the alert's read returns it, by exact miles.
const hit = await forAnswer(SELLER);
ok("declutter_wanted_for_answer returns the post the alert matched", !hit.error && hit.rows.length === 1 && hit.rows[0].id === W, JSON.stringify(hit));
if (hit.rows?.[0]) {
  const r = hit.rows[0];
  ok("browse's shape: what, max, First L., not replied", r.what === "crib" && r.max_price_cents === 6000 && r.poster_name === "Ann B." && r.replied === false);
  ok("miles is for display, never past the post's reach", r.miles === 5, String(r.miles));
  ok("only cleared photos", JSON.stringify(r.photo_paths) === '["p/b.jpg"]' && r.photo_path === "p/b.jpg");
}
ok("too far by exact miles: zero rows", (await forAnswer(SELLER, W, FAR)).rows?.length === 0);
ok("someone else's listing: zero rows", (await forAnswer(SELLER, W, THEIRS)).rows?.length === 0);
ok("the poster's own post: zero rows", (await forAnswer(POSTER, W, NEAR)).rows?.length === 0);
ok("NULL ids: zero rows", (await as(SELLER, `select * from declutter_wanted_for_answer(null, null)`)).rows?.length === 0);
const signedOut = await forAnswer(null);
ok("signed out: refused", /not_authenticated/.test(signedOut.error ?? ""), signedOut.error);
await db.exec(`insert into off_keys values ('declutter_wanted')`);
ok("switch off: refused", /feature_disabled/.test((await forAnswer(SELLER)).error ?? ""));
await db.exec(`delete from off_keys`);
await db.exec(`insert into bad values ('${SELLER}')`);
ok("banned caller: refused", /account_restricted/.test((await forAnswer(SELLER)).error ?? ""));
await db.exec(`delete from bad`);
for (const [label, on, off] of [
  ["closed post", `update declutter_wanted set status = 'closed'`, `update declutter_wanted set status = 'open'`],
  ["expired post", `update declutter_wanted set expires_at = now() - interval '1 min'`, `update declutter_wanted set expires_at = now() + interval '30 days'`],
  ["private post", `update declutter_wanted set public = false`, `update declutter_wanted set public = true`],
  ["blocked poster", `insert into blocks values ('${SELLER}', '${POSTER}')`, `delete from blocks`],
  ["poster out", `insert into outs values ('${POSTER}')`, `delete from outs`],
  ["poster under 18", `insert into minors values ('${POSTER}')`, `delete from minors`],
  ["poster hidden", `insert into hidden values ('${POSTER}')`, `delete from hidden`],
  ["poster anonymized", `update profiles set anonymized_at = now() where user_id = '${POSTER}'`, `update profiles set anonymized_at = null`],
  ["seed post hidden from a non-tester", `update declutter_wanted set is_seed = true`, `update declutter_wanted set is_seed = false`],
  ["seed listing hidden from a non-tester poster", `update declutter_items set is_seed = true where id = '${NEAR}'`, `update declutter_items set is_seed = false`],
]) {
  await db.exec(on);
  ok(`${label}: zero rows`, (await forAnswer(SELLER)).rows?.length === 0);
  await db.exec(off);
}
await db.exec(`insert into declutter_offers (item_id, seller_id, wanted_id) values ('${NEAR}', '${SELLER}', '${W}')`);
ok("already answered: replied true", (await forAnswer(SELLER)).rows?.[0]?.replied === true);
await db.exec(`delete from declutter_offers`);

// DEC-413 part 3: the caller's own lowest price, when its price drops.
const mine = await as(SELLER, `select id, refuses, floor_price_cents from declutter_my_reply_listings('${W}') order by id`);
const byId = Object.fromEntries((mine.rows ?? []).map((r) => [r.id, r]));
ok("my_reply_listings: my listings only", !mine.error && Object.keys(byId).sort().join() === [NEAR, FAR, FLAT].sort().join(), JSON.stringify(mine));
ok("my_reply_listings: lowest price with drops on", byId[NEAR]?.floor_price_cents === 8000);
ok("my_reply_listings: none with drops off (the floor is the price)", byId[FLAT] !== undefined && byId[FLAT].floor_price_cents === null);
ok("my_reply_listings: too_far still said", byId[FAR]?.refuses === "too_far" && byId[NEAR]?.refuses === null);

// Grants as written: never PUBLIC or anon.
const acl = (await db.query(`select proname, proacl::text as acl from pg_proc where proname in ('declutter_wanted_for_answer', 'declutter_my_reply_listings')`)).rows;
ok("grants: authenticated + service_role, no PUBLIC or anon", acl.length === 2 && acl.every((r) => /authenticated=X/.test(r.acl) && /service_role=X/.test(r.acl) && !/(^|[{,])=X/.test(r.acl) && !/anon=X/.test(r.acl)), JSON.stringify(acl));

console.log(fails === 0 ? "ALL OK" : `${fails} FAILED`);
process.exit(fails === 0 ? 0 : 1);
