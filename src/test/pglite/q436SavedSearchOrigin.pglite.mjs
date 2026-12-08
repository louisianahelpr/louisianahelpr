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
 * Review follow-up (JOB-009): 20261208041401_saved_search_jobs_centroid_and_category_words.sql, applied 3x after it.
 *   (a) A job with no coordinates is measured from its ZIP centroid, else its parish's middle (get_open_jobs_for_map's
 *       point), so a member with no parish whose search was saved next to it is alerted and counted (before: never,
 *       "same parish" with no parish). "Same parish" is the last fallback, when no job point is known.
 *   (b) A query matches the category's shown name: "yard" (and " WORK ") finds a Yard work job, not a Cleaning one.
 *   The centroid lives in a new server-only helper, public.job_area_centroid(uuid), which both readers call.
 *
 *   node src/test/pglite/q436SavedSearchOrigin.pglite.mjs
 *   NEW_MIGRATION=skip node src/test/pglite/q436SavedSearchOrigin.pglite.mjs   # RED: 20261208041401 not applied
 *
 * pglite is not a dependency (CLAUDE.md): loaded from ~/.lh-pglite (PGLITE_DIR).
 */
import { readFileSync, readdirSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG_DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const FIRST_FILE = "20261208034545_saved_search_jobs_radius_from_origin.sql";
const NEW_FILE = "20261208041401_saved_search_jobs_centroid_and_category_words.sql";
const RED = process.env.NEW_MIGRATION === "skip";
if (RED) console.log(`NEW_MIGRATION=skip: running WITHOUT ${NEW_FILE} (expect FAILs)`);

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

const H3 = "43600000-0000-0000-0000-000000000003"; // profile: no coordinates, NO parish
const H4 = "43600000-0000-0000-0000-000000000004"; // profile: no coordinates, parish Acadia
const H5 = "43600000-0000-0000-0000-000000000005"; // profile: no coordinates, parish Lafayette
const J_ZIP = "43600000-0000-0000-0000-0000000000c1"; // no coordinates, ZIP 70510 (Abbeville), Vermilion
const J_PAR = "43600000-0000-0000-0000-0000000000c2"; // no coordinates, no ZIP, "Vermilion Parish"
const J_NOWHERE = "43600000-0000-0000-0000-0000000000c3"; // no coordinates, no ZIP, Acadia (no ZIP rows: no point)
const J_YARD = "43600000-0000-0000-0000-0000000000d1"; // category yard_work, no "yard" in its words
const J_CLEAN = "43600000-0000-0000-0000-0000000000d2"; // category cleaning
const sid = (sfx) => `43600000-0000-0000-0000-0000000000${sfx}`;
const LAF = [30.22, -92.02];

/**
 * Each scenario: profiles [user, parish, lat, lng], searches {sfx, user, origin, radius, query, want, base?, first?}, jobs.
 * want = jobs matched with every migration; base = before 20261208034545; first = with 20261208034545 alone.
 */
const SCENARIOS = [
  {
    name: "JOB-009 origin",
    profiles: [[POSTER, "Lafayette", null, null], [H1, "Vermilion", null, null], [H2, "Lafayette", 30.23, -92.03]],
    searches: [
      { sfx: "b1", user: H1, origin: LAF, want: [J_LAF], base: [J_VER] }, // before: the parish (Vermilion), never the job at its own spot
      { sfx: "b2", user: H1, origin: [32.51, -93.75], want: [], base: [J_VER] },
      { sfx: "b3", user: H1, origin: null, want: [J_VER], base: [J_VER] },
      { sfx: "b4", user: H2, origin: null, want: [J_LAF], base: [J_LAF] },
    ],
    jobs: [
      [J_LAF, "Mow my lawn", "Front yard", "Lafayette, LA", "Lafayette", 30.22, -92.02, null, "yard_work"],
      [J_VER, "Fix a fence", "Two boards", "Abbeville, LA", "Vermilion", 29.98, -92.13, null, "handyman"],
    ],
  },
  {
    name: "JOB-009 review (a): a job with no coordinates",
    profiles: [[POSTER, "Lafayette", null, null], [H3, null, null, null], [H4, "Acadia", null, null]],
    searches: [
      // Saved in Abbeville by a member with no parish: the ZIP-centroid job and the parish-middle job are in range.
      { sfx: "e1", user: H3, origin: [29.97, -92.13], want: [J_PAR, J_ZIP], first: [] },
      // Saved in Shreveport: nothing (no point is near, and no parish to fall back on).
      { sfx: "e2", user: H3, origin: [32.51, -93.75], want: [], first: [] },
      // A job with no point at all still falls back to "same parish" (Acadia), the last fallback.
      { sfx: "e3", user: H4, origin: [29.97, -92.13], want: [J_NOWHERE, J_PAR, J_ZIP], first: [J_NOWHERE] },
      // Saved in Shreveport by an Acadia member: the Vermilion jobs are measured and far; the Acadia one has no point.
      { sfx: "e4", user: H4, origin: [32.51, -93.75], want: [J_NOWHERE], first: [J_NOWHERE] },
    ],
    jobs: [
      [J_ZIP, "Fix a gate", "Side gate", "Abbeville, LA", "Vermilion", null, null, "70510", "handyman"],
      [J_PAR, "Haul boxes", "Ten boxes", "Erath, LA", "Vermilion Parish", null, null, null, "moving"],
      [J_NOWHERE, "Paint a door", "One door", "Crowley, LA", "Acadia", null, null, null, "painting"],
    ],
  },
  {
    name: "JOB-009 review (b): a category word",
    profiles: [[POSTER, "Lafayette", null, null], [H5, "Lafayette", null, null]],
    searches: [
      { sfx: "f1", user: H5, origin: null, radius: null, query: "yard", want: [J_YARD], first: [] },
      { sfx: "f2", user: H5, origin: null, radius: null, query: " WORK ", want: [J_YARD], first: [] },
      // A title word still matches as before; a word in no field and no category matches nothing.
      { sfx: "f3", user: H5, origin: null, radius: null, query: "windows", want: [J_CLEAN], first: [J_CLEAN] },
      { sfx: "f4", user: H5, origin: null, radius: null, query: "plumb", want: [], first: [] },
    ],
    jobs: [
      [J_YARD, "Cut the grass", "Back lot", "Lafayette, LA", "Lafayette", 30.22, -92.02, null, "yard_work"],
      [J_CLEAN, "Wipe windows", "Six panes", "Lafayette, LA", "Lafayette", 30.22, -92.02, null, "cleaning"],
    ],
  },
];

async function build(scn, files) {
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
  is_group_job boolean DEFAULT false, helpers_needed integer DEFAULT 1, helper_fee_flat_cents integer, helper_fee_percent numeric,
  zip_code text);
-- The browse view publishes no ZIP (as live); the count reads it from jobs.
CREATE VIEW public.open_jobs_browse AS SELECT id, created_at, customer_id, title, description, category, parish, budget, location,
  round(latitude, 2) AS latitude, round(longitude, 2) AS longitude, urgent_fee, is_group_job, helpers_needed, helper_fee_flat_cents,
  helper_fee_percent FROM public.jobs WHERE status = 'open';
CREATE TABLE public.louisiana_zip_parishes (zip_code text PRIMARY KEY, parish text, city text, latitude numeric, longitude numeric);
INSERT INTO public.louisiana_zip_parishes VALUES
  ('70510', 'Vermilion', 'Abbeville', 29.9746, -92.1343), ('70533', 'Vermilion', 'Erath', 29.9583, -92.0359),
  ('70528', 'Vermilion', 'Delcambre', 29.9480, -91.9890), ('70501', 'Lafayette', 'Lafayette', 30.2366, -92.0080);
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
    await db.exec(definitionBefore(fn, FIRST_FILE));
  }
  await db.exec(`CREATE TRIGGER t_saved AFTER INSERT ON public.jobs FOR EACH ROW EXECUTE FUNCTION public.notify_saved_searches_on_new_job();`);
  for (const [file, times] of files) {
    const sql = readFileSync(MIG_DIR + file, "utf8");
    for (let i = 0; i < times; i++) await db.exec(sql);
  }
  const q = async (sql, p = []) => (await db.query(sql, p)).rows;
  for (const [u, parish, lat, lng] of scn.profiles) {
    await q(`INSERT INTO public.profiles (user_id, parish, latitude, longitude) VALUES ($1, $2, $3, $4)`, [u, parish, lat, lng]);
  }
  for (const s of scn.searches) {
    await q(`INSERT INTO public.saved_searches (id, user_id, radius_miles, origin_lat, origin_lng, query) VALUES ($1, $2, $3, $4, $5, $6)`,
      [sid(s.sfx), s.user, s.radius === undefined ? 10 : s.radius, s.origin?.[0] ?? null, s.origin?.[1] ?? null, s.query ?? null]);
  }
  for (const [id, title, description, location, parish, lat, lng, zip, category] of scn.jobs) {
    await q(`INSERT INTO public.jobs (id, customer_id, title, description, location, parish, latitude, longitude, zip_code, category)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`, [id, POSTER, title, description, location, parish, lat, lng, zip, category]);
  }
  const queued = await q(`SELECT user_id, job_id, matched_search_ids FROM public.saved_search_alert_queue`);
  const alerts = Object.fromEntries(scn.searches.map((s) => [sid(s.sfx), queued.filter((r) => r.matched_search_ids.includes(sid(s.sfx))).map((r) => r.job_id).sort()]));
  const counts = {};
  for (const u of [...new Set(scn.searches.map((s) => s.user))]) {
    await q(`DELETE FROM auth.who`);
    await q(`INSERT INTO auth.who VALUES ($1)`, [u]);
    for (const r of await q(`SELECT search_id, new_count FROM public.saved_search_new_counts()`)) counts[r.search_id] = r.new_count;
  }
  const grants = (await q(`SELECT has_function_privilege('authenticated','public.notify_saved_searches_on_new_job()','EXECUTE') trig_auth,
                                  has_function_privilege('service_role','public.notify_saved_searches_on_new_job()','EXECUTE') trig_service,
                                  has_function_privilege('authenticated','public.saved_search_new_counts()','EXECUTE') counts_auth,
                                  has_function_privilege('anon','public.saved_search_new_counts()','EXECUTE') counts_anon,
                                  (SELECT CASE WHEN to_regprocedure('public.job_area_centroid(uuid)') IS NULL THEN NULL ELSE
                                    has_function_privilege('anon','public.job_area_centroid(uuid)','EXECUTE')
                                    OR has_function_privilege('authenticated','public.job_area_centroid(uuid)','EXECUTE') END) centroid_client`))[0];
  await db.close();
  return { alerts, counts, grants };
}

const AFTER_FILES = RED ? [[FIRST_FILE, 1]] : [[FIRST_FILE, 1], [NEW_FILE, 3]];
if (!RED) check(`${NEW_FILE} applies 3x (after ${FIRST_FILE})`, true);
const label = (s) => [s.origin ? `saved at ${s.origin.join(",")}` : "saved with no origin", s.query != null ? `query ${JSON.stringify(s.query)}` : "",
  s.radius === null ? "no radius" : "10 mi"].filter(Boolean).join(", ");
let lastGrants = null;
for (const scn of SCENARIOS) {
  const after = await build(scn, AFTER_FILES);
  const base = scn.searches.some((s) => s.base) ? await build(scn, []) : null;
  const first = scn.searches.some((s) => s.first) ? await build(scn, [[FIRST_FILE, 1]]) : null;
  lastGrants = after.grants;
  for (const s of scn.searches) {
    const id = sid(s.sfx);
    const want = s.want.slice().sort();
    check(`${scn.name}: a search ${label(s)} alerts on exactly ${JSON.stringify(want)}`, JSON.stringify(after.alerts[id]) === JSON.stringify(want), `got ${JSON.stringify(after.alerts[id])}`);
    check(`${scn.name}: its "N new" count is ${want.length}`, after.counts[id] === want.length, `got ${after.counts[id]}`);
    for (const [k, state] of [["base", base], ["first", first]]) {
      if (!s[k]) continue;
      const was = s[k].slice().sort();
      check(`fixture: ${k === "base" ? "before 20261208034545" : "with 20261208034545 alone"} it alerted on ${JSON.stringify(was)}`,
        JSON.stringify(state.alerts[id]) === JSON.stringify(was) && state.counts[id] === was.length, `got ${JSON.stringify(state.alerts[id])}/${state.counts[id]}`);
    }
  }
}
const g = lastGrants;
check("grants: the trigger is server-only; the counts stay members-only",
  g.trig_auth === false && g.trig_service === true && g.counts_auth === true && g.counts_anon === false, JSON.stringify(g));
check("grants: the new job_area_centroid helper is server-only (no anon or authenticated EXECUTE)", g.centroid_client === false, JSON.stringify(g));

console.log(failures ? `\n${failures} FAILED` : "\nALL PASS");
process.exit(failures ? 1 : 0);
