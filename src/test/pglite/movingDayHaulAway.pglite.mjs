#!/usr/bin/env node
/**
 * PGlite proof for 20261215091000_dec521_moving_day_haul_away (DEC-521): an item in a moving sale can be hauled away
 * from 2 days before its move-out date (Chicago midnight), not only after 14 days on sale; nothing else opens.
 *
 *   node src/test/pglite/movingDayHaulAway.pglite.mjs                       # after (3x replay)
 *   NEW_MIGRATION=skip node src/test/pglite/movingDayHaulAway.pglite.mjs    # before: must FAIL
 *   MUTANT=<name> node src/test/pglite/movingDayHaulAway.pglite.mjs         # a planted defect: must FAIL
 *
 * World: the tables the two functions read, with the columns they use. Stubbed, and said so: require_feature (yes),
 * is_caller_banned (no), declutter_haul_job_hold ('none'), declutter_notify (no-op). The functions themselves are the
 * real ones: the newest definitions before this migration, then this migration's.
 */
import os from "node:os";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG_DIR = fileURLToPath(new URL("../../../supabase/migrations/", import.meta.url));
const FILES = readdirSync(MIG_DIR).filter((f) => f.endsWith(".sql")).sort();
const THIS = "20261215091000_dec521_moving_day_haul_away.sql";
const SKIP = process.env.NEW_MIGRATION === "skip";
const MUTANT = process.env.MUTANT ?? "";

function newest(name, before) {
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
  // The link keeps the 14-day wait (only the state says eligible).
  link: ["               CASE WHEN v_item.in_moving_sale THEN", "               CASE WHEN false THEN"],
  // The state ignores the moving sale flag: every item with a move date opens early.
  flag: ["                        CASE WHEN i.in_moving_sale THEN", "                        CASE WHEN true THEN"],
  // Opens on the move-out day itself, not 2 days before.
  days: ["                          (SELECT ((ip.move_out_on - 2)::timestamp", "                          (SELECT ((ip.move_out_on - 0)::timestamp"],
};
let mig = readFileSync(MIG_DIR + THIS, "utf8");
if (MUTANT) {
  const m = MUTANTS[MUTANT];
  if (!m || !mig.includes(m[0])) throw new Error(`mutant ${MUTANT} did not apply`);
  mig = mig.replace(m[0], m[1]);
}

let failures = 0;
const check = (ok, name) => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}`); if (!ok) failures++; };
const SELLER = "11111111-0000-0000-0000-000000000001";
const I = (n) => `cccccccc-0000-0000-0000-${String(n).padStart(12, "0")}`;
const JOB = "dddddddd-0000-0000-0000-000000000001";

const db = new PGlite();
await db.exec(`
  create role anon; create role authenticated; create role service_role;
  create schema auth; create table auth.users (id uuid primary key);
  create function auth.uid() returns uuid language sql stable as
    $f$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $f$;
  create table public.declutter_items (id uuid primary key, seller_id uuid, title text, description text, delivery_size text,
    status text, live_at timestamptz, submitted_at timestamptz, created_at timestamptz default now(), updated_at timestamptz,
    in_moving_sale boolean not null default false);
  create table public.declutter_item_private (item_id uuid primary key, pickup_address text, move_out_on date, seller_id uuid);
  create table public.declutter_item_photos (item_id uuid, storage_path text, position int);
  create table public.declutter_cart_items (item_id uuid, status text);
  create table public.declutter_haul_aways (item_id uuid primary key, job_id uuid, prior_status text, updated_at timestamptz default now());
  create table public.jobs (id uuid primary key, customer_id uuid, status text, payment_status text, stripe_session_id text);
  create table public.declutter_offers (id uuid, item_id uuid, buyer_id uuid, status text, close_reason text, closed_at timestamptz, updated_at timestamptz);
  create table public.declutter_offer_events (offer_id uuid, actor_side text, action text);
  create function public.require_feature(k text) returns void language sql as $f$ select $f$;
  create function public.is_caller_banned() returns boolean language sql as $f$ select false $f$;
  create function public.declutter_haul_job_hold(j uuid) returns text language sql as $f$ select 'none' $f$;
  create function public.declutter_notify(a uuid, b text, c text, d text, e text, f uuid default null) returns void language sql as $f$ select $f$;
`);
for (const fn of ["declutter_haul_away_state", "declutter_link_haul_away"]) await db.exec(newest(fn, THIS));
if (!SKIP) for (let i = 0; i < 3; i++) await db.exec(mig);

const day = (n) => `(now() at time zone 'America/Chicago')::date + ${n}`;
await db.exec(`insert into auth.users values ('${SELLER}');
  insert into public.jobs values ('${JOB}', '${SELLER}', 'open', 'unpaid', null);`);
// 1: moving sale, moves tomorrow, listed 3 days ago -> opens now.  2: moving sale, moves in 10 days -> waits.
// 3: NOT in a moving sale, same move date as 1 -> waits (14 days).  4: moving sale, paused -> refused.
// 5: moving sale, moves in exactly 2 days -> opens now.  6: moving sale, moves in 3 days -> waits.
const items = [
  [1, true, "live", 1], [2, true, "live", 10], [3, false, "live", 1], [4, true, "paused", 1], [5, true, "live", 2], [6, true, "live", 3],
];
for (const [n, sale, status, moveIn] of items) {
  await db.exec(`insert into public.declutter_items (id, seller_id, title, status, live_at, in_moving_sale)
      values ('${I(n)}', '${SELLER}', 'Item ${n}', '${status}', now() - interval '3 days', ${sale});
    insert into public.declutter_item_private values ('${I(n)}', '1 Same St', ${day(moveIn)}, '${SELLER}');`);
}
await db.exec(`set request.jwt.claim.sub = '${SELLER}'`);
const state = async () => Object.fromEntries((await db.query(`select item_id::text as id, state from public.declutter_haul_away_state(null)`)).rows.map((r) => [r.id, r.state]));
const s = await state();
check(s[I(1)] === "eligible", `[state] a moving-sale item 3 days up, moving tomorrow, can be hauled away (${s[I(1)]})`);
check(s[I(5)] === "eligible", `[state] moving in exactly 2 days: open (${s[I(5)]})`);
check(s[I(6)] === "too_soon", `[state] moving in 3 days: still waits (${s[I(6)]})`);
check(s[I(2)] === "too_soon", `[state] moving in 10 days: still waits (${s[I(2)]})`);
check(s[I(3)] === "too_soon", `[state] an item NOT in a moving sale keeps the 14-day wait (${s[I(3)]})`);
check(!(I(4) in s), "[state] a paused item is not offered (the default list is live and ended only)");
const opens = (await db.query(`select eligible_at <= now() + interval '9 days' as soon from public.declutter_haul_away_state(array['${I(2)}']::uuid[])`)).rows[0]?.soon;
check(opens === true, "[state] a moving-sale item's opening date is 2 days before the move, not 14 days after listing");

const link = async (ids) => {
  try { await db.query(`select public.declutter_link_haul_away($1::uuid[], $2)`, [ids, JOB]); return "ok"; }
  catch (e) { return String(e.message); }
};
check(await link([I(3)]) === "haul_away_too_soon", "[link] an item not in a moving sale is still too soon");
check(await link([I(6)]) === "haul_away_too_soon", "[link] a moving-sale item 3 days before the move is still too soon");
check(await link([I(4)]) === "haul_away_not_unsold", "[link] a paused moving-sale item is still refused");
const got = await link([I(1), I(5)]);
check(got === "ok", `[link] moving-sale items within 2 days of the move link to the job (${got})`);
const linked = (await db.query(`select count(*)::int as n from public.declutter_haul_aways where job_id = $1`, [JOB])).rows[0].n;
const ended = (await db.query(`select count(*)::int as n from public.declutter_items where id in ('${I(1)}', '${I(5)}') and status = 'ended'`)).rows[0].n;
check(linked === 2 && ended === 2, `[link] both are linked and off sale (${linked} linked, ${ended} ended)`);

const tag = SKIP ? " (NEW_MIGRATION=skip: expected FAIL)" : MUTANT ? ` (MUTANT=${MUTANT}: expected FAIL)` : " (3x replay)";
console.log(failures === 0 ? `\nALL PASS${tag}` : `\n${failures} FAIL${tag}`);
process.exit(failures === 0 ? 0 : 1);
