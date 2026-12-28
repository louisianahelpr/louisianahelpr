#!/usr/bin/env node
/**
 * Q1357 / PRO-10 PGlite proof: sweep_credential_expiry reads LOUISIANA's day, on either side of every cutoff, at a
 * Central midnight, in the evening when it is already tomorrow in UTC, and in both 2026 clock-change weeks.
 *
 *   node src/test/pglite/credentialExpiryClock.pglite.mjs
 *
 * pglite is not a dependency (CLAUDE.md): it is loaded from ~/.lh-pglite.
 *
 * The sweep and get_user_credential_tier (the rule that opens licensed jobs) are the newest CREATE across the
 * migrations, every clock read pointed at a fixed instant by ./lib/fixedClock.mjs. With T = that instant's day in
 * Louisiana, a license that expires on:
 *   T-15 nothing (too old)   T-14, T-1, T 'ended'   T+1, T+7 'soon7'   T+8, T+30 'soon30'   T+31 nothing (too early)
 * Each notice goes once, on the same day and on later ones, and the person who booked a licensed job hears it only from
 * day T, only for a job still ahead (today counts), once per job.
 */
import os from "node:os";
import { installClock, newestFunction, onFixedClock, setClock } from "./lib/fixedClock.mjs";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);

let failures = 0, checks = 0;
const check = (name, ok, detail) => {
  checks++;
  if (!ok) failures++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : `  (${JSON.stringify(detail)})`}`);
};

const db = new PGlite();
const q = async (sql, params) => (await db.query(sql, params)).rows;
await installClock(db);
await db.exec(`
SET TIME ZONE 'UTC';
CREATE TABLE public.profiles (user_id uuid PRIMARY KEY, full_name text, language text, anonymized_at timestamptz,
  is_licensed boolean DEFAULT false, license_status text DEFAULT 'none', license_expires_at date,
  is_insured boolean DEFAULT false, insurance_status text DEFAULT 'none', insurance_expires_at date);
CREATE TABLE public.helper_credentials (user_id uuid, credential_type text, status text, expiration_date timestamptz);
CREATE TABLE public.jobs (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), title text, status text, customer_id uuid, helper_id uuid,
  credential_tier int DEFAULT 0, date_needed date, date_window_end date);
CREATE TABLE public.group_job_helpers (job_id uuid, helper_id uuid);
CREATE TABLE public.notifications (user_id uuid, job_id uuid, title text, message text, type text, link text);
CREATE TABLE public.credential_expiry_sends (user_id uuid, credential text, expires_on date, stage text,
  PRIMARY KEY (user_id, credential, expires_on, stage));
CREATE FUNCTION public.member_display_name(text, text) RETURNS text LANGUAGE sql AS $f$ SELECT 'Hal H.' $f$;
`);
for (const name of ["get_user_credential_tier", "sweep_credential_expiry"]) {
  const { file, stmt } = newestFunction(name);
  const fixed = onFixedClock(stmt);
  check(`${name}: every clock read is on the fixed clock (${file})`, /_probe_now\(\)/.test(fixed) && !/\bnow\s*\(\s*\)|\bcurrent_date\b|\bclock_timestamp\b/i.test(fixed));
  for (let i = 0; i < 3; i++) await db.exec(fixed); // replay-safe: applies 3x
}

const HELPR = "00000000-0000-0000-0000-0000000000a1", POSTER = "00000000-0000-0000-0000-0000000000b2";
const plus = (day, n) => new Date(Date.parse(`${day}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const fresh = () => db.exec(`DELETE FROM public.jobs; DELETE FROM public.notifications; DELETE FROM public.credential_expiry_sends; DELETE FROM public.profiles;`);
const license = (day) => q(`INSERT INTO public.profiles (user_id, full_name, is_licensed, license_status, license_expires_at) VALUES ($1, 'Hal Helpr', true, 'verified', $2)`, [HELPR, day]);
const job = (title, day, over = {}) => q(`INSERT INTO public.jobs (title, status, customer_id, helper_id, credential_tier, date_needed, date_window_end) VALUES ($1, $2, $3, $4, 2, $5, $6)`,
  [title, over.status ?? "accepted", POSTER, HELPR, day, over.until ?? null]);
const sweep = async () => Number((await q(`SELECT public.sweep_credential_expiry() AS n`))[0].n);
const stages = async () => (await q(`SELECT stage FROM public.credential_expiry_sends WHERE stage NOT LIKE 'job:%' ORDER BY stage`)).map((r) => r.stage).join();
const told = async (who) => (await q(`SELECT title, message FROM public.notifications WHERE user_id = $1`, [who]));

// [the instant, Louisiana's day then, where it sits]
const INSTANTS = [
  ["2026-10-13T04:59:59.999Z", "2026-10-12", "1 ms before midnight CDT"],
  ["2026-10-13T05:00:00.000Z", "2026-10-13", "midnight CDT"],
  ["2026-10-13T00:30:00.000Z", "2026-10-12", "7:30 PM CDT, already tomorrow in UTC"],
  ["2026-11-01T04:59:59.999Z", "2026-10-31", "1 ms before the fall-back day"],
  ["2026-11-01T05:00:00.000Z", "2026-11-01", "midnight of the fall-back day"],
  ["2026-11-01T07:30:00.000Z", "2026-11-01", "1:30 AM the second time"],
  ["2026-11-02T05:30:00.000Z", "2026-11-01", "11:30 PM CST, the fall-back day's 25th hour"],
  ["2026-11-02T06:00:00.000Z", "2026-11-02", "midnight CST, the day after"],
  ["2026-03-08T05:59:59.999Z", "2026-03-07", "1 ms before the spring-forward day"],
  ["2026-03-08T06:00:00.000Z", "2026-03-08", "midnight of the spring-forward day"],
  ["2026-03-09T04:59:59.999Z", "2026-03-08", "1 ms before midnight CDT, the short day's end"],
  ["2026-03-09T05:00:00.000Z", "2026-03-09", "midnight CDT, the day after"],
];

for (const [at, today, where] of INSTANTS) {
  await setClock(db, at);
  const label = `${at} (${where})`;

  for (const [days, want] of [[-15, ""], [-14, "ended"], [-1, "ended"], [0, "ended"], [1, "soon7"], [7, "soon7"], [8, "soon30"], [30, "soon30"], [31, ""]]) {
    await fresh();
    await license(plus(today, days));
    await job("Rewire a shed", plus(today, 3));
    const first = await sweep(), again = await sweep();
    const helpr = await told(HELPR), poster = await told(POSTER), ended = want === "ended" ? 1 : 0;
    check(`${label}: expires T${days < 0 ? days : `+${days}`} -> ${want || "nothing"}${ended ? ", and the customer hears" : ""}, once`,
      (await stages()) === want && helpr.length === (want ? 1 : 0) && poster.length === ended && first === helpr.length + ended && again === 0,
      { stages: await stages(), helpr, poster, first, again });
  }

  // The customer: a job still ahead (today counts), never one whose day has passed.
  for (const [what, day, want, over] of [["tomorrow", 1, 1], ["today", 0, 1], ["yesterday, not closed yet", -1, 0], ["yesterday, but any day through tomorrow", -1, 1, { until: plus(today, 1) }],
    ["today, already under way", 0, 1, { status: "in_progress" }], ["tomorrow, but cancelled", 1, 0, { status: "cancelled" }]]) {
    await fresh();
    await license(today);
    await job("Rewire a shed", plus(today, day), over);
    await sweep();
    const poster = await told(POSTER);
    check(`${label}: a licensed job ${what} -> ${want} notice to the customer`, poster.length === want, poster);
  }
}

// One license from a month out to two weeks past, swept every day across each clock change: three notices to the Helpr
// (30 days, 7 days, the day itself) and one to the customer, on exactly those days.
for (const expires of ["2026-11-05", "2026-03-12"]) {
  await fresh();
  await license(expires);
  await job("Rewire a shed", plus(expires, 20));
  const days = [];
  for (let d = -32; d <= 16; d++) {
    await setClock(db, `${plus(expires, d)}T15:35:00Z`); // the first of the three daily runs
    const n = await sweep();
    if (n) days.push(`${d}:${n}`);
  }
  check(`swept daily around ${expires}: told at 30 days, 7 days and the day itself (Helpr and customer), nothing after`, days.join() === "-30:1,-7:1,0:2", days);
}

console.log(`\n${checks - failures}/${checks} passed`);
process.exit(failures ? 1 : 0);
