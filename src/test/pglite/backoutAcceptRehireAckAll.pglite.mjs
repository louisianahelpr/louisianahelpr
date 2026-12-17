#!/usr/bin/env node
/**
 * PGlite proof for 20261217004857_backout_notices_accept_rehire_ack_all (Jobs audit 12-03, lane job-10).
 *
 *   PGLITE_DIR=~/.lh-pglite node src/test/pglite/backoutAcceptRehireAckAll.pglite.mjs
 *
 * JOB-437: a poster cancelling an offer the Helpr never accepted writes no "Don't go." notice for them.
 * JOB-438: once the poster rehires, the "open to everyone again" notice closes.
 * JOB-442: Got It clears every open notice of the caller's on that job.
 * OLD STATE (the two earlier migrations only): each of the three is RED. Applied 3x.
 */
import { PGlite, readMigration, as, checker, USERS } from "./seriesWorld.mjs";

const BASE = [readMigration("20261008205118_backout_notices.sql"), readMigration("20261019020032_backout_notices_close_on_closed_job.sql")];
const FIX = readMigration("20261217004857_backout_notices_accept_rehire_ack_all.sql");
const { P, A, X } = USERS;
const { check, failures } = checker();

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
  insert into public.profiles values ('${P}', 'Sam Smith'), ('${A}', 'Lexi Lombas'), ('${X}', 'Xavier');
  create function public.member_display_name(p text, d text) returns text language sql immutable as $f$ select coalesce(p, d) $f$;
  create function public.job_payment_is_listed(p text) returns boolean language sql immutable as $f$ select true $f$;
  create table public.notification_preferences (user_id uuid primary key, email_job_updates boolean default true);
  create table public.notifications (id serial primary key, user_id uuid, title text, message text, type text, link text, job_id uuid);
  create table public.jobs (id uuid primary key default gen_random_uuid(), title text, customer_id uuid, helper_id uuid,
    status public.job_status not null default 'accepted', date_needed date, start_time time, helper_confirmed_at timestamptz,
    direct_offer_status text, offered_to_helper_id uuid, cancelled_by uuid, parent_job_id uuid, is_group_job boolean default false,
    payment_status text default 'escrow');
  grant select, update on public.jobs to authenticated; grant all on public.jobs to service_role;
`;
const newJob = async (db, confirmed = true) => (await db.query(`insert into public.jobs (title, customer_id, helper_id, status, helper_confirmed_at, date_needed, start_time)
  values ('Mow', '${P}', '${A}', 'accepted', ${confirmed ? "now()" : "null"}, ((now() + interval '6 hours') at time zone 'America/Chicago')::date,
  ((now() + interval '6 hours') at time zone 'America/Chicago')::time) returning id`)).rows[0].id;
const open = async (db, j, u) => (await db.query(`select id, backout_kind as kind from public.backout_notices where job_id = '${j}' and user_id = '${u}' and acknowledged_at is null`)).rows;

async function scenario(db) {
  // JOB-437: the poster cancels an offer A never accepted.
  const j1 = await newJob(db, false);
  await as(db, "authenticated", P, `update public.jobs set status = 'cancelled', cancelled_by = '${P}' where id = '${j1}'`);
  const offeree = await open(db, j1, A);
  // JOB-438: A (booked) cancels; P rehires X.
  const j2 = await newJob(db, true);
  await as(db, "authenticated", A, `update public.jobs set status = 'open', helper_id = null, helper_confirmed_at = null where id = '${j2}'`);
  const before = await open(db, j2, P);
  await as(db, "service_role", null, `update public.jobs set status = 'accepted', helper_id = '${X}' where id = '${j2}'`);
  const after = await open(db, j2, P);
  // JOB-442: two open notices for P on one job (a decline, then a later cancel); Got It on the newest.
  const j3 = await newJob(db, false);
  await as(db, "authenticated", A, `update public.jobs set status = 'open', helper_id = null where id = '${j3}'`);
  await db.exec(`update public.jobs set helper_id = '${X}', status = 'accepted', helper_confirmed_at = now() where id = '${j3}'`);
  await db.exec(`update public.backout_notices set acknowledged_at = null where job_id = '${j3}'`);
  await db.exec(`insert into public.backout_notices (job_id, user_id, actor_name, backout_kind) values ('${j3}', '${P}', 'Xavier', 'helper_cancelled')`);
  await db.exec(`update public.jobs set helper_id = null, status = 'open' where id = '${j3}'`);
  const both = await open(db, j3, P);
  const newest = (await db.query(`select id from public.backout_notices where job_id = '${j3}' and user_id = '${P}' order by created_at desc, backout_kind limit 1`)).rows[0].id;
  await as(db, "authenticated", P, `select public.ack_backout_notice('${newest}')`);
  const left = await open(db, j3, P);
  return { offeree, before, after, both, left };
}

{
  const db = new PGlite();
  await db.exec(WORLD);
  for (const m of BASE) await db.exec(m);
  const s = await scenario(db);
  const red437 = s.offeree.length === 1;
  const red438 = s.after.length === 1;
  const red442 = s.both.length >= 2 && s.left.length >= 1;
  console.log(`-- OLD STATE ${red437 && red438 && red442 ? "RED" : "NOT RED"}: offeree told Don't go (${red437}), rehire leaves the notice (${red438}), Got It leaves one (${red442})`);
  await db.close();
}

const db = new PGlite();
await db.exec(WORLD);
for (const m of BASE) await db.exec(m);
for (let i = 0; i < 3; i++) await db.exec(FIX);
check("applies 3x (replay-safe)", true);
const s = await scenario(db);
check("JOB-437: an offeree who never accepted gets no Don't go notice", s.offeree.length === 0, JSON.stringify(s.offeree));
check("JOB-438: the helper_cancelled notice is written", s.before.length === 1 && s.before[0].kind === "helper_cancelled", JSON.stringify(s.before));
check("JOB-438: and closes when the poster rehires", s.after.length === 0, JSON.stringify(s.after));
check("JOB-442: two open notices on one job", s.both.length >= 2, JSON.stringify(s.both));
check("JOB-442: one Got It clears them all", s.left.length === 0, JSON.stringify(s.left));
// The cancel of a booked job still tells the Helpr.
const j = await newJob(db, true);
await as(db, "authenticated", P, `update public.jobs set status = 'cancelled', cancelled_by = '${P}' where id = '${j}'`);
check("a poster cancelling an ACCEPTED booking still writes poster_cancelled", (await open(db, j, A)).length === 1);
// Someone else's Got It clears nothing.
const j4 = await newJob(db, true);
await as(db, "authenticated", A, `update public.jobs set status = 'open', helper_id = null, helper_confirmed_at = null where id = '${j4}'`);
const id4 = (await open(db, j4, P))[0].id;
await as(db, "authenticated", X, `select public.ack_backout_notice('${id4}')`);
check("someone else's Got It changes nothing", (await open(db, j4, P)).length === 1);
await db.close();
if (failures()) process.exit(1);
console.log("ALL CHECKS PASSED");
