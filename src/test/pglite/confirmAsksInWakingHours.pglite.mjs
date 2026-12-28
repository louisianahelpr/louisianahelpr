#!/usr/bin/env node
/**
 * PGlite proof for 20261222070104_confirm_asks_in_waking_hours (JOB-623).
 *
 *   PGLITE_DIR=~/.lh-pglite node src/test/pglite/confirmAsksInWakingHours.pglite.mjs
 *   OLD=1 ... runs the body before this migration (RED: the asks at midnight and 3 AM).
 *
 * Runs sweep_confirm_reminders_and_repost every 5 minutes on a moving clock, as its cron does, from the first ask to
 * the repost, and reads when each ask went out in Louisiana.
 */
import { PGlite, readMigration, checker, USERS } from "./seriesWorld.mjs";
import { installClock, newestFunction, onFixedClock, setClock } from "./lib/fixedClock.mjs";

const { P, A } = USERS;
const { check, failures } = checker();
const MIN = 60_000, HOUR = 60 * MIN;
const db = new PGlite();
await installClock(db);
await db.exec(`
  SET TIME ZONE 'UTC';
  create role anon; create role authenticated;
  create table public.jobs (id uuid primary key default gen_random_uuid(), title text default 'Mow', status text default 'accepted',
    customer_id uuid default '${P}', helper_id uuid default '${A}', date_needed date, start_time time, is_group_job boolean default false,
    parent_job_id uuid, response_deadline timestamptz, accepted_at timestamptz, helper_confirmed_at timestamptz,
    helper_dayof_confirmed_at timestamptz, dayof_confirm_reminder_sent_at timestamptz, dayof_unanswered_poster_alert_sent_at timestamptz,
    start_reminder_sent_at timestamptz);
  create table public.notifications (id serial primary key, user_id uuid, title text, message text, type text, link text, job_id uuid,
    created_at timestamptz default public._probe_now());
  create table public.applications (job_id uuid, helper_id uuid, status text, closed_reason text);
  create table public.job_schedule_change_requests (job_id uuid, status text, decided_at timestamptz);
  create table public.backout_notices (id uuid primary key default gen_random_uuid(), user_id uuid, job_id uuid, backout_kind text,
    actor_name text, acknowledged_at timestamptz, created_at timestamptz default now(), last_push_at timestamptz);
  create function public.backout_notice_text(k text, a text, t text, out title text, out message text) language sql as $f$ select 'x'::text, t $f$;
  create function public.job_posted_by_seed(u uuid) returns boolean language sql as $f$ select false $f$;
  create table public.defects (err text);
  create function public.log_cron_defect(text, text, text, jsonb) returns void language sql as $f$ insert into public.defects values ($3) $f$;
`);
if (process.env.OLD) {
  const old = readMigration("20261217110330_dayof_ask_says_today.sql");
  await db.exec(onFixedClock(old.slice(old.indexOf("CREATE OR REPLACE FUNCTION public.sweep_confirm_reminders_and_repost()")).split("$fn$;")[0] + "$fn$;"));
} else {
  for (let i = 0; i < 3; i++) await db.exec(readMigration("20261222070104_confirm_asks_in_waking_hours.sql"));
  await db.exec(newestFunction("recent_outage").stmt); // BDQ-06: no scheduler here, so it answers nothing
  for (const fn of ["job_confirm_rule_at", "job_confirm_rule"]) await db.exec(newestFunction(fn).stmt); // 20261228154117
  await db.exec(onFixedClock(newestFunction("sweep_confirm_reminders_and_repost").stmt));
}

const central = (d) => new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
  .format(new Date(d)).replace(",", "");
/** Every ask the Helpr got for a job on `date` at `time`, hired at `hired`; the first run is a day before the start. */
async function asks(date, time, hired) {
  await db.exec("delete from public.jobs; delete from public.notifications; delete from public.defects");
  const { id, s } = (await db.query(`insert into public.jobs (date_needed, start_time, accepted_at, helper_confirmed_at, dayof_confirm_reminder_sent_at)
    values ($1::date, $2::time, $3::timestamptz, $3::timestamptz, $3::timestamptz)
    returning id, (date_needed + coalesce(start_time, '00:00'::time)) at time zone 'America/Chicago' as s`, [date, time, hired])).rows[0];
  const start = new Date(s).getTime();
  let reposted = null;
  for (let t = Math.max(start - 24 * HOUR, new Date(hired).getTime() + 5 * MIN); t <= start; t += 5 * MIN) {
    await setClock(db, new Date(t).toISOString());
    const r = (await db.query("select public.sweep_confirm_reminders_and_repost() as r")).rows[0].r;
    if (r.reposted) { reposted = central(t); break; }
  }
  const rows = (await db.query(`select created_at from public.notifications where job_id = $1 and title = 'Confirm you''ll be there' order by created_at`, [id])).rows;
  const errs = (await db.query("select err from public.defects")).rows;
  check(`${date} ${time ?? "Flexible"}: no job failed`, errs.length === 0, JSON.stringify(errs[0] ?? ""));
  return { at: rows.map((x) => central(x.created_at)), reposted };
}
const hour = (s) => Number(s.slice(4, 6));
const awake = (list, from = 7) => list.every((s) => hour(s) >= from && hour(s) < 21);
const LONG_AGO = "2026-10-01T15:00:00Z";

const nine = await asks("2026-10-15", "09:00", LONG_AGO);
check("Thu 9 AM job: nothing between 9 PM and 6 AM", awake(nine.at, 6), nine.at.join(", "));
check("Thu 9 AM job: the same 8 asks", nine.at.length === 8, String(nine.at.length));
check("Thu 9 AM job: the last one is in the hour before the 7 AM repost", nine.at.at(-1) === "Thu 06:00" && nine.reposted === "Thu 07:00", `${nine.at.at(-1)} / ${nine.reposted}`);

const flexible = await asks("2026-10-15", null, LONG_AGO);
check("Flexible job (repost 10 PM the day before): only 7 AM to 9 PM", awake(flexible.at), flexible.at.join(", "));
check("Flexible job: the same 8 asks", flexible.at.length === 8 && flexible.reposted === "Wed 22:00", `${flexible.at.length} / ${flexible.reposted}`);

const afternoon = await asks("2026-10-15", "14:00", LONG_AGO);
check("Thu 2 PM job: only 7 AM to 9 PM, the same 8, the last after 11 AM", awake(afternoon.at) && afternoon.at.length === 8 && hour(afternoon.at.at(-1)) === 11, afternoon.at.join(", "));

const dawn = await asks("2026-10-15", "06:00", LONG_AGO);
check("Thu 6 AM job (repost 4 AM): the evening's last ask stands, nobody is woken", awake(dawn.at) && dawn.at.length === 8 && dawn.reposted === "Thu 04:00", `${dawn.at.join(", ")} / ${dawn.reposted}`);

// Hired at 11 PM for 5 AM: no daytime before the 3 AM repost, so the one ask goes at once.
const night = await asks("2026-10-15", "05:00", "2026-10-15T04:00:00Z");
check("hired 11 PM for 5 AM: asked once, right away", night.at.length === 1 && night.at[0] === "Wed 23:05", night.at.join(", "));
// Hired at 10 PM for 10 AM: asked before the 8 AM repost, once at the hire (one daytime hour left) and once in the last hour.
const evening = await asks("2026-10-15", "10:00", "2026-10-15T03:00:00Z");
check("hired 10 PM for 10 AM: asked at the hire and in the last hour, not between", evening.at.join() === "Wed 22:05,Thu 07:00", evening.at.join(", "));

// The fall-back and spring-forward nights: the same count, still in waking hours.
for (const [d, label] of [["2026-11-01", "fall-back"], ["2026-03-08", "spring-forward"]]) {
  const r = await asks(d, "09:00", "2026-01-01T15:00:00Z");
  check(`${label} Sunday 9 AM: waking hours, 7 to 8 asks, the last at 6 AM`, awake(r.at, 6) && r.at.length >= 7 && r.at.length <= 8 && r.at.at(-1) === "Sun 06:00", r.at.join(", "));
}

if (!process.env.OLD) {
  const g = (await db.query(`select bool_or(has_function_privilege(r, f, 'execute')) as any from unnest(array['anon','authenticated']) r,
    unnest(array['public.confirm_ask_waking_time(timestamptz,timestamptz)','public.confirm_ask_is_due(timestamptz,timestamptz,timestamptz,timestamptz)','public.sweep_confirm_reminders_and_repost()']) f`)).rows[0];
  check("no signed-in or anonymous caller can run any of the three", g.any === false, JSON.stringify(g));
}
console.log(failures() ? `\n${failures()} FAILED` : "\nALL PASS");
process.exit(failures() ? 1 : 0);
