#!/usr/bin/env node
/**
 * PGlite proof for *_task_view_end_reason (FTU-1274): helpr_task_view names how a finished delivery ended (end_reason),
 * by the same close_note rule as helpr_my_tasks (DEC-201), so the buyer and the seller no longer read "damaged" for
 * every 'failed' task. A candidate (who only ever reads an open task) reads none. The rating key and the other keys are unchanged.
 *
 *   PGLITE_DIR=~/.lh-pglite node src/test/pglite/taskViewEndReason.pglite.mjs
 *   MUTANT=damaged node src/test/pglite/taskViewEndReason.pglite.mjs   # must FAIL
 *
 * World: as taskViewHelprRating.pglite.mjs, plus helpr_tasks.close_note. Applied 3x (or once mutated).
 */
import { readdirSync } from "node:fs";
import { PGlite, readMigration, newestFunctionSql, as, checker, USERS } from "./seriesWorld.mjs";

const FILE = readdirSync(new URL("../../../supabase/migrations/", import.meta.url).pathname).find((f) => f.endsWith("_task_view_end_reason.sql"));
if (!FILE) throw new Error("migration *_task_view_end_reason.sql not found");
const VERSION = FILE.slice(0, 14);
let FIX = readMigration(FILE);
const MUTANTS = {
  // Every 'failed' task reads as damaged again.
  damaged: ["WHEN t.status = 'failed' AND t.close_note = 'Damaged in delivery' THEN 'damaged'", "WHEN t.status = 'failed' THEN 'damaged'"],
};
const MUTANT = process.env.MUTANT;
if (MUTANT) {
  const [find, repl] = MUTANTS[MUTANT] ?? [];
  if (!find || !FIX.includes(find)) throw new Error(`mutant ${MUTANT}: text not found in the migration`);
  FIX = FIX.replace(find, repl);
  console.log(`MUTANT=${MUTANT}: expect FAILs`);
}
const { A: HELPR, P: SELLER, C: BUYER } = USERS;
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
    returned_at timestamptz, return_photo_path text, return_answer_by timestamptz, close_note text,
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
  insert into public.profiles (user_id, full_name) values ('${HELPR}', 'Yusef Broussard');
  insert into public.stub_stats values ('${HELPR}', 12, 4.75);
  insert into public.helpr_tasks (id, source_kind, status, size, title, pay_cents, fee_cents, open_until, helpr_id, customer_id, pickup_contact_id, close_note, delivered_at, returned_at) values
    ('bbbbbbbb-0000-4000-8000-000000000001', 'declutter_delivery', 'failed', 'small', 'Lamp', 1500, 0, now(), '${HELPR}', '${BUYER}', '${SELLER}', 'Damaged in delivery', null, null),
    ('bbbbbbbb-0000-4000-8000-000000000002', 'declutter_delivery', 'failed', 'small', 'Lamp', 1500, 0, now(), '${HELPR}', '${BUYER}', '${SELLER}', 'Decided as the Helpr''s fault', null, null),
    ('bbbbbbbb-0000-4000-8000-000000000003', 'declutter_delivery', 'failed', 'small', 'Lamp', 1500, 0, now(), '${HELPR}', '${BUYER}', '${SELLER}', 'The buyer collected it from the Helpr', null, null),
    ('bbbbbbbb-0000-4000-8000-000000000004', 'declutter_delivery', 'failed', 'small', 'Lamp', 1500, 0, now(), '${HELPR}', '${BUYER}', '${SELLER}', 'The Helpr could not finish', null, now()),
    ('bbbbbbbb-0000-4000-8000-000000000005', 'declutter_delivery', 'confirmed', 'small', 'Lamp', 1500, 0, now(), '${HELPR}', '${BUYER}', '${SELLER}', null, null, now()),
    ('bbbbbbbb-0000-4000-8000-000000000006', 'declutter_delivery', 'confirmed', 'small', 'Lamp', 1500, 0, now(), '${HELPR}', '${BUYER}', '${SELLER}', null, now(), null),
    ('bbbbbbbb-0000-4000-8000-000000000007', 'declutter_delivery', 'open', 'small', 'Rug', 1500, 0, now() + interval '1 day', null, '${BUYER}', '${SELLER}', null, null, null);`);
const view = async (uid, n) => {
  const r = await as(db, "authenticated", uid, `select public.helpr_task_view('bbbbbbbb-0000-4000-8000-00000000000${n}') v`);
  return r.ok ? r.rows[0].v : { err: r.err };
};
const want = [[1, "damaged"], [2, "helpr_fault"], [3, "buyer_collected"], [4, "back_with_seller"], [5, "returned_paid"], [6, null]];
for (const [n, reason] of want) {
  for (const [who, uid] of [["buyer", BUYER], ["seller", SELLER], ["Helpr", HELPR]]) {
    const v = await view(uid, n);
    check(`FTU-1274: task ${n}, the ${who} reads end_reason ${reason}`, !v.err && (v.end_reason ?? null) === reason, JSON.stringify(v.err ?? v.end_reason));
  }
}
const cand = await view(USERS.B, 7);
check("a candidate Helpr reads no end_reason", !cand.err && !("end_reason" in cand && cand.end_reason !== null), JSON.stringify(cand.err ?? cand.end_reason));
const b1 = await view(BUYER, 1);
check("the rating key is unchanged", b1.helpr_rating && Number(b1.helpr_rating.avg) === 4.75 && b1.helpr_rating.count === 12, JSON.stringify(b1.helpr_rating));

await db.close();
if (failures()) process.exit(1);
console.log("ALL CHECKS PASSED");
