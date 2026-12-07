#!/usr/bin/env node
/**
 * PGlite proof for 20261206163414_no_show_alert_reaches_hired_helpr.sql (JOB-407, Jobs deep audit 12-03).
 *
 *   node src/test/pglite/q123NoShowAlertHiredHelpr.pglite.mjs                     # GREEN: applied 3x
 *   NEW_MIGRATION=skip node src/test/pglite/q123NoShowAlertHiredHelpr.pglite.mjs  # RED: the newest earlier body (today's)
 *
 * World: stubs of jobs, job_continue_days, group_job_helpers, notifications and log_cron_defect. Seeds a hired job the
 * auto-start cron already moved to in_progress, 31 minutes past its start, and asserts both notices (with job_id, the
 * poster's /posts?job= link and the no-show line). Also: an offeree who never accepted is not asked; an arrived Helpr,
 * a recent near miss and an open SET continue day are skipped; the crew loop still asks a crew; anon and
 * authenticated cannot run the sweep. pglite from ~/.lh-pglite.
 */
import { PGlite, readMigration, newestFunctionSql } from "./seriesWorld.mjs";

const MIG = "20261206163414_no_show_alert_reaches_hired_helpr.sql";
const skip = process.env.NEW_MIGRATION === "skip";
const sql = skip ? newestFunctionSql("sweep_no_show_alerts", MIG.slice(0, 14)).sql : readMigration(MIG);
if (skip) console.log("NEW_MIGRATION=skip: the newest earlier sweep_no_show_alerts (expect FAILs)");

let fail = 0;
const ok = (cond, label, detail = "") => {
  if (!cond) fail++;
  console.log(`${cond ? "PASS" : "FAIL"}  ${label}${!cond && detail ? `  (${detail})` : ""}`);
};

const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
CREATE TABLE public.jobs (id uuid PRIMARY KEY, title text, customer_id uuid, helper_id uuid, date_needed date, start_time time,
  status text, no_show_alert_sent_at timestamptz, is_group_job boolean DEFAULT false, helper_confirmed_at timestamptz,
  helper_arrived_at timestamptz, helper_completed_at timestamptz, helper_arrival_near_miss_at timestamptz);
CREATE TABLE public.job_continue_days (job_id uuid, status text, closed_at timestamptz);
CREATE TABLE public.group_job_helpers (job_id uuid, helper_id uuid, helper_arrived_at timestamptz);
CREATE TABLE public.notifications (id serial, user_id uuid, type text, title text, message text, link text, read boolean, job_id uuid);
CREATE TABLE public.cron_defects (fn text, ref text, msg text);
CREATE FUNCTION public.log_cron_defect(a text, b text, c text, d jsonb) RETURNS void LANGUAGE sql
  AS $$ INSERT INTO public.cron_defects VALUES (a, b, c) $$;
`);
const times = skip ? 1 : 3;
for (let i = 1; i <= times; i++) await db.exec(sql);
ok(true, `applied ${times}x`);

const P = "11111111-1111-1111-1111-111111111111";
const H = "22222222-2222-2222-2222-222222222222";
const O = "33333333-3333-3333-3333-333333333333";
const id = (n) => `00000000-0000-4000-a000-${String(n).padStart(12, "0")}`;
// Start = 31 minutes ago, in Central time (the sweep's own clock).
const { d, tm } = (await db.query(`SELECT to_char(now() AT TIME ZONE 'America/Chicago' - interval '31 minutes', 'YYYY-MM-DD') AS d,
  to_char(now() AT TIME ZONE 'America/Chicago' - interval '31 minutes', 'HH24:MI:SS') AS tm`)).rows[0];
const job = (n, extra = {}) => ({ id: id(n), status: "in_progress", helper: H, confirmed: "now() - interval '1 day'", arrived: "NULL", near: "NULL", group: false, ...extra });
const rows = [
  job(1), // hired, auto-started, not arrived: MUST be asked
  job(2, { status: "accepted", helper: O, confirmed: "NULL" }), // offeree who never accepted: not asked
  job(3, { arrived: "now() - interval '10 minutes'" }), // arrived: not asked
  job(4, { near: "now() - interval '1 hour'" }), // near miss in the last 12 h: not asked
  job(5), // has an open SET continue day: not asked
  job(6, { status: "accepted" }), // hired and still accepted: asked
];
for (const r of rows) {
  await db.exec(`INSERT INTO public.jobs (id, title, customer_id, helper_id, date_needed, start_time, status, helper_confirmed_at,
    helper_arrived_at, helper_arrival_near_miss_at, is_group_job)
    VALUES ('${r.id}', 'Job ${r.id.slice(-1)}', '${P}', '${r.helper}', '${d}', '${tm}', '${r.status}', ${r.confirmed}, ${r.arrived}, ${r.near}, ${r.group})`);
}
await db.exec(`INSERT INTO public.job_continue_days VALUES ('${id(5)}', 'set', NULL)`);
// A crew 31 minutes past its start with one member not arrived: the crew loop still asks.
await db.exec(`INSERT INTO public.jobs (id, title, customer_id, date_needed, start_time, status, is_group_job)
  VALUES ('${id(7)}', 'Crew', '${P}', '${d}', '${tm}', 'in_progress', true);
  INSERT INTO public.group_job_helpers VALUES ('${id(7)}', '${O}', NULL);`);

await db.query(`SELECT public.sweep_no_show_alerts()`);
const notes = (await db.query(`SELECT user_id, title, message, link, job_id FROM public.notifications ORDER BY id`)).rows;
const forJob = (n) => notes.filter((x) => x.job_id === id(n) || (x.link ?? "").endsWith(id(n)));

const one = forJob(1);
ok(one.some((x) => x.user_id === P && x.title === "Has your Helpr arrived?"), "JOB-407: the poster of an auto-started hired job is asked", JSON.stringify(one));
ok(one.some((x) => x.user_id === H && x.title === "Did you start this job?"), "JOB-407: the hired Helpr is asked", JSON.stringify(one));
ok(one.length === 2 && one.every((x) => x.job_id === id(1)), "JOB-407: both rows carry job_id", JSON.stringify(one));
const posterRow = one.find((x) => x.user_id === P);
ok(posterRow?.link === `/posts?job=${id(1)}`, "JOB-407: the poster lands on their own card", posterRow?.link);
ok(/If they don't come, you can report a no-show now\./.test(posterRow?.message ?? ""), "JOB-407: the poster is told No-show is open", posterRow?.message);
ok(one.find((x) => x.user_id === H)?.link === `/jobs?job=${id(1)}`, "JOB-407: the Helpr lands on the job in Working");
ok(forJob(6).length === 2, "JOB-407: a hired job still 'accepted' is asked too", JSON.stringify(forJob(6)));
ok(forJob(2).length === 0, "JOB-407: an offeree who never accepted is not asked", JSON.stringify(forJob(2)));
ok(forJob(3).length === 0, "JOB-407: a Helpr who arrived is not asked");
ok(forJob(4).length === 0, "JOB-407: a recent near miss is not asked");
ok(forJob(5).length === 0, "JOB-407: an open SET continue day is not asked");
ok(forJob(7).some((x) => x.title === "Has your crew arrived?"), "crew loop unchanged: the crew's poster is asked", JSON.stringify(forJob(7)));
const stamped = (await db.query(`SELECT count(*)::int AS n FROM public.jobs WHERE no_show_alert_sent_at IS NOT NULL`)).rows[0].n;
ok(stamped === 3, "each asked job is stamped once (1, 6, crew 7)", String(stamped));
await db.query(`SELECT public.sweep_no_show_alerts()`);
const again = (await db.query(`SELECT count(*)::int AS n FROM public.notifications`)).rows[0].n;
ok(again === notes.length, "a second run asks nobody twice", `${again} vs ${notes.length}`);

for (const role of ["anon", "authenticated"]) {
  let refused = false;
  try { await db.exec(`SET ROLE ${role}; SELECT public.sweep_no_show_alerts();`); } catch { refused = true; }
  await db.exec("RESET ROLE");
  ok(refused, `${role} cannot run the sweep`);
}

console.log(fail === 0 ? "ALL PASS" : `${fail} FAIL`);
process.exit(fail === 0 ? 0 : 1);
