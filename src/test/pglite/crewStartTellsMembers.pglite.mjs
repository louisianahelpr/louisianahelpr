#!/usr/bin/env node
/**
 * PGlite proof for 20261209234500_crew_start_notice_tells_members (fix queue 12-03 Q4-74: JOB-505, JOB-511).
 *
 *   node src/test/pglite/crewStartTellsMembers.pglite.mjs [--replay] [--before]
 *
 * The OLD definition (20261006225402) is always applied first. --before stops there: every RED check must FAIL and
 * every control must PASS. Without it the new migration runs on top (3x with --replay) and every check PASSes.
 *
 *   M1 each member who ACCEPTED their spot gets one "going ahead" notice                       RED before
 *   M2 the member notice says how many are going, that pay doesn't change, and to tap I'm on my way  RED before
 *   M3 a member who never accepted gets no notice (control)
 *   P1 the poster's notice ends with the app's one money-back sentence (crewMoneyCopy CREW_SHARE_BACK)  RED before
 *   C1 the crew is booked, an unfunded one is not (control)
 *   C2 a second run books nothing and sends no second notice (control)
 *   G1 anon and authenticated cannot execute it (control)
 */
import { readFileSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const OLD = readFileSync(DIR + "20261006225402_underfilled_crew_starts_with_who_is_hired.sql", "utf8");
const NEW = readFileSync(DIR + "20261209234500_crew_start_notice_tells_members.sql", "utf8");
const SHARE_BACK = readFileSync(new URL("../../lib/crewMoneyCopy.ts", import.meta.url), "utf8").match(/CREW_SHARE_BACK = "([^"]+)"/)[1];
const REPLAY = process.argv.includes("--replay");
const BEFORE = process.argv.includes("--before");

const db = new PGlite();
await db.exec(`
CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN BYPASSRLS;
CREATE TYPE job_status AS ENUM ('open','accepted','in_progress','completed','cancelled','revision_requested','disputed','pending_approval');
CREATE TABLE public.jobs (id uuid PRIMARY KEY, customer_id uuid, title text, helpers_needed int, status job_status NOT NULL,
  is_group_job boolean, payment_status text, expires_at timestamptz, date_needed date, start_time time);
CREATE TABLE public.group_job_helpers (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), job_id uuid, helper_id uuid, helper_confirmed_at timestamptz);
CREATE FUNCTION public.job_offer_cutoff(d date, t time) RETURNS timestamptz LANGUAGE sql AS $$ SELECT (d + COALESCE(t, '23:59:59'::time)) AT TIME ZONE 'America/Chicago' $$;
CREATE TABLE public.notifications (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, job_id uuid, title text, message text, type text, link text);
CREATE TABLE public.defects (fn text, ref text, msg text);
CREATE FUNCTION public.job_payment_is_funded(p text) RETURNS boolean LANGUAGE sql AS $$ SELECT p = 'escrow' $$;
CREATE FUNCTION public.log_cron_defect(f text, r text, m text, c jsonb) RETURNS void LANGUAGE sql AS $$ INSERT INTO public.defects VALUES (f, r, m) $$;
`);
await db.exec(OLD);
if (!BEFORE) for (let i = 0; i < (REPLAY ? 3 : 1); i++) await db.exec(NEW);

const P = "00000000-0000-4000-8000-0000000000aa";
const A = "00000000-0000-4000-8000-000000000001", B = "00000000-0000-4000-8000-000000000002", C = "00000000-0000-4000-8000-000000000003";
const CREW = "10000000-0000-4000-8000-000000000001", UNPAID = "10000000-0000-4000-8000-000000000002";
await db.exec(`
INSERT INTO public.jobs VALUES
 ('${CREW}','${P}','Move the couch',4,'open',true,'escrow',now()-interval '5 minutes',current_date-1,'09:00'),
 ('${UNPAID}','${P}','Unpaid crew',3,'open',true,'unpaid',now()-interval '5 minutes',current_date-1,'09:00');
INSERT INTO public.group_job_helpers (job_id, helper_id, helper_confirmed_at) VALUES
 ('${CREW}','${A}',now()),('${CREW}','${B}',now()),('${CREW}','${C}',NULL),('${UNPAID}','${A}',now());
`);

const results = [];
const check = (id, red, ok, detail) => results.push({ id, red, ok, detail });
const run = async () => { try { return (await db.query(`SELECT public.start_underfilled_crews() n`)).rows[0].n; } catch (e) { return `ERR ${e.message}`; } };
const notes = async (who) => (await db.query(`SELECT title, message, link FROM public.notifications WHERE job_id=$1 AND user_id=$2`, [CREW, who])).rows;

const first = await run();
const a = await notes(A), b = await notes(B), c = await notes(C), p = await notes(P);
check("M1", true, a.length === 1 && b.length === 1, `run -> ${first}; A ${a.length}, B ${b.length}`);
check("M2", true, a.length === 1 && a[0].message === `"Move the couch" is going ahead with 2 of 4 Helprs. Your pay doesn't change. Tap I'm on my way when you head out.` && a[0].link === `/jobs?job=${CREW}`, JSON.stringify(a));
check("M3", false, c.length === 0, `C ${c.length}`);
check("P1", true, p.length === 1 && p[0].message.endsWith(` ${SHARE_BACK}`) && /the 2 of 4 Helprs who accepted/.test(p[0].message), JSON.stringify(p));
const st = (await db.query(`SELECT id, status::text s FROM public.jobs ORDER BY id`)).rows.map((r) => r.s).join(",");
check("C1", false, st === "accepted,open", st);
const second = await run();
const total = (await db.query(`SELECT count(*)::int n FROM public.notifications`)).rows[0].n;
check("C2", false, second === 0 && total === (BEFORE ? 1 : 3), `second run -> ${second}; notices ${total}`);
const g = (await db.query(`SELECT has_function_privilege('anon','public.start_underfilled_crews()','EXECUTE') a,
  has_function_privilege('authenticated','public.start_underfilled_crews()','EXECUTE') u,
  has_function_privilege('service_role','public.start_underfilled_crews()','EXECUTE') s`)).rows[0];
check("G1", false, !g.a && !g.u && g.s, JSON.stringify(g));

let failed = 0;
for (const r of results) {
  console.log(`${r.ok ? "PASS" : "FAIL"} ${r.id}${r.red ? " (red before)" : ""}: ${r.detail}`);
  if (!r.ok) failed++;
}
if (BEFORE) {
  const ok = results.filter((r) => r.red).every((r) => !r.ok) && results.filter((r) => !r.red).every((r) => r.ok);
  console.log(ok ? `BEFORE: all ${results.filter((r) => r.red).length} red checks FAIL as expected` : "BEFORE: a red check passed or a control failed");
  process.exit(ok ? 0 : 1);
}
console.log(failed ? `${failed} FAIL` : `all ${results.length} PASS${REPLAY ? " (migration applied 3x)" : ""}`);
process.exit(failed ? 1 : 0);
