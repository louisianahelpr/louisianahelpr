#!/usr/bin/env node
/**
 * PGlite proof for 20261203192005_confirm_reminders_say_the_deadline and 20261205202617_dayof_confirm_skips_a_fresh_ask
 * (fix queue 1203 Q4-08).
 *
 *   PGLITE_DIR=~/.lh-pglite node src/test/pglite/confirmRemindersSayTheDeadline.pglite.mjs
 *
 * The world runs 20261008205118 (backout notices) + 20261008205730 (the repost sweep and nudge) verbatim, then the
 * EFFECTIVE definitions before this migration of sweep_dayof_confirm_reminders, expire_unanswered_schedule_changes,
 * sweep_helpr_start_reminders, continue_day_label and member_display_name (newestFunctionSql). Stubs (not under
 * test): log_cron_defect, job_posted_by_seed, mask_job_location.
 *
 * Every check is run on the OLD functions first (RED) and again after the migration is applied 3x (GREEN).
 */
import { PGlite, readMigration, newestFunctionSql, checker, USERS } from "./seriesWorld.mjs";

const THIS = "20261203192005_confirm_reminders_say_the_deadline.sql";
const BEFORE = THIS.slice(0, 14);
const FIX = readMigration(THIS);
// 20261205180016 restates sweep_confirm_reminders_and_repost over train's newer 20261203210000 (Q5-154): the Q4-08 body
// plus Q5-154's "This isn't a strike.". Applied right after FIX, so the GREEN half reads the body a replay ends on.
const RECONCILE = readMigration("20261205180016_confirm_repost_keeps_no_strike_line.sql");
// 20261205202617 (JOB-617 review): the day-before sweep skips the Helpr's ask when a confirm ask reached them in the
// last 3 hours. Applied last, as a replay does.
const LATEST = readMigration("20261205202617_dayof_confirm_skips_a_fresh_ask.sql");
const NOTICES = readMigration("20261008205118_backout_notices.sql");
const REPOST = readMigration("20261008205730_confirm_reminders_nudge_and_repost.sql");
const STEP = readMigration("20261008203441_arrival_gps_or_poster_and_step_order.sql").split("-- ── 1. ON MY WAY")[0];
const OLD = ["member_display_name", "continue_day_label", "sweep_dayof_confirm_reminders", "expire_unanswered_schedule_changes", "sweep_helpr_start_reminders"]
  .map((n) => newestFunctionSql(n, BEFORE).sql).join("\n\n");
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
const sweepDayof = (db) => db.query(`select public.sweep_dayof_confirm_reminders()`);
const nudgeAs = async (db, uid, id) => {
  await db.exec(`set request.jwt.claim.sub = '${uid}'`);
  const r = (await db.query(`select public.nudge_confirm('${id}') as r`)).rows[0].r;
  await db.exec(`reset request.jwt.claim.sub`);
  return r;
};

/** Every behaviour the migration changes, measured on whatever functions are installed. */
async function measure(db) {
  const m = {};
  // JOB-241: hired 10 minutes ago, 20 hours before the start; and an offer not accepted yet.
  await reset(db);
  const late = await job(db, "20 hours", { hiredAgo: "10 minutes" });
  const offer = await job(db, "20 hours", { hiredAgo: null, title: "Offer" });
  await sweepDayof(db);
  m.lateHire = (await rows(db, A, late)).filter((r) => r.title === "Still on for tomorrow?");
  m.offer = (await rows(db, A, offer)).filter((r) => r.title === "Still on for tomorrow?");
  m.posterDayBefore = (await rows(db, P, late)).filter((r) => r.title === "Still on for tomorrow?");

  // JOB-241 + JOB-613: T-10h, hired 2 hours ago, Helpr still owes the confirm.
  await reset(db);
  const t10 = await job(db, "10 hours", { hiredAgo: "2 hours" });
  await sweepDayof(db);
  m.t12 = (await rows(db, P, t10)).filter((r) => r.title === "Your Helpr hasn't confirmed yet");
  m.t12By = (await db.query(`select to_char(date_needed + start_time - interval '2 hours', 'FMDy FMHH12:MI AM') as b from public.jobs where id = $1`, [t10])).rows[0].b;

  // JOB-616: a job with no start time, tomorrow. Its 12-hour lead starts at noon today (Louisiana).
  await reset(db);
  const hour = Number((await db.query(`select extract(hour from now() at time zone 'America/Chicago') as h`)).rows[0].h);
  const flex = await job(db, "24 hours", { noTime: true, hiredAgo: "3 days", extra: `update public.jobs set date_needed = ((now() at time zone 'America/Chicago')::date + 1) where id = '$ID'` });
  await sweepDayof(db);
  m.flexHour = hour;
  m.flex = (await rows(db, P, flex)).filter((r) => r.title === "Your Helpr hasn't confirmed yet");

  // JOB-617: a booking 23h50m out, the day-before ask not sent yet.
  await reset(db);
  const fresh = await job(db, "23 hours 50 minutes");
  const r617 = await sweepConfirm(db);
  m.terseFirst = (await rows(db, A, fresh)).map((r) => r.title);
  await sweepDayof(db);
  await sweepConfirm(db);
  m.after617 = (await rows(db, A, fresh)).map((r) => r.title);
  m.r617 = r617;
  // JOB-617 (review): a Helpr hired 3 minutes ago, 20 hours out. One repost-sweep run (3-59/5) then one day-before
  // run (4,19,34,49): the same ask must reach them once, not twice minutes apart.
  {
    const lateId = await job(db, "20 hours", { hiredAgo: "3 minutes", title: "Late" });
    await sweepConfirm(db);
    await sweepDayof(db);
    m.lateAsks = (await rows(db, A, lateId)).map((r) => r.title).filter((t) => t === "Confirm you'll be there" || t === "Still on for tomorrow?");
    m.lateStamped = (await db.query(`select dayof_confirm_reminder_sent_at is not null as s from public.jobs where id = $1`, [lateId])).rows[0].s;
    m.latePoster = (await rows(db, P, lateId)).filter((r) => r.title === "Still on for tomorrow?").length;
  }
  // JOB-612 (2): the 3-hourly reminder once the day-before ask is old.
  await db.query(`update public.notifications set created_at = now() - interval '4 hours' where job_id = $1`, [fresh]);
  await sweepConfirm(db);
  m.confirmReminder = (await rows(db, A, fresh)).filter((r) => r.title === "Confirm you'll be there");

  // JOB-244 + JOB-239 + JOB-612 (5): a bad row beside a good one, both due for the repost.
  await reset(db);
  await job(db, "90 minutes", { title: "BOOM" });
  const good = await job(db, "100 minutes", { title: "Rake" });
  m.repostRun = await sweepConfirm(db);
  m.goodStatus = (await db.query(`select status::text as s from public.jobs where id = $1`, [good])).rows[0].s;
  m.defects = (await db.query(`select count(*)::int as n from public.cron_defects where fn = 'sweep_confirm_reminders_and_repost'`)).rows[0].n;
  m.posterAtRepost = (await rows(db, P, good)).filter((r) => r.title === "Your Helpr didn't confirm");
  m.helprReposted = (await rows(db, A, good)).filter((r) => r.title === "Job reposted");
  m.bannerPushed = (await db.query(`select last_push_at is not null as p from public.backout_notices where job_id = $1 and user_id = $2`, [good, P])).rows[0]?.p ?? null;

  // JOB-240: a pending date/time request on a job that is then cancelled; and the expiry sweep on such a job.
  await reset(db);
  const asked = await job(db, "3 days");
  await db.query(`insert into public.job_schedule_change_requests (job_id, requested_by, responder_id, expires_at) values ($1, $2, $3, now() + interval '3 days')`, [asked, A, P]);
  await db.query(`update public.jobs set status = 'cancelled' where id = $1`, [asked]);
  m.pendingAfterCancel = (await db.query(`select status from public.job_schedule_change_requests where job_id = $1`, [asked])).rows[0].status;
  await db.query(`update public.job_schedule_change_requests set status = 'pending', expires_at = now() - interval '1 minute' where job_id = $1`, [asked]);
  await db.query(`select public.expire_unanswered_schedule_changes()`);
  m.staleNotice = (await rows(db, A, asked)).filter((r) => r.title === "Your new time wasn't answered");
  const booked = await job(db, "3 days", { title: "Booked" });
  await db.query(`insert into public.job_schedule_change_requests (job_id, requested_by, responder_id, expires_at) values ($1, $2, $3, now() - interval '1 minute')`, [booked, P, A]);
  await db.query(`select public.expire_unanswered_schedule_changes()`);
  m.bookedNotice = (await rows(db, P, booked)).filter((r) => r.title === "Your new time wasn't answered");
  // JOB-240 (review): the request lapses at the start, and auto_start_due_jobs (:00/:15/...) has usually moved the
  // booked job to in_progress before the sweep (:06/:16/...) runs. The asker must still hear it stayed put.
  const started = await job(db, "3 days", { title: "Started", extra: `update public.jobs set status = 'in_progress' where id = '$ID'` });
  await db.query(`insert into public.job_schedule_change_requests (job_id, requested_by, responder_id, expires_at) values ($1, $2, $3, now() - interval '1 minute')`, [started, P, A]);
  await db.query(`select public.expire_unanswered_schedule_changes()`);
  m.startedNotice = (await rows(db, P, started)).filter((r) => r.title === "Your new time wasn't answered");
  // A reposted job (open again, no Helpr): the Helpr who asked already got "Job reposted"; no second notice.
  const reposted = await job(db, "3 days", { title: "Reposted" });
  await db.query(`insert into public.job_schedule_change_requests (job_id, requested_by, responder_id, expires_at) values ($1, $2, $3, now() + interval '3 days')`, [reposted, A, P]);
  await db.query(`update public.jobs set status = 'open', helper_id = null where id = $1`, [reposted]);
  await db.query(`update public.job_schedule_change_requests set status = 'pending', expires_at = now() - interval '1 minute' where job_id = $1`, [reposted]);
  await db.query(`select public.expire_unanswered_schedule_changes()`);
  m.repostedNotice = (await rows(db, A, reposted)).filter((r) => r.title === "Your new time wasn't answered");

  // JOB-612 (3) + JOB-614: the nudge, each way.
  await reset(db);
  const n = await job(db, "20 hours");
  await nudgeAs(db, P, n);
  await nudgeAs(db, A, n);
  m.nudgeHelpr = (await rows(db, A, n)).filter((r) => r.title === "Please confirm");
  m.nudgePoster = (await rows(db, P, n)).filter((r) => r.title === "Please confirm");
  // Q4-08 review: a booked job with no date_needed has no deadline; the nudge must still go out.
  await reset(db);
  const undated = await job(db, "20 hours", { extra: `update public.jobs set date_needed = null where id = '$ID'` });
  try { m.undatedResult = await nudgeAs(db, P, undated); } catch (e) { m.undatedResult = `error: ${e.message}`; await db.exec(`reset request.jwt.claim.sub`); }
  m.nudgeUndated = (await rows(db, A, undated)).filter((r) => r.title === "Please confirm");

  // JOB-612 (4)(7): morning-of and head-out, at a set clock (p_now).
  await reset(db);
  const day = await job(db, "3 days", { extra: `update public.jobs set start_time = '11:00' where id = '$ID'` });
  await db.query(`select public.sweep_helpr_start_reminders(((select date_needed from public.jobs where id = $1) + time '08:05') at time zone 'America/Chicago')`, [day]);
  // A 45-minute drive: a head-out of its own (a 30-35 minute one is carried by Starting soon).
  await db.query(`insert into public.helpr_travel_estimates values ($1, $2, 45)`, [day, A]);
  await db.query(`select public.sweep_helpr_start_reminders(((select date_needed from public.jobs where id = $1) + time '10:20') at time zone 'America/Chicago')`, [day]);
  m.morning = (await rows(db, A, day)).filter((r) => r.title === "You have a job today");
  m.headOut = (await rows(db, A, day)).filter((r) => r.title === "Time to head out");
  return m;
}

const db = new PGlite();
await db.exec(WORLD + STEP + NOTICES + REPOST + EXTRA + OLD);

console.log("── RED: the functions before this migration ─────────────────────────");
const before = await measure(db);
check("R JOB-241 a Helpr hired 20h out gets no 'Still on for tomorrow?'", before.lateHire.length === 0, JSON.stringify(before.lateHire));
check("R JOB-241 the T-12h alert never reaches that poster", before.t12.length === 0, JSON.stringify(before.t12));
check("R JOB-617 the terse 'Confirm you'll be there' goes out first", before.terseFirst[0] === "Confirm you'll be there", JSON.stringify(before.terseFirst));
check("R JOB-244 one bad row fails the whole run and the good job is not reposted", !before.repostRun.ok && before.goodStatus === "accepted", JSON.stringify(before.repostRun));
check("R JOB-240 a cancelled job keeps its pending date request", before.pendingAfterCancel === "pending");
check("R JOB-240 the expiry sweep tells the asker 'the job stays at its original time' on a cancelled job", before.staleNotice.length === 1);
check("R JOB-612 the nudge to the Helpr gives no clock time", before.nudgeHelpr.length === 1 && !/Confirm by/.test(before.nudgeHelpr[0].message), JSON.stringify(before.nudgeHelpr));
check("R JOB-614 the nudge to the poster has no next step", before.nudgePoster.length === 1 && !/Next:/.test(before.nudgePoster[0].message), JSON.stringify(before.nudgePoster));
check("R JOB-612 'You have a job today' gives no deadline", before.morning.length === 1 && !/ by 9:00 AM/.test(before.morning[0].message), JSON.stringify(before.morning));
check("R JOB-612 'Time to head out' names a button that doesn't exist ('On my way')", before.headOut.length === 1 && /tap On my way/.test(before.headOut[0].message), JSON.stringify(before.headOut));

for (let i = 1; i <= 3; i++) {
  try { await db.exec(FIX); await db.exec(RECONCILE); await db.exec(LATEST); console.log(`apply #${i}: OK`); } catch (e) { check(`apply #${i}`, false, String(e.message)); }
}

console.log("── GREEN: after the migration ───────────────────────────────────────");
const after = await measure(db);
check("A JOB-241 + JOB-612 (1) the late hire gets 'Still on for tomorrow?' naming the deadline and the repost",
  after.lateHire.length === 1 && / by \w{3} \d{1,2}:\d{2} [AP]M, or the job is reposted to other Helprs\.$/.test(after.lateHire[0].message), JSON.stringify(after.lateHire));
check("A JOB-241 an offer the Helpr has not accepted gets no 'Still on for tomorrow?'", after.offer.length === 0, JSON.stringify(after.offer));
check("A JOB-613 the poster's day-before ask names the Helpr", after.posterDayBefore.length === 1 && /so Lexi knows it's a go\./.test(after.posterDayBefore[0].message), JSON.stringify(after.posterDayBefore));
check("A JOB-241 + JOB-613 the T-12h alert reaches the poster, names Lexi and the deadline, says we repost, no 'backup'",
  after.t12.length === 1 && after.t12[0].message.includes(`If Lexi doesn't confirm by ${after.t12By}, we'll repost your job so other Helprs can apply. No need to cancel.`)
    && !/backup/.test(after.t12[0].message), JSON.stringify(after.t12));
if (after.flexHour >= 12) {
  check("A JOB-616 a no-start job's poster is warned from noon the day before, 'tomorrow (any time)', deadline 10:00 PM",
    after.flex.length === 1 && /is tomorrow \(any time\)/.test(after.flex[0].message) && /by \w{3} 10:00 PM/.test(after.flex[0].message), JSON.stringify(after.flex));
  check("R JOB-616 (old anchor 9:00 AM) the warning waited until 9 PM", after.flexHour >= 21 || before.flex.length === 0, JSON.stringify(before.flex));
} else {
  check("A JOB-616 before noon (Louisiana) a no-start job tomorrow is not yet inside its 12-hour lead", after.flex.length === 0, `hour ${after.flexHour}`);
}
check("A JOB-617 nothing from the repost sweep before 'Still on for tomorrow?', then exactly that one",
  after.terseFirst.length === 0 && after.after617.length === 1 && after.after617[0] === "Still on for tomorrow?", JSON.stringify({ t: after.terseFirst, a: after.after617 }));
check("A JOB-617 (review) a Helpr hired 20h out gets the confirm ask once across both sweeps, the job is stamped, the poster still asked",
  after.lateAsks.length === 1 && after.lateStamped === true && after.latePoster === 1, JSON.stringify({ a: after.lateAsks, s: after.lateStamped, p: after.latePoster }));
check("A JOB-612 (2) the 3-hourly reminder names the real button and the deadline",
  after.confirmReminder.length === 1 && /^Open "Mow" and tap Confirm by \w{3} \d{1,2}:\d{2} [AP]M, or the job is reposted to other Helprs\.$/.test(after.confirmReminder[0].message), JSON.stringify(after.confirmReminder));
check("A JOB-244 the bad row is logged and the good job is still reposted", after.repostRun.ok && after.goodStatus === "open" && after.defects === 1, JSON.stringify({ r: after.repostRun, d: after.defects }));
check("A JOB-239 the poster gets a bell row at the repost, with the held-payment line",
  after.posterAtRepost.length === 1 && /Your payment stays held for whoever you hire next\. If nobody is hired before the start, it comes back to you\./.test(after.posterAtRepost[0].message), JSON.stringify(after.posterAtRepost));
check("A JOB-239 the banner is marked pushed, so the 30-minute reminder doesn't double it", after.bannerPushed === true);
check("A JOB-612 (5) 'Job reposted' names the time and says it isn't a strike (Q5-154 words, 20261205180016)",
  after.helprReposted.length === 1 && /by \w{3} \d{1,2}:\d{2} [AP]M, so it was reposted to other Helprs\. Don't go\. This isn't a strike\.$/.test(after.helprReposted[0].message), JSON.stringify(after.helprReposted));
check("A JOB-240 cancelling the job closes its pending date request", after.pendingAfterCancel === "expired");
check("A JOB-240 no 'stays at its original time' notice on a cancelled job", after.staleNotice.length === 0, JSON.stringify(after.staleNotice));
check("A JOB-240 a job still booked still tells the asker", after.bookedNotice.length === 1);
check("A JOB-240 (review) an auto-started (in_progress) job whose request lapsed still tells the asker", after.startedNotice.length === 1, JSON.stringify(after.startedNotice));
check("A JOB-240 no 'stays at its original time' notice on a reposted job", after.repostedNotice.length === 0, JSON.stringify(after.repostedNotice));
check("A JOB-612 (3) the nudge to the Helpr names the deadline", after.nudgeHelpr.length === 1 && /Confirm by \w{3} \d{1,2}:\d{2} [AP]M, or the job is reposted/.test(after.nudgeHelpr[0].message), JSON.stringify(after.nudgeHelpr));
check("A JOB-614 the nudge to the poster says the next step", after.nudgePoster.length === 1 && /Next: tap Confirm so Lexi knows to come\.$/.test(after.nudgePoster[0].message), JSON.stringify(after.nudgePoster));
check("A Q4-08 review: a job with no date still gets the nudge, with the rule in words",
  after.undatedResult === "sent" && after.nudgeUndated.length === 1 && /^Sam asked you to confirm you'll be at "Mow"\. If you don't confirm 2 hours before the start, it's reposted to other Helprs\.$/.test(after.nudgeUndated[0].message), JSON.stringify({ r: after.undatedResult, n: after.nudgeUndated }));
check("A JOB-612 (4) 'You have a job today' names the 9:00 AM deadline", after.morning.length === 1 && / by 9:00 AM, or the job is reposted/.test(after.morning[0].message), JSON.stringify(after.morning));
check("A JOB-612 (7) 'Time to head out' names I'm on my way", after.headOut.length === 1 && /tap I'm on my way\.$/.test(after.headOut[0].message), JSON.stringify(after.headOut));

// Q4-08 review (JOB-612/613/614/616, JOB-239): every notice these functions now write reads in Spanish
// (noticeEs.ts's shapes), checked on the rows the migration actually wrote, not on hand-typed copies.
const es = await import(new URL("../../../supabase/functions/_shared/noticeEs.ts", import.meta.url).href).catch(() => null);
if (es) {
  const written = ["lateHire", "posterDayBefore", "t12", "flex", "confirmReminder", "posterAtRepost", "helprReposted", "nudgeHelpr", "nudgePoster", "nudgeUndated", "morning", "headOut"]
    .flatMap((k) => after[k] ?? []);
  const english = written.flatMap((r) => [r.title, r.message]).filter((t) => es.noticeInSpanish(t) === t);
  check(`A Q4-08 review: all ${written.length} notices written (titles and messages) have a Spanish shape`, written.length >= 10 && english.length === 0, JSON.stringify(english));
} else {
  console.log("SKIP  the Spanish-shape check needs a Node that loads .ts (22.18+ or 24); the vitest guard noticesInSpanish covers the shapes");
}

await db.close();
console.log(failures() ? `\n${failures()} FAILED` : "\nALL PASS");
process.exit(failures() ? 1 : 0);
