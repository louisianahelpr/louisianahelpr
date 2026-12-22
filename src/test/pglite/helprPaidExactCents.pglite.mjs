#!/usr/bin/env node
/**
 * PGlite proof for 20261222200103_helprs_are_paid_the_exact_cents (FTU-0805, owner 2026-12-22): a Helpr's delivery pay
 * is the exact cents, in the helper, in the payout row's CHECK and in the "New delivery near you" notice.
 *
 *   node src/test/pglite/helprPaidExactCents.pglite.mjs                       # after (3x replay)
 *   NEW_MIGRATION=skip node src/test/pglite/helprPaidExactCents.pglite.mjs    # before: must FAIL
 *
 * World: the one deliveryRaisePingsOnline.pglite.mjs builds (its stubs are listed there), plus helpr_task_payouts with
 * the money columns only and the CHECK from 20261031231150. The helper, distance, notice ref and offer trigger
 * functions are the real newest definitions before this migration.
 */
import os from "node:os";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { roundPayoutDownCents } from "../../../supabase/functions/_shared/money.ts";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG_DIR = fileURLToPath(new URL("../../../supabase/migrations/", import.meta.url));
const FILES = readdirSync(MIG_DIR).filter((f) => f.endsWith(".sql")).sort();
const THIS = "20261222200103_helprs_are_paid_the_exact_cents.sql";
const BASE = "20261027203030_helpr_go_online_for_deliveries.sql";
const SKIP = process.env.NEW_MIGRATION === "skip";
const mig = readFileSync(MIG_DIR + THIS, "utf8");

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

let failures = 0;
const check = (ok, name) => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}`); if (!ok) failures++; };
const U = (n) => `11111111-0000-0000-0000-${String(n).padStart(12, "0")}`;
const HELPR = U(1), SELLER = U(11), BUYER = U(12);

const db = new PGlite();
await db.exec(`
  create role anon; create role authenticated; create role service_role;
  create schema auth; create table auth.users (id uuid primary key);
  create function auth.uid() returns uuid language sql stable as
    $f$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $f$;
  create table public.profiles (user_id uuid primary key, latitude double precision, longitude double precision,
    ban_status text default 'active', under_13_blocked_at timestamptz);
  create table public.notifications (id bigint generated always as identity, user_id uuid, type text, title text,
    declutter_ref uuid, message text, link text, created_at timestamptz not null default now());
  create table public.helpr_tasks (
    id uuid primary key, source_kind text not null default 'declutter_delivery', source_id uuid not null,
    status text not null, size text not null default 'small', title text not null,
    pickup_area text not null, dropoff_area text not null,
    pickup_address text not null, pickup_lat numeric not null, pickup_lng numeric not null,
    dropoff_address text not null, dropoff_lat numeric not null, dropoff_lng numeric not null,
    trip_miles integer not null default 7, pay_cents integer not null default 2500, fee_cents integer not null default 195,
    raised_cents integer not null default 0,
    customer_id uuid, pickup_contact_id uuid, helpr_id uuid, released_helpr_id uuid, pickup_slot_start timestamptz,
    open_until timestamptz not null default now() + interval '2 days', latest_pickup_at timestamptz not null default now() + interval '5 days');
  create function public.feature_enabled_for_user(p_key text, p_user_id uuid) returns boolean language sql stable as $f$ select true $f$;
  create function public.helpr_task_source_require_feature(p_kind text) returns void language sql as $f$ select $f$;
  create function public.member_under_18(p uuid) returns boolean language sql stable as $f$ select false $f$;
  create function public.declutter_active_strike_count(p uuid) returns int language sql stable as $f$ select 0 $f$;
  create function public.helper_accept_missing(p uuid) returns text[] language sql stable as $f$ select '{}'::text[] $f$;
  create function public.helpr_task_assert_helpr() returns uuid language sql as $f$ select auth.uid() $f$;
  create function public.helpr_task_vehicle_fits(p_user uuid, p_size text) returns boolean language sql stable as $f$ select true $f$;
  create function public.are_users_blocked(p1 uuid, p2 uuid) returns boolean language sql stable as $f$ select false $f$;
  create function public.helpr_task_same_stripe_mode(p_a uuid, p_b uuid) returns boolean language sql stable as $f$ select true $f$;
  -- Stub (see header): stores the ref the way declutter_notify_strict does and clears it, as declutter_notify does.
  create function public.declutter_notify(p_user uuid, p_type text, p_title text, p_message text, p_link text, p_other uuid default null)
  returns void language plpgsql as $f$
  begin
    insert into public.notifications (user_id, type, title, declutter_ref, message, link)
    values (p_user, p_type, p_title, nullif(current_setting('declutter.notice_ref', true), '')::uuid, p_message, p_link);
    perform set_config('declutter.notice_ref', '', true);
  end $f$;
`);
for (const fn of ["helpr_task_distance_m", "helpr_payout_round_down_cents", "declutter_notice_ref"]) await db.exec(newest(fn));
await db.exec(readFileSync(MIG_DIR + BASE, "utf8"));
await db.exec(newest("helpr_task_offer_online"));
await db.exec(`create table public.helpr_task_payouts (id serial primary key, pay_cents int not null, fee_cents int not null,
  debt_cents int not null default 0, setup_fee_cents int not null default 0, amount_cents int not null,
  constraint helpr_task_payouts_amount check (debt_cents >= 0
    and amount_cents = public.helpr_payout_round_down_cents(pay_cents - fee_cents) - debt_cents - setup_fee_cents and amount_cents >= 0));`);
const pay = async (p, f, d, s, a) => {
  try { await db.query(`insert into public.helpr_task_payouts (pay_cents, fee_cents, debt_cents, setup_fee_cents, amount_cents) values ($1,$2,$3,$4,$5)`, [p, f, d, s, a]); return true; }
  catch (e) { if (!/helpr_task_payouts_amount/.test(String(e.message))) throw e; return false; }
};
check(await pay(3025, 195, 0, 0, 2800), "[before] a row written under the old rule: $28.30 owed, $28 stored");
if (!SKIP) for (let i = 0; i < 3; i++) await db.exec(mig); // replay-safe: applied three times

const sql = (await db.query(`select c, public.helpr_payout_round_down_cents(c) as r from generate_series(-300, 20000) c`)).rows;
check(sql.length === 20301 && sql.every((x) => x.r === x.c), "[helper] every cent from -300 to 20000 comes back as it went in");
check(sql.every((x) => x.r === roundPayoutDownCents(x.c)), "[helper] SQL and roundPayoutDownCents agree on every one");
check((await db.query(`select public.helpr_payout_round_down_cents(null) as r`)).rows[0].r === 0, "[helper] nothing owed (null) is 0");

check((await db.query(`select amount_cents from public.helpr_task_payouts`)).rows[0].amount_cents === 2800, "[rows] the old row keeps its amount");
check(await pay(3025, 195, 0, 0, 2830), "[check] the exact amount is accepted ($28.30)");
check(await pay(3025, 195, 175, 200, 2455), "[check] less a fee owed and the setup fee, still to the cent ($24.55)");
check(!(await pay(3025, 195, 0, 0, 2829)), "[check] one cent short is refused");
check(!(await pay(3025, 195, 0, 0, 2831)), "[check] one cent over is refused");
check(!(await pay(3025, 195, 175, 0, 2830)), "[check] a fee owed that was not taken off is refused");
check(!(await pay(3025, 195, -100, 0, 2930)), "[check] a negative fee owed is refused");

await db.exec(`insert into auth.users values ('${HELPR}'),('${SELLER}'),('${BUYER}');
  insert into public.profiles (user_id) values ('${HELPR}'),('${SELLER}'),('${BUYER}');
  insert into public.helpr_delivery_online (user_id, online_until, near_lat, near_lng, radius_miles)
    values ('${HELPR}', now() + interval '3 hours', 30.45, -91.15, 15);`);
const offer = async (n, payCents) => {
  await db.query(`insert into public.helpr_tasks (id, source_id, status, title, pickup_area, dropoff_area, pickup_address, pickup_lat, pickup_lng,
      dropoff_address, dropoff_lat, dropoff_lng, customer_id, pickup_contact_id, pay_cents, fee_cents)
    values ($1, $1, 'open', 'Oak dresser', 'Mid City', 'Shenandoah', '1 A St', 30.45, -91.15, '2 B St', 30.40, -91.05, $2, $3, $4, 195)`,
    [`aaaaaaaa-0000-0000-0000-00000000000${n}`, BUYER, SELLER, payCents]);
  return (await db.query(`select message from public.notifications order by id desc limit 1`)).rows[0]?.message;
};
const cents = await offer(1, 3025);
check(cents === "$28.30 for a 7-mile trip \u00b7 pickup in Mid City", `[notice] the cents are said (${cents})`);
const whole = await offer(2, 2995);
check(whole === "$28 for a 7-mile trip \u00b7 pickup in Mid City", `[notice] a whole-dollar pay shows no cents (${whole})`);

const acl = async (f) => (await db.query(`select coalesce(proacl::text, '') as a from pg_proc where proname = $1`, [f])).rows[0].a;
const h = await acl("helpr_payout_round_down_cents"), t = await acl("helpr_task_offer_online");
check(h.length > 0 && !/anon=X|(^|[{,])=X/.test(h), `[grants] a signed-out visitor cannot call the helper (${h})`);
check(t.length > 0 && !/authenticated=X|anon=X|(^|[{,])=X/.test(t), `[grants] members cannot call the trigger function (${t})`);

console.log(failures === 0 ? "\nALL PASS" : `\n${failures} FAIL${SKIP ? " (NEW_MIGRATION=skip: expected FAIL)" : ""}`);
process.exit(failures === 0 ? 0 : 1);
