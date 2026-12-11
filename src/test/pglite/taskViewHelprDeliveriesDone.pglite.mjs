#!/usr/bin/env node
/**
 * PGlite proof for *_task_view_helpr_deliveries_done (DEC-207): helpr_task_view tells the buyer (customer) and the seller
 * (pickup_contact) how many deliveries the Helpr has finished (status 'confirmed') once a Helpr has the task. The Helpr,
 * a candidate, and a pair who blocked each other read NULL. The FTU-1275 keys and every other key are unchanged.
 *
 *   PGLITE_DIR=~/.lh-pglite node src/test/pglite/taskViewHelprDeliveriesDone.pglite.mjs
 *   MUTANT=roles|blocked|status node src/test/pglite/taskViewHelprDeliveriesDone.pglite.mjs   # each must FAIL
 *
 * World: as taskViewHelprWhoIsComing.pglite.mjs (helpr_tasks as a table with every column the view reads; profiles,
 * helpr_vehicles, helpr_task_events; the real is_identity_verified and identity_is_verified, newest before the
 * migration; stubs for the helpr_task_* gates). Applied 3x (or once mutated).
 */
import { readdirSync } from "node:fs";
import { PGlite, readMigration, newestFunctionSql, as, checker, USERS } from "./seriesWorld.mjs";

const FILE = readdirSync(new URL("../../../supabase/migrations/", import.meta.url).pathname).find((f) => f.endsWith("_task_view_helpr_deliveries_done.sql"));
if (!FILE) throw new Error("migration *_task_view_helpr_deliveries_done.sql not found");
const VERSION = FILE.slice(0, 14);
let FIX = readMigration(FILE);
const MUTANTS = {
  // The Helpr's own view (and a candidate's) reads the count too.
  roles: ["'helpr_deliveries_done', CASE WHEN v_role IN ('customer', 'pickup_contact')", "'helpr_deliveries_done', CASE WHEN true"],
  // A blocked pair still reads the count.
  blocked: ["AND NOT public.are_users_blocked(v_uid, t.helpr_id) THEN\n      (SELECT count(*)", "THEN\n      (SELECT count(*)"],
  // Every task the Helpr ever took counts, finished or not (open, cancelled, this one).
  status: ["WHERE d.helpr_id = t.helpr_id AND d.status = 'confirmed')", "WHERE d.helpr_id = t.helpr_id)"],
};
const MUTANT = process.env.MUTANT;
if (MUTANT) {
  const [find, repl] = MUTANTS[MUTANT] ?? [];
  if (!find || !FIX.includes(find)) throw new Error(`mutant ${MUTANT}: text not found in the migration`);
  FIX = FIX.replace(find, repl);
  console.log(`MUTANT=${MUTANT}: expect FAILs`);
}
const { A: HELPR, B: HELPR2, P: SELLER, C: BUYER } = USERS;
const { check, failures } = checker();

const db = new PGlite();
await db.exec(`
  create role anon; create role authenticated; create role service_role bypassrls;
  create schema auth;
  create function auth.uid() returns uuid language sql stable as
    $f$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $f$;
  grant usage on schema auth, public to authenticated, anon, service_role;
  create table public.helpr_tasks (id uuid primary key default gen_random_uuid(), source_kind text, source_id uuid, status text,
    size text, title text, pickup_area text, dropoff_area text, trip_miles integer, pay_cents integer, fee_cents integer,
    open_until timestamptz, latest_pickup_at timestamptz, pickup_slot_start timestamptz, accepted_at timestamptz,
    picked_up_at timestamptz, delivered_at timestamptz, confirmed_at timestamptz, confirmed_by text, helpr_id uuid,
    customer_id uuid, pickup_contact_id uuid, pickup_address text, pickup_lat numeric, pickup_lng numeric, dropoff_address text,
    dropoff_lat numeric, dropoff_lng numeric, pickup_photo_path text, dropoff_photo_path text, handed_over_at timestamptz,
    handed_over_to uuid, stuck_stage text, stuck_reason text, stuck_note text, stuck_fault text, stuck_fix_by timestamptz,
    stuck_fix_note text, stuck_return_by timestamptz, stuck_choice text, stuck_choice_by timestamptz, stuck_collect_note text,
    returned_at timestamptz, return_photo_path text, return_answer_by timestamptz);
  create table public.helpr_task_events (task_id uuid, actor_id uuid, task_event text, created_at timestamptz default now());
  create table public.profiles (user_id uuid primary key, full_name text, avatar_url text, idv_status text,
    stripe_identity_verified boolean not null default false);
  create table public.helpr_vehicles (user_id uuid primary key, has_car boolean not null default false,
    has_truck boolean not null default false);
  create function public.helpr_task_source_require_feature(text) returns void language sql as $f$ select $f$;
  create function public.helpr_task_assert_helpr() returns uuid language sql as $f$ select auth.uid() $f$;
  create function public.helpr_task_vehicle_fits(uuid, text) returns boolean language sql as $f$ select true $f$;
  create table public.blocks (a uuid, b uuid);
  create function public.are_users_blocked(uuid, uuid) returns boolean language sql stable as
    $f$ select exists (select 1 from public.blocks k where (k.a = $1 and k.b = $2) or (k.a = $2 and k.b = $1)) $f$;
  create function public.helpr_task_same_stripe_mode(uuid, uuid) returns boolean language sql as $f$ select true $f$;
  create function public.helpr_task_dropoff_shows_at(uuid, text, timestamptz) returns timestamptz language sql as $f$ select now() + interval '1 day' $f$;
  create function public.member_display_name(text, text default 'A neighbor') returns text language sql as $f$ select coalesce($1, $2) $f$;
  create function public.helpr_payout_round_down_cents(integer) returns integer language sql as $f$ select $1 $f$;
  create function public.helpr_task_source_held(text, uuid) returns boolean language sql as $f$ select false $f$;
` + newestFunctionSql("identity_is_verified", VERSION).sql + newestFunctionSql("is_identity_verified", VERSION).sql
  + newestFunctionSql("helpr_task_view", VERSION).sql);
for (let i = 0; i < (MUTANT ? 1 : 3); i++) await db.exec(FIX);
check(MUTANT ? "applies (mutant)" : "applies 3x (replay-safe)", true);

await db.exec(`
  insert into public.profiles (user_id, full_name, avatar_url, idv_status, stripe_identity_verified) values
    ('${HELPR}', 'Yusef Broussard', 'https://x.test/avatars/yusef.jpg', 'verified', false),
    ('${HELPR2}', 'Eli Hebert', null, null, false);
  insert into public.helpr_vehicles values ('${HELPR}', true, true), ('${HELPR2}', true, false);
  insert into public.helpr_tasks (id, source_kind, status, size, title, pay_cents, fee_cents, open_until, helpr_id, customer_id, pickup_contact_id, accepted_at) values
    ('aaaaaaaa-0000-4000-8000-000000000001', 'declutter_delivery', 'accepted', 'large', 'Oak dresser', 2500, 0, now() + interval '1 day', '${HELPR}', '${BUYER}', '${SELLER}', now()),
    ('aaaaaaaa-0000-4000-8000-000000000002', 'declutter_delivery', 'accepted', 'small', 'Lamp', 1500, 0, now() + interval '1 day', '${HELPR2}', '${BUYER}', '${SELLER}', now()),
    ('aaaaaaaa-0000-4000-8000-000000000003', 'declutter_delivery', 'open', 'small', 'Rug', 1500, 0, now() + interval '1 day', null, '${BUYER}', '${SELLER}', null);
  -- Yusef's history: three finished, one cancelled, one failed, one still on the way. Eli has none finished.
  insert into public.helpr_tasks (source_kind, status, size, helpr_id, customer_id, pickup_contact_id) values
    ('declutter_delivery', 'confirmed', 'small', '${HELPR}', '${BUYER}', '${SELLER}'),
    ('declutter_delivery', 'confirmed', 'small', '${HELPR}', '${BUYER}', '${SELLER}'),
    ('shop_delivery', 'confirmed', 'small', '${HELPR}', '${BUYER}', '${SELLER}'),
    ('declutter_delivery', 'cancelled', 'small', '${HELPR}', '${BUYER}', '${SELLER}'),
    ('declutter_delivery', 'failed', 'small', '${HELPR}', '${BUYER}', '${SELLER}'),
    ('declutter_delivery', 'delivered', 'small', '${HELPR}', '${BUYER}', '${SELLER}'),
    ('declutter_delivery', 'cancelled', 'small', '${HELPR2}', '${BUYER}', '${SELLER}');`);
const view = async (uid, n) => {
  const r = await as(db, "authenticated", uid, `select public.helpr_task_view('aaaaaaaa-0000-4000-8000-00000000000${n}') v`);
  return r.ok ? r.rows[0].v : { err: r.err };
};
const seller1 = await view(SELLER, 1);
check("DEC-207: the seller sees the Helpr's finished deliveries (3 confirmed; cancelled, failed, on the way and this one don't count)",
  seller1.helpr_deliveries_done === 3, JSON.stringify(seller1.helpr_deliveries_done));
check("the FTU-1275 keys are unchanged", seller1.helpr_avatar_url === "https://x.test/avatars/yusef.jpg" && seller1.helpr_id_verified === true
  && seller1.helpr_vehicle === "truck" && seller1.helpr_first_name === "Yusef", JSON.stringify(seller1));
const buyer1 = await view(BUYER, 1);
check("DEC-207: the buyer sees the same count", buyer1.helpr_deliveries_done === 3, JSON.stringify(buyer1.helpr_deliveries_done));
const buyer2 = await view(BUYER, 2);
check("a Helpr with no finished delivery reads 0, not null", buyer2.helpr_deliveries_done === 0, JSON.stringify(buyer2.helpr_deliveries_done));
const helpr1 = await view(HELPR, 1);
check("the Helpr's own view carries no count", !helpr1.err && helpr1.helpr_deliveries_done == null, JSON.stringify(helpr1.helpr_deliveries_done));
const open3 = await view(SELLER, 3);
check("before a Helpr has it, no count", !open3.err && open3.helpr_deliveries_done == null, JSON.stringify(open3.helpr_deliveries_done));
await db.exec(`insert into public.blocks values ('${SELLER}', '${HELPR}')`);
const blocked = await view(SELLER, 1);
check("a seller and Helpr who blocked each other: no count", !blocked.err && blocked.helpr_deliveries_done == null, JSON.stringify(blocked.helpr_deliveries_done));
await db.exec(`delete from public.blocks`);
const cand = await view(HELPR2, 3);
check("a candidate Helpr reads no count", !cand.err && cand.helpr_deliveries_done == null, JSON.stringify(cand));

await db.close();
if (failures()) process.exit(1);
console.log("ALL CHECKS PASSED");
