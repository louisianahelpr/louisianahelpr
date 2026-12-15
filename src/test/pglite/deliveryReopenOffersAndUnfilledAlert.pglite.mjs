#!/usr/bin/env node
/**
 * PGlite proof for 20261215090000_dec197_delivery_reopen_offers_and_unfilled_alert (DEC-197): a delivery put back up
 * (helpr_task_reopen / the buyer's re-post) is offered to online Helprs in range again, never to the Helpr who just left
 * it; and a real delivery open 12 hours with no Helpr alerts every admin once (seed and test members' tasks never).
 *
 *   node src/test/pglite/deliveryReopenOffersAndUnfilledAlert.pglite.mjs                       # after (3x replay)
 *   NEW_MIGRATION=skip node src/test/pglite/deliveryReopenOffersAndUnfilledAlert.pglite.mjs    # before: must FAIL
 *   MUTANT=<name> node src/test/pglite/deliveryReopenOffersAndUnfilledAlert.pglite.mjs         # a planted defect: must FAIL
 *
 * World: as deliveryRaisePingsOnline.pglite.mjs (the REAL helpr_task_distance_m, helpr_payout_round_down_cents,
 * declutter_notice_ref; 20261027203030 and 20261210202012 themselves), plus released_helpr_id, is_seed and created_at
 * on helpr_tasks, user_roles and error_logs. Stubbed, and said so: declutter_notify (an insert that stores the notice
 * ref), is_test_subject (a member listed in test_members), and every "could this Helpr take it" check as always-yes
 * (helprGoOnline.pglite.mjs proves each refusal).
 */
import os from "node:os";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG_DIR = fileURLToPath(new URL("../../../supabase/migrations/", import.meta.url));
const FILES = readdirSync(MIG_DIR).filter((f) => f.endsWith(".sql")).sort();
const THIS = "20261215090000_dec197_delivery_reopen_offers_and_unfilled_alert.sql";
const RAISE = "20261210202012_delivery_raise_pings_online_helprs.sql";
const BASE = "20261027203030_helpr_go_online_for_deliveries.sql";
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
  // The reopen is offered back to the Helpr who just left it.
  released: ["       AND NOT (v_reopen AND h.user_id IS NOT DISTINCT FROM NEW.released_helpr_id)\n", ""],
  // No trigger on a reopen.
  notrigger: ["CREATE TRIGGER trg_helpr_tasks_offer_reopen AFTER UPDATE OF status ON public.helpr_tasks\n  FOR EACH ROW WHEN (NEW.status = 'open' AND OLD.status IS DISTINCT FROM 'open') EXECUTE FUNCTION public.helpr_task_offer_online();", ""],
  // Raise and reopen are not told apart: every UPDATE is a raise again (a reopen returns at the raised_cents check).
  tgop: ["v_raise boolean := TG_OP = 'UPDATE' AND TG_NAME = 'trg_helpr_tasks_offer_raise';", "v_raise boolean := TG_OP = 'UPDATE';"],
  // The alert reaches test data.
  seed: ["       AND k.is_seed IS NOT TRUE\n", ""],
  // The alert is sent every hour, not once.
  claim: ["    UPDATE public.helpr_tasks SET unfilled_alerted_at = now() WHERE id = t.id AND unfilled_alerted_at IS NULL;\n    CONTINUE WHEN NOT FOUND;\n", ""],
  // A reopen does not restart the 12-hour clock.
  clock: ["    NEW.open_since := now();\n", ""],
};
let mig = readFileSync(MIG_DIR + THIS, "utf8");
if (MUTANT) {
  const m = MUTANTS[MUTANT];
  if (!m || !mig.includes(m[0])) throw new Error(`mutant ${MUTANT} did not apply`);
  mig = mig.replace(m[0], m[1]);
}

let failures = 0;
const check = (ok, name) => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}`); if (!ok) failures++; };

const U = (n) => `11111111-0000-0000-0000-${String(n).padStart(12, "0")}`;
const NEAR = U(1), LEFT = U(2), FAR = U(4), ADMIN = U(9), SELLER = U(11), BUYER = U(12), TESTBUYER = U(13);
const TASK = "aaaaaaaa-0000-0000-0000-000000000001", SEEDTASK = "aaaaaaaa-0000-0000-0000-000000000002", TESTTASK = "aaaaaaaa-0000-0000-0000-000000000003";
const ORDER = "bbbbbbbb-0000-0000-0000-000000000001";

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
  create table public.user_roles (user_id uuid, role text);
  create table public.error_logs (severity text, message text, tags jsonb, context jsonb);
  create table public.test_members (user_id uuid primary key);
  create table public.helpr_tasks (
    id uuid primary key, source_kind text not null default 'declutter_delivery', source_id uuid not null,
    status text not null, size text not null default 'small', title text not null,
    pickup_area text not null, dropoff_area text not null,
    pickup_address text not null, pickup_lat numeric not null, pickup_lng numeric not null,
    dropoff_address text not null, dropoff_lat numeric not null, dropoff_lng numeric not null,
    trip_miles integer not null default 7, pay_cents integer not null default 2500, fee_cents integer not null default 195,
    raised_cents integer not null default 0, is_seed boolean not null default false, created_at timestamptz not null default now(),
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
  create function public.is_test_subject(p uuid) returns boolean language sql stable as
    $f$ select p is not null and exists (select 1 from public.test_members t where t.user_id = p) $f$;
  create function public.declutter_notify(p_user uuid, p_type text, p_title text, p_message text, p_link text, p_other uuid default null)
  returns void language plpgsql as $f$
  begin
    insert into public.notifications (user_id, type, title, declutter_ref, message, link)
    values (p_user, p_type, p_title, nullif(current_setting('declutter.notice_ref', true), '')::uuid, p_message, p_link);
    perform set_config('declutter.notice_ref', '', true);
  end $f$;
`);
for (const fn of ["helpr_task_distance_m", "helpr_payout_round_down_cents", "declutter_notice_ref"]) await db.exec(newest(fn, THIS));
await db.exec(readFileSync(MIG_DIR + BASE, "utf8"));
await db.exec(newest("helpr_task_offer_online", RAISE));
await db.exec(readFileSync(MIG_DIR + RAISE, "utf8")); // before: the raise trigger, no reopen offer, no alert
if (!SKIP) for (let i = 0; i < 3; i++) await db.exec(mig); // replay-safe: applied three times

const users = [NEAR, LEFT, FAR, ADMIN, SELLER, BUYER, TESTBUYER];
await db.exec(`insert into auth.users values ${users.map((u) => `('${u}')`).join(",")}`);
await db.exec(`insert into public.profiles (user_id) values ${users.map((u) => `('${u}')`).join(",")}`);
await db.exec(`insert into public.user_roles values ('${ADMIN}', 'admin'); insert into public.test_members values ('${TESTBUYER}')`);
const online = (u, lat, lng) => db.exec(`insert into public.helpr_delivery_online (user_id, online_until, near_lat, near_lng, radius_miles)
    values ('${u}', now() + interval '3 hours', ${lat}, ${lng}, 15)`);
const addTask = (id, buyer, seed = false) => db.query(`insert into public.helpr_tasks (id, source_id, status, title, pickup_area, dropoff_area,
    pickup_address, pickup_lat, pickup_lng, dropoff_address, dropoff_lat, dropoff_lng, customer_id, pickup_contact_id, is_seed)
  values ($1, $2, 'open', 'Oak dresser', 'Mid City', 'Shenandoah', '1450 Government St', 30.452211, -91.148877,
    '22 Buyer Ln', 30.401111, -91.051111, $3, $4, $5)`, [id, id === TASK ? ORDER : id, buyer, SELLER, seed]);
const notes = async (title) => (await db.query(`select user_id::text as u, type, title, message, link, declutter_ref::text as ref
  from public.notifications where title = $1 order by id`, [title])).rows;

// Nobody is online when the delivery is created: no offer.
await addTask(TASK, BUYER);
check((await notes("New delivery near you")).length === 0, "[setup] nobody online when the delivery is created, so no first offer");
await online(NEAR, 30.45, -91.15);
await online(LEFT, 30.45, -91.15);
await online(FAR, 32.5, -93.75);

// LEFT takes it and backs out: helpr_task_reopen's UPDATE (accepted -> open, released_helpr_id = helpr_id).
await db.query(`update public.helpr_tasks set status = 'accepted', helpr_id = $2, pickup_slot_start = now() + interval '1 day' where id = $1`, [TASK, LEFT]);
check((await db.query(`select count(*)::int as n from public.notifications`)).rows[0].n === 0, "[accept] taking the delivery offers it to nobody");
await db.query(`update public.helpr_tasks set status = 'open', released_helpr_id = helpr_id, helpr_id = null, pickup_slot_start = null where id = $1`, [TASK]);
const back = await notes("Delivery near you is open again");
const who = new Set(back.map((n) => n.u));
check(who.has(NEAR), "[reopen] an online Helpr in range hears the delivery is open again");
check(!who.has(LEFT), "[reopen] never offered back to the Helpr who just left it");
check(!who.has(FAR), "[reopen] never to a Helpr out of range");
const m = back.find((n) => n.u === NEAR);
check(m?.message === "$23 for a 7-mile trip · pickup in Mid City" && m?.type === "job_match" && m?.link === "/declutter?view=deliver" && m?.ref === TASK,
  `[reopen] same pay/miles/area line as the first offer, names the delivery (${m?.message} / ${m?.ref})`);
check(!back.some((n) => /Government|Buyer Ln|30\.4|91\.1/.test(`${n.message} ${n.link}`)), "[leak] no address and no point in the reopen notice");
// An update that keeps it open is not a reopen; a raise is still a raise.
await db.query(`update public.helpr_tasks set status = 'open', title = 'Oak dresser, 4 drawers' where id = $1`, [TASK]);
check((await notes("Delivery near you is open again")).length === back.length, "[reopen] an update that leaves it open offers nothing new");
await db.exec(`update public.notifications set created_at = now() - interval '2 hours'`);
await db.query(`update public.helpr_tasks set raised_cents = raised_cents + 500, pay_cents = pay_cents + 500 where id = $1`, [TASK]);
check((await notes("Delivery near you pays more")).length >= 1 && (await notes("Delivery near you is open again")).length === back.length,
  "[raise] a raise is still announced as a raise, not as a reopen");

// The staff alert: 12 hours open with no Helpr.
await addTask(SEEDTASK, BUYER, true);
await addTask(TESTTASK, TESTBUYER);
const sweep = async () => {
  try { return (await db.query(`select public.helpr_task_unfilled_alert_sweep() as n`)).rows[0].n; }
  catch (e) { console.log(`sweep: ${String(e.message).slice(0, 120)}`); return -1; }
};
const alerts = async () => (await notes("Delivery with no Helpr yet")).filter((n) => n.u === ADMIN);
check((await sweep()) === 0 && (await alerts()).length === 0, "[alert] a delivery open under 12 hours alerts nobody");
await db.exec(SKIP ? `select 1` : `update public.helpr_tasks set open_since = now() - interval '13 hours'`);
await sweep();
let a = await alerts();
check(a.length === 1, `[alert] the real delivery open 13 hours alerts the admin once (${a.length})`);
check(a[0]?.message?.includes('"Oak dresser, 4 drawers"') && a[0]?.message?.includes(`order ${ORDER.slice(0, 8)}`) && a[0]?.link === `/admin?view=declutter&order=${ORDER}`
  && a[0]?.ref === ORDER && a[0]?.type === "warning", `[alert] names the item and order and opens it in Admin (${a[0]?.message} / ${a[0]?.link})`);
check(!a.some((n) => /Government|Buyer Ln/.test(n.message)), "[leak] no address in the staff alert");
await sweep();
check((await alerts()).length === 1, "[alert] the next hourly run does not alert again");
// The seed task and the test member's task never alert (only one alert in total).
check((await notes("Delivery with no Helpr yet")).length === 1, "[alert] seed tasks and test members' tasks never reach an admin");
// Taken, backed out, open again: the clock restarts and it can alert again after 12 more hours.
await db.query(`update public.helpr_tasks set status = 'accepted', helpr_id = $2, pickup_slot_start = now() + interval '1 day' where id = $1`, [TASK, NEAR]);
await db.query(`update public.helpr_tasks set status = 'open', released_helpr_id = helpr_id, helpr_id = null, pickup_slot_start = null where id = $1`, [TASK]);
const row = SKIP ? {} : (await db.query(`select unfilled_alerted_at, open_since > now() - interval '1 minute' as fresh from public.helpr_tasks where id = $1`, [TASK])).rows[0];
check(row.unfilled_alerted_at === null && row.fresh === true, "[alert] a reopen clears the alert and restarts the 12-hour clock");
await sweep();
check((await alerts()).length === 1, "[alert] the reopened delivery does not alert again before 12 hours");

const acl = (await db.query(`select string_agg(coalesce(proacl::text, ''), ' ') as a from pg_proc where proname in ('helpr_task_offer_online', 'helpr_task_unfilled_alert_sweep', 'helpr_task_unfilled_alert_reset')`)).rows[0].a ?? "";
check(!SKIP && !/authenticated=X|anon=X|(^|[{,])=X/.test(acl), `[grants] none of the functions is callable by members (${acl})`);

const tag = SKIP ? " (NEW_MIGRATION=skip: expected FAIL)" : MUTANT ? ` (MUTANT=${MUTANT}: expected FAIL)` : " (3x replay)";
console.log(failures === 0 ? `\nALL PASS${tag}` : `\n${failures} FAIL${tag}`);
process.exit(failures === 0 ? 0 : 1);
