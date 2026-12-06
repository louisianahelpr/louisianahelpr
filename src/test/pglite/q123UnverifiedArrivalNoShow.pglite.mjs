#!/usr/bin/env node
/**
 * PGlite proof for 20261206163413_unverified_arrival_keeps_noshow_and_cancel.sql (JOB-254, Jobs deep audit 12-03).
 *
 *   node src/test/pglite/q123UnverifiedArrivalNoShow.pglite.mjs                     # GREEN: applied 3x
 *   NEW_MIGRATION=skip node src/test/pglite/q123UnverifiedArrivalNoShow.pglite.mjs  # RED: the newest earlier bodies
 *
 * World: a jobs table with the arrival stamps, job_tracking, job_continue_days, user_violations, applications and
 * notifications; auth.uid() from a GUC; apply_consequence_ladder and series_release_dates stubbed (the ladder is not
 * under test). Checks: job_work_started() is false for a bare I've arrived claim, a tracker 'arrived' row and (Q423) the
 * poster's own Confirm, true for a verified arrival, a 'working' tracker row, a job being fixed and a set continue day;
 * report_helper_no_show accepts a report on a far claim (and reopens the job), still refuses a verified or confirmed
 * arrival or a Done, and still refuses a claim with a near miss in the last 12 hours (GUARD 0b).
 * pglite from ~/.lh-pglite.
 */
import { PGlite, readMigration, newestFunctionSql } from "./seriesWorld.mjs";

const MIG = "20261206163413_unverified_arrival_keeps_noshow_and_cancel.sql";
const skip = process.env.NEW_MIGRATION === "skip";
const sql = skip
  ? newestFunctionSql("job_work_started", MIG.slice(0, 14)).sql + "\n" + newestFunctionSql("report_helper_no_show", MIG.slice(0, 14)).sql
  : readMigration(MIG);
if (skip) console.log("NEW_MIGRATION=skip: the newest earlier bodies (expect FAILs)");

let fail = 0;
const ok = (cond, label, detail = "") => {
  if (!cond) fail++;
  console.log(`${cond ? "PASS" : "FAIL"}  ${label}${!cond && detail ? `  (${detail})` : ""}`);
};

const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
CREATE TABLE public.jobs (id uuid PRIMARY KEY, title text, customer_id uuid, helper_id uuid, payment_status text,
  date_needed date, start_time time, status text, parent_job_id uuid,
  helper_confirmed_at timestamptz, helper_arrived_at timestamptz, helper_arrival_verified_at timestamptz,
  poster_confirmed_arrival_at timestamptz, helper_completed_at timestamptz, helper_arrival_near_miss_at timestamptz,
  response_deadline timestamptz, helper_dayof_confirmed_at timestamptz, dayof_confirm_reminder_sent_at timestamptz,
  dayof_unanswered_poster_alert_sent_at timestamptz, start_reminder_sent_at timestamptz, no_show_reported_at timestamptz);
CREATE TABLE public.job_tracking (job_id uuid, helper_id uuid, status text);
CREATE TABLE public.job_continue_days (job_id uuid, status text);
CREATE TABLE public.user_violations (user_id uuid, violation_type text, job_id uuid, reported_by uuid);
CREATE TABLE public.applications (job_id uuid, helper_id uuid, status text, closed_reason text);
CREATE TABLE public.notifications (user_id uuid, title text, message text, type text, link text, job_id uuid);
CREATE FUNCTION public.apply_consequence_ladder(p_user uuid, p_violation_type text, p_description text, p_job_id uuid,
  p_prior_count int, p_rungs text[], p_effects text[], p_copy jsonb, p_permanent_requires_review boolean,
  p_suspension_days int, p_clamp_to_worse_status boolean, p_admin_message_format text, p_ban_reason text)
  RETURNS jsonb LANGUAGE plpgsql AS $$ BEGIN
    INSERT INTO public.user_violations (user_id, violation_type, job_id) VALUES (p_user, p_violation_type, p_job_id);
    RETURN jsonb_build_object('action', 'warning', 'prior_count', p_prior_count); END $$;
CREATE FUNCTION public.series_release_dates(a uuid, b uuid, c date[], d text, e text, f uuid) RETURNS date[] LANGUAGE sql AS $$ SELECT ARRAY[]::date[] $$;
`);
const times = skip ? 1 : 3;
for (let i = 1; i <= times; i++) await db.exec(sql);
ok(true, `applied ${times}x`);

const P = "11111111-1111-1111-1111-111111111111";
const H = "22222222-2222-2222-2222-222222222222";
const id = (n) => `00000000-0000-4000-a000-${String(n).padStart(12, "0")}`;
const { d, tm } = (await db.query(`SELECT to_char(now() AT TIME ZONE 'America/Chicago' - interval '1 hour', 'YYYY-MM-DD') AS d,
  to_char(now() AT TIME ZONE 'America/Chicago' - interval '1 hour', 'HH24:MI:SS') AS tm`)).rows[0];
const mk = async (n, cols = {}) => {
  const base = { status: "'in_progress'", helper_confirmed_at: "now() - interval '1 day'", ...cols };
  const keys = Object.keys(base);
  await db.exec(`INSERT INTO public.jobs (id, title, customer_id, helper_id, payment_status, date_needed, start_time, ${keys.join(", ")})
    VALUES ('${id(n)}', 'Job ${n}', '${P}', '${H}', 'escrow', '${d}', '${tm}', ${keys.map((k) => base[k]).join(", ")})`);
};
const claim = "now() - interval '40 minutes'";
await mk(1, { helper_arrived_at: claim }); // far / no-location claim only
await mk(2, { helper_arrived_at: claim, helper_arrival_verified_at: claim }); // GPS verified
await mk(3, { helper_arrived_at: claim, poster_confirmed_arrival_at: claim }); // poster confirmed
await mk(4, { helper_arrived_at: claim, helper_arrival_near_miss_at: claim }); // near miss in the last 12 h
await mk(5, { helper_arrived_at: claim }); // claim + tracker 'arrived'
await db.exec(`INSERT INTO public.job_tracking VALUES ('${id(5)}', '${H}', 'arrived')`);
await mk(6, { helper_arrived_at: claim, helper_arrival_verified_at: claim }); // tracker 'working'
await db.exec(`INSERT INTO public.job_tracking VALUES ('${id(6)}', '${H}', 'working')`);
await mk(7, { status: "'revision_requested'" });
await mk(8, {}); // a set continue day
await db.exec(`INSERT INTO public.job_continue_days VALUES ('${id(8)}', 'set')`);
await mk(9, { helper_arrived_at: claim, helper_completed_at: claim }); // Done
await db.exec(`INSERT INTO public.applications VALUES ('${id(1)}', '${H}', 'accepted', NULL)`);

const started = async (n) => (await db.query(`SELECT public.job_work_started('${id(n)}') AS s`)).rows[0].s;
ok((await started(1)) === false, "JOB-254: a bare I've arrived claim is not work started (poster can still cancel)");
ok((await started(5)) === false, "JOB-254: a tracker 'arrived' row on a claim is not work started");
ok((await started(2)) === true, "a GPS-verified arrival is work started");
ok((await started(3)) === false, "Q423 kept: the poster's own Confirm is never evidence in the poster's cancel");
ok((await started(6)) === true, "a 'working' tracker row is work started");
ok((await started(7)) === true, "a job being fixed is work started");
ok((await started(8)) === true, "a set continue day is work started");

const report = async (n) => {
  try {
    await db.exec(`SELECT set_config('request.jwt.claim.sub', '${P}', false)`);
    await db.query(`SELECT public.report_helper_no_show('${id(n)}')`);
    return { ok: true, err: "" };
  } catch (e) {
    return { ok: false, err: String(e.message ?? e) };
  }
};
const r1 = await report(1);
ok(r1.ok, "JOB-254: a far / no-location claim no longer blocks the poster's No-show", r1.err);
const j1 = (await db.query(`SELECT status, helper_id FROM public.jobs WHERE id = '${id(1)}'`)).rows[0];
ok(j1.status === "open" && j1.helper_id === null, "the report reopens the job as before", JSON.stringify(j1));
const r2 = await report(2);
ok(!r2.ok && /helper_already_arrived/.test(r2.err), "a GPS-verified arrival is still refused", r2.err);
const r3 = await report(3);
ok(!r3.ok && /helper_already_arrived/.test(r3.err), "a poster-confirmed arrival is still refused", r3.err);
const r9 = await report(9);
ok(!r9.ok && /helper_already_arrived/.test(r9.err), "a Helpr who marked it done is still refused", r9.err);
const r4 = await report(4);
ok(!r4.ok && /helper_near_miss_pending/.test(r4.err), "GUARD 0b kept: a claim with a near miss in the last 12 h is refused as near miss", r4.err);

console.log(fail === 0 ? "ALL PASS" : `${fail} FAIL`);
process.exit(fail === 0 ? 0 : 1);
