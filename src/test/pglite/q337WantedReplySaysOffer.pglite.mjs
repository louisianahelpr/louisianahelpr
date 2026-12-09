#!/usr/bin/env node
/**
 * PGlite proof for 20261209120100_wanted_reply_notice_says_offer (fix queue 1203 Q3-37, FTU-1310): a seller's answer
 * to a Wanted post reads as an offer with a 48-hour answer, not as a "match".
 *
 *   node src/test/pglite/q337WantedReplySaysOffer.pglite.mjs                    # AFTER: migration applied 3x
 *   NEW_MIGRATION=skip node src/test/pglite/q337WantedReplySaysOffer.pglite.mjs # RED: the previous definitions
 *
 * pglite is not a dependency (CLAUDE.md): loaded from ~/.lh-pglite (PGLITE_DIR). Real bodies: declutter_wanted_reply
 * (newest before this migration: 20261110202142, then this one), declutter_notice_type (20261207200500, then this one),
 * declutter_buyer_fee_cents (20261015023613), member_display_name (20261121233442), declutter_notice_ref (20261102113853).
 * Stubbed, said so: the feature, member, block, seed and distance gates answer "allowed"; declutter_notify records the
 * row with its kind (the real declutter_notice_type) and the offer ref it was given; declutter_wanted_email records.
 */
import { readFileSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const read = (rel) => readFileSync(new URL(rel, import.meta.url).pathname, "utf8");
const MIGDIR = "../../../supabase/migrations/";
const NEW = read(`${MIGDIR}20261209120100_wanted_reply_notice_says_offer.sql`);
const MODE = process.env.NEW_MIGRATION ?? "";
if (MODE) console.log(`NEW_MIGRATION=${MODE}: running against the previous definitions (expect FAILs)`);

function cut(file, name) {
  const sql = read(MIGDIR + file);
  const m = [...sql.matchAll(new RegExp(`CREATE\\s+(?:OR\\s+REPLACE\\s+)?FUNCTION\\s+public\\.${name}\\s*\\(`, "gi"))].at(-1);
  const open = /\bAS\s+(\$\w*\$)/i.exec(sql.slice(m.index));
  const bodyStart = m.index + open.index + open[0].length;
  const close = sql.indexOf(open[1], bodyStart);
  return sql.slice(m.index, sql.indexOf(";", close) + 1);
}

let failures = 0;
const check = (name, ok, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
  if (!ok) failures++;
};

const P = "11111111-1111-4111-8111-111111111111", S = "22222222-2222-4222-8222-222222222222";
const ITEM = "a0000000-0000-4000-8000-000000000001", W = "b0000000-0000-4000-8000-000000000001";
const db = new PGlite();
await db.exec(`
create role anon; create role authenticated; create role service_role;
create schema auth; create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('t.uid', true), '')::uuid $$;
create function public.require_feature(k text) returns void language sql as $$ select $$;
create function public.is_caller_banned() returns boolean language sql as $$ select false $$;
create function public.declutter_assert_member(p boolean) returns uuid language sql as $$ select auth.uid() $$;
create function public.declutter_seller_out(u uuid) returns boolean language sql as $$ select false $$;
create function public.declutter_member_out(u uuid) returns boolean language sql as $$ select false $$;
create function public.declutter_seller_hidden(u uuid) returns boolean language sql as $$ select false $$;
create function public.are_users_blocked(a uuid, b uuid) returns boolean language sql as $$ select false $$;
create function public.member_under_18(u uuid) returns boolean language sql as $$ select false $$;
create function public.seed_hidden_from_caller() returns boolean language sql as $$ select false $$;
create function public.seed_hidden_for(u uuid) returns boolean language sql as $$ select false $$;
create function public.declutter_miles(a numeric, b numeric, c numeric, d numeric) returns double precision language sql as $$ select 1::double precision $$;
create table public.profiles(user_id uuid primary key, full_name text, is_seed boolean default false);
insert into public.profiles values ('${P}', 'Pat Thibodeaux'), ('${S}', 'Sam Guidry');
create table public.declutter_items(id uuid primary key, seller_id uuid, status text, sale_mode text, current_price_cents int, title text,
  is_seed boolean default false, area_lat numeric default 30, area_lng numeric default -92);
insert into public.declutter_items (id, seller_id, status, sale_mode, current_price_cents, title) values ('${ITEM}', '${S}', 'live', 'offers', 3000, 'Kids bike');
create table public.declutter_wanted(id uuid primary key, user_id uuid, public boolean default true, status text default 'open',
  expires_at timestamptz default now() + interval '30 days', max_price_cents int, radius_miles int default 10,
  area_lat numeric default 30, area_lng numeric default -92, is_seed boolean default false);
insert into public.declutter_wanted (id, user_id, max_price_cents) values ('${W}', '${P}', 3000);
create table public.declutter_offers(id uuid primary key default gen_random_uuid(), item_id uuid, buyer_id uuid, seller_id uuid, amount_cents int,
  awaiting text, status text default 'open', respond_by timestamptz, counter_count int default 0, wanted_id uuid, created_at timestamptz default now());
create table public.declutter_offer_events(offer_id uuid, actor_side text, action text, amount_cents int);
create table public.notes(user_id uuid, kind text, title text, message text, link text, ref text);
create table public.emails(user_id uuid, title text, message text);
create function public.declutter_wanted_email(u uuid, t text, m text, l text) returns void language sql as $$ insert into public.emails values (u, t, m) $$;
`);
await db.exec(cut("20261015023613_declutter_buyer_fee_f1.sql", "declutter_buyer_fee_cents"));
await db.exec(cut("20261121233442_member_display_name_skips_suffixes.sql", "member_display_name"));
await db.exec(cut("20261102113853_declutter_notices_retire_when_their_subject_moves_on.sql", "declutter_notice_ref"));
await db.exec(cut("20261207200500_declutter_meeting_notices_are_pickups.sql", "declutter_notice_type"));
await db.exec(`
create function public.declutter_notify(u uuid, k text, t text, m text, l text, a uuid) returns void language sql as $$
  insert into public.notes values (u, public.declutter_notice_type(k, t, l), t, m, l, nullif(current_setting('declutter.notice_ref', true), ''));
  select set_config('declutter.notice_ref', '', true);
$$;`);
await db.exec(cut("20261110202142_notice_titles_by_outcome_plain_words.sql", "declutter_wanted_reply"));
if (!MODE) for (let i = 0; i < 3; i++) await db.exec(NEW);

await db.exec(`select set_config('t.uid', '${S}', false)`);
const offer = (await db.query(`select public.declutter_wanted_reply('${W}', '${ITEM}', 2500) id`)).rows[0].id;
const n = (await db.query(`select * from public.notes where user_id = '${P}'`)).rows;
const note = n[0] ?? {};
check("one notice to the poster", n.length === 1, JSON.stringify(n));
check("FTU-1310: titled as an offer, not a match", note.title === "Offer on your Wanted post", JSON.stringify(note));
// $25.00 + 5% ($1.25) + $0.70 = $26.95: the buyer's price, as the counter sheet shows it.
check("FTU-1310: names the seller, the buyer's price with the fee, and the 48-hour answer in Buying",
  note.message === `Sam G. offers "Kids bike" for $26.95 with the fee. Open Buying to accept, decline or send a different price within 48 hours.`, JSON.stringify(note));
check("FTU-1310: still the Wanted kind, so the Wanted switches decide it", note.kind === "declutter_wanted", JSON.stringify(note));
check("FTU-1310: the notice carries this offer (opens it, retires when it moves on)", note.ref === offer, JSON.stringify({ ref: note.ref, offer }));
check("the old title keeps its kind for rows already sent",
  (await db.query(`select public.declutter_notice_type('new_offers', 'A seller has a match', '/declutter?tab=buying') k`)).rows[0].k === "declutter_wanted");
const e = (await db.query(`select * from public.emails`)).rows;
check("FTU-1310: the email has the same title and words", e.length === 1 && e[0].title === "Offer on your Wanted post" && e[0].message === note.message, JSON.stringify(e));
const o = (await db.query(`select amount_cents, awaiting, counter_count from public.declutter_offers where id = '${offer}'`)).rows[0];
check("the offer itself is unchanged (item price, buyer answers, counter 1)", o.amount_cents === 2500 && o.awaiting === "buyer" && o.counter_count === 1, JSON.stringify(o));
if (!MODE) {
  const acl = (await db.query(`select proacl::text a from pg_proc where proname = 'declutter_wanted_reply'`)).rows[0].a ?? "";
  check("grants: authenticated and service_role, not anon", /authenticated=X/.test(acl) && /service_role=X/.test(acl) && !/anon=/.test(acl), acl);
}
console.log(failures ? `\n${failures} FAILED` : "\nALL PASS");
process.exit(failures ? 1 : 0);
