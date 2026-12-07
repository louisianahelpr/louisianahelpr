#!/usr/bin/env node
/**
 * PGlite proof for 20261206172033_shops_reviews_block_and_one_per_buyer.sql (fix queue 12-03 Q1-27):
 *   SHO-416 a block between the two sides of an order stops reviews: shops_leave_review refuses 'review_blocked' and
 *           shops_my_order_review says can_review false (either side blocked, either side reviewing); with no block
 *           both still work.
 *   SHO-417 shop_review_rating counts each buyer once (their latest public review): 3 reviews from one buyer give
 *           review_count 1 and no average; 3 buyers give an average; a deleted reviewer's review counts on its own.
 *
 *   node src/test/pglite/shopsReviewsBlockAndOnePerBuyer.pglite.mjs                    # ALL PASS (migration 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/shopsReviewsBlockAndOnePerBuyer.pglite.mjs # RED: the old bodies
 *
 * Real: are_users_blocked (20260926034721, party-only rule), shop_review_public (20261105230819, seed clause stubbed),
 * shop_order_review_window_open (20261204071406). Stubbed, and said so: require_feature no-op; is_caller_banned false;
 * contact_leak_reason NULL; is_server_context false; auth.uid() from a setting.
 */
import os from "node:os";
import { readFileSync } from "node:fs";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG_DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const THIS = process.env.MIGRATION_PATH ?? MIG_DIR + "20261206172033_shops_reviews_block_and_one_per_buyer.sql";
const skip = process.env.NEW_MIGRATION === "skip";
let failures = 0;
const check = (ok, name, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${!ok && detail ? `  (${detail})` : ""}`); if (!ok) failures++; };
const U = (n) => `5a0b5a11-0000-0000-0000-${String(n).padStart(12, "0")}`;
function fnFrom(file, name) {
  const t = readFileSync(MIG_DIR + file, "utf8");
  const s = t.lastIndexOf(`CREATE OR REPLACE FUNCTION public.${name}(`);
  if (s < 0) throw new Error(`${name} not in ${file}`);
  const tag = t.slice(s).match(/\nAS (\$[a-z_]*\$)/)[1];
  const open = t.indexOf(`\nAS ${tag}`, s) + 4 + tag.length;
  return t.slice(s, t.indexOf(`\n${tag}`, open) + 1 + tag.length) + ";";
}
const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $f$ SELECT nullif(current_setting('test.uid', true), '')::uuid $f$;
CREATE TABLE public.shops (id uuid PRIMARY KEY, owner_id uuid);
CREATE TABLE public.shop_orders (id uuid PRIMARY KEY, shop_id uuid, buyer_id uuid, handed_over_at timestamptz,
  digital_access_revoked_at timestamptz, is_seed boolean DEFAULT false);
CREATE TABLE public.shop_handovers (order_id uuid PRIMARY KEY, problem_at timestamptz, confirmed_at timestamptz);
CREATE TABLE public.shop_reviews (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid, shop_id uuid, reviewer_id uuid,
  reviewee_id uuid, reviewer_side text, stars smallint, comment text, removed_at timestamptz, is_seed boolean DEFAULT false,
  created_at timestamptz DEFAULT now(), UNIQUE (order_id, reviewer_side));
CREATE TABLE public.user_blocks (blocker_id uuid, blocked_id uuid);
CREATE FUNCTION public.require_feature(text) RETURNS void LANGUAGE sql AS 'SELECT';
CREATE FUNCTION public.is_caller_banned() RETURNS boolean LANGUAGE sql AS 'SELECT false';
CREATE FUNCTION public.contact_leak_reason(text) RETURNS text LANGUAGE sql AS 'SELECT NULL::text';
CREATE FUNCTION public.is_server_context() RETURNS boolean LANGUAGE sql AS 'SELECT false';
CREATE FUNCTION public.seed_jobs_hidden_publicly() RETURNS boolean LANGUAGE sql AS 'SELECT false';
`);
await db.exec(fnFrom("20260926034721_are_users_blocked_party_only.sql", "are_users_blocked"));
await db.exec(fnFrom("20261105230819_shops_reviews_and_rating.sql", "shop_review_public"));
await db.exec(fnFrom("20261204071406_shops_reviews_mine_window_and_sent_line.sql", "shop_order_review_window_open"));
// The bodies before this migration (each one's newest CREATE).
await db.exec(fnFrom("20261105230819_shops_reviews_and_rating.sql", "shop_review_rating"));
await db.exec(fnFrom("20261204071406_shops_reviews_mine_window_and_sent_line.sql", "shops_leave_review"));
await db.exec(fnFrom("20261204071406_shops_reviews_mine_window_and_sent_line.sql", "shops_my_order_review"));
if (!skip) {
  const mig = readFileSync(THIS, "utf8");
  for (let k = 1; k <= 3; k++) {
    let err = null;
    try { await db.exec(mig); } catch (e) { err = e.message; }
    check(!err, `migration applies (run ${k})`, err ?? "");
  }
}
await db.exec(`GRANT USAGE ON SCHEMA auth TO authenticated; GRANT EXECUTE ON FUNCTION auth.uid() TO authenticated;
GRANT EXECUTE ON FUNCTION public.shops_leave_review(uuid, integer, text), public.shops_my_order_review(uuid) TO authenticated;`);

const SHOP = U(10), OWNER = U(1), BUYER = U(2), B2 = U(3), B3 = U(4), FRIEND = U(5);
const O1 = U(20), O2 = U(21), O3 = U(22);
await db.exec(`
INSERT INTO public.shops VALUES ('${SHOP}', '${OWNER}');
INSERT INTO public.shop_orders (id, shop_id, buyer_id, handed_over_at) VALUES
  ('${O1}', '${SHOP}', '${BUYER}', now() - interval '2 days'),
  ('${O2}', '${SHOP}', '${BUYER}', now() - interval '2 days'),
  ('${O3}', '${SHOP}', '${B2}', now() - interval '2 days');
`);
const as = async (uid, sql, params) => {
  await db.exec(`SET test.uid = '${uid ?? ""}'; SET ROLE authenticated;`);
  try { return { v: (await db.query(sql, params)).rows[0]?.v }; }
  catch (e) { return { err: e.message }; } finally { await db.exec(`RESET ROLE; SET test.uid = '';`); }
};
const myRev = (uid, o) => as(uid, `SELECT public.shops_my_order_review($1) AS v`, [o]);
const leave = (uid, o) => as(uid, `SELECT public.shops_leave_review($1, 1, 'mean') AS v`, [o]);

// SHO-416: the buyer blocked the shop owner.
await db.exec(`INSERT INTO public.user_blocks VALUES ('${BUYER}', '${OWNER}')`);
let m = await myRev(BUYER, O1);
check(m.v?.can_review === false, "SHO-416 the blocker (buyer) sees can_review false", JSON.stringify(m));
let l = await leave(BUYER, O1);
check(/review_blocked/.test(l.err ?? ""), "SHO-416 the blocker's review is refused review_blocked", JSON.stringify(l));
m = await myRev(OWNER, O1);
check(m.v?.can_review === false, "SHO-416 the blocked side (shop) sees can_review false", JSON.stringify(m));
l = await leave(OWNER, O1);
check(/review_blocked/.test(l.err ?? ""), "SHO-416 the blocked shop's retaliation review is refused", JSON.stringify(l));
const none = await db.query(`SELECT count(*)::int AS n FROM public.shop_reviews WHERE order_id = '${O1}'`);
check(none.rows[0].n === 0, "SHO-416 nothing was written across the block");
// No block between B2 and the owner: reviews still work.
m = await myRev(B2, O3);
check(m.v?.can_review === true, "SHO-416 with no block can_review stays true", JSON.stringify(m));
l = await leave(B2, O3);
check(!l.err && typeof l.v === "string", "SHO-416 with no block the review saves", JSON.stringify(l));
// Lifting the block reopens it.
await db.exec(`DELETE FROM public.user_blocks`);
l = await leave(BUYER, O1);
check(!l.err, "SHO-416 once the block is lifted the review saves", JSON.stringify(l));

// SHO-417: one buyer, three public reviews (direct rows, all past the 14-day blind window).
await db.exec(`
DELETE FROM public.shop_reviews;
UPDATE public.shop_orders SET handed_over_at = now() - interval '20 days';
INSERT INTO public.shop_orders (id, shop_id, buyer_id, handed_over_at) VALUES
  ('${U(30)}', '${SHOP}', '${FRIEND}', now() - interval '20 days'), ('${U(31)}', '${SHOP}', '${FRIEND}', now() - interval '20 days'),
  ('${U(32)}', '${SHOP}', '${FRIEND}', now() - interval '20 days');
INSERT INTO public.shop_reviews (order_id, shop_id, reviewer_id, reviewer_side, stars, created_at) VALUES
  ('${U(30)}', '${SHOP}', '${FRIEND}', 'buyer', 5, now() - interval '3 days'),
  ('${U(31)}', '${SHOP}', '${FRIEND}', 'buyer', 5, now() - interval '2 days'),
  ('${U(32)}', '${SHOP}', '${FRIEND}', 'buyer', 4, now() - interval '1 day');
`);
const rating = async () => (await db.query(`SELECT rating::text AS rating, review_count FROM public.shop_review_rating('${SHOP}')`)).rows[0];
let r = await rating();
check(r.review_count === 1 && r.rating === null, "SHO-417 three reviews from one buyer give review_count 1 and no average", JSON.stringify(r));
await db.exec(`
INSERT INTO public.shop_reviews (order_id, shop_id, reviewer_id, reviewer_side, stars, created_at) VALUES
  ('${O2}', '${SHOP}', '${BUYER}', 'buyer', 2, now() - interval '1 day'),
  ('${O3}', '${SHOP}', '${B2}', 'buyer', 3, now() - interval '1 day');
`);
r = await rating();
check(r.review_count === 3 && r.rating === "3.0", "SHO-417 three buyers: count 3, average of each buyer's latest (4, 2, 3 = 3.0)", JSON.stringify(r));
// Two reviews whose reviewers deleted their accounts count as two, never merged.
await db.exec(`
INSERT INTO public.shop_orders (id, shop_id, buyer_id, handed_over_at) VALUES
  ('${U(40)}', '${SHOP}', NULL, now() - interval '20 days'), ('${U(41)}', '${SHOP}', NULL, now() - interval '20 days');
INSERT INTO public.shop_reviews (order_id, shop_id, reviewer_id, reviewer_side, stars) VALUES
  ('${U(40)}', '${SHOP}', NULL, 'buyer', 5), ('${U(41)}', '${SHOP}', NULL, 'buyer', 5);
`);
r = await rating();
check(r.review_count === 5, "SHO-417 reviews from deleted accounts each count once", JSON.stringify(r));
// A removed latest review falls back to that buyer's latest PUBLIC one.
await db.exec(`UPDATE public.shop_reviews SET removed_at = now() WHERE order_id = '${U(32)}'`);
r = await rating();
check(r.review_count === 5 && r.rating === "4.0", "SHO-417 a removed review is skipped: the buyer's latest public one counts (5,2,3,5,5 = 4.0)", JSON.stringify(r));
const list = await db.query(`SELECT count(*)::int AS n FROM public.shop_reviews WHERE shop_id = '${SHOP}' AND reviewer_side = 'buyer' AND public.shop_review_public(id)`);
check(list.rows[0].n === 6, "SHO-417 every public review is still there for the list", String(list.rows[0].n));

console.log(failures ? `\n${failures} FAIL` : "\nALL PASS");
process.exit(failures ? 1 : 0);
