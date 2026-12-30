#!/usr/bin/env node
/**
 * PGlite proof for *_backout_reminder_quiet_at_night.sql (owner 2026-12-30, question 32): the back-out reminder is quiet
 * from 9 PM to 8 AM in Louisiana, unless the job starts before 9 AM, and goes on after 8 AM.
 *
 *   node src/test/pglite/backoutReminderQuietAtNight.pglite.mjs                   # GREEN, applied 3x
 *   MUTANT=<name> node src/test/pglite/backoutReminderQuietAtNight.pglite.mjs     # each must FAIL
 *   OLD=1 node src/test/pglite/backoutReminderQuietAtNight.pglite.mjs             # RED: the definition before it
 */
import os from "node:os";
import { readFileSync, readdirSync } from "node:fs";
import { installClock, onFixedClock, setClock } from "./lib/fixedClock.mjs";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const read = (end) => readFileSync(DIR + readdirSync(DIR).find((f) => f.endsWith(end)), "utf8");

let sql = read("_backout_reminder_quiet_at_night.sql");
if (process.env.OLD) {
  const old = read("_backout_notices_visits_and_crews.sql");
  sql = old.slice(old.indexOf("CREATE OR REPLACE FUNCTION public.sweep_backout_notice_reminders()"));
}
const MUTANTS = {
  noNight: ["AND (NOT v_night OR", "AND (true OR"],
  noEarly: ["(j.start_time IS NOT NULL AND j.date_needed + j.start_time < v_early_until)", "false"],
  noTimeIsEarly: ["(j.start_time IS NOT NULL AND j.date_needed + j.start_time < v_early_until)", "(j.date_needed + COALESCE(j.start_time, '00:00'::time) < v_early_until)"],
  sevenAm: ["v_local::time < '08:00'::time", "v_local::time < '07:00'::time"],
  tenPm: ["v_local::time >= '21:00'::time", "v_local::time >= '22:00'::time"],
  utc: ["now() AT TIME ZONE 'America/Chicago';", "now() AT TIME ZONE 'UTC';"],
  endsAtMidnight: ["CASE WHEN j.start_time IS NULL THEN (j.date_needed + 1) + '00:00'::time", "CASE WHEN j.start_time IS NULL THEN j.date_needed + '00:00'::time"],
};
for (const m of (process.env.MUTANT ?? "").split(",").filter(Boolean)) {
  const [from, to] = MUTANTS[m] ?? [];
  if (!from || !sql.includes(from)) throw new Error(`mutant ${m}: anchor not found`);
  sql = sql.replace(from, to);
}

let failures = 0;
const check = (name, ok, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok || !detail ? "" : `  (${detail})`}`); if (!ok) failures++; };
const db = new PGlite();
const q = async (s, a) => (await db.query(s, a)).rows;
await installClock(db);
await db.exec(`
SET TIME ZONE 'UTC';
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE TABLE public.jobs (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), title text DEFAULT 'Mow', status text DEFAULT 'cancelled',
  customer_id uuid, date_needed date, start_time time, parent_job_id uuid);
CREATE TABLE public.notifications (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, type text, title text, message text, link text,
  created_at timestamptz DEFAULT public._probe_now());
CREATE TABLE public.backout_notices (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, job_id uuid, backout_kind text DEFAULT 'poster_cancelled',
  actor_name text DEFAULT 'Sam', acknowledged_at timestamptz, created_at timestamptz, last_push_at timestamptz);
CREATE FUNCTION public.job_reopen_state(j uuid) RETURNS text LANGUAGE sql AS $$ SELECT 'open'::text $$;
CREATE FUNCTION public.backout_notice_text_now(k text, a text, t text, d date, s text) RETURNS TABLE (title text, message text) LANGUAGE sql
  AS $$ SELECT 'Job cancelled. Don''t go.'::text, a || ' cancelled "' || t || '". Don''t go.' $$;
CREATE FUNCTION public.backout_notice_text(k text, a text, t text, d date) RETURNS TABLE (title text, message text) LANGUAGE sql
  AS $$ SELECT * FROM public.backout_notice_text_now(k, a, t, d, NULL) $$;
CREATE FUNCTION public.backout_notice_applies(text, text) RETURNS boolean LANGUAGE sql AS $$ SELECT $2 = 'cancelled' $$;
CREATE FUNCTION public.close_moot_backout_notices(p_job uuid) RETURNS void LANGUAGE sql AS $$ SELECT $$;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO anon, authenticated;
`);
for (let i = 0; i < 3; i++) await db.exec(onFixedClock(sql));
check("applies 3x", true);

const ME = "00000000-0000-0000-0000-0000000000a1";
/** `local` is a Louisiana wall-clock time; the notice was written an hour before, never tapped. */
async function sent(local, day, start, o = {}) {
  await db.exec("DELETE FROM public.jobs; DELETE FROM public.backout_notices; DELETE FROM public.notifications;");
  const at = new Date((await q(`SELECT ($1::timestamp AT TIME ZONE 'America/Chicago') AS t`, [local]))[0].t);
  await setClock(db, at.toISOString());
  const j = (await q(`INSERT INTO public.jobs (customer_id, date_needed, start_time, status) VALUES ($1, $2, $3, $4) RETURNING id`, [ME, day, start, o.status ?? "cancelled"]))[0].id;
  await q(`INSERT INTO public.backout_notices (user_id, job_id, created_at, last_push_at, acknowledged_at) VALUES ($1, $2, $3, $4, $5)`,
    [ME, j, new Date(at - 3_600_000).toISOString(), o.lastPush ? new Date(at - o.lastPush).toISOString() : null, o.tapped ? at.toISOString() : null]);
  const n = (await q(`SELECT public.sweep_backout_notice_reminders() AS n`))[0].n;
  const rows = (await q(`SELECT count(*)::int AS n FROM public.notifications`))[0].n;
  if (n !== rows) throw new Error(`returned ${n} but wrote ${rows}`);
  return n;
}
const is = async (what, want, ...a) => { const got = await sent(...a); check(`${what} -> ${want ? "sent" : "quiet"}`, got === want, `got ${got}`); };

// Summer (CDT) and winter (CST): the hours are Louisiana's, never UTC's.
for (const [d, next] of [["2026-07-14", "2026-07-15"], ["2026-12-14", "2026-12-15"]]) {
  await is(`${d} 8:59 PM, job tomorrow 2 PM`, 1, `${d} 20:59`, next, "14:00");
  await is(`${d} 9:00 PM, job tomorrow 2 PM`, 0, `${d} 21:00`, next, "14:00");
  await is(`${d} 11:30 PM, job tomorrow 2 PM`, 0, `${d} 23:30`, next, "14:00");
  await is(`${next} 3:00 AM, job today 2 PM`, 0, `${next} 03:00`, next, "14:00");
  await is(`${next} 7:59 AM, job today 2 PM`, 0, `${next} 07:59`, next, "14:00");
  await is(`${next} 8:00 AM, job today 2 PM (it goes on)`, 1, `${next} 08:00`, next, "14:00");
  await is(`${d} 9:30 PM, job tomorrow 7 AM`, 1, `${d} 21:30`, next, "07:00");
  await is(`${d} 9:30 PM, job tomorrow 8:59 AM`, 1, `${d} 21:30`, next, "08:59");
  await is(`${d} 9:30 PM, job tomorrow 9 AM`, 0, `${d} 21:30`, next, "09:00");
  await is(`${next} 1:00 AM, job today 7 AM`, 1, `${next} 01:00`, next, "07:00");
  await is(`${next} 1:00 AM, job today 9 AM`, 0, `${next} 01:00`, next, "09:00");
  await is(`${d} 9:30 PM, job tonight 11 PM`, 1, `${d} 21:30`, d, "23:00");
  // Any time that day: never "early"; it goes on in the morning and ends with the day.
  await is(`${d} 3:00 PM, job tomorrow any time`, 1, `${d} 15:00`, next, null);
  await is(`${d} 11:30 PM, job tomorrow any time`, 0, `${d} 23:30`, next, null);
  await is(`${next} 2:00 AM, job today any time`, 0, `${next} 02:00`, next, null);
  await is(`${next} 8:00 AM, job today any time (it goes on)`, 1, `${next} 08:00`, next, null);
  await is(`${next} 8:59 PM, job today any time`, 1, `${next} 20:59`, next, null);
  await is(`${next} 8:00 AM, job was yesterday any time`, 0, `${next} 08:00`, d, null);
}
// What was refused before still is.
await is("tapped Got it, at noon", 0, "2026-12-14 12:00", "2026-12-15", "08:00", { tapped: true });
await is("tapped Got it, at night before a 7 AM job", 0, "2026-12-14 22:00", "2026-12-15", "07:00", { tapped: true });
await is("reminded 90 minutes ago, 7 AM job", 0, "2026-12-14 22:00", "2026-12-15", "07:00", { lastPush: 90 * 60_000 });
await is("the notice no longer applies", 0, "2026-12-14 12:00", "2026-12-15", "08:00", { status: "completed" });
await is("more than 24 hours ahead", 0, "2026-12-14 07:00", "2026-12-15", "08:00");
await is("no date", 0, "2026-12-14 12:00", null, "08:00");
await is("already started", 0, "2026-12-14 12:00", "2026-12-14", "11:00");
const acl = await q(`SELECT has_function_privilege('anon', 'public.sweep_backout_notice_reminders()', 'EXECUTE') a, has_function_privilege('authenticated', 'public.sweep_backout_notice_reminders()', 'EXECUTE') b`);
check("no member can run it", !acl[0].a && !acl[0].b, JSON.stringify(acl));
console.log(failures ? `\n${failures} FAIL` : "\nALL CHECKS PASSED");
process.exit(failures ? 1 : 0);
