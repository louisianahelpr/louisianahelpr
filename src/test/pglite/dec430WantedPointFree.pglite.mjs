#!/usr/bin/env node
/**
 * PGlite proof for 20261215211502_dec430_wanted_point_free.sql (Declutter deep audit 12-03, DEC-430; owner pick
 * Q25b, 12-15: a free listing can answer a Wanted post).
 *
 *   node src/test/pglite/dec430WantedPointFree.pglite.mjs                     # GREEN: the migration applied 3x
 *   NEW_MIGRATION=skip node src/test/pglite/dec430WantedPointFree.pglite.mjs  # RED: no way to tell a post about a free one
 *
 * Real bodies: the migration's column, declutter_wanted_point_free and declutter_my_wanted. Before it, the stub world
 * holds declutter_my_wanted verbatim from 20261211200000. Stubbed: member and block checks, distance, word matching
 * (declutter_wanted_pairs matches nothing here, so every listing the poster sees came from a seller telling them),
 * names and declutter_wanted_notify. pglite is not a dependency (CLAUDE.md): loaded from ~/.lh-pglite.
 */
import { readFileSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIGDIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const NEW = readFileSync(MIGDIR + "20261215211502_dec430_wanted_point_free.sql", "utf8");
const OLD_MY_WANTED = readFileSync(MIGDIR + "20261211200000_q4_113_my_wanted_deal_and_photo_state.sql", "utf8")
  .match(/CREATE OR REPLACE FUNCTION public\.declutter_my_wanted\(\)[\s\S]*?\n\$function\$;/)[0];
const skip = process.env.NEW_MIGRATION === "skip";
if (skip) console.log("NEW_MIGRATION=skip: no free answers (expect FAILs)");

let failures = 0;
const check = (name, ok, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
  if (!ok) failures++;
};
const db = new PGlite();
const tryq = async (sql, params) => {
  try { return { rows: (await db.query(sql, params)).rows }; } catch (e) { return { error: String(e.message ?? e) }; }
};
const P = "11111111-1111-4111-8111-111111111111"; // poster
const S = "22222222-2222-4222-8222-222222222222"; // seller
const W = "44444444-4444-4444-8444-444444444444"; // the post ($30 crib)
const FREE = "a0000000-0000-4000-8000-000000000001", PRICED = "a0000000-0000-4000-8000-000000000002", FAR = "a0000000-0000-4000-8000-000000000003";
await db.exec(`
create role anon; create role authenticated; create role service_role;
create schema auth;
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
create function require_feature(k text) returns void language sql as $$ select $$;
create function is_caller_banned() returns boolean language sql as $$ select false $$;
create function declutter_assert_member(b boolean) returns uuid language plpgsql as $$
begin if auth.uid() is null then raise exception 'not_authenticated'; end if; return auth.uid(); end $$;
create function declutter_seller_out(u uuid) returns boolean language sql as $$ select false $$;
create function declutter_member_out(u uuid) returns boolean language sql as $$ select false $$;
create function declutter_seller_hidden(u uuid) returns boolean language sql as $$ select false $$;
create function declutter_names_hidden(a uuid, b uuid) returns boolean language sql as $$ select false $$;
create function member_under_18(u uuid) returns boolean language sql as $$ select false $$;
create table blocks(a uuid, b uuid);
create function are_users_blocked(a uuid, b uuid) returns boolean language sql as $$ select exists (select 1 from blocks where (blocks.a = $1 and blocks.b = $2) or (blocks.a = $2 and blocks.b = $1)) $$;
create function seed_hidden_from_caller() returns boolean language sql as $$ select true $$;
create function seed_hidden_for(u uuid) returns boolean language sql as $$ select true $$;
create function declutter_miles(a numeric, b numeric, c numeric, d numeric) returns double precision language sql as $$ select abs(c - a)::double precision * 69 $$;
create function member_display_name(n text, f text default 'A neighbor') returns text language sql as $$ select coalesce(n, f) $$;
create table notes(user_id uuid, title text, message text, link text);
create function declutter_wanted_notify(u uuid, t text, m text, l text) returns integer language sql as $$ insert into notes values (u, t, m, l); select 1 $$;
create table profiles(user_id uuid primary key, full_name text);
insert into profiles values ('${P}', 'Pat T.'), ('${S}', 'Sam G.');
create table declutter_items(id uuid primary key, seller_id uuid, status text, current_price_cents int, title text, is_seed boolean default false,
  area_lat numeric default 30.2, area_lng numeric default -92.0);
insert into declutter_items (id, seller_id, status, current_price_cents, title, area_lat) values
  ('${FREE}', '${S}', 'live', 0, 'Old crib', 30.2), ('${PRICED}', '${S}', 'live', 2500, 'Crib', 30.2), ('${FAR}', '${S}', 'live', 0, 'Far crib', 31.5);
create table declutter_wanted(id uuid primary key, user_id uuid, what text, category text, max_price_cents int, radius_miles smallint default 10,
  area_lat numeric default 30.2, area_lng numeric default -92.0, status text default 'open', public boolean default true,
  expires_at timestamptz default now() + interval '30 days', is_seed boolean default false, created_at timestamptz default now(),
  photo_paths text[] default '{}', photos_cleared text[] default '{}', photos_held text[] default '{}', removed_at timestamptz);
insert into declutter_wanted (id, user_id, what, category, max_price_cents) values ('${W}', '${P}', 'crib', 'kids', 3000);
create table declutter_wanted_matches(wanted_id uuid, item_id uuid, seller_notified_at timestamptz, poster_notified_at timestamptz,
  created_at timestamptz default now(), poster_skip_reason text, primary key (wanted_id, item_id));
create function declutter_wanted_pairs(a uuid, b uuid, c boolean) returns table(wanted_id uuid, item_id uuid, miles double precision)
  language sql as $$ select null::uuid, null::uuid, 0::double precision where false $$;
create table declutter_offers(id uuid primary key, item_id uuid, buyer_id uuid, seller_id uuid, amount_cents int, status text, awaiting text,
  created_at timestamptz, respond_by timestamptz, wanted_id uuid);
create table declutter_cart_items(offer_id uuid, buyer_id uuid, status text, checkout_by timestamptz, created_at timestamptz);
create table declutter_item_photos(item_id uuid, storage_path text, position int);
`);
await db.exec(OLD_MY_WANTED);
if (!skip) for (let k = 0; k < 3; k++) await db.exec(NEW);

const as = (uid) => db.query("select set_config('request.jwt.claim.sub', $1, false)", [uid]);
const point = (item) => tryq("select public.declutter_wanted_point_free($1, $2)", [W, item]);

await as(S);
const told = await point(FREE);
check("a seller tells the post about their free listing", !told.error, told.error);
const notes = (await db.query("select * from notes where user_id = $1", [P])).rows;
check("the poster is told, by name and title, with the listing's link",
  notes.length === 1 && notes[0].title === "A free one near you"
  && notes[0].message === 'Sam G. is giving away "Old crib" near you. Ask for it on the listing.'
  && notes[0].link === `/declutter/item/${FREE}`, JSON.stringify(notes));
check("telling twice about the same listing is refused (already_replied)", /already_replied/.test((await point(FREE)).error ?? ""));
check("a priced listing is not told this way (it answers with an offer)", /item_not_free/.test((await point(PRICED)).error ?? ""));
check("a free listing outside the post's distance is refused", /listing_too_far/.test((await point(FAR)).error ?? ""));
check("no offer is made (nothing about money)", (await db.query("select count(*)::int as n from declutter_offers")).rows[0].n === 0);

await as(P);
const mine = await tryq("select matches from public.declutter_my_wanted()");
const list = mine.rows?.[0]?.matches ?? [];
check("the poster's card lists it as a free one to ask for (title, price 0)", list.length === 1 && list[0].id === FREE && list[0].price_cents === 0, mine.error ?? JSON.stringify(list));
await db.query("update declutter_items set current_price_cents = 500 where id = $1", [FREE]);
const after = (await tryq("select matches from public.declutter_my_wanted()")).rows?.[0]?.matches ?? [];
check("once it is no longer free it leaves that list", after.length === 0, JSON.stringify(after));
await db.query("update declutter_items set current_price_cents = 0 where id = $1", [FREE]);
await db.query("insert into blocks values ($1, $2)", [P, S]);
const blocked = (await tryq("select matches from public.declutter_my_wanted()")).rows?.[0]?.matches ?? [];
check("a block between them hides it", blocked.length === 0, JSON.stringify(blocked));
await as(S);
check("and a blocked poster's post can't be told (no oracle: wanted_not_found)", /wanted_not_found/.test((await tryq("select public.declutter_wanted_point_free($1, $2)", [W, PRICED])).error ?? ""));
const acl = await tryq("select has_function_privilege('anon', 'public.declutter_wanted_point_free(uuid, uuid)', 'EXECUTE') as a");
check("anon can't run it", !acl.error && acl.rows[0].a === false, acl.error);

if (failures) { console.log(`${failures} FAIL`); process.exit(1); }
console.log("all PASS");
