#!/usr/bin/env node
/**
 * PGlite proof for *_declutter_unattached_photo_sweep (DEC-305, fix queue 12-03 packet Q4-79): early photo copies
 * that no listing names are queued for removal once they are 24 hours old, whatever their listing's status, by the
 * existing 15-minute purge cron's run (declutter_photo_purge_due with p_seller NULL). The app's own per-seller call
 * never sweeps. Service role only.
 *
 *   PGLITE_DIR=~/.lh-pglite node src/test/pglite/declutterUnattachedPhotoSweep.pglite.mjs
 *   NEW_MIGRATION=skip node src/test/pglite/declutterUnattachedPhotoSweep.pglite.mjs   # RED: the purge as it was
 *
 * World: the reattach proof's (declutterPhotoPurgeReattach.pglite.mjs) plus declutter_strikes.appeal_photo_path, then
 * 20261101054258 and 20261101062032 verbatim, then this migration 3x.
 */
import { readdirSync } from "node:fs";
import { PGlite, readMigration, as, checker, USERS } from "./seriesWorld.mjs";

const MIG_DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const find = (suffix) => {
  const f = readdirSync(MIG_DIR).find((x) => x.endsWith(suffix));
  if (!f) throw new Error(`migration *${suffix} not found`);
  return readMigration(f);
};
const BASE = find("_declutter_photo_purge.sql");
const REATTACH = find("_declutter_photo_purge_reattach.sql");
const FIX = find("_declutter_unattached_photo_sweep.sql");
const SKIP = process.env.NEW_MIGRATION === "skip";
if (SKIP) console.log("NEW_MIGRATION=skip: the purge as it was (expect FAILs)");
const { P, A } = USERS;
const { check, failures } = checker();

const WORLD = `
  create role anon; create role authenticated; create role service_role bypassrls;
  create schema auth;
  create table auth.users (id uuid primary key);
  insert into auth.users values ('${P}'), ('${A}');
  create function auth.uid() returns uuid language sql stable as
    $f$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $f$;
  grant usage on schema auth, public to authenticated, anon, service_role;
  create table public.profiles (id uuid primary key default gen_random_uuid(), user_id uuid unique, full_name text, is_seed boolean not null default false);
  create table public.notifications (user_id uuid, title text, message text, type text, link text, job_id uuid);
  create table public.t_defects (fn text, ref text, err text);
  create function public.log_cron_defect(p_fn text, p_ref text, p_err text, p_context jsonb default '{}'::jsonb) returns void
    language sql security definer as $f$ insert into public.t_defects values (p_fn, p_ref, p_err) $f$;
  create function public.member_display_name(text, text default 'Someone') returns text language sql immutable as $f$ select coalesce($1, $2) $f$;
  create function public.require_feature(text) returns void language sql as $f$ select $f$;
  create function public.is_caller_banned() returns boolean language sql stable as $f$ select false $f$;
  create table public.jobs (id uuid primary key default gen_random_uuid(), customer_id uuid, helper_id uuid);
  create table public.declutter_items (id uuid primary key default gen_random_uuid(), seller_id uuid not null references auth.users(id),
    status text not null default 'live', title text not null default 'Lamp', updated_at timestamptz not null default now());
  create table public.declutter_item_photos (
    id uuid primary key default gen_random_uuid(),
    item_id uuid not null references public.declutter_items(id) on delete cascade,
    seller_id uuid not null references auth.users(id) on delete cascade,
    storage_path text not null unique
      check (storage_path ~ '^[0-9a-f-]{36}/declutter/[0-9a-f-]{36}/[A-Za-z0-9._-]{1,100}$'),
    position smallint not null check (position between 0 and 11),
    created_at timestamptz not null default now(),
    constraint declutter_item_photos_position_key unique (item_id, position));
  create table public.declutter_listed_for_seller (
    item_id uuid primary key references public.declutter_items(id) on delete cascade,
    job_id uuid not null references public.jobs(id) on delete cascade,
    helpr_id uuid not null references auth.users(id) on delete cascade,
    seller_id uuid not null references auth.users(id) on delete cascade,
    created_at timestamptz not null default now(), sent_at timestamptz, decided_at timestamptz);
  create table public.declutter_strikes (id uuid primary key default gen_random_uuid(), seller_id uuid, appeal_photo_path text);
  grant all on all tables in schema public to service_role;
  -- storage.objects with the real columns (Supabase storage schema); the trigger reads it after its lock.
  create schema storage;
  create table storage.objects (
    id uuid primary key default gen_random_uuid(), bucket_id text, name text, owner uuid,
    created_at timestamptz default now(), updated_at timestamptz default now(), last_accessed_at timestamptz default now(),
    metadata jsonb, path_tokens text[] generated always as (string_to_array(name, '/')) stored, version text,
    owner_id text, user_metadata jsonb, level integer,
    constraint objects_bucket_name_key unique (bucket_id, name));
`;

const db = new PGlite();
await db.exec(WORLD + BASE + REATTACH);
if (!SKIP) for (let i = 0; i < 3; i++) await db.exec(FIX);
check("applies 3x (replay-safe)", true);

const item = async (status) => (await db.query(`insert into public.declutter_items (seller_id, status) values ('${P}', '${status}') returning id`)).rows[0].id;
const LIVE = await item("live");
const WITHDRAWN = await item("withdrawn");
// An id the app picked for a draft never made (the screen was closed before Post).
const NEVER = "0f0e0d0c-0b0a-4908-8706-0504030201ff";
const obj = (owner, it, n) => `${owner}/declutter/${it}/${n}.jpg`;
const upload = (p, hoursAgo) => db.query(`insert into storage.objects (bucket_id, name, owner_id, metadata, created_at)
  values ('job-photos', '${p}', '${P}', '{"mimetype":"image/jpeg","size":10}', now() - interval '${hoursAgo} hours')`);
const attach = (it, p, pos) => db.query(`insert into public.declutter_item_photos (item_id, seller_id, storage_path, position) values ('${it}', '${P}', '${p}', ${pos})`);
const queued = async () => (await db.query(`select storage_path, item_id::text, seller_id::text from public.declutter_photo_purge_queue order by 1`)).rows;
const queuedPaths = async () => (await queued()).map((r) => r.storage_path);

// The world: attached photos (kept), unattached copies old and new, other folders and buckets.
const attachedOld = obj(P, LIVE, "cover");
await upload(attachedOld, 72);
await attach(LIVE, attachedOld, 0);
const copyLive = obj(P, LIVE, "s1-copy"); // a second copy of a live listing's photo, sent again on a reopen
const copyWithdrawn = obj(P, WITHDRAWN, "s2-removed"); // a photo the seller removed before Post, listing since withdrawn
const copyNever = obj(P, NEVER, "s3-never"); // a listing never posted
const copyHelpr = obj(A, LIVE, "s4-helpr"); // a Helpr's early copy in their own folder
const fresh = obj(P, NEVER, "s5-fresh"); // under 24 h: the seller may still Post it
const appeal = obj(P, NEVER, "s6-appeal"); // named by a strike appeal
for (const p of [copyLive, copyWithdrawn, copyNever, copyHelpr, appeal]) await upload(p, 25);
await upload(fresh, 23);
await db.query(`insert into public.declutter_strikes (seller_id, appeal_photo_path) values ('${P}', '${appeal}')`);
const handover = `${P}/declutter/handover/${NEVER}/x.jpg`;
const wanted = `${P}/wanted/${NEVER}/x.jpg`;
await upload(handover, 48);
await upload(wanted, 48);
await db.query(`insert into storage.objects (bucket_id, name, owner_id, created_at) values ('listing-photos', '${obj(P, NEVER, "other-bucket")}', '${P}', now() - interval '48 hours')`);

// 1. The app's per-seller call never sweeps.
let r = await as(db, "service_role", null, `select storage_path from public.declutter_photo_purge_due(500, '${P}'::uuid)`);
check("the app's own call (p_seller set) runs and queues nothing new", r.ok && (await queued()).length === 0, JSON.stringify(r));

// 2. The cron's run queues every unattached copy over 24 hours old, whatever the listing's status, and claims them.
r = await as(db, "service_role", null, `select storage_path from public.declutter_photo_purge_due(500, null) order by 1`);
const want = [copyLive, copyWithdrawn, copyNever, copyHelpr].sort();
check("the cron's run hands out every unattached copy over 24 h old (live, withdrawn, never-posted listing, a Helpr's)",
  r.ok && JSON.stringify(r.rows.map((x) => x.storage_path)) === JSON.stringify(want), JSON.stringify(r));
const q = await queued();
check("…queued with the folder's item and owner", q.length === 4
  && q.every((row) => row.item_id === row.storage_path.split("/")[2] && row.seller_id === row.storage_path.split("/")[0]), JSON.stringify(q));
const paths = q.map((x) => x.storage_path);
check("an attached photo is never queued", !paths.includes(attachedOld));
check("a copy under 24 h old is not queued", !paths.includes(fresh));
check("a strike appeal's photo is not queued", !paths.includes(appeal));
check("handover, Wanted and other-bucket objects are not queued", ![handover, wanted].some((p) => paths.includes(p)) && !paths.some((p) => p.includes("other-bucket")));

// 3. Run again: nothing queued twice, claims untouched.
r = SKIP ? { ok: false, rows: [] } : await as(db, "service_role", null, `select public.declutter_queue_unattached_photo_objects(1000) n`);
check("a second sweep queues nothing more", r.ok && Number(r.rows[0].n) === 0 && (await queued()).length === 4, JSON.stringify(r));

// 4. A queued copy attached after all (the seller Posts late): the attach drops it (20261101062032) or is refused while claimed.
await db.exec(`update public.declutter_photo_purge_queue set claimed_at = null where storage_path = '${copyNever}'`);
await db.query(`insert into public.declutter_items (id, seller_id, status) values ('${NEVER}', '${P}', 'draft')`);
await attach(NEVER, copyNever, 0);
check("an unclaimed queued copy attached late leaves the queue", !(await queuedPaths()).includes(copyNever));

// 5. The limit holds.
await db.exec(`delete from public.declutter_photo_purge_queue`);
r = SKIP ? { ok: false, rows: [] } : await as(db, "service_role", null, `select public.declutter_queue_unattached_photo_objects(2) n`);
check("p_limit caps one sweep", r.ok && Number(r.rows[0].n) === 2 && (await queued()).length === 2, JSON.stringify(r));

// 6. Service role only.
for (const role of ["authenticated", "anon"]) {
  r = await as(db, role, role === "anon" ? null : P, `select public.declutter_queue_unattached_photo_objects(10)`);
  check(`${role} cannot call the sweep`, !r.ok && /permission denied|does not exist/.test(r.err), JSON.stringify(r));
}

await db.close();
if (failures()) { console.log(`${failures()} FAIL`); process.exit(1); }
console.log("ALL CHECKS PASSED");
