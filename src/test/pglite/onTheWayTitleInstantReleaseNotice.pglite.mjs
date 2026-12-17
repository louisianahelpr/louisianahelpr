#!/usr/bin/env node
/**
 * PGlite proof for 20261217001543_on_the_way_title_and_instant_release_notice.sql:
 *   JOB-275: the on-the-way title leads with the job ("Rake leaves: Yusef B. is on the way"), cut like the arrival's.
 *   JOB-293: a poster with Instant Release on reads "Instant Release approves it for you within 30 minutes", not
 *   "approve by <tomorrow>"; a come-back job and a poster without the switch keep the 24-hour words.
 *
 *   node src/test/pglite/onTheWayTitleInstantReleaseNotice.pglite.mjs                     # GREEN
 *   NEW_MIGRATION=skip node src/test/pglite/onTheWayTitleInstantReleaseNotice.pglite.mjs  # RED
 */
import { readFileSync, readdirSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const dir = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const files = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
const MIG = "20261217001543_on_the_way_title_and_instant_release_notice.sql";
const skip = process.env.NEW_MIGRATION === "skip";
if (skip) console.log("NEW_MIGRATION=skip: running WITHOUT the new migration (expect FAILs)");

function newestBefore(fn, before) {
  const re = new RegExp(`CREATE\\s+OR\\s+REPLACE\\s+FUNCTION\\s+public\\.${fn}\\s*\\([\\s\\S]*?AS\\s+(\\0*\\$)[\\s\\S]*?\\1\\s*;`, "gi");
  let found = "";
  for (const f of files) {
    if (f >= before) break;
    for (const m of readFileSync(`${dir}${f}`, "utf8").matchAll(re)) found = m[0];
  }
  if (!found) throw new Error(`no definition of ${fn}`);
  return found;
}

const P = "11111111-1111-1111-1111-111111111111";
const Q = "33333333-3333-3333-3333-333333333333";
const H = "22222222-2222-2222-2222-222222222222";
const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE TYPE public.job_status AS ENUM ('open','accepted','in_progress','revision_requested','completed','cancelled','disputed');
CREATE TABLE public.jobs (id uuid primary key, title text, customer_id uuid, helper_id uuid,
  status public.job_status default 'accepted', date_needed date, start_time time,
  helper_on_the_way_at timestamptz, helper_arrived_at timestamptz, helper_arrival_verified_at timestamptz,
  poster_confirmed_arrival_at timestamptz, helper_completed_at timestamptz, proof_after_urls text[]);
CREATE TABLE public.job_continue_days (job_id uuid, new_date date, done_without_new_photo_at timestamptz, created_at timestamptz default now());
CREATE TABLE public.refund_requests (job_id uuid, status text, closed_reason text);
CREATE TABLE public.notifications (id uuid primary key default gen_random_uuid(), user_id uuid, title text not null, message text not null, type text, link text, job_id uuid, created_at timestamptz NOT NULL DEFAULT clock_timestamp());
CREATE TABLE public.notice_insert_order (seq bigserial primary key, notification_id uuid);
CREATE FUNCTION public.note_notice_order() RETURNS trigger LANGUAGE plpgsql AS $o$
BEGIN INSERT INTO public.notice_insert_order (notification_id) VALUES (NEW.id); RETURN NEW; END $o$;
CREATE TRIGGER trg_note_notice_order AFTER INSERT ON public.notifications FOR EACH ROW EXECUTE FUNCTION public.note_notice_order();
CREATE TABLE public.profiles (user_id uuid, full_name text, auto_release_on_complete boolean NOT NULL DEFAULT false);
CREATE FUNCTION public.member_display_name(p_full text, p_fallback text) RETURNS text LANGUAGE sql AS $$
  SELECT COALESCE(NULLIF(split_part(btrim(p_full),' ',1),'') || COALESCE(' ' || NULLIF(left(split_part(btrim(p_full),' ',2),1),'') || '.', ''), p_fallback) $$;
CREATE FUNCTION public.log_notification(a uuid, b text, c text, d text, e text, f uuid, g text DEFAULT NULL) RETURNS void LANGUAGE sql AS $$ SELECT $$;
CREATE FUNCTION public.send_notice_email(a uuid, b text, c text, d text, e text, f uuid) RETURNS void LANGUAGE sql AS $$ SELECT $$;
INSERT INTO profiles VALUES ('${P}','Pat Poster', false),('${Q}','Quinn Instant', true),('${H}','Yusef Bell', false);
`);
await db.exec(newestBefore("notify_poster_on_status_change", MIG));
await db.exec(`CREATE TRIGGER t AFTER UPDATE ON public.jobs FOR EACH ROW EXECUTE FUNCTION public.notify_poster_on_status_change();`);
if (!skip) {
  const sql = readFileSync(`${dir}${MIG}`, "utf8");
  for (let i = 1; i <= 3; i++) { await db.exec(sql); console.log("apply", i, "ok"); }
}

let fails = 0;
const check = (name, ok, got) => { console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : ` — got ${JSON.stringify(got)}`}`); if (!ok) fails++; };
let n = 0;
async function job(title, poster = P, status = "accepted") {
  const id = `00000000-0000-0000-0000-${String(++n).padStart(12, "0")}`;
  await db.query(`INSERT INTO jobs (id, title, customer_id, helper_id, status, date_needed, start_time) VALUES ($1, $2, $3, $4, $5, '2026-11-07', '09:00')`, [id, title, poster, H, status]);
  return id;
}
const last = async (id) => (await db.query(`SELECT n.title, n.message FROM notifications n JOIN notice_insert_order o ON o.notification_id = n.id WHERE n.job_id = $1 ORDER BY o.seq DESC LIMIT 1`, [id])).rows[0];
const onTheWay = (id) => db.query(`UPDATE jobs SET helper_on_the_way_at = now() WHERE id = $1`, [id]);
const done = (id) => db.query(`UPDATE jobs SET helper_completed_at = now() WHERE id = $1`, [id]);

const a = await job("Rake leaves");
await onTheWay(a);
check("JOB-275: on the way leads with the job", (await last(a))?.title === "Rake leaves: Yusef B. is on the way", await last(a));
const b = await job("Clean out the garage and the attic before Sunday");
await onTheWay(b);
check("JOB-275: a long title is cut like the arrival's", (await last(b))?.title === "Clean out the garage…: Yusef B. is on the way", await last(b));
const c = await job("  ");
await onTheWay(c);
check("JOB-275: a blank title keeps the old words", (await last(c))?.title === "Yusef B. is on the way", await last(c));

const instant = 'Yusef B. finished "Mow". Instant Release approves it for you within 30 minutes. Something wrong? Open the job now and tap Something\'s not right.';
const d = await job("Mow", Q, "in_progress");
await done(d);
check("JOB-293: Instant Release poster reads the 30-minute line", (await last(d))?.message === instant, await last(d));
const e = await job("Mow", P, "in_progress");
await done(e);
check("JOB-293: no switch keeps 'approve by'", /approve by /.test((await last(e))?.message ?? ""), await last(e));
const f = await job("Mow", Q, "in_progress");
await db.query(`INSERT INTO refund_requests VALUES ($1, 'coming_back', NULL)`, [f]);
await done(f);
check("JOB-293: a come-back job keeps 'approve by' (the instant set skips it)", /approve by /.test((await last(f))?.message ?? ""), await last(f));
const g = await job("Mow", Q, "in_progress");
await db.query(`UPDATE jobs SET helper_arrived_at = now() WHERE id = $1`, [g]);
check("arrival title unchanged", (await last(g))?.title === "Mow: Yusef B. has arrived", await last(g));

const acl = (await db.query(`SELECT proacl::text AS a FROM pg_proc WHERE proname = 'notify_poster_on_status_change'`)).rows[0]?.a ?? "";
check("anon and authenticated cannot execute", skip || (!/\banon=/.test(acl) && !/\bauthenticated=/.test(acl)), acl);

console.log(fails ? `\n${fails} FAIL` : "\nALL PASS");
process.exit(fails ? 1 : 0);
