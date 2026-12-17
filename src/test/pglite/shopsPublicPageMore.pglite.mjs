#!/usr/bin/env node
/**
 * PGlite proof for 20261216120800_shops_public_page_reviews_preorders_custom.sql (Shops audit 12-03, SHO-170, SHO-171,
 * SHO-172; lane ml-sho-04): the shared shop link page reads public buyer reviews (stars, words, date only), each
 * item's preorder terms, and whether the shop takes custom orders; the paused answer and the privacy rules hold.
 *
 *   node src/test/pglite/shopsPublicPageMore.pglite.mjs                    # ALL PASS (migration 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/shopsPublicPageMore.pglite.mjs # RED: 20261203192627's body
 *
 * Real: shop_state_ok and shop_link_visible (20261019042744), shops_public_shop (the migration, verbatim). Stubbed,
 * and said so: tables cut to the columns read; shop_owner_in_good_standing reads a banned list; seed_jobs_hidden_publicly
 * true; shop_badges '{}'; shop_review_rating no rows; shop_review_public reads an is_public column; shop_preorder_units
 * reads a units table; shop_local_today is 2026-12-15; shop_takes_custom = custom_orders <> 'off' (its real rule also
 * needs a pickup address and an open day; proved where it is defined).
 */
import os from "node:os";
import { readFileSync } from "node:fs";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG_DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const THIS = process.env.MIGRATION_PATH ?? MIG_DIR + "20261216120800_shops_public_page_reviews_preorders_custom.sql";
const skip = process.env.NEW_MIGRATION === "skip";
let failures = 0;
const check = (ok, name, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${!ok && detail ? `  (${detail})` : ""}`); if (!ok) failures++; };
const U = (n) => `5a0b5a0f-0000-0000-0000-${String(n).padStart(12, "0")}`;
function fnFrom(file, name) {
  const t = readFileSync(MIG_DIR + file, "utf8");
  const s = t.lastIndexOf(`CREATE OR REPLACE FUNCTION public.${name}(`);
  const tag = t.slice(s).match(/\nAS (\$[a-z_]*\$)/)[1];
  const open = t.indexOf(`\nAS ${tag}`, s) + 4 + tag.length;
  return t.slice(s, t.indexOf(`\n${tag}`, open) + 1 + tag.length) + ";";
}
const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE TABLE public.feature_switches (key text, audience text);
CREATE TABLE public.shops (id uuid PRIMARY KEY, owner_id uuid, name text, about text DEFAULT 'About', category text DEFAULT 'bakery',
  parishes_served text[] DEFAULT ARRAY['Orleans'], area_label text DEFAULT 'Uptown', storefront boolean DEFAULT false,
  offers_selling boolean DEFAULT true, offers_quotes boolean DEFAULT false, paused boolean NOT NULL DEFAULT false,
  hidden_at timestamptz, is_seed boolean NOT NULL DEFAULT false, sos_number text DEFAULT 'SECRET-SOS',
  instagram_url text, facebook_url text, tiktok_url text, custom_orders text NOT NULL DEFAULT 'off');
CREATE TABLE public.shop_categories (slug text, label text, group_label text);
CREATE TABLE public.shop_hours (shop_id uuid, weekday int, opens_local time, closes_local time);
CREATE TABLE public.shop_photos (id uuid, shop_id uuid, photo_kind text, position int);
CREATE TABLE public.shop_items (id uuid, shop_id uuid, kind text, subtype text, status text, title text, description text, price_cents int,
  lead_time_days int, stock_count int, live_at timestamptz, created_at timestamptz DEFAULT now(), option_names text[] DEFAULT '{}',
  preorder_ready_by date, preorder_goal smallint, preorder_goal_by date, preorder_cap smallint, preorder_goal_met_at timestamptz,
  preorder_goal_missed_at timestamptz, preorder_moved_at timestamptz);
CREATE TABLE public.shop_reviews (id uuid, shop_id uuid, reviewer_id uuid, reviewer_side text, stars int, comment text, created_at timestamptz, is_public boolean);
CREATE TABLE public.units (item_id uuid, paid int, held int);
CREATE FUNCTION public.shop_review_public(r uuid) RETURNS boolean LANGUAGE sql AS $f$ SELECT COALESCE((SELECT x.is_public FROM public.shop_reviews x WHERE x.id = r), false) $f$;
CREATE FUNCTION public.shop_preorder_units(i uuid, paid_only boolean) RETURNS integer LANGUAGE sql AS $f$ SELECT COALESCE((SELECT CASE WHEN paid_only THEN u.paid ELSE u.held END FROM public.units u WHERE u.item_id = i), 0) $f$;
CREATE FUNCTION public.shop_local_today() RETURNS date LANGUAGE sql AS $f$ SELECT DATE '2026-12-15' $f$;
CREATE FUNCTION public.shop_takes_custom(s uuid) RETURNS boolean LANGUAGE sql AS $f$ SELECT COALESCE((SELECT x.custom_orders <> 'off' FROM public.shops x WHERE x.id = s), false) $f$;
CREATE TABLE public.shop_item_photos (id uuid, item_id uuid, position int);
CREATE TABLE public.banned (id uuid);
CREATE FUNCTION public.shop_owner_in_good_standing(u uuid) RETURNS boolean LANGUAGE sql AS $f$ SELECT NOT EXISTS (SELECT 1 FROM public.banned b WHERE b.id = u) $f$;
CREATE FUNCTION public.seed_jobs_hidden_publicly() RETURNS boolean LANGUAGE sql AS 'SELECT true';
CREATE FUNCTION public.shop_badges(uuid) RETURNS jsonb LANGUAGE sql AS $f$ SELECT '{}'::jsonb $f$;
CREATE FUNCTION public.shop_review_rating(uuid) RETURNS TABLE (rating numeric, review_count int) LANGUAGE sql AS 'SELECT NULL::numeric, 0 WHERE false';
INSERT INTO public.feature_switches VALUES ('shops', 'everyone');
INSERT INTO public.shop_categories VALUES ('bakery', 'Bakery', 'Food');
`);
await db.exec(fnFrom("20261019042744_shops_public_page.sql", "shop_state_ok"));
await db.exec(fnFrom("20261019042744_shops_public_page.sql", "shop_link_visible"));
if (skip) {
  await db.exec(fnFrom("20261203192627_shops_social_pages.sql", "shops_public_shop"));
  await db.exec(`GRANT EXECUTE ON FUNCTION public.shops_public_shop(uuid) TO anon;`);
} else {
  const mig = readFileSync(THIS, "utf8");
  for (let k = 1; k <= 3; k++) {
    let err = null;
    try { await db.exec(mig); } catch (e) { err = e.message; }
    check(!err, `migration applies (run ${k})`, err ?? "");
  }
}
const OWNER = U(1), BUYER = U(2);
const SHOP = U(10), PAUSED = U(11), CUSTOM = U(12);
await db.exec(`
INSERT INTO public.shops (id, owner_id, name, paused, custom_orders) VALUES
  ('${SHOP}', '${OWNER}', 'Open Bakery', false, 'off'), ('${PAUSED}', '${OWNER}', 'Resting Bakery', true, 'off'),
  ('${CUSTOM}', '${OWNER}', 'Cake Studio', false, 'full_hold');
INSERT INTO public.shop_items (id, shop_id, kind, subtype, status, title, description, price_cents, preorder_ready_by, preorder_goal, preorder_goal_by, preorder_cap) VALUES
  ('${U(20)}', '${SHOP}', 'made', 'x', 'live', 'Plain pie', 'd', 500, NULL, NULL, NULL, NULL),
  ('${U(21)}', '${SHOP}', 'home_food', 'x', 'live', 'King cake', 'd', 2500, '2027-01-06', 20, '2026-12-30', 30);
INSERT INTO public.units VALUES ('${U(21)}', 12, 12);
INSERT INTO public.shop_reviews VALUES
  ('${U(30)}', '${SHOP}', '${BUYER}', 'buyer', 5, 'Great cake.', '2026-12-01', true),
  ('${U(31)}', '${SHOP}', '${BUYER}', 'buyer', 1, 'HIDDEN REVIEW', '2026-12-02', false),
  ('${U(32)}', '${SHOP}', '${OWNER}', 'shop', 4, 'SHOP SIDE REVIEW', '2026-12-03', true);
`);
const asAnon = async (id) => {
  await db.exec(`SET ROLE anon;`);
  try { return { v: (await db.query(`SELECT public.shops_public_shop($1) AS v`, [id])).rows[0].v }; }
  catch (e) { return { err: e.message }; } finally { await db.exec(`RESET ROLE;`); }
};
let r = await asAnon(SHOP);
check(!r.err && Array.isArray(r.v?.reviews) && r.v.reviews.length === 1 && r.v.reviews[0].comment === "Great cake." && r.v.reviews[0].stars === 5,
  "SHO-170: the public buyer review is on the link page; a hidden one and the shop's own side are not", JSON.stringify(r.v?.reviews ?? r));
check(!r.err && r.v?.reviews?.[0] && Object.keys(r.v.reviews[0]).sort().join(",") === "comment,created_at,stars",
  "SHO-170: a review carries stars, words and date only (no id, reviewer or name)", JSON.stringify(r.v?.reviews?.[0]));
check(!JSON.stringify(r.v ?? {}).includes(BUYER), "SHO-170: the buyer's id is nowhere in the answer");
const pie = r.v?.items?.find((i) => i.title === "Plain pie"), cake = r.v?.items?.find((i) => i.title === "King cake");
check(pie && pie.preorder === null, "SHO-171: a plain item's preorder is null", JSON.stringify(pie));
check(cake?.preorder?.ready_by === "2027-01-06" && cake.preorder.goal === 20 && cake.preorder.ordered === 12 && cake.preorder.open === true && cake.preorder.item_id === U(21),
  "SHO-171: a preorder item carries its terms (ready by, goal, ordered, open)", JSON.stringify(cake?.preorder));
check(r.v?.takes_custom === false, "SHO-172: a shop without custom orders says so", JSON.stringify(r.v?.takes_custom));
check((await asAnon(CUSTOM)).v?.takes_custom === true, "SHO-172: a custom-order shop says it takes them");
r = await asAnon(PAUSED);
check(!r.err && r.v && Object.keys(r.v).sort().join(",") === "id,name,paused", "a paused shop still answers its name and paused only", JSON.stringify(r.v));
check(!JSON.stringify((await asAnon(SHOP)).v).includes("SECRET-SOS"), "still no SoS number");

console.log(failures ? `\n${failures} FAIL` : "\nALL PASS");
process.exit(failures ? 1 : 0);
