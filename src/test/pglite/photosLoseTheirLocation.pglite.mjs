#!/usr/bin/env node
/**
 * PGlite proof for *_photos_lose_their_location (SEC-03): every photo written to storage is queued to be cleaned, a
 * private one is hidden from everyone but its uploader until it is, photo-upload asks storage's own rules as the member
 * without leaving a row behind, and with the door closed a member cannot put a photo straight into a public bucket.
 *
 *   PGLITE_DIR=~/.lh-pglite node src/test/pglite/photosLoseTheirLocation.pglite.mjs
 *   NEW_MIGRATION=skip node src/test/pglite/photosLoseTheirLocation.pglite.mjs   # RED: storage before it
 *
 * World: storage.objects with prod's columns, defaults and current-version unique index (read 2026-12-26), three
 * buckets, and prod's own policies for avatars and proof-photos (own folder), plus the ban gate. Stubs: vault, net
 * (records each call), log_cron_defect (records into t_defects). The migration runs verbatim 3x.
 */
import { readdirSync } from "node:fs";
import { PGlite, readMigration, as, checker, USERS } from "./seriesWorld.mjs";

const MIG_DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const FILE = readdirSync(MIG_DIR).find((f) => f.endsWith("_photos_lose_their_location.sql"));
if (!FILE) throw new Error("migration *_photos_lose_their_location.sql not found");
const SKIP = process.env.NEW_MIGRATION === "skip";
if (SKIP) console.log("NEW_MIGRATION=skip: storage before the migration (expect FAILs)");
const { P, X } = USERS; // P = the member who uploads, X = anyone else
const { check, failures } = checker();

const db = new PGlite();
await db.exec(`
  create role anon; create role authenticated; create role service_role bypassrls;
  create schema auth; create schema storage; create schema vault; create schema net;
  create function auth.uid() returns uuid language sql stable as
    $f$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $f$;
  grant usage on schema auth, public, storage to authenticated, anon, service_role;
  create table storage.buckets (id text primary key, public boolean not null);
  insert into storage.buckets values ('avatars', true), ('proof-photos', false), ('shop-digital', false);
  create table storage.objects (
    id uuid primary key default gen_random_uuid(), bucket_id text references storage.buckets(id), name text, owner uuid,
    created_at timestamptz default now(), metadata jsonb, version text, owner_id text, user_metadata jsonb,
    archived_at timestamptz, is_delete_marker boolean not null default false, is_versioned boolean not null default false);
  create unique index idx_objects_current_version on storage.objects (bucket_id, name collate "C") where archived_at is null;
  create function storage.foldername(name text) returns text[] language sql immutable as
    $f$ select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1] $f$;
  grant select on storage.buckets to authenticated, service_role;
  grant select, insert, update, delete on storage.objects to authenticated, service_role;
  alter table storage.objects enable row level security;
  create table public.t_banned (id uuid);
  create function public.is_caller_banned() returns boolean language sql stable security definer as
    $f$ select exists (select 1 from public.t_banned where id = auth.uid()) $f$;
  create policy "avatars: owner upload" on storage.objects for insert to authenticated
    with check (bucket_id = 'avatars' and auth.uid()::text = (storage.foldername(name))[1]);
  create policy "avatars: owner update" on storage.objects for update to authenticated
    using (bucket_id = 'avatars' and auth.uid()::text = (storage.foldername(name))[1]);
  create policy "avatars: owner read" on storage.objects for select to authenticated
    using (bucket_id = 'avatars' and auth.uid()::text = (storage.foldername(name))[1]);
  create policy "proof upload" on storage.objects for insert to authenticated
    with check (bucket_id = 'proof-photos' and auth.uid()::text = (storage.foldername(name))[1]);
  create policy "proof read (both sides)" on storage.objects for select to authenticated using (bucket_id = 'proof-photos');
  create policy "ban gate: no uploads while banned" on storage.objects as restrictive for insert to authenticated
    with check (not public.is_caller_banned());
  create view vault.decrypted_secrets as select * from (values
    ('supabase_url', 'https://x.supabase.co'), ('service_role_key', 'k')) v(name, decrypted_secret);
  create table public.t_calls (url text);
  create function net.http_post(url text, headers jsonb, body jsonb, timeout_milliseconds integer) returns bigint
    language sql as $f$ insert into public.t_calls values (url); select 1::bigint $f$;
  create table public.t_defects (fn text, ref text, err text);
  create function public.log_cron_defect(p_fn text, p_ref text, p_err text, p_context jsonb default '{}'::jsonb) returns void
    language sql security definer as $f$ insert into public.t_defects values (p_fn, p_ref, p_err) $f$;
`);
if (!SKIP) for (let i = 0; i < 3; i++) await db.exec(readMigration(FILE));
check("applies 3x (replay-safe)", true);

const one = async (sql) => Object.values((await db.query(sql)).rows[0] ?? {})[0];
const JPG = `'{"mimetype":"image/jpeg","cacheControl":"max-age=31536000"}'`;
/** Runs `sql` as a member; the error message when it is refused. */
const member = async (uid, sql) => {
  const r = await as(db, "authenticated", uid, sql);
  return { rows: r.rows ?? [], error: r.ok ? null : r.err };
};
const upload = (uid, bucket, name, v, meta = JPG) => member(uid,
  `insert into storage.objects (bucket_id, name, owner, owner_id, metadata, version) values ('${bucket}', '${name}', '${uid}', '${uid}', ${meta}, '${v}')`);
/** What storage does for a service-role write over a file: new version, no owner. */
const serviceWrite = (bucket, name, v) => db.query(
  `insert into storage.objects (bucket_id, name, metadata, version) values ('${bucket}', '${name}', ${JPG}, '${v}')
   on conflict (bucket_id, name collate "C") where archived_at is null do update set version = excluded.version, owner = null, owner_id = null`);
const queued = (name) => one(`select count(*)::int from public.photo_clean_queue where name = '${name}'`).catch(() => 0);
const due = async () => (await db.query(`select * from public.photo_clean_due(5)`).catch(() => ({ rows: [] }))).rows;
const done = (name, v, rewritten, bucket = "proof-photos") => one(`select public.photo_clean_done('${bucket}', '${name}', '${v}', ${rewritten})`).catch((e) => e.message);
const allowed = async (uid, bucket, name, upsert = false) =>
  (await member(uid, `select public.photo_upload_allowed('${bucket}', '${name}', ${upsert}, 'image/jpeg', 10) as r`)).rows?.[0]?.r ?? "error";
const sees = async (uid, name) => (await member(uid, `select 1 as x from storage.objects where name = '${name}'`)).rows.length;

// 1. An old app puts a photo straight into storage.
const A = `${P}/proof.jpg`;
check("a straight upload to a private bucket still works", (await upload(P, "proof-photos", A, "v1")).error === null);
check("it is queued to be cleaned", (await queued(A)) === 1);
check("photo-clean is called at once", (await one(`select count(*)::int from public.t_calls where url like '%/functions/v1/photo-clean'`)) >= 1);
check("nobody else can read it before it is clean", (await sees(X, A)) === 0);
check("its uploader still can", (await sees(P, A)) === 1);
const first = await due();
check("photo-clean is handed the file, its type and its cache time",
  first.length === 1 && first[0].name === A && first[0].version === "v1" && first[0].mimetype === "image/jpeg" && first[0].cache_control === "max-age=31536000");
check("a claimed file is not handed out twice", (await due()).length === 0);
await serviceWrite("proof-photos", A, "v2");
check("the photo never stops being the uploader's, not even between the write and done",
  (await one(`select owner::text || owner_id from storage.objects where name = '${A}'`)) === P + P);
check("the cleaner's own write does not free its claim", (await due()).length === 0);
check("done", (await done(A, "v1", true)) === "ok");
check("now the other side reads it", (await sees(X, A)) === 1);

// 2. Races.
const B = `${P}/b.jpg`;
await upload(P, "proof-photos", B, "b1");
await due();
await db.exec(`delete from storage.objects where name = '${B}'`);
await serviceWrite("proof-photos", B, "b2");
check("a photo deleted while it was being cleaned is reported, so it is taken away again", (await done(B, "b1", true)) === "deleted_meanwhile");
await db.exec(`delete from storage.objects where name = '${B}'`);
const C = `${P}/c.jpg`;
await upload(P, "proof-photos", C, "c1");
await due();
await db.exec(`update storage.objects set version = 'c2' where name = '${C}'`);
check("a photo replaced while it was being checked is not passed", (await done(C, "c1", false)) === "replaced" && (await queued(C)) === 1);
await db.exec(`update public.photo_clean_queue set claimed_at = null, attempts = 0`).catch(() => null);
check("it is handed out again with its new version", (await due()).some((r) => r.name === C && r.version === "c2"));
await done(C, "c2", false);
// A run that dies holds one file, not five.
for (const n of ["m1", "m2", "m3"]) await upload(P, "proof-photos", `${P}/${n}.jpg`, n);
const one1 = (await db.query(`select * from public.photo_clean_due()`).catch(() => ({ rows: [] }))).rows;
check("photo-clean is handed one file at a time, with its try", one1.length === 1 && one1[0].attempts === 1);
await db.exec(`delete from public.photo_clean_queue`).catch(() => null);
const D = `${P}/d.jpg`;
await upload(P, "proof-photos", D, "d1");
await db.exec(`update public.photo_clean_queue set claimed_at = now() - interval '6 minutes', attempts = 5 where name = '${D}'`).catch(() => null);
const told = () => one(`select count(*)::int from public.t_defects where ref like '%d.jpg'`);
const early = [...(await due()), ...(await due())];
check("a file that cannot be checked is told to ops once and stays hidden",
  (await told()) === 1 && (await sees(X, D)) === 0);
check("and is not tried again within the hour", early.length === 0);
// The hours go by: tried once in each, never given up, and ops is not told again.
let tries = 0;
for (let hour = 0; hour < 4; hour++) {
  await db.exec(`update public.photo_clean_queue set claimed_at = now() - interval '61 minutes' where name = '${D}'`).catch(() => null);
  tries += (await due()).filter((r) => r.name === D && r.attempts > 5).length;
  tries += (await due()).length * 100;
}
check("after five tries it is tried again every hour, for good", tries === 4);
check("ops is still told only once", (await told()) === 1);
const late = `${P}/late-one.jpg`;
await upload(P, "proof-photos", late, "l1");
await db.exec(`update public.photo_clean_queue set claimed_at = now() - interval '61 minutes' where name = '${D}'`).catch(() => null);
check("a new photo goes before one that keeps failing",
  (await db.query(`select * from public.photo_clean_due(1)`).catch(() => ({ rows: [] }))).rows[0]?.name === late);
// One that has failed only once, and was queued first, does not go ahead of a new one either.
await db.exec(`delete from public.photo_clean_queue`).catch(() => null);
for (const n of ["bad", "good"]) await upload(P, "proof-photos", `${P}/${n}.jpg`, n);
await db.exec(`update public.photo_clean_queue set attempts = 1, claimed_at = now() - interval '6 minutes', queued_at = now() - interval '10 minutes' where name = '${P}/bad.jpg'`).catch(() => null);
const turns = [];
for (let i = 0; i < 2; i++) turns.push((await db.query(`select * from public.photo_clean_due(1)`).catch(() => ({ rows: [] }))).rows[0]?.name);
check("a photo not tried yet goes before one that failed once, and both get their turn",
  turns[0] === `${P}/good.jpg` && turns[1] === `${P}/bad.jpg`, JSON.stringify(turns));
await db.exec(`update public.photo_clean_queue set claimed_at = now() - interval '61 minutes' where name = '${D}'`).catch(() => null);
const back = (await due()).find((r) => r.name === D);
await done(D, back?.version, false);
check("the storage is back: the other side sees the photo", (await sees(X, D)) === 1);

// 3. What is not a photo, or not new.
await db.exec(`update storage.objects set metadata = metadata || '{"x":1}' where name = '${A}'`);
check("a change that is not new bytes is not queued", (await queued(A)) === 0);
await upload(P, "proof-photos", `${P}/doc.pdf`, "p1", `'{"mimetype":"application/pdf"}'`);
check("a PDF is not queued", (await queued(`${P}/doc.pdf`)) === 0);
await upload(P, "proof-photos", `${P}/clip.mp4`, "p1", `'{"mimetype":"video/mp4"}'`);
check("a video is", (await queued(`${P}/clip.mp4`)) === 1);

// 4. photo-upload's question.
const before = await one(`select count(*)::int from storage.objects`);
const calls = await one(`select count(*)::int from public.t_calls`);
const E1 = `${P}/avatar.jpg`;
check("the member may write in their own folder", (await allowed(P, "avatars", E1)) === "ok");
check("not in someone else's", (await allowed(X, "avatars", E1)) === "denied");
check("not in a bucket that does not exist", (await allowed(P, "nope", E1)) === "denied");
check("not without signing in", (await one(`select public.photo_upload_allowed('avatars', '${E1}', false, 'image/jpeg', 10)`).catch(() => "error")) === "denied");
await db.exec(`insert into public.t_banned values ('${P}')`);
check("not while banned", (await allowed(P, "avatars", E1)) === "denied");
await db.exec(`delete from public.t_banned`);
check("asking leaves no file, no queue entry and no call behind",
  (await one(`select count(*)::int from storage.objects`)) === before && (await queued(E1)) === 0 && (await one(`select count(*)::int from public.t_calls`)) === calls);
await serviceWrite("avatars", E1, "e1");
await db.query(`select public.photo_upload_stored('avatars', '${E1}', '${P}')`).catch(() => null);
check("a stored photo belongs to the member and needs no second look",
  (await one(`select owner::text from storage.objects where name = '${E1}'`)) === P && (await queued(E1)) === 0);
check("the same path again: taken without upsert, fine with it",
  (await allowed(P, "avatars", E1)) === "exists" && (await allowed(P, "avatars", E1, true)) === "ok");
await serviceWrite("avatars", E1, "e2");
await db.query(`select public.photo_upload_stored('avatars', '${E1}', '${P}')`).catch(() => null);
check("a replaced photo needs no second look either", (await one(`select version from storage.objects where name = '${E1}'`)) === "e2" && (await queued(E1)) === 0);
await serviceWrite("avatars", E1, "e3");
await member(P, `update storage.objects set version = 'e4', owner = '${P}' where name = '${E1}'`);
await db.query(`select public.photo_upload_stored('avatars', '${E1}', '${P}')`).catch(() => null);
check("but a straight upload over it at the same moment still does", (await queued(E1)) === 1);
await db.exec(`delete from public.photo_clean_queue`).catch(() => null);
check("nobody replaces someone else's", (await allowed(X, "avatars", E1, true)) === "denied");

// A sign-up photo is written by the server, so it has no owner while it waits.
const S = `${P}/signup.jpg`;
const replace = (name, v) => member(P,
  `insert into storage.objects (bucket_id, name, owner, owner_id, metadata, version) values ('avatars', '${name}', '${P}', '${P}', ${JPG}, '${v}')
   on conflict (bucket_id, name collate "C") where archived_at is null do update set version = excluded.version, owner = excluded.owner, owner_id = excluded.owner_id`);
await serviceWrite("avatars", S, "s1");
check("a sign-up photo waits in the queue with no owner",
  (await queued(S)) === 1 && (await one(`select owner is null from storage.objects where name = '${S}'`)) === true);
check("its member can replace it through photo-upload meanwhile", (await allowed(P, "avatars", S, true)) === "ok");
check("and straight to storage", (await replace(S, "s2")).error === null && (await one(`select version from storage.objects where name = '${S}'`)) === "s2");
await db.exec(`insert into storage.objects (bucket_id, name, metadata, version) values ('proof-photos', '${P}/none.jpg', ${JPG}, 'n1')`);
check("a private photo with no owner stays hidden from everyone until it is clean",
  (await sees(P, `${P}/none.jpg`)) === 0 && (await sees(X, `${P}/none.jpg`)) === 0);

// 5. The door to the public buckets.
check("open door: an old app still adds a profile photo, and it is queued",
  (await upload(P, "avatars", `${P}/old.jpg`, "o1")).error === null && (await queued(`${P}/old.jpg`)) === 1);
await db.exec(`update public.photo_upload_door set closed_at = now()`).catch(() => null);
check("closed door: a photo cannot go straight into a public bucket",
  /row-level security/.test((await upload(P, "avatars", `${P}/raw.jpg`, "r1")).error ?? ""));
check("closed door: nor with no type given", /row-level security/.test((await upload(P, "avatars", `${P}/raw2`, "r1", "null")).error ?? ""));
check("closed door: nor over a file already there",
  /row-level security/.test((await member(P, `update storage.objects set version = 'x', metadata = ${JPG} where name = '${E1}'`)).error ?? ""));
check("closed door: photo-upload's question is still answered", (await allowed(P, "avatars", `${P}/new.jpg`)) === "ok");
check("closed door: asking does not leave it open", /row-level security/.test((await upload(P, "avatars", `${P}/raw3.jpg`, "r1")).error ?? ""));
check("closed door: private buckets still take a proof photo", (await upload(P, "proof-photos", `${P}/late.jpg`, "l1")).error === null);
if (!SKIP) await db.exec(readMigration(FILE));
check("running the migration again never opens a closed door", (await one(`select closed_at is not null from public.photo_upload_door`).catch(() => false)) === true);

// 6. Nobody but the server reads or changes any of this.
for (const t of ["photo_clean_queue", "photo_upload_door"]) {
  check(`${t} is closed to members`, /permission denied/.test((await member(P, `select * from public.${t}`)).error ?? ""));
}
for (const call of ["photo_clean_due(5)", `photo_clean_done('a','b','c',false)`, `photo_upload_stored('avatars','${E1}','${X}')`, `photo_clean_still_due('a','b','c')`]) {
  check(`${call.split("(")[0]} is closed to members`, /permission denied/.test((await member(P, `select public.${call}`)).error ?? ""));
}

if (failures()) {
  console.log(`${failures()} FAILED`);
  process.exit(1);
}
console.log("ALL PASS");
