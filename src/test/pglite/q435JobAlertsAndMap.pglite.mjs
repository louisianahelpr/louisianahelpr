#!/usr/bin/env node
/**
 * Fix queue 12-03 Q4-35: 20261204004751_job_alerts_take_home_and_map_description.sql, run VERBATIM 3x over the
 * definitions it replaces (taken from the migrations before it), with the helpers they call stubbed.
 *
 *   JOB-011  sweep_daily_job_digest links '/jobs?tab=browse' (was '/home') and says only the count (JOB-010).
 *   JOB-010  deliver_saved_search_alert names no price (was '($80.00)').
 *   FTU-0210 and quotes the search name only when it has no quotes and does not end in " in Jobs".
 *   JOB-007  get_open_jobs_for_map returns the description; a signed-out caller reads it masked.
 *
 *   node src/test/pglite/q435JobAlertsAndMap.pglite.mjs
 *   NEW_MIGRATION=skip node src/test/pglite/q435JobAlertsAndMap.pglite.mjs   # RED: the previous definitions
 *
 * pglite is not a dependency (CLAUDE.md): loaded from ~/.lh-pglite (PGLITE_DIR).
 */
import { readFileSync, readdirSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG_DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const NEW_FILE = "20261204004751_job_alerts_take_home_and_map_description.sql";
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

const POSTER = "66666666-0000-0000-0000-000000000000";
const HELPR = "66666666-0000-0000-0000-000000000001";
const JOB = "66666666-0000-0000-0000-0000000000a1";
const S1 = "66666666-0000-0000-0000-0000000000b1";
const S2 = "66666666-0000-0000-0000-0000000000b2";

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
CREATE TABLE public.profiles (user_id uuid PRIMARY KEY, email_verified boolean DEFAULT true, ban_status text, parish text DEFAULT 'Vermilion', is_seed boolean DEFAULT false);
CREATE TABLE public.notification_preferences (user_id uuid PRIMARY KEY, job_matches boolean, saved_searches_paused boolean);
CREATE TABLE public.notifications (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, title text, message text, type text, link text, job_id uuid,
  read boolean DEFAULT false, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE public.saved_searches (id uuid PRIMARY KEY, user_id uuid, notify_enabled boolean DEFAULT true, section text DEFAULT 'jobs',
  last_notified_at timestamptz, notify_email boolean DEFAULT false, last_emailed_at timestamptz);
CREATE TABLE public.applications (helper_id uuid);
CREATE TABLE public.user_blocks (blocker_id uuid, blocked_id uuid);
CREATE TABLE public.ban_settlement_queue (user_id uuid, review_state text);
CREATE TABLE public.parish_match_alert_queue (user_id uuid, job_id uuid);
CREATE TABLE public.job_match_queue (user_id uuid, job_id uuid, status text, drop_reason text);
CREATE TABLE public.louisiana_zip_parishes (zip_code text, parish text, latitude numeric, longitude numeric);
CREATE TABLE public.cron_defects (fn text, ref text, err text);
CREATE FUNCTION public.log_cron_defect(a text, b text, c text, d jsonb) RETURNS void LANGUAGE sql AS $$ INSERT INTO public.cron_defects VALUES (a, b, c) $$;
CREATE FUNCTION public.seed_jobs_hidden_publicly() RETURNS boolean LANGUAGE sql AS $$ SELECT true $$;
CREATE FUNCTION public.seed_hidden_in_discovery() RETURNS boolean LANGUAGE sql AS $$ SELECT true $$;
CREATE FUNCTION public.get_user_credential_tier(p uuid) RETURNS integer LANGUAGE sql STABLE AS $$ SELECT 0 $$;
CREATE FUNCTION public.early_access_cutoff() RETURNS timestamptz LANGUAGE sql STABLE AS $$ SELECT now() $$;
CREATE FUNCTION public.early_access_visible_at(p uuid, t timestamptz) RETURNS timestamptz LANGUAGE sql STABLE AS $$ SELECT t $$;
CREATE FUNCTION public.job_announceable_to(j public.jobs, p uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT j.customer_id <> p $$;
CREATE FUNCTION public.crew_spots_open(j uuid) RETURNS integer LANGUAGE sql STABLE AS $$ SELECT 0 $$;
CREATE FUNCTION public.job_offer_cutoff(d date, t time) RETURNS timestamptz LANGUAGE sql STABLE AS $$ SELECT d::timestamptz + interval '1 day' $$;
CREATE FUNCTION public.mask_job_location(l text) RETURNS text LANGUAGE sql STABLE AS $$ SELECT l $$;
CREATE FUNCTION public.mask_guest_contact(t text) RETURNS text LANGUAGE sql STABLE AS $$ SELECT regexp_replace(t, '\\d{3}-\\d{3}-\\d{4}', '[hidden]', 'g') $$;
`);
for (const fn of ["get_open_jobs_for_map", "sweep_daily_job_digest", "deliver_saved_search_alert"]) {
  await db.exec(definitionBefore(fn, NEW_FILE));
}
const q = async (s, p = []) => (await db.query(s, p)).rows;

if (!RED) {
  const sql = readFileSync(MIG_DIR + NEW_FILE, "utf8");
  for (let i = 0; i < 3; i++) await db.exec(sql);
  check("migration applies 3x", true);
}

await q(`INSERT INTO public.profiles (user_id) VALUES ($1), ($2)`, [POSTER, HELPR]);
await q(`INSERT INTO public.applications VALUES ($1)`, [HELPR]);
await q(`INSERT INTO public.jobs (id, customer_id, title, description) VALUES ($1, $2, 'Mow my lawn', 'Front yard. Call 337-555-1212 when here')`, [JOB, POSTER]);

// JOB-011 / JOB-010: the daily parish list.
await q(`SELECT public.sweep_daily_job_digest()`);
const digest = await q(`SELECT message, link FROM public.notifications WHERE user_id = $1 AND title LIKE 'New jobs in%'`, [HELPR]);
check("JOB-011: the daily list opens Jobs > Browse", digest.length === 1 && digest[0].link === "/jobs?tab=browse", JSON.stringify(digest));
check("JOB-010: the daily list says only the count, no price", digest.length === 1 && digest[0].message === "1 new job posted in the last 24 hours.", JSON.stringify(digest));

// JOB-010 / FTU-0210: the saved-search alert.
await q(`INSERT INTO public.saved_searches (id, user_id) VALUES ($1, $3), ($2, $3)`, [S1, S2, HELPR]);
await q(`SELECT public.deliver_saved_search_alert($1, $2, $3, ARRAY[$4]::uuid[])`, [HELPR, JOB, "“lawn” in Jobs", S1]);
await q(`SELECT public.deliver_saved_search_alert($1, $2, $3, ARRAY[$4]::uuid[])`, [HELPR, JOB, "Yard work", S2]);
const alerts = (await q(`SELECT message FROM public.notifications WHERE user_id = $1 AND title = 'New job matches your saved search' ORDER BY created_at, message`, [HELPR])).map((r) => r.message);
check("FTU-0210 / JOB-010: a default name is written as it is, and no price", alerts.includes("A new job matches “lawn” in Jobs: Mow my lawn"), JSON.stringify(alerts));
check("FTU-0210: a plain name is quoted once", alerts.includes('A new job matches "Yard work": Mow my lawn'), JSON.stringify(alerts));
check("JOB-010: no alert prints a dollar amount", alerts.length === 2 && alerts.every((m) => !m.includes("$")), JSON.stringify(alerts));

// JOB-007: the map row carries the description, masked for a guest.
await q(`INSERT INTO auth.who VALUES ($1)`, [HELPR]);
const member = await q(`SELECT * FROM public.get_open_jobs_for_map()`);
check("JOB-007: a signed-in caller reads the description", member.length === 1 && member[0].description === "Front yard. Call 337-555-1212 when here", JSON.stringify(member[0] ?? null));
await q(`DELETE FROM auth.who`);
const guest = await q(`SELECT * FROM public.get_open_jobs_for_map()`);
check("JOB-007: a guest reads it masked", guest.length === 1 && guest[0].description === "Front yard. Call [hidden] when here", JSON.stringify(guest[0] ?? null));
const g = (await q(`SELECT has_function_privilege('anon','public.get_open_jobs_for_map()','EXECUTE') map_anon,
                           has_function_privilege('anon','public.deliver_saved_search_alert(uuid,uuid,text,uuid[])','EXECUTE') alert_anon,
                           has_function_privilege('authenticated','public.sweep_daily_job_digest()','EXECUTE') digest_auth`))[0];
check("grants: the map stays readable by guests; the alert and the sweep stay server-only", g.map_anon && !g.alert_anon && !g.digest_auth, JSON.stringify(g));

console.log(failures ? `\n${failures} FAILED` : "\nALL PASS");
process.exit(failures ? 1 : 0);
