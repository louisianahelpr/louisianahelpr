#!/usr/bin/env node
/**
 * PGlite proof for 20261208051500_guests_get_no_job_photos_after_text_mask (fix queue 12-03 Q4-36, JOB-014; Jobs small
 * call Q19 built as recommended): open_jobs_browse returns NULL photos and scope_video_url to anon, and nothing else
 * changes: the same columns in the same order and types, the same rows for anon and for a member, a member still reads
 * the photos and the video, JOB-154's text masking still holds (only the poster reads their own words), still a definer
 * view, SELECT for anon + authenticated and nothing more.
 *
 *   node src/test/pglite/q436GuestsGetNoJobPhotos.pglite.mjs                    # AFTER: migration applied 3x
 *   NEW_MIGRATION=skip node src/test/pglite/q436GuestsGetNoJobPhotos.pglite.mjs # RED: the state before it
 *
 * The "before" view is its newest definition (20261208035957, JOB-154). Helpers it calls are stubbed permissive, except
 * mask_guest_contact, which hides digits so the JOB-154 masking can be seen.
 *
 * Review follow-up (JOB-014): the same rule for get_ranked_open_jobs, the anon-granted SECURITY DEFINER RPC
 * (same file): a caller with no session gets NULL photos, a signed-in caller the real ones, the text stays masked for
 * every caller (JOB-154), same columns and grants. Its "before" is the newest definition, 20261208035957; schema and
 * stubs are rankedJobsFarBands.pglite.mjs's.
 */
import { readFileSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const read = (rel) => readFileSync(new URL(rel, import.meta.url).pathname, "utf8");
const MIGDIR = "../../../supabase/migrations/";
const NEW_FILE = read(`${MIGDIR}20261208051500_guests_get_no_job_photos_after_text_mask.sql`);
const SPLIT = NEW_FILE.indexOf("-- 2. get_ranked_open_jobs");
if (SPLIT < 0) throw new Error("section 2 marker not found");
// Section 1 (the view and its grants) runs in the view database, section 2 (the RPC) in the RPC database.
const NEW = NEW_FILE.slice(0, SPLIT);
const RPC_NEW = NEW_FILE.slice(SPLIT);
const JOB154 = "20261208035957_job_text_masked_for_everyone_but_the_poster.sql";
const MODE = process.env.NEW_MIGRATION ?? "";
if (MODE) console.log(`NEW_MIGRATION=${MODE}: running against the state before JOB-014 (expect FAILs)`);

let failures = 0;
const check = (name, ok, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
  if (!ok) failures++;
};
/** The newest CREATE OR REPLACE VIEW public.open_jobs_browse in `file`, to the `;` after its FROM. */
function cutView(file) {
  const sql = read(MIGDIR + file);
  const st = sql.lastIndexOf("CREATE OR REPLACE VIEW public.open_jobs_browse");
  if (st < 0) throw new Error(`open_jobs_browse not in ${file}`);
  return sql.slice(st, sql.indexOf(";", sql.indexOf(" FROM jobs", st)) + 1);
}

const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role;
CREATE TYPE public.job_status AS ENUM ('open', 'accepted', 'in_progress', 'completed', 'cancelled');
CREATE TYPE public.job_category AS ENUM ('yard', 'moving', 'cleaning');
CREATE TABLE public.jobs (
  id uuid PRIMARY KEY, title text, description text, category public.job_category DEFAULT 'yard', budget numeric DEFAULT 100,
  date_needed date, start_time time, location text DEFAULT 'Lafayette, LA', is_urgent boolean DEFAULT false,
  urgent_fee numeric, is_flexible_schedule boolean DEFAULT false, is_recurring boolean DEFAULT false,
  is_group_job boolean DEFAULT false, helpers_needed int DEFAULT 1, estimated_hours numeric, photos text[],
  special_requirements text, status public.job_status DEFAULT 'open', created_at timestamptz DEFAULT now() - interval '1 day',
  updated_at timestamptz DEFAULT now(), boosted_at timestamptz, boost_expires_at timestamptz, expires_at timestamptz,
  recurrence_interval text, recurrence_end_date date, parent_job_id uuid, payment_status text DEFAULT 'escrow',
  customer_id uuid, helper_id uuid, offered_to_helper_id uuid, direct_offer_status text, direct_offer_expires_at timestamptz,
  pricing_mode text, latitude numeric DEFAULT 30.22, longitude numeric DEFAULT -92.02, parish text,
  credential_tier int DEFAULT 0, require_photo_proof boolean, recurrence_days int[], recurrence_weeks int,
  series_split_ok boolean, materials_note text, is_seed boolean DEFAULT false, helper_fee_flat_cents int,
  helper_fee_percent numeric, scope_video_url text, date_window_end date
);
CREATE TABLE public.applications (job_id uuid);
CREATE TABLE public.group_job_helpers (job_id uuid);
CREATE TABLE public.crew_block_fees (job_id uuid);
CREATE TABLE public.ban_settlement_queue (user_id uuid, review_state text);
CREATE FUNCTION public.early_access_cutoff() RETURNS timestamptz LANGUAGE sql AS $$ SELECT now() $$;
CREATE FUNCTION public.seed_hidden_in_discovery() RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
CREATE FUNCTION public.mask_job_location(l text) RETURNS text LANGUAGE sql AS $$ SELECT split_part(l, ',', 2) $$;
CREATE FUNCTION public.my_credential_tier() RETURNS integer LANGUAGE sql AS $$ SELECT 0 $$;
CREATE FUNCTION public.mask_guest_contact(t text) RETURNS text LANGUAGE sql AS $$ SELECT regexp_replace(t, '[0-9]+', '#', 'g') $$;
`);
// BEFORE: the view's newest definition, with its grants, as live.
await db.exec(cutView(JOB154));
await db.exec(`REVOKE ALL ON public.open_jobs_browse FROM PUBLIC, anon, authenticated; GRANT SELECT ON public.open_jobs_browse TO anon, authenticated;`);

const P = "71c56dfb-b326-4010-b960-b18dd3966e7f";
const ME = "a0000000-0000-4000-8000-000000000001";
const ADDR = "Come to 412 Bayou Rd";
const PHOTO = "https://example.test/job-photos/front-porch-412.jpg";
const VIDEO = "https://example.test/job-photos/scope-video.mp4";
await db.exec(`
  INSERT INTO public.jobs (id, title, description, customer_id, photos, scope_video_url) VALUES
    ('10000000-0000-4000-8000-000000000001', 'with-media', '${ADDR}', '${P}', ARRAY['${PHOTO}'], '${VIDEO}'),
    ('10000000-0000-4000-8000-000000000002', 'no-media', '${ADDR}', '${P}', NULL, NULL);`);

const cols = async () =>
  (await db.query(`SELECT column_name || ' ' || data_type c FROM information_schema.columns WHERE table_name = 'open_jobs_browse' ORDER BY ordinal_position`)).rows.map((r) => r.c);
async function rowsAs(role, sql, sub = null) {
  await db.exec(`RESET ROLE; SET request.jwt.claim.sub = '${sub ?? ""}'; SET ROLE ${role};`);
  try { return (await db.query(sql)).rows; } finally { await db.exec("RESET ROLE"); }
}
const ROWS = "SELECT id, title, location, budget, customer_id FROM public.open_jobs_browse ORDER BY id";
const MEDIA = "SELECT title, photos, scope_video_url FROM public.open_jobs_browse ORDER BY id";
const before = { cols: await cols(), anon: JSON.stringify(await rowsAs("anon", ROWS)), auth: JSON.stringify(await rowsAs("authenticated", ROWS, ME)) };

let applied = 0;
if (!MODE) for (let i = 0; i < 3; i++) { await db.exec(NEW); applied++; }
check("the migration applies three times", applied === 3, `applied ${applied}`);

check("the same columns, order and types", JSON.stringify(await cols()) === JSON.stringify(before.cols));
check("anon sees the same rows", JSON.stringify(await rowsAs("anon", ROWS)) === before.anon, before.anon.slice(0, 90));
check("authenticated sees the same rows", JSON.stringify(await rowsAs("authenticated", ROWS, ME)) === before.auth);
const TEXT = "SELECT description FROM public.open_jobs_browse ORDER BY id";
const memberText = await rowsAs("authenticated", TEXT, ME);
check("JOB-154 kept: a member who is not the poster reads the job text masked",
  memberText.length === 2 && memberText.every((r) => r.description === "Come to # Bayou Rd"), JSON.stringify(memberText));
const posterText = await rowsAs("authenticated", TEXT, P);
check("JOB-154 kept: the poster reads their own words",
  posterText.length === 2 && posterText.every((r) => r.description === ADDR), JSON.stringify(posterText));
const anonMedia = await rowsAs("anon", MEDIA);
check("JOB-014: a guest (anon) reads no photos and no scope video",
  anonMedia.length === 2 && anonMedia.every((r) => r.photos === null && r.scope_video_url === null), JSON.stringify(anonMedia).slice(0, 160));
const authMedia = Object.fromEntries((await rowsAs("authenticated", MEDIA, ME)).map((r) => [r.title, r]));
check("a member still reads the photos and the video",
  JSON.stringify(authMedia["with-media"]?.photos) === JSON.stringify([PHOTO]) && authMedia["with-media"]?.scope_video_url === VIDEO
    && authMedia["no-media"]?.photos === null, JSON.stringify(authMedia).slice(0, 160));
const opts = (await db.query(`SELECT reloptions FROM pg_class WHERE relname = 'open_jobs_browse'`)).rows[0].reloptions;
check("still a definer view (security_invoker=false)", JSON.stringify(opts ?? []).includes("security_invoker=false"), JSON.stringify(opts));
const g = (await db.query(`SELECT has_table_privilege('anon','public.open_jobs_browse','SELECT') a, has_table_privilege('authenticated','public.open_jobs_browse','SELECT') b,
  has_table_privilege('anon','public.open_jobs_browse','INSERT,UPDATE,DELETE') w, has_table_privilege('authenticated','public.open_jobs_browse','INSERT,UPDATE,DELETE') x`)).rows[0];
check("anon + authenticated keep SELECT and gain nothing", g.a && g.b && !g.w && !g.x, JSON.stringify(g));

// ---- get_ranked_open_jobs (same file, section 2) ----
function cutFn(file, name) {
  const sql = read(MIGDIR + file);
  const m = [...sql.matchAll(new RegExp(`CREATE\\s+(?:OR\\s+REPLACE\\s+)?FUNCTION\\s+public\\.${name}\\s*\\(`, "gi"))].at(-1);
  const open = /\bAS\s+(\$\w*\$)/i.exec(sql.slice(m.index));
  const bodyStart = m.index + open.index + open[0].length;
  const close = sql.indexOf(open[1], bodyStart);
  return sql.slice(m.index, sql.indexOf(";", close) + 1);
}
const rdb = new PGlite();
await rdb.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION auth.uid() TO anon, authenticated, service_role;
CREATE TYPE public.job_status AS ENUM ('open', 'accepted', 'in_progress', 'completed', 'cancelled');
CREATE TYPE public.job_category AS ENUM ('cleaning', 'yard');
CREATE TABLE public.jobs (
  id uuid PRIMARY KEY, title text, description text, category public.job_category DEFAULT 'yard', budget numeric DEFAULT 50,
  date_needed date, start_time time, date_window_end date, location text DEFAULT 'Lafayette, LA', parish text,
  is_urgent boolean DEFAULT false, urgent_fee numeric, is_flexible_schedule boolean DEFAULT false,
  is_recurring boolean DEFAULT false, recurrence_interval text, is_group_job boolean DEFAULT false,
  helpers_needed int DEFAULT 1, estimated_hours numeric, photos text[], special_requirements text,
  status public.job_status DEFAULT 'open', created_at timestamptz DEFAULT now() - interval '1 day',
  expires_at timestamptz, boosted_at timestamptz, boost_expires_at timestamptz, parent_job_id uuid,
  payment_status text DEFAULT 'escrow', customer_id uuid, offered_to_helper_id uuid, direct_offer_status text,
  pricing_mode text, latitude numeric DEFAULT 30.22, longitude numeric DEFAULT -92.02, credential_tier int DEFAULT 0,
  is_seed boolean DEFAULT false, helper_fee_flat_cents integer, helper_fee_percent numeric, zip_code text
);
CREATE TABLE public.profiles (user_id uuid, parish text, latitude numeric, longitude numeric, subscription_tier text,
  subscription_expires_at timestamptz);
CREATE TABLE public.ban_settlement_queue (user_id uuid, review_state text);
CREATE TABLE public.user_blocks (id uuid DEFAULT gen_random_uuid() PRIMARY KEY, blocker_id uuid NOT NULL, blocked_id uuid NOT NULL);
CREATE FUNCTION public.early_access_cutoff() RETURNS timestamptz LANGUAGE sql AS $$ SELECT now() $$;
CREATE FUNCTION public.seed_hidden_in_discovery() RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
CREATE FUNCTION public.get_user_credential_tier(u uuid) RETURNS integer LANGUAGE sql AS $$ SELECT 0 $$;
CREATE FUNCTION public.miles_between(a numeric, b numeric, c numeric, d numeric) RETURNS numeric LANGUAGE sql AS $$ SELECT CASE WHEN c IS NULL THEN NULL ELSE abs(a - c) * 100 END $$;
CREATE FUNCTION public.feature_enabled_for_user(k text, u uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
CREATE FUNCTION public.crew_spots_open(j uuid) RETURNS integer LANGUAGE sql AS $$ SELECT 0 $$;
CREATE FUNCTION public.mask_job_location(l text) RETURNS text LANGUAGE sql AS $$ SELECT l $$;
CREATE FUNCTION public.mask_guest_contact(t text) RETURNS text LANGUAGE sql AS $$ SELECT regexp_replace(t, '[0-9]+', '#', 'g') $$;
GRANT EXECUTE ON FUNCTION public.mask_guest_contact(text) TO anon, authenticated, service_role;
`);
await rdb.exec(cutFn("20261005184940_offer_deadline_before_start.sql", "job_offer_cutoff"));
// BEFORE: the newest definition, as live (Supabase's PUBLIC default emulated, so the REVOKE has to bite).
await rdb.exec(cutFn(JOB154, "get_ranked_open_jobs"));
await rdb.exec(`GRANT EXECUTE ON FUNCTION public.get_ranked_open_jobs(integer, integer, boolean, numeric, numeric, numeric) TO PUBLIC, anon, authenticated, service_role;`);
const rpcCols = async () => (await rdb.query(`SELECT pg_get_function_result('public.get_ranked_open_jobs(integer, integer, boolean, numeric, numeric, numeric)'::regprocedure) r`)).rows[0].r;
const rpcColsBefore = await rpcCols();
let rpcApplied = 0;
if (!MODE) for (let i = 0; i < 3; i++) { await rdb.exec(RPC_NEW); rpcApplied++; }
check("RPC: the migration applies three times", rpcApplied === 3, `applied ${rpcApplied}`);
check("RPC: the same RETURNS TABLE (columns, order, types)", (await rpcCols()) === rpcColsBefore);
await rdb.exec(`
  INSERT INTO public.jobs (id, title, description, customer_id, photos) VALUES
    ('20000000-0000-4000-8000-000000000001', 'with-media', '${ADDR}', '${P}', ARRAY['${PHOTO}']),
    ('20000000-0000-4000-8000-000000000002', 'no-media', '${ADDR}', '${P}', NULL);`);
async function rpcAs(role, sub) {
  await rdb.exec(`RESET ROLE; SET request.jwt.claim.sub = '${sub ?? ""}'; SET ROLE ${role};`);
  try {
    return (await rdb.query(`SELECT title, description, photos FROM public.get_ranked_open_jobs(50, 0, true, NULL, NULL, NULL) ORDER BY title`)).rows;
  } finally { await rdb.exec("RESET ROLE"); }
}
const rpcAnon = await rpcAs("anon", null);
check("JOB-014 RPC: a caller with no session (anon over REST) reads no photos",
  rpcAnon.length === 2 && rpcAnon.every((r) => r.photos === null), JSON.stringify(rpcAnon).slice(0, 160));
const rpcMember = Object.fromEntries((await rpcAs("authenticated", ME)).map((r) => [r.title, r]));
check("RPC: a signed-in caller still reads the real photos",
  JSON.stringify(rpcMember["with-media"]?.photos) === JSON.stringify([PHOTO]) && rpcMember["no-media"]?.photos === null,
  JSON.stringify(rpcMember).slice(0, 160));
check("JOB-154 kept, RPC: a signed-in caller reads the job text masked",
  Object.values(rpcMember).length === 2 && Object.values(rpcMember).every((r) => r.description === "Come to # Bayou Rd"),
  JSON.stringify(rpcMember).slice(0, 160));
const racl = (await rdb.query(`SELECT proacl::text AS acl, prosecdef FROM pg_proc WHERE oid = 'public.get_ranked_open_jobs(integer, integer, boolean, numeric, numeric, numeric)'::regprocedure`)).rows[0];
check("RPC: still SECURITY DEFINER", racl.prosecdef === true);
check("RPC: anon, authenticated and service_role may EXECUTE; PUBLIC may not",
  ["anon=X", "authenticated=X", "service_role=X"].every((g) => racl.acl.includes(g)) && !/[{,]=X/.test(racl.acl), racl.acl);

console.log(failures ? `\n${failures} FAILED` : "\nALL PASS");
process.exit(failures ? 1 : 0);
