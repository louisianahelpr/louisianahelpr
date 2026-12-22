#!/usr/bin/env node
/**
 * PGlite proof for 20261221203070 (JOB-262): the server refuses arrival and
 * done out of order.
 *
 *   npx tsx src/test/pglite/arrivalAndDoneStepOrder.pglite.mjs
 *   NEW_MIGRATION=skip npx tsx ...   the old state, which must fail
 */
import { PGlite, readMigration, newestFunctionSql, as, checker, USERS } from "./seriesWorld.mjs";

const VERSION = "20261221203070";
const FIX = readMigration(`${VERSION}_arrival_and_done_follow_the_step_order.sql`);
const { P, A, X } = USERS;
const { check, failures } = checker();
const db = new PGlite();
await db.exec(`
  create role anon; create role authenticated; create role service_role bypassrls;
  create schema auth;
  create function auth.uid() returns uuid language sql stable as
    $f$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $f$;
  grant usage on schema auth, public to authenticated, anon, service_role;
  create table public.jobs (id uuid primary key default gen_random_uuid(), title text, category text default 'cleaning',
    customer_id uuid, helper_id uuid, status text not null default 'accepted', date_needed date, start_time time,
    latitude numeric, longitude numeric, helper_on_the_way_at timestamptz, helper_arrived_at timestamptz,
    helper_arrival_verified_at timestamptz, helper_arrival_near_miss_ft int, helper_arrival_near_miss_at timestamptz, poster_confirmed_arrival_at timestamptz,
    poster_confirmed_working_at timestamptz, helper_completed_at timestamptz, poster_completed_at timestamptz,
    require_photo_proof boolean default false, proof_before_urls text[], proof_after_urls text[], updated_at timestamptz);
  create table public.job_tracking (id uuid primary key default gen_random_uuid(), job_id uuid, helper_id uuid, status text);
  create table public.job_continue_days (id uuid primary key default gen_random_uuid(), job_id uuid, status text);
  create table public.notifications (id uuid primary key default gen_random_uuid(), user_id uuid, title text, message text,
    type text, link text, related_id uuid, metadata jsonb, created_at timestamptz default now());
  create table public.profiles (user_id uuid primary key, full_name text);
  create function public.sell_for_me_listings_sent(uuid) returns boolean language sql as 'select true';
  create function public.job_posted_by_seed(p uuid) returns boolean language sql as $f$ select p = '${X}'::uuid $f$;
`);
await db.exec(["mark_helper_arrival", "rpc_helper_mark_done"].map((n) => newestFunctionSql(n, VERSION).sql).join("\n"));
if (process.env.NEW_MIGRATION !== "skip") for (let i = 0; i < 3; i++) await db.exec(FIX);

/** A hired job whose start is \`hours\` from now, Central. */
const job = async (hours, extra = {}) => {
  const cols = Object.keys(extra);
  const { rows } = await db.query(
    `insert into public.jobs (title, customer_id, helper_id, date_needed, start_time, latitude, longitude${cols.map((c) => `, ${c}`).join("")})
     values ('Wash the truck', '${P}', '${A}', ((now() + interval '${hours} hours') at time zone 'America/Chicago')::date,
       ((now() + interval '${hours} hours') at time zone 'America/Chicago')::time, 30.4, -91.1${cols.map((c) => `, ${extra[c]}`).join("")}) returning id`);
  return rows[0].id;
};
const run = async (sql) => {
  const r = await as(db, "authenticated", A, sql);
  return r.err ? String(r.err) : "ok";
};
const arrive = (id) => run(`select public.mark_helper_arrival('${id}', 30.4, -91.1)`);
const done = (id) => run(`select public.rpc_helper_mark_done('${id}')`);
const row = async (id) => (await db.query(`select status, helper_arrived_at, helper_completed_at from public.jobs where id = '${id}'`)).rows[0];

const early = await job(72);
check("3 days early with no On the way: refused", (await arrive(early)) .includes("on_the_way_required"));
check("and nothing was written", (await row(early)).helper_arrived_at === null && (await row(early)).status === "accepted");
const forged = await job(72, { helper_on_the_way_at: "now()" });
check("3 days early with a stamped On the way: refused", (await arrive(forged)) .includes("arrival_too_early"));
const due = await job(1);
check("inside the window with no On the way: refused", (await arrive(due)) .includes("on_the_way_required"));
await db.exec(`update public.jobs set helper_on_the_way_at = now() where id = '${due}'`);
check("On the way first: the arrival lands", (await arrive(due)) === "ok" && (await row(due)).helper_arrived_at !== null);
check("a second tap is not refused", (await arrive(due)) === "ok");
const seed = await job(72, { helper_on_the_way_at: "now()" });
await db.exec(`update public.jobs set customer_id = '${X}' where id = '${seed}'`);
check("a test poster's job keeps its any-time walk", (await arrive(seed)) === "ok");
const back = await job(72, { helper_arrival_verified_at: "now() - interval '1 day'", helper_arrived_at: "now() - interval '1 day'", status: "'in_progress'" });
check("a continue-day re-arrival is not refused", (await arrive(back)) === "ok");

const here = { status: "'in_progress'", helper_on_the_way_at: "now()", helper_arrived_at: "now() - interval '2 hours'", helper_arrival_verified_at: "now() - interval '2 hours'" };
const skipped = await job(-2, here);
await db.exec(`insert into public.job_tracking (job_id, helper_id, status) values ('${skipped}', '${A}', 'arrived')`);
check("Done straight from Arrived: refused", (await done(skipped)) .includes("completion_requires_working"));
check("and nothing was written", (await row(skipped)).helper_completed_at === null);
await db.exec(`insert into public.job_continue_days (job_id, status) values ('${skipped}', 'proposed')`);
check("a day only proposed does not open Done", (await done(skipped)) .includes("completion_requires_working"));
await db.exec(`update public.job_tracking set status = 'working' where job_id = '${skipped}'`);
check("after Start working: done", (await done(skipped)) === "ok");
check("a second Done is not refused", (await done(skipped)) === "ok");
check("the poster's working stamp counts", (await done(await job(-2, { ...here, poster_confirmed_working_at: "now() - interval '1 hour'" }))) === "ok");
check("a revision is not asked again", (await done(await job(-2, { ...here, status: "'revision_requested'" }))) === "ok");
const cont = await job(-2, here);
await db.exec(`insert into public.job_continue_days (job_id, status) values ('${cont}', 'set')`);
check("a continue day is not asked again", (await done(cont)) === "ok");

console.log(failures() ? `${failures()} FAILED` : "ALL PASS");
process.exit(failures() ? 1 : 0);
