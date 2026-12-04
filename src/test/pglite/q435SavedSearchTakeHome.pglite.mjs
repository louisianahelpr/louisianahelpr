#!/usr/bin/env node
/**
 * Fix queue 12-03 Q4-35 / JOB-016: 20261204070812_saved_search_jobs_match_take_home.sql, run VERBATIM 3x over the
 * definitions it replaces (taken from the migrations before it), with the helpers they call stubbed.
 *
 *   job_take_home_whole_dollars  the whole-dollar take-home a Browse card prints (computeNet, no first-payout fee).
 *   notify_saved_searches_on_new_job  a "$90 and up" search does not queue a $95 job at a 10% stamp (card: $85).
 *   saved_search_new_counts  the "N new" count agrees with the alert and with Browse.
 *
 *   node src/test/pglite/q435SavedSearchTakeHome.pglite.mjs
 *   NEW_MIGRATION=skip node src/test/pglite/q435SavedSearchTakeHome.pglite.mjs   # RED: the previous definitions
 *
 * pglite is not a dependency (CLAUDE.md): loaded from ~/.lh-pglite (PGLITE_DIR).
 */
import { readFileSync, readdirSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG_DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const NEW_FILE = "20261204070812_saved_search_jobs_match_take_home.sql";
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

const POSTER = "77777777-0000-0000-0000-000000000000";
const HELPR = "77777777-0000-0000-0000-000000000001";
const S_MIN90 = "77777777-0000-0000-0000-0000000000b1";
const S_MAX90 = "77777777-0000-0000-0000-0000000000b2";
const J95 = "77777777-0000-0000-0000-0000000000a1";
const J110 = "77777777-0000-0000-0000-0000000000a2";

const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth;
CREATE TABLE auth.who (uid uuid);
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT uid FROM auth.who LIMIT 1 $$;
CREATE TABLE public.jobs (id uuid PRIMARY KEY, created_at timestamptz NOT NULL DEFAULT now(), status text DEFAULT 'open',
  payment_status text DEFAULT 'escrow', parent_job_id uuid, offered_to_helper_id uuid, direct_offer_status text, is_seed boolean DEFAULT false,
  customer_id uuid, title text DEFAULT 'Mow my lawn', description text, category text DEFAULT 'yard', parish text DEFAULT 'Vermilion',
  budget numeric(10,2), location text DEFAULT 'Abbeville, LA', latitude numeric, longitude numeric, urgent_fee numeric,
  is_group_job boolean DEFAULT false, helpers_needed integer DEFAULT 1, helper_fee_flat_cents integer, helper_fee_percent numeric);
CREATE VIEW public.open_jobs_browse AS SELECT * FROM public.jobs WHERE status = 'open';
CREATE TABLE public.profiles (user_id uuid PRIMARY KEY, email_verified boolean DEFAULT true, ban_status text, parish text DEFAULT 'Vermilion',
  latitude numeric, longitude numeric);
CREATE TABLE public.notification_preferences (user_id uuid PRIMARY KEY, job_matches boolean, saved_searches_paused boolean);
CREATE TABLE public.saved_searches (id uuid PRIMARY KEY, user_id uuid, name text DEFAULT 'Yard work', section text DEFAULT 'jobs',
  notify_enabled boolean DEFAULT true, query text, category text, parish text, min_budget numeric, max_budget numeric, location_keyword text,
  radius_miles numeric, last_notified_at timestamptz, last_seen_at timestamptz, created_at timestamptz NOT NULL DEFAULT now() - interval '1 day',
  free_only boolean DEFAULT false, porch_only boolean DEFAULT false, drops_only boolean DEFAULT false, conditions integer[] DEFAULT '{}',
  origin_lat numeric, origin_lng numeric);
CREATE TABLE public.saved_search_alert_queue (user_id uuid, job_id uuid, notify_at timestamptz, search_name text, matched_search_ids uuid[],
  PRIMARY KEY (user_id, job_id));
CREATE TABLE public.user_blocks (blocker_id uuid, blocked_id uuid);
CREATE TABLE public.declutter_items (id uuid, status text, live_at timestamptz, seller_id uuid, is_seed boolean, category text,
  current_price_cents integer, title text, description text, porch_ok boolean, sale_mode text, drops_stopped boolean, drop_pct numeric,
  condition_stars integer, area_lat double precision, area_lng double precision);
CREATE FUNCTION public.declutter_dropped_into_budget(p_since timestamptz, p_max_budget numeric) RETURNS SETOF uuid LANGUAGE sql STABLE AS $$ SELECT NULL::uuid WHERE false $$;
CREATE FUNCTION public.feature_enabled_for(f text) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT true $$;
CREATE FUNCTION public.declutter_seller_hidden(u uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT false $$;
CREATE FUNCTION public.seed_hidden_in_discovery() RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT true $$;
CREATE FUNCTION public.declutter_search_matches(q text, t text, d text, c text) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT true $$;
CREATE FUNCTION public.seed_jobs_hidden_publicly() RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT true $$;
CREATE FUNCTION public.early_access_visible_at(p uuid, t timestamptz) RETURNS timestamptz LANGUAGE sql STABLE AS $$ SELECT t $$;
CREATE FUNCTION public.saved_search_category_matches(s text, c text) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT s IS NULL OR s = c $$;
CREATE FUNCTION public.miles_between(a numeric, b numeric, c numeric, d numeric) RETURNS numeric LANGUAGE sql STABLE AS $$ SELECT 0::numeric $$;
`);
for (const fn of ["notify_saved_searches_on_new_job", "saved_search_new_counts"]) {
  await db.exec(definitionBefore(fn, NEW_FILE));
}
await db.exec(`CREATE TRIGGER t_saved AFTER INSERT ON public.jobs FOR EACH ROW EXECUTE FUNCTION public.notify_saved_searches_on_new_job();`);
const q = async (s, p = []) => (await db.query(s, p)).rows;

if (!RED) {
  const sql = readFileSync(MIG_DIR + NEW_FILE, "utf8");
  for (let i = 0; i < 3; i++) await db.exec(sql);
  check("migration applies 3x", true);
}

// The whole-dollar take-home, case by case against computeNet (the same cases q4-35.test.tsx pins on the client side).
// [budget, urgent_fee, is_group_job, helpers_needed, flat_cents, percent, expected]
const CASES = [
  [95, null, false, 1, 0, 10, 85], // 10% stamp: $85.50 -> $85
  [95, null, false, 1, null, null, 83], // legacy job at the 12% standard rate: $83.60 -> $83
  [95, null, false, 1, 70, 10, 84], // 10% + 70c: $84.80 -> $84
  [200, null, true, 3, null, null, 58], // crew of 3, legacy: $58.67 -> $58
  [200, null, false, 3, null, null, 176], // helpers_needed without is_group_job pays one Helpr
  [100, 10, false, 1, 70, 10, 98], // urgent bonus inside the flat fee: 100 - 11.70 + 10 = $98.30 -> $98
  [95, null, false, 1, 0, 0, 95], // poster-fee job: the Helpr keeps it all
  [95, null, false, 1, 0, null, 95], // poster-fee job read without the percent
  [0.5, null, false, 1, 70, 10, 0], // the fee never exceeds the share
];
for (const [b, u, g, h, f, p, want] of CASES) {
  let got;
  try {
    got = (await q(`SELECT public.job_take_home_whole_dollars($1, $2, $3, $4, $5, $6) AS v`, [b, u, g, h, f, p]))[0].v;
  } catch (e) {
    got = `error: ${e.message}`;
  }
  check(`take-home of $${b} (urgent ${u}, crew ${g}/${h}, stamp ${f}c/${p}%) is $${want}`, got === want, `got ${got}`);
}

await q(`INSERT INTO public.profiles (user_id) VALUES ($1), ($2)`, [POSTER, HELPR]);
await q(`INSERT INTO public.saved_searches (id, user_id, min_budget) VALUES ($1, $2, 90)`, [S_MIN90, HELPR]);
await q(`INSERT INTO public.saved_searches (id, user_id, max_budget) VALUES ($1, $2, 90)`, [S_MAX90, HELPR]);
// $95 at a 10% stamp: the card shows $85. $110 at a 10% stamp: $99.
await q(`INSERT INTO public.jobs (id, customer_id, budget, helper_fee_flat_cents, helper_fee_percent) VALUES ($1, $3, 95, 0, 10), ($2, $3, 110, 0, 10)`, [J95, J110, POSTER]);

const queued = await q(`SELECT job_id, matched_search_ids FROM public.saved_search_alert_queue WHERE user_id = $1`, [HELPR]);
const ids = (job) => (queued.find((r) => r.job_id === job)?.matched_search_ids ?? []).slice().sort();
check("JOB-016: a $90-and-up search does not alert on a $95 job whose card shows $85", !ids(J95).includes(S_MIN90), JSON.stringify(queued));
check("JOB-016: an up-to-$90 search alerts on that $95 job (card $85)", ids(J95).includes(S_MAX90), JSON.stringify(queued));
check("JOB-016: a $90-and-up search alerts on a $110 job whose card shows $99", ids(J110).includes(S_MIN90) && !ids(J110).includes(S_MAX90), JSON.stringify(queued));

await q(`INSERT INTO auth.who VALUES ($1)`, [HELPR]);
const counts = Object.fromEntries((await q(`SELECT search_id, new_count FROM public.saved_search_new_counts()`)).map((r) => [r.search_id, r.new_count]));
check("JOB-016: the $90-and-up count is 1 (the $110 job), not 2", counts[S_MIN90] === 1, JSON.stringify(counts));
check("JOB-016: the up-to-$90 count is 1 (the $95 job), not 0", counts[S_MAX90] === 1, JSON.stringify(counts));

const g = (await q(`SELECT has_function_privilege('authenticated','public.job_take_home_whole_dollars(numeric,numeric,boolean,integer,numeric,numeric)','EXECUTE') helper_auth,
                           has_function_privilege('authenticated','public.saved_search_new_counts()','EXECUTE') counts_auth,
                           has_function_privilege('anon','public.saved_search_new_counts()','EXECUTE') counts_anon`).catch(() => [{}]))[0];
check("grants: the helper is server-only; the counts stay members-only", g.helper_auth === false && g.counts_auth === true && g.counts_anon === false, JSON.stringify(g));

console.log(failures ? `\n${failures} FAILED` : "\nALL PASS");
process.exit(failures ? 1 : 0);
