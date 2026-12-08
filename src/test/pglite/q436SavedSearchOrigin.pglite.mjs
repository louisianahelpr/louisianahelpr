#!/usr/bin/env node
/**
 * Fix queue 12-03 Q4-36 / JOB-009: 20261208034545_saved_search_jobs_radius_from_origin.sql, run VERBATIM 3x over the
 * definitions it replaces (taken from the migrations before it), with the helpers they call stubbed (miles_between is
 * a real haversine here, so distances are real).
 *
 *   A 10 mi search saved at a Lafayette job's spot, by a member whose profile has no coordinates and sits in
 *   Vermilion, alerts on that job and counts it (before: only the Vermilion job 18 mi off, "same parish").
 *   A 10 mi search saved in Shreveport by the same member no longer alerts on a Vermilion job 200 miles away
 *   (before: it did, "same parish").
 *   A search saved with no origin answers exactly as before (the parish fallback, and the profile's coordinates).
 *
 *   node src/test/pglite/q436SavedSearchOrigin.pglite.mjs
 *   NEW_MIGRATION=skip node src/test/pglite/q436SavedSearchOrigin.pglite.mjs   # RED: the previous definitions
 *
 * pglite is not a dependency (CLAUDE.md): loaded from ~/.lh-pglite (PGLITE_DIR).
 */
import { readFileSync, readdirSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG_DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const NEW_FILE = "20261208034545_saved_search_jobs_radius_from_origin.sql";
const RED = process.env.NEW_MIGRATION === "skip";
if (RED) console.log("NEW_MIGRATION=skip: running the PREVIOUS definitions (expect FAILs)");

/** The newest CREATE [OR REPLACE] FUNCTION public.<name>( in migrations sorting before `before` (any dollar tag). */
function definitionBefore(name, before) {
  let last = null;
  for (const f of readdirSync(MIG_DIR).filter((x) => x.endsWith(".sql") && x < before).sort()) {
    const sql = readFileSync(MIG_DIR + f, "utf8");
    const head = new RegExp(`CREATE\\s+(?:OR\\s+REPLACE\\s+)?FUNCTION\\s+public\\.${name}\\s*\\(`, "gi");
    for (const m of sql.matchAll(head)) {
      const rest = sql.slice(m.index);
      const tag = /\bAS\s+(\$\w*\$)/i.exec(rest);
      const end = rest.indexOf(tag[1], tag.index + tag[0].length);
      last = rest.slice(0, end + tag[1].length) + ";";
    }
  }
  if (!last) throw new Error(`no definition of ${name} before ${before}`);
  return last;
}

let failures = 0;
const check = (name, ok, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
  if (!ok) failures++;
};

const POSTER = "43600000-0000-0000-0000-000000000000";
const H1 = "43600000-0000-0000-0000-000000000001"; // profile: no coordinates, parish Vermilion
const H2 = "43600000-0000-0000-0000-000000000002"; // profile: coordinates in Lafayette
const J_LAF = "43600000-0000-0000-0000-0000000000a1"; // Lafayette, 30.22,-92.02
const J_VER = "43600000-0000-0000-0000-0000000000a2"; // Vermilion, 29.98,-92.13 (about 18 mi from J_LAF)

// [id suffix, user, origin [lat,lng] or null, jobs it should match with the fix, jobs it matched before]
const SEARCHES = [
  ["b1", H1, [30.22, -92.02], [J_LAF], [J_VER]], // before: the parish (Vermilion), never the job at its own spot
  ["b2", H1, [32.51, -93.75], [], [J_VER]],
  ["b3", H1, null, [J_VER], [J_VER]],
  ["b4", H2, null, [J_LAF], [J_LAF]],
].map(([sfx, user, origin, want, was]) => ({ id: `43600000-0000-0000-0000-0000000000${sfx}`, user, origin, want, was }));

async function build(applyNew) {
  const db = new PGlite();
  await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth;
CREATE TABLE auth.who (uid uuid);
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT uid FROM auth.who LIMIT 1 $$;
CREATE TABLE public.jobs (id uuid PRIMARY KEY, created_at timestamptz NOT NULL DEFAULT now(), status text DEFAULT 'open',
  payment_status text DEFAULT 'escrow', parent_job_id uuid, offered_to_helper_id uuid, direct_offer_status text, is_seed boolean DEFAULT false,
  customer_id uuid, title text, description text, category text DEFAULT 'yard', parish text,
  budget numeric(10,2) DEFAULT 80, location text, latitude numeric, longitude numeric, urgent_fee numeric,
  is_group_job boolean DEFAULT false, helpers_needed integer DEFAULT 1, helper_fee_flat_cents integer, helper_fee_percent numeric);
CREATE VIEW public.open_jobs_browse AS SELECT * FROM public.jobs WHERE status = 'open';
CREATE TABLE public.profiles (user_id uuid PRIMARY KEY, email_verified boolean DEFAULT true, ban_status text, parish text DEFAULT 'Vermilion',
  latitude numeric, longitude numeric);
CREATE TABLE public.notification_preferences (user_id uuid PRIMARY KEY, job_matches boolean, saved_searches_paused boolean);
CREATE TABLE public.saved_searches (id uuid PRIMARY KEY, user_id uuid, name text DEFAULT 'Search', section text DEFAULT 'jobs',
  notify_enabled boolean DEFAULT true, query text, category text, parish text, min_budget numeric, max_budget numeric, location_keyword text,
  radius_miles numeric, last_notified_at timestamptz, last_seen_at timestamptz, created_at timestamptz NOT NULL DEFAULT now() - interval '1 day',
  free_only boolean DEFAULT false, porch_only boolean DEFAULT false, drops_only boolean DEFAULT false, conditions integer[] DEFAULT '{}',
  trades_only boolean DEFAULT false, ways text[] DEFAULT '{}', origin_lat numeric, origin_lng numeric);
CREATE TABLE public.saved_search_alert_queue (user_id uuid, job_id uuid, notify_at timestamptz, search_name text, matched_search_ids uuid[],
  PRIMARY KEY (user_id, job_id));
CREATE TABLE public.user_blocks (blocker_id uuid, blocked_id uuid);
CREATE TABLE public.declutter_items (id uuid, status text, live_at timestamptz, seller_id uuid, is_seed boolean, category text,
  current_price_cents integer, title text, description text, porch_ok boolean, sale_mode text, drops_stopped boolean, drop_pct numeric,
  condition_stars integer, area_lat double precision, area_lng double precision, accepts_trades boolean, handovers text[]);
CREATE FUNCTION public.declutter_dropped_into_budget(p_since timestamptz, p_max_budget numeric) RETURNS SETOF uuid LANGUAGE sql STABLE AS $$ SELECT NULL::uuid WHERE false $$;
CREATE FUNCTION public.declutter_buyer_total_cents(c integer) RETURNS integer LANGUAGE sql STABLE AS $$ SELECT c $$;
CREATE FUNCTION public.feature_enabled_for(f text) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT true $$;
CREATE FUNCTION public.declutter_seller_hidden(u uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT false $$;
CREATE FUNCTION public.seed_hidden_in_discovery() RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT true $$;
CREATE FUNCTION public.declutter_search_matches(q text, t text, d text, c text) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT true $$;
CREATE FUNCTION public.seed_jobs_hidden_publicly() RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT true $$;
CREATE FUNCTION public.early_access_visible_at(p uuid, t timestamptz) RETURNS timestamptz LANGUAGE sql STABLE AS $$ SELECT t $$;
CREATE FUNCTION public.saved_search_category_matches(s text, c text) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT s IS NULL OR s = c $$;
CREATE FUNCTION public.miles_between(a numeric, b numeric, c numeric, d numeric) RETURNS numeric LANGUAGE sql STABLE AS $$
  SELECT (3958.8 * 2 * asin(sqrt(power(sin(radians(c - a) / 2), 2) + cos(radians(a)) * cos(radians(c)) * power(sin(radians(d - b) / 2), 2))))::numeric $$;
CREATE FUNCTION public.job_take_home_whole_dollars(a numeric, b numeric, c boolean, d integer, e numeric, f numeric) RETURNS integer LANGUAGE sql IMMUTABLE AS $$ SELECT floor(a)::integer $$;
`);
  for (const fn of ["mask_job_location", "notify_saved_searches_on_new_job", "saved_search_new_counts"]) {
    await db.exec(definitionBefore(fn, NEW_FILE));
  }
  await db.exec(`CREATE TRIGGER t_saved AFTER INSERT ON public.jobs FOR EACH ROW EXECUTE FUNCTION public.notify_saved_searches_on_new_job();`);
  if (applyNew) {
    const sql = readFileSync(MIG_DIR + NEW_FILE, "utf8");
    for (let i = 0; i < 3; i++) await db.exec(sql);
  }
  const q = async (s, p = []) => (await db.query(s, p)).rows;
  await q(`INSERT INTO public.profiles (user_id, parish, latitude, longitude) VALUES ($1, 'Lafayette', NULL, NULL), ($2, 'Vermilion', NULL, NULL), ($3, 'Lafayette', 30.23, -92.03)`, [POSTER, H1, H2]);
  for (const s of SEARCHES) {
    await q(`INSERT INTO public.saved_searches (id, user_id, radius_miles, origin_lat, origin_lng) VALUES ($1, $2, 10, $3, $4)`,
      [s.id, s.user, s.origin?.[0] ?? null, s.origin?.[1] ?? null]);
  }
  await q(
    `INSERT INTO public.jobs (id, customer_id, title, description, location, parish, latitude, longitude) VALUES
       ($1, $3, 'Mow my lawn', 'Front yard', 'Lafayette, LA', 'Lafayette', 30.22, -92.02),
       ($2, $3, 'Fix a fence', 'Two boards', 'Abbeville, LA', 'Vermilion', 29.98, -92.13)`,
    [J_LAF, J_VER, POSTER],
  );
  const queued = await q(`SELECT user_id, job_id, matched_search_ids FROM public.saved_search_alert_queue`);
  const alerts = Object.fromEntries(SEARCHES.map((s) => [s.id, queued.filter((r) => r.matched_search_ids.includes(s.id)).map((r) => r.job_id).sort()]));
  const counts = {};
  for (const u of [H1, H2]) {
    await q(`DELETE FROM auth.who`);
    await q(`INSERT INTO auth.who VALUES ($1)`, [u]);
    for (const r of await q(`SELECT search_id, new_count FROM public.saved_search_new_counts()`)) counts[r.search_id] = r.new_count;
  }
  const grants = (await q(`SELECT has_function_privilege('authenticated','public.notify_saved_searches_on_new_job()','EXECUTE') trig_auth,
                                  has_function_privilege('service_role','public.notify_saved_searches_on_new_job()','EXECUTE') trig_service,
                                  has_function_privilege('authenticated','public.saved_search_new_counts()','EXECUTE') counts_auth,
                                  has_function_privilege('anon','public.saved_search_new_counts()','EXECUTE') counts_anon`))[0];
  await db.close();
  return { alerts, counts, grants };
}

const before = await build(false);
const after = await build(!RED);
if (!RED) check("migration applies 3x", true);

const name = (s) => (s.origin ? `saved at ${s.origin.join(",")}` : "saved with no origin");
for (const s of SEARCHES) {
  const want = s.want.slice().sort();
  const got = after.alerts[s.id];
  check(`JOB-009: a 10 mi search ${name(s)} alerts on exactly ${JSON.stringify(want)}`, JSON.stringify(got) === JSON.stringify(want), `got ${JSON.stringify(got)}`);
  check(`JOB-009: its "N new" count is ${want.length}`, after.counts[s.id] === want.length, `got ${after.counts[s.id]}`);
  check(`fixture: before the fix it alerted on ${JSON.stringify(s.was)}`, JSON.stringify(before.alerts[s.id]) === JSON.stringify(s.was.slice().sort()) && before.counts[s.id] === s.was.length,
    `got ${JSON.stringify(before.alerts[s.id])}/${before.counts[s.id]}`);
}
const g = after.grants;
check("grants: the trigger is server-only; the counts stay members-only",
  g.trig_auth === false && g.trig_service === true && g.counts_auth === true && g.counts_anon === false, JSON.stringify(g));

console.log(failures ? `\n${failures} FAILED` : "\nALL PASS");
process.exit(failures ? 1 : 0);
