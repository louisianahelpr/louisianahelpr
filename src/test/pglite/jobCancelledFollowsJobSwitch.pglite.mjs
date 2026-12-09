#!/usr/bin/env node
/**
 * PGlite proof for 20261208013948_job_cancelled_follows_job_switch.sql (JOB-550, packet Q4-19).
 *
 *   node src/test/pglite/jobCancelledFollowsJobSwitch.pglite.mjs                     # GREEN (the migration 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/jobCancelledFollowsJobSwitch.pglite.mjs  # RED (warning/info rows keep their type)
 *
 * World: notifications_job_notice_type + aa_notifications_job_notice_type, jobs_notice_email_type, email_jobs_notice +
 * trg_email_jobs_notice, job_reminder_types + job_reminder_kind, each from its newest migration before this one;
 * send_notice_email stubbed to record the call.
 *   C1 a 'warning' and an 'info' row titled 'Job cancelled' are both stored as job_updates
 *   C2 neither is emailed here (they never were: the "Don't go" one is emailed by send_backout_email)
 *   C3 poster_cancel_job's own 'job_updates' and 'payment' "Job cancelled" still email once each, also when a refiled
 *      row is inserted in the same statement
 *   C4 a Declutter "Job cancelled" is untouched; 'Job reposted' stays 'warning'; the back-out titles still move
 *   C5 the always-on "Don't go" reminder is recognised on job_updates
 */
import { readFileSync, readdirSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const dir = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const files = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
const MIG = "20261208013948_job_cancelled_follows_job_switch.sql";
const skip = process.env.NEW_MIGRATION === "skip";
if (skip) console.log("NEW_MIGRATION=skip: running WITHOUT the new migration (expect FAILs)");

function newestBefore(re) {
  let found = "";
  for (const f of files) {
    if (f >= MIG) break;
    for (const m of readFileSync(`${dir}${f}`, "utf8").matchAll(re)) found = m[0];
  }
  if (!found) throw new Error(`nothing matched ${re}`);
  return found;
}
const fn = (name) => newestBefore(new RegExp(`CREATE\\s+OR\\s+REPLACE\\s+FUNCTION\\s+public\\.${name}\\s*\\([\\s\\S]*?AS\\s+(\\$[A-Za-z_]*\\$)[\\s\\S]*?\\1\\s*;`, "gi"));
const trig = (name) => newestBefore(new RegExp(`CREATE\\s+TRIGGER\\s+${name}\\b[\\s\\S]*?;`, "gi"));
// Every job_reminder_types seed before this migration, in order (each upserts only its own rows).
const reminderSeeds = [];
for (const f of files) {
  if (f >= MIG) break;
  for (const m of readFileSync(`${dir}${f}`, "utf8").matchAll(/INSERT INTO public\.job_reminder_types AS t[\s\S]*?sort_order = EXCLUDED\.sort_order;/g)) reminderSeeds.push(m[0]);
}

const U = "11111111-1111-1111-1111-111111111111";
const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE TABLE public.notifications (id uuid primary key default gen_random_uuid(), user_id uuid, title text not null,
  message text not null, type text, link text, job_id uuid);
CREATE TABLE public.emails (user_id uuid, title text, type text);
CREATE FUNCTION public.send_notice_email(a uuid, b text, c text, d text, e text, f uuid) RETURNS void LANGUAGE sql AS $$
  INSERT INTO public.emails VALUES (a, b, d) $$;
CREATE TABLE public.job_reminder_types (kind text PRIMARY KEY, label text NOT NULL, description text NOT NULL,
  always_on boolean NOT NULL, pref_column text, match_type text NOT NULL, match_title text NOT NULL,
  match_message_like text, sort_order integer NOT NULL DEFAULT 100);
`);
for (const seed of reminderSeeds) await db.exec(seed);
const before = (await db.query(`SELECT match_type FROM job_reminder_types WHERE kind = 'job_cancelled'`)).rows[0]?.match_type;
if (before !== "warning") throw new Error(`world: job_cancelled reminder should start on 'warning', got ${before}`);
await db.exec(fn("job_reminder_kind"));
await db.exec(fn("notifications_job_notice_type"));
await db.exec(trig("aa_notifications_job_notice_type"));
await db.exec(fn("jobs_notice_email_type"));
await db.exec(fn("email_jobs_notice"));
await db.exec(trig("trg_email_jobs_notice"));

if (!skip) {
  const sql = readFileSync(`${dir}${MIG}`, "utf8");
  for (let i = 1; i <= 3; i++) { await db.exec(sql); console.log("apply", i, "ok"); }
}

let fails = 0;
const check = (name, ok, got) => { console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : ` — got ${JSON.stringify(got)}`}`); if (!ok) fails++; };
async function notice(type, title, link = "/jobs?job=x", message = "m") {
  await db.query(`DELETE FROM emails`);
  await db.query(`DELETE FROM notifications`);
  await db.query(`INSERT INTO notifications (user_id, title, message, type, link) VALUES ($1, $2, $3, $4, $5)`, [U, title, message, type, link]);
  const stored = (await db.query(`SELECT type FROM notifications`)).rows[0]?.type;
  const emails = (await db.query(`SELECT type FROM emails`)).rows.map((r) => r.type);
  return { stored, emails };
}

// C1 + C2
for (const type of ["warning", "info"]) {
  const r = await notice(type, "Job cancelled", "/jobs?job=x", 'Alex cancelled "Yard". Don\'t go.');
  check(`C1 a '${type}' "Job cancelled" is stored as job_updates`, r.stored === "job_updates", r.stored);
  check(`C2 a '${type}' "Job cancelled" is not emailed here`, r.emails.length === 0, r.emails);
}

// C3
for (const type of ["job_updates", "payment"]) {
  const r = await notice(type, "Job cancelled");
  check(`C3 poster_cancel_job's '${type}' "Job cancelled" still emails once, under ${type}`, r.emails.length === 1 && r.emails[0] === type, r);
}
await db.query(`DELETE FROM emails`);
await db.query(`INSERT INTO notifications (user_id, title, message, type, link) VALUES
  ($1, 'Job cancelled', 'a', 'warning', '/jobs?job=a'), ($1, 'Job cancelled', 'b', 'job_updates', '/jobs?job=b'),
  ($1, 'Job cancelled', 'c', 'info', '/jobs?job=c')`, [U]);
const mixed = (await db.query(`SELECT type FROM emails`)).rows.map((r) => r.type);
check("C3 one statement with refiled rows around a job_updates row: only that row emails", mixed.length === 1 && mixed[0] === "job_updates", mixed);

// C4
let r = await notice("info", "Job cancelled", "/declutter?view=orders");
check("C4 a Declutter 'Job cancelled' keeps its type", r.stored === "info", r.stored);
r = await notice("warning", "Job reposted");
check("C4 'Job reposted' stays 'warning' (its reminder row matches it there)", r.stored === "warning", r.stored);
for (const title of ["Your Helpr cancelled", "Offer declined", "A dispute was opened"]) {
  r = await notice("warning", title);
  check(`C4 '${title}' still moves to job_updates`, r.stored === "job_updates", r.stored);
}

// C5
const kind = (await db.query(`SELECT kind, always_on FROM public.job_reminder_kind('job_updates', 'Job cancelled', 'Alex cancelled "Yard". Don''t go.')`)).rows[0];
check("C5 the stored 'Don't go' row is the always-on job_cancelled reminder", kind?.kind === "job_cancelled" && kind?.always_on === true, kind);

console.log(fails ? `\n${fails} FAIL` : "\nALL PASS");
process.exit(fails ? 1 : 0);
