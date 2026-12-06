#!/usr/bin/env node
/**
 * PGlite proof for 20261204071406_shops_reviews_mine_window_and_sent_line.sql (fix queue 12-03 Q5-106):
 *   SHO-430 shops_shop_reviews marks the caller's own review ('mine' true) and nobody else's, never returning an id.
 *   SHO-428 shops_leave_review refuses review_window_closed past 30 days, with an open problem report, or with a
 *           chargeback; shops_my_order_review says can_review false the same way; inside the window it still works.
 *   SHO-436 shops_my_order_review's 'mine' carries 'public' and 'shows_on' (handover + 14 days).
 *
 *   node src/test/pglite/shopsReviewsMineWindow.pglite.mjs                    # ALL PASS (migration 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/shopsReviewsMineWindow.pglite.mjs # RED: the old bodies
 *
 * Stubbed, and said so: require_feature no-op; is_caller_banned false; contact_leak_reason NULL; shop_visible_to
 * true; declutter_names_hidden false; is_test_member false; member_display_name = full name; shop_review_rating
 * fixed; shop_review_public real (20261105230819 body, seed clause stubbed); auth.uid() from a setting.
 */
import os from "node:os";
import { readFileSync } from "node:fs";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG_DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const THIS = process.env.MIGRATION_PATH ?? MIG_DIR + "20261204071406_shops_reviews_mine_window_and_sent_line.sql";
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
CREATE TABLE public.profiles (user_id uuid PRIMARY KEY, full_name text, email_verified boolean DEFAULT true, ban_status text,
  anonymized_at timestamptz);
CREATE TABLE public.shops (id uuid PRIMARY KEY, owner_id uuid);
CREATE TABLE public.shop_orders (id uuid PRIMARY KEY, shop_id uuid, buyer_id uuid, handed_over_at timestamptz,
  digital_access_revoked_at timestamptz, is_seed boolean DEFAULT false);
CREATE TABLE public.shop_handovers (order_id uuid PRIMARY KEY, problem_at timestamptz, confirmed_at timestamptz);
CREATE TABLE public.shop_reviews (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid, shop_id uuid, reviewer_id uuid,
  reviewee_id uuid, reviewer_side text, stars smallint, comment text, removed_at timestamptz, is_seed boolean DEFAULT false,
  created_at timestamptz DEFAULT now(), UNIQUE (order_id, reviewer_side));
CREATE FUNCTION public.require_feature(text) RETURNS void LANGUAGE sql AS 'SELECT';
CREATE FUNCTION public.is_caller_banned() RETURNS boolean LANGUAGE sql AS 'SELECT false';
CREATE FUNCTION public.contact_leak_reason(text) RETURNS text LANGUAGE sql AS 'SELECT NULL::text';
CREATE FUNCTION public.shop_visible_to(uuid, uuid) RETURNS boolean LANGUAGE sql AS 'SELECT true';
CREATE FUNCTION public.declutter_names_hidden(uuid, uuid) RETURNS boolean LANGUAGE sql AS 'SELECT false';
CREATE FUNCTION public.is_test_member(uuid) RETURNS boolean LANGUAGE sql AS 'SELECT false';
CREATE FUNCTION public.declutter_member_out(uuid) RETURNS boolean LANGUAGE sql AS 'SELECT false';
CREATE FUNCTION public.member_under_18(uuid) RETURNS boolean LANGUAGE sql AS 'SELECT false';
CREATE FUNCTION public.member_display_name(text) RETURNS text LANGUAGE sql AS 'SELECT $1';
CREATE FUNCTION public.seed_jobs_hidden_publicly() RETURNS boolean LANGUAGE sql AS 'SELECT false';
CREATE FUNCTION public.shop_review_rating(uuid) RETURNS TABLE (rating numeric, review_count int) LANGUAGE sql AS 'SELECT NULL::numeric, 1';
`);
await db.exec(fnFrom("20261105230819_shops_reviews_and_rating.sql", "shop_review_public"));
if (skip) {
  await db.exec(fnFrom("20261105230819_shops_reviews_and_rating.sql", "shops_leave_review"));
  await db.exec(fnFrom("20261105230819_shops_reviews_and_rating.sql", "shops_my_order_review"));
  await db.exec(fnFrom("20261112201612_shops_review_first_name.sql", "shops_shop_reviews"));
  await db.exec(`GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO authenticated;`);
} else {
  const mig = readFileSync(THIS, "utf8");
  for (let k = 1; k <= 3; k++) {
    let err = null;
    try { await db.exec(mig); } catch (e) { err = e.message; }
    check(!err, `migration applies (run ${k})`, err ?? "");
  }
}
await db.exec(`GRANT USAGE ON SCHEMA auth TO authenticated; GRANT EXECUTE ON FUNCTION auth.uid() TO authenticated;`);
const SHOP = U(10), OWNER = U(1), BUYER = U(2), OTHER = U(3);
const FRESH = U(20), OLD = U(21), PROBLEM = U(22), CHARGEBACK = U(23), SETTLED = U(24), PUBLICO = U(25);
await db.exec(`
INSERT INTO public.profiles (user_id, full_name) VALUES ('${BUYER}', 'Ann'), ('${OTHER}', 'Bea');
INSERT INTO public.shops VALUES ('${SHOP}', '${OWNER}');
INSERT INTO public.shop_orders (id, shop_id, buyer_id, handed_over_at, digital_access_revoked_at) VALUES
  ('${FRESH}', '${SHOP}', '${BUYER}', now() - interval '2 days', NULL),
  ('${OLD}', '${SHOP}', '${BUYER}', now() - interval '31 days', NULL),
  ('${PROBLEM}', '${SHOP}', '${BUYER}', now() - interval '2 days', NULL),
  ('${CHARGEBACK}', '${SHOP}', '${BUYER}', now() - interval '2 days', now()),
  ('${SETTLED}', '${SHOP}', '${BUYER}', now() - interval '2 days', NULL),
  ('${PUBLICO}', '${SHOP}', '${OTHER}', now() - interval '20 days', NULL);
INSERT INTO public.shop_handovers VALUES ('${PROBLEM}', now(), NULL), ('${SETTLED}', now() - interval '1 day', now());
INSERT INTO public.shop_reviews (order_id, shop_id, reviewer_id, reviewee_id, reviewer_side, stars, comment, created_at) VALUES
  ('${PUBLICO}', '${SHOP}', '${OTHER}', '${OWNER}', 'buyer', 4, 'by other', now() - interval '19 days');
`);
const as = async (uid, sql, params) => {
  await db.exec(`SET test.uid = '${uid ?? ""}'; SET ROLE authenticated;`);
  try { return { v: (await db.query(sql, params)).rows[0]?.v }; }
  catch (e) { return { err: e.message }; } finally { await db.exec(`RESET ROLE; SET test.uid = '';`); }
};
const myRev = (uid, o) => as(uid, `SELECT public.shops_my_order_review($1) AS v`, [o]);
const leave = (uid, o) => as(uid, `SELECT public.shops_leave_review($1, 5, 'nice') AS v`, [o]);

// SHO-428
check((await myRev(BUYER, FRESH)).v?.can_review === true, "SHO-428 inside 30 days: can_review true");
for (const [o, why] of [[OLD, "31 days after the handover"], [PROBLEM, "an open problem report"], [CHARGEBACK, "a chargeback"]]) {
  const m = await myRev(BUYER, o);
  check(m.v?.can_review === false, `SHO-428 can_review false with ${why}`, JSON.stringify(m));
  const l = await leave(BUYER, o);
  check(/review_window_closed/.test(l.err ?? ""), `SHO-428 leave refused with ${why}`, JSON.stringify(l));
}
check((await myRev(BUYER, SETTLED)).v?.can_review === true, "SHO-428 a settled problem reopens the window");
const ok = await leave(BUYER, FRESH);
check(!ok.err && typeof ok.v === "string", "SHO-428 a review inside the window still saves", JSON.stringify(ok));

// SHO-436
const sent = (await myRev(BUYER, FRESH)).v?.mine;
check(sent?.public === false, "SHO-436 a one-sided fresh review reads public false", JSON.stringify(sent));
const exp = (await db.query(`SELECT ((now() - interval '2 days' + interval '14 days') AT TIME ZONE 'America/Chicago')::date::text AS d`)).rows[0].d;
check(sent?.shows_on === exp, "SHO-436 shows_on is the handover + 14 days", `${sent?.shows_on} vs ${exp}`);
const pub = (await myRev(OTHER, PUBLICO)).v?.mine;
check(pub?.public === true, "SHO-436 a review past 14 days reads public true", JSON.stringify(pub));

// SHO-430
const page = await as(OTHER, `SELECT public.shops_shop_reviews($1) AS v`, [SHOP]);
const rows = page.v?.reviews ?? [];
check(rows.length === 1 && rows[0].mine === true, "SHO-430 the reviewer sees mine = true on their own review", JSON.stringify(page));
const other = await as(BUYER, `SELECT public.shops_shop_reviews($1) AS v`, [SHOP]);
check((other.v?.reviews ?? [])[0]?.mine === false, "SHO-430 another member sees mine = false", JSON.stringify(other));
check(!JSON.stringify(page.v).includes(OTHER), "SHO-430 the reviewer's id is never returned");

// The helper: NULL is false, and members cannot call it directly.
const nullRead = await db.query(`SELECT public.shop_order_review_window_open(NULL) AS v`).then((r) => r.rows[0]?.v, (e) => e.message);
check(nullRead === false, "window helper: NULL reads false", String(nullRead));
const direct = await as(BUYER, `SELECT public.shop_order_review_window_open($1) AS v`, [FRESH]);
check(!!direct.err, "window helper is not callable by members", JSON.stringify(direct));

console.log(failures ? `\n${failures} FAIL` : "\nALL PASS");
process.exit(failures ? 1 : 0);
