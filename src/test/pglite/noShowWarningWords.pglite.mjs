#!/usr/bin/env node
/**
 * PGlite proof for FTU-0545 (first-time user audit 12-03; 20261204001500_no_show_warning_says_what_it_means).
 *
 *   node src/test/pglite/noShowWarningWords.pglite.mjs                     # GREEN
 *   NEW_MIGRATION=skip node src/test/pglite/noShowWarningWords.pglite.mjs  # RED (20261111213317's body)
 *
 * The REAL report_helper_no_show (marker migration, then the newest body) and the REAL apply_consequence_ladder.
 *   W1 a poster's first no-show report tells the Helpr who reported it, what a warning means and where to write
 *   W2 the words, type and link are exactly create-notification 'no_show_reported''s (so an older app's call is an
 *      exact duplicate)
 *   W3 a report from a different poster still writes the unchanged 7-day restriction notice
 */
import os from "node:os";
import { readFileSync } from "node:fs";
import { installClock, newestFunction, onFixedClock, setClock } from "./lib/fixedClock.mjs";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const skip = process.env.NEW_MIGRATION === "skip";
const mig = (f) => readFileSync(new URL(`../../../supabase/migrations/${f}`, import.meta.url), "utf8");
const MARKER = "20261111213317_no_show_reported_at_marker.sql";
const THIS = "20261204001500_no_show_warning_says_what_it_means.sql";
if (newestFunction("report_helper_no_show").file !== THIS) throw new Error(`report_helper_no_show's newest definition is not ${THIS}`);

const P = "00000000-0000-0000-0000-00000000000a", Q = "00000000-0000-0000-0000-00000000000d", A = "00000000-0000-0000-0000-00000000000b";
const J = "00000000-0000-0000-0000-0000000000f1", J2 = "00000000-0000-0000-0000-0000000000f2";

const db = new PGlite();
await db.exec(`
create role anon; create role authenticated; create role service_role;
create schema auth;
create function auth.uid() returns uuid language sql as $$ select nullif(current_setting('test.uid', true),'')::uuid $$;
create function public.is_server_context() returns boolean language sql as $$ select auth.uid() is null $$;
create table public.jobs (id uuid primary key, customer_id uuid, helper_id uuid, title text, payment_status text, date_needed date, start_time time,
  helper_arrived_at timestamptz, helper_completed_at timestamptz, helper_arrival_near_miss_at timestamptz, helper_confirmed_at timestamptz, status text,
  response_deadline timestamptz, helper_dayof_confirmed_at timestamptz, dayof_confirm_reminder_sent_at timestamptz,
  dayof_unanswered_poster_alert_sent_at timestamptz, start_reminder_sent_at timestamptz, parent_job_id uuid, is_group_job boolean default false);
create table public.applications (id serial primary key, job_id uuid, helper_id uuid, status text, closed_reason text);
create table public.user_violations (id serial primary key, user_id uuid, violation_type text, description text, job_id uuid, action_taken text,
  reported_by uuid, created_at timestamptz default now());
create table public.profiles (user_id uuid primary key, full_name text, email text, ban_status text, auto_suspended_until timestamptz);
insert into public.profiles (user_id, full_name) values ('${A}', 'Eli Robichaux');
create table public.user_bans (user_id uuid, ban_type text, reason text, banned_by uuid);
create table public.user_roles (user_id uuid, role text);
create table public.notifications (id uuid primary key default gen_random_uuid(), user_id uuid, title text not null, message text not null, type text, link text,
  job_id uuid, read boolean default false, created_at timestamptz not null default now());
create function public.series_release_dates(p_parent uuid, p_helper uuid, p_dates date[], p_reason text, p_title text, p_customer uuid)
 returns date[] language sql as $$ select array[]::date[] $$;
`);
await installClock(db);
await db.exec(newestFunction("apply_consequence_ladder").stmt);
for (let i = 0; i < 3; i++) await db.exec(onFixedClock(mig(MARKER)));
if (!skip) for (let i = 0; i < 3; i++) await db.exec(onFixedClock(mig(THIS)));
console.log(skip ? `NEW_MIGRATION=skip: ${MARKER}'s report_helper_no_show` : `${MARKER} then ${THIS} applied 3x`);

let failed = 0;
const ok = (name, cond, extra = "") => { console.log(`${cond ? "PASS" : "FAIL"}  ${name}${cond ? "" : `  ${extra}`}`); if (!cond) failed++; };
const seed = (id, poster) => db.exec(`
  insert into public.jobs (id, customer_id, helper_id, title, payment_status, date_needed, start_time, helper_confirmed_at, status)
    values ('${id}','${poster}','${A}','Mow and Weed Eat','escrow','2026-11-12','09:00', '2026-11-01T00:00:00Z','in_progress');
  insert into public.applications (job_id, helper_id, status) values ('${id}','${A}','accepted');`);
const told = async () => (await db.query(`select title, message, type, link from public.notifications where user_id = $1 order by created_at, title`, [A])).rows;

await setClock(db, "2026-11-12T16:00:00Z"); // 10:00 AM Central, past the 9:30 window
await seed(J, P);
await seed(J2, Q);
await db.exec(`select set_config('test.uid','${P}',false)`);
await db.query(`select public.report_helper_no_show('${J}')`);
const n1 = await told();
// create-notification 'no_show_reported' for a warning, transcribed from _shared/notification-templates.ts.
const want = {
  title: "⚠️ No-show warning",
  message: 'The poster reported you didn\'t show up for "Mow and Weed Eat". This is a warning on your record. If a different poster reports a no-show too, your account is restricted for 7 days. If you were there, email admin@louisianahelpr.com and tell us what happened.',
  type: "job_updates",
  link: "/profile?tab=warnings",
};
ok("W1 the warning says who reported it, what it means and where to write", n1.length === 1 && /didn't show up/.test(n1[0].message) && /restricted for 7 days/.test(n1[0].message) && /admin@louisianahelpr\.com/.test(n1[0].message), JSON.stringify(n1));
ok("W2 its words, type and link are the template's", n1.length === 1 && Object.entries(want).every(([k, v]) => n1[0][k] === v), JSON.stringify(n1));

await db.exec(`select set_config('test.uid','${Q}',false)`);
await db.query(`select public.report_helper_no_show('${J2}')`);
const n2 = (await told()).filter((n) => n.title !== want.title);
ok("W3 a different poster's report writes the unchanged restriction notice", n2.length === 1 && n2[0].title === "⛔ Account restricted for 7 days"
  && n2[0].message === "A second no-show was reported against you. Your account is restricted for 7 days while an admin reviews it. If you think this is wrong, email admin@louisianahelpr.com."
  && n2[0].type === "warning", JSON.stringify(n2));

console.log(failed ? `\n${failed} FAIL` : "\nALL PASS");
process.exit(failed ? 1 : 0);
