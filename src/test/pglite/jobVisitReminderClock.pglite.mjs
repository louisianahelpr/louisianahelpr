#!/usr/bin/env node
/**
 * Fixed-clock PGlite proof for "sweep_job_visit_reminders" (migration 20261209235000_job_visits;
 * Q1357 sweepClockProofs).
 *
 *   node src/test/pglite/jobVisitReminderClock.pglite.mjs
 *
 * pglite is not a dependency (CLAUDE.md): loaded from ~/.lh-pglite (PGLITE_DIR).
 * The sweep's NEWEST body runs with every now() pointed at public._probe_now()
 * (src/test/pglite/lib/fixedClock.mjs) and is called with NO p_now, as the cron calls it,
 * so each edge of its window is tested 1 minute either side (written and run 2026-12-09: 9 PASS):
 *   - the 2-hour edge: exactly 2 h before an accepted visit both sides are reminded,
 *     2 h 1 min before nobody is (`v_now >= visit_at - 2 h`);
 *   - the late edge: 86 min before still sends, 85 min before sends nothing
 *     (`v_now < visit_at - 85 min`);
 *   - never twice: a second run inside the window sends nothing (job_visit_reminder_sends).
 * Stubbed, and said so: the jobs / profiles / user_blocks / notifications columns the sweep reads, and
 * member_display_name ("First L."). job_visit_first_name, job_visit_member_banned and job_visit_pair_blocked are the
 * migrations' own. The behaviour proof (per-type opt-out, block, ban, grants) is
 * src/test/jobVisits1209/jobVisits.pglite.mjs.
 */
import os from "node:os";
import { installClock, newestFunction, onFixedClock, setClock } from "./lib/fixedClock.mjs";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);

let failures = 0;
const check = (name, ok, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
  if (!ok) failures++;
};

const U = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const POSTER = U(1), HELPR1 = U(2), HELPR2 = U(3);
const JOB = U(101);
const T1 = "2031-06-10T18:00:00.000Z"; // visit 1
const T2 = "2031-06-11T18:00:00.000Z"; // visit 2
const MIN = 60_000;
const before = (iso, mins) => new Date(Date.parse(iso) - mins * MIN).toISOString();

const db = new PGlite();
await db.exec(`create role anon; create role authenticated; create role service_role;`);
await installClock(db);
await setClock(db, "2031-06-01T00:00:00.000Z");
await db.exec(`
  create table public.jobs (id uuid primary key, title text, customer_id uuid, status text);
  create table public.profiles (user_id uuid primary key, full_name text, ban_status text, auto_suspended_until timestamptz,
    under_13_blocked_at timestamptz);
  create table public.user_blocks (blocker_id uuid, blocked_id uuid);
  create table public.notifications (id serial primary key, user_id uuid, job_id uuid, title text, message text, type text, link text);
  create function public.member_display_name(p_full text, p_x text) returns text language sql immutable as
    $$ select coalesce(p_full, '') $$;
  create table public.job_visits (id uuid primary key default gen_random_uuid(), job_id uuid, helper_id uuid,
    slots timestamptz[], status text, visit_at timestamptz);
  create table public.job_visit_reminder_sends (visit_id uuid, kind text, sent_at timestamptz, primary key (visit_id, kind));
`);
for (const fn of ["job_visit_first_name", "job_visit_member_banned", "job_visit_pair_blocked"]) {
  await db.exec(newestFunction(fn).stmt);
}
const sweepDef = newestFunction("sweep_job_visit_reminders");
check("the sweep is read from the job visits migration", /job_visits/.test(sweepDef.file), sweepDef.file);
await db.exec(onFixedClock(sweepDef.stmt));

await db.exec(`
  insert into public.jobs values ('${JOB}', 'Fix the fence', '${POSTER}', 'open');
  insert into public.profiles (user_id, full_name) values ('${POSTER}', 'Pat Poster'), ('${HELPR1}', 'Cora Helpr'), ('${HELPR2}', 'Eli Helpr');
  insert into public.job_visits (job_id, helper_id, slots, status, visit_at) values
    ('${JOB}', '${HELPR1}', array['${T1}'::timestamptz], 'accepted', '${T1}'),
    ('${JOB}', '${HELPR2}', array['${T2}'::timestamptz], 'accepted', '${T2}');
`);
const sweepAt = async (iso) => {
  await setClock(db, iso);
  return (await db.query(`select public.sweep_job_visit_reminders() as n`)).rows[0].n;
};
const reminded = async (uid) =>
  (await db.query(`select count(*)::int as n from public.notifications where user_id = $1 and title = 'Visit in 2 hours'`, [uid])).rows[0].n;

check("2 h 1 min before visit 1: no reminder", (await sweepAt(before(T1, 121))) === 0);
check("exactly 2 h before visit 1: the Helpr and the poster are reminded", (await sweepAt(before(T1, 120))) === 2);
check("visit 1: the Helpr has one reminder", (await reminded(HELPR1)) === 1);
check("never twice: a second run inside the window sends nothing", (await sweepAt(before(T1, 100))) === 0);
check("85 min before visit 2 (the window closed): nothing", (await sweepAt(before(T2, 85))) === 0);
check("86 min before visit 2 (still inside): both are reminded", (await sweepAt(before(T2, 86))) === 2);
check("visit 2: the Helpr has one reminder", (await reminded(HELPR2)) === 1);
check("the poster has one reminder per visit", (await reminded(POSTER)) === 2);

console.log(failures ? `\n${failures} FAILED` : "\nALL PASS");
process.exit(failures ? 1 : 0);
