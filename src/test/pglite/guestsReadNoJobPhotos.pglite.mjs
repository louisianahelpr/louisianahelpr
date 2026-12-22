#!/usr/bin/env node
/**
 * PGlite proof for 20261221211101_guests_read_no_job_photos.sql (JOB-014, owner rule F268a): with no account,
 * open_jobs_browse and get_ranked_open_jobs give no job photos and no walkthrough video; a member, and the service
 * role behind the shop-photo function, still read them; the link preview can ask only "is there a photo?", and only of
 * a job that is still open; columns, signatures and grants are unchanged.
 *
 *   node src/test/pglite/guestsReadNoJobPhotos.pglite.mjs                    # GREEN: applied 3x
 *   NEW_MIGRATION=skip node src/test/pglite/guestsReadNoJobPhotos.pglite.mjs # RED: the state before
 */
import { readFileSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIGDIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const read = (f) => readFileSync(MIGDIR + f, "utf8");
const NEW = read("20261221211101_guests_read_no_job_photos.sql");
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
// The state before: the newest definition (20261217110150).
await db.exec(cutView("20261217110150_open_jobs_browse_hides_blocked.sql"));
await db.exec(`REVOKE ALL ON public.open_jobs_browse FROM PUBLIC, anon, authenticated; GRANT SELECT ON public.open_jobs_browse TO anon, authenticated;`);

await db.exec(`GRANT SELECT ON public.open_jobs_browse TO service_role;`);
await db.exec(cutFn("20261005184940_offer_deadline_before_start.sql", "CREATE OR REPLACE FUNCTION public.job_offer_cutoff("));
await db.exec(cutFn("20261208035957_job_text_masked_for_everyone_but_the_poster.sql", "CREATE OR REPLACE FUNCTION public.get_ranked_open_jobs("));
await db.exec(`GRANT EXECUTE ON FUNCTION public.get_ranked_open_jobs(integer, integer, boolean, numeric, numeric, numeric) TO anon, authenticated, service_role;`);

const cols = async () =>
  JSON.stringify((await db.query(`SELECT column_name || ' ' || data_type c FROM information_schema.columns WHERE table_name = 'open_jobs_browse' ORDER BY ordinal_position`)).rows);
const grants = async () =>
  JSON.stringify((await db.query(`SELECT grantee, privilege_type FROM information_schema.role_table_grants WHERE table_name = 'open_jobs_browse' AND grantee IN ('anon', 'authenticated', 'PUBLIC') ORDER BY 1, 2`)).rows);
const shape = async () => JSON.stringify((await db.query(`SELECT p.prosecdef, p.provolatile, pg_get_function_result(p.oid) res
  FROM pg_proc p WHERE p.proname = 'get_ranked_open_jobs'`)).rows);
const before = { cols: await cols(), grants: await grants(), shape: await shape() };

let applied = 0;
if (!MODE) for (let i = 0; i < 3; i++) { await db.exec(NEW); applied++; }
check("the migration applies three times", applied === 3, `applied ${applied}`);
check("the column list is unchanged", (await cols()) === before.cols);
check("get_ranked_open_jobs keeps its signature", (await shape()) === before.shape);
check("the grants are unchanged", (await grants()) === before.grants);

async function as(role, sql, sub = "") {
  await db.exec(`SET ROLE ${role}; SELECT set_config('request.jwt.claim.sub', '${sub}', false);`);
  try { return (await db.query(sql)).rows; } finally { await db.exec("RESET ROLE; SELECT set_config('request.jwt.claim.sub', '', false);"); }
}
const P = "a0000000-0000-4000-8000-000000000001";
const M = "a0000000-0000-4000-8000-000000000002";
const J = { photo: "b0000000-0000-4000-8000-000000000001", bare: "b0000000-0000-4000-8000-000000000002", done: "b0000000-0000-4000-8000-000000000003" };
const PIC = "https://example.supabase.co/storage/v1/object/public/job-photos/x/kitchen.jpg";
await db.exec(`INSERT INTO public.jobs (id, title, customer_id, date_needed, photos, scope_video_url, status) VALUES
  ('${J.photo}', 'Kitchen', '${P}', current_date + 3, ARRAY['${PIC}'], '${P}/walk.mp4', 'open'),
  ('${J.bare}', 'Yard', '${P}', current_date + 3, NULL, NULL, 'open'),
  ('${J.done}', 'Done', '${P}', current_date + 3, ARRAY['${PIC}'], NULL, 'completed');`);
const BROWSE = `SELECT photos, scope_video_url FROM public.open_jobs_browse WHERE id = '${J.photo}'`;
const RANKED = `SELECT photos FROM public.get_ranked_open_jobs() WHERE id = '${J.photo}'`;

const guest = await as("anon", BROWSE);
check("a guest still finds the job", guest.length === 1);
check("a guest gets no photos from open_jobs_browse", guest[0]?.photos === null, JSON.stringify(guest[0]?.photos));
check("a guest gets no walkthrough video", guest[0]?.scope_video_url === null, JSON.stringify(guest[0]?.scope_video_url));
check("a guest cannot find the job by its photo", (await as("anon", "SELECT id FROM public.open_jobs_browse WHERE photos::text LIKE '%kitchen%'")).length === 0);
const gr = await as("anon", RANKED);
check("a guest gets no photos from get_ranked_open_jobs", gr.length === 1 && gr[0].photos === null, JSON.stringify(gr));
const mem = (await as("authenticated", BROWSE, M))[0] ?? {};
check("a member still reads the photos and the video", mem.photos?.[0] === PIC && !!mem.scope_video_url, JSON.stringify(mem));
check("a member still reads the ranked photos", (await as("authenticated", RANKED, M))[0]?.photos?.[0] === PIC);
check("the service role (shop-photo) still reads the photo", (await as("service_role", BROWSE))[0]?.photos?.[0] === PIC);
const has = async (id) => (await as("anon", `SELECT public.open_job_has_photo('${id}') h`))[0].h;
if (!MODE) {
  check("the link preview learns that an open job has a photo", (await has(J.photo)) === true);
  check("no photo: false", (await has(J.bare)) === false);
  check("a finished job: false", (await has(J.done)) === false);
}

console.log(failures ? `\n${failures} FAIL` : "\nALL PASS");
process.exit(failures ? 1 : 0);
