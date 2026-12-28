#!/usr/bin/env node
/**
 * PGlite proof for 20261228101502 (audit 2026-12-27, JWO-02, 03, 05, 07, 19, 22, 24, 25, 32, 33), every migration replayed.
 *
 *   node src/test/pglite/jobDayNoticesOneRule.pglite.mjs         # GREEN
 *   OLD=1 node src/test/pglite/jobDayNoticesOneRule.pglite.mjs   # RED: the same checks on the database before it
 */
import { readFileSync } from "node:fs";
import { allMigrationsDb, MIGRATIONS_DIR } from "./lib/allMigrations.mjs";

const STAMP = "20261228101502";
const FILE = `${STAMP}_job_day_notices_one_rule.sql`;
const old = process.env.OLD === "1";
const db = await allMigrationsDb(old ? { before: STAMP } : {});
let fails = 0, checks = 0;
const check = (name, ok, got) => { checks++; if (!ok) fails++; console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : `: got ${JSON.stringify(got)?.slice(0, 500)}`}`); };
const rows = async (sql, params) => (await db.query(sql, params)).rows;
const one = async (sql, params) => Object.values((await rows(sql, params))[0] ?? { x: null })[0];
const attempt = async (sql, params) => { try { return { rows: await rows(sql, params) }; } catch (e) { return { err: e.message }; } };
const uid = (n) => `${String(n).repeat(8)}-0000-4000-8000-000000000000`;
const [POSTER, ELI, MAYA, SAM] = [1, 2, 3, 4].map(uid);
const [JOB, PARENT, CREW] = [5, 6, 7].map(uid);
if (!old) {
  const sql = readFileSync(MIGRATIONS_DIR + FILE, "utf8");
  for (let i = 0; i < 2; i++) await db.exec(sql);
  check("the migration applies three times", true);
  check("nothing in it was skipped", !db.skippedStatements.some((s) => s.startsWith(STAMP)), db.skippedStatements.filter((s) => s.startsWith(STAMP)));
}
await db.exec("SET session_replication_role = replica");
for (const [id, name] of [[POSTER, "Lexi Poster"], [ELI, "Eli Rowe"], [MAYA, "Maya Tate"], [SAM, "Sam Usher"]]) {
  await db.query("INSERT INTO auth.users(id, email, email_confirmed_at) VALUES ($1, $2, now())", [id, `${id.slice(0, 4)}@pglite-proof.dev`]);
  await db.query("INSERT INTO public.profiles(user_id, full_name, email, email_verified) VALUES ($1, $3, $2, true) ON CONFLICT (user_id) DO NOTHING", [id, `${id.slice(0, 4)}@pglite-proof.dev`, name]);
}
await db.exec("SET session_replication_role = origin");
const quiet = async (sql, params) => { await db.exec("SET session_replication_role = replica"); try { return await db.query(sql, params); } finally { await db.exec("SET session_replication_role = origin"); } };
const wipe = () => quiet("DELETE FROM public.notifications").then(() => db.exec(`SET session_replication_role = replica;
  DELETE FROM public.refund_requests; DELETE FROM public.job_schedule_change_requests; DELETE FROM public.group_job_helpers; DELETE FROM public.helpr_start_reminder_sends;
  DELETE FROM public.series_visit_holds; DELETE FROM public.user_violations; DELETE FROM public.applications; DELETE FROM public.jobs; SET session_replication_role = origin`));
/** A job whose start is `startsIn` from now, Louisiana time, hired `hiredAgo` ago. */
const job = async (id, startsIn, hiredAgo, extra = {}) => {
  const row = { id, title: "Clean gutters", description: "x", category: "assembly", budget: 100, location: "1 Oak St", customer_id: POSTER, helper_id: ELI, status: "accepted", payment_status: "escrow", ...extra };
  const cols = Object.keys(row);
  await quiet(`INSERT INTO public.jobs(${cols.join(",")}, date_needed, start_time, helper_confirmed_at, accepted_at)
    VALUES (${cols.map((_, i) => `$${i + 1}`).join(",")}, ((now() + $${cols.length + 1}::interval) AT TIME ZONE 'America/Chicago')::date, date_trunc('minute', (now() + $${cols.length + 1}::interval) AT TIME ZONE 'America/Chicago')::time,
      now() - $${cols.length + 2}::interval, now() - $${cols.length + 2}::interval)`, [...Object.values(row), startsIn, hiredAgo]);
};
const slot = (h, over = {}) => {
  const row = { job_id: CREW, helper_id: h, status: "accepted", share_cents: 5000, ...over };
  const cols = Object.keys(row);
  return quiet(`INSERT INTO public.group_job_helpers(${cols.join(",")}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(",")})`, Object.values(row));
};
const ago = (h) => new Date(Date.now() - h * 3_600_000).toISOString();
const notices = (user) => rows("SELECT title, message FROM public.notifications WHERE user_id = $1 ORDER BY created_at", [user]);
const said = async (user, title) => (await notices(user)).filter((n) => n.title === title).map((n) => n.message);
const as = async (id, sql, params) => {
  await db.exec(`SET ROLE authenticated; SET request.jwt.claim.role = 'authenticated'; SET request.jwt.claim.sub = '${id}'`);
  try { return await attempt(sql, params); } finally { await db.exec("RESET ROLE; RESET request.jwt.claim.role; SET request.jwt.claim.sub = ''"); }
};
const dayof = () => one("SELECT public.sweep_dayof_confirm_reminders()");
const ASK = /^Still on for (today|tomorrow)\?$/;
const ask = async (u) => (await notices(u)).filter((n) => ASK.test(n.title)).map((n) => n.message)[0] ?? "";

// ── JWO-02: a visit of a repeating job is never promised a repost ──
await wipe();
await job(PARENT, "-20 days", "30 days", { status: "completed", helper_id: ELI });
await job(JOB, "10 hours", "5 days", { parent_job_id: PARENT });
await dayof();
check("visit: the Helpr is asked to confirm by a time, with no repost", /Tap to confirm you'll be there by \w+ \d+:\d\d [AP]M\.$/.test(await ask(ELI)), await ask(ELI));
const visitWarn = await said(POSTER, "Your Helpr hasn't confirmed yet");
check("visit: the poster is told they're still booked, never that we repost it", visitWarn.length === 1 && /They're still booked\. Message Eli from the job/.test(visitWarn[0]) && !/repost/.test(visitWarn[0]), visitWarn);
await quiet("UPDATE public.notifications SET created_at = now() - interval '9 hours'");
await quiet("UPDATE public.jobs SET start_time = date_trunc('minute', (now() + interval '80 minutes') AT TIME ZONE 'America/Chicago')::time, date_needed = ((now() + interval '80 minutes') AT TIME ZONE 'America/Chicago')::date WHERE id = $1", [JOB]);
await dayof();
const again = await said(ELI, "Confirm you'll be there");
check("visit: close to the start the Helpr is asked again", again.length === 1 && !/repost/.test(again[0]), again);
await dayof();
check("visit: but not twice inside 30 minutes", (await said(ELI, "Confirm you'll be there")).length <= 1);

// ── JWO-03: someone hired close to the start ──
await wipe();
await job(JOB, "80 minutes", "5 minutes");
await dayof();
check("hired 85 minutes before: no deadline is named, and no repost", /Tap to confirm you'll be there\.$/.test(await ask(ELI)), await ask(ELI));
check("the poster is not warned in the first hour after the hire", (await said(POSTER, "Your Helpr hasn't confirmed yet")).length === 0);
await quiet("UPDATE public.jobs SET helper_confirmed_at = now() - interval '61 minutes', accepted_at = now() - interval '61 minutes' WHERE id = $1", [JOB]);
await dayof();
const lateWarn = await said(POSTER, "Your Helpr hasn't confirmed yet");
check("an hour on, the poster is told to message them, not that it reposts", lateWarn.length === 1 && /still booked/.test(lateWarn[0]) && !/repost/.test(lateWarn[0]), lateWarn);
await quiet("DELETE FROM public.notifications");
await as(POSTER, "SELECT public.nudge_confirm($1)", [JOB]);
const nudge = (await said(ELI, "Please confirm"))[0] ?? "";
check("the Nudge names no deadline either", /Tap Confirm so they know you're coming\.$/.test(nudge), nudge);

await wipe();
await job(JOB, "10 hours", "3 days");
await dayof();
check("an ordinary booking still says when, and that it reposts", /by \w+ \d+:\d\d [AP]M, or the job is reposted to other Helprs\.$/.test(await ask(ELI)), await ask(ELI));
check("...and so does the poster's warning", /we'll repost your job/.test((await said(POSTER, "Your Helpr hasn't confirmed yet"))[0] ?? ""));

// The one rule answers as the repost sweep acts, over a grid of hires.
if (!old) {
  const off = [];
  for (const start of ["100 minutes", "115 minutes", "119 minutes", "4 hours"]) for (const hired of ["10 minutes", "61 minutes", "3 hours", "3 days"]) for (const visit of [false, true]) {
    await wipe();
    if (visit) await job(PARENT, "-20 days", "30 days", { status: "completed" });
    await job(JOB, start, hired, visit ? { parent_job_id: PARENT } : {});
    const rule = (await rows("SELECT due <= now() AND reposts AS now_due FROM public.job_confirm_rule($1)", [JOB]))[0];
    await one("SELECT public.sweep_confirm_reminders_and_repost()");
    const reposted = (await one("SELECT status::text FROM public.jobs WHERE id = $1", [JOB])) === "open";
    if (reposted !== rule.now_due) off.push({ start, hired, visit, reposted, rule });
  }
  check("job_confirm_rule and the repost sweep agree on all 32 hires", off.length === 0, off);
  const anon = await as(ELI, "SELECT * FROM public.job_confirm_rule($1)", [JOB]);
  check("a member can't call the rule", /permission denied/.test(anon.err ?? ""), anon);
}

// ── JWO-25: start reminders ──
const startSweeps = async () => { await one("SELECT public.sweep_helpr_start_reminders()"); await one("SELECT public.sweep_job_start_reminders()"); };
await wipe();
await job(JOB, "119 minutes", "1 day");
await quiet("UPDATE public.jobs SET helper_confirmed_at = NULL WHERE id = $1", [JOB]);
await startSweeps();
check("an offer nobody accepted gets no start reminder", (await notices(ELI)).length === 0, await notices(ELI));
await wipe();
await job(CREW, "29 minutes", "2 days", { helper_id: null, is_group_job: true, helpers_needed: 3, status: "in_progress" });
await slot(ELI, { slot_no: 1, helper_confirmed_at: ago(48), helper_on_the_way_at: ago(0.5) });
await slot(MAYA, { slot_no: 2, helper_confirmed_at: ago(48) });
await slot(SAM, { slot_no: 3 });
await startSweeps();
check("crew: one member on the way, the one still home is reminded", (await said(MAYA, "Starting soon")).length === 1, await notices(MAYA));
check("crew: the one on the way is not told to head out", (await notices(ELI)).length === 0, await notices(ELI));
check("crew: the one who never said yes is not told to head out", (await notices(SAM)).length === 0, await notices(SAM));

// ── A crew member who checked in, by any means, is never struck as a no-show (review of 8858d68e05) ──
const noShow = () => as(POSTER, "SELECT public.rpc_poster_report_member_no_show($1, $2)", [CREW, MAYA]);
const crewAt = async (over) => {
  await wipe();
  await job(CREW, "-2 hours", "2 days", { helper_id: null, is_group_job: true, helpers_needed: 2, status: "in_progress" });
  await slot(ELI, { slot_no: 1, helper_confirmed_at: ago(48) });
  await slot(MAYA, { slot_no: 2, helper_confirmed_at: ago(48), helper_on_the_way_at: ago(2.5), helper_arrived_at: ago(2), ...over });
};
for (const [name, over] of [["with location off", {}], ["with location off and photos", { photos: true }], ["the phone proved", { helper_arrival_verified_at: ago(2) }],
  ["the poster confirmed", { poster_confirmed_arrival_at: ago(2) }], ["near the pin", { helper_arrival_near_miss_at: ago(1) }]]) {
  const { photos, ...cols } = over;
  await crewAt(photos ? { proof_before_urls: ["before.jpg"], proof_after_urls: ["after.jpg"] } : cols);
  const r = await noShow();
  const kept = await one("SELECT count(*)::int FROM public.group_job_helpers WHERE job_id = $1 AND helper_id = $2", [CREW, MAYA]);
  const strikes = await one("SELECT count(*)::int FROM public.user_violations WHERE user_id = $1", [MAYA]);
  check(`an arrival ${name} refuses the no-show report: no strike, the row stays`, /helper_already_arrived/.test(r.err ?? "") && kept === 1 && strikes === 0, { r, kept, strikes });
}
// A crew's cancel is left as it was: any member's "I've arrived" refuses it (a crew has no Start working step).
await wipe();
await job(CREW, "1 hour", "2 days", { helper_id: null, is_group_job: true, helpers_needed: 2 });
await slot(MAYA, { slot_no: 1, helper_confirmed_at: ago(48), helper_on_the_way_at: ago(1), helper_arrived_at: ago(0.5) });
const crewCancel = await as(POSTER, "SELECT public.poster_cancel_job($1)", [CREW]);
check("a crew's cancel is still refused once a member says they arrived", /work_started/.test(crewCancel.err ?? ""), crewCancel);
// ...and reporting the only one who never came frees it.
await crewAt({ helper_arrived_at: null });
await db.exec(`DELETE FROM public.group_job_helpers WHERE job_id = '${CREW}' AND helper_id = '${ELI}'`);
const gone = await noShow();
const after = await as(POSTER, "SELECT public.poster_cancel_job($1)", [CREW]);
check("once the no-show is reported, the poster can cancel", !gone.err && !/work_started/.test(after.err ?? ""), { gone, after });

// ── JWO-07: an agreed come-back ──
await wipe();
const CHANGE = uid(8);
await job(JOB, "2 days", "3 days", { status: "in_progress" });
await quiet(`INSERT INTO public.job_schedule_change_requests(id, job_id, requested_by, responder_id, old_date, old_start_time, new_date, new_start_time, status, expires_at)
  SELECT $1, j.id, $2, $3, j.date_needed, j.start_time, ((now() + interval '3 days') AT TIME ZONE 'America/Chicago')::date, '10:00', 'pending', now() + interval '1 day' FROM public.jobs j WHERE j.id = $4`, [CHANGE, ELI, POSTER, JOB]);
await quiet(`INSERT INTO public.refund_requests(job_id, requester_id, responder_id, amount_cents, budget_cents, refund_scope, reason, status, answer_by, schedule_change_id)
  VALUES ($1, $2, $3, 4000, 10000, 'part', 'Half the gutters are not done.', 'finish_offered', now() + interval '1 day', $4)`, [JOB, POSTER, ELI, CHANGE]);
const yes = await as(POSTER, "SELECT public.respond_job_schedule_change($1, true)", [CHANGE]);
const accepted = (await said(ELI, "New date or time accepted"))[0] ?? JSON.stringify(yes);
check("the Helpr hears what to do, not a confirm that never comes", /Next: come back then, finish, and tap Mark it done\.$/.test(accepted), accepted);
const at = async (expr) => { await quiet("DELETE FROM public.notifications"); await one(`SELECT public.sweep_job_continue_day_reminders((((now() + interval '3 days') AT TIME ZONE 'America/Chicago')::date + time '${expr}') AT TIME ZONE 'America/Chicago')`); };
await at("08:05");
check("2 hours before: both are reminded", (await said(ELI, "Back on your job in 2 hours")).length === 1 && (await said(POSTER, "Your Helpr is back in 2 hours")).length === 1, [await notices(ELI), await notices(POSTER)]);
await one("SELECT public.sweep_job_continue_day_reminders((((now() + interval '3 days') AT TIME ZONE 'America/Chicago')::date + time '08:15') AT TIME ZONE 'America/Chicago')");
check("...once", (await notices(ELI)).length <= 1, await notices(ELI));
await at("07:00");
check("not earlier", (await notices(ELI)).length === 0);
await at("19:05");
check("that evening, not marked done: both are asked", (await said(ELI, "Did you finish today?")).length === 1 && (await said(POSTER, "Not marked done yet")).length === 1, [await notices(ELI), await notices(POSTER)]);
await quiet("UPDATE public.jobs SET helper_completed_at = now() WHERE id = $1", [JOB]);
await at("19:05");
check("marked done: nobody is asked", (await notices(ELI)).length === 0 && (await notices(POSTER)).length === 0);

// ── JWO-22: a missed visit ──
await wipe();
await job(PARENT, "-7 days", "30 days", { status: "completed", recurrence_days: [1], recurrence_weeks: 6, recurring_helper_id: ELI });
for (const h of [[ELI, "0 days"], [MAYA, "7 days"]]) await quiet("INSERT INTO public.series_visit_holds(parent_job_id, visit_date, helper_id) VALUES ($1, (now() AT TIME ZONE 'America/Chicago')::date + $2::interval, $3)", [PARENT, h[1], h[0]]);
await one("SELECT public.series_release_dates($1, $2, ARRAY[(now() AT TIME ZONE 'America/Chicago')::date], 'no_show', 'Clean gutters', $3)", [PARENT, ELI, POSTER]);
const missed = await said(POSTER, "Your visit was missed");
check("the poster hears it is closed and refunded in full", missed.length === 1 && /you get a full refund for it/.test(missed[0]) && !/pick/.test(missed[0]), await notices(POSTER));
check("nobody else is told to pick up a visit that has started", (await notices(MAYA)).length === 0, await notices(MAYA));

// ── JWO-24: one question for one check-in the phone could not prove ──
await wipe();
await job(JOB, "10 minutes", "1 day", { helper_on_the_way_at: ago(0.5), latitude: 30.0, longitude: -90.0, helper_dayof_confirmed_at: ago(5), status: "accepted" });
const arrive = await as(ELI, "SELECT public.mark_helper_arrival($1, 30.004, -90.0)", [JOB]);
const door = await notices(POSTER);
check("a near miss: one notice, a question, with the distance", door.length === 1 && /Is Eli R\. at the door\?$/.test(door[0].title) && /, \d+ ft from the map pin\. If they're there, tap Confirm they've arrived so they can start\.$/.test(door[0].message), { door, arrive });
await wipe();
await job(JOB, "10 minutes", "1 day", { helper_on_the_way_at: ago(0.5), latitude: 30.0, longitude: -90.0, helper_dayof_confirmed_at: ago(5) });
await as(ELI, "SELECT public.mark_helper_arrival($1, 30.0, -90.0)", [JOB]);
const there = await notices(POSTER);
check("a proved arrival still says they arrived", there.length === 1 && /has arrived$/.test(there[0].title), there);

// ── JWO-19, JWO-32, JWO-33 ──
check("the split series names a place that exists", !/My Jobs/.test(await one("SELECT prosrc FROM pg_proc WHERE proname = 'series_holds_on_hire'")));
for (const [type, title, want] of [
  ["work_status", "Pat P. asked for a fix", "job_updates"], ["work_status", "Your crew finished", "work_status"], ["work_status", "Eli R. finished their part", "work_status"],
  ["work_status", "Eli R.'s part was approved", "work_status"], ["job_updates", "A Helpr left your crew", "job_updates"], ["job_updates", "Your crew is starting", "job_updates"],
  ["job_updates", "Your crew job is going ahead", "job_updates"], ["job_updates", "Eli R. confirmed their spot", "job_updates"], ["job_updates", "Is Eli R. at the door?", "transit_updates"],
  ["job_updates", "Eli R. has arrived", "transit_updates"], ["financial_alerts", "Your work was confirmed", "financial_alerts"], ["financial_alerts", "Your work was approved", "financial_alerts"],
  ["warning", "No-show warning", "job_updates"], ["job_update", "Your crew comes today", "job_updates"], ["job_updates", "Back on your job in 2 hours", "job_updates"],
]) {
  const got = await one("SELECT public.jobs_notice_email_type($1, $2)", [type, title]);
  check(`emailed: ${title}`, got === want, got);
}
for (const [title, hours] of [["Is Eli R. at the door?", 3], ["Clean gutters: Is Eli R. at the door?", 3], ["Back on your job today", 12], ["Your crew is starting", 12], ["Eli R. finished their part", 24], ["Your crew finished", 24], ["A Helpr left your crew", 72]]) {
  const left = await one("SELECT round(extract(epoch FROM good_until - now()) / 3600)::int FROM public.email_queue_rule('transactional_emails', jsonb_build_object('label', 'notification_job_updates', 'notice', jsonb_build_object('title', $1::text)), now())", [title]);
  check(`its email stops helping after ${hours} hours: ${title}`, left === hours, left);
}
check("an arrival the trigger emails itself is not emailed twice", (await one("SELECT public.jobs_notice_email_type('transit_updates', 'Clean gutters: Is Eli R. at the door?')")) === null);

console.log(`\n${checks - fails}/${checks} passed${fails ? `, ${fails} FAILED` : ""}`);
process.exit(fails ? 1 : 0);
