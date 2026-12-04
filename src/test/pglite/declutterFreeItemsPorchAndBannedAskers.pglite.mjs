#!/usr/bin/env node
/**
 * PGlite proof for 20261204004921_declutter_free_items_porch_and_banned_askers (fix queue 1203 Q4-64: DEC-387,
 * DEC-393, DEC-384, DEC-385; review pass: the third-strike trigger and both backfills).
 *
 *   node src/test/pglite/declutterFreeItemsPorchAndBannedAskers.pglite.mjs                  # after (3x replay)
 *   MUTANT=<name> node src/test/pglite/declutterFreeItemsPorchAndBannedAskers.pglite.mjs    # a planted defect: must FAIL
 *
 * World: the columns the three functions read, the REAL declutter_member_out (its newest definition before this file),
 * and this migration run verbatim. Stubbed, and said so: declutter_notify (records the notice), declutter_haul_away_opted_in
 * (false), log_cron_defect, declutter_names_hidden / is_test_member / profile_review_same_person (false),
 * member_display_name, get_public_profile_stats, are_users_blocked (a table) and declutter_active_strike_count (a table).
 */
import os from "node:os";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG_DIR = fileURLToPath(new URL("../../../supabase/migrations/", import.meta.url));
const FILES = readdirSync(MIG_DIR).filter((f) => f.endsWith(".sql")).sort();
const THIS = "20261204004921_declutter_free_items_porch_and_banned_askers.sql";
const MUTANT = process.env.MUTANT ?? "";

function newest(name, before = THIS) {
  for (let i = FILES.length - 1; i >= 0; i--) {
    if (FILES[i] >= before) continue;
    const src = readFileSync(MIG_DIR + FILES[i], "utf8");
    const start = src.lastIndexOf(`CREATE OR REPLACE FUNCTION public.${name}(`);
    if (start < 0) continue;
    const tag = /AS\s+(\$[A-Za-z_]*\$)/.exec(src.slice(start))[1];
    const open = src.indexOf(tag, start);
    return src.slice(start, src.indexOf(tag, open + tag.length) + tag.length) + ";";
  }
  throw new Error(`${name}: no definition before ${before}`);
}

const MUTANTS = {
  // DEC-387: the ways are left as they were.
  porch: ["             handovers = CASE WHEN 'porch' = ANY (COALESCE(handovers, ARRAY['porch']::text[])) THEN handovers\n                              ELSE array_append(handovers, 'porch') END,",
          "             handovers = handovers,"],
  // DEC-393: the old "claim" words.
  claim: ["Nothing was charged. Open it to ask for it.'", "Nothing was charged. You can claim it.'"],
  // DEC-384: banned and 3-strike askers listed again.
  out: ["       AND NOT public.declutter_member_out(r.requester_id)\n     ORDER BY r.created_at;", "     ORDER BY r.created_at;"],
  // DEC-384: a ban leaves the asks open.
  ban: ["    UPDATE public.declutter_free_requests\n       SET status = 'expired', closed_at = now()\n     WHERE requester_id = NEW.user_id AND status = 'open';", "    NULL;"],
  // DEC-385: a block leaves the free asks between the two open.
  block: ["    UPDATE public.declutter_free_requests\n       SET status = 'withdrawn', closed_at = now()\n     WHERE status = 'open'\n", "    UPDATE public.declutter_free_requests\n       SET status = 'withdrawn', closed_at = now()\n     WHERE false\n"],
  // DEC-384 (review pass): the third strike leaves the asks open.
  strike: ["    IF public.declutter_active_strike_count(NEW.user_id) >= 3 THEN", "    IF false THEN"],
  // DEC-384 (review pass): members already out keep their open asks.
  backfillOut: [" WHERE status = 'open'\n   AND public.declutter_member_out(requester_id);", " WHERE false\n   AND public.declutter_member_out(requester_id);"],
  // DEC-385 (review pass): asks between members who blocked each other earlier stay open.
  backfillBlock: [" WHERE r.status = 'open'\n   AND EXISTS (SELECT 1 FROM public.user_blocks b", " WHERE false\n   AND EXISTS (SELECT 1 FROM public.user_blocks b"],
};
let mig = readFileSync(MIG_DIR + THIS, "utf8");
if (MUTANT) {
  const m = MUTANTS[MUTANT];
  if (!m || !mig.includes(m[0])) throw new Error(`mutant ${MUTANT} did not apply`);
  mig = mig.replace(m[0], m[1]);
}

let failures = 0;
const check = (ok, name, got) => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : `  (got ${JSON.stringify(got)})`}`); if (!ok) failures++; };
const U = (n) => `11111111-0000-0000-0000-${String(n).padStart(12, "0")}`;
const I = (n) => `22222222-0000-0000-0000-${String(n).padStart(12, "0")}`;
const SELLER = U(1), BUYER = U(2), OK_ASKER = U(3), BANNED = U(4), STRUCK = U(5), LATER_BANNED = U(6), STRANGER = U(7);

const db = new PGlite();
await db.exec(`
  create role anon; create role authenticated; create role service_role;
  create schema auth;
  create function auth.uid() returns uuid language sql stable as $f$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $f$;
  create table public.profiles (user_id uuid primary key, full_name text, ban_status text not null default 'active',
    auto_suspended_until timestamptz, anonymized_at timestamptz);
  create table public.declutter_items (id uuid primary key, seller_id uuid not null, status text not null default 'live', title text not null,
    price_cents integer not null, current_price_cents integer not null, live_at timestamptz, submitted_at timestamptz,
    created_at timestamptz not null default now(), updated_at timestamptz default now(), seller_hidden boolean not null default false,
    handovers text[], porch_ok boolean not null default true,
    constraint ways check (handovers is null or handovers <@ array['porch', 'pickup_home', 'seller_delivery', 'meetup', 'delivery']::text[]));
  create table public.declutter_item_private (item_id uuid primary key, auto_free_days integer, floor_price_cents integer,
    drop_stop_cents integer, auto_free_day12 boolean default false, updated_at timestamptz);
  create table public.declutter_offers (id uuid primary key default gen_random_uuid(), item_id uuid, buyer_id uuid, status text,
    closed_at timestamptz, updated_at timestamptz, seller_id uuid, voided_by_line uuid);
  create table public.declutter_swap_offers (id uuid primary key default gen_random_uuid(), buyer_id uuid, seller_id uuid, status text,
    closed_at timestamptz, updated_at timestamptz);
  create table public.user_blocks (blocker_id uuid, blocked_id uuid);
  create table public.error_logs (severity text, message text, tags jsonb, context jsonb);
  create table public.declutter_offer_events (offer_id uuid, actor_side text, action text);
  create table public.declutter_price_alerts (item_id uuid, user_id uuid, sent_at timestamptz);
  create table public.declutter_free_requests (id uuid primary key default gen_random_uuid(), item_id uuid, requester_id uuid, seller_id uuid,
    status text not null default 'open' check (status in ('open', 'picked', 'not_picked', 'withdrawn', 'expired')),
    created_at timestamptz not null default now(), closed_at timestamptz, pickup_at timestamptz);
  create table public.declutter_orders (buyer_id uuid, seller_id uuid, status text, is_seed boolean);
  create table public.notes (user_id uuid, title text, message text, link text);
  create table public.blocks (a uuid, b uuid);
  create table public.strikes (user_id uuid, n integer);
  create table public.declutter_strikes (id uuid primary key default gen_random_uuid(), user_id uuid not null);
  create function public.declutter_notify(p_user uuid, p_type text, p_title text, p_message text, p_link text, p_other uuid default null)
    returns void language sql as $f$ insert into public.notes values (p_user, p_title, p_message, p_link) $f$;
  create function public.declutter_haul_away_opted_in(p uuid) returns boolean language sql as $f$ select false $f$;
  create function public.log_cron_defect(a text, b text, c text, d jsonb) returns void language sql as $f$ select $f$;
  create function public.declutter_names_hidden(a uuid, b uuid) returns boolean language sql as $f$ select false $f$;
  create function public.is_test_member(a uuid) returns boolean language sql as $f$ select false $f$;
  create function public.profile_review_same_person(a uuid, b uuid) returns boolean language sql as $f$ select false $f$;
  create function public.member_display_name(n text, d text) returns text language sql as $f$ select coalesce(n, d) $f$;
  create function public.get_public_profile_stats(ids uuid[]) returns table(avg_rating numeric, review_count integer)
    language sql as $f$ select null::numeric, 0 $f$;
  create function public.are_users_blocked(x uuid, y uuid) returns boolean language sql as $f$
    select exists (select 1 from public.blocks where (a = x and b = y) or (a = y and b = x)) $f$;
  create function public.declutter_active_strike_count(u uuid) returns integer language sql as $f$
    select coalesce((select n from public.strikes where user_id = u), 0)
         + (select count(*)::integer from public.declutter_strikes where user_id = u) $f$;
`);
await db.exec(newest("declutter_member_out"));

// Before this migration (review pass): open asks the backfills must close, and ones they must leave alone.
const PRE_BANNED = U(10), PRE_STRUCK = U(11), PRE_BLOCKER = U(12), PRE_OK = U(13), PRE_GIVER = U(14);
await db.exec(`
  insert into public.profiles (user_id, full_name, ban_status) values
    ('${PRE_BANNED}', 'Ja', 'banned'), ('${PRE_STRUCK}', 'Ka', 'active'), ('${PRE_BLOCKER}', 'Li', 'active'),
    ('${PRE_OK}', 'Mo', 'active'), ('${PRE_GIVER}', 'Ni', 'active');
  insert into public.strikes values ('${PRE_STRUCK}', 3);
  insert into public.user_blocks values ('${PRE_GIVER}', '${PRE_BLOCKER}');
  insert into public.declutter_free_requests (item_id, requester_id, seller_id) values
    ('${I(7)}', '${PRE_BANNED}', '${PRE_GIVER}'), ('${I(7)}', '${PRE_STRUCK}', '${PRE_GIVER}'),
    ('${I(7)}', '${PRE_BLOCKER}', '${PRE_GIVER}'), ('${I(8)}', '${PRE_GIVER}', '${PRE_BLOCKER}'),
    ('${I(7)}', '${PRE_OK}', '${PRE_GIVER}'), ('${I(9)}', '${PRE_BLOCKER}', '${PRE_OK}');
`);
for (let i = 0; i < 3; i++) await db.exec(mig);
{
  const pre = Object.fromEntries((await db.query(`select requester_id || ':' || item_id as k, status from public.declutter_free_requests`)).rows.map((r) => [r.k, r.status]));
  check(pre[`${PRE_BANNED}:${I(7)}`] === "expired", "DEC-384 backfill: a member banned before this ran has their open ask closed", pre[`${PRE_BANNED}:${I(7)}`]);
  check(pre[`${PRE_STRUCK}:${I(7)}`] === "expired", "DEC-384 backfill: a 3-strike member's open ask is closed", pre[`${PRE_STRUCK}:${I(7)}`]);
  check(pre[`${PRE_BLOCKER}:${I(7)}`] === "withdrawn" && pre[`${PRE_GIVER}:${I(8)}`] === "withdrawn",
    "DEC-385 backfill: asks between two members who blocked each other earlier close, either way round", [pre[`${PRE_BLOCKER}:${I(7)}`], pre[`${PRE_GIVER}:${I(8)}`]]);
  check(pre[`${PRE_OK}:${I(7)}`] === "open" && pre[`${PRE_BLOCKER}:${I(9)}`] === "open",
    "backfill control: an ask with no ban, strikes or block between the two stays open", [pre[`${PRE_OK}:${I(7)}`], pre[`${PRE_BLOCKER}:${I(9)}`]]);
}

await db.exec(`
  insert into public.profiles (user_id, full_name, ban_status) values
    ('${SELLER}', 'Ann', 'active'), ('${BUYER}', 'Bo', 'active'), ('${OK_ASKER}', 'Cy', 'active'),
    ('${BANNED}', 'Di', 'banned'), ('${STRUCK}', 'Ed', 'active'), ('${LATER_BANNED}', 'Fa', 'active'), ('${STRANGER}', 'Gu', 'active');
  insert into public.strikes values ('${STRUCK}', 3);
  insert into public.declutter_items (id, seller_id, title, price_cents, current_price_cents, live_at, handovers, porch_ok) values
    ('${I(1)}', '${SELLER}', 'Meetup lamp', 2000, 2000, now() - interval '20 days', array['meetup'], false),
    ('${I(2)}', '${SELLER}', 'Porch rug', 2000, 2000, now() - interval '20 days', array['porch', 'meetup'], true),
    ('${I(3)}', '${SELLER}', 'Free chair', 0, 0, now() - interval '1 day', array['porch'], true),
    ('${I(4)}', '${SELLER}', 'Older lamp', 2000, 2000, now() - interval '20 days', null, true);
  insert into public.declutter_item_private (item_id, auto_free_days) values ('${I(1)}', 10), ('${I(2)}', 10), ('${I(4)}', 10);
  insert into public.declutter_offers (item_id, buyer_id, status) values ('${I(1)}', '${BUYER}', 'open');
  insert into public.declutter_free_requests (item_id, requester_id, seller_id) values
    ('${I(3)}', '${OK_ASKER}', '${SELLER}'), ('${I(3)}', '${BANNED}', '${SELLER}'), ('${I(3)}', '${STRUCK}', '${SELLER}'),
    ('${I(3)}', '${LATER_BANNED}', '${SELLER}');
`);

// DEC-387 + DEC-393: the evening sweep.
const n = (await db.query("select public.declutter_auto_free_due() as n")).rows[0].n;
check(n === 3, "DEC-387 three priced listings past their day become free", n);
const items = Object.fromEntries((await db.query("select id, handovers, porch_ok, current_price_cents from public.declutter_items")).rows.map((r) => [r.id, r]));
check(items[I(1)].current_price_cents === 0 && JSON.stringify(items[I(1)].handovers) === JSON.stringify(["meetup", "porch"]) && items[I(1)].porch_ok === true,
  "DEC-387 a meetup-only listing that turns free can be picked up from the porch", items[I(1)]);
check(JSON.stringify(items[I(2)].handovers) === JSON.stringify(["porch", "meetup"]) && items[I(2)].porch_ok === true,
  "DEC-387 control: a listing that already allowed the porch keeps its ways", items[I(2)]);
check(items[I(4)].handovers === null && items[I(4)].porch_ok === true, "DEC-387 control: no ways saved (porch by default) stays as it was", items[I(4)]);
const offerNote = (await db.query(`select message from public.notes where user_id = '${BUYER}'`)).rows.map((r) => r.message);
check(offerNote.length === 1 && offerNote[0] === '"Meetup lamp" is now free, so your offer is closed. Nothing was charged. Open it to ask for it.',
  "DEC-393 the offer-maker is told to ask for it, never to claim it", offerNote);

// DEC-384: the giver's list.
const list = async () => {
  await db.exec(`select set_config('request.jwt.claim.sub', '${SELLER}', false)`);
  const rows = (await db.query(`select requester_id from public.declutter_free_requests_for_item('${I(3)}')`)).rows.map((r) => r.requester_id);
  await db.exec(`select set_config('request.jwt.claim.sub', '', false)`);
  return rows;
};
const before = await list();
check(before.includes(OK_ASKER) && before.includes(LATER_BANNED), "DEC-384 control: people the giver can pick are listed", before);
check(!before.includes(BANNED), "DEC-384 a banned asker is not listed (the Pick button always failed)", before);
check(!before.includes(STRUCK), "DEC-384 a 3-strike asker is not listed", before);

// DEC-384: a ban closes that member's open asks, with no notice.
const notesBefore = (await db.query("select count(*)::int as c from public.notes")).rows[0].c;
await db.exec(`update public.profiles set ban_status = 'banned' where user_id = '${LATER_BANNED}'`);
const st = (await db.query(`select status, closed_at from public.declutter_free_requests where requester_id = '${LATER_BANNED}'`)).rows[0];
check(st.status === "expired" && st.closed_at !== null, "DEC-384 a ban closes the member's open free asks", st);
const okSt = (await db.query(`select status from public.declutter_free_requests where requester_id = '${OK_ASKER}'`)).rows[0].status;
check(okSt === "open", "DEC-384 control: other members' asks stay open", okSt);
const notesAfter = (await db.query("select count(*)::int as c from public.notes")).rows[0].c;
check(notesAfter === notesBefore, "DEC-384 the closing sends no notice", notesAfter - notesBefore);

// DEC-385: a block closes the open free asks between the two (either way round), with no notice.
const BLOCKED = U(8), OTHER_GIVER = U(9);
await db.exec(`
  insert into public.profiles (user_id, full_name) values ('${BLOCKED}', 'Hu'), ('${OTHER_GIVER}', 'Iv');
  insert into public.declutter_free_requests (item_id, requester_id, seller_id) values
    ('${I(3)}', '${BLOCKED}', '${SELLER}'), ('${I(5)}', '${SELLER}', '${BLOCKED}'), ('${I(6)}', '${BLOCKED}', '${OTHER_GIVER}');
`);
const notesB = (await db.query("select count(*)::int as c from public.notes")).rows[0].c;
await db.exec(`insert into public.user_blocks values ('${SELLER}', '${BLOCKED}')`);
const asks = Object.fromEntries((await db.query(`select item_id, status, closed_at from public.declutter_free_requests where requester_id = '${BLOCKED}' or seller_id = '${BLOCKED}'`)).rows.map((r) => [r.item_id, r]));
check(asks[I(3)].status === "withdrawn" && asks[I(3)].closed_at !== null, "DEC-385 the blocked member's ask on the giver's item closes", asks[I(3)]);
check(asks[I(5)].status === "withdrawn", "DEC-385 the giver's own ask on the blocked member's item closes too", asks[I(5)]);
check(asks[I(6)].status === "open", "DEC-385 control: the blocked member's ask with someone else stays open", asks[I(6)]);
check((await db.query(`select status from public.declutter_free_requests where requester_id = '${OK_ASKER}'`)).rows[0].status === "open",
  "DEC-385 control: other askers on the same item stay open", null);
const notesB2 = (await db.query("select count(*)::int as c from public.notes")).rows[0].c;
check(notesB2 === notesB, "DEC-385 the closing sends no notice", notesB2 - notesB);

// DEC-384 (review pass): the third active strike closes the member's open asks; a first strike does not.
const TWO = U(15), NONE = U(16);
await db.exec(`
  insert into public.profiles (user_id, full_name) values ('${TWO}', 'Ol'), ('${NONE}', 'Pa');
  insert into public.strikes values ('${TWO}', 2);
  insert into public.declutter_free_requests (item_id, requester_id, seller_id) values ('${I(3)}', '${TWO}', '${SELLER}'), ('${I(3)}', '${NONE}', '${SELLER}');
  insert into public.declutter_strikes (user_id) values ('${TWO}'), ('${NONE}');
`);
const third = Object.fromEntries((await db.query(`select requester_id, status from public.declutter_free_requests where requester_id in ('${TWO}', '${NONE}')`)).rows.map((r) => [r.requester_id, r.status]));
check(third[TWO] === "expired", "DEC-384 the third strike closes the member's open free asks", third[TWO]);
check(third[NONE] === "open", "DEC-384 control: a first strike leaves the asks open", third[NONE]);

// Authz unchanged: a stranger cannot read the giver's list.
await db.exec(`select set_config('request.jwt.claim.sub', '${STRANGER}', false)`);
let refused = false;
try { await db.query(`select * from public.declutter_free_requests_for_item('${I(3)}')`); } catch (e) { refused = /item_not_found/.test(String(e.message)); }
check(refused, "control: only the giver reads the askers (item_not_found for anyone else)", refused);

console.log(failures ? `\n${failures} FAILED` : "\nALL PASS");
process.exit(failures ? 1 : 0);
