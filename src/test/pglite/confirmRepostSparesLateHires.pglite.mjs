#!/usr/bin/env node
/**
 * PGlite proof for 20261215232828_confirm_repost_spares_late_hires (JOB-236, owner Q1 answer A).
 *
 *   PGLITE_DIR=~/.lh-pglite node src/test/pglite/confirmRepostSparesLateHires.pglite.mjs
 *
 * World: confirmRemindersSayTheDeadline.pglite.mjs's (the same migrations, verbatim, and stubs), ending on the body
 * a replay ends on before this fix (20261205180016). Each case runs on that body first (RED: the late hire is
 * reposted) and again after this migration is applied 3x (GREEN).
 */
import { PGlite, readMigration, newestFunctionSql, checker, USERS } from "./seriesWorld.mjs";

const THIS = "20261215232828_confirm_repost_spares_late_hires.sql";
const FIX = readMigration(THIS);
const COMBINED = readMigration("20261216002531_confirm_repost_late_hires_combined.sql");
const PRIOR = ["20261203192005_confirm_reminders_say_the_deadline.sql", "20261205180016_confirm_repost_keeps_no_strike_line.sql",
  "20261205202617_dayof_confirm_skips_a_fresh_ask.sql"].map(readMigration).join("\n\n");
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
    location text, helper_on_the_way_at timestamptz, helper_arrived_at timestamptz);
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

/** A booked job starting `startsIn` from now (Louisiana wall clock), accepted `hiredAgo` ago. */
async function job(db, startsIn, { hiredAgo = "3 days", title = "Mow", noTime = false, extra = "" } = {}) {
  const at = `(now() + interval '${startsIn}') at time zone 'America/Chicago'`;
  const id = (await db.query(`insert into public.jobs (title, customer_id, helper_id, status, helper_confirmed_at, date_needed, start_time)
    values ('${title}', '${P}', '${A}', 'accepted', ${hiredAgo === null ? "null" : `now() - interval '${hiredAgo}'`}, (${at})::date,
      ${noTime ? "null" : `date_trunc('minute', ${at})::time`}) returning id`)).rows[0].id;
  await db.query(`insert into public.applications (job_id, helper_id, status) values ('${id}', '${A}', 'accepted')`);
  if (extra) await db.query(extra.replaceAll("$ID", id));
  return id;
}
const rows = async (db, uid, id) =>
  (await db.query(`select title, message from public.notifications where user_id = $1 and job_id = $2 order by id`, [uid, id])).rows;
const reset = (db) => db.exec(`delete from public.notifications; delete from public.backout_notices; delete from public.applications;
  delete from public.job_schedule_change_requests; delete from public.helpr_start_reminder_sends; delete from public.cron_defects;
  delete from public.helpr_travel_estimates; delete from public.jobs;`);
const sweepConfirm = async (db) => {
  try { return { ok: true, r: (await db.query(`select public.sweep_confirm_reminders_and_repost() as r`)).rows[0].r }; }
  catch (e) { return { ok: false, err: String(e.message) }; }
};

const state = async (db, id) => (await db.query(`select status, helper_id from public.jobs where id = $1`, [id])).rows[0];

async function measure(db) {
  const m = {};
  // Hired 50 minutes ago, starting in 90 minutes: inside the 2 h repost line, hired inside the last 2.5 h.
  await reset(db);
  const late = await job(db, "90 minutes", { hiredAgo: "50 minutes" });
  m.lateSweep = await sweepConfirm(db);
  m.late = await state(db, late);
  m.lateAsk = (await rows(db, A, late)).filter((r) => r.title === "Confirm you'll be there");
  // A second tick 5 minutes later sends no second ask inside 30 minutes.
  await sweepConfirm(db);
  m.lateAskAgain = (await rows(db, A, late)).filter((r) => r.title === "Confirm you'll be there");
  // A Helpr hired 3 days ago who ignored the window is still reposted (owner answer 1 to the original rule).
  await reset(db);
  const ignored = await job(db, "90 minutes", { hiredAgo: "3 days" });
  await sweepConfirm(db);
  m.ignored = await state(db, ignored);
  // A move accepted 20 minutes ago to 100 minutes out, never confirmed: not reposted.
  await reset(db);
  const moved = await job(db, "100 minutes", { hiredAgo: "3 days",
    extra: `insert into public.job_schedule_change_requests (job_id, status, expires_at, decided_at) values ('$ID', 'accepted', now() + interval '1 day', now() - interval '20 minutes')` });
  await sweepConfirm(db);
  m.moved = await state(db, moved);
  return m;
}

const db = new PGlite();
await db.exec(WORLD + STEP + NOTICES + REPOST + EXTRA + OLD + PRIOR);
const before = await measure(db);
check("RED: a Helpr hired 50 minutes ago, 90 minutes before the start, is reposted today", before.late.status === "open", JSON.stringify(before.late));
check("RED: an accepted move to 100 minutes out is reposted today", before.moved.status === "open", JSON.stringify(before.moved));
for (let i = 1; i <= 3; i++) await db.exec(FIX);
check("applies 3x (replay-safe)", true);
const after = await measure(db);
check("late hire: still booked", after.late.status === "accepted" && after.late.helper_id === A, JSON.stringify(after.late));
check("late hire: asked to confirm, with no repost threat", after.lateAsk.length === 1 && !/reposted/.test(after.lateAsk[0].message), JSON.stringify(after.lateAsk));
check("late hire: one ask per 30 minutes", after.lateAskAgain.length === 1, String(after.lateAskAgain.length));
check("a Helpr who ignored the window is still reposted", after.ignored.status === "open", JSON.stringify(after.ignored));
check("a move accepted inside 2.5 h: not reposted", after.moved.status === "accepted", JSON.stringify(after.moved));
// Train audit-highs-1215: FTU-1728 (20261215233146) restated the same function; COMBINED restates it once with both
// changes. Every JOB-236 case above holds on the combined body too (applied 3x on top).
await db.exec(`alter table public.jobs add column if not exists accepted_at timestamptz`);
await db.exec(readMigration("20261215233146_confirm_repost_late_hire_grace.sql"));
// RED for the train: replayed in timestamp order, FTU-1728's later file drops JOB-236's change (a move accepted inside
// 2.5 h is reposted again). COMBINED is what puts it back.
const lost = await measure(db);
check("RED (train order, before COMBINED): FTU-1728's restatement reposts the accepted move again", lost.moved.status === "open", JSON.stringify(lost.moved));
for (let i = 1; i <= 3; i++) await db.exec(COMBINED);
const comb = await measure(db);
check("COMBINED: late hire still booked", comb.late.status === "accepted" && comb.late.helper_id === A, JSON.stringify(comb.late));
check("COMBINED: late hire asked to confirm, with no repost threat", comb.lateAsk.length === 1 && !/reposted/.test(comb.lateAsk[0].message), JSON.stringify(comb.lateAsk));
check("COMBINED: late hire one ask per 30 minutes", comb.lateAskAgain.length === 1, String(comb.lateAskAgain.length));
check("COMBINED: a Helpr who ignored the window is still reposted", comb.ignored.status === "open", JSON.stringify(comb.ignored));
check("COMBINED: a move accepted inside 2.5 h: not reposted", comb.moved.status === "accepted", JSON.stringify(comb.moved));
if (failures()) process.exit(1);
console.log("confirmRepostSparesLateHires: all checks passed");
