#!/usr/bin/env node
/**
 * PGlite proof for 20261202015407_support_cancel_says_helpr_support (walk 3,
 * 2026-12-01, jobs-helpr finding 1: after support cancelled a hired job the
 * Helpr's card read "Seed cancelled this job. Don't go.", the staff member's
 * first name; prod notice for job b12077d2, read-only 2026-12-01).
 *
 *   PGLITE_DIR=~/.lh-pglite node src/test/pglite/supportCancelSaysHelprSupport.pglite.mjs
 *
 * OLD STATE (the newest record_backout_notice before this migration, whose
 * body md5 equals prod's on 2026-12-01): a cancel by someone who is neither
 * the poster nor the Helpr files poster_cancelled with that person's first
 * name. NEW STATE: the same cancel files poster_cancelled with the fixed words
 * 'Helpr support' and the notice text says "Helpr support cancelled ...";
 * the poster's own cancel still carries the poster's first name; a server
 * cancel with no cancelled_by still carries the poster's first name; the
 * Helpr's own cancel files nothing for the Helpr; the Helpr backing out still
 * names the Helpr for the poster; the trigger function is not callable by
 * anon/authenticated; applied 3x.
 */
import { PGlite, readMigration, newestFunctionSql, as, checker, USERS } from "./seriesWorld.mjs";

const MIG = "20261202015407_support_cancel_says_helpr_support.sql";
const BASE = readMigration("20261008205118_backout_notices.sql");
const TEXT = newestFunctionSql("backout_notice_text", MIG.slice(0, 14));
const LIVE = newestFunctionSql("record_backout_notice", MIG.slice(0, 14));
const FIX = readMigration(MIG);
const { P, A, X } = USERS;
const { check, failures, fail } = checker();

const WORLD = `
  create role anon; create role authenticated; create role service_role bypassrls;
  create schema auth;
  create table auth.users (id uuid primary key);
  insert into auth.users values ('${P}'), ('${A}'), ('${X}');
  create function auth.uid() returns uuid language sql stable as
    $f$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $f$;
  grant usage on schema auth, public to authenticated, anon, service_role;
  create type public.job_status as enum ('open','accepted','in_progress','completed','cancelled','revision_requested','disputed','pending_approval');
  create table public.profiles (user_id uuid primary key, full_name text, ban_status text);
  insert into public.profiles values ('${P}', 'Sam Smith'), ('${A}', 'Eli Moss'), ('${X}', 'Seed Admin');
  create table public.notification_preferences (user_id uuid primary key, email_job_updates boolean default true);
  create table public.notifications (id serial primary key, user_id uuid, title text, message text, type text, link text, job_id uuid);
  create table public.jobs (id uuid primary key default gen_random_uuid(), title text, customer_id uuid, helper_id uuid,
    status public.job_status not null default 'accepted', date_needed date, start_time time, helper_confirmed_at timestamptz,
    direct_offer_status text, offered_to_helper_id uuid, cancelled_by uuid, parent_job_id uuid, is_group_job boolean default false,
    payment_status text default 'escrow');
  grant select, update on public.jobs to authenticated; grant all on public.jobs to service_role;
  create function public.job_payment_is_listed(p text) returns boolean language sql immutable as $f$ select p in ('escrow', 'paid') $f$;
  create function public.member_display_name(p_full text, p_x text) returns text language sql immutable as $f$ select p_full $f$;
`;
const setup = async (db, fn) => {
  await db.exec(WORLD);
  await db.exec(BASE);
  await db.exec(TEXT.sql);
  await db.exec(fn);
};
const newJob = async (db) => (await db.query(`insert into public.jobs (title, customer_id, helper_id, status, helper_confirmed_at, date_needed, start_time)
  values ('Rake yard', '${P}', '${A}', 'accepted', now(), ((now() + interval '6 hours') at time zone 'America/Chicago')::date,
  ((now() + interval '6 hours') at time zone 'America/Chicago')::time) returning id`)).rows[0].id;
const notices = async (db, j) => (await db.query(`select user_id, backout_kind as kind, actor_name from public.backout_notices where job_id = '${j}'`)).rows;
// The words the trigger hands send_backout_email: backout_notice_text over the stored kind and actor.
const told = async (db, j) => (await db.query(`select t.message from public.backout_notices n, public.jobs jb,
  public.backout_notice_text(n.backout_kind, n.actor_name, jb.title) t where n.job_id = '${j}' and jb.id = n.job_id`)).rows.map((r) => r.message);
// The admin tools' cancel: a definer write that stamps the staff member as cancelled_by.
const supportCancel = (db, j) => as(db, "service_role", null, `update public.jobs set status = 'cancelled', cancelled_by = '${X}' where id = '${j}'`);

// OLD STATE: the body before this migration files the staff member's first name.
{
  const db = new PGlite();
  await setup(db, LIVE.sql);
  const j = await newJob(db);
  const r = await supportCancel(db, j);
  const n = await notices(db, j);
  const red = r.ok && n.length === 1 && n[0].user_id === A && n[0].kind === "poster_cancelled" && n[0].actor_name === "Seed";
  console.log(`-- OLD STATE (${LIVE.file}) ${red ? "RED" : "NOT RED"}: a support cancel files ${JSON.stringify(n)}`);
  if (!red) fail();
  await db.close();
}

const db = new PGlite();
await setup(db, FIX);
for (let i = 0; i < 2; i++) await db.exec(FIX);
check("applies 3x (replay-safe)", true);

// Support cancels a hired job.
let j = await newJob(db);
let r = await supportCancel(db, j);
let n = await notices(db, j);
check("the support cancel itself is not refused", r.ok, r.err);
check("a support cancel -> poster_cancelled for the Helpr, actor 'Helpr support', no staff name",
  n.length === 1 && n[0].user_id === A && n[0].kind === "poster_cancelled" && n[0].actor_name === "Helpr support", JSON.stringify(n));
let m = await told(db, j);
check("the Helpr's notice text says Helpr support cancelled it and names no staff member",
  m.length === 1 && m[0] === `Helpr support cancelled "Rake yard". Don't go.` && !/Seed/.test(m[0]), JSON.stringify(m));

// The same cancel while the job is in progress.
j = await newJob(db);
await db.exec(`update public.jobs set status = 'in_progress' where id = '${j}'`);
await supportCancel(db, j);
n = await notices(db, j);
check("a support cancel of an in-progress job -> 'Helpr support' too", n.length === 1 && n[0].actor_name === "Helpr support", JSON.stringify(n));

// The poster cancels: unchanged, named.
j = await newJob(db);
await as(db, "authenticated", P, `update public.jobs set status = 'cancelled', cancelled_by = '${P}' where id = '${j}'`);
n = await notices(db, j);
check("the poster cancelling -> poster_cancelled for the Helpr, the poster's first name (unchanged)",
  n.length === 1 && n[0].user_id === A && n[0].kind === "poster_cancelled" && n[0].actor_name === "Sam", JSON.stringify(n));
m = await told(db, j);
check("and the notice text names the poster", m.length === 1 && m[0] === `Sam cancelled "Rake yard". Don't go.`, JSON.stringify(m));

// A server cancel that stamps nobody: the poster's name, as before.
j = await newJob(db);
await as(db, "service_role", null, `update public.jobs set status = 'cancelled' where id = '${j}'`);
n = await notices(db, j);
check("a cancel with no cancelled_by -> the poster's first name (unchanged)", n.length === 1 && n[0].actor_name === "Sam", JSON.stringify(n));

// The Helpr's own cancel files nothing for the Helpr.
j = await newJob(db);
await as(db, "authenticated", A, `update public.jobs set status = 'cancelled', cancelled_by = '${A}' where id = '${j}'`);
n = await notices(db, j);
check("the Helpr cancelling files no poster_cancelled notice (unchanged)", n.length === 0, JSON.stringify(n));

// The Helpr backs out (reopen): still named for the poster.
j = await newJob(db);
await as(db, "authenticated", A, `update public.jobs set status = 'open', helper_id = null, helper_confirmed_at = null where id = '${j}'`);
n = await notices(db, j);
check("the Helpr backing out -> helper_cancelled for the poster, named (unchanged)",
  n.length === 1 && n[0].user_id === P && n[0].kind === "helper_cancelled" && n[0].actor_name === "Eli", JSON.stringify(n));

const acl = (await db.query(`select has_function_privilege('anon', 'public.record_backout_notice()', 'execute') a,
  has_function_privilege('authenticated', 'public.record_backout_notice()', 'execute') u`)).rows[0];
check("anon and authenticated cannot execute the trigger function", !acl.a && !acl.u, JSON.stringify(acl));

await db.close();
console.log(failures() ? `\n${failures()} FAILED` : "\nALL PASS");
process.exit(failures() ? 1 : 0);
