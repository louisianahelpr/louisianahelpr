#!/usr/bin/env node
/**
 * PGlite proof for 20261206172427_shops_reviews_about_me.sql (SHO-415, fix queue 12-03 Q1-27): a shop's review of its
 * buyer reaches that buyer. shops_reviews_about_me() returns the shop-side reviews about the CALLER once public
 * (shop_review_public, the real 20261105230819 body), with the shop's name and never the owner's id or name; nobody
 * else's, no buyer-side review, nothing still blind, nothing removed; anon cannot call it.
 *
 *   node src/test/pglite/shopsReviewsAboutMe.pglite.mjs                    # ALL PASS (migration 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/shopsReviewsAboutMe.pglite.mjs # RED: no reader exists
 *
 * Stubbed, and said so: require_feature no-op; seed_jobs_hidden_publicly false; auth.uid() from a setting.
 */
import os from "node:os";
import { readFileSync } from "node:fs";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG_DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const THIS = process.env.MIGRATION_PATH ?? MIG_DIR + "20261206172427_shops_reviews_about_me.sql";
const skip = process.env.NEW_MIGRATION === "skip";
let failures = 0;
const check = (ok, name, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${!ok && detail ? `  (${detail})` : ""}`); if (!ok) failures++; };
const U = (n) => `5a0b5a11-0000-0000-0000-${String(n).padStart(12, "0")}`;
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
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $f$ SELECT nullif(current_setting('test.uid', true), '')::uuid $f$;
CREATE TABLE public.shops (id uuid PRIMARY KEY, owner_id uuid, name text);
CREATE TABLE public.shop_orders (id uuid PRIMARY KEY, shop_id uuid, buyer_id uuid, handed_over_at timestamptz);
CREATE TABLE public.shop_reviews (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid, shop_id uuid, reviewer_id uuid,
  reviewee_id uuid, reviewer_side text, stars smallint, comment text, removed_at timestamptz, is_seed boolean DEFAULT false,
  created_at timestamptz DEFAULT now(), UNIQUE (order_id, reviewer_side));
CREATE FUNCTION public.require_feature(text) RETURNS void LANGUAGE sql AS 'SELECT';
CREATE FUNCTION public.seed_jobs_hidden_publicly() RETURNS boolean LANGUAGE sql AS 'SELECT false';
-- Supabase's default: new functions are executable by anon and authenticated until revoked.
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO anon, authenticated;
`);
await db.exec(fnFrom("20261105230819_shops_reviews_and_rating.sql", "shop_review_public"));
if (!skip) {
  const mig = readFileSync(THIS, "utf8");
  for (let k = 1; k <= 3; k++) {
    let err = null;
    try { await db.exec(mig); } catch (e) { err = e.message; }
    check(!err, `migration applies (run ${k})`, err ?? "");
  }
}
await db.exec(`GRANT USAGE ON SCHEMA auth TO authenticated, anon; GRANT EXECUTE ON FUNCTION auth.uid() TO authenticated, anon;`);
const SHOP = U(10), OWNER = U(1), BUYER = U(2), OTHER = U(3);
const OLD = U(20), FRESH = U(21), BOTH = U(22), GONE = U(23), OTHERS = U(24);
await db.exec(`
INSERT INTO public.shops VALUES ('${SHOP}', '${OWNER}', 'Bayou Bakes');
INSERT INTO public.shop_orders VALUES
  ('${OLD}', '${SHOP}', '${BUYER}', now() - interval '20 days'),
  ('${FRESH}', '${SHOP}', '${BUYER}', now() - interval '2 days'),
  ('${BOTH}', '${SHOP}', '${BUYER}', now() - interval '2 days'),
  ('${GONE}', '${SHOP}', '${BUYER}', now() - interval '20 days'),
  ('${OTHERS}', '${SHOP}', '${OTHER}', now() - interval '20 days');
INSERT INTO public.shop_reviews (order_id, shop_id, reviewer_id, reviewee_id, reviewer_side, stars, comment, removed_at, created_at) VALUES
  ('${OLD}', '${SHOP}', '${OWNER}', '${BUYER}', 'shop', 5, 'Easy pickup, thanks', NULL, now() - interval '19 days'),
  ('${FRESH}', '${SHOP}', '${OWNER}', '${BUYER}', 'shop', 2, 'still blind', NULL, now() - interval '1 day'),
  ('${BOTH}', '${SHOP}', '${OWNER}', '${BUYER}', 'shop', 4, 'both reviewed', NULL, now() - interval '1 hour'),
  ('${BOTH}', '${SHOP}', '${BUYER}', '${OWNER}', 'buyer', 3, 'my words about the shop', NULL, now() - interval '1 hour'),
  ('${GONE}', '${SHOP}', '${OWNER}', '${BUYER}', 'shop', 1, 'removed', now(), now() - interval '19 days'),
  ('${OTHERS}', '${SHOP}', '${OWNER}', '${OTHER}', 'shop', 5, 'about someone else', NULL, now() - interval '19 days');
`);
const as = async (role, uid) => {
  await db.exec(`SET test.uid = '${uid ?? ""}'; SET ROLE ${role};`);
  try { return { rows: (await db.query(`SELECT * FROM public.shops_reviews_about_me()`)).rows }; }
  catch (e) { return { err: e.message }; } finally { await db.exec(`RESET ROLE; SET test.uid = '';`); }
};
const mine = await as("authenticated", BUYER);
const words = (mine.rows ?? []).map((r) => r.comment);
check(words.length === 2 && words[0] === "both reviewed" && words[1] === "Easy pickup, thanks",
  "SHO-415 the buyer gets the shop's public reviews of them, newest first", JSON.stringify(mine));
check((mine.rows ?? []).every((r) => r.shop_name === "Bayou Bakes" && typeof r.id === "string"), "each row names the shop and carries the review id (Report)");
check(!JSON.stringify(mine).includes(OWNER), "the owner's id never comes back");
check(!words.includes("still blind"), "a review still blind (one side, under 14 days) stays hidden");
check(!words.includes("removed"), "a removed review stays hidden");
check(!words.includes("my words about the shop"), "the buyer's own review of the shop is not 'about you'");
check(!words.includes("about someone else"), "another buyer's review never comes back");
const owner = await as("authenticated", OWNER);
check((owner.rows ?? []).length === 0 && !owner.err, "the shop owner gets no buyer-side reviews here (their shop page has those)", JSON.stringify(owner));
const signedOut = await as("authenticated", null);
check(/not_authenticated/.test(signedOut.err ?? ""), "no caller: not_authenticated", JSON.stringify(signedOut));
const anon = await as("anon", BUYER);
check(/permission denied/.test(anon.err ?? ""), "anon cannot call it", JSON.stringify(anon));

console.log(failures ? `\n${failures} FAIL` : "\nALL PASS");
process.exit(failures ? 1 : 0);
