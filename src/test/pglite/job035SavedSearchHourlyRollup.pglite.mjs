#!/usr/bin/env node
/**
 * PGlite proof for 20261222070101_saved_search_hourly_rollup.sql (JOB-035, Jobs audit): jobs that match a saved search
 * inside the hour after its last alert wait in the queue and go out as ONE notice when the hour ends. The REAL trigger,
 * deliver and sweep run here, over the job027 fixture schema.
 *
 *   node src/test/pglite/job035SavedSearchHourlyRollup.pglite.mjs
 *   NEW_MIGRATION=skip node src/test/pglite/job035SavedSearchHourlyRollup.pglite.mjs   # RED: the matches are dropped
 */
import { readFileSync, readdirSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG_DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const NEW_FILE = "20261222070101_saved_search_hourly_rollup.sql";
const RED = process.env.NEW_MIGRATION === "skip";
if (RED) console.log("NEW_MIGRATION=skip: running the PREVIOUS definition (expect FAILs)");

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

const POSTER = "66666666-0000-0000-0000-000000000000";
const HELPR = "66666666-0000-0000-0000-000000000001";
const OTHER = "66666666-0000-0000-0000-000000000003";
const BLOCKER = "66666666-0000-0000-0000-000000000009";
const S1 = "66666666-0000-0000-0000-0000000000b1";
const S2 = "66666666-0000-0000-0000-0000000000b2";
const S3 = "66666666-0000-0000-0000-0000000000b3";

const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth; CREATE SCHEMA net; CREATE SCHEMA vault;
CREATE TABLE auth.who (uid uuid);
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT uid FROM auth.who LIMIT 1 $$;
CREATE TABLE net.calls (body jsonb);
CREATE FUNCTION net.http_post(url text, headers jsonb, body jsonb) RETURNS bigint LANGUAGE sql AS $$ INSERT INTO net.calls VALUES (body); SELECT 1::bigint $$;
CREATE TABLE vault.decrypted_secrets (name text, decrypted_secret text);
INSERT INTO vault.decrypted_secrets VALUES ('supabase_url','http://x'),('service_role_key','k');
CREATE TABLE public.jobs (id uuid PRIMARY KEY, created_at timestamptz NOT NULL DEFAULT now() - interval '1 hour', status text DEFAULT 'open',
  payment_status text DEFAULT 'escrow', parent_job_id uuid, offered_to_helper_id uuid, direct_offer_status text, is_seed boolean DEFAULT false,
  customer_id uuid, title text, description text, category text DEFAULT 'cleaning', parish text DEFAULT 'Vermilion', budget numeric(10,2) DEFAULT 80,
  is_urgent boolean DEFAULT false, credential_tier integer DEFAULT 0, latitude numeric DEFAULT 29.9, longitude numeric DEFAULT -92.1, zip_code text,
  location text DEFAULT 'Abbeville, LA', date_needed date DEFAULT (current_date + 3), start_time time, urgent_fee numeric, is_group_job boolean DEFAULT false,
  helpers_needed integer DEFAULT 1, boost_expires_at timestamptz, boosted_at timestamptz, expires_at timestamptz, helper_fee_flat_cents integer,
  helper_fee_percent numeric, date_window_end date);
CREATE TABLE public.profiles (user_id uuid PRIMARY KEY, email_verified boolean DEFAULT true, ban_status text, parish text DEFAULT 'Vermilion', latitude numeric, longitude numeric, is_seed boolean DEFAULT false);
CREATE TABLE public.notification_preferences (user_id uuid PRIMARY KEY, job_matches boolean, saved_searches_paused boolean);
CREATE TABLE public.notifications (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, title text, message text, type text, link text, job_id uuid,
  read boolean DEFAULT false, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE public.saved_searches (id uuid PRIMARY KEY, user_id uuid, notify_enabled boolean DEFAULT true, section text DEFAULT 'jobs',
  last_notified_at timestamptz, name text, created_at timestamptz DEFAULT now(), category text, parish text, min_budget numeric, max_budget numeric,
  query text, location_keyword text, radius_miles numeric, origin_lat numeric, origin_lng numeric, notify_email boolean DEFAULT false, last_emailed_at timestamptz);
CREATE TABLE public.applications (helper_id uuid);
CREATE TABLE public.user_blocks (blocker_id uuid, blocked_id uuid);
CREATE TABLE public.ban_settlement_queue (user_id uuid, review_state text);
CREATE TABLE public.parish_match_alert_queue (id uuid DEFAULT gen_random_uuid(), user_id uuid, job_id uuid, attempts int DEFAULT 0, retry_after timestamptz);
CREATE TABLE public.saved_search_item_queue (item_id uuid, attempts int DEFAULT 0, retry_after timestamptz, queued_at timestamptz);
CREATE TABLE public.declutter_items (id uuid, is_seed boolean);
CREATE TABLE public.error_logs (severity text, message text, tags jsonb);
CREATE TABLE public.saved_search_alert_queue (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL, job_id uuid NOT NULL, notify_at timestamptz NOT NULL,
  search_name text, matched_search_ids uuid[] NOT NULL DEFAULT '{}', created_at timestamptz DEFAULT now(), UNIQUE (user_id, job_id));
CREATE FUNCTION public.saved_search_category_matches(a text, b text) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT a IS NULL OR a = b $$;
CREATE FUNCTION public.job_take_home_whole_dollars(a numeric, b numeric, c boolean, d integer, e integer, f numeric) RETURNS numeric LANGUAGE sql STABLE AS $$ SELECT a $$;
CREATE FUNCTION public.job_category_label(a text) RETURNS text LANGUAGE sql STABLE AS $$ SELECT a $$;
CREATE FUNCTION public.saved_search_job_within(a numeric, b numeric, c numeric, d text, e numeric, f numeric, g text, h text) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT true $$;
CREATE TABLE public.job_match_queue (user_id uuid, job_id uuid, status text, drop_reason text);
CREATE TABLE public.louisiana_zip_parishes (zip_code text, parish text, latitude numeric, longitude numeric);
CREATE TABLE public.cron_defects (fn text, ref text, err text);
CREATE FUNCTION public.log_cron_defect(a text, b text, c text, d jsonb) RETURNS void LANGUAGE sql AS $$ INSERT INTO public.cron_defects VALUES (a, b, c) $$;
CREATE FUNCTION public.seed_jobs_hidden_publicly() RETURNS boolean LANGUAGE sql AS $$ SELECT true $$;
CREATE FUNCTION public.seed_hidden_in_discovery() RETURNS boolean LANGUAGE sql AS $$ SELECT true $$;
CREATE FUNCTION public.get_user_credential_tier(p uuid) RETURNS integer LANGUAGE sql STABLE AS $$ SELECT 0 $$;
CREATE FUNCTION public.early_access_cutoff() RETURNS timestamptz LANGUAGE sql STABLE AS $$ SELECT now() $$;
CREATE FUNCTION public.early_access_visible_at(p uuid, t timestamptz) RETURNS timestamptz LANGUAGE sql STABLE AS $$ SELECT t $$;
CREATE FUNCTION public.crew_spots_open(j uuid) RETURNS integer LANGUAGE sql STABLE AS $$ SELECT 0 $$;
CREATE FUNCTION public.mask_job_location(l text) RETURNS text LANGUAGE sql STABLE AS $$ SELECT l $$;
CREATE FUNCTION public.mask_guest_contact(t text) RETURNS text LANGUAGE sql STABLE AS $$ SELECT regexp_replace(t, '\\d{3}-\\d{3}-\\d{4}', '[hidden]', 'g') $$;
`);
await db.exec(definitionBefore("job_offer_cutoff", "20261005184941"));
await db.exec(definitionBefore("job_announceable_to", "20261104084502"));
for (const fn of ["notify_saved_searches_on_new_job", "deliver_saved_search_alert", "sweep_saved_search_alert_queue"]) {
  await db.exec(definitionBefore(fn, NEW_FILE));
}
const q = async (s, p = []) => (await db.query(s, p)).rows;
if (!RED) {
  const sql = readFileSync(MIG_DIR + NEW_FILE, "utf8");
  for (let i = 0; i < 3; i++) await db.exec(sql);
  check("migration applies 3x", true);
}
await db.exec(`CREATE TRIGGER t AFTER INSERT ON public.jobs FOR EACH ROW EXECUTE FUNCTION public.notify_saved_searches_on_new_job();`);
await q(`INSERT INTO public.profiles (user_id) VALUES ($1), ($2), ($3), ($4)`, [POSTER, HELPR, OTHER, BLOCKER]);
await q(`INSERT INTO public.user_blocks VALUES ($1, $2)`, [BLOCKER, HELPR]);
await q(`INSERT INTO public.saved_searches (id, user_id, name, category, notify_email) VALUES
  ($1, $3, '"Yard work" in Jobs', 'yard', true), ($2, $4, 'Moves', 'moving', false)`, [S1, S2, HELPR, OTHER]);

let n = 0;
const post = async (title, category = "yard", poster = POSTER) => {
  const id = `66666666-0000-0000-0001-${String(++n).padStart(12, "0")}`;
  await q(`INSERT INTO public.jobs (id, customer_id, title, category, date_needed) VALUES ($1, $2, $3, $4, current_date + 7)`, [id, poster, title, category]);
  return id;
};
const sweep = async () => (await q(`SELECT public.sweep_saved_search_alert_queue() AS n`))[0].n;
const notices = async (u = HELPR) => q(`SELECT title, message, link FROM public.notifications WHERE user_id = $1 ORDER BY ctid`, [u]);
const queued = async (u = HELPR) => (await q(`SELECT count(*)::int n FROM public.saved_search_alert_queue WHERE user_id = $1`, [u]))[0].n;
const hourEnds = () => q(`UPDATE public.saved_searches SET last_notified_at = now() - interval '61 minutes' WHERE last_notified_at IS NOT NULL`);

const first = await post("Mow my lawn");
await sweep();
let got = await notices();
check("one job alone keeps its own notice and link", got.length === 1 && got[0].message === 'A new job matches "Yard work" in Jobs: Mow my lawn' && got[0].link === `/home?job=${first}`, JSON.stringify(got));

for (const t of ["Trim hedges", "Rake leaves", "Pull weeds", "Edge the walk"]) await post(t);
const gone = await post("Hired meanwhile");
await post("From a blocker", "yard", BLOCKER);
await post("Move a sofa", "moving");
await sweep();
await sweep();
check("inside the hour nothing more is sent", (await notices()).length === 1);
check("the matches wait in the queue", (await queued()) === 6, `queued=${await queued()}`);
check("another member's search is not held by this one", (await notices(OTHER)).length === 1);

await q(`UPDATE public.jobs SET status = 'accepted' WHERE id = $1`, [gone]);
await hourEnds();
await sweep();
got = await notices();
check("when the hour ends one notice says how many", got.length === 2 && got[1].message === '4 new jobs match "Yard work" in Jobs' && got[1].title === "New jobs match your saved search", JSON.stringify(got));
check("it opens Browse", got[1]?.link === "/jobs?tab=browse", got[1]?.link);
const mails = (await q(`SELECT count(*)::int n FROM net.calls WHERE body->>'user_id' = $1`, [HELPR]))[0].n;
check("email stays at most once a day", mails === 1, `mails=${mails}`);
await hourEnds();
await sweep();
check("the job hired meanwhile and the blocked poster's are never announced", (await notices()).length === 2 && (await queued()) === 0, `queued=${await queued()}`);

// Two searches, one throttled: the job the free search matched is not held, and goes out on its own.
await q(`UPDATE public.saved_searches SET last_notified_at = now() WHERE id = $1`, [S1]);
await q(`INSERT INTO public.saved_searches (id, user_id, name, category, query) VALUES ($1, $2, 'Hedges', 'yard', 'hedge')`, [S3, HELPR]);
await post("Shape the hedge");
await sweep();
check("a job a second, free search matched is sent at once", (await notices()).length === 3, JSON.stringify((await notices()).slice(2)));
await post("Bag leaves");
await post("Low hedge");
// Ids are random, so pin the unlucky order: the job both searches matched has the LAST id, and must still go first.
await q(`UPDATE public.saved_search_alert_queue q SET id = (CASE j.title WHEN 'Low hedge' THEN 'ffffffff' ELSE '00000000' END || substr(q.id::text, 9))::uuid FROM public.jobs j WHERE j.id = q.job_id`);
await hourEnds();
await sweep();
got = await notices();
check("jobs from differently named searches say your saved searches", got.length === 4 && got[3].message === "2 new jobs match your saved searches" && got[3].title === "New jobs match your saved searches", JSON.stringify(got.slice(3)));
const errs = await q(`SELECT message FROM public.error_logs`);
check("no send failed", errs.length === 0, JSON.stringify(errs));
if (!RED) {
  const g = (await q(`SELECT has_function_privilege('anon','public.saved_search_alert_on_hold(uuid,uuid[])','EXECUTE') a, has_function_privilege('authenticated','public.saved_search_alert_on_hold(uuid,uuid[])','EXECUTE') b`))[0];
  check("the hold check stays server-only", !g.a && !g.b, JSON.stringify(g));
}

console.log(failures ? `\n${failures} FAILED` : "\nALL PASS");
process.exit(failures ? 1 : 0);
