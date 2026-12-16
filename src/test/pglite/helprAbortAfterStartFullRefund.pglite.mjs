#!/usr/bin/env node
/**
 * PGlite proof for 20261215233411_helpr_abort_after_start_refunds_in_full (JOB-408, owner Q6 answer A).
 *
 *   PGLITE_DIR=~/.lh-pglite node src/test/pglite/helprAbortAfterStartFullRefund.pglite.mjs
 *
 * World: jobs/applications/notifications, the real marker lock (20261111213317's enforce_no_show_marker_server_owned,
 * run verbatim), stubs for the strike ladder and the dispute opener (not under test). The OLD body (20260924220318)
 * runs first (RED: a cancel after the start leaves no marker, the close has no reason); then this migration 3x (GREEN).
 */
import { PGlite, readMigration, checker, USERS } from "./seriesWorld.mjs";

const OLD = readMigration("20260924220318_rename_tab_addresses.sql");
const OLD_FN = OLD.slice(OLD.indexOf("CREATE OR REPLACE FUNCTION public.helper_abort_job(p_job_id uuid, p_reason text)"),
  OLD.indexOf("$function$;", OLD.indexOf("CREATE OR REPLACE FUNCTION public.helper_abort_job(")) + "$function$;".length);
const MARKER = readMigration("20261111213317_no_show_reported_at_marker.sql");
const LOCK = MARKER.slice(MARKER.indexOf("CREATE OR REPLACE FUNCTION public.enforce_no_show_marker_server_owned()"),
  MARKER.indexOf("CREATE OR REPLACE FUNCTION public.report_helper_no_show"));
const FIX = readMigration("20261215233411_helpr_abort_after_start_refunds_in_full.sql");
const { P, A } = USERS;
const { check, failures } = checker();

const WORLD = `
  create role anon; create role authenticated; create role service_role bypassrls;
  create schema auth;
  create function auth.uid() returns uuid language sql stable as
    $f$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $f$;
  create function public.is_server_context() returns boolean language sql stable as
    $f$ select coalesce(current_setting('request.jwt.claim.role', true), '') <> 'authenticated' $f$;
  create type public.job_status as enum ('open','accepted','in_progress','completed','cancelled','revision_requested','disputed');
  create table public.jobs (id uuid primary key default gen_random_uuid(), title text, customer_id uuid, helper_id uuid,
    status public.job_status, date_needed date, start_time time, helper_arrived_at timestamptz, helper_completed_at timestamptz,
    proof_before_urls text[], proof_after_urls text[], response_deadline timestamptz, helper_confirmed_at timestamptz,
    helper_dayof_confirmed_at timestamptz, helper_on_the_way_at timestamptz, dayof_confirm_reminder_sent_at timestamptz,
    dayof_unanswered_poster_alert_sent_at timestamptz, start_reminder_sent_at timestamptz, revision_requested_at timestamptz,
    revision_note text, revision_deadline timestamptz, dispute_status text, no_show_reported_at timestamptz);
  create table public.applications (id uuid primary key default gen_random_uuid(), job_id uuid, helper_id uuid, status text, closed_reason text);
  create table public.notifications (id serial primary key, user_id uuid, title text, message text, type text, link text, job_id uuid);
  create function public.apply_job_denial_consequence(p_uid uuid, p_job uuid, p_note text) returns jsonb language sql as
    $f$ select jsonb_build_object('action', 'none', 'prior_count', 0) $f$;
  create function public.rpc_open_dispute(p_job uuid, p_text text, p_photos text[]) returns uuid language sql as
    $f$ select gen_random_uuid() $f$;
`;
const job = async (db, startsIn) => {
  const at = `(now() + interval '${startsIn}') at time zone 'America/Chicago'`;
  const id = (await db.query(`insert into public.jobs (title, customer_id, helper_id, status, date_needed, start_time, helper_confirmed_at)
    values ('Mow', '${P}', '${A}', 'in_progress', (${at})::date, date_trunc('minute', ${at})::time, now() - interval '2 days') returning id`)).rows[0].id;
  await db.query(`insert into public.applications (job_id, helper_id, status) values ('${id}', '${A}', 'accepted')`);
  return id;
};
const abortAs = async (db, id) => {
  await db.exec(`set request.jwt.claim.sub = '${A}'; set request.jwt.claim.role = 'authenticated'`);
  try { return (await db.query(`select public.helper_abort_job('${id}', 'Car broke down') as r`)).rows[0].r; }
  finally { await db.exec(`reset request.jwt.claim.sub; reset request.jwt.claim.role`); }
};
async function measure(db) {
  const past = await job(db, "-20 minutes");
  const r = await abortAs(db, past);
  const pj = (await db.query(`select status, helper_id, helper_confirmed_at, no_show_reported_at from public.jobs where id = $1`, [past])).rows[0];
  const pa = (await db.query(`select status, closed_reason from public.applications where job_id = $1`, [past])).rows[0];
  const pn = (await db.query(`select message from public.notifications where job_id = $1 and user_id = $2`, [past, P])).rows[0];
  const future = await job(db, "3 hours");
  await abortAs(db, future);
  const fj = (await db.query(`select status, no_show_reported_at from public.jobs where id = $1`, [future])).rows[0];
  const fn = (await db.query(`select message from public.notifications where job_id = $1 and user_id = $2`, [future, P])).rows[0];
  // A job with no start time is never started, late or a no-show on its day (20261102100421, noStartTimeServerRule):
  // its Helpr cancelling on the day is not an after-start cancel. Train audit-highs-1215 follow-up.
  const today = (await db.query(`insert into public.jobs (title, customer_id, helper_id, status, date_needed, start_time, helper_confirmed_at)
    values ('Flex', '${P}', '${A}', 'in_progress', (now() at time zone 'America/Chicago')::date, null, now() - interval '2 days') returning id`)).rows[0].id;
  await db.query(`insert into public.applications (job_id, helper_id, status) values ('${today}', '${A}', 'accepted')`);
  await abortAs(db, today);
  const tj = (await db.query(`select no_show_reported_at from public.jobs where id = $1`, [today])).rows[0];
  return { r, pj, pa, pn, fj, fn, tj };
}

const db = new PGlite();
await db.exec(WORLD + LOCK + OLD_FN);
const before = await measure(db);
check("RED: a cancel after the start leaves no full-refund marker", before.pj.no_show_reported_at === null, JSON.stringify(before.pj));
check("RED: the application closes with no reason", before.pa.closed_reason === null, JSON.stringify(before.pa));
await db.exec(`delete from public.notifications; delete from public.applications; delete from public.jobs;`);
for (let i = 0; i < 3; i++) await db.exec(FIX);
check("applies 3x (replay-safe)", true);
const after = await measure(db);
check("after the start: reopened, no Helpr, no confirmed Helpr", after.pj.status === "open" && after.pj.helper_id === null && after.pj.helper_confirmed_at === null, JSON.stringify(after.pj));
check("after the start: the full-refund marker is stamped", after.pj.no_show_reported_at !== null);
check("after the start: the RPC answers full_refund", after.r.full_refund === true && after.r.outcome === "reopened", JSON.stringify(after.r));
check("after the start: the poster is told every cent comes back", /every cent back, fees included/.test(after.pn.message), after.pn.message);
check("the application closes 'helper_cancelled'", after.pa.status === "rejected" && after.pa.closed_reason === "helper_cancelled", JSON.stringify(after.pa));
check("before the start: no marker, today's words", after.fj.no_show_reported_at === null && /stays protected for whoever you pick next/.test(after.fn.message), JSON.stringify(after.fj));
check("no start time, cancelled on its day: no full-refund marker (the day is not over)", after.tj.no_show_reported_at === null, JSON.stringify(after.tj));
let locked = false;
await db.exec(`set request.jwt.claim.role = 'authenticated'`);
try { await db.query(`update public.jobs set no_show_reported_at = now() where no_show_reported_at is null`); } catch (e) { locked = /no_show_marker_locked/.test(String(e.message)); }
await db.exec(`reset request.jwt.claim.role`);
check("the marker stays locked to any other client write", locked);
if (failures()) process.exit(1);
console.log("helprAbortAfterStartFullRefund: all checks passed");
