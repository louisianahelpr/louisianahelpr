#!/usr/bin/env node
/**
 * PGlite proof for 20261208035957_job_text_masked_for_everyone_but_the_poster.sql (JOB-154, Jobs deep audit 12-03):
 * a street address (or phone, or email) typed into a job's text is masked for every signed-in member, not only for a
 * guest, until they may see the address; the poster reads their own words.
 *
 *   node src/test/pglite/job154JobTextMasked.pglite.mjs                    # GREEN: applied 3x
 *   NEW_MIGRATION=skip node src/test/pglite/job154JobTextMasked.pglite.mjs # RED: the newest definitions before it
 *
 * The "before" is each object's newest definition: open_jobs_browse (20261120221545), get_ranked_open_jobs
 * (20261203214603), get_open_jobs_for_map (20261204004751), get_jobs_for_my_applications (20261105102419),
 * mask_guest_contact (20261114234033), job_offer_cutoff (newest). Other helpers are stubbed.
 * GREEN also replays the later restatement of the view and the ranked feed (20261208051500, JOB-014) on top.
 */
import { readFileSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIGDIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const read = (f) => readFileSync(MIGDIR + f, "utf8");
const NEW = read("20261208035957_job_text_masked_for_everyone_but_the_poster.sql");
const LATER = "20261208051500_guests_get_no_job_photos_after_text_mask.sql";
const MODE = process.env.NEW_MIGRATION ?? "";
if (MODE) console.log(`NEW_MIGRATION=${MODE}: running against the state before it (expect FAILs)`);

let failures = 0;
const check = (name, ok, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
  if (!ok) failures++;
};
/** One statement, from `start` to the end of its dollar-quoted body (or, for a view, its first ';' after FROM jobs). */
function cutFn(file, start) {
  const sql = read(file);
  const st = sql.lastIndexOf(start);
  if (st < 0) throw new Error(`${start} not in ${file}`);
  const tag = sql.slice(st).match(/AS\s+(\$[A-Za-z_]*\$)/)[1];
  const bodyStart = sql.indexOf(tag, st) + tag.length;
  return sql.slice(st, sql.indexOf(tag, bodyStart) + tag.length) + ";";
}
function cutView(file) {
  const sql = read(file);
  const st = sql.lastIndexOf("CREATE OR REPLACE VIEW public.open_jobs_browse");
  return sql.slice(st, sql.indexOf(";", sql.indexOf(" FROM jobs", st)) + 1);
}

const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role;
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
CREATE TYPE public.job_status AS ENUM ('open', 'accepted', 'in_progress', 'completed', 'cancelled');
CREATE TYPE public.job_category AS ENUM ('yard', 'moving', 'cleaning');
CREATE TABLE public.jobs (
  id uuid PRIMARY KEY, title text, description text, category public.job_category DEFAULT 'yard', budget numeric DEFAULT 100,
  date_needed date, start_time time, location text DEFAULT '12 Oak St, Lafayette, LA 70501', is_urgent boolean DEFAULT false,
  urgent_fee numeric, is_flexible_schedule boolean DEFAULT false, is_recurring boolean DEFAULT false,
  is_group_job boolean DEFAULT false, helpers_needed int DEFAULT 1, estimated_hours numeric, photos text[],
  special_requirements text, status public.job_status DEFAULT 'open', created_at timestamptz DEFAULT now() - interval '1 day',
  updated_at timestamptz DEFAULT now(), boosted_at timestamptz, boost_expires_at timestamptz, expires_at timestamptz,
  recurrence_interval text, recurrence_end_date date, parent_job_id uuid, payment_status text DEFAULT 'escrow',
  customer_id uuid, helper_id uuid, offered_to_helper_id uuid, direct_offer_status text, direct_offer_expires_at timestamptz,
  pricing_mode text, latitude numeric DEFAULT 30.22, longitude numeric DEFAULT -92.02, parish text,
  credential_tier int DEFAULT 0, require_photo_proof boolean, recurrence_days int[], recurrence_weeks int,
  series_split_ok boolean, materials_note text, is_seed boolean DEFAULT false, helper_fee_flat_cents int,
  helper_fee_percent numeric, scope_video_url text, date_window_end date, zip_code text,
  stripe_session_id text, stripe_payment_intent_id text, chargeback_evidence_due_by timestamptz, client_request_id text,
  flag_reasons jsonb, removal_reason text, removed_by uuid, dispute_reason text, dispute_evidence_urls jsonb,
  dispute_helper_response text, cancellation_reason text, revision_note text, proof_before_urls jsonb, proof_after_urls jsonb,
  disputed_by uuid, dispute_status text, has_active_dispute boolean, dispute_resolved_at timestamptz, disputed_at timestamptz,
  payout_scheduled_at timestamptz, cancellation_fee_status text, cancelled_by uuid, helper_arrival_near_miss_ft numeric,
  helper_arrival_near_miss_at timestamptz
);
CREATE TABLE public.applications (job_id uuid, helper_id uuid, status text DEFAULT 'pending');
CREATE TABLE public.group_job_helpers (job_id uuid, helper_id uuid);
CREATE TABLE public.crew_block_fees (job_id uuid);
CREATE TABLE public.ban_settlement_queue (user_id uuid, review_state text);
CREATE TABLE public.user_blocks (blocker_id uuid, blocked_id uuid);
CREATE TABLE public.profiles (user_id uuid, parish text, latitude numeric, longitude numeric, subscription_tier text, subscription_expires_at timestamptz);
CREATE TABLE public.louisiana_zip_parishes (zip_code text, parish text, latitude numeric, longitude numeric);
CREATE FUNCTION public.early_access_cutoff() RETURNS timestamptz LANGUAGE sql AS $$ SELECT now() $$;
CREATE FUNCTION public.seed_hidden_in_discovery() RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
CREATE FUNCTION public.my_credential_tier() RETURNS integer LANGUAGE sql AS $$ SELECT 0 $$;
CREATE FUNCTION public.get_user_credential_tier(u uuid) RETURNS integer LANGUAGE sql AS $$ SELECT 0 $$;
CREATE FUNCTION public.crew_spots_open(j uuid) RETURNS integer LANGUAGE sql AS $$ SELECT 1 $$;
CREATE FUNCTION public.miles_between(a numeric, b numeric, c numeric, d numeric) RETURNS numeric LANGUAGE sql AS $$ SELECT NULL::numeric $$;
CREATE FUNCTION public.feature_enabled_for_user(k text, u uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
CREATE FUNCTION public.mask_job_location(loc text) RETURNS text LANGUAGE sql IMMUTABLE AS $$ SELECT split_part(loc, ',', 2) $$;
-- The accepted Helpr (helper_id with helper_confirmed_at, in prod) may see the address: stubbed as "is helper_id".
CREATE FUNCTION public.user_may_see_job_address(j uuid, u uuid) RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT EXISTS (SELECT 1 FROM public.jobs WHERE id = j AND helper_id = u) $$;
`);
await db.exec(cutFn("20261114234033_guests_read_masked_job_text.sql", "CREATE OR REPLACE FUNCTION public.mask_guest_contact("));
await db.exec(cutFn("20261005184940_offer_deadline_before_start.sql", "CREATE OR REPLACE FUNCTION public.job_offer_cutoff("));
// The state before: each object's newest definition.
await db.exec(cutView("20261120221545_browse_and_detail_change_address_after_accept.sql"));
await db.exec(`REVOKE ALL ON public.open_jobs_browse FROM PUBLIC, anon, authenticated; GRANT SELECT ON public.open_jobs_browse TO anon, authenticated;`);
await db.exec(cutFn("20261203214603_ranked_jobs_far_distance_bands.sql", "CREATE OR REPLACE FUNCTION public.get_ranked_open_jobs("));
await db.exec(`GRANT EXECUTE ON FUNCTION public.get_ranked_open_jobs(integer, integer, boolean, numeric, numeric, numeric) TO anon, authenticated, service_role;`);
await db.exec(cutFn("20261204004751_job_alerts_take_home_and_map_description.sql", "CREATE FUNCTION public.get_open_jobs_for_map("));
await db.exec(`GRANT EXECUTE ON FUNCTION public.get_open_jobs_for_map() TO anon, authenticated, service_role;`);
await db.exec(cutFn("20261105102419_applicant_jobs_hide_private_columns.sql", "CREATE OR REPLACE FUNCTION public.get_jobs_for_my_applications("));
await db.exec(`GRANT EXECUTE ON FUNCTION public.get_jobs_for_my_applications() TO authenticated, service_role;`);

const cols = async () =>
  JSON.stringify((await db.query(`SELECT column_name || ' ' || data_type c FROM information_schema.columns WHERE table_name = 'open_jobs_browse' ORDER BY ordinal_position`)).rows);
const shape = async () => JSON.stringify((await db.query(`SELECT p.oid::regprocedure::text sig, p.prosecdef, p.provolatile,
  pg_get_function_result(p.oid) res FROM pg_proc p
  WHERE p.proname IN ('get_ranked_open_jobs', 'get_open_jobs_for_map', 'get_jobs_for_my_applications') ORDER BY 1`)).rows);
const before = { cols: await cols(), shape: await shape() };

let applied = 0;
if (!MODE) for (let i = 0; i < 3; i++) { await db.exec(NEW); applied++; }
check("the migration applies three times", applied === 3, `applied ${applied}`);
// Replay order: JOB-014 (20261208051500, fix queue 12-03 Q4-36) restates open_jobs_browse and get_ranked_open_jobs
// after this file, changing only the guest photos and scope video. It runs on top, so every check below also proves the
// newest definitions keep JOB-154's masking.
let laterApplied = 0;
if (!MODE) for (let i = 0; i < 3; i++) { await db.exec(read(LATER)); laterApplied++; }
check("the later restatement (JOB-014) applies three times on top", MODE ? true : laterApplied === 3, `applied ${laterApplied}`);

async function as(role, sql, sub = "") {
  await db.exec(`SET ROLE ${role}; SELECT set_config('request.jwt.claim.sub', '${sub}', false);`);
  try { return (await db.query(sql)).rows; } finally { await db.exec("RESET ROLE; SELECT set_config('request.jwt.claim.sub', '', false);"); }
}
const P = "71c56dfb-b326-4010-b960-b18dd3966e7f"; // poster
const M = "20000000-0000-4000-8000-000000000009"; // a signed-in member, applied, not hired
const H = "20000000-0000-4000-8000-000000000010"; // the hired Helpr (may see the address)
const J1 = "10000000-0000-4000-8000-000000000001";
const J2 = "10000000-0000-4000-8000-000000000002";
const TITLE = "Gutters at 412 Bayou Rd";
const DESC = "Come to 412 Bayou Rd, side gate.";
const REQS = "Park at 12 Oak St";
const MATS = "Ladder is at 9 Pine Dr";
await db.exec(`INSERT INTO public.jobs (id, title, description, special_requirements, materials_note, customer_id, date_needed, helper_id, status) VALUES
  ('${J1}', '${TITLE}', '${DESC}', '${REQS}', '${MATS}', '${P}', current_date + 3, NULL, 'open'),
  ('${J2}', '${TITLE}', '${DESC}', '${REQS}', '${MATS}', '${P}', current_date + 3, '${H}', 'accepted');
  INSERT INTO public.applications (job_id, helper_id) VALUES ('${J1}', '${M}'), ('${J2}', '${H}');`);

const street = (s) => /Bayou Rd|Oak St|Pine Dr/.test(s ?? "");
const written = { title: TITLE, description: DESC, special_requirements: REQS, materials_note: MATS };
const BROWSE = `SELECT id, title, description, special_requirements, materials_note FROM public.open_jobs_browse WHERE id = '${J1}'`;
const RANKED = `SELECT id, title, description, special_requirements FROM public.get_ranked_open_jobs() WHERE id = '${J1}'`;
const MAP = `SELECT id, title, description FROM public.get_open_jobs_for_map() WHERE id = '${J1}'`;
const APPS = (id) => `SELECT id, title, description, special_requirements, materials_note FROM public.get_jobs_for_my_applications() WHERE id = '${id}'`;
const fieldsOf = { BROWSE: ["title", "description", "special_requirements", "materials_note"], RANKED: ["title", "description", "special_requirements"], MAP: ["title", "description"] };

for (const [k, q] of Object.entries({ BROWSE, RANKED, MAP })) {
  const m = (await as("authenticated", q, M))[0] ?? {};
  for (const f of fieldsOf[k]) check(`JOB-154 ${k}: a signed-in member's ${f} carries no street`, m[f] != null && !street(m[f]), JSON.stringify(m[f]));
  const g = (await as("anon", q))[0] ?? {};
  check(`${k}: a guest still reads it masked`, fieldsOf[k].every((f) => g[f] != null && !street(g[f])), JSON.stringify(g).slice(0, 140));
}
const own = (await as("authenticated", BROWSE, P))[0] ?? {};
check("JOB-154 BROWSE: the poster reads their own words", fieldsOf.BROWSE.every((f) => own[f] === written[f]), JSON.stringify(own).slice(0, 160));
const app = (await as("authenticated", APPS(J1), M))[0] ?? {};
check("JOB-154 get_jobs_for_my_applications: an applicant who may not see the address reads the text masked",
  fieldsOf.BROWSE.every((f) => app[f] != null && !street(app[f])), JSON.stringify(app).slice(0, 200));
const hired = (await as("authenticated", APPS(J2), H))[0] ?? {};
check("get_jobs_for_my_applications: the Helpr who may see the address reads the text as written",
  fieldsOf.BROWSE.every((f) => hired[f] === written[f]), JSON.stringify(hired).slice(0, 200));
const masked = (await as("authenticated", BROWSE, M))[0] ?? {};
check("the masked copy keeps the other words", masked.description === "Come to [address hidden], side gate.", JSON.stringify(masked.description));
check("a member cannot find the hidden street by filtering on it",
  (await as("authenticated", "SELECT id FROM public.open_jobs_browse WHERE description ILIKE '%Bayou%'", M)).length === 0);

check("same view columns, in the same order, with the same types", (await cols()) === before.cols);
check("same signatures, results, SECURITY DEFINER and volatility", (await shape()) === before.shape, (await shape()).slice(0, 160));
const opts = (await db.query(`SELECT reloptions FROM pg_class WHERE relname = 'open_jobs_browse'`)).rows[0].reloptions;
check("still a definer view (security_invoker=false)", JSON.stringify(opts ?? []).includes("security_invoker=false"), JSON.stringify(opts));

console.log(failures ? `\n${failures} FAILED` : "\nALL PASS");
process.exit(failures ? 1 : 0);
