#!/usr/bin/env node
/**
 * Fixed-clock PGlite proof for sweep_come_back_reminders (JWO-07, 20261228101502): an agreed come-back is reminded on the
 * edges of its two windows and not 1 ms outside them, on an ordinary day and on both 2026 clock-change days.
 *   2 hours before the start, for 30 minutes: the Helpr and the poster
 *   7 PM, or 2 hours after a late start, for 3 hours: both are asked whether it was finished
 *   no start time: counted from 10 AM (so the first one goes at 8 AM)
 *
 *   node src/test/pglite/comeBackReminderClock.pglite.mjs     (pglite is loaded from ~/.lh-pglite)
 */
import os from "node:os";
import { installClock, newestFunction, onFixedClock, setClock } from "./lib/fixedClock.mjs";

const { PGlite } = await import(`${process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`}/node_modules/@electric-sql/pglite/dist/index.js`);
const db = new PGlite();
const q = async (sql, params) => (await db.query(sql, params)).rows;
let checks = 0, fails = 0;
const check = (name, ok, got) => { checks++; if (!ok) fails++; console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : `  got ${JSON.stringify(got)}`}`); };

await installClock(db);
await db.exec(`
SET TIME ZONE 'UTC';
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE TABLE public.jobs (id uuid PRIMARY KEY, title text, status text, customer_id uuid, helper_id uuid, is_group_job boolean,
  date_needed date, start_time time, helper_completed_at timestamptz);
CREATE TABLE public.job_schedule_change_requests (id uuid PRIMARY KEY, job_id uuid, new_date date, new_start_time time, status text, decided_at timestamptz);
CREATE TABLE public.refund_requests (schedule_change_id uuid);
CREATE TABLE public.notifications (user_id uuid, job_id uuid, title text, message text, type text, link text, created_at timestamptz DEFAULT public._probe_now());
`);
const { stmt } = newestFunction("sweep_come_back_reminders");
const fixed = onFixedClock(stmt);
check("every clock read is on the fixed clock", !/\bnow\s*\(\s*\)/i.test(fixed) && /_probe_now\(\)/.test(fixed));
for (let i = 0; i < 3; i++) await db.exec(fixed);

const [JOB, CHANGE, POSTER, HELPR] = [1, 2, 3, 4].map((n) => `00000000-0000-4000-8000-00000000000${n}`);
const MIN = 60_000, HOUR = 60 * MIN;
/** The instant of a Central wall-clock time, read from Postgres itself. */
const at = async (day, time) => new Date((await q("SELECT ($1::date + $2::time) AT TIME ZONE 'America/Chicago' AS t", [day, time]))[0].t).getTime();
/** How many notices one run sends at `ms` for a come-back on `day` at `start` (null: any time that day). */
async function sent(ms, day, start) {
  await db.exec("DELETE FROM public.jobs; DELETE FROM public.job_schedule_change_requests; DELETE FROM public.refund_requests; DELETE FROM public.notifications");
  await setClock(db, new Date(ms).toISOString());
  await q("INSERT INTO public.jobs VALUES ($1, 'Clean gutters', 'in_progress', $2, $3, false, $4, $5, NULL)", [JOB, POSTER, HELPR, day, start]);
  await q("INSERT INTO public.job_schedule_change_requests VALUES ($1, $2, $3, $4, 'accepted', $5)", [CHANGE, JOB, day, start, new Date(ms - 48 * HOUR).toISOString()]);
  await q("INSERT INTO public.refund_requests VALUES ($1)", [CHANGE]);
  return Number((await q("SELECT public.sweep_come_back_reminders() AS n"))[0].n);
}

// An ordinary Monday, the day the clocks go back, and the day they go forward.
for (const day of ["2026-10-12", "2026-11-01", "2026-03-08"]) {
  for (const [label, start, from] of [["10 AM", "10:00", "10:00"], ["any time", null, "10:00"], ["8 PM", "20:00", "20:00"]]) {
    const starts = await at(day, from);
    const evening = Math.max(await at(day, "19:00"), starts + 2 * HOUR);
    for (const [edge, ms, want] of [
      ["1 ms before the 2-hour mark", starts - 2 * HOUR - 1, 0], ["at the 2-hour mark", starts - 2 * HOUR, 2],
      ["1 ms before 90 minutes", starts - 90 * MIN - 1, 2], ["at 90 minutes", starts - 90 * MIN, 0],
      ["1 ms before the evening", evening - 1, 0], ["at the evening", evening, 2],
      ["1 ms before the evening's 3 hours end", evening + 3 * HOUR - 1, 2], ["when they end", evening + 3 * HOUR, 0],
    ]) {
      const got = await sent(ms, day, start);
      check(`${day}, ${label}: ${edge} -> ${want}`, got === want, got);
    }
  }
}
console.log(`\n${checks - fails}/${checks} passed${fails ? `, ${fails} FAILED` : ""}`);
process.exit(fails ? 1 : 0);
