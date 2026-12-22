#!/usr/bin/env node
/**
 * PGlite proof for 20261221202008_helpr_block_reopens_the_job.sql (JOB-415).
 *
 *   npx tsx src/test/pglite/job415HelprBlockReopens.pglite.mjs            # GREEN: applied 3x
 *   npx tsx src/test/pglite/job415HelprBlockReopens.pglite.mjs --before   # RED: 20261209162206's body
 *
 * A hired Helpr who blocks the poster before the start gives the booking up as helper_cancel_booking does: the job
 * reopens with its payment held, and the real record_backout_notice files the poster's notice and email. Controls: the
 * poster's own block, and a start already passed, still cancel. The series release and the ladders are stubs.
 */
import { readFileSync } from "node:fs";
import os from "node:os";
import { effectiveDefs } from "../helpers/effectiveFunctionDefs.ts";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const THIS = "20261221202008_helpr_block_reopens_the_job.sql";
const BEFORE = process.argv.includes("--before");
const MIGRATION = readFileSync(DIR + THIS, "utf8");

const BEFORE_DEFS = effectiveDefs(DIR, { before: THIS });
function fnStmt(name) {
  const d = BEFORE_DEFS.get(name);
  if (!d) throw new Error(`no migration before ${THIS} defines ${name}`);
  const open = /\bAS\s+(\$\w*\$)/i.exec(d.stmt);
  const end = d.stmt.indexOf(open[1], open.index + open[0].length);
  return `${d.stmt.slice(0, end + open[1].length)};`;
}
const FNS = ["job_hours_until_start", "cancellation_fee_percent", "is_late_cancellation", "crew_fee_pays_unconfirmed",
  "crew_slot_share_cents", "job_work_started", "backout_notice_text", "record_backout_notice", "block_user_and_settle"];

let failures = 0;
const check = (name, ok, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
  if (!ok) failures++;
};

const U = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const POSTER = U(2), HELPR = U(3), MEMBER = U(4), JOB = U(101), CREW = U(102);
const CREW_DDL = (() => {
  const t = readFileSync(DIR + "20261007073145_crew_block_fee_ledger.sql", "utf8");
  const i = t.indexOf("CREATE TABLE IF NOT EXISTS public.crew_block_fees");
  return t.slice(i, t.indexOf("\n);", i) + 3);
})();

const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA IF NOT EXISTS auth;
CREATE TABLE auth.users (id uuid PRIMARY KEY);
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
CREATE TYPE public.app_role AS ENUM ('admin', 'customer', 'helper');
CREATE TABLE public.user_roles (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, role public.app_role);
CREATE TYPE public.job_status AS ENUM ('open','pending_approval','accepted','in_progress','revision_requested','completed','cancelled','disputed');
CREATE TABLE public.jobs (
  id uuid PRIMARY KEY, customer_id uuid, helper_id uuid, title text, budget numeric,
  status public.job_status NOT NULL DEFAULT 'open', is_group_job boolean DEFAULT false, helpers_needed integer DEFAULT 1,
  date_needed date, start_time time, helper_confirmed_at timestamptz, helper_completed_at timestamptz,
  helper_on_the_way_at timestamptz, helper_arrived_at timestamptz, helper_arrival_verified_at timestamptz, poster_confirmed_arrival_at timestamptz,
  cancelled_by uuid, cancelled_at timestamptz, cancellation_reason text, late_cancellation boolean,
  cancellation_fee numeric, cancellation_fee_status text, payment_status text DEFAULT 'escrow', is_seed boolean DEFAULT false,
  response_deadline timestamptz, direct_offer_status text, direct_offer_expires_at timestamptz, offered_to_helper_id uuid, parent_job_id uuid,
  helper_dayof_confirmed_at timestamptz, dayof_confirm_reminder_sent_at timestamptz, dayof_unanswered_poster_alert_sent_at timestamptz,
  start_reminder_sent_at timestamptz);
CREATE TABLE public.profiles (user_id uuid PRIMARY KEY, is_seed boolean DEFAULT false, full_name text, ban_status text);
CREATE TABLE public.backout_notices (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), job_id uuid, user_id uuid, actor_name text, backout_kind text);
CREATE TABLE public.stub_emails (user_id uuid, title text);
CREATE TABLE public.stub_released (parent uuid, dates date[]);
CREATE FUNCTION public.member_display_name(p text, q text) RETURNS text LANGUAGE sql AS $$ SELECT p $$;
CREATE FUNCTION public.job_payment_is_listed(p text) RETURNS boolean LANGUAGE sql AS $$ SELECT p = 'escrow' $$;
CREATE FUNCTION public.send_backout_email(p_user uuid, p_job uuid, p_title text, p_message text, p_link text) RETURNS void LANGUAGE sql AS
  $$ INSERT INTO public.stub_emails VALUES (p_user, p_title) $$;
CREATE FUNCTION public.series_release_dates(p_parent uuid, p_helper uuid, p_dates date[], p_reason text, p_title text, p_customer uuid)
  RETURNS date[] LANGUAGE sql AS $$ INSERT INTO public.stub_released VALUES (p_parent, p_dates) RETURNING dates $$;
CREATE TABLE public.error_logs (severity text, message text, tags jsonb, context jsonb);
CREATE TABLE public.job_tracking (job_id uuid, helper_id uuid, status text);
CREATE TABLE public.job_continue_days (job_id uuid, status text);
CREATE TABLE public.group_job_helpers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), job_id uuid NOT NULL REFERENCES public.jobs(id) ON DELETE CASCADE,
  helper_id uuid, status text NOT NULL DEFAULT 'accepted', joined_at timestamptz DEFAULT now(), slot_no integer, share_cents integer,
  helper_confirmed_at timestamptz, helper_on_the_way_at timestamptz, helper_arrived_at timestamptz, helper_completed_at timestamptz,
  response_deadline timestamptz, UNIQUE (job_id, helper_id));
CREATE TABLE public.applications (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), job_id uuid, helper_id uuid, status text, closed_reason text, offer_message text);
CREATE TABLE public.notifications (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, type text, title text, message text, link text, job_id uuid);
CREATE TABLE public.user_blocks (blocker_id uuid, blocked_id uuid, reason text, PRIMARY KEY (blocker_id, blocked_id));
CREATE TABLE public.user_violations (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, violation_type text, job_id uuid, description text);
-- job_cancel_id_waivers as 20261206163412 left it.
CREATE TABLE public.job_cancel_id_waivers (job_id uuid PRIMARY KEY REFERENCES public.jobs(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(), reason text NOT NULL DEFAULT 'id_check'
  CONSTRAINT job_cancel_id_waivers_reason_check CHECK (reason IN ('id_check', 'payee_frozen', 'helpr_blocked')));
${CREW_DDL}
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
GRANT ALL ON ALL TABLES IN SCHEMA public TO authenticated;
CREATE FUNCTION public.is_caller_banned() RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
CREATE FUNCTION public.apply_job_denial_consequence(p_user uuid, p_job uuid, p_desc text) RETURNS jsonb LANGUAGE sql AS
  $$ INSERT INTO public.user_violations (user_id, violation_type, job_id, description) VALUES (p_user, 'job_denial', p_job, p_desc) RETURNING jsonb_build_object('action', 'strike') $$;
CREATE FUNCTION public.apply_cancellation_violation_consequence(p_job uuid) RETURNS jsonb LANGUAGE sql AS
  $$ INSERT INTO public.user_violations (user_id, violation_type, job_id) VALUES (auth.uid(), 'cancel_with_helper', p_job) RETURNING jsonb_build_object('action', 'strike') $$;
CREATE TABLE public.stub_unverified (user_id uuid PRIMARY KEY);
CREATE TABLE public.stub_frozen (user_id uuid PRIMARY KEY);
CREATE FUNCTION public.payout_waits_on_identity(p uuid) RETURNS boolean LANGUAGE sql AS
  $$ SELECT EXISTS (SELECT 1 FROM public.stub_unverified s WHERE s.user_id = p) $$;
CREATE FUNCTION public.cancel_fee_payee_frozen(p uuid) RETURNS boolean LANGUAGE sql AS
  $$ SELECT EXISTS (SELECT 1 FROM public.stub_frozen s WHERE s.user_id = p) $$;
CREATE FUNCTION public.apply_consequence_ladder(p_user uuid, p_violation_type text, p_description text, p_job_id uuid,
  p_prior_count integer, p_rungs text[], p_effects text[], p_copy jsonb, p_permanent_requires_review boolean,
  p_suspension_days integer, p_clamp_to_worse_status boolean, p_admin_message_format text, p_ban_reason text)
  RETURNS jsonb LANGUAGE sql AS
  $$ INSERT INTO public.user_violations (user_id, violation_type, job_id) VALUES (p_user, p_violation_type, p_job_id) RETURNING jsonb_build_object('action', 'strike') $$;
GRANT ALL ON ALL TABLES IN SCHEMA public TO authenticated;
${FNS.map(fnStmt).join("\n\n")}
CREATE TRIGGER t_backout AFTER UPDATE ON public.jobs FOR EACH ROW EXECUTE FUNCTION public.record_backout_notice();
`);
if (!BEFORE) {
  for (let i = 1; i <= 3; i++) {
    try { await db.exec(MIGRATION); console.log(`applied ${THIS} (run ${i})`); }
    catch (e) { check(`migration applies (run ${i})`, false, e.message); }
  }
} else {
  console.log(`--before: ${THIS} NOT applied (the JOB-415 checks must FAIL)`);
}

const one = async (sql) => (await db.query(sql)).rows[0];
const at = (iv) => `(now() AT TIME ZONE 'America/Chicago' + interval '${iv}')`;
async function seed({ unverified = [], frozen = [], startIn = "3 days", confirmed = true, parent = false } = {}) {
  await db.exec(`
    RESET ROLE;
    DELETE FROM public.notifications; DELETE FROM public.user_violations; DELETE FROM public.user_blocks;
    DELETE FROM public.job_cancel_id_waivers; DELETE FROM public.applications; DELETE FROM public.crew_block_fees;
    DELETE FROM public.group_job_helpers; DELETE FROM public.jobs;
    DELETE FROM public.stub_unverified; DELETE FROM public.backout_notices; DELETE FROM public.stub_emails; DELETE FROM public.stub_released;
    INSERT INTO public.profiles (user_id, full_name) VALUES ('${HELPR}', 'Lexi') ON CONFLICT DO NOTHING; DELETE FROM public.stub_frozen;
    INSERT INTO auth.users VALUES ('${POSTER}'), ('${HELPR}'), ('${MEMBER}') ON CONFLICT DO NOTHING;
    ${unverified.map((u) => `INSERT INTO public.stub_unverified VALUES ('${u}');`).join("\n")}
    ${frozen.map((u) => `INSERT INTO public.stub_frozen VALUES ('${u}');`).join("\n")}
    INSERT INTO public.jobs (id, customer_id, helper_id, title, budget, status, date_needed, start_time, helper_confirmed_at)
      VALUES ('${JOB}', '${POSTER}', '${HELPR}', 'Move a couch', 100, 'accepted',
              ${at(startIn)}::date, ${at(startIn)}::time, ${confirmed ? "now() - interval '2 days'" : "NULL"});
    ${parent ? `INSERT INTO public.jobs (id, customer_id, title, status) VALUES ('${CREW}', '${POSTER}', 'Move a couch', 'open');
    UPDATE public.jobs SET parent_job_id = '${CREW}' WHERE id = '${JOB}';` : ""}
    INSERT INTO public.applications (job_id, helper_id, status) VALUES ('${JOB}', '${HELPR}', 'accepted');`);
}
async function block(who, whom) {
  await db.exec(`RESET ROLE; SELECT set_config('request.jwt.claim.sub', '${who}', false); SET ROLE authenticated;`);
  try { return (await one(`SELECT public.block_user_and_settle('${whom}', NULL) AS r`)).r; }
  catch (e) { return { error: e.message }; }
  finally { await db.exec("RESET ROLE"); }
}

const state = async () => {
  const j = await one(`SELECT status::text AS status, helper_id, helper_confirmed_at, payment_status, cancelled_at, cancelled_by FROM public.jobs WHERE id = '${JOB}'`);
  const b = (await db.query(`SELECT user_id, backout_kind FROM public.backout_notices`)).rows;
  const n = (await db.query(`SELECT title, message, job_id FROM public.notifications WHERE user_id = '${POSTER}'`)).rows;
  const c = async (sql) => (await one(sql)).n;
  return { j, b, n, emails: await c(`SELECT count(*)::int AS n FROM public.stub_emails`),
    strikes: await c(`SELECT count(*)::int AS n FROM public.user_violations`),
    waivers: await c(`SELECT count(*)::int AS n FROM public.job_cancel_id_waivers`),
    released: await c(`SELECT count(*)::int AS n FROM public.stub_released`),
    app: (await one(`SELECT status || ':' || COALESCE(closed_reason, '') AS n FROM public.applications`)).n };
};

await seed();
let r = await block(HELPR, POSTER);
let s = await state();
check("three days out: the job reopens, payment still held", s.j.status === "open" && !s.j.helper_id && !s.j.helper_confirmed_at && s.j.payment_status === "escrow" && !s.j.cancelled_at, JSON.stringify({ j: s.j, r }));
check("three days out: the poster's back-out notice and email are filed", s.b.length === 1 && s.b[0].user_id === POSTER && s.b[0].backout_kind === "helper_cancelled" && s.emails === 1, JSON.stringify(s.b));
check("three days out: one 'Your Helpr cancelled' notice, on the job", s.n.length === 1 && s.n[0].title === "Your Helpr cancelled" && s.n[0].job_id === JOB, JSON.stringify(s.n));
check("the notice never mentions a block and has no em dash", s.n.every((x) => !/block|\u2014/i.test(`${x.title} ${x.message}`)));
check("three days out: no strike, no waiver, application closed", s.strikes === 0 && s.waivers === 0 && s.app === "rejected:party_blocked", JSON.stringify(s));
check("the result says reopened at $0", r?.settled?.length === 1 && r.settled[0].action === "reopened" && r.settled[0].cancellation_fee === 0, JSON.stringify(r));

await seed({ startIn: "90 minutes" });
await block(HELPR, POSTER); s = await state();
check("90 minutes out: reopens with exactly one strike", s.j.status === "open" && s.strikes === 1, JSON.stringify(s));

await seed({ confirmed: false, startIn: "90 minutes" });
await block(HELPR, POSTER); s = await state();
check("never accepted: reads as an offer declined, no strike", s.j.status === "open" && s.strikes === 0 && s.b[0]?.backout_kind === "offer_declined" && s.n[0]?.title === "Offer declined", JSON.stringify(s));

await seed({ parent: true });
await block(HELPR, POSTER); s = await state();
check("a series visit: reopens and its date is released on the series", s.j.status === "open" && s.released === 1, JSON.stringify(s));

await seed({ startIn: "-2 hours" });
await block(HELPR, POSTER); s = await state();
check("control: start passed: still cancelled at $0 with its waiver", s.j.status === "cancelled" && s.waivers === 1 && s.n[0]?.job_id === (BEFORE ? null : JOB), JSON.stringify(s));

await seed();
await block(POSTER, HELPR); s = await state();
check("control: the poster's block still cancels", s.j.status === "cancelled" && s.j.cancelled_by === POSTER, JSON.stringify(s.j));

console.log(failures === 0 ? "ALL PASS" : `${failures} FAIL`);
process.exit(failures === 0 ? 0 : 1);
