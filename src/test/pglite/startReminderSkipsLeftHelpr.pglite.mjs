#!/usr/bin/env node
/**
 * PGlite proof for 20261216234500_start_reminder_names_the_helpr_and_skips_left (JOB-246).
 *
 *   node src/test/pglite/startReminderSkipsLeftHelpr.pglite.mjs                    # GREEN (the migration 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/startReminderSkipsLeftHelpr.pglite.mjs # RED (20260927012241's body)
 *
 *   S1 a confirmed Helpr not yet out: both rows; the poster's reads "Your Helpr"
 *   S2 a Helpr who already tapped On my way: the poster's row only
 *   S3 an offered Helpr who never confirmed: nobody is reminded
 */
import { readFileSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const mig = (f) => readFileSync(new URL(`../../../supabase/migrations/${f}`, import.meta.url).pathname, "utf8");
const cutFn = (file, name) => {
  const sql = mig(file);
  const m = [...sql.matchAll(new RegExp(`CREATE OR REPLACE FUNCTION public\\.${name}\\(`, "g"))].at(-1);
  const open = /\bAS\s+(\$\w*\$)/i.exec(sql.slice(m.index));
  const start = m.index + open.index + open[0].length;
  return sql.slice(m.index, sql.indexOf(open[1], start) + open[1].length) + ";";
};
const skip = process.env.NEW_MIGRATION === "skip";

const db = new PGlite();
await db.exec(`
create role anon; create role authenticated;
create table public.jobs (id uuid primary key, title text, customer_id uuid, helper_id uuid, status text, date_needed date, start_time time,
  start_reminder_sent_at timestamptz, is_group_job boolean default false, helper_confirmed_at timestamptz, helper_on_the_way_at timestamptz,
  helper_arrived_at timestamptz);
create table public.group_job_helpers (job_id uuid, helper_id uuid);
create table public.notifications (id uuid primary key default gen_random_uuid(), user_id uuid, type text, title text, message text, link text,
  read boolean, job_id uuid);
create function public.log_cron_defect(text, text, text, jsonb) returns void language sql as $f$ select $f$;
`);
const body = skip ? cutFn("20260927012241_group_crew_reminders_and_counts.sql", "sweep_job_start_reminders") : null;
if (skip) await db.exec(body);
else for (let i = 0; i < 3; i++) await db.exec(mig("20261216234500_start_reminder_names_the_helpr_and_skips_left.sql"));

const id = (n) => `00000000-0000-0000-0000-0000000000${n}`;
const P = id("a1"), H = id("b1");
const soon = `(now() AT TIME ZONE 'America/Chicago' + interval '20 minutes')`;
const add = (n, extra) => db.exec(`insert into public.jobs (id, title, customer_id, helper_id, status, date_needed, start_time, helper_confirmed_at, helper_on_the_way_at)
  values ('${id(n)}', 'Job ${n}', '${P}', '${H}', 'accepted', (${soon})::date, (${soon})::time, ${extra})`);
await add("01", "now(), null");
await add("02", "now(), now()");
await add("03", "null, null");
await db.query("select public.sweep_job_start_reminders()");

let fail = 0;
const check = (name, ok, got) => { console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : `  got ${JSON.stringify(got)}`}`); if (!ok) fail++; };
const rows = async (n) => (await db.query(`select user_id, message from public.notifications where link = '/jobs/${id(n)}' order by user_id`)).rows;
const r1 = await rows("01");
check("S1 both told; the poster reads 'Your Helpr'", r1.length === 2 && r1.some((r) => r.user_id === P && r.message.includes("Your Helpr should be on the way")), r1);
const r2 = await rows("02");
check("S2 a Helpr already on the way is not told to head out", r2.length === 1 && r2[0].user_id === P, r2);
const r3 = await rows("03");
check("S3 a Helpr who never confirmed: nobody reminded", r3.length === 0, r3);

console.log(fail ? `\n${fail} FAIL` : "\nALL PASS");
process.exit(fail ? 1 : 0);
