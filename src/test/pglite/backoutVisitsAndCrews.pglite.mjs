#!/usr/bin/env node
/**
 * PGlite proof for 20261221203010_backout_notices_visits_and_crews (audit 12-21, JOB-419).
 *
 *   PGLITE_DIR=~/.lh-pglite node src/test/pglite/backoutVisitsAndCrews.pglite.mjs
 *
 * A series visit files the same back-out notices as a one-off job, in words that name the date; a cancelled crew
 * files one "Don't go." per member who accepted. OLD STATE files neither (RED). Applied 3x.
 */
import { PGlite, readMigration, newestFunctionSql, as, checker, USERS } from "./seriesWorld.mjs";

const NAME = "20261221203010_backout_notices_visits_and_crews.sql";
const BASE = [
  readMigration("20261008205118_backout_notices.sql"), readMigration("20261019020032_backout_notices_close_on_closed_job.sql"),
  newestFunctionSql("backout_notice_text", NAME).sql, readMigration("20261217110520_backout_notices_accept_rehire_ack_all.sql"),
  newestFunctionSql("sweep_backout_notice_reminders", NAME).sql,
];
const { P, A, B, X } = USERS;
const { check, failures } = checker();

const WORLD = `
  create role anon; create role authenticated; create role service_role bypassrls;
  create schema auth;
  create table auth.users (id uuid primary key);
  insert into auth.users values ('${P}'), ('${A}'), ('${B}'), ('${X}');
  create function auth.uid() returns uuid language sql stable as
    $f$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $f$;
  grant usage on schema auth, public to authenticated, anon, service_role;
  create type public.job_status as enum ('open','accepted','in_progress','completed','cancelled','revision_requested','disputed','pending_approval');
  create table public.profiles (user_id uuid primary key, full_name text, ban_status text);
  insert into public.profiles values ('${P}', 'Sam Smith'), ('${A}', 'Alex Able'), ('${B}', 'Bo Best'), ('${X}', 'Xavier Yu');
  create function public.member_display_name(p text, d text) returns text language sql immutable as $f$ select coalesce(p, d) $f$;
  create function public.job_payment_is_listed(p text) returns boolean language sql immutable as $f$ select true $f$;
  create table public.notification_preferences (user_id uuid primary key, email_job_updates boolean default true);
  create table public.notifications (id uuid primary key default gen_random_uuid(), user_id uuid, title text, message text, type text, link text, job_id uuid, created_at timestamptz default now());
  create table public.jobs (id uuid primary key default gen_random_uuid(), title text, customer_id uuid, helper_id uuid,
    status public.job_status not null default 'accepted', date_needed date, start_time time, helper_confirmed_at timestamptz,
    direct_offer_status text, offered_to_helper_id uuid, cancelled_by uuid, parent_job_id uuid, is_group_job boolean default false,
    payment_status text default 'escrow');
  create table public.group_job_helpers (id uuid primary key default gen_random_uuid(), job_id uuid, helper_id uuid, helper_confirmed_at timestamptz);
  grant select, update on public.jobs to authenticated; grant all on public.jobs to service_role;
`;
const newJob = async (db, cols = "", vals = "") => (await db.query(`insert into public.jobs (title, customer_id, date_needed, start_time${cols})
  values ('Mow', '${P}', ((now() + interval '6 hours') at time zone 'America/Chicago')::date, ((now() + interval '6 hours') at time zone 'America/Chicago')::time${vals}) returning id`)).rows[0].id;
const open = async (db, j) => (await db.query(`select user_id, backout_kind as kind, actor_name from public.backout_notices where job_id = '${j}' and acknowledged_at is null order by user_id`)).rows;

async function scenario(db) {
  const visit = `, helper_id, helper_confirmed_at, parent_job_id`;
  const visitV = `, '${A}', now(), gen_random_uuid()`;
  const v1 = await newJob(db, visit, visitV);
  await as(db, "authenticated", P, `update public.jobs set status = 'cancelled', cancelled_by = '${P}' where id = '${v1}'`);
  const v2 = await newJob(db, visit, visitV);
  await as(db, "authenticated", A, `update public.jobs set status = 'open', helper_id = null, helper_confirmed_at = null where id = '${v2}'`);
  const crew = async (canceller) => {
    const j = await newJob(db, ", is_group_job", ", true");
    await db.exec(`insert into public.group_job_helpers (job_id, helper_id, helper_confirmed_at) values ('${j}', '${A}', now()), ('${j}', '${B}', now()), ('${j}', '${X}', null), ('${j}', null, null)`);
    await db.exec(`update public.jobs set status = 'cancelled', cancelled_by = '${canceller}' where id = '${j}'`);
    return open(db, j);
  };
  return { v1, v2, posterCancel: await open(db, v1), helperCancel: await open(db, v2), crew: await crew(P), support: await crew(X) };
}

{
  const db = new PGlite();
  await db.exec(WORLD);
  for (const m of BASE) await db.exec(m);
  const s = await scenario(db);
  const red = s.posterCancel.length + s.helperCancel.length + s.crew.length === 0;
  console.log(`-- OLD STATE ${red ? "RED" : "NOT RED"}: no notice for a visit or a crew`);
  if (!red) process.exit(1);
  await db.close();
}

const db = new PGlite();
await db.exec(WORLD);
for (const m of BASE) await db.exec(m);
for (let i = 0; i < 3; i++) await db.exec(readMigration(NAME));
check("applies 3x (replay-safe)", true);
const s = await scenario(db);
check("poster cancels a visit: its Helpr gets poster_cancelled", s.posterCancel.length === 1 && s.posterCancel[0].user_id === A && s.posterCancel[0].kind === "poster_cancelled", JSON.stringify(s.posterCancel));
check("Helpr cancels a visit: the poster gets helper_cancelled", s.helperCancel.length === 1 && s.helperCancel[0].user_id === P && s.helperCancel[0].kind === "helper_cancelled", JSON.stringify(s.helperCancel));
check("a cancelled crew: one per member who accepted, none for the one who never answered", s.crew.map((r) => r.user_id).join() === [A, B].join() && s.crew.every((r) => r.kind === "poster_cancelled" && r.actor_name === "Sam"), JSON.stringify(s.crew));
check("support cancelling a crew is Helpr support", s.support.length >= 1 && s.support.every((r) => r.actor_name === "Helpr support"), JSON.stringify(s.support));
const single = await newJob(db, ", helper_id, helper_confirmed_at", `, '${A}', now()`);
await db.exec(`update public.jobs set status = 'cancelled', cancelled_by = '${P}' where id = '${single}'`);
check("a one-off job still files one", (await open(db, single)).length === 1);
await db.exec(`update public.backout_notices set created_at = now() - interval '1 hour'`);
await db.exec(`select public.sweep_backout_notice_reminders()`);
const msg = async (j) => (await db.query(`select message from public.notifications where link like '%${j}'`)).rows.map((r) => r.message);
check("the repeat push names the visit's date", /^Sam cancelled the \w{3}, \w{3} \d+ visit of "Mow"\. Don't go that day\.$/.test((await msg(s.v1))[0] ?? ""), JSON.stringify(await msg(s.v1)));
check("a visit nobody has is not 'open to everyone again'", /Offer that date to someone new\.$/.test((await msg(s.v2))[0] ?? ""), JSON.stringify(await msg(s.v2)));
check("a one-off keeps its words", (await msg(single))[0] === 'Sam cancelled "Mow". Don\'t go.', JSON.stringify(await msg(single)));
await db.close();
if (failures()) process.exit(1);
console.log("ALL CHECKS PASSED");
