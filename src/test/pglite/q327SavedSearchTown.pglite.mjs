#!/usr/bin/env node
/**
 * Fix queue 12-03 Q3-27 / JOB-002: 20261207201426_saved_search_jobs_match_town_parish.sql, run VERBATIM 3x over the
 * definitions it replaces (taken from the migrations before it), with the helpers they call stubbed. The real
 * mask_job_location is loaded from its newest migration, so the street-address case is the live rule.
 *
 *   notify_saved_searches_on_new_job  a saved "houma" search queues a new job at "412 Bayou Black Rd, Houma, LA 70360";
 *                                     the parish matches too; the street name and the ZIP never do.
 *   saved_search_new_counts           the "N new" count agrees with the alert.
 *   Every other search (title, description, no match, empty, blank) answers exactly as the previous definitions do.
 *
 *   node src/test/pglite/q327SavedSearchTown.pglite.mjs
 *   NEW_MIGRATION=skip node src/test/pglite/q327SavedSearchTown.pglite.mjs   # RED: the previous definitions
 *
 * pglite is not a dependency (CLAUDE.md): loaded from ~/.lh-pglite (PGLITE_DIR).
 */
import { readFileSync, readdirSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG_DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const NEW_FILE = "20261207201426_saved_search_jobs_match_town_parish.sql";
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

const POSTER = "32700000-0000-0000-0000-000000000000";
const HELPR = "32700000-0000-0000-0000-000000000001";
const J_HOUMA = "32700000-0000-0000-0000-0000000000a1";
const J_LAF = "32700000-0000-0000-0000-0000000000a2";

// [search id suffix, query, jobs it should match with the fix, true when only the town/parish match is new]
const SEARCHES = [
  ["b1", "houma", [J_HOUMA], true],
  ["b2", "Terrebonne", [J_HOUMA], true],
  ["b3", " HOUMA ", [J_HOUMA], true],
  ["b4", "lafayette", [J_LAF], true],
  ["b5", "bayou black", [], false], // the street name: never matched, the alert reads the masked town
  ["b6", "70360", [], false], // the ZIP is masked off too
  ["b7", "mow", [J_HOUMA], false], // title
  ["b8", "boards", [J_LAF], false], // description
  ["b9", "plumbing", [], false],
  ["ba", null, [J_HOUMA, J_LAF], false],
  ["bb", "   ", [J_HOUMA, J_LAF], false],
].map(([sfx, query, want, townOnly]) => ({ id: `32700000-0000-0000-0000-0000000000${sfx}`, query, want, townOnly }));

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
CREATE FUNCTION public.miles_between(a numeric, b numeric, c numeric, d numeric) RETURNS numeric LANGUAGE sql STABLE AS $$ SELECT 0::numeric $$;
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
  await q(`INSERT INTO public.profiles (user_id) VALUES ($1), ($2)`, [POSTER, HELPR]);
  for (const s of SEARCHES) await q(`INSERT INTO public.saved_searches (id, user_id, query) VALUES ($1, $2, $3)`, [s.id, HELPR, s.query]);
  await q(
    `INSERT INTO public.jobs (id, customer_id, title, description, location, parish) VALUES
       ($1, $3, 'Mow my lawn', 'Front and back yard', '412 Bayou Black Rd, Houma, LA 70360', 'Terrebonne'),
       ($2, $3, 'Fix a fence', 'Two boards loose', 'Lafayette, LA', 'Lafayette')`,
    [J_HOUMA, J_LAF, POSTER],
  );
  const queued = await q(`SELECT job_id, matched_search_ids FROM public.saved_search_alert_queue WHERE user_id = $1`, [HELPR]);
  const alerts = Object.fromEntries(SEARCHES.map((s) => [s.id, queued.filter((r) => r.matched_search_ids.includes(s.id)).map((r) => r.job_id).sort()]));
  await q(`INSERT INTO auth.who VALUES ($1)`, [HELPR]);
  const counts = Object.fromEntries((await q(`SELECT search_id, new_count FROM public.saved_search_new_counts()`)).map((r) => [r.search_id, r.new_count]));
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

const label = (s) => (s.query === null ? "NULL" : JSON.stringify(s.query));
for (const s of SEARCHES) {
  const want = s.want.slice().sort();
  const got = after.alerts[s.id];
  check(`JOB-002: a saved ${label(s)} search alerts on exactly ${want.length} job(s)`, JSON.stringify(got) === JSON.stringify(want), `got ${JSON.stringify(got)}`);
  check(`JOB-002: the ${label(s)} "N new" count is ${want.length}`, after.counts[s.id] === want.length, `got ${after.counts[s.id]}`);
  if (!s.townOnly) {
    check(
      `unchanged: the ${label(s)} search answers as the previous definitions do`,
      JSON.stringify(got) === JSON.stringify(before.alerts[s.id]) && after.counts[s.id] === before.counts[s.id],
      `before ${JSON.stringify(before.alerts[s.id])}/${before.counts[s.id]}`,
    );
  } else {
    check(`the ${label(s)} search missed this job before the fix`, before.alerts[s.id].length === 0 && before.counts[s.id] === 0, JSON.stringify(before.alerts[s.id]));
  }
}
const g = after.grants;
check("grants: the trigger is server-only; the counts stay members-only",
  g.trig_auth === false && g.trig_service === true && g.counts_auth === true && g.counts_anon === false, JSON.stringify(g));

console.log(failures ? `\n${failures} FAILED` : "\nALL PASS");
process.exit(failures ? 1 : 0);
