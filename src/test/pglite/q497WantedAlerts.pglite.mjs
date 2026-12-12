#!/usr/bin/env node
/**
 * PGlite proof for 20261210233051_q4_97_wanted_alerts_skip_free_and_answered.sql (fix queue 12-03, packet Q4-97).
 *
 *   node src/test/pglite/q497WantedAlerts.pglite.mjs                     # GREEN: the migration applied 3x
 *   NEW_MIGRATION=skip node src/test/pglite/q497WantedAlerts.pglite.mjs  # RED: the old record_match (20261030221255)
 *
 * DEC-417: a free listing never alerts its seller about a Wanted post (it can't answer one), and the poster's alert
 * about a free listing says "is free near you", never "for $0". A priced listing still alerts both sides.
 * DEC-418: a seller who already answered the post is not alerted; the poster is not told again about the listing that
 * already answered. The pair is still recorded either way.
 * Real body: declutter_wanted_record_match (the old one from 20261030221255, the new one from this migration).
 * Everything else it calls is stubbed. pglite is not a dependency (CLAUDE.md): loaded from ~/.lh-pglite.
 */
import { readFileSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIGDIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const NEW = readFileSync(MIGDIR + "20261210233051_q4_97_wanted_alerts_skip_free_and_answered.sql", "utf8");
const OLD = readFileSync(MIGDIR + "20261030221255_declutter_wanted_match_and_manage.sql", "utf8");
const skip = process.env.NEW_MIGRATION === "skip";
if (skip) console.log("NEW_MIGRATION=skip: the old record_match (expect FAILs)");

let failures = 0;
const check = (name, ok, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
  if (!ok) failures++;
};

/** One CREATE OR REPLACE FUNCTION statement, whatever its dollar tag. */
function fnBody(sql, name) {
  const start = sql.search(new RegExp(`CREATE OR REPLACE FUNCTION public\\.${name}\\(`));
  if (start < 0) throw new Error(`no ${name}`);
  const tag = sql.slice(start).match(/AS (\$[a-z_]*\$)/)[1];
  const open = sql.indexOf(tag, start);
  const close = sql.indexOf(`${tag};`, open + tag.length);
  return sql.slice(start, close + tag.length + 1);
}

const db = new PGlite();
const P = "11111111-1111-4111-8111-111111111111"; // poster
const S = "22222222-2222-4222-8222-222222222222"; // seller
const W = "33333333-3333-4333-8333-333333333333"; // the Wanted post
const item = (n) => `a0000000-0000-4000-8000-00000000000${n}`;
await db.exec(`
create role anon; create role authenticated; create role service_role;
create table declutter_wanted(id uuid primary key, user_id uuid, what text, max_price_cents int);
create table declutter_items(id uuid primary key, seller_id uuid, title text, current_price_cents int);
create table declutter_item_private(item_id uuid, floor_price_cents int);
create table declutter_wanted_matches(wanted_id uuid, item_id uuid, seller_notified_at timestamptz, poster_notified_at timestamptz, primary key (wanted_id, item_id));
create table declutter_offers(id uuid primary key default gen_random_uuid(), item_id uuid, seller_id uuid, wanted_id uuid);
create table notes(user_id uuid, title text, message text, link text);
create function declutter_wanted_alert_block(u uuid) returns text language sql as $$ select null::text $$;
create function declutter_wanted_notify(u uuid, t text, m text, l text) returns int language plpgsql as $$ begin insert into notes values (u,t,m,l); return 1; end $$;
create function declutter_money_words(c int) returns text language sql as $$ select '$' || (c/100)::text $$;
insert into declutter_wanted values ('${W}', '${P}', 'kids bike', 4000);
`);
if (skip) {
  await db.exec(fnBody(OLD, "declutter_wanted_record_match"));
} else {
  for (let n = 0; n < 3; n++) await db.exec(NEW); // replay-safe: applied three times
}

const addItem = async (n, price, floor, seller = S) => {
  await db.exec(`insert into declutter_items values ('${item(n)}', '${seller}', 'Bike ${n}', ${price});
                 insert into declutter_item_private values ('${item(n)}', ${floor});`);
};
const match = async (n) => (await db.query(`select public.declutter_wanted_record_match('${W}', '${item(n)}', true, true) as v`)).rows[0].v;
const notes = async (who) => (await db.query(`select message from notes where user_id = '${who}' order by message`)).rows.map((r) => r.message);
const paired = async (n) => (await db.query(`select 1 from declutter_wanted_matches where wanted_id = '${W}' and item_id = '${item(n)}'`)).rows.length === 1;
const clear = () => db.exec("delete from notes; delete from declutter_wanted_matches;");

// DEC-417: a free listing (price 0, floor 0).
await addItem(1, 0, 0);
await match(1);
check("DEC-417 a free listing does not alert its seller", (await notes(S)).length === 0, JSON.stringify(await notes(S)));
const posterFree = await notes(P);
check("DEC-417 the poster hears about a free listing as free", posterFree.length === 1 && posterFree[0] === '"Bike 1" is free near you.', JSON.stringify(posterFree));
check("DEC-417 never \"$0\"", !posterFree.some((m) => m.includes("$0")));
check("DEC-417 the pair is recorded", await paired(1));
await clear();

// A priced listing still alerts both sides (the fix doesn't silence real matches). A different seller each time, so the
// one-per-poster-per-week cap of the first never hides the next.
const S2 = "44444444-4444-4444-8444-444444444444";
await addItem(2, 3000, 2500, S2);
await match(2);
check("a priced listing still alerts its seller", (await notes(S2)).length === 1, JSON.stringify(await notes(S2)));
check("a priced listing still tells the poster with its price", JSON.stringify(await notes(P)) === JSON.stringify(['"Bike 2" was just listed near you for $30.']), JSON.stringify(await notes(P)));
await clear();

// DEC-418: the seller already answered the post with this listing (a quick-list reply), then the sweep pairs them.
const S3 = "55555555-5555-4555-8555-555555555555";
await addItem(3, 3000, 2500, S3);
await db.exec(`insert into declutter_offers(item_id, seller_id, wanted_id) values ('${item(3)}', '${S3}', '${W}')`);
await match(3);
check("DEC-418 a seller who already answered is not alerted", (await notes(S3)).length === 0, JSON.stringify(await notes(S3)));
check("DEC-418 the poster is not told again about the listing that answered", (await notes(P)).length === 0, JSON.stringify(await notes(P)));
check("DEC-418 the pair is still recorded", await paired(3));
await clear();

// DEC-418: the same seller answered with another listing; a second listing of theirs matches later.
const S4 = "66666666-6666-4666-8666-666666666666";
await addItem(4, 3000, 2500, S4);
await addItem(5, 3500, 2000, S4);
await db.exec(`insert into declutter_offers(item_id, seller_id, wanted_id) values ('${item(4)}', '${S4}', '${W}')`);
await match(5);
check("DEC-418 a seller who answered with another listing is not alerted", (await notes(S4)).length === 0, JSON.stringify(await notes(S4)));
check("DEC-418 the poster still hears about a different listing", (await notes(P)).length === 1, JSON.stringify(await notes(P)));

console.log(failures === 0 ? "ALL PASS" : `${failures} FAIL`);
process.exit(failures === 0 ? 0 : 1);
