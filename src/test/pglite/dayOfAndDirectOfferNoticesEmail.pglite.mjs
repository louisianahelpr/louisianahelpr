#!/usr/bin/env node
/**
 * PGlite proof for 20261203220649_day_of_and_direct_offer_notices_email.sql (JOB-169, JOB-237): a direct offer row
 * ('You got a direct job offer!', new_offers) queues exactly one email under new_offers; the day-before confirm, the
 * confirm reminder, the Nudge, the Helpr's 'Job reposted' and the poster's T-12h alert queue one email each under
 * job_updates; the start reminders queue one under work_status. Rows that were never emailed stay that way (the
 * admins' 'Job disputed', a Declutter link), and every title listed before still maps the same.
 *
 *   node src/test/pglite/dayOfAndDirectOfferNoticesEmail.pglite.mjs                     # GREEN
 *   NEW_MIGRATION=skip node src/test/pglite/dayOfAndDirectOfferNoticesEmail.pglite.mjs  # RED: push only, as on prod
 *
 * World: jobs_notice_email_type, email_jobs_notice and trg_email_jobs_notice from their newest earlier migrations,
 * send_notice_email stubbed to record the call; then this migration 3x. pglite from ~/.lh-pglite.
 */
import { readFileSync, readdirSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const dir = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const files = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
const MIG = "20261203220649_day_of_and_direct_offer_notices_email.sql";
const NEW = process.env.MIGRATION_PATH ?? `${dir}${MIG}`;
const skip = process.env.NEW_MIGRATION === "skip";
if (skip) console.log("NEW_MIGRATION=skip: running WITHOUT the new migration (expect FAILs)");

function newestBefore(fn, before) {
  const re = new RegExp(`CREATE\\s+OR\\s+REPLACE\\s+FUNCTION\\s+public\\.${fn}\\s*\\([\\s\\S]*?AS\\s+(\\$[A-Za-z_]*\\$)[\\s\\S]*?\\1\\s*;`, "gi");
  let found = "";
  for (const f of files) {
    if (f >= before) break;
    for (const m of readFileSync(`${dir}${f}`, "utf8").matchAll(re)) found = m[0];
  }
  if (!found) throw new Error(`no definition of ${fn}`);
  return found;
}
function newestTrigger(name, before) {
  const re = new RegExp(`CREATE\\s+TRIGGER\\s+${name}\\b[\\s\\S]*?;`, "gi");
  let found = "";
  for (const f of files) {
    if (f >= before) break;
    for (const m of readFileSync(`${dir}${f}`, "utf8").matchAll(re)) found = m[0];
  }
  if (!found) throw new Error(`no trigger ${name}`);
  return found;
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
`);
await db.exec(newestBefore("jobs_notice_email_type", MIG));
await db.exec(newestBefore("email_jobs_notice", MIG));
await db.exec(newestTrigger("trg_email_jobs_notice", MIG));

const before = async (type, title) => (await db.query(`SELECT public.jobs_notice_email_type($1, $2) AS t`, [type, title])).rows[0].t;
const KEPT = [["financial_alerts", "Job funded"], ["work_status", "Start time passed"], ["job_updates", "New date or time requested"],
  ["warning", "A dispute was opened"], ["job_updates", "Your Helpr can't come back"],
  // 20261203183925 (JOB-371, landed on the train first): review-nag-cron's reminders stay emailed under Reviews.
  ["review", "How was your experience?"], ["review", "Last reminder — how was your experience?"]];
const keptBefore = [];
for (const [ty, ti] of KEPT) keptBefore.push(await before(ty, ti));

if (!skip) {
  const sql = readFileSync(NEW, "utf8");
  for (let i = 1; i <= 3; i++) { await db.exec(sql); console.log("apply", i, "ok"); }
}

let fails = 0;
const check = (name, ok, got) => { console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : ` — got ${JSON.stringify(got)}`}`); if (!ok) fails++; };
let n = 0;
async function notice(type, title, link = "/jobs?job=x") {
  const job = `00000000-0000-0000-0000-${String(++n).padStart(12, "0")}`;
  await db.query(`DELETE FROM emails`);
  await db.query(`INSERT INTO notifications (user_id, title, message, type, link, job_id) VALUES ($1, $2, 'm', $3, $4, $5)`, [U, title, type, link, job]);
  return (await db.query(`SELECT title, type FROM emails`)).rows;
}

let e = await notice("new_offers", "You got a direct job offer!", "/jobs/abc");
check("JOB-169: a direct offer queues exactly one email, under new_offers", e.length === 1 && e[0].type === "new_offers", e);

for (const [type, title] of [["job_update", "Still on for tomorrow?"], ["job_update", "Confirm you'll be there"],
  ["job_update", "Please confirm"], ["warning", "Job reposted"], ["job_updates", "Your Helpr hasn't confirmed yet"]]) {
  e = await notice(type, title);
  check(`JOB-237: '${title}' (${type}) queues one email under job_updates`, e.length === 1 && e[0].type === "job_updates", e);
}
for (const title of ["Starting soon", "Your job starts in 2 hours", "You have a job today", "Time to head out"]) {
  e = await notice("job_update", title);
  check(`JOB-237: start reminder '${title}' queues one email under work_status`, e.length === 1 && e[0].type === "work_status", e);
}

e = await notice("warning", "Job disputed", "/admin?view=jobs");
check("the admins' 'Job disputed' is still never emailed", e.length === 0, e);
e = await notice("new_offers", "You got a direct job offer!", "/declutter/x");
check("a Declutter link is still never emailed here", e.length === 0, e);
e = await notice("new_offers", "Someone applied");
check("an unlisted new_offers title is still not emailed", e.length === 0, e);

for (let i = 0; i < KEPT.length; i++) {
  const got = await before(KEPT[i][0], KEPT[i][1]);
  check(`unchanged: '${KEPT[i][1]}' still maps to ${keptBefore[i]}`, got === keptBefore[i] && got !== null, got);
}

const acl = (await db.query(`SELECT proacl::text AS a FROM pg_proc WHERE proname = 'jobs_notice_email_type'`)).rows[0]?.a ?? "";
check("anon and authenticated cannot execute the matcher", !/\banon=/.test(acl) && !/\bauthenticated=/.test(acl), acl);

console.log(fails ? `\n${fails} FAIL` : "\nALL PASS");
process.exit(fails ? 1 : 0);
