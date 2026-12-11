/**
 * Fix queue 1203, packet Q4-67, review follow-up: PGlite proof for 20261209233500_q4_67_review_followup.sql.
 *
 *   node src/test/pglite/q467ReviewFollowup.pglite.mjs
 *   NEW_MIGRATION=skip node ...   -> the same checks against the previous definitions (expected FAIL lines)
 *
 * JOB-050: a new job with no parish gets it from its ZIP (BEFORE INSERT); a parish the client sent is kept.
 * JOB-298: a Helpr's done on a job still 'accepted' (status -> in_progress in the same write) tells the poster
 *          "<Helpr> marked the job complete", once, never "Work has started".
 * JOB-288: a job with the poster's stamp and no Helpr done stays on the Stuck jobs list and its alert stays open.
 *
 * Applies the previous newest definitions (extracted verbatim from their files) and then the new migration 3x.
 */
import { readFileSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const mig = (f) => readFileSync(new URL(`../../../supabase/migrations/${f}`, import.meta.url).pathname, "utf8");
const NEW = "20261209233500_q4_67_review_followup.sql";

/** One CREATE FUNCTION statement (through the first line naming `end`) out of an older migration, verbatim. */
function extract(file, name, end) {
  const s = mig(file);
  const i = s.indexOf(`CREATE OR REPLACE FUNCTION public.${name}(`);
  const g = s.indexOf(end, i);
  return s.slice(i, s.indexOf("\n", g) + 1);
}

let failures = 0;
const check = (name, ok, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
  if (!ok) failures++;
};

const ADMIN = "dddddddd-0000-4000-8000-000000000001";
const POSTER = "aaaaaaaa-0000-4000-8000-000000000001";
const HELPR = "bbbbbbbb-0000-4000-8000-000000000001";
const J = "eeeeeeee-0000-4000-8000-000000000001";
const J2 = "eeeeeeee-0000-4000-8000-000000000002";
const J3 = "eeeeeeee-0000-4000-8000-000000000003";
const J4 = "eeeeeeee-0000-4000-8000-000000000004";

const db = new PGlite();
await db.exec(`
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN CREATE ROLE service_role; END IF;
END $$;
CREATE SCHEMA IF NOT EXISTS auth;
CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS
  $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
CREATE TYPE public.app_role AS ENUM ('admin','customer','helper');
CREATE TABLE public.user_roles (user_id uuid, role public.app_role);
CREATE OR REPLACE FUNCTION public.has_role(_uid uuid, _role public.app_role) RETURNS boolean
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS
  $$ SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = _uid AND role = _role) $$;
CREATE TYPE public.job_status AS ENUM ('open','accepted','in_progress','revision_requested','completed','cancelled','disputed');
CREATE TABLE public.jobs (id uuid PRIMARY KEY, title text, customer_id uuid, helper_id uuid, budget numeric,
  location text, zip_code text, parish text,
  date_needed date, start_time time, estimated_hours numeric, status public.job_status, payment_status text,
  helper_on_the_way_at timestamptz, helper_arrived_at timestamptz, helper_arrival_verified_at timestamptz,
  poster_confirmed_arrival_at timestamptz, proof_after_urls text[],
  helper_completed_at timestamptz, poster_completed_at timestamptz, is_seed boolean);
CREATE TABLE public.louisiana_zip_parishes (zip_code text PRIMARY KEY, parish text);
INSERT INTO public.louisiana_zip_parishes VALUES ('70501', 'Lafayette'), ('70112', 'Orleans');
CREATE OR REPLACE FUNCTION public.get_parish_for_city(p text) RETURNS text LANGUAGE sql STABLE AS $$ SELECT NULL::text $$;
CREATE TABLE public.profiles (user_id uuid PRIMARY KEY, full_name text);
INSERT INTO public.profiles VALUES ('${HELPR}', 'Dana Smith');
CREATE OR REPLACE FUNCTION public.member_display_name(p text, fallback text) RETURNS text LANGUAGE sql IMMUTABLE AS
  $$ SELECT COALESCE(NULLIF(split_part(btrim(p), ' ', 1), ''), fallback) $$;
CREATE TABLE public.notifications (id serial, user_id uuid, title text NOT NULL, message text NOT NULL, type text, link text, job_id uuid);
CREATE TABLE public.sent_emails (title text);
CREATE OR REPLACE FUNCTION public.log_notification(a uuid, b text, c text, d text, e text, f uuid) RETURNS void LANGUAGE sql AS $$ SELECT $$;
CREATE OR REPLACE FUNCTION public.send_notice_email(a uuid, t text, m text, c text, l text, j uuid) RETURNS void LANGUAGE sql AS
  $$ INSERT INTO public.sent_emails VALUES (t) $$;
CREATE TABLE public.job_completion_nudges (job_id uuid PRIMARY KEY, first_sent_at timestamptz, second_sent_at timestamptz,
  escalated_at timestamptz, resolved_at timestamptz, resolved_by uuid);
CREATE TABLE public.job_continue_days (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), job_id uuid, new_date date,
  new_start_time time, status text, closed_at timestamptz, created_at timestamptz DEFAULT now(), done_without_new_photo_at timestamptz);
INSERT INTO public.user_roles VALUES ('${ADMIN}', 'admin');
`);
await db.exec(extract("20260923050059_ops_alert_ledger_never_blocks_and_keeps_status_codes.sql", "ops_alert_normalise", "$fn$;"));
// The previous newest definitions.
const OLD_PLACE = "20261012070813_job_address_rederives_zip_and_parish.sql";
await db.exec(extract(OLD_PLACE, "jobs_location_rederives_place", "$fn$;"));
await db.exec(`CREATE TRIGGER zzzzzz_jobs_location_rederives_place BEFORE UPDATE OF location ON public.jobs
  FOR EACH ROW EXECUTE FUNCTION public.jobs_location_rederives_place();`);
await db.exec(extract("20261203233936_arrival_notice_says_when_the_poster_must_confirm.sql", "notify_poster_on_status_change", "GRANT EXECUTE ON FUNCTION public.notify_poster_on_status_change()"));
await db.exec(`CREATE TRIGGER trg_notify_poster_status AFTER UPDATE ON public.jobs FOR EACH ROW EXECUTE FUNCTION public.notify_poster_on_status_change();`);
await db.exec(extract("20261115185124_stalled_queue_drops_finished_jobs.sql", "admin_stalled_job_queue", "GRANT EXECUTE ON FUNCTION public.admin_stalled_job_queue("));
await db.exec(extract("20261203191654_declutter_held_listings_reach_the_admin.sql", "admin_queue_still_pending", "GRANT EXECUTE ON FUNCTION public.admin_queue_still_pending("));
await db.exec(extract("20261203191654_declutter_held_listings_reach_the_admin.sql", "admin_alert_close_rule", "GRANT EXECUTE ON FUNCTION public.admin_alert_close_rule("));

if (process.env.NEW_MIGRATION !== "skip") {
  for (let i = 0; i < 3; i++) await db.exec(mig(NEW));
  console.log("applied the new migration 3x");
}

const q = async (sql) => (await db.query(sql)).rows;

// ── JOB-050 ──
await db.exec(`INSERT INTO public.jobs (id, title, location, zip_code, parish, status) VALUES
  ('${J}', 'No parish sent', '100 Oak St, Lafayette, LA 70501', '70501', NULL, 'open'),
  ('${J2}', 'Parish sent', '100 Oak St, Lafayette, LA 70501', '70501', 'Kept Parish', 'open'),
  ('${J3}', 'ZIP only in the address', '1 Canal St, New Orleans, LA 70112', NULL, NULL, 'open'),
  ('${J4}', 'Unknown ZIP', '1 Nowhere Rd, Somewhere, LA 70999', '70999', NULL, 'open')`);
const parish = async (id) => (await q(`SELECT parish FROM public.jobs WHERE id = '${id}'`))[0].parish;
check("JOB-050: a job posted with no parish gets it from its ZIP", (await parish(J)) === "Lafayette", String(await parish(J)));
check("JOB-050: a parish the client sent is kept", (await parish(J2)) === "Kept Parish");
check("JOB-050: no zip_code sent, the address's ZIP is used", (await parish(J3)) === "Orleans", String(await parish(J3)));
check("JOB-050: a ZIP Louisiana does not have leaves parish NULL", (await parish(J4)) === null);
await db.exec(`UPDATE public.jobs SET location = '1 Canal St, New Orleans, LA 70112' WHERE id = '${J2}'`);
check("JOB-050: an address change still re-derives (the UPDATE path is unchanged)", (await parish(J2)) === "Orleans");

// ── JOB-298 ──
await db.exec(`UPDATE public.jobs SET customer_id = '${POSTER}', helper_id = '${HELPR}', status = 'accepted' WHERE id = '${J}'`);
await db.exec(`DELETE FROM public.notifications; DELETE FROM public.sent_emails;`);
await db.exec(`UPDATE public.jobs SET status = 'in_progress', helper_completed_at = now(), proof_after_urls = ARRAY['a.jpg'] WHERE id = '${J}'`);
const told = await q(`SELECT title FROM public.notifications WHERE user_id = '${POSTER}'`);
check("JOB-298: one notice to the poster", told.length === 1, JSON.stringify(told));
check("JOB-298: it is 'Dana marked the job complete', not 'Work has started'", told[0]?.title === "Dana marked the job complete", told[0]?.title);
check("JOB-298: and it is emailed", (await q(`SELECT 1 FROM public.sent_emails WHERE title = 'Dana marked the job complete'`)).length === 1);
// The in_progress branch still runs when no done is written.
await db.exec(`UPDATE public.jobs SET customer_id = '${POSTER}', helper_id = '${HELPR}', status = 'accepted', helper_arrived_at = NULL WHERE id = '${J3}'`);
await db.exec(`DELETE FROM public.notifications`);
await db.exec(`UPDATE public.jobs SET status = 'in_progress', start_time = '09:00' WHERE id = '${J3}'`);
const started = await q(`SELECT title FROM public.notifications WHERE user_id = '${POSTER}'`);
check("JOB-298 control: a plain start still tells the start", started.length === 1 && started[0].title === "Start time passed", JSON.stringify(started));

// ── JOB-288 ──
await db.exec(`UPDATE public.jobs SET status = 'in_progress', payment_status = 'escrow', helper_completed_at = NULL,
  poster_completed_at = now() - interval '2 days', date_needed = '2026-11-01' WHERE id = '${J4}'`);
await db.exec(`INSERT INTO public.job_completion_nudges (job_id, escalated_at) VALUES ('${J4}', now())`);
const queue = async (inc) => {
  await db.exec(`SET request.jwt.claim.sub = '${ADMIN}'`);
  const rows = (await q(`SELECT job_id FROM public.admin_stalled_job_queue(${inc})`)).map((r) => r.job_id);
  await db.exec(`RESET request.jwt.claim.sub`);
  return rows;
};
const pending = async () =>
  (await q(`SELECT public.admin_queue_still_pending('stalled-job', '{"job_id":"${J4}"}'::jsonb, now()) v`))[0].v;
check("JOB-288: a poster stamp with no Helpr done is on the open Stuck jobs list", (await queue(false)).includes(J4));
check("JOB-288: its alert stays open", (await pending()) === true);
const rule = (await q(`SELECT public.admin_alert_close_rule('Approved before the Helpr marked it done') r`))[0].r;
check("JOB-288: the alert's title closes under 'stalled-job'", rule === "stalled-job", String(rule));
check("JOB-288 control: the sweep's own title still maps", (await q(`SELECT public.admin_alert_close_rule('Job stalled — nobody marked it done') r`))[0].r === "stalled-job");
await db.exec(`UPDATE public.jobs SET helper_completed_at = now() WHERE id = '${J4}'`);
check("JOB-288 control: once the Helpr marks done it leaves the open list", !(await queue(false)).includes(J4));
check("JOB-288 control: …and its alert closes", (await pending()) === false);
await db.exec(`UPDATE public.jobs SET helper_completed_at = NULL, status = 'completed' WHERE id = '${J4}'`);
check("JOB-288 control: a completed job is off the open list", !(await queue(false)).includes(J4) && (await pending()) === false);

// ── ACLs ──
const acl = await q(`SELECT proname, coalesce(proacl::text, '') a FROM pg_proc WHERE proname IN
  ('admin_queue_still_pending','admin_stalled_job_queue','admin_alert_close_rule','jobs_location_rederives_place','notify_poster_on_status_change') ORDER BY 1`);
for (const r of acl) check(`${r.proname}: no anon grant`, !/(^|[{,])anon=/.test(r.a), r.a);

console.log(failures ? `${failures} FAIL` : "ALL PASS");
process.exit(failures ? 1 : 0);
