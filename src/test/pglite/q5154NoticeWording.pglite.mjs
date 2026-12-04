#!/usr/bin/env node
/**
 * PGlite proof for 20261203210000_q5_154_notice_wording.sql (fix queue 12-3, Q5-154): the notices a Helpr reads.
 *   FTU-0553/FTU-1747 the confirm reminder says 'tap Confirm' and the repost says it isn't a strike;
 *   FTU-0586 payout says the bank and the schedule (amount lookup and no-amount fallback keep);
 *   FTU-0546 'Job funded' message is plain good news (title, type, link keep);
 *   FTU-1008 / FTU-1747 the delivery offer and the on-the-way HINT bodies carry the new words.
 *
 *   node src/test/pglite/q5154NoticeWording.pglite.mjs                     # GREEN
 *   NEW_MIGRATION=skip node src/test/pglite/q5154NoticeWording.pglite.mjs  # RED: the old words, as on prod
 */
import { readFileSync, readdirSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const dir = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const files = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
const MIG = "20261203210000_q5_154_notice_wording.sql";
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
  payment_status text, is_group_job boolean default false, parent_job_id uuid, date_needed date, start_time time,
  helper_confirmed_at timestamptz, helper_dayof_confirmed_at timestamptz, response_deadline timestamptz,
  dayof_confirm_reminder_sent_at timestamptz, dayof_unanswered_poster_alert_sent_at timestamptz, start_reminder_sent_at timestamptz);
CREATE TABLE public.applications (job_id uuid, helper_id uuid, status text, closed_reason text);
CREATE TABLE public.group_job_helpers (job_id uuid, helper_id uuid);
CREATE TABLE public.payout_transfers (id uuid primary key default gen_random_uuid(), job_id uuid, helper_id uuid, amount_cents int, status text,
  created_at timestamptz not null default clock_timestamp());
CREATE TABLE public.notifications (id uuid primary key default gen_random_uuid(), user_id uuid, title text not null, message text not null,
  type text, link text, job_id uuid, created_at timestamptz NOT NULL DEFAULT clock_timestamp());
CREATE FUNCTION public.log_notification(a uuid, b text, c text, d text, e text, f uuid, g text DEFAULT NULL) RETURNS void LANGUAGE sql AS $$ SELECT $$;
CREATE FUNCTION public.job_posted_by_seed(u uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
`);
for (const fn of ["notify_on_payment_escrowed", "sweep_confirm_reminders_and_repost", "helpr_task_offer_online", "helper_mark_on_the_way"]) {
  await db.exec(newestBefore(fn, MIG));
}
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
  await db.query(`DELETE FROM notifications WHERE job_id = $1 OR link LIKE '%' || $1::text`, [id]);
  return id;
};
const notes = async (j) => (await db.query(`SELECT title, message, type, link FROM notifications WHERE job_id = $1 OR link LIKE '%' || $2`, [j, j])).rows;

// FTU-0586: payout, with and without a transfer row.
const j1 = await job("Trim the hedges");
await db.query(`INSERT INTO payout_transfers (job_id, helper_id, amount_cents, status) VALUES ($1, $2, 4200, 'paid')`, [j1, H]);
await db.query(`UPDATE jobs SET payment_status = 'released' WHERE id = $1`, [j1]);
let r = await notes(j1);
check("FTU-0586 payout names the amount and the bank", r[0]?.message === 'Your $42.00 pay for "Trim the hedges" is on its way to your bank. It lands on your usual payout schedule.', r);
check("FTU-0586 title, type and link keep", r[0]?.title === "Payout released" && r[0]?.type === "financial_alerts" && r[0]?.link === "/profile?tab=earnings", r);
const j2 = await job("Rake");
await db.query(`UPDATE jobs SET payment_status = 'released' WHERE id = $1`, [j2]);
r = await notes(j2);
check("FTU-0586 no transfer row: no amount, still the bank", r[0]?.message === 'Your pay for "Rake" is on its way to your bank. It lands on your usual payout schedule.', r);

// FTU-0546: job funded, already confirmed (no next step).
const j3 = await job("Paint", { helper_confirmed_at: "now()" });
await db.query(`UPDATE jobs SET payment_status = 'escrow' WHERE id = $1`, [j3]);
r = (await notes(j3)).filter((x) => x.link === `/jobs?job=${j3}`);
check("FTU-0546 job funded reads as good news", r[0]?.title === "Job funded"
  && r[0]?.message === 'The person who posted this job paid for "Paint". We hold the money safely and pay you after the job is approved.', r);

// FTU-0553 / FTU-1747: the reminder (start in 10 h) and the repost (start in 1 h).
const startIn = (h) => ({
  date_needed: `((now() + interval '${h} hours') AT TIME ZONE 'America/Chicago')::date`,
  start_time: `((now() + interval '${h} hours') AT TIME ZONE 'America/Chicago')::time`,
  helper_confirmed_at: "now()",
});
const j4 = await job("Mow", startIn(10));
const j5 = await job("Wash", startIn(1));
await db.query(`INSERT INTO applications VALUES ($1, $2, 'accepted', NULL)`, [j5, H]);
await db.query(`SELECT public.sweep_confirm_reminders_and_repost()`);
r = await notes(j4);
check("FTU-0553/FTU-1747 reminder says tap Confirm", r[0]?.message === 'Open "Mow" and tap Confirm. If you haven\'t confirmed 2 hours before it starts, it\'s reposted to other Helprs.', r);
r = (await notes(j5)).filter((x) => x.title === "Job reposted");
check("FTU-0553 repost says it isn't a strike", r[0]?.message === 'You didn\'t confirm "Wash" 2 hours before it started, so it was reposted to other Helprs. Don\'t go. This isn\'t a strike.', r);

// FTU-1008 / FTU-1747: the live bodies.
const src = async (fn) => (await db.query(`SELECT prosrc FROM pg_proc WHERE proname = $1`, [fn])).rows[0]?.prosrc ?? "";
check("FTU-1008 delivery offer says a trip", (await src("helpr_task_offer_online")).includes("'$%s for a %s-mile trip · pickup in %s'"));
check("FTU-1747 on-the-way HINT says tap Confirm", (await src("helper_mark_on_the_way")).includes("HINT = 'Open the job and tap Confirm before heading out.'"));
check("FTU-1008 rendered", (await db.query(`SELECT format('$%s for a %s-mile trip · pickup in %s', (2300 / 100)::text, 7, 'Mid City') AS m`)).rows[0].m === "$23 for a 7-mile trip · pickup in Mid City");

for (const [fn, bad] of [["notify_on_payment_escrowed", /\b(anon|authenticated)=/], ["sweep_confirm_reminders_and_repost", /\b(anon|authenticated)=/], ["helper_mark_on_the_way", /\banon=/]]) {
  const acl = (await db.query(`SELECT proacl::text AS a FROM pg_proc WHERE proname = $1`, [fn])).rows[0]?.a ?? "";
  check(`${fn} grants keep`, !bad.test(acl), acl);
}

console.log(fails ? `\n${fails} FAIL` : "\nALL PASS");
process.exit(fails ? 1 : 0);
