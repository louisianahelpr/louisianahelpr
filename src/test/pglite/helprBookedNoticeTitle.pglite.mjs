#!/usr/bin/env node
/**
 * PGlite proof for 20261207154035_helpr_booked_notice_title.sql (FTU-0567, fix queue Q3-16): the hired Helpr's notice.
 *   - the Helpr's escrow notice is titled "You're booked" and says Louisiana Helpr holds the pay (type and link keep);
 *   - the next step (confirm by ...) still follows when the Helpr has not confirmed;
 *   - the poster's "Payment secured" and the payout's "Payout released" are unchanged;
 *   - jobs_notice_email_type still emails it ('You''re booked' -> financial_alerts) and every other line keeps.
 *
 *   node src/test/pglite/helprBookedNoticeTitle.pglite.mjs                     # GREEN (the migration 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/helprBookedNoticeTitle.pglite.mjs  # RED: 'Job funded', as on prod
 */
import { readFileSync, readdirSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const dir = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const files = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
const MIG = "20261207154035_helpr_booked_notice_title.sql";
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

const P = "11111111-1111-1111-1111-111111111111";
const H = "22222222-2222-2222-2222-222222222222";
const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE TABLE public.jobs (id uuid primary key, title text, customer_id uuid, helper_id uuid, status text default 'accepted',
  payment_status text, is_group_job boolean default false, date_needed date, start_time time, helper_confirmed_at timestamptz);
CREATE TABLE public.group_job_helpers (job_id uuid, helper_id uuid);
CREATE TABLE public.payout_transfers (id uuid primary key default gen_random_uuid(), job_id uuid, helper_id uuid, amount_cents int, status text,
  created_at timestamptz not null default clock_timestamp());
CREATE TABLE public.notifications (id uuid primary key default gen_random_uuid(), user_id uuid, title text not null, message text not null,
  type text, link text, job_id uuid, created_at timestamptz NOT NULL DEFAULT clock_timestamp());
CREATE FUNCTION public.log_notification(a uuid, b text, c text, d text, e text, f uuid, g text DEFAULT NULL) RETURNS void LANGUAGE sql AS $$ SELECT $$;
`);
for (const fn of ["notify_on_payment_escrowed", "jobs_notice_email_type"]) await db.exec(newestBefore(fn, MIG));
await db.exec(`CREATE TRIGGER t AFTER UPDATE ON public.jobs FOR EACH ROW EXECUTE FUNCTION public.notify_on_payment_escrowed();`);
if (!skip) {
  const sql = readFileSync(`${dir}${MIG}`, "utf8");
  for (let i = 1; i <= 3; i++) { await db.exec(sql); console.log("apply", i, "ok"); }
}

let fails = 0;
const check = (name, ok, got) => { console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : ` — got ${JSON.stringify(got)}`}`); if (!ok) fails++; };
let n = 0;
const job = async (title, fields = {}) => {
  const id = `00000000-0000-0000-0000-${String(++n).padStart(12, "0")}`;
  await db.query(`INSERT INTO jobs (id, title, customer_id, helper_id, payment_status) VALUES ($1, $2, $3, $4, 'payout_pending')`, [id, title, P, H]);
  for (const [k, v] of Object.entries(fields)) await db.query(`UPDATE jobs SET ${k} = ${v} WHERE id = $1`, [id]);
  await db.query(`DELETE FROM notifications`);
  return id;
};
const rows = async () => (await db.query(`SELECT user_id, title, message, type, link FROM notifications ORDER BY created_at`)).rows;

const j1 = await job("Paint", { helper_confirmed_at: "now()" });
await db.query(`UPDATE jobs SET payment_status = 'escrow' WHERE id = $1`, [j1]);
let r = await rows();
const helpr = r.find((x) => x.user_id === H);
const poster = r.find((x) => x.user_id === P);
check("FTU-0567 the Helpr's notice is titled You're booked", helpr?.title === "You're booked", r);
check("FTU-0567 the message says Louisiana Helpr holds the pay", helpr?.message === 'You\'re booked for "Paint". Louisiana Helpr holds the pay safely and releases it to you after the job is done.', r);
check("type and link keep", helpr?.type === "financial_alerts" && helpr?.link === `/jobs?job=${j1}`, r);
check("the poster's Payment secured keeps", poster?.title === "Payment secured", r);

const j2 = await job("Mow", {
  date_needed: "((now() + interval '3 days') AT TIME ZONE 'America/Chicago')::date",
  start_time: "'09:00'::time",
});
await db.query(`UPDATE jobs SET payment_status = 'escrow' WHERE id = $1`, [j2]);
r = await rows();
check("the next step still follows", /^You're booked for "Mow"\. Louisiana Helpr holds the pay safely and releases it to you after the job is done\. Next: confirm you'll be there by .+\.$/.test(r.find((x) => x.user_id === H)?.message ?? ""), r);

const j3 = await job("Rake");
await db.query(`UPDATE jobs SET payment_status = 'released' WHERE id = $1`, [j3]);
r = await rows();
check("Payout released keeps", r[0]?.title === "Payout released" && r[0]?.message === 'Your pay for "Rake" is on its way to your bank. It lands on your usual payout schedule.', r);

const em = async (type, title) => (await db.query(`SELECT public.jobs_notice_email_type($1, $2) AS t`, [type, title])).rows[0].t;
check("FTU-0567 You're booked is emailed under financial_alerts", (await em("financial_alerts", "You're booked")) === "financial_alerts");
check("Payout released still emailed", (await em("financial_alerts", "Payout released")) === "financial_alerts");
check("the day-before confirm still emailed", (await em("job_update", "Still on for tomorrow?")) === "job_updates");
check("a direct offer still emailed", (await em("new_offers", "You got a direct job offer!")) === "new_offers");

for (const fn of ["notify_on_payment_escrowed", "jobs_notice_email_type"]) {
  const acl = (await db.query(`SELECT proacl::text AS a FROM pg_proc WHERE proname = $1`, [fn])).rows[0]?.a ?? "";
  check(`${fn} grants keep`, !/\b(anon|authenticated)=/.test(acl), acl);
}

console.log(fails ? `\n${fails} FAIL` : "\nALL PASS");
process.exit(fails ? 1 : 0);
