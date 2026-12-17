#!/usr/bin/env node
/**
 * PGlite proof for 20261217110150_open_jobs_browse_hides_blocked.sql (JOB-026, Jobs deep audit 12-03):
 * open_jobs_browse never lists a job whose poster blocked the caller, or whom the caller blocked; a block between two
 * OTHER members hides nothing; a guest (anon) reads every row as before; the column list and grants are unchanged.
 * The caller has NO grant on user_blocks: the view reads it as its owner.
 *
 *   node src/test/pglite/openJobsBrowseHidesBlocked.pglite.mjs                    # GREEN: applied 3x
 *   NEW_MIGRATION=skip node src/test/pglite/openJobsBrowseHidesBlocked.pglite.mjs # RED: 20261208035957's view
 */
import { readFileSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIGDIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const read = (f) => readFileSync(MIGDIR + f, "utf8");
const NEW = read("20261217110150_open_jobs_browse_hides_blocked.sql");
const MODE = process.env.NEW_MIGRATION ?? "";
if (MODE) console.log(`NEW_MIGRATION=${MODE}: running against the state before it (expect FAILs)`);

let failures = 0;
const check = (name, ok, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
  if (!ok) failures++;
};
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
await db.exec(`REVOKE ALL ON public.user_blocks FROM PUBLIC, anon, authenticated, service_role;`);
await db.exec(cutFn("20261114234033_guests_read_masked_job_text.sql", "CREATE OR REPLACE FUNCTION public.mask_guest_contact("));
await db.exec(`GRANT EXECUTE ON FUNCTION public.mask_guest_contact(text) TO anon, authenticated, service_role;`);
// The state before: the newest definition (20261208035957).
await db.exec(cutView("20261208035957_job_text_masked_for_everyone_but_the_poster.sql"));
await db.exec(`REVOKE ALL ON public.open_jobs_browse FROM PUBLIC, anon, authenticated; GRANT SELECT ON public.open_jobs_browse TO anon, authenticated;`);

const cols = async () =>
  JSON.stringify((await db.query(`SELECT column_name || ' ' || data_type c FROM information_schema.columns WHERE table_name = 'open_jobs_browse' ORDER BY ordinal_position`)).rows);
const grants = async () =>
  JSON.stringify((await db.query(`SELECT grantee, privilege_type FROM information_schema.role_table_grants WHERE table_name = 'open_jobs_browse' AND grantee IN ('anon', 'authenticated', 'PUBLIC') ORDER BY 1, 2`)).rows);
const before = { cols: await cols(), grants: await grants() };

let applied = 0;
if (!MODE) for (let i = 0; i < 3; i++) { await db.exec(NEW); applied++; }
check("the migration applies three times", applied === 3, `applied ${applied}`);
check("the column list is unchanged", (await cols()) === before.cols);
check("the grants are unchanged", (await grants()) === before.grants);

async function as(role, sql, sub = "") {
  await db.exec(`SET ROLE ${role}; SELECT set_config('request.jwt.claim.sub', '${sub}', false);`);
  try { return (await db.query(sql)).rows; } finally { await db.exec("RESET ROLE; SELECT set_config('request.jwt.claim.sub', '', false);"); }
}
const ME = "a0000000-0000-4000-8000-000000000001";
const BLOCKED_ME = "a0000000-0000-4000-8000-000000000002";
const I_BLOCKED = "a0000000-0000-4000-8000-000000000003";
const CLEAN = "a0000000-0000-4000-8000-000000000004";
const OTHER = "a0000000-0000-4000-8000-000000000005";
const J = { blockedMe: "b0000000-0000-4000-8000-000000000002", iBlocked: "b0000000-0000-4000-8000-000000000003", clean: "b0000000-0000-4000-8000-000000000004" };
await db.exec(`
  INSERT INTO public.jobs (id, title, customer_id, date_needed) VALUES
    ('${J.blockedMe}', 'poster blocked me', '${BLOCKED_ME}', current_date + 3),
    ('${J.iBlocked}', 'I blocked the poster', '${I_BLOCKED}', current_date + 3),
    ('${J.clean}', 'no block with me', '${CLEAN}', current_date + 3);
  INSERT INTO public.user_blocks (blocker_id, blocked_id) VALUES
    ('${BLOCKED_ME}', '${ME}'), ('${ME}', '${I_BLOCKED}'), ('${OTHER}', '${CLEAN}');`);
const ids = (rows) => rows.map((r) => r.id).sort();
const mine = ids(await as("authenticated", "SELECT id FROM public.open_jobs_browse", ME));
check("a member does not see a job whose poster blocked them", !mine.includes(J.blockedMe), mine.join(","));
check("a member does not see a job of someone they blocked", !mine.includes(J.iBlocked), mine.join(","));
check("a block between two other members hides nothing", mine.includes(J.clean));
const guest = ids(await as("anon", "SELECT id FROM public.open_jobs_browse"));
check("a guest reads every row as before", guest.length === 3, guest.join(","));
const other = ids(await as("authenticated", "SELECT id FROM public.open_jobs_browse", CLEAN));
check("the blocked poster (CLEAN, blocked by OTHER) still sees every job", other.length === 3, other.join(","));

console.log(failures ? `\n${failures} FAIL` : "\nALL PASS");
process.exit(failures ? 1 : 0);
