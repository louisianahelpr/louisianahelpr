#!/usr/bin/env node
/**
 * PGlite proof for the 20261222200201..205 set (JOB-417, JOB-505, FTU-0555; owner decisions 2026-12-22).
 *
 *   PGLITE_DIR=~/.lh-pglite node src/test/pglite/newDateAndCrewBackout.pglite.mjs
 *   NEW_MIGRATION=skip ...   the definitions before the set (must FAIL: the red run)
 *
 * World: jobs, crew slots, applications, notifications, with the REAL Helpr column whitelist and the REAL no-show marker
 * lock on public.jobs. The strike ladder, the dispute opener and the series release are stubs (not under test).
 */
import { PGlite, readMigration, newestFunctionSql, checker, USERS } from "./seriesWorld.mjs";

const SKIP = process.env.NEW_MIGRATION === "skip";
const SET = ["20261222200201_crew_books_and_locks_two_hours_before.sql", "20261222200202_backout_closes_and_late_backout_after_start.sql",
  "20261222200203_no_show_poster_has_24_hours.sql", "20261222200204_dropped_after_start_poster_has_24_hours.sql",
  "20261222200205_helpr_leaving_after_start_can_stamp_the_clock.sql"];
const BASE = "20261222200201";
const { P, A } = USERS;
const B = "bbbbbbbb-0000-4000-8000-00000000000b", C = "cccccccc-0000-4000-8000-00000000000c";
const { check, failures } = checker();
const fnBefore = (name) => newestFunctionSql(name, BASE).sql;
const MARKER = readMigration("20261111213317_no_show_reported_at_marker.sql");
const LOCK = MARKER.slice(MARKER.indexOf("CREATE OR REPLACE FUNCTION public.enforce_no_show_marker_server_owned()"),
  MARKER.indexOf("CREATE OR REPLACE FUNCTION public.report_helper_no_show"));

const db = new PGlite();
await db.exec(`
  create role anon; create role authenticated; create role service_role bypassrls;
  create schema auth;
  create function auth.uid() returns uuid language sql stable as
    $f$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $f$;
  create function public.is_server_context() returns boolean language sql stable as $f$ select auth.uid() is null $f$;
  create type public.job_status as enum ('open','accepted','in_progress','completed','cancelled','revision_requested','disputed');
  create table public.jobs (id uuid primary key default gen_random_uuid(), title text, customer_id uuid, helper_id uuid,
    status public.job_status, payment_status text default 'escrow', date_needed date, start_time time, expires_at timestamptz,
    is_group_job boolean default false, helpers_needed int, parent_job_id uuid, recurrence_days int[],
    helper_arrived_at timestamptz, helper_arrival_verified_at timestamptz, poster_confirmed_arrival_at timestamptz,
    helper_arrival_near_miss_at timestamptz, helper_completed_at timestamptz, helper_on_the_way_at timestamptz,
    proof_before_urls text[], proof_after_urls text[], response_deadline timestamptz, helper_confirmed_at timestamptz,
    helper_dayof_confirmed_at timestamptz, dayof_confirm_reminder_sent_at timestamptz,
    dayof_unanswered_poster_alert_sent_at timestamptz, start_reminder_sent_at timestamptz, revision_requested_at timestamptz,
    revision_note text, revision_deadline timestamptz, dispute_status text, no_show_reported_at timestamptz);
  create table public.group_job_helpers (id uuid primary key default gen_random_uuid(), job_id uuid, helper_id uuid,
    helper_confirmed_at timestamptz, helper_on_the_way_at timestamptz, helper_arrived_at timestamptz, helper_completed_at timestamptz);
  create table public.applications (id uuid primary key default gen_random_uuid(), job_id uuid, helper_id uuid, status text, closed_reason text);
  create table public.notifications (id serial primary key, user_id uuid, title text, message text, type text, link text, job_id uuid);
  create table public.user_violations (id serial primary key, user_id uuid, job_id uuid, violation_type text, reported_by uuid);
  create table public.strikes (who uuid, job uuid);
  create table public.defects (msg text);
  create function public.apply_job_denial_consequence(p_uid uuid, p_job uuid, p_note text) returns jsonb language sql as
    $f$ insert into public.strikes values (p_uid, p_job); select jsonb_build_object('action', 'warning') $f$;
  create function public.apply_consequence_ladder(p_user uuid, p_violation_type text, p_description text, p_job_id uuid, p_prior_count int,
    p_rungs text[], p_effects text[], p_copy jsonb, p_permanent_requires_review boolean, p_suspension_days int, p_clamp_to_worse_status boolean,
    p_admin_message_format text, p_ban_reason text) returns jsonb language sql as
    $f$ insert into public.user_violations (user_id, job_id, violation_type) values (p_user, p_job_id, p_violation_type);
        select jsonb_build_object('action', 'warning') $f$;
  create function public.rpc_open_dispute(p_job uuid, p_text text, p_photos text[]) returns uuid language sql as $f$ select gen_random_uuid() $f$;
  create function public.series_release_dates(p uuid, h uuid, d date[], why text, t text, c uuid) returns date[] language sql as $f$ select d $f$;
  create function public.job_payment_is_funded(p text) returns boolean language sql as $f$ select p = 'escrow' $f$;
  create function public.log_cron_defect(f text, r text, m text, c jsonb) returns void language sql as $f$ insert into public.defects values (m) $f$;
`);
await db.exec(newestFunctionSql("is_late_cancellation").sql);
await db.exec(newestFunctionSql("job_offer_cutoff").sql);
await db.exec(LOCK);
for (const f of ["enforce_helper_jobs_column_whitelist", "helper_cancel_booking", "helper_abort_job", "report_helper_no_show", "start_underfilled_crews"]) {
  await db.exec(fnBefore(f));
}
await db.exec(`create trigger aa_helper_whitelist before update on public.jobs for each row execute function public.enforce_helper_jobs_column_whitelist()`);
if (!SKIP) for (let i = 0; i < 3; i++) for (const f of SET) await db.exec(readMigration(f));

const at = (gap) => `((now() + interval '${gap}') at time zone 'America/Chicago')`;
const newJob = async (gap, extra = {}) => {
  const j = { title: "'Mow'", customer_id: `'${P}'`, helper_id: `'${A}'`, status: "'accepted'", date_needed: `${at(gap)}::date`,
    start_time: `${at(gap)}::time`, helper_confirmed_at: "now() - interval '2 days'", start_reminder_sent_at: "now()",
    dayof_confirm_reminder_sent_at: "now()", ...extra };
  const id = (await db.query(`insert into public.jobs (${Object.keys(j)}) values (${Object.values(j)}) returning id`)).rows[0].id;
  await db.query(`insert into public.applications (job_id, helper_id, status) values ('${id}', '${A}', 'accepted')`);
  return id;
};
const crew = async (gap, slots, status = "'open'") => {
  const id = await newJob(gap, { is_group_job: "true", helpers_needed: "4", helper_id: "null", helper_confirmed_at: "null", status, title: "'Crew'" });
  for (const [who, confirmed] of slots) await db.query(`insert into public.group_job_helpers (job_id, helper_id, helper_confirmed_at) values ('${id}', '${who}', ${confirmed ? "now()" : "null"})`);
  return id;
};
const as = async (who, sql) => {
  await db.exec(`set request.jwt.claim.sub = '${who}'`);
  try { return { ok: (await db.query(`select ${sql} as r`)).rows[0].r }; } catch (e) { return { err: e.message }; }
  finally { await db.exec(`reset request.jwt.claim.sub`); }
};
const row = async (id) => (await db.query(`select *, abs(extract(epoch from now() - no_show_reported_at)) < 60 as fresh from public.jobs where id = $1`, [id])).rows[0];
const told = async (id, who) => (await db.query(`select title, message from public.notifications where user_id = $2 and (job_id = $1 or link like '%' || $1::text)`, [id, who])).rows;
const struck = async (id) => (await db.query(`select count(*)::int n from public.strikes where job = $1`, [id])).rows[0].n;
const BY = /Pick a new date by \w{3}, \w{3} \d{1,2} at \d{1,2}:\d{2} [AP]M, or the job is cancelled and you get every cent back, fees included\./;
const show = (x) => JSON.stringify(x)?.slice(0, 260);

// JOB-505: a confirmed member can leave until 2 hours before the start, not after.
const early = await crew("2 hours 1 minute", [[A, true], [B, true]]);
const e1 = await as(A, `public.helper_cancel_booking('${early}')`);
check("crew: 2 h 1 min before, an accepted member can back out", !e1.err, show(e1));
const late = await crew("1 hour 59 minutes", [[A, true], [B, true], [C, false]], "'accepted'");
const l1 = await as(A, `public.helper_cancel_booking('${late}')`);
check("crew: 1 h 59 min before, an accepted member is refused", l1.err === "crew_backout_closed", show(l1));
check("crew: the refused member keeps their spot and gets no strike", (await struck(late)) === 0
  && (await db.query(`select count(*)::int n from public.group_job_helpers where job_id = '${late}'`)).rows[0].n === 3);
const l2 = await as(C, `public.helper_cancel_booking('${late}')`);
check("crew: a member who never accepted can still turn it down", !l2.err, show(l2));

// JOB-505: a short crew is booked at that same instant.
const notYet = await crew("2 hours 5 minutes", [[A, true], [B, true]]);
const due = await crew("1 hour 55 minutes", [[A, true], [B, true]]);
await db.query(`select public.start_underfilled_crews()`);
check("short crew: still open 2 h 5 min before", (await row(notYet)).status === "open");
check("short crew: booked 1 h 55 min before", (await row(due)).status === "accepted", (await row(due)).status);
const crewNote = (await told(due, P))[0];
check("short crew: the poster hears the spot can still be filled", /still hire for an open spot until 15 minutes before/.test(crewNote?.message ?? ""), show(crewNote));
check("short crew: every accepted member is told", (await told(due, A)).length === 1 && (await told(due, B)).length === 1);

// FTU-0555 + JOB-417: a one-Helpr booking, after the start, through the real triggers.
const past = await newJob("-20 minutes");
const c1 = await as(A, `public.helper_cancel_booking('${past}')`);
const cj = await row(past);
check("late back-out: allowed after the start", !c1.err && c1.ok?.full_refund === true, show(c1));
check("late back-out: counts as a late cancel", (await struck(past)) === 1);
check("late back-out: reopened, reminders cleared, the 24-hour clock starts", cj.status === "open" && cj.helper_id === null
  && cj.start_reminder_sent_at === null && cj.fresh === true, show(cj));
check("late back-out: the poster is told until when to pick a new date", BY.test((await told(past, P))[0]?.message ?? ""), show(await told(past, P)));
const ahead = await newJob("30 hours");
const c2 = await as(A, `public.helper_cancel_booking('${ahead}')`);
check("early back-out: no strike, no clock, the old words", !c2.err && (await struck(ahead)) === 0 && (await row(ahead)).no_show_reported_at === null
  && /open to everyone again/.test((await told(ahead, P))[0]?.message ?? ""), show(c2));

// JOB-417: a no-show, and a second one on the same job, each start the clock again.
const ns = await newJob("-40 minutes", { no_show_reported_at: "now() - interval '3 days'" });
const n1 = await as(P, `public.report_helper_no_show('${ns}')`);
check("no-show: accepted, and the clock runs from this report", !n1.err && (await row(ns)).fresh === true, show(n1));
const nsNote = (await told(ns, P)).find((n) => n.title === "Pick a new date");
check("no-show: the poster is told until when", BY.test(nsNote?.message ?? ""), show(nsNote));
check("no-show: the Helpr is told too", (await told(ns, A)).length === 1);
const visit = await newJob("-40 minutes", { parent_job_id: "gen_random_uuid()" });
await as(P, `public.report_helper_no_show('${visit}')`);
check("no-show on a series visit: no pick-a-date notice", !(await told(visit, P)).some((n) => n.title === "Pick a new date"));

// A Helpr on the way who drops the job after the start, with reminders sent.
const drop = await newJob("-20 minutes", { status: "'in_progress'", helper_on_the_way_at: "now()" });
const d1 = await as(A, `public.helper_abort_job('${drop}', 'Car broke down')`);
const dj = await row(drop);
check("dropped after the start: goes through the column whitelist", !d1.err && d1.ok?.outcome === "reopened", show(d1));
check("dropped after the start: reopened with the 24-hour clock", dj.status === "open" && dj.fresh === true && dj.start_reminder_sent_at === null, show(dj));
check("dropped after the start: the poster is told until when", BY.test((await told(drop, P))[0]?.message ?? ""), show(await told(drop, P)));
const dropVisit = await newJob("-20 minutes", { status: "'in_progress'", helper_on_the_way_at: "now()", parent_job_id: "gen_random_uuid()" });
await as(A, `public.helper_abort_job('${dropVisit}', 'Sick')`);
check("dropped series visit: keeps its own sentence", /If you don't hire someone else/.test((await told(dropVisit, P))[0]?.message ?? ""), show(await told(dropVisit, P)));

// The clock is the server's: a Helpr's own write to it is refused, set or cleared.
const own = await newJob("-20 minutes");
await db.exec(`set request.jwt.claim.sub = '${A}'`);
let refused = 0;
for (const v of [`no_show_reported_at = now()`, `start_reminder_sent_at = null`]) {
  try { await db.query(`update public.jobs set ${v} where id = '${own}'`); } catch { refused++; }
}
await db.exec(`reset request.jwt.claim.sub`);
check("a Helpr's own write to the clock or the reminders is refused", refused === 2, String(refused));

if (!SKIP) {
  const g = (await db.query(`select has_function_privilege('authenticated','public.crew_backout_closes_at(date,time)','EXECUTE') c,
    has_function_privilege('authenticated','public.pick_new_date_by_words(timestamptz)','EXECUTE') w,
    has_function_privilege('anon','public.helper_cancel_booking(uuid)','EXECUTE') h`)).rows[0];
  check("helpers are not callable from the app; anon cannot cancel", !g.c && !g.w && !g.h, show(g));
}
check("the sweep logged no defect", (await db.query(`select msg from public.defects`)).rows.length === 0, show((await db.query(`select msg from public.defects`)).rows));
if (failures()) { console.log(`newDateAndCrewBackout: ${failures()} FAILED`); process.exit(1); }
console.log("newDateAndCrewBackout: all checks passed");
