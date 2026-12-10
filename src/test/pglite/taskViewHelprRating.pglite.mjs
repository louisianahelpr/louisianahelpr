#!/usr/bin/env node
/**
 * PGlite proof for *_task_view_helpr_rating (DEC-207, S9's rating): helpr_task_view gives the buyer (customer) and the
 * seller (pickup_contact) the Helpr's public star rating {avg, count} once a Helpr has the task. The Helpr, a candidate,
 * and a pair who blocked each other read NULL; a Helpr with no public review reads NULL, never 0. The deliveries count and
 * the FTU-1275 keys are unchanged.
 *
 *   PGLITE_DIR=~/.lh-pglite node src/test/pglite/taskViewHelprRating.pglite.mjs
 *   MUTANT=roles|blocked|zero node src/test/pglite/taskViewHelprRating.pglite.mjs   # each must FAIL
 *
 * World: as taskViewHelprDeliveriesDone.pglite.mjs, plus get_public_profile_stats stubbed from a small table with the
 * columns the view reads (user_id, review_count, avg_rating; its own rules have their own proofs). Applied 3x (or once
 * mutated).
 */
import { readdirSync } from "node:fs";
import { PGlite, readMigration, newestFunctionSql, as, checker, USERS } from "./seriesWorld.mjs";

const FILE = readdirSync(new URL("../../../supabase/migrations/", import.meta.url).pathname).find((f) => f.endsWith("_task_view_helpr_rating.sql"));
if (!FILE) throw new Error("migration *_task_view_helpr_rating.sql not found");
const VERSION = FILE.slice(0, 14);
let FIX = readMigration(FILE);
const MUTANTS = {
  // The Helpr's own view (and a candidate's) reads the rating too.
  roles: ["'helpr_rating', CASE WHEN v_role IN ('customer', 'pickup_contact')", "'helpr_rating', CASE WHEN true"],
  // A blocked pair still reads the rating.
  blocked: ["AND NOT public.are_users_blocked(v_uid, t.helpr_id) THEN\n      (SELECT CASE WHEN s.review_count", "THEN\n      (SELECT CASE WHEN s.review_count"],
  // No reviews shows as a rating object (a 0 or null average) instead of nothing.
  zero: ["CASE WHEN s.review_count > 0 AND s.avg_rating IS NOT NULL\n                   THEN jsonb_build_object", "CASE WHEN true\n                   THEN jsonb_build_object"],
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
    returned_at timestamptz, return_photo_path text, return_answer_by timestamptz,
    is_seed boolean not null default false);
  -- helpr_deliveries_done leaves out test data (land #5223): no test members in this world.
  create function public.is_test_member(uuid) returns boolean language sql stable as $f$ select false $f$;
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
  create table public.stub_stats (user_id uuid primary key, review_count integer, avg_rating numeric);
  create function public.get_public_profile_stats(p_user_ids uuid[])
    returns table(user_id uuid, review_count integer, avg_rating numeric) language sql stable as
    $f$ select s.user_id, s.review_count, case when s.review_count > 0 then s.avg_rating end
          from public.stub_stats s where s.user_id = any(p_user_ids) $f$;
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
    ('declutter_delivery', 'cancelled', 'small', '${HELPR2}', '${BUYER}', '${SELLER}');
  -- Yusef has 12 public reviews averaging 4.75; Eli has none (a row with 0, as the real function returns).
  insert into public.stub_stats values ('${HELPR}', 12, 4.75), ('${HELPR2}', 0, null);`);
const view = async (uid, n) => {
  const r = await as(db, "authenticated", uid, `select public.helpr_task_view('aaaaaaaa-0000-4000-8000-00000000000${n}') v`);
  return r.ok ? r.rows[0].v : { err: r.err };
};
const rated = (v) => v && v.helpr_rating && Number(v.helpr_rating.avg) === 4.75 && v.helpr_rating.count === 12;
const seller1 = await view(SELLER, 1);
check("DEC-207: the seller sees the Helpr's public rating (4.75 from 12 reviews)", rated(seller1), JSON.stringify(seller1.helpr_rating));
check("the deliveries count and the FTU-1275 keys are unchanged", seller1.helpr_deliveries_done === 3
  && seller1.helpr_avatar_url === "https://x.test/avatars/yusef.jpg" && seller1.helpr_id_verified === true
  && seller1.helpr_vehicle === "truck" && seller1.helpr_first_name === "Yusef", JSON.stringify(seller1));
const buyer1 = await view(BUYER, 1);
check("DEC-207: the buyer sees the same rating", rated(buyer1), JSON.stringify(buyer1.helpr_rating));
const buyer2 = await view(BUYER, 2);
check("a Helpr with no public review reads null, never a 0 rating", !buyer2.err && buyer2.helpr_rating == null, JSON.stringify(buyer2.helpr_rating));
const helpr1 = await view(HELPR, 1);
check("the Helpr's own view carries no rating", !helpr1.err && helpr1.helpr_rating == null, JSON.stringify(helpr1.helpr_rating));
const open3 = await view(SELLER, 3);
check("before a Helpr has it, no rating", !open3.err && open3.helpr_rating == null, JSON.stringify(open3.helpr_rating));
await db.exec(`insert into public.blocks values ('${BUYER}', '${HELPR}')`);
const blocked = await view(BUYER, 1);
check("a buyer and Helpr who blocked each other: no rating", !blocked.err && blocked.helpr_rating == null, JSON.stringify(blocked.helpr_rating));
await db.exec(`delete from public.blocks`);
const cand = await view(HELPR2, 3);
check("a candidate Helpr reads no rating", !cand.err && cand.helpr_rating == null, JSON.stringify(cand));

await db.close();
if (failures()) process.exit(1);
console.log("ALL CHECKS PASSED");
