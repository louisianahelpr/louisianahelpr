#!/usr/bin/env node
/**
 * PGlite proof for 20261212193712_dec437_wanted_rematch_on_price_drop.sql (Declutter deep audit 12-03, DEC-437).
 *
 *   node src/test/pglite/dec437WantedRematchOnPriceDrop.pglite.mjs                     # GREEN: the migration applied 3x
 *   NEW_MIGRATION=skip node src/test/pglite/dec437WantedRematchOnPriceDrop.pglite.mjs  # RED: the previous record_match
 *
 * A listing that cost more than the poster's highest price when it matched is alerted to the poster once its price
 * drops to it; a pair skipped for a mute is never replayed; the seller side stays once-only; a live listing whose
 * price goes down or whose words change is queued again, and a raise or a non-live edit is not.
 * Real bodies: declutter_wanted_record_match and the two triggers from the migration; declutter_wanted_on_item_live
 * from 20261016053541. Everything else is stubbed. pglite is not a dependency (CLAUDE.md): loaded from ~/.lh-pglite.
 */
import { readFileSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIGDIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const NEW = readFileSync(MIGDIR + "20261212193712_dec437_wanted_rematch_on_price_drop.sql", "utf8");
const OLD = readFileSync(MIGDIR + "20261212000000_q5_35_wanted_seller_alert_next_step.sql", "utf8");
const LIVE = readFileSync(MIGDIR + "20261016053541_declutter_wanted_price_hint.sql", "utf8");
const skip = process.env.NEW_MIGRATION === "skip";
if (skip) console.log("NEW_MIGRATION=skip: the previous record_match and no new triggers (expect FAILs)");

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
const P2 = "55555555-5555-4555-8555-555555555555"; // a muted poster
const S = "22222222-2222-4222-8222-222222222222"; // seller
const W = "33333333-3333-4333-8333-333333333333"; // the Wanted post, $40 or less
const W2 = "66666666-6666-4666-8666-666666666666"; // the muted poster's post
const item = (n) => `a0000000-0000-4000-8000-00000000000${n}`;
await db.exec(`
create role anon; create role authenticated; create role service_role;
create table declutter_wanted(id uuid primary key, user_id uuid, what text, max_price_cents int);
create table declutter_items(id uuid primary key, seller_id uuid, title text, description text, category text, status text, current_price_cents int);
create table declutter_item_private(item_id uuid, floor_price_cents int);
create table declutter_wanted_matches(wanted_id uuid, item_id uuid, seller_notified_at timestamptz, poster_notified_at timestamptz, primary key (wanted_id, item_id));
create table declutter_wanted_queue(item_id uuid primary key, queued_at timestamptz not null default now(), attempts int not null default 0);
create table declutter_offers(id uuid primary key default gen_random_uuid(), item_id uuid, seller_id uuid, wanted_id uuid);
create table notes(user_id uuid, title text, message text, link text);
create function declutter_wanted_alert_block(u uuid) returns text language sql as $$ select case when u = '${P2}' then 'muted' end $$;
create function declutter_wanted_notify(u uuid, t text, m text, l text) returns int language plpgsql as $$ begin insert into notes values (u,t,m,l); return 1; end $$;
create function declutter_money_words(c int) returns text language sql as $$ select '$' || (c/100)::text $$;
insert into declutter_wanted values ('${W}', '${P}', 'kids bike', 4000), ('${W2}', '${P2}', 'kids bike', 4000);
`);
await db.exec(fnBody(LIVE, "declutter_wanted_on_item_live"));
if (skip) {
  await db.exec(`alter table declutter_wanted_matches add column poster_skip_reason text;`);
  await db.exec(fnBody(OLD, "declutter_wanted_record_match"));
} else {
  for (let n = 0; n < 3; n++) await db.exec(NEW); // replay-safe: applied three times
}

const notes = async (u) => (await db.query(`select title, message from notes where user_id = '${u}'`)).rows;
const queued = async (id) => (await db.query(`select 1 from declutter_wanted_queue where item_id = '${id}'`)).rows.length === 1;
const match = (w, i) => db.query(`select public.declutter_wanted_record_match('${w}', '${i}', true, true) as n`).then((r) => r.rows[0].n);

// A $50 listing matches a "$40 or less" post: the poster is not told, the pair remembers why.
await db.exec(`insert into declutter_items values ('${item(1)}', '${S}', 'Kids bike', 'Blue', 'sports', 'live', 5000); insert into declutter_item_private values ('${item(1)}', 3000);`);
await match(W, item(1));
check("over the poster's price: the poster is not told", (await notes(P)).length === 0);
const sellerFirst = (await notes(S)).length;
check("the seller is told once, as before", sellerFirst === 1, String(sellerFirst));

// The seller drops it to $35: queued again, and the poster is told once.
await db.exec(`update declutter_items set current_price_cents = 3500 where id = '${item(1)}'`);
check("a price drop on a live listing queues it again", await queued(item(1)));
await match(W, item(1));
const p = await notes(P);
check("after the drop the poster is told", p.length === 1 && p[0].message === '"Kids bike" dropped to $35 near you.', JSON.stringify(p));
check("the seller is not told again", (await notes(S)).length === sellerFirst);
await match(W, item(1));
check("the poster is told only once", (await notes(P)).length === 1);

// A muted poster's pair is never replayed, even after the price drops (W6).
await db.exec(`insert into declutter_items values ('${item(2)}', '${S}', 'Kids bike 2', 'Red', 'sports', 'live', 3500)`);
await match(W2, item(2));
await db.exec(`update declutter_items set current_price_cents = 3000 where id = '${item(2)}'`);
await match(W2, item(2));
check("a muted pair is never replayed", (await notes(P2)).length === 0);

// Raises, and edits off sale, are not queued; a live title edit is.
await db.exec(`delete from declutter_wanted_queue`);
await db.exec(`update declutter_items set current_price_cents = 9000 where id = '${item(2)}'`);
check("a price raise does not queue", !(await queued(item(2))));
await db.exec(`insert into declutter_items values ('${item(3)}', '${S}', 'Lamp', 'Brass', 'home', 'draft', 2000)`);
await db.exec(`update declutter_items set title = 'Kids bike lamp' where id = '${item(3)}'`);
check("an edit to a listing that is not live does not queue", !(await queued(item(3))));
await db.exec(`update declutter_items set title = 'Kids bike, 16 inch' where id = '${item(1)}'`);
check("a title edit on a live listing queues it again", await queued(item(1)));

console.log(failures === 0 ? "ALL PASS" : `${failures} FAIL`);
process.exit(failures === 0 ? 0 : 1);
