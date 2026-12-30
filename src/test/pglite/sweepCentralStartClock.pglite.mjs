/**
 * Q1357 PGlite proof: the sweeps that read a job's Central-time start (or a
 * stamp relative to it) act on the edge of their window and not 1 ms outside
 * it, at a Central midnight and on both 2026 DST nights.
 *
 *   node src/test/pglite/sweepCentralStartClock.pglite.mjs
 *
 * pglite is not a dependency (CLAUDE.md): it is loaded from ~/.lh-pglite.
 *
 * Sweeps (newest CREATE across the migrations, clock reads pointed at a fixed
 * instant by ./lib/fixedClock.mjs):
 *   sweep_dayof_confirm_reminders       start within [now, now+24 h]: remind; within
 *                                       [now, now+12 h] still unanswered: alert the poster;
 *                                       an accept more than 24 h before the start is reminded
 *   sweep_no_show_alerts                start within [now-6 h, now-30 min]
 *   sweep_backout_notice_reminders      notice older than 30 min, last push older than 2 h,
 *                                       start within [now, now+24 h]; quiet 9 PM to 8 AM
 *   sweep_release_last_chance           Helpr finished within (now-24 h, now-22 h]
 *   sweep_confirm_reminders_and_repost  start within [now, now+24 h]; at most 2 h out it is
 *                                       reposted; asks keep to 7 AM to 9 PM (JOB-623)
 * A start is written as Central wall-clock date + time (ms precision) computed
 * from the target instant, and read back through PG's own AT TIME ZONE before
 * use; a target that is not one Central wall-clock time (the repeated hour, the
 * missing hour) is reported and skipped, never silently passed.
 */
import os from "node:os";
import { installClock, newestFunction, onFixedClock, setClock } from "./lib/fixedClock.mjs";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);

let failures = 0;
let skipped = 0;
const check = (name, ok, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
  if (!ok) failures++;
};

const db = new PGlite();
const q = async (sql, params) => (await db.query(sql, params)).rows;
await installClock(db);

await db.exec(`
SET TIME ZONE 'UTC';
CREATE TABLE public.jobs (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), title text DEFAULT 'j', status text,
  customer_id uuid, helper_id uuid, date_needed date, start_time time(3), is_group_job boolean DEFAULT false,
  parent_job_id uuid, payment_status text, response_deadline timestamptz,
  helper_confirmed_at timestamptz, helper_dayof_confirmed_at timestamptz, poster_confirmed_at timestamptz, accepted_at timestamptz,
  dayof_confirm_reminder_sent_at timestamptz, dayof_unanswered_poster_alert_sent_at timestamptz,
  start_reminder_sent_at timestamptz, no_show_alert_sent_at timestamptz, release_last_chance_notif_sent_at timestamptz,
  poster_completed_at timestamptz, revision_requested_at timestamptz, helper_completed_at timestamptz,
  helper_arrived_at timestamptz, helper_arrival_near_miss_at timestamptz);
CREATE TABLE public.group_job_helpers (job_id uuid, helper_id uuid, helper_confirmed_at timestamptz,
  helper_dayof_confirmed_at timestamptz, helper_arrived_at timestamptz);
CREATE TABLE public.notifications (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, type text, title text,
  message text, link text, read boolean, job_id uuid, created_at timestamptz DEFAULT public._probe_now());
CREATE TABLE public.job_schedule_change_requests (job_id uuid, status text, decided_at timestamptz);
CREATE TABLE public.applications (job_id uuid, helper_id uuid, status text, closed_reason text);
CREATE TABLE public.backout_notices (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, job_id uuid,
  backout_kind text, actor_name text, acknowledged_at timestamptz, created_at timestamptz, last_push_at timestamptz, visit_date date);
CREATE FUNCTION public.backout_notice_text(k text, a text, t text, d date DEFAULT NULL, OUT title text, OUT message text)
  LANGUAGE sql AS $f$ SELECT 'Backed out'::text, t $f$;
CREATE FUNCTION public.job_reopen_state(j uuid) RETURNS text LANGUAGE sql AS $f$ SELECT 'open'::text $f$;
CREATE FUNCTION public.backout_notice_text_now(k text, a text, t text, d date, s text, OUT title text, OUT message text)
  LANGUAGE sql AS $f$ SELECT 'Backed out'::text, t $f$;
CREATE FUNCTION public.job_posted_by_seed(u uuid) RETURNS boolean LANGUAGE sql AS $f$ SELECT false $f$;
CREATE TABLE public.profiles (user_id uuid, full_name text);
CREATE TABLE public.job_continue_days (id uuid, job_id uuid, status text, continue_date date, continue_time time, closed_at timestamptz);
CREATE FUNCTION public.member_display_name(text, text) RETURNS text LANGUAGE sql AS $f$ SELECT 'Sam' $f$;
CREATE FUNCTION public.continue_day_label(date, time) RETURNS text LANGUAGE sql AS $f$ SELECT 'the day' $f$;
CREATE FUNCTION public.backout_notice_applies(text, text) RETURNS boolean LANGUAGE sql AS $f$ SELECT true $f$;
CREATE FUNCTION public.close_moot_backout_notices(p_job uuid DEFAULT NULL) RETURNS void LANGUAGE sql AS $f$ SELECT $f$;
CREATE FUNCTION public.log_cron_defect(text, text, text, jsonb) RETURNS void LANGUAGE sql AS $f$ SELECT $f$;
`);

// JOB-623: when the next confirm ask goes (no clock reads; the sweep passes its own).
for (const name of ["confirm_ask_waking_time", "confirm_ask_is_due"]) await db.exec(newestFunction(name).stmt);

const SWEEPS = ["sweep_dayof_confirm_reminders", "sweep_no_show_alerts", "sweep_backout_notice_reminders", "sweep_release_last_chance", "sweep_confirm_reminders_and_repost"];
await db.exec(newestFunction("recent_outage").stmt); // BDQ-06: no scheduler here, so it answers nothing
for (const fn of ["job_confirm_rule_at", "job_confirm_rule"]) await db.exec(newestFunction(fn).stmt); // 20261228154117: no clock reads
for (const name of SWEEPS) {
  const { file, stmt } = newestFunction(name);
  const fixed = onFixedClock(stmt);
  check(`${name}: every clock read is on the fixed clock (${file})`, !/\bnow\s*\(\s*\)/i.test(fixed) && /_probe_now\(\)/.test(fixed));
  // A plain CREATE (sweep_release_last_chance) follows its migration's DROP FUNCTION IF EXISTS, as there.
  const drop = /^create\s+function/i.test(stmt) ? `DROP FUNCTION IF EXISTS public.${name}();` : "";
  for (let i = 0; i < 3; i++) await db.exec(drop + fixed); // replay-safe: applies 3x
}

const POSTER = "00000000-0000-0000-0000-0000000000b2";
const HELPR = "00000000-0000-0000-0000-0000000000a1";
const fresh = () => db.exec(`DELETE FROM public.jobs; DELETE FROM public.group_job_helpers; DELETE FROM public.notifications;
  DELETE FROM public.applications; DELETE FROM public.backout_notices;`);
const iso = (ms) => new Date(ms).toISOString();
const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR;

const CENTRAL = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Chicago", year: "numeric", month: "2-digit", day: "2-digit",
  hour: "2-digit", minute: "2-digit", second: "2-digit", fractionalSecondDigits: 3, hourCycle: "h23" });
/** The Central wall-clock date and time of `ms`, or null when PG does not read it back as that same instant. */
async function central(ms) {
  const p = Object.fromEntries(CENTRAL.formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  const date = `${p.year}-${p.month}-${p.day}`, time = `${p.hour}:${p.minute}:${p.second}.${p.fractionalSecond}`;
  const back = (await q(`SELECT ($1::date + $2::time(3)) AT TIME ZONE 'America/Chicago' AS t`, [date, time]))[0].t;
  return new Date(back).getTime() === ms ? { date, time } : null;
}
/** One accepted single-Helpr job starting at `start`, with column overrides. */
async function startingAt(start, cols = {}) {
  const c = await central(start);
  if (!c) return null;
  const all = { status: "accepted", customer_id: POSTER, helper_id: HELPR, date_needed: c.date, start_time: c.time, ...cols };
  const keys = Object.keys(all);
  return (await q(`INSERT INTO public.jobs (${keys.join(", ")}) VALUES (${keys.map((_, i) => `$${i + 1}`).join(", ")}) RETURNING id`,
    keys.map((k) => all[k])))[0].id;
}
async function cases(at, label, list, body) {
  for (const [what, start, want, extra] of list) {
    await fresh(); await setClock(db, at);
    const id = await startingAt(start, extra?.(start) ?? {});
    if (!id) { skipped++; console.log(`SKIP  ${at} ${label}: ${what} is not one Central wall-clock time`); continue; }
    const [got, detail] = await body(id, start);
    check(`${at} ${label}: ${what} -> ${want}`, got === want, `${detail ?? got}`);
  }
}
const notes = async (title) => Number((await q(`SELECT count(*)::int AS n FROM public.notifications WHERE title = $1`, [title]))[0].n);

// A Central midnight (00:00 CDT), the fall-back night (01:30 CST, the repeated
// hour's second pass) and the spring-forward night (03:30 CDT, just after the gap).
const INSTANTS = ["2026-10-12T05:00:00Z", "2026-11-01T07:30:00Z", "2026-03-08T08:30:00Z"];

for (const at of INSTANTS) {
  const now = Date.parse(at);

  // sweep_dayof_confirm_reminders pass 1 (the poster already confirmed, pass 2 already sent: only the Helpr's reminder counts).
  const p1 = (s) => ({ helper_confirmed_at: iso(s - 3 * DAY), poster_confirmed_at: iso(s - 2 * DAY), dayof_unanswered_poster_alert_sent_at: iso(now - DAY) });
  await cases(at, "sweep_dayof_confirm_reminders remind", [
    ["start 1 ms before now", now - 1, 0, p1], ["start AT now", now, 1, p1],
    ["start AT now+24h", now + DAY, 1, p1], ["start 1 ms past now+24h", now + DAY + 1, 0, p1],
    // JOB-241: a booking is asked whenever it was accepted; an offer not accepted yet is never asked.
    ["accepted inside the 24 h", now + HOUR, 1, (s) => ({ ...p1(s), helper_confirmed_at: iso(s - 2 * HOUR) })],
    ["not accepted yet", now + HOUR, 0, (s) => ({ ...p1(s), helper_confirmed_at: null })],
  ], async () => [(await q(`SELECT public.sweep_dayof_confirm_reminders() AS n`))[0].n]);
  // ...pass 2: the poster is told when the Helpr is still silent within 12 h.
  const p2 = () => ({ helper_confirmed_at: iso(now - 3 * DAY), dayof_confirm_reminder_sent_at: iso(now - HOUR) });
  await cases(at, "sweep_dayof_confirm_reminders poster alert", [
    // 20261228101502 (JWO-02, JWO-03): a job that will be reposted is told by the repost itself once its 2-hour deadline
    // is gone; a visit is never reposted, so its poster is told right up to the start.
    ["start AT now+2h: the repost says it", now + 2 * HOUR, 0, p2], ["start 1 ms past now+2h", now + 2 * HOUR + 1, 1, p2],
    ["a visit, start 1 ms before now", now - 1, 0, () => ({ ...p2(), parent_job_id: POSTER })],
    ["a visit, start AT now", now, 1, () => ({ ...p2(), parent_job_id: POSTER })],
    ["start AT now+12h", now + 12 * HOUR, 1, p2], ["start 1 ms past now+12h", now + 12 * HOUR + 1, 0, p2],
  ], async () => { await q(`SELECT public.sweep_dayof_confirm_reminders()`); return [await notes("Your Helpr hasn't confirmed yet")]; }); // a visit's Helpr is asked too: only the poster's counts

  // sweep_no_show_alerts: both edges inclusive; each hit pushes 2.
  const hired = () => ({ helper_confirmed_at: iso(now - 3 * DAY) });
  await cases(at, "sweep_no_show_alerts", [
    ["start 1 ms after now-30min", now - 30 * MIN + 1, 0, hired], ["start AT now-30min", now - 30 * MIN, 2, hired],
    ["start AT now-6h", now - 6 * HOUR, 2, hired], ["start 1 ms before now-6h", now - 6 * HOUR - 1, 0, hired],
  ], async () => [(await q(`SELECT public.sweep_no_show_alerts() AS n`))[0].n]);

  // sweep_backout_notice_reminders: notice age and last push are strict, the start window inclusive.
  const notice = async (id, created, lastPush) =>
    q(`INSERT INTO public.backout_notices (user_id, job_id, backout_kind, created_at, last_push_at) VALUES ($1, $2, 'helper', $3, $4)`,
      [POSTER, id, iso(created), lastPush === null ? null : iso(lastPush)]);
  const backout = (created, lastPush) => async (id) => { await notice(id, created, lastPush); return [(await q(`SELECT public.sweep_backout_notice_reminders() AS n`))[0].n]; };
  await cases(at, "sweep_backout_notice_reminders", [["notice AT now-30min", now + HOUR, 0]], backout(now - 30 * MIN, null));
  await cases(at, "sweep_backout_notice_reminders", [["notice 1 ms older than 30 min", now + HOUR, 1]], backout(now - 30 * MIN - 1, null));
  await cases(at, "sweep_backout_notice_reminders", [["last push AT now-2h", now + HOUR, 0]], backout(now - DAY, now - 2 * HOUR));
  await cases(at, "sweep_backout_notice_reminders", [["last push 1 ms older than 2 h", now + HOUR, 1]], backout(now - DAY, now - 2 * HOUR - 1));
  await cases(at, "sweep_backout_notice_reminders", [
    ["start 1 ms before now", now - 1, 0], ["start AT now", now, 1],
    ["start AT now+24h, in the night (owner 12-30: quiet 9 PM to 8 AM)", now + DAY, 0],
  ], backout(now - DAY, null));
  // The 24-hour edge, by day (the night rule itself: backoutReminderQuietAtNight.pglite.mjs).
  const noon = now + 12 * HOUR;
  await cases(iso(noon), "sweep_backout_notice_reminders", [
    ["start AT now+24h", noon + DAY, 1], ["start 1 ms past now+24h", noon + DAY + 1, 0],
  ], backout(noon - DAY, null));

  // sweep_release_last_chance: finished within (now-24h, now-22h].
  for (const [what, done, want] of [["finished AT now-22h", now - 22 * HOUR, 1], ["finished 1 ms after now-22h", now - 22 * HOUR + 1, 0],
    ["finished AT now-24h", now - DAY, 0], ["finished 1 ms after now-24h", now - DAY + 1, 1]]) {
    await fresh(); await setClock(db, at);
    await q(`INSERT INTO public.jobs (status, customer_id, helper_id, payment_status, helper_completed_at) VALUES ('in_progress', $1, $2, 'escrow', $3)`, [POSTER, HELPR, iso(done)]);
    const r = (await q(`SELECT public.sweep_release_last_chance() AS r`))[0].r;
    check(`${at} sweep_release_last_chance: ${what} -> ${want}`, Number(r.pushed) === want, JSON.stringify(r));
  }

  // sweep_confirm_reminders_and_repost: inside 2 h of the start the job is reposted, beyond it reminded.
  const accepted = (s) => ({ helper_confirmed_at: iso(s - 2 * DAY) });
  const crr = async (id) => {
    await q(`INSERT INTO public.applications VALUES ($1, $2, 'accepted', NULL)`, [id, HELPR]);
    const r = (await q(`SELECT public.sweep_confirm_reminders_and_repost() AS r`))[0].r;
    return [`reminded ${r.reminded} reposted ${r.reposted}`];
  };
  await cases(at, "sweep_confirm_reminders_and_repost", [
    ["start 1 ms before now", now - 1, "reminded 0 reposted 0", accepted], ["start AT now", now, "reminded 0 reposted 1", accepted],
    ["start AT now+2h", now + 2 * HOUR, "reminded 0 reposted 1", accepted], ["start 1 ms past now+2h", now + 2 * HOUR + 1, "reminded 1 reposted 0", accepted],
    ["start AT now+24h, in the night (JOB-623)", now + DAY, "reminded 0 reposted 0", accepted], ["start 1 ms past now+24h", now + DAY + 1, "reminded 0 reposted 0", accepted],
  ], crr);
}

// JOB-623: the asks keep to 7 AM to 9 PM Central. Hired at 8 AM for 8 PM (repost 6 PM) leaves 9 daytime hours for 3 asks
// before the final one, so the next goes exactly 3 h after the last; both ends of the day are exact too.
const ct = async (d, time) => new Date((await q(`SELECT ($1::date + $2::time) AT TIME ZONE 'America/Chicago' AS t`, [d, time]))[0].t).getTime();
for (const d of ["2026-10-12", "2026-11-01", "2026-03-08"]) {
  const confirmAsk = async (what, at, start, hiredAt, prev, want) => {
    const cols = { accepted_at: iso(hiredAt), helper_confirmed_at: iso(hiredAt), dayof_confirm_reminder_sent_at: iso(hiredAt) };
    await cases(iso(at), "sweep_confirm_reminders_and_repost", [[what, start, `reminded ${want} reposted 0`, () => cols]], async (id) => {
      await q(`INSERT INTO public.notifications (user_id, job_id, title, created_at) VALUES ($1, $2, 'Confirm you''ll be there', $3)`, [HELPR, id, iso(prev)]);
      const r = (await q(`SELECT public.sweep_confirm_reminders_and_repost() AS r`))[0].r;
      return [`reminded ${r.reminded} reposted ${r.reposted}`];
    });
  };
  const hire = await ct(d, "08:00"), eight = await ct(d, "20:00"), one = await ct(d, "13:00");
  await confirmAsk("last ask AT now-3h of daytime", one, eight, hire, one - 3 * HOUR, 1);
  await confirmAsk("last ask 1 ms inside 3 h", one, eight, hire, one - 3 * HOUR + 1, 0);
  // Start 2 PM, hired days ago, last asked the afternoon before: nothing until the morning.
  const start = await ct(d, "14:00"), seven = await ct(d, "07:00"), nineBefore = seven - 10 * HOUR, asked = nineBefore - 5 * HOUR;
  await confirmAsk("1 ms before 7 AM", seven - 1, start, start - 3 * DAY, asked, 0);
  await confirmAsk("AT 7 AM", seven, start, start - 3 * DAY, asked, 1);
}

// Every case above must have run: a skip is a target the probe could not express.
check(`no case skipped (a Central start the probe could not write)`, skipped === 0, `${skipped} skipped`);
console.log(failures ? `\n${failures} FAIL` : "\nall PASS");
process.exit(failures ? 1 : 0);
