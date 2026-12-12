#!/usr/bin/env node
/**
 * PGlite proof for 20261211002000_q4_64_sweeps_send_one_summary_notice.sql (fix queue 12-03, Q4-64, DEC-347).
 *
 *   node src/test/pglite/q464SweepsOneSummaryNotice.pglite.mjs                    # GREEN: applied 3x
 *   NEW_MIGRATION=skip node src/test/pglite/q464SweepsOneSummaryNotice.pglite.mjs # RED: the bodies before it
 *
 * A seller with 3 listings due in one run of each sweep (listing rounds: "goes back up soon", "back up for another 30
 * days", "came down"; price nudge; auto-free) gets ONE notifications row per kind, a summary with the count, linked to
 * the Selling tab. A seller with one listing due keeps the single notice and its own link (the nudge keeps
 * manage=<id>&drop=1). Another seller's notices are never folded in, and a read notice is never reused.
 *
 * Real: declutter_notify_rollup, declutter_listing_rounds_sweep, declutter_price_nudge_sweep, declutter_auto_free_due
 * (each the newest definition before this migration, then this migration's). Stubbed (said in the SQL below):
 * declutter_notify (writes the row as given), declutter_keeps_up / declutter_haul_away_opted_in /
 * declutter_member_out (false), feature_enabled_for_user (true), declutter_price_nudge_cents (85%, whole dollars),
 * declutter_listing_round_close_offers and log_cron_defect (no-ops).
 * pglite is not a dependency (CLAUDE.md): loaded from ~/.lh-pglite (override with PGLITE_DIR).
 */
import { readFileSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIGDIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const read = (f) => readFileSync(MIGDIR + f, "utf8");
const NEW = read("20261211002000_q4_64_sweeps_send_one_summary_notice.sql");
const skip = process.env.NEW_MIGRATION === "skip";
if (skip) console.log("NEW_MIGRATION=skip: running WITHOUT the new migration (expect FAILs)");

function cut(file, name) {
  const sql = read(file);
  const m = [...sql.matchAll(new RegExp(`CREATE\\s+(?:OR\\s+REPLACE\\s+)?FUNCTION\\s+public\\.${name}\\s*\\(`, "gi"))].at(-1);
  const open = /\bAS\s+(\$\w*\$)/i.exec(sql.slice(m.index));
  const bodyStart = m.index + open.index + open[0].length;
  const close = sql.indexOf(open[1], bodyStart);
  return sql.slice(m.index, sql.indexOf(";", close) + 1);
}

let failures = 0;
const check = (name, ok, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
  if (!ok) failures++;
};

const BIG = "d0000000-0000-4000-8000-000000000001"; // posted a bunch
const ONE = "d0000000-0000-4000-8000-000000000002"; // one listing due
const OTHER = "d0000000-0000-4000-8000-000000000003";

const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE TABLE public.profiles (user_id uuid PRIMARY KEY, is_seed boolean DEFAULT false);
CREATE TABLE public.test_accounts (user_id uuid);
CREATE TABLE public.declutter_items (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), seller_id uuid, title text,
  status text DEFAULT 'live', listed_until timestamptz, round_nudged integer, relist_count integer DEFAULT 0,
  price_cents integer DEFAULT 2000, current_price_cents integer DEFAULT 2000, live_at timestamptz, submitted_at timestamptz,
  created_at timestamptz DEFAULT now(), seller_hidden boolean DEFAULT false, is_seed boolean DEFAULT false,
  sale_mode text DEFAULT 'fixed', drop_pct integer DEFAULT 0, handovers text[] DEFAULT ARRAY['porch'], porch_ok boolean,
  updated_at timestamptz);
CREATE TABLE public.declutter_item_private (item_id uuid PRIMARY KEY, floor_price_cents integer, drop_stop_cents integer,
  auto_free_days integer, auto_free_day12 boolean, drops_stopped boolean, updated_at timestamptz);
CREATE TABLE public.declutter_offers (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), item_id uuid, buyer_id uuid, status text,
  close_reason text, closed_at timestamptz, updated_at timestamptz);
CREATE TABLE public.declutter_offer_events (offer_id uuid, actor_side text, action text);
CREATE TABLE public.declutter_cart_items (item_id uuid, status text);
CREATE TABLE public.declutter_shop_sale_items (item_id uuid, restored_at timestamptz);
CREATE TABLE public.declutter_price_nudges (item_id uuid PRIMARY KEY, notified_at timestamptz);
CREATE TABLE public.declutter_price_alerts (item_id uuid, user_id uuid, sent_at timestamptz);
CREATE TABLE public.notifications (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, type text, title text,
  message text, link text, read boolean NOT NULL DEFAULT false, created_at timestamptz NOT NULL DEFAULT now());

CREATE FUNCTION public.declutter_notify(u uuid, ty text, ti text, m text, l text, oth uuid DEFAULT NULL) RETURNS void LANGUAGE sql
  AS $$ INSERT INTO public.notifications (user_id, type, title, message, link) VALUES (u, ty, ti, m, l) $$;
CREATE FUNCTION public.declutter_keeps_up(i uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
CREATE FUNCTION public.declutter_haul_away_opted_in(i uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
CREATE FUNCTION public.declutter_member_out(u uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
CREATE FUNCTION public.feature_enabled_for_user(k text, u uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT true $$;
CREATE FUNCTION public.declutter_price_nudge_cents(c integer, f integer) RETURNS integer LANGUAGE sql AS $$ SELECT (c * 85 / 10000) * 100 $$;
CREATE FUNCTION public.declutter_listing_round_close_offers(i uuid, t text, s uuid) RETURNS void LANGUAGE sql AS $$ SELECT $$;
CREATE FUNCTION public.log_cron_defect(j text, r text, e text, x jsonb DEFAULT '{}') RETURNS void LANGUAGE sql AS $$ SELECT $$;
`);
// The bodies before this migration.
await db.exec(cut("20261120152652_declutter_haul_away_opt_in.sql", "declutter_listing_rounds_sweep"));
await db.exec(cut("20261209190000_declutter_price_nudge_skips_shop_sale_and_floor.sql", "declutter_price_nudge_sweep"));
await db.exec(cut("20261209210000_q4_53_declutter_offers_bundles_recheck.sql", "declutter_auto_free_due"));
let applied = 0;
if (!skip) for (let i = 0; i < 3; i++) { await db.exec(NEW); applied++; }
check("the migration applies three times", skip || applied === 3, `applied ${applied}`);

const q = async (sql, params = []) => (await db.query(sql, params)).rows;
await db.exec(`INSERT INTO public.profiles (user_id) VALUES ('${BIG}'), ('${ONE}'), ('${OTHER}');`);
const notes = async (user) => q(`SELECT title, message, link FROM public.notifications WHERE user_id = $1 ORDER BY created_at, title`, [user]);
const reset = () => db.exec(`DELETE FROM public.notifications; DELETE FROM public.declutter_items; DELETE FROM public.declutter_item_private;
  DELETE FROM public.declutter_price_nudges;`);
async function items(seller, n, cols) {
  const ids = [];
  for (let i = 1; i <= n; i++) {
    const r = await q(`INSERT INTO public.declutter_items (seller_id, title, listed_until, relist_count, live_at)
      VALUES ($1, $2, now() + ($3 || ' hours')::interval, $4, now() - ($5 || ' days')::interval) RETURNING id`,
      [seller, `Lamp ${i}`, String(cols.untilHours ?? 24 * 60), cols.relist ?? 0, String(cols.liveDays ?? 1)]);
    ids.push(r[0].id);
    await q(`INSERT INTO public.declutter_item_private (item_id, auto_free_days) VALUES ($1, $2)`, [r[0].id, cols.autoFree ?? null]);
  }
  return ids;
}

// ── Listing rounds (a): 3 due in 2 days for BIG, 1 for ONE ──
await items(BIG, 3, { untilHours: 48 });
await items(ONE, 1, { untilHours: 48 });
await q(`SELECT public.declutter_listing_rounds_sweep()`);
let big = await notes(BIG);
check("DEC-347: 3 listings going back up -> 1 notice", big.length === 1, `${big.length} rows`);
check("DEC-347: it is the summary with the count, linked to Selling",
  big[0]?.title === "Your listings go back up soon" && big[0]?.message.startsWith("3 of your listings haven't sold yet.")
  && big[0]?.link === "/declutter?tab=selling", JSON.stringify(big[0]));
let one = await notes(ONE);
check("DEC-347 (control): one listing keeps the single notice",
  one.length === 1 && one[0].title === "Your listing goes back up soon" && one[0].message.startsWith('"Lamp 1" hasn\'t sold yet.'), JSON.stringify(one));

// ── Listing rounds (b): 3 round ends, and 3 last-round ends ──
await reset();
await items(BIG, 3, { untilHours: -1, relist: 1 });
await items(OTHER, 2, { untilHours: -1, relist: 3 });
await q(`SELECT public.declutter_listing_rounds_sweep()`);
big = await notes(BIG);
check("DEC-347: 3 relisted -> 1 notice that counts them",
  big.length === 1 && big[0].title === "Listings back up for 30 more days" && big[0].message === "3 of your listings are up again for 30 more days.",
  JSON.stringify(big));
const other = await notes(OTHER);
check("DEC-347: 2 taken down -> 1 notice that counts them",
  other.length === 1 && other[0].title === "Your listings came down" && other[0].message.startsWith("2 of your listings were up four times"),
  JSON.stringify(other));

// ── Price nudge: 3 for BIG, 1 for ONE ──
await reset();
await items(BIG, 3, { liveDays: 20 });
const [oneId] = await items(ONE, 1, { liveDays: 20 });
await q(`SELECT public.declutter_price_nudge_sweep()`);
big = await notes(BIG);
check("DEC-347: 3 price nudges -> 1 summary linked to Selling",
  big.length === 1 && big[0].title === "Listings that haven't sold" && big[0].message.startsWith("3 of your listings haven't sold in 2 weeks.")
  && big[0].link === "/declutter?tab=selling", JSON.stringify(big));
one = await notes(ONE);
check("DEC-347 (control): a single nudge keeps manage=<id>&drop=1",
  one.length === 1 && one[0].link === `/declutter?tab=selling&manage=${oneId}&drop=1`, JSON.stringify(one));

// ── Auto-free: 3 for BIG; a READ notice of the same kind is never reused ──
await reset();
await q(`INSERT INTO public.notifications (user_id, type, title, message, link, read) VALUES ($1, 'info', 'Your item is now free', 'old', '/x', true)`, [BIG]);
await items(BIG, 3, { liveDays: 10, autoFree: 7 });
await q(`SELECT public.declutter_auto_free_due()`);
big = (await notes(BIG)).filter((n) => n.message !== "old");
check("DEC-347: 3 made free -> 1 summary (the read one untouched)",
  big.length === 1 && big[0].title === "Your items are now free" && big[0].message.startsWith("3 of your items didn't sell"),
  JSON.stringify(big));
check("DEC-347: the items are really free", (await q(`SELECT count(*)::int AS n FROM public.declutter_items WHERE current_price_cents = 0`))[0].n === 3);

console.log(failures ? `\n${failures} FAIL` : "\nall PASS");
process.exit(failures ? 1 : 0);
