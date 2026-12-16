#!/usr/bin/env node
/**
 * PGlite proof for 20261216235044_saved_search_alert_uses_shared_gate.sql (JOB-027, Jobs deep audit 12-03):
 * deliver_saved_search_alert gates on the shared job_announceable_to, so a job whose start passed while its alert was
 * queued sends nothing (the hand-written chain had no cutoff); an open future job still alerts; a block still stops it.
 * The REAL job_announceable_to (20261104084501) and job_offer_cutoff (20261005184940) run here.
 *
 *   node src/test/pglite/job027SavedSearchAlertClosedListing.pglite.mjs
 *   NEW_MIGRATION=skip node src/test/pglite/job027SavedSearchAlertClosedListing.pglite.mjs   # RED: 20261204004751
 */
import { readFileSync, readdirSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG_DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const NEW_FILE = "20261216235044_saved_search_alert_uses_shared_gate.sql";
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
const PAST = "66666666-0000-0000-0000-0000000000a1";
const FUTURE = "66666666-0000-0000-0000-0000000000a2";
const BLOCKED = "66666666-0000-0000-0000-0000000000a3";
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
CREATE FUNCTION public.crew_spots_open(j uuid) RETURNS integer LANGUAGE sql STABLE AS $$ SELECT 0 $$;
CREATE FUNCTION public.mask_job_location(l text) RETURNS text LANGUAGE sql STABLE AS $$ SELECT l $$;
CREATE FUNCTION public.mask_guest_contact(t text) RETURNS text LANGUAGE sql STABLE AS $$ SELECT regexp_replace(t, '\\d{3}-\\d{3}-\\d{4}', '[hidden]', 'g') $$;
`);
await db.exec(definitionBefore("job_offer_cutoff", "20261005184941"));
await db.exec(definitionBefore("job_announceable_to", "20261104084502"));
await db.exec(definitionBefore("deliver_saved_search_alert", NEW_FILE));
const q = async (s, p = []) => (await db.query(s, p)).rows;
if (!RED) {
  const sql = readFileSync(MIG_DIR + NEW_FILE, "utf8");
  for (let i = 0; i < 3; i++) await db.exec(sql);
  check("migration applies 3x", true);
}

await q(`INSERT INTO public.profiles (user_id) VALUES ($1), ($2), ($3)`, [POSTER, HELPR, BLOCKER]);
await q(`INSERT INTO public.jobs (id, customer_id, title, date_needed) VALUES
  ($1, $4, 'Started yesterday', current_date - 1), ($2, $4, 'Next week', current_date + 7), ($3, $5, 'From a blocker', current_date + 7)`,
  [PAST, FUTURE, BLOCKED, POSTER, BLOCKER]);
await q(`INSERT INTO public.user_blocks VALUES ($1, $2)`, [BLOCKER, HELPR]);
await q(`INSERT INTO public.saved_searches (id, user_id) VALUES ($1, $4), ($2, $4), ($3, $4)`, [S1, S2, S3, HELPR]);
const send = async (job, s) => (await q(`SELECT public.deliver_saved_search_alert($1, $2, 'Yard work', ARRAY[$3]::uuid[]) AS ok`, [HELPR, job, s]))[0].ok;
check("a job whose start passed while queued sends no saved-search alert", (await send(PAST, S1)) === false);
check("an open future job still alerts", (await send(FUTURE, S2)) === true);
check("a block either way still stops the alert", (await send(BLOCKED, S3)) === false);
const n = (await q(`SELECT count(*)::int n FROM public.notifications WHERE user_id = $1`, [HELPR]))[0].n;
check("exactly one notice was written", n === 1, `n=${n}`);
const g = (await q(`SELECT has_function_privilege('anon','public.deliver_saved_search_alert(uuid,uuid,text,uuid[])','EXECUTE') a,
  has_function_privilege('authenticated','public.deliver_saved_search_alert(uuid,uuid,text,uuid[])','EXECUTE') b`))[0];
check("the alert stays server-only", !g.a && !g.b, JSON.stringify(g));

console.log(failures ? `\n${failures} FAILED` : "\nALL PASS");
process.exit(failures ? 1 : 0);
