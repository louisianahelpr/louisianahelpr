#!/usr/bin/env node
/**
 * PGlite proof for 20261215233146_confirm_repost_late_hire_grace (FTU-1728, first-time-user audit 12-03, High).
 *
 *   PGLITE_DIR=~/.lh-pglite node src/test/pglite/confirmRepostLateHireGrace.pglite.mjs
 *
 * sweep_confirm_reminders_and_repost reposted any unconfirmed booking 2 hours or less from its start, whenever the
 * Helpr was hired. A Helpr hired 90 minutes before the start was taken off at the next 5-minute run. Now the deadline
 * is the later of start - 2h and accepted_at + 1h, never past the start.
 *
 * The world is confirmRemindersSayTheDeadline's (its migrations verbatim, through 20261205180016, the newest body),
 * with jobs.accepted_at added. Each check runs on the OLD body (RED) and after this migration is applied 3x (GREEN).
 */
import { PGlite, readMigration, newestFunctionSql, checker, USERS } from "./seriesWorld.mjs";

const THIS = "20261215233146_confirm_repost_late_hire_grace.sql";
const FIX = readMigration(THIS);
const COMBINED = readMigration("20261216002531_confirm_repost_late_hires_combined.sql");
const Q408 = readMigration("20261203192005_confirm_reminders_say_the_deadline.sql");
const RECONCILE = readMigration("20261205180016_confirm_repost_keeps_no_strike_line.sql");
const NOTICES = readMigration("20261008205118_backout_notices.sql");
const REPOST = readMigration("20261008205730_confirm_reminders_nudge_and_repost.sql");
const STEP = readMigration("20261008203441_arrival_gps_or_poster_and_step_order.sql").split("-- ── 1. ON MY WAY")[0];
const OLD = ["member_display_name", "continue_day_label", "sweep_dayof_confirm_reminders", "expire_unanswered_schedule_changes", "sweep_helpr_start_reminders"]
  .map((n) => newestFunctionSql(n, "20261203192005").sql).join("\n\n");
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
  create table public.profiles (user_id uuid primary key, full_name text, is_seed boolean default false);
  insert into public.profiles values ('${P}', 'Sam Smith', false), ('${A}', 'Lexi Lombas', false), ('${X}', 'Xavier', false);
  create table public.notification_preferences (user_id uuid primary key, email_job_updates boolean default true,
    remind_starting_soon boolean default true, remind_two_hours boolean default true);
  create table public.notifications (id serial primary key, user_id uuid, title text, message text, type text, link text, job_id uuid,
    read boolean default false, created_at timestamptz default now());
  create table public.jobs (id uuid primary key default gen_random_uuid(), title text, customer_id uuid, helper_id uuid,
    status public.job_status not null default 'accepted', date_needed date, start_time time, helper_confirmed_at timestamptz,
    helper_dayof_confirmed_at timestamptz, poster_confirmed_at timestamptz, response_deadline timestamptz,
    dayof_confirm_reminder_sent_at timestamptz, dayof_unanswered_poster_alert_sent_at timestamptz, start_reminder_sent_at timestamptz,
    direct_offer_status text, offered_to_helper_id uuid, cancelled_by uuid, parent_job_id uuid, is_group_job boolean default false,
    accepted_at timestamptz, location text, helper_on_the_way_at timestamptz, helper_arrived_at timestamptz);
  create table public.applications (id uuid primary key default gen_random_uuid(), job_id uuid, helper_id uuid, status text, closed_reason text,
    constraint applications_closed_reason_check check (closed_reason is null or closed_reason in ('job_cancelled','party_blocked','offer_expired')));
  grant select, update on public.jobs to authenticated; grant all on public.jobs, public.applications, public.notifications to service_role;
  create table public.banned (user_id uuid);
  create function public.is_caller_banned() returns boolean language sql stable as
    $f$ select exists (select 1 from public.banned where user_id = auth.uid()) $f$;
`;
const EXTRA = `
  create table public.group_job_helpers (id uuid primary key default gen_random_uuid(), job_id uuid, helper_id uuid, status text default 'accepted',
    helper_confirmed_at timestamptz, helper_dayof_confirmed_at timestamptz, helper_on_the_way_at timestamptz, helper_arrived_at timestamptz,
    helper_completed_at timestamptz);
  create table public.job_schedule_change_requests (id uuid primary key default gen_random_uuid(), job_id uuid references public.jobs(id),
    requested_by uuid, responder_id uuid, status text not null default 'pending', expires_at timestamptz not null, decided_at timestamptz);
  create table public.helpr_start_reminder_sends (job_id uuid, user_id uuid, kind text, merged boolean, sent_at timestamptz,
    primary key (job_id, user_id, kind));
  create table public.helpr_travel_estimates (job_id uuid, user_id uuid, minutes integer);
  create table public.cron_defects (fn text, key text, err text);
  create or replace function public.log_cron_defect(p_fn text, p_key text, p_err text, p_ctx jsonb) returns void language sql as
    $f$ insert into public.cron_defects values (p_fn, p_key, p_err) $f$;
  create or replace function public.job_posted_by_seed(p_customer_id uuid) returns boolean language sql as $f$ select false $f$;
  create or replace function public.mask_job_location(p text) returns text language sql as $f$ select 'Lafayette' $f$;
  -- JOB-244's bad row: any UPDATE of a job titled BOOM raises, as one of the dozen jobs triggers might.
  create function public.boom() returns trigger language plpgsql as $f$ begin if new.title = 'BOOM' then raise exception 'boom'; end if; return new; end $f$;
  create trigger trg_boom before update on public.jobs for each row execute function public.boom();
`;

/** A booked job starting `startsIn` from now, hired (accepted_at) `hiredAgo` ago. */
async function job(db, startsIn, hiredAgo, title) {
  const at = `(now() + interval '${startsIn}') at time zone 'America/Chicago'`;
  const id = (await db.query(`insert into public.jobs (title, customer_id, helper_id, status, helper_confirmed_at, accepted_at, date_needed, start_time)
    values ('${title}', '${P}', '${A}', 'accepted', now() - interval '${hiredAgo}', now() - interval '${hiredAgo}', (${at})::date,
      date_trunc('minute', ${at})::time) returning id`)).rows[0].id;
  await db.query(`insert into public.applications (job_id, helper_id, status) values ('${id}', '${A}', 'accepted')`);
  return id;
}
const status = async (db, id) => (await db.query(`select status::text as s, helper_id from public.jobs where id = $1`, [id])).rows[0];
const told = async (db, id, t) => (await db.query(`select message from public.notifications where user_id = $1 and job_id = $2 and title = $3`, [A, id, t])).rows;

async function measure(db) {
  await db.exec(`delete from public.notifications; delete from public.backout_notices; delete from public.applications; delete from public.jobs;`);
  const m = {};
  const hired90 = await job(db, "90 minutes", "1 minute", "Late hire");          // hired 90 min before the start
  const hired2h9 = await job(db, "2 hours 9 minutes", "1 minute", "Close hire"); // the audit's Eli: 2h09m out
  const longAgo = await job(db, "90 minutes", "3 days", "Booked long ago");      // the rule as before: reposted
  const graceOver = await job(db, "60 minutes", "65 minutes", "Grace over");     // hired 2h05m out, 65 min ago
  const withinHour = await job(db, "40 minutes", "10 minutes", "Hired 50 min out");
  await db.query(`select public.sweep_confirm_reminders_and_repost()`);
  m.hired90 = await status(db, hired90);
  m.hired2h9 = await status(db, hired2h9);
  m.longAgo = await status(db, longAgo);
  m.graceOver = await status(db, graceOver);
  m.withinHour = await status(db, withinHour);
  m.hired90Told = await told(db, hired90, "Job reposted");
  m.hired90Reminder = await told(db, hired90, "Confirm you'll be there");
  return m;
}

const db = new PGlite();
await db.exec(WORLD + STEP + NOTICES + REPOST + EXTRA + OLD);
await db.exec(Q408);
await db.exec(RECONCILE);

console.log("── RED: the body before this migration ──────────────────────────────");
const red = await measure(db);
check("RED: a Helpr hired 90 minutes before the start is reposted at once (the bug)", red.hired90.s === "open", JSON.stringify(red.hired90));

for (let i = 1; i <= 3; i++) {
  try { await db.exec(FIX); console.log(`apply #${i}: OK`); } catch (e) { check(`apply #${i}`, false, String(e.message)); }
}
console.log("── GREEN: after the migration ───────────────────────────────────────");
const g = await measure(db);
check("hired 90 minutes before the start: still booked after the sweep", g.hired90.s === "accepted" && g.hired90.helper_id === A, JSON.stringify(g.hired90));
check("hired 90 minutes before the start: no 'Job reposted' notice", g.hired90Told.length === 0, JSON.stringify(g.hired90Told));
check("hired 90 minutes before the start: reminded to confirm, by an hour after the hire", g.hired90Reminder.length === 1, JSON.stringify(g.hired90Reminder));
check("hired 2h09m before the start: still booked (deadline is an hour after the hire, not 9 minutes)", g.hired2h9.s === "accepted", JSON.stringify(g.hired2h9));
check("booked days ago, 90 minutes out, unconfirmed: reposted as before", g.longAgo.s === "open", JSON.stringify(g.longAgo));
check("hired 65 minutes ago, start in 60 minutes: the hour is over, reposted", g.graceOver.s === "open", JSON.stringify(g.graceOver));
check("hired 50 minutes before the start: never reposted by this sweep (deadline is the start)", g.withinHour.s === "accepted", JSON.stringify(g.withinHour));
const grant = (await db.query(`select has_function_privilege('authenticated', 'public.sweep_confirm_reminders_and_repost()', 'execute') as a,
  has_function_privilege('anon', 'public.sweep_confirm_reminders_and_repost()', 'execute') as b`)).rows[0];
check("still not callable by authenticated or anon", !grant.a && !grant.b, JSON.stringify(grant));

// Train audit-highs-1215: JOB-236 (20261215232828, owner Q1 answer A) restated the same function; COMBINED restates it
// once with both changes, applied 3x on top. Owner answer A wins where the two differ: a Helpr hired inside the last
// 2.5 hours is never reposted by this sweep, so "Grace over" (hired 2h05m before the start) now stays booked.
for (let i = 1; i <= 3; i++) {
  try { await db.exec(COMBINED); console.log(`combined apply #${i}: OK`); } catch (e) { check(`combined apply #${i}`, false, String(e.message)); }
}
console.log("── COMBINED: FTU-1728 + JOB-236 ─────────────────────────────────────");
const c = await measure(db);
check("COMBINED: hired 90 minutes before the start: still booked, not told 'Job reposted'", c.hired90.s === "accepted" && c.hired90Told.length === 0, JSON.stringify(c));
check("COMBINED: hired 90 minutes before the start: reminded to confirm once", c.hired90Reminder.length === 1, JSON.stringify(c.hired90Reminder));
check("COMBINED: hired 2h09m before the start: still booked", c.hired2h9.s === "accepted", JSON.stringify(c.hired2h9));
check("COMBINED: booked days ago, 90 minutes out, unconfirmed: reposted as before", c.longAgo.s === "open", JSON.stringify(c.longAgo));
check("COMBINED: hired 2h05m before the start (inside 2.5 h): never reposted (JOB-236 owner answer A)", c.graceOver.s === "accepted", JSON.stringify(c.graceOver));
check("COMBINED: hired 50 minutes before the start: never reposted", c.withinHour.s === "accepted", JSON.stringify(c.withinHour));
const midHire = await (async () => {
  await db.exec(`delete from public.notifications; delete from public.backout_notices; delete from public.applications; delete from public.jobs;`);
  // Hired 2h40m before the start (outside JOB-236's 2.5 h), start now 1h50m away: FTU-1728's hour runs to start-1h40m.
  const id = await job(db, "110 minutes", "50 minutes", "Mid hire");
  await db.query(`select public.sweep_confirm_reminders_and_repost()`);
  return status(db, id);
})();
check("COMBINED: hired 2h40m out, 50 minutes ago: FTU-1728's hour still running, not reposted", midHire.s === "accepted", JSON.stringify(midHire));

console.log(failures() ? `\n${failures()} FAILED` : "\nALL PASS");
process.exit(failures() ? 1 : 0);
