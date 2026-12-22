#!/usr/bin/env node
/**
 * JOB-009: 20261221202003_saved_search_jobs_measure_from_origin.sql, run VERBATIM 3x over the definitions it replaces,
 * with the real miles_between and mask_job_location. "within N mi" is measured from where the search was made, a job
 * with no pin is placed by its ZIP or parish, and the words match the category's shown name.
 *
 *   node src/test/pglite/job009SavedSearchOrigin.pglite.mjs
 *   NEW_MIGRATION=skip node src/test/pglite/job009SavedSearchOrigin.pglite.mjs   # RED: the previous definitions
 *
 * pglite is not a dependency (CLAUDE.md): loaded from ~/.lh-pglite (PGLITE_DIR).
 */
import { readFileSync, readdirSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG_DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const NEW_FILE = "20261221202003_saved_search_jobs_measure_from_origin.sql";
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

const id = (sfx) => `00900000-0000-0000-0000-0000000000${sfx}`;
const POSTER = id("00");
// Members: no profile pin and no parish; a profile pin in Baton Rouge; no pin but a parish.
const NOBODY = id("01"), PINNED = id("02"), PARISH_ONLY = id("03");
// Lafayette is the origin (30.22, -92.02). Breaux Bridge is ~8 mi away over the parish line; Shreveport ~190 mi.
const J_NEAR_ACROSS = id("a1"); // St. Martin, pinned, near Lafayette
const J_FAR_SAME = id("a2"); // Lafayette Parish on paper, pinned 45+ mi away
const J_ZIP = id("a3"); // no pin, ZIP 70501
const J_PARISH = id("a4"); // no pin, no ZIP, Lafayette Parish
const J_SHREVE = id("a5"); // no pin, ZIP 71101
const J_BR = id("a6"); // pinned in Baton Rouge
const ORIGIN = [30.22, -92.02];
// [search id, member, query, miles, origin, jobs it should match, what it proves]
const SEARCHES = [
  ["b1", NOBODY, null, 25, ORIGIN, [J_NEAR_ACROSS, J_ZIP, J_PARISH], "a member with no pin and no parish matches from the origin, across the parish line"],
  ["b2", PINNED, null, 25, ORIGIN, [J_NEAR_ACROSS, J_ZIP, J_PARISH], "the origin beats the profile pin"],
  ["b3", PINNED, null, 25, null, [J_BR], "with no origin the profile pin is used, and an unpinned far job stays out"],
  ["b4", PARISH_ONLY, null, 25, null, [J_FAR_SAME, J_PARISH], "nothing to measure from: the member's parish, as before"],
  ["b5", NOBODY, null, 25, null, [], "nothing to measure from and no parish: no match"],
  ["b6", NOBODY, "yard", null, null, [J_NEAR_ACROSS], "'yard' finds a job under Yard work"],
  ["b7", NOBODY, "small engine", null, null, [J_BR], "'small engine' finds a job under Auto & small engine"],
  ["b8", NOBODY, "yard_work", null, null, [], "the raw category value is never matched"],
].map(([sfx, user, query, miles, origin, want, why]) => ({ id: id(sfx), user, query, miles, origin, want, why }));

async function build(applyNew) {
  const db = new PGlite();
  await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth;
CREATE TABLE auth.who (uid uuid);
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT uid FROM auth.who LIMIT 1 $$;
CREATE TYPE public.job_category AS ENUM ('yard_work','auto_repair','handyman');
CREATE TABLE public.louisiana_zip_parishes (zip_code text, parish text, city text, latitude double precision, longitude double precision);
INSERT INTO public.louisiana_zip_parishes VALUES ('70501','Lafayette','Lafayette',30.23,-92.01), ('70592','Lafayette','Youngsville',30.10,-92.00), ('71101','Caddo','Shreveport',32.50,-93.75);
CREATE TABLE public.jobs (id uuid PRIMARY KEY, created_at timestamptz NOT NULL DEFAULT now(), status text DEFAULT 'open',
  payment_status text DEFAULT 'escrow', parent_job_id uuid, offered_to_helper_id uuid, direct_offer_status text, is_seed boolean DEFAULT false,
  customer_id uuid, title text, description text, category public.job_category DEFAULT 'handyman', zip_code text, parish text,
  budget numeric(10,2) DEFAULT 80, location text, latitude numeric, longitude numeric, urgent_fee numeric,
  is_group_job boolean DEFAULT false, helpers_needed integer DEFAULT 1, helper_fee_flat_cents integer, helper_fee_percent numeric);
CREATE VIEW public.open_jobs_browse AS SELECT * FROM public.jobs WHERE status = 'open';
CREATE TABLE public.profiles (user_id uuid PRIMARY KEY, email_verified boolean DEFAULT true, ban_status text, parish text,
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
CREATE FUNCTION public.saved_search_category_matches(s text, c public.job_category) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT s IS NULL OR s = c::text $$;
CREATE FUNCTION public.job_take_home_whole_dollars(a numeric, b numeric, c boolean, d integer, e numeric, f numeric) RETURNS integer LANGUAGE sql IMMUTABLE AS $$ SELECT floor(a)::integer $$;
`);
  for (const fn of ["miles_between", "mask_job_location", "notify_saved_searches_on_new_job", "saved_search_new_counts"]) {
    await db.exec(definitionBefore(fn, NEW_FILE));
  }
  await db.exec(`CREATE TRIGGER t_saved AFTER INSERT ON public.jobs FOR EACH ROW EXECUTE FUNCTION public.notify_saved_searches_on_new_job();`);
  if (applyNew) {
    const sql = readFileSync(MIG_DIR + NEW_FILE, "utf8");
    for (let i = 0; i < 3; i++) await db.exec(sql);
  }
  const q = async (s, p = []) => (await db.query(s, p)).rows;
  await q(`INSERT INTO public.profiles (user_id, latitude, longitude, parish) VALUES ($1, NULL, NULL, NULL), ($2, NULL, NULL, NULL), ($3, 30.45, -91.15, 'East Baton Rouge'), ($4, NULL, NULL, 'Lafayette')`,
    [POSTER, NOBODY, PINNED, PARISH_ONLY]);
  for (const s of SEARCHES) {
    await q(`INSERT INTO public.saved_searches (id, user_id, query, radius_miles, origin_lat, origin_lng) VALUES ($1, $2, $3, $4, $5, $6)`,
      [s.id, s.user, s.query, s.miles, s.origin?.[0] ?? null, s.origin?.[1] ?? null]);
  }
  await q(
    `INSERT INTO public.jobs (id, customer_id, title, category, latitude, longitude, zip_code, parish) VALUES
       ($1, $7, 'Mow', 'yard_work', 30.27, -91.90, '70517', 'St. Martin'),
       ($2, $7, 'Paint', 'handyman', 30.95, -92.02, '70501', 'Lafayette'),
       ($3, $7, 'Shelf', 'handyman', NULL, NULL, '70501-1234', 'Lafayette Parish'),
       ($4, $7, 'Door', 'handyman', NULL, NULL, NULL, 'Lafayette'),
       ($5, $7, 'Gate', 'handyman', NULL, NULL, '71101', 'Caddo'),
       ($6, $7, 'Mower', 'auto_repair', 30.45, -91.15, '70801', 'East Baton Rouge')`,
    [J_NEAR_ACROSS, J_FAR_SAME, J_ZIP, J_PARISH, J_SHREVE, J_BR, POSTER],
  );
  const queued = await q(`SELECT job_id, matched_search_ids FROM public.saved_search_alert_queue`);
  const alerts = Object.fromEntries(SEARCHES.map((s) => [s.id, queued.filter((r) => r.matched_search_ids.includes(s.id)).map((r) => r.job_id).sort()]));
  const counts = {};
  for (const u of [NOBODY, PINNED, PARISH_ONLY]) {
    await q(`DELETE FROM auth.who`);
    await q(`INSERT INTO auth.who VALUES ($1)`, [u]);
    for (const r of await q(`SELECT search_id, new_count FROM public.saved_search_new_counts()`)) counts[r.search_id] = r.new_count;
  }
  const grants = (await q(`SELECT has_function_privilege('authenticated','public.notify_saved_searches_on_new_job()','EXECUTE') trig_auth,
                                  has_function_privilege('authenticated','public.saved_search_new_counts()','EXECUTE') counts_auth,
                                  has_function_privilege('anon','public.saved_search_new_counts()','EXECUTE') counts_anon`))[0];
  await db.close();
  return { alerts, counts, grants };
}

const after = await build(!RED);
if (!RED) check("migration applies 3x", true);
for (const s of SEARCHES) {
  const want = s.want.slice().sort();
  check(`alert: ${s.why}`, JSON.stringify(after.alerts[s.id]) === JSON.stringify(want), `got ${JSON.stringify(after.alerts[s.id].map((x) => x.slice(-2)))}`);
  check(`"N new": ${s.why}`, after.counts[s.id] === want.length, `got ${after.counts[s.id]}`);
}
const g = after.grants;
check("grants: the trigger is server-only; the counts stay members-only", g.trig_auth === false && g.counts_auth === true && g.counts_anon === false, JSON.stringify(g));

console.log(failures ? `\n${failures} FAILED` : "\nALL PASS");
process.exit(failures ? 1 : 0);
