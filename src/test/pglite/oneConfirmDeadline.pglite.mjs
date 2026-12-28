#!/usr/bin/env node
/**
 * PGlite proof for 20261228154117 (JWO-03, review of 8858d68e05): the repost, the four notices and the app's card name
 * the same confirm deadline, or none, however late the yes, the move or the outage. Every migration replayed.
 *
 *   node src/test/pglite/oneConfirmDeadline.pglite.mjs         # GREEN
 *   OLD=1 node src/test/pglite/oneConfirmDeadline.pglite.mjs   # RED: the same checks on the database before it
 */
import { readFileSync } from "node:fs";
import { allMigrationsDb, MIGRATIONS_DIR } from "./lib/allMigrations.mjs";
import { confirmDeadlineMs, confirmReposts } from "../../../supabase/functions/_shared/confirmDeadline.ts";

const STAMP = "20261228154117";
const FILE = `${STAMP}_one_confirm_deadline.sql`;
const old = process.env.OLD === "1";
const db = await allMigrationsDb(old ? { before: STAMP } : {});
let fails = 0, checks = 0;
const check = (name, ok, got) => { checks++; if (!ok) fails++; console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : `: got ${JSON.stringify(got)?.slice(0, 600)}`}`); };
const rows = async (sql, params) => (await db.query(sql, params)).rows;
const one = async (sql, params) => Object.values((await rows(sql, params))[0] ?? { x: null })[0];
const quiet = async (sql, params) => { await db.exec("SET session_replication_role = replica"); try { return await db.query(sql, params); } finally { await db.exec("SET session_replication_role = origin"); } };
const as = async (id, sql, params, role = "authenticated") => {
  await db.exec(`SET ROLE ${role}; SET request.jwt.claim.role = '${role}'; SET request.jwt.claim.sub = '${id}'`);
  try { return { rows: await rows(sql, params) }; } catch (e) { return { err: e.message }; } finally { await db.exec("RESET ROLE; RESET request.jwt.claim.role; SET request.jwt.claim.sub = ''"); }
};
if (!old) {
  const sql = readFileSync(MIGRATIONS_DIR + FILE, "utf8");
  for (let i = 0; i < 2; i++) await db.exec(sql);
  check("the migration applies three times, and nothing in it was skipped", !db.skippedStatements.some((s) => s.startsWith(STAMP)), db.skippedStatements.filter((s) => s.startsWith(STAMP)));
}
const uid = (n) => `${String(n).repeat(8)}-0000-4000-8000-000000000000`;
const [POSTER, ELI, OTHER] = [1, 2, 3].map(uid);
const JOB = uid(5);
for (const [id, name] of [[POSTER, "Pat Poster"], [ELI, "Eli Rowe"], [OTHER, "Ola Other"]]) {
  await quiet("INSERT INTO auth.users(id, email, email_confirmed_at) VALUES ($1, $2, now())", [id, `${id.slice(0, 4)}@pglite-proof.dev`]);
  await quiet("INSERT INTO public.profiles(user_id, full_name, email, email_verified) VALUES ($1, $3, $2, true) ON CONFLICT (user_id) DO NOTHING", [id, `${id.slice(0, 4)}@pglite-proof.dev`, name]);
}
const wipe = () => db.exec("SET session_replication_role = replica; DELETE FROM public.job_schedule_change_requests; DELETE FROM public.notifications; DELETE FROM public.applications; DELETE FROM public.jobs; SET session_replication_role = origin");
const local = async (mins) => (await rows("SELECT ((now() + $1::interval) AT TIME ZONE 'America/Chicago')::date::text AS d, to_char(date_trunc('minute',(now() + $1::interval) AT TIME ZONE 'America/Chicago'),'HH24:MI:SS') AS t", [`${mins} minutes`]))[0];
const ago = (m) => (m === null ? null : new Date(Date.now() - m * 60_000).toISOString());
const clock = (ms) => new Date(ms).toLocaleString("en-US", { timeZone: "America/Chicago", weekday: "short", hour: "numeric", minute: "2-digit" }).replace(/,/g, "");
const mk = async (s, offered, accepted, pay = "escrow") => quiet(`INSERT INTO public.jobs(id,title,description,category,budget,location,customer_id,helper_id,status,payment_status,date_needed,start_time,accepted_at,helper_confirmed_at)
  VALUES ($1,'Clean gutters','x','assembly',100,'1 Oak St',$2,$3,'accepted',$4,$5,$6,$7,$8)`, [JOB, POSTER, ELI, pay, s.d, s.t, ago(offered), ago(accepted)]);
/** The outage recent_outage() sees: scheduled runs stop `from` minutes ago and start again `back` minutes ago. */
const outage = async (from, back) => {
  await db.exec("SET session_replication_role = replica; DELETE FROM cron.job_run_details; SET session_replication_role = origin");
  let id = 1;
  for (let m = 180; m >= 0; m -= 5) if (from === null || m >= from || m <= back) await quiet("INSERT INTO cron.job_run_details(runid, status, start_time) VALUES ($1, 'succeeded', now() - $2::interval)", [id++, `${m} minutes`]);
};
const hasCron = !!(await one("SELECT to_regclass('cron.job_run_details')"));
if (!hasCron) await db.exec("CREATE SCHEMA IF NOT EXISTS cron; CREATE TABLE cron.job_run_details(runid bigint, status text, start_time timestamptz)");

// [name, start in, offered ago, accepted ago, moved ago, outage [from, back], what everyone must say]
const CASES = [
  ["booked days ago", 600, 5000, 5000, null, null, "reposts"],
  ["offered 200 minutes ago, yes 5 minutes ago, starts in 140", 140, 200, 5, null, null, "none"],
  ["offered 300 minutes ago, yes 10 minutes ago, starts in 125", 125, 300, 10, null, null, "none"],
  ["offered 300 minutes ago, yes 15 minutes ago, starts in 160", 160, 300, 15, null, null, "reposts"],
  ["hired just now, starts in 170", 170, 5, 5, null, null, "reposts"],
  ["hired just now, starts in 140", 140, 5, 5, null, null, "none"],
  ["booked days ago, moved 5 minutes ago to start in 140", 140, 5000, 5000, 5, null, "none"],
  ["booked days ago, moved 5 minutes ago to start in 175", 175, 5000, 5000, 5, null, "reposts"],
  ["booked days ago, the app was down when the deadline ended", 115, 5000, 5000, null, [60, 2], "reposts"],
  ["booked days ago, the app was down, and an hour more runs into the start", 50, 5000, 5000, null, [90, 2], "none"],
];
for (const [name, start, offered, accepted, moved, down, want] of CASES) {
  await wipe();
  await outage(...(down ?? [null, null]));
  const s = await local(start);
  await mk(s, offered, accepted);
  if (moved !== null) await quiet("INSERT INTO public.job_schedule_change_requests(job_id,requested_by,responder_id,old_date,old_start_time,new_date,new_start_time,status,expires_at,decided_at) VALUES ($1,$2,$3,$4,'06:00',$4,$5,'accepted',now()+interval '1 day',$6)", [JOB, ELI, POSTER, s.d, s.t, ago(moved)]);
  const job = (await rows("SELECT accepted_at, helper_confirmed_at FROM public.jobs WHERE id = $1", [JOB]))[0];
  const mine = old ? { rows: [] } : await as(ELI, "SELECT job_id, due_at FROM public.my_confirm_deadlines()");
  const hire = { accepted_at: job.accepted_at?.toISOString?.() ?? job.accepted_at, helper_confirmed_at: job.helper_confirmed_at?.toISOString?.() ?? job.helper_confirmed_at, confirm_due_at: mine.rows?.[0]?.due_at ? new Date(mine.rows[0].due_at).toISOString() : null };
  const appMs = confirmDeadlineMs(s.d, s.t, hire);
  const app = confirmReposts(appMs, s.d, s.t) ? clock(appMs) : null;
  await one("SELECT public.sweep_dayof_confirm_reminders()");
  const ask = await one("SELECT message FROM notifications WHERE user_id=$1 AND title LIKE 'Still on for%'", [ELI]);
  await as(POSTER, "SELECT public.nudge_confirm($1)", [JOB]);
  const nudge = await one("SELECT message FROM notifications WHERE user_id=$1 AND title='Please confirm'", [ELI]);
  await as(POSTER, "SELECT public.confirm_job_still_on($1)", [JOB]);
  const both = await one("SELECT message FROM notifications WHERE user_id=$1 AND title LIKE '%confirmed the job'", [ELI]);
  await quiet("DELETE FROM public.notifications");
  await one("SELECT public.sweep_confirm_reminders_and_repost()");
  const swept = await one("SELECT message FROM notifications WHERE user_id=$1 AND title IN ('Confirm you''ll be there','Job reposted')", [ELI]);
  const stillBooked = (await one("SELECT status::text FROM public.jobs WHERE id = $1", [JOB])) === "accepted";
  const said = { app, ask, nudge, both, swept };
  const words = [ask, nudge, both, swept].filter(Boolean);
  if (want === "none") {
    check(`${name}: no time and no repost is named anywhere, and it stays booked`,
      app === null && words.length >= 3 && words.every((w) => !/repost/.test(w) && !/ by \w{3},? /.test(w)) && stillBooked, said);
  } else {
    // "Mon 7:00 AM" in every message; the sweep's own ask may not be due yet. confirm_job_still_on writes it its own way.
    const at = app && app.replace(/^\w+ /, "");
    check(`${name}: everyone names ${app}, and the repost`,
      !!app && [ask, nudge, both].every((w) => w?.includes(at) && /reposted to other Helprs/.test(w)) && (!swept || swept.includes(at)) && stillBooked, said);
  }
}

// "You're booked" goes out in the middle of the hire: the yes is now, however old the offer.
await outage(null, null);
for (const [start, offered, named] of [[140, 200, false], [140, 1, false], [170, 1, true], [170, 300, true], [900, 300, true]]) {
  await wipe();
  const s = await local(start);
  await mk(s, offered, null, "held");
  await db.query("UPDATE public.jobs SET payment_status = 'escrow' WHERE id = $1", [JOB]);
  const booked = await one("SELECT message FROM notifications WHERE user_id = $1 AND title = 'You''re booked'", [ELI]);
  const appMs = confirmDeadlineMs(s.d, s.t, { accepted_at: ago(offered), helper_confirmed_at: ago(0) });
  const at = clock(appMs).replace(/^\w+ /, "");
  check(`"You're booked", offered ${offered} minutes ago, starts in ${start}: ${named ? "the card's own time" : "no time"}`,
    !!booked && (named ? booked.includes(at) : !/confirm you'll be there by/.test(booked)), { booked, at });
}

// The clock: midnight, both clock-change weeks, no start time.
if (!old) {
  const off = [];
  let n = 0;
  for (const d of ["2027-03-13", "2027-03-14", "2027-03-15", "2027-11-06", "2027-11-07", "2027-11-08", "2026-12-31", "2027-01-01"]) for (const t of [null, "00:00:00", "01:30:00", "02:30:00", "03:00:00", "09:00:00", "23:45:00"]) {
    await wipe();
    await db.exec("ALTER TABLE public.jobs DROP CONSTRAINT IF EXISTS jobs_start_time_required");
    await mk({ d, t }, 500, 500);
    const r = await one("SELECT due FROM public.job_confirm_rule($1)", [JOB]);
    n++;
    if (+new Date(r) !== confirmDeadlineMs(d, t, { accepted_at: ago(500), helper_confirmed_at: ago(500) })) off.push([d, t]);
  }
  check(`the rule and the app name the same instant on all ${n} days and times`, off.length === 0, off);

  await wipe();
  await mk(await local(600), 5000, 5000);
  check("a stranger gets nobody's deadline", (await as(OTHER, "SELECT * FROM public.my_confirm_deadlines()")).rows?.length === 0);
  check("the poster and the Helpr each get theirs", (await as(POSTER, "SELECT * FROM public.my_confirm_deadlines()")).rows?.length === 1 && (await as(ELI, "SELECT * FROM public.my_confirm_deadlines()")).rows?.length === 1);
  check("someone not signed in can't ask", /permission denied/.test((await as("", "SELECT * FROM public.my_confirm_deadlines()", [], "anon")).err ?? ""));
  check("a member can't ask about any job by its id", /permission denied/.test((await as(ELI, "SELECT * FROM public.job_confirm_rule_at($1, now())", [JOB])).err ?? ""));
}

console.log(`\n${checks - fails}/${checks} passed${fails ? `, ${fails} FAILED` : ""}`);
process.exit(fails ? 1 : 0);
