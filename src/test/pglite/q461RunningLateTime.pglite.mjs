#!/usr/bin/env node
/**
 * PGlite proof for *_q4_61_running_late_counts_from_the_start.sql (fix queue 12-03 Q4-61, JOB-610 review): the
 * "They expect to arrive around <time>" in helper_running_late's notice counts from the job's start time, not from
 * the moment the Helpr taps. The sheet is offered all day on the job day, so a tap at 8:00 AM for a 2:00 PM job said
 * "around 8:20 AM". Now: arrival = GREATEST(now(), start) + n minutes; a job with no start time gets no arrival time.
 *
 *   node src/test/pglite/q461RunningLateTime.pglite.mjs                    # GREEN, the migration applied 3x
 *   NEW_MIGRATION=skip node src/test/pglite/q461RunningLateTime.pglite.mjs # RED: the 20261209214119 body (now() + n)
 *   MUTANT=<name> node src/test/pglite/q461RunningLateTime.pglite.mjs      # each must FAIL
 *
 * The real objects, read from the migrations (never retyped): helper_running_late (the newest before this fix, then
 * the fix). Stubbed, and said so: auth.uid() (a setting), member_display_name ("First L."). Tables trimmed to what
 * the function reads. now() is the real clock, so every start time below is built from now() in Louisiana time and
 * the expected time is read back the same way.
 */
import { readdirSync } from "node:fs";
import { PGlite, readMigration, newestFunctionSql, checker } from "./seriesWorld.mjs";

const FILE = readdirSync(new URL("../../../supabase/migrations/", import.meta.url).pathname).find((f) => f.endsWith("_q4_61_running_late_counts_from_the_start.sql"));
if (!FILE) throw new Error("migration *_q4_61_running_late_counts_from_the_start.sql not found");
const VERSION = FILE.slice(0, 14);
let FIX = readMigration(FILE);
const MUTANTS = {
  // counts from the tap again
  fromnow: ["GREATEST(now(), v_start) + make_interval(mins => p_minutes)", "now() + make_interval(mins => p_minutes)"],
  // counts from the start even after it passed
  fromstart: ["GREATEST(now(), v_start) + make_interval(mins => p_minutes)", "v_start + make_interval(mins => p_minutes)"],
  // the start read as UTC, not Louisiana time
  utc: ["(v_job.date_needed + v_job.start_time) AT TIME ZONE 'America/Chicago'", "(v_job.date_needed + v_job.start_time) AT TIME ZONE 'UTC'"],
  // no start time: still names an arrival time (from now)
  nostart: ["  IF v_job.start_time IS NOT NULL THEN\n", "  IF true THEN\n"],
};
const MODE = process.env.NEW_MIGRATION ?? "";
for (const m of (process.env.MUTANT ?? "").split(",").filter(Boolean)) {
  const [from, to] = MUTANTS[m] ?? [];
  if (!from || !FIX.includes(from)) throw new Error(`mutant ${m}: anchor not found`);
  FIX = FIX.replace(from, to);
  console.log(`MUTANT=${m} (expect FAILs)`);
}
if (MODE) console.log(`NEW_MIGRATION=${MODE}: before the fix (expect FAILs)`);
const { check, failures } = checker();

const P = "a0000000-0000-4000-8000-000000000001"; // poster
const H = "a0000000-0000-4000-8000-000000000002"; // hired Helpr
const LATER = "b0000000-0000-4000-8000-000000000001"; // starts 6 hours from now
const PASSED = "b0000000-0000-4000-8000-000000000002"; // started an hour ago
const NOSTART = "b0000000-0000-4000-8000-000000000003"; // no start time

const before = newestFunctionSql("helper_running_late", VERSION);
const db = new PGlite();
const q = async (sql, args) => (await db.query(sql, args)).rows;
// Louisiana wall-clock time of now() + an offset, as the job row stores it (date_needed date, start_time time).
const local = (offset) => `((now() + interval '${offset}') AT TIME ZONE 'America/Chicago')`;
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.uid', true), '')::uuid $$;
CREATE TABLE public.jobs (id uuid PRIMARY KEY, customer_id uuid, helper_id uuid, status text, title text, date_needed date, start_time time);
CREATE TABLE public.group_job_helpers (job_id uuid, helper_id uuid);
CREATE TABLE public.messages (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), job_id uuid, sender_id uuid NOT NULL, receiver_id uuid,
  content text NOT NULL, read boolean NOT NULL DEFAULT false, is_system boolean NOT NULL DEFAULT false);
CREATE TABLE public.notifications (id uuid primary key default gen_random_uuid(), user_id uuid, title text not null, message text not null,
  type text, link text, job_id uuid, read boolean default false);
CREATE TABLE public.profiles (user_id uuid, full_name text);
CREATE FUNCTION public.member_display_name(p_full text, p_fallback text) RETURNS text LANGUAGE sql AS $$
  SELECT COALESCE(NULLIF(split_part(btrim(p_full),' ',1),'') || COALESCE(' ' || NULLIF(left(split_part(btrim(p_full),' ',2),1),'') || '.', ''), p_fallback) $$;
INSERT INTO public.profiles VALUES ('${P}', 'Jane Doe'), ('${H}', 'Yusef Bell');
INSERT INTO public.jobs VALUES
  ('${LATER}', '${P}', '${H}', 'accepted', 'Mow the yard', ${local("6 hours")}::date, date_trunc('minute', ${local("6 hours")})::time),
  ('${PASSED}', '${P}', '${H}', 'in_progress', 'Rake leaves', ${local("-1 hour")}::date, date_trunc('minute', ${local("-1 hour")})::time),
  ('${NOSTART}', '${P}', '${H}', 'accepted', 'Wash the car', ${local("0 hours")}::date, NULL);
${before.sql}
`);
console.log(`real chain: ${before.file}`);
if (MODE !== "skip") for (let i = 0; i < 3; i++) await db.exec(FIX);

const as = async (uid, sql, args) => {
  await db.exec(`SET request.uid = '${uid}'`);
  try { await db.query(sql, args); return "ok"; } catch (e) { return e.message; } finally { await db.exec(`RESET request.uid`); }
};
const fmt = (expr) => `to_char(${expr}, 'FMHH12:MI AM')`;
const notice = async (job) => (await q(`SELECT message FROM public.notifications WHERE job_id = $1`, [job]))[0]?.message ?? "";

// 1. A tap hours before the start: arrival = start + n (the finding: 8:00 AM tap, 2:00 PM job, "around 8:20 AM").
const want1 = (await q(`SELECT ${fmt(`date_trunc('minute', ${local("6 hours")}) + interval '20 minutes'`)} t`))[0].t;
const r1 = await as(H, `SELECT public.helper_running_late($1, 20)`, [LATER]);
const m1 = await notice(LATER);
check("JOB-610: a tap hours before the start counts from the start (start + 20 min)", r1 === "ok"
  && m1 === `Yusef B. is running about 20 min late on "Mow the yard". They expect to arrive around ${want1}.`, `${r1} | ${m1} | want ${want1}`);

// 2. A tap after the start: arrival = now + n. The clock can tick over a minute between the call and the read.
const lo = (await q(`SELECT ${fmt(`${local("0 hours")} + interval '10 minutes'`)} t`))[0].t;
const r2 = await as(H, `SELECT public.helper_running_late($1, 10)`, [PASSED]);
const hi = (await q(`SELECT ${fmt(`${local("0 hours")} + interval '10 minutes'`)} t`))[0].t;
const m2 = await notice(PASSED);
const said2 = /around (\d{1,2}:\d{2} [AP]M)\.$/.exec(m2)?.[1];
check("JOB-610: a tap after the start counts from now (now + 10 min)", r2 === "ok" && (said2 === lo || said2 === hi)
  && m2.startsWith('Yusef B. is running about 10 min late on "Rake leaves". They expect'), `${r2} | ${m2} | want ${lo}/${hi}`);

// 3. No start time: nothing to count from, so no arrival time is named.
const r3 = await as(H, `SELECT public.helper_running_late($1, 30)`, [NOSTART]);
const m3 = await notice(NOSTART);
check("JOB-610: a job with no start time names no arrival time", r3 === "ok"
  && m3 === 'Yusef B. is running about 30 min late on "Wash the car".', `${r3} | ${m3}`);

// The rest of the RPC is unchanged: the chat row, the notice's title, type and link, who may call it.
const rows = await q(`SELECT count(*)::int n FROM public.messages WHERE content LIKE 'Running about % minutes late. Sorry for the wait.'`);
check("JOB-610: each tap still sends the chat row", rows[0].n === 3, String(rows[0].n));
const meta = await q(`SELECT DISTINCT title, type FROM public.notifications`);
check("JOB-610: still the 'Running late' job_updates notice", meta.length === 1 && meta[0].title === "Running late" && meta[0].type === "job_updates", JSON.stringify(meta));
const acl = (await q(`SELECT proacl::text a FROM pg_proc WHERE proname = 'helper_running_late'`))[0]?.a ?? "";
check("JOB-610: EXECUTE for signed-in members only, never anon or PUBLIC", /authenticated=X/.test(acl) && !/anon=X|(^|[{,])=X/.test(acl), acl);

console.log(failures() ? `\n${failures()} FAILED` : "\nALL PASS");
process.exit(failures() ? 1 : 0);
