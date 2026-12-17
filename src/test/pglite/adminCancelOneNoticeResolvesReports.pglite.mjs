#!/usr/bin/env node
/**
 * PGlite proof for 20261216185519_admin_cancel_one_notice_resolves_reports.sql (Jobs audit JOB-573 + JOB-568):
 *   - JOB-573: an admin Remove or Cancel of a one-off job with a hired Helpr (accepted / in progress) tells that Helpr
 *     ONCE, through record_backout_notice ('Helpr support' banner + email). notify_on_job_update's 'Job cancelled ...
 *     by our team.' is skipped for exactly that case. A crew still gets notify_on_job_update's notice (the backout
 *     notice skips crews), and the session's app.sanctioned_cancel is put back after the call.
 *   - JOB-568: a removal resolves every open report on the job and on its applications, messages and reviews; a
 *     closed report, a report on another job, and every report after an Override > Cancel are left alone.
 *
 *   node src/test/pglite/adminCancelOneNoticeResolvesReports.pglite.mjs                    # GREEN (migration 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/adminCancelOneNoticeResolvesReports.pglite.mjs # RED (previous body)
 *
 * World: notify_on_job_update and record_backout_notice are the LIVE newest bodies, read from their files; the email
 * sender, the notice text and the display name are stubs. pglite is not a dependency: loaded from ~/.lh-pglite.
 */
import { readFileSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const PREV = "20261206143054_admin_cancel_tells_the_crew.sql";
const THIS = "20261216185519_admin_cancel_one_notice_resolves_reports.sql";
const NOTIFY = "20261109231855_job_cancel_notice_says_who.sql";
const BACKOUT = "20261202015407_support_cancel_says_helpr_support.sql";
const skip = process.env.NEW_MIGRATION === "skip";

/** One CREATE FUNCTION statement out of a migration file, up to its closing dollar tag. */
function fnFrom(file, name, tag) {
  const src = readFileSync(DIR + file, "utf8");
  const start = src.indexOf(`CREATE OR REPLACE FUNCTION public.${name}(`);
  const end = src.indexOf(`${tag};`, start);
  if (start < 0 || end < 0) throw new Error(`${name} not found in ${file}`);
  return src.slice(start, end + tag.length + 1);
}
/** admin_cancel_job and its grants out of a migration file (the rest of PREV is other objects). */
function cancelFrom(file) {
  const src = readFileSync(DIR + file, "utf8");
  const start = src.indexOf("CREATE OR REPLACE FUNCTION public.admin_cancel_job(");
  const g = "GRANT EXECUTE ON FUNCTION public.admin_cancel_job(uuid, text, text, boolean) TO authenticated, service_role;";
  const end = src.indexOf(g, start);
  if (start < 0 || end < 0) throw new Error(`admin_cancel_job not found in ${file}`);
  return src.slice(start, end + g.length);
}

const id = (n) => `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`;
const [ADMIN, POSTER, HELPR, CREW1, REPORTER] = [1, 2, 3, 5, 7].map(id);
const [SOLO, CREW, OPEN_JOB, OVERRIDE, OTHER] = [11, 12, 13, 14, 15].map(id);
const [APP, MSG, REV, OTHER_APP] = [21, 22, 23, 24].map(id);
const R = (n) => `55555555-0000-0000-0000-${String(n).padStart(12, "0")}`;

const db = new PGlite();
await db.exec(`
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN CREATE ROLE service_role; END IF;
END $$;
CREATE SCHEMA IF NOT EXISTS auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role;
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
CREATE TYPE public.app_role AS ENUM ('admin', 'moderator', 'user');
CREATE TABLE public.user_roles (user_id uuid NOT NULL, role public.app_role NOT NULL);
CREATE FUNCTION public.has_role(_user_id uuid, _role public.app_role) RETURNS boolean
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
  AS $$ SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = _user_id AND role = _role) $$;
CREATE TABLE public.jobs (
  id uuid PRIMARY KEY, title text NOT NULL DEFAULT 'Move a couch', customer_id uuid, helper_id uuid,
  status text NOT NULL, payment_status text, payout_scheduled_at timestamptz,
  cancellation_reason text, cancelled_at timestamptz, cancelled_by uuid, cancellation_fee numeric,
  removal_reason text, removed_at timestamptz, removed_by uuid, is_group_job boolean DEFAULT false,
  parent_job_id uuid, helper_confirmed_at timestamptz, direct_offer_status text, offered_to_helper_id uuid
);
CREATE TABLE public.group_job_helpers (id bigserial PRIMARY KEY, job_id uuid NOT NULL, helper_id uuid NOT NULL);
CREATE TABLE public.job_cancel_id_waivers (job_id uuid PRIMARY KEY, created_at timestamptz NOT NULL DEFAULT now(), reason text NOT NULL);
CREATE TABLE public.admin_audit_log (id bigserial PRIMARY KEY, admin_id uuid, action text NOT NULL, target_type text, target_id text, details jsonb);
CREATE TABLE public.notifications (id bigserial PRIMARY KEY, user_id uuid, title text, message text, type text, link text, job_id uuid);
CREATE TABLE public.profiles (user_id uuid PRIMARY KEY, full_name text, ban_status text);
CREATE TABLE public.backout_notices (id bigserial PRIMARY KEY, job_id uuid, user_id uuid, actor_name text, backout_kind text);
CREATE TABLE public.sent_emails (user_id uuid, job_id uuid, title text);
CREATE FUNCTION public.member_display_name(p text, q text) RETURNS text LANGUAGE sql AS $$ SELECT p $$;
CREATE FUNCTION public.job_payment_is_listed(p text) RETURNS boolean LANGUAGE sql AS $$ SELECT true $$;
CREATE FUNCTION public.backout_notice_text(p_kind text, p_actor text, p_title text, OUT title text, OUT message text)
  LANGUAGE sql AS $$ SELECT 'Job cancelled', '"' || p_title || '" was cancelled by ' || p_actor || '.' $$;
CREATE FUNCTION public.send_backout_email(p_user uuid, p_job uuid, p_title text, p_message text, p_link text) RETURNS void
  LANGUAGE sql AS $$ INSERT INTO public.sent_emails VALUES (p_user, p_job, p_title) $$;
CREATE TABLE public.applications (id uuid PRIMARY KEY, job_id uuid);
CREATE TABLE public.messages (id uuid PRIMARY KEY, job_id uuid);
CREATE TABLE public.reviews (id uuid PRIMARY KEY, job_id uuid);
CREATE TABLE public.reports (id uuid PRIMARY KEY, reporter_id uuid, reported_id uuid NOT NULL, reported_type text NOT NULL, status text NOT NULL);
-- Stub of trg_reports_zz_reporter_outcome: one row per status change, so a second "took action" would show.
CREATE TABLE public.report_outcomes (report_id uuid, status text);
CREATE FUNCTION public.stub_reporter_outcome() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN INSERT INTO public.report_outcomes VALUES (NEW.id, NEW.status); RETURN NULL; END $$;
CREATE TRIGGER trg_reports_zz_reporter_outcome AFTER UPDATE OF status ON public.reports
  FOR EACH ROW WHEN (NEW.status IS DISTINCT FROM OLD.status AND NEW.status IN ('resolved', 'dismissed'))
  EXECUTE FUNCTION public.stub_reporter_outcome();
`);
await db.exec(fnFrom(NOTIFY, "notify_on_job_update", "$function$"));
await db.exec(`CREATE TRIGGER on_job_update AFTER UPDATE ON public.jobs FOR EACH ROW EXECUTE FUNCTION public.notify_on_job_update();`);
await db.exec(fnFrom(BACKOUT, "record_backout_notice", "$fn$"));
await db.exec(`CREATE TRIGGER trg_jobs_record_backout_notice AFTER UPDATE ON public.jobs FOR EACH ROW EXECUTE FUNCTION public.record_backout_notice();`);
await db.exec(cancelFrom(PREV));
if (!skip) for (let i = 0; i < 3; i++) await db.exec(readFileSync(DIR + THIS, "utf8"));

await db.exec(`
INSERT INTO public.user_roles VALUES ('${ADMIN}', 'admin');
INSERT INTO public.profiles VALUES ('${POSTER}', 'Pat Poster', NULL), ('${HELPR}', 'Hal Helpr', NULL);
INSERT INTO public.jobs (id, customer_id, helper_id, status, payment_status, is_group_job, helper_confirmed_at) VALUES
  ('${SOLO}', '${POSTER}', '${HELPR}', 'accepted', 'escrow', false, now()),
  ('${CREW}', '${POSTER}', NULL, 'accepted', 'escrow', true, NULL),
  ('${OPEN_JOB}', '${POSTER}', NULL, 'open', 'escrow', false, NULL),
  ('${OVERRIDE}', '${POSTER}', '${HELPR}', 'in_progress', 'escrow', false, now()),
  ('${OTHER}', '${POSTER}', NULL, 'open', 'escrow', false, NULL);
INSERT INTO public.group_job_helpers (job_id, helper_id) VALUES ('${CREW}', '${CREW1}');
INSERT INTO public.applications VALUES ('${APP}', '${SOLO}'), ('${OTHER_APP}', '${OTHER}');
INSERT INTO public.messages VALUES ('${MSG}', '${SOLO}');
INSERT INTO public.reviews VALUES ('${REV}', '${SOLO}');
INSERT INTO public.reports VALUES
  ('${R(1)}', '${REPORTER}', '${SOLO}', 'job', 'new'),
  ('${R(2)}', '${REPORTER}', '${SOLO}', 'job', 'investigating'),
  ('${R(3)}', '${REPORTER}', '${APP}', 'application', 'pending'),
  ('${R(4)}', '${REPORTER}', '${MSG}', 'message', 'new'),
  ('${R(5)}', '${REPORTER}', '${REV}', 'review', 'new'),
  ('${R(6)}', '${REPORTER}', '${SOLO}', 'job', 'dismissed'),
  ('${R(7)}', '${REPORTER}', '${OTHER}', 'job', 'new'),
  ('${R(8)}', '${REPORTER}', '${OTHER_APP}', 'application', 'new'),
  ('${R(9)}', '${REPORTER}', '${OVERRIDE}', 'job', 'new');
GRANT SELECT, UPDATE ON public.jobs TO authenticated;
`);

let fails = 0;
const check = (ok, what) => { console.log(`${ok ? "PASS" : "FAIL"} ${what}`); if (!ok) fails += 1; };
async function call(job, expected, removal) {
  try {
    await db.exec(`BEGIN; SET LOCAL ROLE authenticated; SELECT set_config('request.jwt.claim.sub', '${ADMIN}', true);`);
    await db.query(`SELECT public.admin_cancel_job($1, $2, 'Spam listing', $3)`, [job, expected, removal]);
    const flag = (await db.query(`SELECT COALESCE(current_setting('app.sanctioned_cancel', true), 'off') AS f`)).rows[0].f;
    await db.exec("COMMIT;");
    return { err: "", flag };
  } catch (e) {
    await db.exec("ROLLBACK;");
    return { err: String(e.message ?? e), flag: null };
  }
}
const bell = async (j, u) => (await db.query(`SELECT title, message FROM public.notifications WHERE link = '/jobs?job=' || $1::text AND user_id = $2`, [j, u])).rows;
const banner = async (j, u) => (await db.query(`SELECT actor_name FROM public.backout_notices WHERE job_id = $1 AND user_id = $2`, [j, u])).rows;
const status = async (r) => (await db.query(`SELECT status FROM public.reports WHERE id = $1`, [r])).rows[0].status;
const outcomes = async (r) => (await db.query(`SELECT status FROM public.report_outcomes WHERE report_id = $1`, [r])).rows.length;

// 1. JOB-573: a hired single Helpr's job removed: one notice, the 'Helpr support' banner (+ email), no bell duplicate.
const r1 = await call(SOLO, "accepted", true);
check(r1.err === "", `admin removes a hired Helpr's job (${r1.err || "ok"})`);
const b1 = await banner(SOLO, HELPR);
check(b1.length === 1 && b1[0].actor_name === "Helpr support", `the Helpr gets one 'Helpr support' backout notice (${JSON.stringify(b1)})`);
check((await bell(SOLO, HELPR)).length === 0, `no second 'Job cancelled ... by our team.' notice (${JSON.stringify(await bell(SOLO, HELPR))})`);
check(r1.flag === "off", `app.sanctioned_cancel is put back after the call (${r1.flag})`);

// 2. A crew job still gets notify_on_job_update's notice (the backout notice skips crews).
const r2 = await call(CREW, "accepted", true);
check(r2.err === "", `admin removes a crew job (${r2.err || "ok"})`);
const n2 = await bell(CREW, CREW1);
check(n2.length === 1 && /by our team\.$/.test(n2[0].message), `the crew member is still told (${JSON.stringify(n2)})`);

// 3. Override > Cancel of an in-progress job: one notice too, and its report is NOT resolved (not a removal).
const r3 = await call(OVERRIDE, "in_progress", false);
check(r3.err === "", `admin cancels an in-progress job by override (${r3.err || "ok"})`);
check((await banner(OVERRIDE, HELPR)).length === 1 && (await bell(OVERRIDE, HELPR)).length === 0, "override cancel: one Helpr notice");
check((await status(R(9))) === "new", "an override cancel leaves the job's report open");

// 4. JOB-568: the removal resolved every open report on the job, its application, message and review, once each.
for (const [r, what] of [[R(1), "job (new)"], [R(2), "job (investigating)"], [R(3), "application"], [R(4), "message"], [R(5), "review"]]) {
  check((await status(r)) === "resolved" && (await outcomes(r)) === 1, `${what} report resolved, reporter told once`);
}
check((await status(R(6))) === "dismissed" && (await outcomes(R(6))) === 0, "an already-dismissed report is left alone");
check((await status(R(7))) === "new" && (await status(R(8))) === "new", "reports on another job are left alone");

// 5. An open job with nobody hired: removal still works and reports nothing extra.
const r5 = await call(OPEN_JOB, "open", true);
check(r5.err === "", `admin removes an open job (${r5.err || "ok"})`);

console.log(fails === 0 ? "\nGREEN: every check passed" : `\nRED: ${fails} check(s) failed`);
process.exit(fails === 0 ? 0 : 1);
