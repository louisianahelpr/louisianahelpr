#!/usr/bin/env node
/**
 * PGlite proof for 20261206150101_declutter_saved_search_alert_free_word (fix queue 12-03 Q1-17, DEC-002): the
 * saved-search alert names the price exactly as the card does (buyerPriceLabel): "Free" for a free item, otherwise
 * the fee-included total with two decimals.
 *
 *   node src/test/pglite/q117SavedSearchAlertFree.pglite.mjs                    # applied 3x: all PASS
 *   NEW_MIGRATION=skip node src/test/pglite/q117SavedSearchAlertFree.pglite.mjs # RED: "($0)" and "($28)"
 *   MUTANT=<name> node src/test/pglite/q117SavedSearchAlertFree.pglite.mjs      # a planted defect: must FAIL
 *
 * The schema and stubs are the Q4-43 proof's (src/test/pglite/declutterSavedSearchBuyerPriceTradesWays.pglite.mjs),
 * stubbed and said so there: declutter_notify records the bell row, net.http_post records the email body, the
 * search match, miles, feature and seller-hidden helpers answer yes. declutter_buyer_fee_cents is restated from
 * 20261015023613.
 */
import os from "node:os";
import { readFileSync } from "node:fs";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG_DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const BEFORE = ["20261031023451_saved_search_keeps_its_origin.sql", "20261031091529_declutter_saved_search_held_matches.sql",
  "20261031220326_saved_search_price_drop_alerts.sql", "20261031222115_saved_search_keeps_declutter_filters.sql",
  "20261031224850_saved_search_price_drop_counts.sql", "20261102025235_declutter_saved_search_alerts_wanted_matches.sql",
  "20261204085617_declutter_saved_search_buyer_price_trades_ways.sql"];
const THIS = "20261206150101_declutter_saved_search_alert_free_word.sql";
const MUTANT = process.env.MUTANT ?? "";
const MUTANTS = {
  // A free item reads "$0.00" again.
  freeDollar: ["v_price := CASE WHEN v_total <= 0 THEN 'Free'", "v_price := CASE WHEN v_total < 0 THEN 'Free'"],
  // The bare item price comes back.
  bare: ["ELSE '$' || to_char(v_total / 100.0, 'FM999999990.00') END;", "ELSE '$' || to_char(v_item.current_price_cents / 100.0, 'FM999999990.00') END;"],
  // Whole dollars lose their cents.
  noCents: ["ELSE '$' || to_char(v_total / 100.0, 'FM999999990.00') END;", "ELSE '$' || to_char(v_total / 100.0, 'FM999999990.99') END;"],
};
const skip = process.env.NEW_MIGRATION === "skip";

let failures = 0;
const check = (ok, name) => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}`); if (!ok) failures++; };
const U = (n) => `77777777-0000-0000-0000-${String(n).padStart(12, "0")}`;
const SELLER = U(1), ANN = U(2), BEN = U(3), CARA = U(4);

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
  accepts_trades boolean NOT NULL DEFAULT false, handovers text[]);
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
  let mig = readFileSync(MIG_DIR + THIS, "utf8");
  if (MUTANT) {
    const m = MUTANTS[MUTANT];
    if (!m || !mig.includes(m[0])) throw new Error(`mutant ${MUTANT} did not apply`);
    mig = mig.replace(m[0], () => m[1]); // a function: the replacements carry "$'"
  }
  for (let k = 1; k <= 3; k++) {
    try { await db.exec(mig); check(true, `the migration applies (run ${k})`); } catch (e) { check(false, `the migration applies (run ${k}): ${e.message}`); }
  }
}

const q = async (s, p = []) => (await db.query(s, p)).rows;
for (const u of [SELLER, ANN, BEN, CARA]) await q(`INSERT INTO public.profiles (user_id) VALUES ($1)`, [u]);
// One "everything" search each, so each alert is its own bell row and email (no "and 1 more").
for (const u of [ANN, BEN, CARA]) await q(`INSERT INTO public.saved_searches (user_id, name) VALUES ($1, 'Everything in Declutter')`, [u]);

const item = async (title, cents) =>
  (await q(`INSERT INTO public.declutter_items (seller_id, title, current_price_cents, status) VALUES ($1, $2, $3, 'live') RETURNING id`, [SELLER, title, cents]))[0].id;
const deliverTo = async (u, title, cents) => {
  // Only `u` is told: the other two searches are paused for this send.
  await q(`UPDATE public.saved_searches SET notify_enabled = (user_id = $1)`, [u]);
  const id = await item(title, cents);
  await q(`DELETE FROM public.saved_search_item_queue`);
  await q(`SELECT public.deliver_saved_search_item_alerts($1)`, [id]);
  const bell = await q(`SELECT message FROM public.bell WHERE user_id = $1`, [u]);
  const mail = await q(`SELECT body->>'message' AS message FROM net.calls WHERE body->>'user_id' = $1`, [u]);
  return { bell: bell.map((b) => b.message), mail: mail.map((m) => m.message) };
};

// buyerPriceLabel(0) = "Free"; buyerPriceLabel(2500) = "$26.95"; buyerPriceLabel(2600) = "$28.00" (2600 + 130 + 70).
const free = await deliverTo(ANN, "Kids bike", 0);
const lamp = await deliverTo(BEN, "Blue lamp", 2500);
const chair = await deliverTo(CARA, "Oak chair", 2600);
check(free.bell.length === 1 && free.bell[0].endsWith("Kids bike (Free)"), `[DEC-002] a free item's bell row says "(Free)" (${free.bell})`);
check(free.mail.length === 1 && free.mail[0].endsWith("Kids bike (Free)"), `[DEC-002] a free item's email says "(Free)" (${free.mail})`);
check(!free.bell.some((m) => m.includes("$0")), `[DEC-002] no "$0" anywhere (${free.bell})`);
check(lamp.bell.length === 1 && lamp.bell[0].endsWith("Blue lamp ($26.95)"), `[DEC-002] a $25 item says the card's $26.95 (${lamp.bell})`);
check(chair.bell.length === 1 && chair.bell[0].endsWith("Oak chair ($28.00)"), `[DEC-002] a whole-dollar total says $28.00 as the card does (${chair.bell})`);
check(chair.mail.length === 1 && chair.mail[0].endsWith("Oak chair ($28.00)"), `[DEC-002] the email says the same (${chair.mail})`);

if (!skip) {
  const acl = (await q(`SELECT has_function_privilege('authenticated', 'public.deliver_saved_search_item_alerts(uuid)', 'EXECUTE') d,
    has_function_privilege('anon', 'public.deliver_saved_search_item_alerts(uuid)', 'EXECUTE') a`))[0];
  check(!acl.d && !acl.a, `grants: authenticated ${acl.d}, anon ${acl.a} (service_role only)`);
}

console.log(failures ? `\n${failures} FAILED` : "\nALL PASS");
process.exit(failures ? 1 : 0);
