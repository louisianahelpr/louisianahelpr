#!/usr/bin/env node
/**
 * PGlite proof for 20261203212205_open_job_move_needs_two_hours.sql (JOB-053, review of Q4-16, 12-03).
 *
 *   node src/test/pglite/openJobMoveNeedsTwoHours.pglite.mjs                     # GREEN: applied 3x
 *   NEW_MIGRATION=skip node src/test/pglite/openJobMoveNeedsTwoHours.pglite.mjs  # RED: the behaviour as on prod
 *
 * World: a small jobs/profiles schema with auth.uid()/auth.role() as Supabase has them, is_server_context and
 * refuse_short_notice_job from their newest definitions with the BEFORE INSERT trigger they have on prod; then this
 * file. A signed-in poster moves an open, unbooked job; the server must refuse a start under 2 hours away.
 * pglite from ~/.lh-pglite.
 */
import { PGlite, readMigration, newestFunctionSql, as, checker, refused, USERS } from "./seriesWorld.mjs";

const MIG = "20261203212205_open_job_move_needs_two_hours.sql";
const FIX = readMigration(MIG);
const skip = process.env.NEW_MIGRATION === "skip";
if (skip) console.log("NEW_MIGRATION=skip: running WITHOUT the new migration (expect FAILs)");
const { check, failures } = checker();
const { P, A } = USERS;

const db = new PGlite();
await db.exec(`
  create role anon; create role authenticated; create role service_role bypassrls;
  create schema auth;
  create function auth.uid() returns uuid language sql stable as
    $f$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $f$;
  create function auth.role() returns text language sql stable as
    $f$ select nullif(current_setting('request.jwt.claim.role', true), '') $f$;
  grant usage on schema auth to authenticated, anon, service_role;
  grant usage on schema public to authenticated, anon, service_role;
  create table public.jobs (id uuid primary key, title text, customer_id uuid, helper_id uuid, status text not null default 'open',
    date_needed date, start_time time, date_window_end date, parent_job_id uuid, expires_at timestamptz);
  create table public.profiles (user_id uuid primary key, is_seed boolean not null default false);
  insert into public.profiles (user_id) values ('${P}'), ('${A}');
  grant select, insert, update on public.jobs to authenticated;
  grant select on public.profiles to authenticated;
`);
await db.exec(newestFunctionSql("is_server_context", MIG.slice(0, 14)).sql);
await db.exec(newestFunctionSql("refuse_short_notice_job", MIG.slice(0, 14)).sql);
await db.exec(`CREATE TRIGGER trg_jobs_short_notice BEFORE INSERT ON public.jobs
  FOR EACH ROW EXECUTE FUNCTION public.refuse_short_notice_job();`);
if (!skip) for (let i = 1; i <= 3; i++) { await db.exec(FIX); console.log("apply", i, "ok"); }

const J = (n) => `d0000000-0000-4000-8000-0000000000${String(n).padStart(2, "0")}`;
// Chicago "today" and the times used below, all computed in the database so the proof never drifts with the clock.
const CHI = `(now() AT TIME ZONE 'America/Chicago')`;
await db.exec(`
  insert into public.jobs (id, title, customer_id, helper_id, status, date_needed, start_time, parent_job_id) values
    ('${J(1)}', 'Open job', '${P}', null, 'open', (${CHI})::date + 5, '09:00', null),
    ('${J(2)}', 'Booked job', '${P}', '${A}', 'accepted', (${CHI})::date + 5, '09:00', null),
    ('${J(3)}', 'Second open job', '${P}', null, 'open', (${CHI})::date + 5, '09:00', null),
    ('${J(4)}', 'Window job', '${P}', null, 'open', (${CHI})::date + 5, '09:00', null);
`);
const row = async (id) => (await db.query(`select date_needed::text d, start_time::text t, title from public.jobs where id = '${id}'`)).rows[0];
const PAST = `date_needed = (${CHI} - interval '1 day')::date, start_time = '09:00'`;
const SOON = `date_needed = (${CHI} + interval '30 minutes')::date, start_time = (${CHI} + interval '30 minutes')::time`;

let r = await as(db, "authenticated", P, `update public.jobs set ${PAST} where id = '${J(1)}'`);
check("JOB-053: a poster moving an open job to a start that already passed is refused", refused(r, /job_start_too_soon/), r.err ?? "accepted");
r = await as(db, "authenticated", P, `update public.jobs set ${SOON} where id = '${J(3)}'`);
check("JOB-053: a poster moving an open job to 30 minutes from now is refused", refused(r, /job_start_too_soon/), r.err ?? "accepted");
check("JOB-053: the refused move left the job's schedule as it was",
  (await row(J(1))).t === "09:00:00" && (await row(J(3))).t === "09:00:00", JSON.stringify([await row(J(1)), await row(J(3))]));

r = await as(db, "authenticated", P, `update public.jobs set date_needed = (${CHI})::date + 7, start_time = '10:00' where id = '${J(1)}'`);
check("a move with plenty of notice lands", r.ok && (await row(J(1))).t === "10:00:00", r.err);
r = await as(db, "authenticated", P, `update public.jobs set title = 'Open job, renamed' where id = '${J(1)}'`);
check("an edit that leaves the schedule alone lands", r.ok, r.err);
r = await as(db, "authenticated", P, `update public.jobs set date_window_end = (${CHI})::date + 9, ${SOON} where id = '${J(4)}'`);
check("a window job is measured from the window's last day, as on insert", r.ok, r.err);
r = await as(db, "authenticated", P, `update public.jobs set ${PAST} where id = '${J(2)}'`);
check("a booked job (a Helpr holds it) is not judged here", r.ok, r.err);
r = await as(db, "postgres", null, `update public.jobs set ${SOON} where id = '${J(3)}'`);
check("a server-context write is not judged", r.ok, r.err);

await db.close();
if (failures()) { console.log(`\n${failures()} FAILED`); process.exit(1); }
console.log("\nALL CHECKS PASSED");
