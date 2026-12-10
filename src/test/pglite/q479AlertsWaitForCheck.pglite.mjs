#!/usr/bin/env node
/**
 * PGlite proof for 20261210230500_declutter_alerts_wait_for_photo_check.sql (fix queue 12-03 Q4-79, DEC-307):
 * saved-search and Wanted alerts wait for the listing's photo check.
 *
 *   node src/test/pglite/q479AlertsWaitForCheck.pglite.mjs                     # applied 3x: ALL PASS
 *   NEW_MIGRATION=skip node src/test/pglite/q479AlertsWaitForCheck.pglite.mjs  # RED: alerts go out before the check
 *
 * Saved search: the schema and stubs are the Q1-17 proof's (q117SavedSearchAlertFree.pglite.mjs: the bell and the
 * email are recorded, the match helpers answer yes), plus declutter_items.admin_approved_at and
 * declutter_item_private (ai_checked_at, ai_flag_reason).
 * Wanted: the FTU-1305 proof's stubs (wantedNoticesSayWantedPost.pglite.mjs); declutter_wanted_match_item records
 * which listing it matched.
 */
import os from "node:os";
import { readFileSync } from "node:fs";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG_DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const BEFORE = ["20261031023451_saved_search_keeps_its_origin.sql", "20261031091529_declutter_saved_search_held_matches.sql",
  "20261031220326_saved_search_price_drop_alerts.sql", "20261031222115_saved_search_keeps_declutter_filters.sql",
  "20261031224850_saved_search_price_drop_counts.sql", "20261102025235_declutter_saved_search_alerts_wanted_matches.sql",
  "20261204085617_declutter_saved_search_buyer_price_trades_ways.sql", "20261206150101_declutter_saved_search_alert_free_word.sql"];
const THIS = "20261210230500_declutter_alerts_wait_for_photo_check.sql";
const skip = process.env.NEW_MIGRATION === "skip";
if (skip) console.log("NEW_MIGRATION=skip: the OLD functions (expect FAILs)");
const MIGRATION = readFileSync(MIG_DIR + THIS, "utf8");

let failures = 0;
const check = (ok, name) => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}`); if (!ok) failures++; };
const U = (n) => `77777777-0000-0000-0000-${String(n).padStart(12, "0")}`;
const SELLER = U(1), ANN = U(2);

/** One function's CREATE, verbatim, from a migration file (its $function$ body). */
function cutFn(file, name) {
  const s = readFileSync(MIG_DIR + file, "utf8");
  const at = s.lastIndexOf(`CREATE OR REPLACE FUNCTION public.${name}(`);
  const end = s.indexOf("$function$;", s.indexOf("AS $function$", at) + 13) + "$function$;".length;
  return s.slice(at, end);
}

// ---------- Saved search ----------
const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA net; CREATE SCHEMA vault; CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT NULLIF(current_setting('test.uid', true), '')::uuid $$;
CREATE FUNCTION public.feature_enabled_for(p_key text) RETURNS boolean LANGUAGE sql AS $$ SELECT true $$;
CREATE FUNCTION public.seed_hidden_in_discovery() RETURNS boolean LANGUAGE sql AS $$ SELECT true $$;
CREATE FUNCTION public.saved_search_category_matches(a text, b text) RETURNS boolean LANGUAGE sql AS $$ SELECT true $$;
CREATE TABLE public.open_jobs_browse (created_at timestamptz, customer_id uuid, category text, parish text, budget numeric,
  title text, description text, location text, latitude numeric, longitude numeric, urgent_fee numeric, is_group_job boolean,
  helpers_needed integer, helper_fee_flat_cents numeric, helper_fee_percent numeric);
-- Stubbed, said so: JOB-016's take-home (20261204070812) is its own proof's; the Jobs branch is restated unchanged.
CREATE FUNCTION public.job_take_home_whole_dollars(p_budget numeric, p_urgent_fee numeric, p_is_group_job boolean, p_helpers_needed integer, p_flat_cents numeric, p_percent numeric)
  RETURNS integer LANGUAGE sql IMMUTABLE AS $$ SELECT floor(p_budget)::integer $$;
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO anon, authenticated, service_role;
CREATE TABLE net.calls (body jsonb);
CREATE FUNCTION net.http_post(url text, headers jsonb, body jsonb) RETURNS bigint LANGUAGE sql AS $$ INSERT INTO net.calls VALUES (body); SELECT 1::bigint $$;
CREATE TABLE vault.decrypted_secrets (name text, decrypted_secret text);
INSERT INTO vault.decrypted_secrets VALUES ('supabase_url','http://x'),('service_role_key','k');
CREATE FUNCTION public.seed_jobs_hidden_publicly() RETURNS boolean LANGUAGE sql AS $$ SELECT true $$;
CREATE FUNCTION public.miles_between(a numeric, b numeric, c numeric, d numeric) RETURNS numeric LANGUAGE sql AS $$ SELECT 1::numeric $$;
CREATE FUNCTION public.feature_enabled_for_user(p_key text, p_user_id uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT true $$;
CREATE FUNCTION public.declutter_seller_hidden(p_seller uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
CREATE FUNCTION public.declutter_search_matches(q text, t text, d text, c text) RETURNS boolean LANGUAGE sql AS $$ SELECT true $$;
CREATE FUNCTION public.declutter_buyer_fee_cents(p_items_cents integer) RETURNS integer LANGUAGE sql IMMUTABLE
  AS $fn$ SELECT round(greatest(COALESCE(p_items_cents, 0), 0) * 0.05)::integer + 70; $fn$;
CREATE TABLE public.profiles (user_id uuid PRIMARY KEY, email_verified boolean DEFAULT true, ban_status text DEFAULT 'active',
  latitude numeric, longitude numeric, is_seed boolean DEFAULT false, parish text);
CREATE TABLE public.notification_preferences (user_id uuid PRIMARY KEY, job_matches boolean, declutter_wanted boolean, saved_searches_paused boolean DEFAULT false);
CREATE TABLE public.user_blocks (blocker_id uuid, blocked_id uuid);
CREATE TABLE public.bell (user_id uuid, kind text, title text, message text, link text);
CREATE FUNCTION public.declutter_notify(p_user uuid, p_kind text, p_title text, p_message text, p_link text, p_other uuid) RETURNS void
  LANGUAGE sql AS $$ INSERT INTO public.bell VALUES (p_user, p_kind, p_title, p_message, p_link) $$;
CREATE TABLE public.declutter_items (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), seller_id uuid NOT NULL, title text NOT NULL,
  description text NOT NULL DEFAULT '', category text NOT NULL DEFAULT 'kitchen', status text NOT NULL DEFAULT 'draft',
  current_price_cents integer NOT NULL, area_lat numeric NOT NULL DEFAULT 30.0, area_lng numeric NOT NULL DEFAULT -92.0,
  is_seed boolean NOT NULL DEFAULT false, live_at timestamptz DEFAULT now() - interval '1 minute', porch_ok boolean NOT NULL DEFAULT true,
  condition_stars smallint NOT NULL DEFAULT 4, sale_mode text NOT NULL DEFAULT 'fixed', drops_stopped boolean NOT NULL DEFAULT false, drop_pct integer,
  accepts_trades boolean NOT NULL DEFAULT false, handovers text[], admin_approved_at timestamptz);
CREATE TABLE public.declutter_item_private (item_id uuid PRIMARY KEY, ai_checked_at timestamptz, ai_flag_reason text);
CREATE TABLE public.saved_searches (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL, name text NOT NULL,
  section text NOT NULL DEFAULT 'declutter', created_at timestamptz NOT NULL DEFAULT now() - interval '1 hour', notify_enabled boolean NOT NULL DEFAULT true,
  notify_email boolean NOT NULL DEFAULT true, category text, max_budget numeric, min_budget numeric, query text,
  radius_miles numeric, last_notified_at timestamptz, last_emailed_at timestamptz, origin_lat numeric, origin_lng numeric,
  last_seen_at timestamptz, parish text, location_keyword text);
CREATE TABLE public.saved_search_item_queue (item_id uuid PRIMARY KEY REFERENCES public.declutter_items(id) ON DELETE CASCADE,
  queued_at timestamptz NOT NULL DEFAULT now(), attempts integer NOT NULL DEFAULT 0, retry_after timestamptz);
`);
for (const f of BEFORE) await db.exec(readFileSync(MIG_DIR + f, "utf8"));
if (!skip) {
  for (let k = 1; k <= 3; k++) {
    try { await db.exec(MIGRATION); check(true, `the migration applies (run ${k})`); } catch (e) { check(false, `the migration applies (run ${k}): ${e.message}`); }
  }
}
const q = async (s, p = []) => (await db.query(s, p)).rows;
for (const u of [SELLER, ANN]) await q(`INSERT INTO public.profiles (user_id) VALUES ($1)`, [u]);
await q(`INSERT INTO public.saved_searches (user_id, name) VALUES ($1, 'Everything in Declutter')`, [ANN]);

const listing = async (title, { checked = null, flag = null, liveAgo = "1 minute", approvedAgo = null } = {}) => {
  const id = (await q(`INSERT INTO public.declutter_items (seller_id, title, current_price_cents, status, live_at, admin_approved_at)
    VALUES ($1, $2, 2500, 'live', now() - $3::interval, CASE WHEN $4::text IS NULL THEN NULL ELSE now() - $4::interval END) RETURNING id`,
    [SELLER, title, liveAgo, approvedAgo]))[0].id;
  await q(`INSERT INTO public.declutter_item_private (item_id, ai_checked_at, ai_flag_reason)
    VALUES ($1, CASE WHEN $2::boolean THEN now() ELSE NULL END, $3)`, [id, checked !== null, flag]);
  return id;
};
const deliver = async (id) => {
  await q(`UPDATE public.saved_searches SET last_notified_at = NULL, last_emailed_at = NULL`);
  await q(`DELETE FROM public.saved_search_item_queue WHERE item_id = $1`, [id]); // the sweeper deletes the row first
  await q(`SELECT public.deliver_saved_search_item_alerts($1)`, [id]);
};
const bellFor = async (title) => (await q(`SELECT 1 FROM public.bell WHERE message LIKE '%' || $1 || '%'`, [title])).length;
const queued = async (id) => (await q(`SELECT retry_after > now() AS later FROM public.saved_search_item_queue WHERE item_id = $1`, [id]))[0];

// Not checked yet: no alert, waits on the queue; then a clean check -> one alert.
const lamp = await listing("Blue lamp");
await deliver(lamp);
check(await bellFor("Blue lamp") === 0, "[DEC-307] a listing not checked yet sends no saved-search alert");
const held = await queued(lamp);
check(!!held && held.later, `[DEC-307] it stays queued for a later try (${JSON.stringify(held)})`);
await q(`UPDATE public.declutter_item_private SET ai_checked_at = now() WHERE item_id = $1`, [lamp]);
await deliver(lamp);
check(await bellFor("Blue lamp") === 1, "[DEC-307] once the check is clean, exactly one alert goes out");

// Flagged (still live for a moment): never alerted, not queued again.
const knife = await listing("Hunting knife", { checked: true, flag: "weapon" });
await deliver(knife);
check(await bellFor("Hunting knife") === 0, "[DEC-307] a flagged listing sends no alert");
check(!(await queued(knife)), "[DEC-307] a flagged listing is not queued again");

// An admin approved it since it went live: the admin's decision stands.
const ok = await listing("Oak chair", { checked: true, flag: "looked odd", liveAgo: "10 minutes", approvedAgo: "1 minute" });
await deliver(ok);
check(await bellFor("Oak chair") === 1, "[DEC-307] a flagged listing an admin approved since it went live is alerted");

// Unchecked for over 30 minutes and still live: the fail-safe left it up, so it is alerted.
const old = await listing("Old rug", { liveAgo: "45 minutes" });
await deliver(old);
check(await bellFor("Old rug") === 1, "[DEC-307] unchecked after 30 minutes and still live: alerted (no endless wait)");

if (!skip) {
  const acl = (await q(`SELECT has_function_privilege('authenticated', 'public.deliver_saved_search_item_alerts(uuid)', 'EXECUTE') d,
    has_function_privilege('anon', 'public.deliver_saved_search_item_alerts(uuid)', 'EXECUTE') a`))[0];
  check(!acl.d && !acl.a, `grants: deliver is service_role only (authenticated ${acl.d}, anon ${acl.a})`);
}

// ---------- Wanted ----------
const w = new PGlite();
await w.exec(`
SET TIME ZONE 'UTC';
CREATE ROLE service_role; CREATE ROLE authenticated; CREATE ROLE anon;
CREATE TABLE public.declutter_wanted (
  id uuid PRIMARY KEY, user_id uuid, what text, status text DEFAULT 'open', closed_at timestamptz, expires_at timestamptz,
  expiry_told_at timestamptz, removed_at timestamptz, photo_added_at timestamptz, photo_paths text[] DEFAULT '{}',
  photos_cleared text[] DEFAULT '{}', photos_held text[] DEFAULT '{}');
CREATE TABLE public.feature_switches (key text, audience text);
INSERT INTO public.feature_switches VALUES ('declutter', 'everyone'), ('declutter_wanted', 'everyone');
CREATE TABLE public.declutter_items (id uuid PRIMARY KEY, live_at timestamptz, admin_approved_at timestamptz);
CREATE TABLE public.declutter_item_private (item_id uuid PRIMARY KEY, ai_checked_at timestamptz, ai_flag_reason text);
CREATE TABLE public.declutter_wanted_queue (item_id uuid PRIMARY KEY, queued_at timestamptz DEFAULT now(), attempts int DEFAULT 0);
CREATE TABLE public.matched (item_id uuid);
CREATE FUNCTION public.declutter_wanted_alert_block(u uuid) RETURNS text LANGUAGE sql AS $$ SELECT NULL::text $$;
CREATE FUNCTION public.declutter_wanted_notify(u uuid, t text, b text, l text) RETURNS integer LANGUAGE sql AS $$ SELECT 1 $$;
CREATE FUNCTION public.declutter_wanted_hold_photos(a uuid, b uuid, c text) RETURNS void LANGUAGE sql AS $$ SELECT NULL::void $$;
CREATE FUNCTION public.declutter_wanted_match_item(a uuid) RETURNS integer LANGUAGE sql AS $$ INSERT INTO public.matched VALUES (a); SELECT 1 $$;
CREATE FUNCTION public.log_cron_defect(a text, b text, c text) RETURNS void LANGUAGE sql AS $$ SELECT NULL::void $$;
`);
if (skip) await w.exec(cutFn("20261207163627_wanted_notices_say_wanted_post.sql", "declutter_wanted_sweep"));
else for (let k = 1; k <= 3; k++) {
  try { await w.exec(MIGRATION.slice(MIGRATION.indexOf("CREATE OR REPLACE FUNCTION public.declutter_wanted_sweep("))); check(true, `the Wanted part applies (run ${k})`); }
  catch (e) { check(false, `the Wanted part applies (run ${k}): ${e.message}`); }
}
const wq = async (s, p = []) => (await w.query(s, p)).rows;
const I = (n) => `88888888-0000-0000-0000-${String(n).padStart(12, "0")}`;
const wItem = async (n, live, approved, checked, flag) => {
  await wq(`INSERT INTO public.declutter_items VALUES ($1, now() - $2::interval, CASE WHEN $3::text IS NULL THEN NULL ELSE now() - $3::interval END)`, [I(n), live, approved]);
  await wq(`INSERT INTO public.declutter_item_private VALUES ($1, CASE WHEN $2::boolean THEN now() ELSE NULL END, $3)`, [I(n), checked, flag]);
  await wq(`INSERT INTO public.declutter_wanted_queue (item_id) VALUES ($1)`, [I(n)]);
};
await wItem(1, "1 minute", null, false, null);        // unchecked, new
await wItem(2, "1 minute", null, true, "weapon");     // flagged
await wItem(3, "1 minute", null, true, null);         // clean
await wItem(4, "10 minutes", "1 minute", true, "x");  // admin approved since live
await wItem(5, "45 minutes", null, false, null);      // unchecked past 30 minutes
await wq(`SELECT public.declutter_wanted_sweep()`);
const matched = new Set((await wq(`SELECT item_id FROM public.matched`)).map((r) => r.item_id));
const still = new Set((await wq(`SELECT item_id FROM public.declutter_wanted_queue`)).map((r) => r.item_id));
check(!matched.has(I(1)) && still.has(I(1)), "[DEC-307] Wanted: a listing not checked yet is not matched and stays queued");
check(!matched.has(I(2)) && !still.has(I(2)), "[DEC-307] Wanted: a flagged listing is not matched and leaves the queue");
check(matched.has(I(3)) && !still.has(I(3)), "[DEC-307] Wanted: a clean listing is matched");
check(matched.has(I(4)), "[DEC-307] Wanted: an admin-approved listing is matched");
check(matched.has(I(5)), "[DEC-307] Wanted: unchecked after 30 minutes is matched (no endless wait)");
await wq(`UPDATE public.declutter_item_private SET ai_checked_at = now() WHERE item_id = $1`, [I(1)]);
await wq(`SELECT public.declutter_wanted_sweep()`);
check((await wq(`SELECT 1 FROM public.matched WHERE item_id = $1`, [I(1)])).length === 1, "[DEC-307] Wanted: after a clean check it is matched once");

console.log(failures ? `\n${failures} FAILED` : "\nALL PASS");
process.exit(failures ? 1 : 0);
