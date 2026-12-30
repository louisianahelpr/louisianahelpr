#!/usr/bin/env node
/**
 * PGlite proof for 20261230003153_applicants_told_when_a_job_closes_without_a_hire.sql (GRO-02 b, owner 2026-12-29).
 *
 *   node src/test/pglite/applicantsToldWhenNobodyHired.pglite.mjs                     # ALL PASS (migration 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/applicantsToldWhenNobodyHired.pglite.mjs  # RED: nobody is told
 *   PLANT=seed|test|hired|crew|series|offer|again|listed|sms node ...                 # RED: one rule taken out
 *
 * REAL: close_pending_applications_on_job_cancel and its trigger, notify_on_application, sms_kind_for,
 * jobs_notice_email_type, each as the migrations leave it. Every email call is recorded (net.http_post).
 */
import os from "node:os";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG_DIR = fileURLToPath(new URL("../../../supabase/migrations/", import.meta.url));
const NEW = "20261230003153_applicants_told_when_a_job_closes_without_a_hire.sql";
const read = (f) => readFileSync(MIG_DIR + f, "utf8");
const FILES = readdirSync(MIG_DIR).filter((f) => f.endsWith(".sql") && f < NEW).sort();
function newest(name) {
  for (const f of [...FILES].reverse()) {
    const s = read(f);
    const at = s.search(new RegExp(`CREATE OR REPLACE FUNCTION public\\.${name}\\(`));
    if (at < 0) continue;
    const tag = /AS\s+(\$[a-zA-Z_]*\$)/.exec(s.slice(at));
    const body = at + tag.index + tag[0].length;
    return `${s.slice(at, s.indexOf(tag[1], body) + tag[1].length)};`;
  }
  throw new Error(`${name} not found`);
}
const PLANTS = {
  seed: ["IF v_closed IS NULL OR COALESCE(NEW.is_seed, false)", "IF v_closed IS NULL"],
  test: ["IF public.is_test_subject(NEW.customer_id)", "IF false"],
  hired: ["OR (OLD.status::text = 'accepted' AND OLD.helper_confirmed_at IS NOT NULL)", ""],
  crew: ["AND g.helper_confirmed_at IS NOT NULL)", "AND false)"],
  series: ["k.parent_job_id = NEW.id AND k.helper_id IS NOT NULL", "false"],
  offer: ["AND NOT (OLD.direct_offer_status IS NOT DISTINCT FROM 'pending' AND a.helper_id IS NOT DISTINCT FROM OLD.offered_to_helper_id)", ""],
  again: ["AND n.title = 'This job closed')", "AND false)"],
  listed: ["OR COALESCE(OLD.payment_status, 'unpaid') IN ('unpaid', 'abandoned')", ""],
  sms: ["AND p_title = 'This job closed' THEN NULL", "AND p_title = 'x' THEN NULL"],
};
let mig = read(NEW);
if (process.env.PLANT) {
  const [a, b] = PLANTS[process.env.PLANT];
  if (mig.split(a).length !== 2) throw new Error("the planted text is not there exactly once");
  mig = mig.replace(a, () => b);
}
let failures = 0;
const check = (ok, name) => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}`); if (!ok) failures++; };
const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const [POSTER, ANA, BO, CY, TESTER] = [1, 2, 3, 4, 9].map(id);

const db = await PGlite.create();
await db.exec(`
SET check_function_bodies = off;
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth; CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT null::uuid $$;
CREATE SCHEMA vault; CREATE TABLE vault.decrypted_secrets(name text, decrypted_secret text);
CREATE SCHEMA net; CREATE TABLE net.calls(body jsonb);
CREATE FUNCTION net.http_post(url text, headers jsonb, body jsonb) RETURNS bigint LANGUAGE plpgsql AS $$ BEGIN INSERT INTO net.calls VALUES (body); RETURN 1; END $$;
CREATE TYPE public.job_status AS ENUM ('open','accepted','in_progress','completed','cancelled','revision_requested','disputed','pending_approval');
CREATE TYPE public.application_status AS ENUM ('pending','accepted','rejected');
CREATE TABLE public.jobs (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), title text DEFAULT 'Rake leaves', category text DEFAULT 'yard', customer_id uuid DEFAULT '${POSTER}', helper_id uuid,
  helper_confirmed_at timestamptz, status public.job_status NOT NULL DEFAULT 'open', payment_status text DEFAULT 'escrow', offered_to_helper_id uuid, direct_offer_status text,
  recurring_helper_id uuid, parent_job_id uuid, is_seed boolean DEFAULT false, date_needed date, date_window_end date, start_time time, expires_at timestamptz);
CREATE TABLE public.applications (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), job_id uuid REFERENCES public.jobs(id), helper_id uuid NOT NULL, status public.application_status NOT NULL DEFAULT 'pending',
  decline_reason text, closed_reason text, UNIQUE (job_id, helper_id));
CREATE TABLE public.group_job_helpers (job_id uuid, helper_id uuid, helper_confirmed_at timestamptz);
CREATE TABLE public.notifications (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, title text, message text, type text, link text, job_id uuid);
CREATE TABLE public.notification_preferences (user_id uuid PRIMARY KEY, email_job_applications boolean DEFAULT true);
CREATE TABLE public.profiles (user_id uuid PRIMARY KEY, email text, full_name text);
CREATE TABLE public.defects (what text);
CREATE FUNCTION public.is_test_subject(u uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT u IS NOT DISTINCT FROM '${TESTER}'::uuid $$;
CREATE FUNCTION public.job_category_group(c text) RETURNS text LANGUAGE sql AS $$ SELECT c $$;
CREATE FUNCTION public.are_users_blocked(a uuid, b uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
CREATE FUNCTION public.member_display_name(a text, b text) RETURNS text LANGUAGE sql AS $$ SELECT COALESCE(a, b) $$;
CREATE FUNCTION public.application_email_should_wait(u uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT true $$;
CREATE FUNCTION public.log_cron_defect(a text, b text, c text) RETURNS void LANGUAGE sql AS $$ INSERT INTO public.defects VALUES (c) $$;
-- As prod: a pending direct offer is withdrawn BEFORE the row is written, so the trigger must read OLD.
CREATE FUNCTION public.retire() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.status = 'cancelled' AND NEW.direct_offer_status = 'pending' THEN NEW.direct_offer_status := 'withdrawn'; END IF; RETURN NEW; END $$;
CREATE TRIGGER zzz BEFORE UPDATE OF status ON public.jobs FOR EACH ROW EXECUTE FUNCTION public.retire();
${["close_pending_applications_on_job_cancel", "notify_on_application", "sms_kind_for", "jobs_notice_email_type"].map(newest).join("\n")}
CREATE TRIGGER trg_close_pending_applications_on_job_cancel AFTER UPDATE OF status ON public.jobs FOR EACH ROW
  WHEN (NEW.status = 'cancelled' AND OLD.status IS DISTINCT FROM NEW.status) EXECUTE FUNCTION public.close_pending_applications_on_job_cancel();
`);
/** A job (columns over the defaults) with an application for each person, the poster's notices about them left out. */
async function job(cols, apps) {
  const keys = Object.keys(cols);
  const { rows: [j] } = await db.query(`INSERT INTO public.jobs ${keys.length ? `(${keys.join(",")}) VALUES (${keys.map((_, i) => `$${i + 1}`).join(",")})` : "DEFAULT VALUES"} RETURNING id`, Object.values(cols));
  for (const [who, status = "pending"] of apps) await db.query("INSERT INTO public.applications (job_id, helper_id, status) VALUES ($1, $2, $3)", [j.id, who, status]);
  return j.id;
}
const close = (j) => db.query("UPDATE public.jobs SET status = 'cancelled' WHERE id = $1", [j]);
const told = async (j) => (await db.query("SELECT user_id FROM public.notifications WHERE job_id = $1 AND title = 'This job closed' ORDER BY user_id", [j])).rows.map((r) => r.user_id);
const quiet = async (j, name) => { await close(j); const t = await told(j); check(t.length === 0, `${name}: nobody is told -> ${t.length}`); };

// A job that closed before the migration, one of its applications left open by accident.
const before = await job({ status: "cancelled" }, [[ANA], [BO]]);
if (process.env.NEW_MIGRATION !== "skip") for (let i = 0; i < 3; i++) await db.exec(mig);
await db.exec("CREATE TRIGGER on_application_change AFTER INSERT OR UPDATE ON public.applications FOR EACH ROW EXECUTE FUNCTION public.notify_on_application();");
check((await told(before)).length === 0, "applying the migration sends nothing");
await db.query("UPDATE public.applications SET status = 'rejected', closed_reason = 'job_cancelled' WHERE job_id = $1", [before]);
await close(before);
check((await told(before)).length === 0, "a job that closed before: nobody is told, even when an old application is tidied up later");

const j = await job({}, [[ANA], [BO], [CY, "rejected"]]);
const gone = await db.query("INSERT INTO public.applications (job_id, helper_id) VALUES ($1, $2) RETURNING id", [j, id(5)]);
await db.query("DELETE FROM public.applications WHERE id = $1", [gone.rows[0].id]);
await db.exec("DELETE FROM net.calls");
await close(j);
const t = await told(j);
check(JSON.stringify(t) === JSON.stringify([ANA, BO]), `two people still waiting are told; the one turned down and the one who withdrew are not -> ${t.length}`);
const n = (await db.query("SELECT * FROM public.notifications WHERE job_id = $1 AND user_id = $2", [j, ANA])).rows;
check(n.length === 1 && n[0].message === "\"Rake leaves\" closed without anyone being hired. It wasn't about you, and thank you for offering to help. Tap to see open jobs." && n[0].link === "/jobs?tab=browse" && n[0].type === "job_updates", `the words and the link -> ${JSON.stringify(n[0]?.message)}`);
check((await db.query("SELECT count(*)::int AS n FROM net.calls")).rows[0].n === 0, "no email");
const kinds = (await db.query(`SELECT public.sms_kind_for('job_updates', 'This job closed', $1) AS closed, public.sms_kind_for('job_updates', 'Any other update', $1) AS other, public.jobs_notice_email_type('job_updates', 'This job closed') AS mail`, [j])).rows[0];
check(kinds.closed === null && kinds.other === "job_update" && kinds.mail === null, `no text, other job texts unchanged -> ${JSON.stringify(kinds)}`);
await db.query("UPDATE public.jobs SET status = 'open' WHERE id = $1", [j]);
await db.query("UPDATE public.applications SET status = 'pending', closed_reason = NULL WHERE job_id = $1 AND helper_id = $2", [j, ANA]);
await close(j);
check((await told(j)).filter((u) => u === ANA).length === 1, "put back by an admin and closed again: still one per person");

await quiet(await job({ is_seed: true }, [[ANA]]), "a seed job");
await quiet(await job({ customer_id: TESTER }, [[ANA]]), "a test account's job");
await quiet(await job({ payment_status: "abandoned" }, [[ANA]]), "a job that was never paid for");
await quiet(await job({ status: "accepted", helper_id: CY, helper_confirmed_at: new Date() }, [[ANA], [CY, "accepted"]]), "a Helpr was hired");
const crew = await job({}, [[ANA]]);
await db.query("INSERT INTO public.group_job_helpers VALUES ($1, $2, now())", [crew, CY]);
await quiet(crew, "a crew with one Helpr hired");
const series = await job({}, [[ANA]]);
await job({ parent_job_id: series, status: "accepted", helper_id: CY, helper_confirmed_at: new Date() }, []);
await quiet(series, "a series with another date hired");
const offer = await job({ offered_to_helper_id: BO, direct_offer_status: "pending" }, [[ANA], [BO], [TESTER]]);
await close(offer);
const o = await told(offer);
check(JSON.stringify(o) === JSON.stringify([ANA]), `a pending offer: that Helpr has their own notice and a test account none; the other applicant is told -> ${o.length}`);
const unanswered = await job({ status: "accepted", helper_id: CY }, [[ANA], [CY, "accepted"]]);
await close(unanswered);
check(JSON.stringify(await told(unanswered)) === JSON.stringify([ANA]), "picked but never said yes: nobody was hired, so the others are told");
check((await db.query("SELECT count(*)::int AS n FROM public.defects")).rows[0].n === 0, "no error on the way");

// A notice that can't be written never stops the close.
await db.exec("ALTER TABLE public.notifications ADD CONSTRAINT planted CHECK (title <> 'This job closed') NOT VALID");
const broken = await job({}, [[ANA]]);
await close(broken);
const b = (await db.query("SELECT j.status::text AS j, a.status::text AS a FROM public.jobs j JOIN public.applications a ON a.job_id = j.id WHERE j.id = $1", [broken])).rows[0];
check(b.j === "cancelled" && b.a === "rejected" && (process.env.NEW_MIGRATION === "skip" || (await db.query("SELECT count(*)::int AS n FROM public.defects")).rows[0].n === 1), `a notice that fails is logged; the job and its applications still close -> ${JSON.stringify(b)}`);
console.log(failures ? `${failures} FAILED` : "ALL PASS");
process.exit(failures ? 1 : 0);
