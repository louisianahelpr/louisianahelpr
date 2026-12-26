#!/usr/bin/env node
/**
 * PGlite proof for 20261226064431_backout_reopens_the_applicants (jobs audit 12-25: JOBS-12, 13, 02, 04, 14).
 *
 *   PGLITE_DIR=~/.lh-pglite node src/test/pglite/backoutReopensApplicants.pglite.mjs [--old]
 *
 * The real functions, read from the newest migrations: accept_application, complete_job_accept, apply_to_job,
 * helper_cancel_booking, helper_abort_job, report_helper_no_show, sweep_confirm_reminders_and_repost, decline_job_offer,
 * notify_on_application, record_backout_notice, clear_job_date_window, enforce_job_expiry_floor,
 * enforce_application_party_columns, enforce_application_job_state, jobs_open_edit_tells_applicants and
 * confirm_job_continue_day, accept_application_at_suggested_time, expire_unanswered_offers and rpc_poster_withdraw_offer,
 * with their triggers and the three that refuse a day or a Helpr being moved (enforce_poster_jobs_money_lock,
 * enforce_helper_jobs_column_whitelist, refuse_short_notice_job_move). Stubbed: the strike ladder, the email post (recorded in public.sent),
 * early access, seed rules and are_users_blocked's caller test.
 *
 * --old leaves the migration out: the JOBS-12 checks FAIL (application_not_pending, Already applied), which is the bug.
 */
import { PGlite, newestFunctionSql, readMigration, as, checker, USERS } from "./seriesWorld.mjs";

const VERSION = "20261226064431";
const MIG = readMigration(`${VERSION}_backout_reopens_the_applicants.sql`);
const OLD = process.argv.includes("--old");
const { P, A, B, C, X } = USERS;
const { check, failures } = checker();
const fns = [
  "is_server_context", "job_payment_is_listed", "job_payment_is_funded", "job_offer_cutoff", "job_expires_at_for_schedule",
  "is_late_cancellation", "continue_day_label", "member_display_name", "pick_new_date_by_words",
  "enforce_application_party_columns", "enforce_application_job_state", "notify_on_application", "backout_notice_text",
  "record_backout_notice", "clear_job_date_window", "enforce_job_expiry_floor", "jobs_open_edit_tells_applicants",
  "accept_application", "complete_job_accept", "apply_to_job", "decline_job_offer", "helper_cancel_booking",
  "helper_abort_job", "report_helper_no_show", "confirm_job_continue_day",
  "accept_application_at_suggested_time", "expire_unanswered_offers", "rpc_poster_withdraw_offer",
  "enforce_poster_jobs_money_lock", "enforce_helper_jobs_column_whitelist", "refuse_short_notice_job_move",
  "applications_hire_agrees_to_suggestion",
];

const WORLD = `
  create role anon; create role authenticated; create role service_role bypassrls;
  create schema auth; create schema net; create schema vault;
  create table auth.users (id uuid primary key);
  insert into auth.users values ('${P}'), ('${A}'), ('${B}'), ('${C}'), ('${X}');
  create function auth.uid() returns uuid language sql stable as $f$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $f$;
  create function auth.role() returns text language sql stable as $f$ select nullif(current_setting('request.jwt.claim.role', true), '') $f$;
  grant usage on schema auth, public to authenticated, anon, service_role;
  create view vault.decrypted_secrets as select 'supabase_url'::text name, 'x'::text decrypted_secret;
  create function net.http_post(url text, headers jsonb, body jsonb) returns bigint language sql as $f$ select 1::bigint $f$;
  create type public.job_status as enum ('open','accepted','in_progress','completed','cancelled','revision_requested','disputed','pending_approval');
  create type public.application_status as enum ('pending','accepted','rejected');
  create table public.profiles (user_id uuid primary key, full_name text, is_seed boolean default false, ban_status text default 'active', auto_suspended_until timestamptz, email text);
  insert into public.profiles (user_id, full_name) values ('${P}','Sam Smith'),('${A}','Eli Adams'),('${B}','Bea Brown'),('${C}','Cal Cole'),('${X}','Xavier Roe');
  create table public.notification_preferences (user_id uuid primary key, email_job_updates boolean, email_job_applications boolean);
  create table public.notifications (id serial primary key, user_id uuid, title text, message text, type text, link text, job_id uuid, created_at timestamptz default now());
  create table public.sent (user_id uuid, title text, message text);
  create table public.user_blocks (blocker_id uuid, blocked_id uuid);
  create table public.user_violations (id serial primary key, user_id uuid, job_id uuid, violation_type text, reported_by uuid);
  create table public.group_job_helpers (id uuid default gen_random_uuid(), job_id uuid, helper_id uuid, helper_completed_at timestamptz, helper_confirmed_at timestamptz, helper_on_the_way_at timestamptz, helper_arrived_at timestamptz, response_deadline timestamptz);
  create table public.series_visit_holds (parent_job_id uuid, helper_id uuid, visit_date date);
  create table public.series_date_offers (parent_job_id uuid, helper_id uuid);
  create table public.job_quote_requests (id uuid, job_id uuid);
  create table public.ban_settlement_queue (user_id uuid, review_state text);
  create table public.backout_notices (id uuid default gen_random_uuid(), job_id uuid, user_id uuid, actor_name text, backout_kind text);
  create table public.job_continue_days (id uuid primary key default gen_random_uuid(), job_id uuid, new_date date, new_start_time time, status text, helper_confirmed_at timestamptz);
  create table public.job_continue_events (job_id uuid, continue_id uuid, actor_id uuid, action text);
  create table public.jobs (id uuid primary key default gen_random_uuid(), title text default 'Rake the yard', description text, category text default 'yard',
    customer_id uuid, helper_id uuid, status public.job_status not null default 'open', payment_status text default 'escrow', budget numeric default 80,
    date_needed date, start_time time, date_window_end date, expires_at timestamptz, created_at timestamptz default now() - interval '2 days',
    helper_confirmed_at timestamptz, helper_dayof_confirmed_at timestamptz, helper_on_the_way_at timestamptz, helper_arrived_at timestamptz,
    helper_completed_at timestamptz, poster_confirmed_arrival_at timestamptz, helper_arrival_verified_at timestamptz, helper_arrival_near_miss_at timestamptz,
    response_deadline timestamptz, dayof_confirm_reminder_sent_at timestamptz, dayof_unanswered_poster_alert_sent_at timestamptz, start_reminder_sent_at timestamptz,
    no_show_reported_at timestamptz, revision_requested_at timestamptz, revision_note text, revision_deadline timestamptz, dispute_status text,
    proof_before_urls text[], proof_after_urls text[], direct_offer_status text, direct_offer_expires_at timestamptz, offered_to_helper_id uuid,
    cancelled_by uuid, parent_job_id uuid, is_group_job boolean default false, helpers_needed int, is_recurring boolean default false, recurrence_days smallint[],
    series_split_ok boolean default false, is_seed boolean default false, location text default 'Houma, LA', is_flexible_schedule boolean, estimated_hours numeric,
    materials_note text, special_requirements text, require_photo_proof boolean, requires_w9 boolean, credential_tier int default 0, photos text[], scope_video_url text, last_edit_notice_at timestamptz,
    poster_confirmed_at timestamptz, poster_completed_at timestamptz, stripe_session_id text, pricing_mode text not null default 'set_price', instant_decline_until timestamptz,
    constraint jobs_date_window_end_in_a_week check (date_window_end is null or (date_needed is not null and date_window_end > date_needed and date_window_end <= date_needed + 6)));
  create table public.job_card_holds (job_id uuid primary key, state text, updated_at timestamptz default now());
  create table public.job_accept_pending (job_id uuid primary key, helper_id uuid);
  create table public.error_logs (severity text, message text, tags jsonb, context jsonb);
  create table public.applications (id uuid primary key default gen_random_uuid(), job_id uuid, helper_id uuid, message text, attachment_urls text[], offer_message text,
    status public.application_status not null default 'pending', suggested_date date, suggested_start_time time, closed_reason text, decline_reason text, created_at timestamptz default now(), updated_at timestamptz default now(),
    unique (job_id, helper_id),
    constraint applications_closed_reason_check check (closed_reason is null or closed_reason in ('job_cancelled','party_blocked','offer_expired','not_confirmed','no_show','helper_cancelled','offer_withdrawn')));
  alter table public.applications enable row level security;
  create policy own_delete on public.applications for delete to authenticated using (helper_id = auth.uid() and status = 'pending');
  create policy own_read on public.applications for select to authenticated using (helper_id = auth.uid());
  grant select, update, delete on public.applications to authenticated; grant select, update on public.jobs to authenticated;
  create function public.are_users_blocked(a uuid, b uuid) returns boolean language sql stable as
    $f$ select exists (select 1 from public.user_blocks where (blocker_id=a and blocked_id=b) or (blocker_id=b and blocked_id=a)) $f$;
  create function public.is_caller_banned() returns boolean language sql stable as $f$ select false $f$;
  create function public.member_under_18(uuid) returns boolean language sql stable as $f$ select false $f$;
  create function public.application_cap(text) returns integer language sql stable as $f$ select null::integer $f$;
  create function public.crew_spots_open(uuid) returns integer language sql stable as $f$ select 0 $f$;
  create function public.job_category_group(text) returns text language sql stable as $f$ select $1 $f$;
  create function public.get_job_customer_id(uuid) returns uuid language sql stable as $f$ select customer_id from public.jobs where id=$1 $f$;
  create function public.early_access_cutoff() returns timestamptz language sql stable as $f$ select now() $f$;
  create function public.seed_hidden_for(uuid) returns boolean language sql stable as $f$ select false $f$;
  create function public.application_email_should_wait(uuid) returns boolean language sql stable as $f$ select true $f$;
  create function public.series_release_dates(uuid, uuid, date[], text, text, uuid) returns date[] language sql as $f$ select array[]::date[] $f$;
  create function public.crew_backout_closes_at(date, time) returns timestamptz language sql stable as $f$ select now() $f$;
  create function public.rpc_open_dispute(uuid, text, text[]) returns uuid language sql as $f$ select gen_random_uuid() $f$;
  create function public.apply_job_denial_consequence(uuid, uuid, text) returns jsonb language sql as $f$ select '{"action":"warning"}'::jsonb $f$;
  create function public.apply_consequence_ladder(p_user uuid, p_violation_type text, p_description text, p_job_id uuid, p_prior_count int, p_rungs text[], p_effects text[],
    p_copy jsonb, p_permanent_requires_review boolean, p_suspension_days int, p_clamp_to_worse_status boolean, p_admin_message_format text, p_ban_reason text) returns jsonb
    language sql as $f$ insert into public.user_violations (user_id, job_id, violation_type) values (p_user, p_job_id, p_violation_type); select '{"action":"warning"}'::jsonb $f$;
  create function public.helper_accept_block_reason(uuid) returns text language sql stable as $f$ select null::text $f$;
  create function public.send_backout_email(p_user uuid, p_job uuid, p_title text, p_message text, p_link text) returns void language sql as
    $f$ insert into public.sent values (p_user, p_title, p_message) $f$;
`;
const TRIGGERS = `
  create trigger on_application_change after insert or update on public.applications for each row execute function public.notify_on_application();
  create trigger trg_application_party_columns before update on public.applications for each row execute function public.enforce_application_party_columns();
  create trigger trg_application_job_state before insert on public.applications for each row execute function public.enforce_application_job_state();
  create trigger trg_jobs_record_backout_notice after update of status, helper_id, direct_offer_status on public.jobs for each row execute function public.record_backout_notice();
  create trigger trg_job_date_window_clear before update on public.jobs for each row execute function public.clear_job_date_window();
  create trigger trg_applications_hire_agrees_to_suggestion before update of status on public.applications for each row execute function public.applications_hire_agrees_to_suggestion();
  create trigger trg_helper_jobs_column_whitelist before update on public.jobs for each row execute function public.enforce_helper_jobs_column_whitelist();
  create trigger trg_jobs_short_notice_move before update on public.jobs for each row execute function public.refuse_short_notice_job_move();
  create trigger trg_poster_jobs_money_lock before update on public.jobs for each row execute function public.enforce_poster_jobs_money_lock();
  create trigger trg_job_expiry_floor before insert or update on public.jobs for each row execute function public.enforce_job_expiry_floor();
  create trigger trg_jobs_open_edit_tells_applicants before insert or update on public.jobs for each row execute function public.jobs_open_edit_tells_applicants();
`;

const db = new PGlite();
await db.exec(WORLD);
await db.exec("set check_function_bodies = off");
// backout_notice_text has two signatures; the shorter one is defined in an earlier migration.
await db.exec(newestFunctionSql("backout_notice_text", "20261221203010").sql);
for (const f of fns) await db.exec(newestFunctionSql(f, VERSION).sql);
await db.exec(TRIGGERS);
if (!OLD) for (let i = 0; i < 3; i++) await db.exec(MIG);

const one = async (sql) => (await db.query(sql)).rows[0];
const call = (uid, sql) => as(db, "authenticated", uid, sql);
const same = (label, got, want) => check(label, JSON.stringify(got) === JSON.stringify(want), JSON.stringify(got) ?? "undefined");
const statusOf = async (job, who) => (await one(`select status::text s, closed_reason c from applications where job_id='${job}' and helper_id='${who}'`));
const post = async (startsIn) => (await one(`insert into jobs (customer_id, date_needed, start_time, expires_at) select '${P}', t::date, date_trunc('minute', t)::time, now() + interval '30 days'
  from (select (now() + interval '${startsIn}') at time zone 'America/Chicago' t) q returning id`)).id;
const must = (r) => {
  if (!r.ok) throw new Error(r.err);
  return r;
};
const apply = (job, who) => call(who, `select public.apply_to_job('${job}', 'I can do it')`);
const appId = async (job, who) => (await one(`select id from applications where job_id='${job}' and helper_id='${who}'`)).id;
const hire = async (job, who) => call(P, `select public.accept_application('${await appId(job, who)}', now() + interval '24 hours')`);
const yes = (job) => db.query(`select public.complete_job_accept('${job}')`);
const booked = async (startsIn) => {
  const job = await post(startsIn);
  for (const h of [A, B, C, X]) must(await apply(job, h));
  // The poster passes on X themself; X must never come back.
  await call(P, `update public.applications set status='rejected' where id='${await appId(job, X)}'`);
  await db.exec(`update public.applications set status='rejected' where job_id='${job}' and helper_id='${X}' and status='pending'`);
  must(await hire(job, A));
  await yes(job);
  return job;
};
const notes = async (who, job, title) => (await one(`select count(*)::int n from notifications where user_id='${who}' and title='${title}' and (job_id='${job}' or link like '%${job}%')`)).n;

// ── JOBS-12: a cancel before the start ───────────────────────────────────────
{
  const job = await booked("3 days");
  same("the hire closed the others, and they were told it was filled", [(await statusOf(job, B)).s, (await one(`select count(*)::int n from notifications where user_id='${B}' and title='This job was filled'`)).n], ["rejected", 1]);
  const paidBefore = (await one(`select payment_status p from jobs where id='${job}'`)).p;
  same("Eli backs out", (await call(A, `select public.helper_cancel_booking('${job}')`)).err, undefined);
  same("the job is open", (await one(`select status::text s from jobs where id='${job}'`)).s, "open");
  same("JOBS-12 Bea is waiting again", await statusOf(job, B), { s: "pending", c: null });
  same("JOBS-12 Cal is waiting again", await statusOf(job, C), { s: "pending", c: null });
  same("the Helpr who left is not", await statusOf(job, A), { s: "rejected", c: "helper_cancelled" });
  same("the one the poster passed on is not", await statusOf(job, X), { s: "rejected", c: null });
  same("Bea is told once", await notes(B, job, "This job is open again"), 1);
  same("the poster's email counts them", (await one(`select message m from sent where user_id='${P}' order by ctid desc limit 1`)).m,
    `Eli cancelled "Rake the yard" and won't be coming. It's open to everyone again. 2 people who applied are still waiting for you to pick.`);
  // Cal takes theirs back and applies again with a new note.
  await call(C, `delete from public.applications where job_id='${job}'`);
  same("JOBS-12 Cal can take it back and apply again", (await apply(job, C)).err, undefined);
  same("JOBS-12 the poster hires Bea", (await hire(job, B)).err, undefined);
  await yes(job);
  const after = await one(`select status::text s, helper_id h, payment_status p, helper_confirmed_at is not null c from jobs where id='${job}'`);
  same("JOBS-12 Bea is booked on the payment already held", after, { s: "accepted", h: B, p: paidBefore, c: true });
  // And once more: Bea leaves too.
  await call(B, `select public.helper_cancel_booking('${job}')`);
  same("a second back-out gives Cal back again", await statusOf(job, C), { s: "pending", c: null });
  same("and not Bea", (await statusOf(job, B)).c, "helper_cancelled");
}
// ── Blocked or banned since: stays closed ────────────────────────────────────
{
  const job = await booked("3 days");
  await db.exec(`insert into user_blocks values ('${B}', '${P}'); update profiles set ban_status='banned' where user_id='${C}'`);
  await call(A, `select public.helper_cancel_booking('${job}')`);
  same("a blocked applicant stays closed", (await statusOf(job, B)).s, "rejected");
  same("a banned applicant stays closed", (await statusOf(job, C)).s, "rejected");
  same("and neither is told", (await notes(B, job, "This job is open again")) + (await notes(C, job, "This job is open again")), 0);
  await db.exec(`delete from user_blocks; update profiles set ban_status='active'`);
}
// A 7-day suspension: closed while it lasts, back once it is over.
for (const [what, until, want] of [["still running", "now() + interval '3 days'", "rejected"], ["with no end date", "null", "rejected"], ["already over", "now() - interval '1 hour'", "pending"]]) {
  const job = await booked("3 days");
  await db.exec(`update profiles set ban_status='temp_banned', auto_suspended_until=${until} where user_id='${C}'`);
  await call(A, `select public.helper_cancel_booking('${job}')`);
  same(`a suspension ${what}: the applicant is ${want}`, (await statusOf(job, C)).s, want);
  await db.exec(`update profiles set ban_status='active', auto_suspended_until=null`);
}
// ── No-show, and a cancel after the start: back on the list, told when the date moves ────────
{
  const job = await booked("3 hours");
  await db.exec(`alter table jobs disable trigger user; update jobs set date_needed=((now()-interval '2 hours') at time zone 'America/Chicago')::date, start_time=date_trunc('minute',(now()-interval '2 hours') at time zone 'America/Chicago')::time where id='${job}'; alter table jobs enable trigger user;`);
  same("the poster reports the no-show", (await call(P, `select public.report_helper_no_show('${job}')`)).err, undefined);
  same("JOBS-12 a no-show gives the others back", await statusOf(job, B), { s: "pending", c: null });
  same("nobody is told 'open again' while the start has passed", await notes(B, job, "This job is open again"), 0);
  await call(P, `update public.jobs set date_needed = date_needed + 5 where id='${job}'`);
  same("the new date reaches them", await notes(B, job, "A job you applied to changed"), 1);
  same("and the poster can hire on it", (await hire(job, B)).err, undefined);
}
{
  const job = await booked("3 hours");
  await db.exec(`alter table jobs disable trigger user; update jobs set date_needed=((now()-interval '2 hours') at time zone 'America/Chicago')::date, start_time=date_trunc('minute',(now()-interval '2 hours') at time zone 'America/Chicago')::time where id='${job}'; alter table jobs enable trigger user;`);
  await call(A, `select public.helper_cancel_booking('${job}')`);
  const m = (await one(`select message m from sent where user_id='${P}' order by ctid desc limit 1`)).m;
  same("JOBS-13 the email after the start says one thing", [/^Eli cancelled "Rake the yard" and won't be coming\. Pick a new date by .+ or the job is cancelled and you get every cent back, fees included\.$/.test(m), /open to everyone/.test(m)], [true, false]);
}
// ── Mid-job drop before any work ─────────────────────────────────────────────
{
  const job = await booked("3 days");
  await db.exec(`update jobs set status='in_progress' where id='${job}'`);
  await call(A, `select public.helper_abort_job('${job}', 'Truck broke down')`);
  same("JOBS-12 a drop gives the others back", (await statusOf(job, B)).s, "pending");
  const m = (await one(`select message m from notifications where user_id='${P}' and title='Your Helpr couldn''t finish' order by id desc limit 1`)).m;
  same("JOBS-04 the poster is not told nothing was charged", [/nothing was charged/.test(m), /Your payment stays held/.test(m)], [false, true]);
}
// ── A returned payment: back on the list, but nobody is told to expect work ──
{
  const job = await booked("3 days");
  await db.exec(`update jobs set status='open', helper_id=null, helper_confirmed_at=null, payment_status='failed' where id='${job}'`);
  same("an unpaid reopen tells no applicant", [(await statusOf(job, B)).s, await notes(B, job, "This job is open again")], ["pending", 0]);
}
// ── JOBS-02: any day this week ───────────────────────────────────────────────
{
  const win = async () => {
    const job = await post("3 days");
    await db.exec(`update jobs set date_window_end = date_needed + 6 where id='${job}'`);
    await apply(job, A); await apply(job, B);
    return job;
  };
  const w = (job) => one(`select date_window_end - date_needed d, (expires_at at time zone 'America/Chicago')::date - date_needed e from jobs where id='${job}'`);
  const job = await win();
  same("the listing runs to the last day", await w(job), { d: 6, e: 6 });
  await hire(job, A);
  same("while the offer is out the job shows its one day", (await w(job)).d, null);
  const before = await notes(B, job, "A job you applied to changed");
  await call(A, `select public.decline_job_offer('${await appId(job, A)}')`);
  same("JOBS-02 a no gives the other days back", await w(job), { d: 6, e: 6 });
  same("and is not told to applicants as an edit", (await notes(B, job, "A job you applied to changed")) - before, 0);
  await hire(job, B);
  await yes(job);
  await call(B, `select public.helper_cancel_booking('${job}')`);
  same("once accepted the days are gone for good", (await w(job)).d, null);
  if (!OLD) same("nothing is left kept aside", (await one(`select count(*)::int n from job_held_date_windows`)).n, 0);
}
// ── The other ways an offer ends, and a hire on the day the Helpr picked ─────
{
  const win = async (startsIn = "3 days", dayOffset = 2) => {
    const job = await post(startsIn);
    await db.exec(`update jobs set date_window_end = date_needed + 6 where id='${job}'`);
    await apply(job, A); await apply(job, B);
    // Eli picks the third day, an hour later than the job's time.
    await db.exec(`update applications a set suggested_date = j.date_needed + ${dayOffset}, suggested_start_time = '10:15' from jobs j where j.id=a.job_id and a.job_id='${job}' and a.helper_id='${A}'`);
    return job;
  };
  const all = (job) => one(`select date_needed::text d, start_time::text t, date_window_end::text w, (expires_at at time zone 'America/Chicago')::date::text e from jobs where id='${job}'`);
  const hireOnTheirDay = async (job) => call(P, `select public.accept_application_at_suggested_time('${await appId(job, A)}', now() + interval '24 hours')`);
  const offered = async (dayOffset = 2) => {
    const job = await win("3 days", dayOffset);
    const before = await all(job);
    const told = await notes(B, job, "A job you applied to changed");
    same("the hire on the Helpr's own day goes out", (await hireOnTheirDay(job)).err, undefined);
    same("while it is out the job is that one day", [(await all(job)).t, (await all(job)).w], ["10:15:00", null]);
    return { job, before, told };
  };
  for (const [name, end] of [
    ["a no", async (job) => call(A, `select public.decline_job_offer('${await appId(job, A)}')`)],
    ["an offer that runs out", async (job) => {
      await db.exec(`alter table jobs disable trigger user; update jobs set response_deadline = now() - interval '1 minute' where id='${job}'; alter table jobs enable trigger user;`);
      const r = await db.query(`select public.expire_unanswered_offers() n`);
      return { err: r.rows[0].n === 1 ? undefined : `expired ${r.rows[0].n}` };
    }],
    ["the poster taking it back", async (job) => call(P, `select public.rpc_poster_withdraw_offer('${job}')`)],
  ]) {
    const { job, before, told } = await offered();
    same(`${name}: goes through`, (await end(job)).err, undefined);
    same(`JOBS-02 ${name} gives back the first day, the time, the other days and the listing`, await all(job), before);
    same(`${name}: the other applicant is not told the day changed`, (await notes(B, job, "A job you applied to changed")) - told, 0);
    if (!OLD) same(`${name}: nothing is left kept aside`, (await one(`select count(*)::int n from job_held_date_windows`)).n, 0);
    // The Helpr's own time on the poster's own first day: the day is the same, and the poster's time still comes back.
    const same1 = await offered(0);
    same(`${name}, the same day at another time: goes through`, (await end(same1.job)).err, undefined);
    same(`${name}, the same day at another time: the poster's own time comes back`, await all(same1.job), same1.before);
  }
}
// ── JOBS-13: an offer nobody answered, once the start is here ────────────────
const mail = async () => (await one(`select message m from sent where user_id='${P}' order by ctid desc limit 1`))?.m ?? "";
const bell = async (job) => (await one(`select message m from notifications where user_id='${P}' and job_id='${job}' and title like 'Offer expired%' order by id desc limit 1`))?.m ?? "";
const at = (interval) => `(now() + interval '${interval}') at time zone 'America/Chicago'`;
/** Move the clock past the answer-by: the job (and a held window) as it would stand `startsIn` from now. */
const lapse = async (job, startsIn, offsetDays = 0) => {
  await db.exec(`alter table jobs disable trigger user;
    update jobs set date_needed = (${at(startsIn)})::date, start_time = date_trunc('minute', ${at(startsIn)})::time, response_deadline = now() - interval '1 minute' where id='${job}';
    alter table jobs enable trigger user;`);
  if (!OLD) await db.exec(`update job_held_date_windows h set offered_day = j.date_needed, offered_start = j.start_time, first_day = j.date_needed - ${offsetDays}, first_start = j.start_time,
    window_end = j.date_needed - ${offsetDays} + 6 from jobs j where j.id = h.job_id and h.job_id='${job}'`);
};
const expire = () => db.query(`select public.expire_unanswered_offers()`);
const LATE = `Your Helpr didn't answer in time for "Rake the yard", and it's too late to hire someone else for that time. Pick a new date to keep it.`;
{
  const job = await post("3 days");
  for (const h of [A, B, C]) must(await apply(job, h));
  must(await hire(job, A));
  await lapse(job, "-1 minute");
  await expire();
  same("JOBS-13 an offer that lapsed at the start: nobody else can be hired", (await hire(job, B)).err, "job_starts_too_soon");
  same("JOBS-13 so the email never says open again, or that people are waiting", await mail(), LATE);
  same("and says what the bell says", (await bell(job)).startsWith(LATE.replace(/ Pick a new date to keep it\.$/, "")), true);
}
{
  const job = await post("3 days");
  for (const h of [A, B]) must(await apply(job, h));
  must(await hire(job, A));
  await lapse(job, "10 minutes");
  await call(A, `select public.decline_job_offer('${await appId(job, A)}')`);
  same("JOBS-13 a no 10 minutes before the start", await mail(), `Eli declined your offer for "Rake the yard". It's too late to hire someone else for that time. Pick a new date to keep it.`);
}
{
  const job = await post("3 days");
  for (const h of [A, B, C]) must(await apply(job, h));
  must(await hire(job, A));
  await lapse(job, "5 hours");
  await expire();
  same("an offer that lapsed with time left still says who is waiting", await mail(), `Your offer for "Rake the yard" expired without an answer. It's open to everyone again. 2 people who applied are still waiting for you to pick.`);
}
{
  const job = await booked("3 days");
  await db.exec(`alter table jobs disable trigger user; update jobs set date_needed=(${at("5 minutes")})::date, start_time=date_trunc('minute', ${at("5 minutes")})::time where id='${job}'; alter table jobs enable trigger user;
    select set_config('app.repost_unconfirmed', '1', false); update jobs set status='open', helper_id=null, helper_confirmed_at=null where id='${job}'; select set_config('app.repost_unconfirmed', '', false);`);
  same("JOBS-13 a Helpr who never confirmed, minutes before the start", await mail(), `Eli didn't confirm "Rake the yard", and it's too late to hire someone else for that time. Pick a new date to keep it.`);
}
{
  // Any day this week, and its first day is the one that ran out: the other days are still there.
  const job = await post("3 days");
  await db.exec(`update jobs set date_window_end = date_needed + 6 where id='${job}'`);
  for (const h of [A, B, C]) must(await apply(job, h));
  must(await hire(job, A));
  await lapse(job, "-1 minute");
  await db.exec(`update applications a set suggested_date = j.date_needed + 2 from jobs j where j.id=a.job_id and a.job_id='${job}' and a.helper_id='${C}'`);
  await expire();
  const last = OLD ? "" : (await one(`select to_char(date_window_end, 'FMDy, FMMon FMDD') w from jobs where id='${job}'`)).w;
  same("JOBS-13 an any-day job says the days left, and counts only who can be hired", await mail(),
    `Your offer for "Rake the yard" expired without an answer. The days left, through ${last}, are open to everyone again. 1 person who applied is still waiting for you to pick.`);
  same("and the bell does not say it is too late", /too late|closes once the start time passes/.test(await bell(job)), false);
  same("the one counted can be hired", (await call(P, `select public.accept_application_at_suggested_time('${await appId(job, C)}', now() + interval '24 hours')`)).err, undefined);
  await yes(job);
  await call(C, `select public.helper_cancel_booking('${job}')`);
  same("once that one accepts, the other days are gone", (await one(`select date_window_end w from jobs where id='${job}'`)).w, null);
  if (!OLD) same("and nothing is kept aside", (await one(`select count(*)::int n from job_held_date_windows`)).n, 0);
}
{
  // The last day itself is almost here: too late for the poster to be offered it, and the no still goes through.
  const job = await post("3 days");
  await db.exec(`update jobs set date_window_end = date_needed + 6 where id='${job}'`);
  for (const h of [A, B]) must(await apply(job, h));
  must(await hire(job, A));
  await lapse(job, "90 minutes", 6);
  same("a no on the window's last day is not refused", (await call(A, `select public.decline_job_offer('${await appId(job, A)}')`)).err, undefined);
  same("and gives back no days already gone", (await one(`select date_window_end w from jobs where id='${job}'`)).w, null);
}
// ── JOBS-14 ──────────────────────────────────────────────────────────────────
{
  const job = await booked("3 days");
  const day = async (offset) => (await one(`insert into job_continue_days (job_id, new_date, new_start_time, status) values ('${job}', ((now() at time zone 'America/Chicago')::date + ${offset}), '09:00', 'set') returning id`)).id;
  same("JOBS-14 a day already gone is refused", (await call(A, `select public.confirm_job_continue_day('${await day(-3)}')`)).err, "continue_day_passed");
  same("a day to come is confirmed", (await call(A, `select public.confirm_job_continue_day('${await day(3)}')`)).err, undefined);
}
// ── Who may run what ─────────────────────────────────────────────────────────
if (!OLD) {
  same("the reopen trigger's function is not callable by members", (await one(`select has_function_privilege('authenticated','public.reopen_filled_applications()','execute') a, has_function_privilege('anon','public.reopen_filled_applications()','execute') b, has_table_privilege('authenticated','public.job_held_date_windows','select') c,
    has_function_privilege('authenticated','public.restore_held_date_window()','execute') d, has_function_privilege('authenticated','public.job_reopen_state(uuid)','execute') e,
    has_function_privilege('authenticated','public.backout_notice_text_now(text,text,text,date,text)','execute') f, has_function_privilege('anon','public.rpc_poster_withdraw_offer(uuid)','execute') g`)),
  { a: false, b: false, c: false, d: false, e: false, f: false, g: false });
}
console.log(failures() ? `${failures()} FAILED` : "ALL PASS");
process.exit(failures() ? 1 : 0);
