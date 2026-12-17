#!/usr/bin/env node
/**
 * PGlite proof for 20261217110650_job14_notice_words_say_the_next_step.sql (Jobs audit 12-03 lane job-14):
 * the migration applies 3x (replay-safe); the poster's start-time notice says "I'm on my way" and the no-show clock
 * time (JOB-627); the confirm asks text as 'confirm_day' (JOB-632); grants stay as live.
 *
 *   node src/test/pglite/job14NoticeWords.pglite.mjs                     # GREEN
 *   NEW_MIGRATION=skip node src/test/pglite/job14NoticeWords.pglite.mjs  # RED: the words before this migration
 */
import { readFileSync, readdirSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const dir = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const files = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
const MIG = "20261217110650_job14_notice_words_say_the_next_step.sql";
const skip = process.env.NEW_MIGRATION === "skip";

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
CREATE SCHEMA auth; CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT NULL::uuid $$;
CREATE TYPE public.job_status AS ENUM ('open','accepted','in_progress','completed','cancelled','disputed','revision_requested');
CREATE TABLE public.jobs (id uuid primary key, title text, customer_id uuid, helper_id uuid,
  status public.job_status default 'accepted', date_needed date, start_time time,
  helper_on_the_way_at timestamptz, helper_arrived_at timestamptz, poster_confirmed_arrival_at timestamptz,
  helper_completed_at timestamptz, proof_after_urls text[], parent_job_id uuid, is_group_job boolean);
CREATE TABLE public.notifications (id uuid primary key default gen_random_uuid(), user_id uuid, title text not null, message text not null, type text, link text, job_id uuid, created_at timestamptz NOT NULL DEFAULT clock_timestamp());
CREATE TABLE public.notice_insert_order (seq bigserial primary key, notification_id uuid);
CREATE FUNCTION public.note_notice_order() RETURNS trigger LANGUAGE plpgsql AS $o$
BEGIN INSERT INTO public.notice_insert_order (notification_id) VALUES (NEW.id); RETURN NEW; END $o$;
CREATE TRIGGER trg_note_notice_order AFTER INSERT ON public.notifications FOR EACH ROW EXECUTE FUNCTION public.note_notice_order();
CREATE TABLE public.notification_preferences (user_id uuid, transit_updates boolean default true, work_status boolean default true);
CREATE TABLE public.profiles (user_id uuid, full_name text);
CREATE FUNCTION public.member_display_name(p_full text, p_fallback text) RETURNS text LANGUAGE sql AS $$
  SELECT COALESCE(NULLIF(split_part(btrim(p_full),' ',1),'') || COALESCE(' ' || NULLIF(left(split_part(btrim(p_full),' ',2),1),'') || '.', ''), p_fallback) $$;
CREATE FUNCTION public.send_notice_email(a uuid, b text, c text, d text, e text, f uuid) RETURNS void LANGUAGE sql AS $$ SELECT $$;
CREATE FUNCTION public.log_notification(a uuid, b text, c text, d text, e text, f uuid, g text DEFAULT NULL) RETURNS void LANGUAGE sql AS $$ SELECT $$;
INSERT INTO profiles VALUES ('${P}','Pat Poster'),('${H}','Yusef Bell');
`);
for (const fn of ["notify_poster_on_status_change", "sms_kind_for"]) await db.exec(newestBefore(fn, MIG));
await db.exec(`CREATE TRIGGER t AFTER UPDATE ON public.jobs FOR EACH ROW EXECUTE FUNCTION public.notify_poster_on_status_change();`);

if (!skip) {
  const sql = readFileSync(`${dir}${MIG}`, "utf8");
  for (let i = 1; i <= 3; i++) { await db.exec(sql); console.log("apply", i, "ok"); }
}

let fails = 0;
const check = (name, ok, got) => { console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : ` — got ${JSON.stringify(got)}`}`); if (!ok) fails++; };
let n = 0;
async function job(start) {
  const id = `00000000-0000-0000-0000-${String(++n).padStart(12, "0")}`;
  await db.query(`INSERT INTO jobs (id, title, customer_id, helper_id, date_needed, start_time) VALUES ($1, $2, $3, $4, '2026-11-07', $5)`, [id, `Job ${n}`, P, H, start]);
  return id;
}
const last = async (id) => (await db.query(`SELECT n.title, n.message FROM notifications n JOIN notice_insert_order o ON o.notification_id = n.id WHERE n.job_id = $1 ORDER BY o.seq DESC LIMIT 1`, [id])).rows[0];

const a = await job("09:00");
await db.query(`UPDATE jobs SET status = 'in_progress' WHERE id = $1`, [a]);
const ra = await last(a);
check("JOB-627 timed, not on the way: I'm on my way and the no-show clock", ra?.title === "Start time passed" && ra?.message === `Yusef B. hasn't tapped I'm on my way for "Job 1" yet. Message them from the job. If they don't come, you can report a no-show from 9:30 AM.`, ra);
const b = await job("09:00");
await db.query(`UPDATE jobs SET helper_on_the_way_at = now() WHERE id = $1`, [b]);
await db.query(`UPDATE jobs SET status = 'in_progress' WHERE id = $1`, [b]);
const rb = await last(b);
check("JOB-627 timed, on the way: says so", rb?.message === `Yusef B. is on the way to "Job 2" but hasn't arrived yet. Message them from the job. If they don't come, you can report a no-show from 9:30 AM.`, rb);
const c = await job(null);
await db.query(`UPDATE jobs SET status = 'in_progress' WHERE id = $1`, [c]);
const rc = await last(c);
check("JOB-627 no start time: the day ended, no 'checked in'", rc?.title === "Job day ended" && rc?.message === `Yusef B. didn't say they were on the way for "Job 3", and its day is over. Open the job to message them or report a no-show.`, rc);

for (const t of ["Still on for tomorrow?", "Confirm you'll be there", "Please confirm"]) {
  const k = (await db.query(`SELECT public.sms_kind_for('job_update', $1, '${P}') AS k`, [t])).rows[0]?.k;
  check(`JOB-632 '${t}' texts as confirm_day`, k === "confirm_day", k);
}
const other = (await db.query(`SELECT public.sms_kind_for('job_update', 'Something else', '${P}') AS k`)).rows[0]?.k;
check("JOB-632 other job updates keep the catch-all", other === "job_update", other);

const acl = (await db.query(`SELECT proname, proacl::text AS a FROM pg_proc WHERE proname IN ('notify_poster_on_status_change','sms_kind_for','nudge_confirm','request_job_schedule_change','respond_job_schedule_change') ORDER BY 1`)).rows;
if (!skip) {
  check("five functions defined", acl.length === 5, acl);
  for (const r of acl) check(`${r.proname}: anon cannot execute`, !/(^|,|\{)anon=/.test(r.a ?? ""), r);
}

console.log(fails ? `${fails} FAIL` : "ALL PASS");
process.exit(fails ? 1 : 0);
