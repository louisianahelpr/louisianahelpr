#!/usr/bin/env node
/**
 * PGlite proof for *_task_view_helpr_who_is_coming (FTU-1275, FTU-0998): helpr_task_view tells the buyer (customer)
 * and the seller (pickup_contact) who is coming once a Helpr has the task: the Helpr's photo, whether Stripe Identity
 * verified them (read, never assumed), and truck or car. The Helpr reads NULL for all three, and nobody reads them
 * before a Helpr has it. Every other key is unchanged.
 *
 *   PGLITE_DIR=~/.lh-pglite node src/test/pglite/taskViewHelprWhoIsComing.pglite.mjs
 *   MUTANT=verified|roles|blocked|ownstruck|truckiscar node src/test/pglite/taskViewHelprWhoIsComing.pglite.mjs   # each must FAIL
 *
 * World: helpr_tasks as a table with every column the view reads (any type it compares); profiles, helpr_vehicles,
 * helpr_task_events. The real is_identity_verified and identity_is_verified, newest before the migration. Stubs: the
 * helpr_task_* gates, member_display_name, payout round-down, dropoff_shows_at, source_held. Applied 3x (or once mutated).
 */
import { readdirSync } from "node:fs";
import { PGlite, readMigration, newestFunctionSql, as, checker, USERS } from "./seriesWorld.mjs";

const FILE = readdirSync(new URL("../../../supabase/migrations/", import.meta.url).pathname).find((f) => f.endsWith("_task_view_helpr_who_is_coming.sql"));
if (!FILE) throw new Error("migration *_task_view_helpr_who_is_coming.sql not found");
const VERSION = FILE.slice(0, 14);
let FIX = readMigration(FILE);
const MUTANTS = {
  // "ID verified" for every Helpr, checked or not.
  verified: ["      public.is_identity_verified(t.helpr_id) END,", "      true END,"],
  // The Helpr's own view (and a candidate's) reads the three keys too.
  // A blocked pair still shows the Helpr's photo, ID mark and vehicle.
  blocked: ["AND NOT public.are_users_blocked(v_uid, t.helpr_id) THEN\n      (SELECT CASE WHEN t.size", "THEN\n      (SELECT CASE WHEN t.size"],
  // "Truck" for every Helpr who owns one, even when the item is small and they may come in something else.
  ownstruck: ["WHEN t.size IN ('large', 'xl') AND hv.has_truck THEN", "WHEN hv.has_truck THEN"],
  // "Car" for a truck owner (every truck owner has has_car, 20261028012406) on a small item: the seller checks a car.
  truckiscar: ["WHEN hv.has_car AND NOT hv.has_truck THEN", "WHEN hv.has_car THEN"],
  roles: ["'helpr_avatar_url', CASE WHEN v_role IN ('customer', 'pickup_contact')", "'helpr_avatar_url', CASE WHEN true"],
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
    ('aaaaaaaa-0000-4000-8000-000000000004', 'declutter_delivery', 'accepted', 'small', 'Mirror', 1500, 0, now() + interval '1 day', '${HELPR}', '${BUYER}', '${SELLER}', now()),
    ('aaaaaaaa-0000-4000-8000-000000000003', 'declutter_delivery', 'open', 'small', 'Rug', 1500, 0, now() + interval '1 day', null, '${BUYER}', '${SELLER}', null);`);
const view = async (uid, n) => {
  const r = await as(db, "authenticated", uid, `select public.helpr_task_view('aaaaaaaa-0000-4000-8000-00000000000${n}') v`);
  return r.ok ? r.rows[0].v : { err: r.err };
};
const seller1 = await view(SELLER, 1);
check("FTU-1275: the seller sees the Helpr's photo", seller1.helpr_avatar_url === "https://x.test/avatars/yusef.jpg", JSON.stringify(seller1));
check("FTU-0998: the seller sees the Helpr is ID verified (Stripe Identity says so)", seller1.helpr_id_verified === true);
check("FTU-1275: a truck", seller1.helpr_vehicle === "truck");
check("the first name is unchanged", seller1.helpr_first_name === "Yusef");
const buyer1 = await view(BUYER, 1);
check("the buyer sees the same three", buyer1.helpr_avatar_url && buyer1.helpr_id_verified === true && buyer1.helpr_vehicle === "truck", JSON.stringify(buyer1));
const buyer2 = await view(BUYER, 2);
check("a Helpr Stripe never verified reads false, never assumed", buyer2.helpr_id_verified === false, JSON.stringify(buyer2));
check("a car, and no photo", buyer2.helpr_vehicle === "car" && buyer2.helpr_avatar_url === null, JSON.stringify(buyer2));
const small = await view(SELLER, 4);
// Every truck owner also has has_car (20261028012406: a truck is a car), so on a small item the vehicle is unknown.
check("a Helpr who owns a truck, on a small item: no vehicle word (it could be the truck)", small.helpr_vehicle === null, JSON.stringify(small.helpr_vehicle));
const helpr1 = await view(HELPR, 1);
check("the Helpr's own view carries none of the three", helpr1.helpr_avatar_url == null && helpr1.helpr_id_verified == null && helpr1.helpr_vehicle == null, JSON.stringify(helpr1));
const open3 = await view(SELLER, 3);
check("before a Helpr has it, nothing to show", open3.helpr_id_verified == null && open3.helpr_vehicle == null, JSON.stringify(open3));
await db.exec(`insert into public.blocks values ('${BUYER}', '${HELPR2}')`);
const blocked = await view(BUYER, 2);
check("a buyer and Helpr who blocked each other: no photo, ID mark or vehicle", blocked.helpr_avatar_url == null
  && blocked.helpr_id_verified == null && blocked.helpr_vehicle == null, JSON.stringify(blocked));
await db.exec(`delete from public.blocks`);
const cand = await view(HELPR2, 3);
check("a candidate Helpr reads none of them", !cand.err && cand.helpr_avatar_url == null && cand.helpr_id_verified == null, JSON.stringify(cand));

await db.close();
if (failures()) process.exit(1);
console.log("ALL CHECKS PASSED");
