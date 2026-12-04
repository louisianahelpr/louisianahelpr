#!/usr/bin/env node
/**
 * PGlite proof for 20261204085617_declutter_saved_search_buyer_price_trades_ways (fix queue 12-03 Q4-43):
 *   DEC-006: a saved search's budget is the price the buyer sees (fee included), in the count, the alert (and the
 *            alert's price) and declutter_dropped_into_budget.
 *   DEC-009: trades_only and ways are kept and applied, porch_only joining ways as one group.
 *   DEC-458: the Wanted matches App (push) switch alone no longer drops the bell row and the email.
 *
 *   node src/test/pglite/declutterSavedSearchBuyerPriceTradesWays.pglite.mjs                    # applied 3x: all PASS
 *   NEW_MIGRATION=skip node src/test/pglite/declutterSavedSearchBuyerPriceTradesWays.pglite.mjs # RED: the old rules
 *   MUTANT=<name> node src/test/pglite/declutterSavedSearchBuyerPriceTradesWays.pglite.mjs      # a planted defect: must FAIL
 *
 * Stubbed, said so: declutter_notify records the bell row; net.http_post records the email body; the search match,
 * miles, feature and seller-hidden helpers answer yes. declutter_buyer_fee_cents is restated from 20261015023613 (the
 * rest of that file is checkout). With NEW_MIGRATION=skip the new columns are added by hand (so the rows insert) and
 * the old functions ignore them.
 */
import os from "node:os";
import { readFileSync } from "node:fs";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG_DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const BEFORE = ["20261031023451_saved_search_keeps_its_origin.sql", "20261031091529_declutter_saved_search_held_matches.sql",
  "20261031220326_saved_search_price_drop_alerts.sql", "20261031222115_saved_search_keeps_declutter_filters.sql",
  "20261031224850_saved_search_price_drop_counts.sql", "20261102025235_declutter_saved_search_alerts_wanted_matches.sql"];
const THIS = "20261204085617_declutter_saved_search_buyer_price_trades_ways.sql";
const MUTANT = process.env.MUTANT ?? "";
const MUTANTS = {
  // The count keeps the bare price.
  countBare: ["AND (s.max_budget IS NULL OR public.declutter_buyer_total_cents(i.current_price_cents) <= s.max_budget * 100)", "AND (s.max_budget IS NULL OR i.current_price_cents <= s.max_budget * 100)"],
  // The alert keeps the bare price.
  alertBare: ["AND (s.max_budget IS NULL OR public.declutter_buyer_total_cents(v_item.current_price_cents) <= s.max_budget * 100)", "AND (s.max_budget IS NULL OR v_item.current_price_cents <= s.max_budget * 100)"],
  // The alert names the bare price.
  priceWordBare: ["v_total := public.declutter_buyer_total_cents(v_item.current_price_cents);", "v_total := v_item.current_price_cents;"],
  // A drop into budget reads the bare price.
  droppedBare: ["AND public.declutter_buyer_total_cents(i.current_price_cents) <= p_max_budget * 100", "AND i.current_price_cents <= p_max_budget * 100"],
  // A free item gets the 70c fee.
  freeFee: ["SELECT CASE WHEN COALESCE(p_price_cents, 0) <= 0 THEN 0", "SELECT CASE WHEN p_price_cents < 0 THEN 0"],
  // Trades OK is ignored.
  noTrades: ["AND (NOT s.trades_only OR v_item.accepts_trades)", "AND true"],
  // Meet up ignores the seller's ticks.
  waysAnyTick: ["WHERE w IN ('meetup', 'seller_delivery') AND (v_item.handovers IS NULL OR w = ANY (v_item.handovers))))", "WHERE w IN ('meetup', 'seller_delivery')))"],
  // The App switch gate comes back.
  appGate: ["      AND NOT COALESCE(np.saved_searches_paused, false)\n      -- Declutter Browse", "      AND COALESCE(np.declutter_wanted, true) IS TRUE\n      AND NOT COALESCE(np.saved_searches_paused, false)\n      -- Declutter Browse"],
};
const skip = process.env.NEW_MIGRATION === "skip";

let failures = 0;
const check = (ok, name) => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}`); if (!ok) failures++; };
const U = (n) => `77777777-0000-0000-0000-${String(n).padStart(12, "0")}`;
const SELLER = U(1), ANN = U(2), BEN = U(3), CARA = U(4), DEE = U(5);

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
if (skip) {
  await db.exec(`ALTER TABLE public.saved_searches ADD COLUMN trades_only boolean NOT NULL DEFAULT false, ADD COLUMN ways text[] NOT NULL DEFAULT '{}';`);
} else {
  let mig = readFileSync(MIG_DIR + THIS, "utf8");
  if (MUTANT) {
    const m = MUTANTS[MUTANT];
    if (!m || !mig.includes(m[0])) throw new Error(`mutant ${MUTANT} did not apply`);
    mig = mig.replace(m[0], m[1]);
  }
  for (let k = 1; k <= 3; k++) {
    try { await db.exec(mig); check(true, `the migration applies (run ${k})`); } catch (e) { check(false, `the migration applies (run ${k}): ${e.message}`); }
  }
}

const q = async (s, p = []) => (await db.query(s, p)).rows;
for (const u of [SELLER, ANN, BEN, CARA, DEE]) await q(`INSERT INTO public.profiles (user_id) VALUES ($1)`, [u]);

if (!skip) {
  const [t] = await q(`SELECT public.declutter_buyer_total_cents(2000) a, public.declutter_buyer_total_cents(0) f, public.declutter_buyer_total_cents(1850) b`);
  check(t.a === 2170 && t.f === 0 && t.b === 2013, `[DEC-006] buyer total: $20.00 -> ${t.a}, free -> ${t.f}, $18.50 -> ${t.b}`);
}

// Ann: "Under $20". Ben: Open to trades. Cara: Meet up. Dee: everything, App switch for Wanted matches off, email on.
await q(`INSERT INTO public.notification_preferences (user_id, declutter_wanted) VALUES ($1, false)`, [DEE]);
const search = async (u, name, extra) => (await q(`INSERT INTO public.saved_searches (user_id, name ${extra ? `, ${extra[0]}` : ""}) VALUES ($1, $2 ${extra ? `, ${extra[1]}` : ""}) RETURNING id`, [u, name]))[0].id;
const sAnn = await search(ANN, "Under 20", ["max_budget", "20"]);
const sBen = await search(BEN, "Trades", ["trades_only", "true"]);
const sCara = await search(CARA, "Meet up", ["ways", "ARRAY['meetup']"]);
await search(DEE, "Everything in Declutter");

const item = async (title, cents, extra = "") =>
  (await q(`INSERT INTO public.declutter_items (seller_id, title, current_price_cents, status ${extra ? `, ${extra.split("=")[0]}` : ""}) VALUES ($1, $2, $3, 'live' ${extra ? `, ${extra.split("=")[1]}` : ""}) RETURNING id`, [SELLER, title, cents]))[0].id;
// $20.00 shows $21.70: not under $20. $18.50 shows $20.13: not under $20. $18.00 shows $19.60: under $20.
const i20 = await item("Lamp twenty", 2000, "handovers=ARRAY['porch']");
const i1850 = await item("Lamp eighteen fifty", 1850, "handovers=ARRAY['porch']");
const i18 = await item("Lamp eighteen", 1800, "accepts_trades=true");
await q(`DELETE FROM public.saved_search_item_queue`);

const counts = async (u) => {
  await q(`SELECT set_config('test.uid', $1, false)`, [u]);
  const rows = await q(`SELECT search_id, new_count FROM public.saved_search_new_counts()`);
  await q(`SELECT set_config('test.uid', '', false)`);
  return rows[0]?.new_count;
};
const annCount = await counts(ANN), benCount = await counts(BEN), caraCount = await counts(CARA);
check(annCount === 1, `[DEC-006] "Under $20" counts only the $19.60 card, not $21.70 or $20.13 (${annCount})`);
check(benCount === 1, `[DEC-009] Open to trades counts only the trade item (${benCount})`);
check(caraCount === 1, `[DEC-009] Meet up counts only the item whose seller did not rule meet up out (${caraCount})`);

for (const id of [i20, i1850, i18]) await q(`SELECT public.deliver_saved_search_item_alerts($1)`, [id]);
const bells = async (u) => q(`SELECT message FROM public.bell WHERE user_id = $1`, [u]);
const ann = await bells(ANN), ben = await bells(BEN), cara = await bells(CARA), dee = await bells(DEE);
check(ann.length === 1 && ann[0].message.includes("Lamp eighteen ("), `[DEC-006] Ann is told of the $19.60 card only (${ann.map((b) => b.message)})`);
check(ann.length === 1 && ann[0].message.includes("($19.60)"), `[DEC-006] the alert names the card's price, $19.60 (${ann.map((b) => b.message)})`);
check(ben.length === 1 && ben[0].message.includes("Lamp eighteen ("), `[DEC-009] Ben (trades) is told of the trade item only (${ben.map((b) => b.message)})`);
check(cara.length === 1 && cara[0].message.includes("Lamp eighteen ("), `[DEC-009] Cara (meet up) is told only of the item with no ticks (${cara.map((b) => b.message)})`);
check(dee.length >= 1, `[DEC-458] Dee (App switch off) still gets the bell row (${dee.length})`);
const deeMail = await q(`SELECT 1 FROM net.calls WHERE body->>'user_id' = $1`, [DEE]);
check(deeMail.length >= 1, `[DEC-458] Dee (App switch off, email on) still gets the email (${deeMail.length})`);

// declutter_dropped_into_budget: $20.00 -> $18.00 crosses $20 as shown ($21.70 -> $19.60); $22.00 -> $19.50 does not
// ($23.80 -> $21.18 is still over $20 on the card).
const before = new Date(Date.now() - 60_000).toISOString();
const iDrop = await item("Chair drop", 2000), iNot = await item("Chair still over", 2200);
await q(`UPDATE public.declutter_items SET current_price_cents = 1800 WHERE id = $1`, [iDrop]);
await q(`UPDATE public.declutter_items SET current_price_cents = 1950 WHERE id = $1`, [iNot]);
await q(`SELECT set_config('test.uid', $1, false)`, [ANN]);
const dropped = (await q(`SELECT public.declutter_dropped_into_budget($1::timestamptz, 20) id`, [before])).map((r) => r.id);
check(dropped.includes(iDrop), `[DEC-006] a drop from $21.70 to $19.60 shown is in a $20 budget`);
check(!dropped.includes(iNot), `[DEC-006] a drop to $21.18 shown is still over a $20 budget`);
void sAnn; void sBen; void sCara;

if (!skip) {
  const bad = await q(`SELECT 1 FROM public.saved_searches WHERE false`).then(async () => {
    try { await q(`INSERT INTO public.saved_searches (user_id, name, ways) VALUES ($1, 'x', ARRAY['porch'])`, [ANN]); return false; } catch { return true; }
  });
  check(bad, `[DEC-009] ways only takes meetup, seller_delivery or delivery`);
  const acl = (await q(`SELECT has_function_privilege('anon', 'public.declutter_buyer_total_cents(integer)', 'EXECUTE') a,
    has_function_privilege('anon', 'public.saved_search_new_counts()', 'EXECUTE') c,
    has_function_privilege('authenticated', 'public.deliver_saved_search_item_alerts(uuid)', 'EXECUTE') d`))[0];
  check(!acl.a && !acl.c && !acl.d, `grants: anon total ${acl.a}, anon counts ${acl.c}, authenticated deliver ${acl.d}`);
}

console.log(failures ? `\n${failures} FAILED` : "\nALL PASS");
process.exit(failures ? 1 : 0);
