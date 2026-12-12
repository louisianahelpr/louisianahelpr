#!/usr/bin/env node
/**
 * PGlite proof for 20261212010000_declutter_q5_39_review_mine_and_other_side_gone.sql (fix queue 1203, packet Q5-39).
 *
 *   node src/test/pglite/q539ReviewMineGone.pglite.mjs                    # GREEN: applied 3x
 *   NEW_MIGRATION=skip FIX_MIGRATION=skip node ...                      # RED: the bodies before both
 *   FIX_MIGRATION=skip node src/test/pglite/q539ReviewMineGone.pglite.mjs # RED: without 20261212020404
 * (NEW_MIGRATION=skip alone is green: 20261212020404 restates 20261212010000's bodies, DEC-509/511 included.)
 *
 * DEC-509: declutter_visible_reviews marks the caller's own review `mine`, and only that one.
 * DEC-511: declutter_leave_review raises other_side_gone when the other person's id on the order is NULL.
 * Same harness and stubs as q434DeclutterReviewsBadges.pglite.mjs; the 12-08 migration is applied first.
 * land/ftud-1211: migrations apply in their real order: 12-08, 20261212001030 (FTUD-280/281), this one 3x, then
 * 20261212020404 3x, which restates this one's bodies with FTUD-280's offered-tags check and FTUD-281's response_text.
 * Without 20261212020404 (FIX_MIGRATION=skip) the later Q5-39 bodies drop both, and the FTUD checks below fail.
 * pglite is not a dependency (CLAUDE.md): loaded from ~/.lh-pglite (override with PGLITE_DIR).
 */
import { readFileSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIGDIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const read = (f) => readFileSync(f.startsWith("/") ? f : MIGDIR + f, "utf8");
const BASE = read("20261208040000_declutter_reviews_badges_close_and_notify.sql");
const NEW = read(process.env.MIGRATION_PATH ?? "20261212010000_declutter_q5_39_review_mine_and_other_side_gone.sql");
const FTUD = read("20261212001030_ftud_280_281_declutter_review_tags_and_reply.sql");
const FIX = read(process.env.FIX_PATH ?? "20261212020404_ftud_280_281_with_q5_39_reviews.sql");
const skip = process.env.NEW_MIGRATION === "skip";
const skipFix = process.env.FIX_MIGRATION === "skip";
if (skipFix) console.log("FIX_MIGRATION=skip: running WITHOUT 20261212020404 (expect FAILs)");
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

const SELLER = "a0000000-0000-4000-8000-000000000001";
const BUYER = "a0000000-0000-4000-8000-000000000002";
const BUYER2 = "a0000000-0000-4000-8000-000000000003";
const TESTER = "a0000000-0000-4000-8000-000000000004";
const TWIN = "a0000000-0000-4000-8000-000000000005"; // the seller's own second account (same phone)
const BLOCKER = "a0000000-0000-4000-8000-000000000006";
const BADGE = "a0000000-0000-4000-8000-000000000007"; // a seller for the on-time badge
const BADGE2 = "a0000000-0000-4000-8000-000000000008";

const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION auth.uid() TO anon, authenticated, service_role;

CREATE TYPE public.job_status AS ENUM ('open', 'accepted', 'in_progress', 'completed', 'cancelled');
CREATE TYPE public.job_category AS ENUM ('cleaning', 'yard');
CREATE TABLE public.jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), title text, category public.job_category DEFAULT 'yard', budget numeric DEFAULT 50,
  date_needed date DEFAULT (now() + interval '3 days')::date, start_time time, date_window_end date,
  location text DEFAULT 'Lafayette, LA', status public.job_status DEFAULT 'open', expires_at timestamptz, parent_job_id uuid,
  payment_status text DEFAULT 'escrow', customer_id uuid, helper_id uuid, offered_to_helper_id uuid, direct_offer_status text,
  credential_tier int DEFAULT 0, is_seed boolean DEFAULT false, pricing_mode text, urgent_fee numeric, is_group_job boolean DEFAULT false,
  helpers_needed int, helper_fee_flat_cents int, helper_fee_percent numeric, revision_count int, helper_arrived_at timestamptz,
  cancelled_by uuid, cancellation_reason text
);
CREATE TABLE public.group_job_helpers (job_id uuid, helper_id uuid, helper_arrived_at timestamptz);
CREATE TABLE public.helper_credentials (user_id uuid, status text);
CREATE TABLE public.profiles (user_id uuid PRIMARY KEY, auto_suspended_until timestamptz, under_13_blocked_at timestamptz, id uuid DEFAULT gen_random_uuid(), full_name text, avatar_url text, created_at timestamptz DEFAULT now(),
  handle text, show_in_search boolean, bio text, location text, skills text, portfolio_urls text[],
  is_licensed boolean, license_status text, is_insured boolean, insurance_status text, business_name text,
  email_verified boolean DEFAULT true, ban_status text, is_seed boolean DEFAULT false, anonymized_at timestamptz,
  idv_status text, stripe_account_id text, background_check_status text);
CREATE TABLE public.profile_handles_retired (handle text, user_id uuid);
CREATE TABLE public.ban_settlement_queue (user_id uuid, review_state text);
CREATE TABLE public.user_blocks (id uuid DEFAULT gen_random_uuid() PRIMARY KEY, blocker_id uuid NOT NULL, blocked_id uuid NOT NULL);
CREATE TABLE public.declutter_items (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), seller_id uuid, title text,
  current_price_cents int DEFAULT 500, area_label text, live_at timestamptz DEFAULT now(), created_at timestamptz DEFAULT now(),
  status text DEFAULT 'live', seller_hidden boolean DEFAULT false, is_seed boolean DEFAULT false);
CREATE TABLE public.declutter_item_photos (id uuid, item_id uuid, position int);
CREATE TABLE public.declutter_orders (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), seller_id uuid, buyer_id uuid, status text,
  handed_over_at timestamptz, closed_at timestamptz, is_seed boolean DEFAULT false);
CREATE TABLE public.declutter_cart_items (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid, item_id uuid, price_cents int,
  created_at timestamptz DEFAULT now());
CREATE TABLE public.declutter_refunds (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), refund_cents int, status text);
CREATE TABLE public.declutter_refund_requests (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid UNIQUE, status text, refund_id uuid);
CREATE TABLE public.declutter_strikes (user_id uuid, offender_side text, reason text, removed_at timestamptz, given_at timestamptz);
CREATE TABLE public.notifications (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, type text, title text, message text, link text);
-- Stub-only (not a real table): the p_other each declutter_notify call got, kept beside its notice row so the real
-- notifications columns stay the real ones (pgliteNotificationsFixtureIsReal).
CREATE TABLE public.stub_notify_other (notification_id uuid, other uuid);
-- Stubs, said so: the full refund is the order's one line price; notices land as written (declutter_notify's writer
-- is tested on its own); features are on; no caller is banned; no contact details in a comment.
CREATE FUNCTION public.declutter_full_refund_cents(o uuid) RETURNS integer LANGUAGE sql AS $$ SELECT coalesce((SELECT sum(price_cents)::int FROM public.declutter_cart_items WHERE order_id = o), 0) $$;
CREATE FUNCTION public.declutter_notify(u uuid, ty text, ti text, m text, l text, oth uuid DEFAULT NULL) RETURNS void LANGUAGE sql
  AS $$ WITH n AS (INSERT INTO public.notifications (user_id, type, title, message, link) VALUES (u, ty, ti, m, l) RETURNING id)
        INSERT INTO public.stub_notify_other (notification_id, other) SELECT id, oth FROM n $$;
CREATE FUNCTION public.require_feature(k text) RETURNS void LANGUAGE sql AS $$ SELECT $$;
CREATE FUNCTION public.seed_hidden_for(u uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT true $$;
CREATE FUNCTION public.is_caller_banned() RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
CREATE FUNCTION public.contact_leak_reason(t text) RETURNS text LANGUAGE sql AS $$ SELECT NULL::text $$;
CREATE FUNCTION public.declutter_review_tags_for(p_side text) RETURNS text[] LANGUAGE sql AS $$ SELECT ARRAY['friendly','on_time']::text[] $$;
CREATE FUNCTION public.declutter_order_side(b uuid, s uuid, u uuid) RETURNS text LANGUAGE sql
  AS $$ SELECT CASE WHEN u = b THEN 'buyer' WHEN u = s THEN 'seller' END $$;
CREATE TABLE public.declutter_reviews (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid, reviewer_id uuid, reviewee_id uuid,
  reviewer_side text, stars smallint, comment text, tags text[] NOT NULL DEFAULT '{}', is_seed boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(), removed_at timestamptz, UNIQUE (order_id, reviewer_side));
CREATE TABLE public.feature_switches (key text, audience text);
CREATE TABLE public.reviews (rating int, feedback text, tags text[], created_at timestamptz DEFAULT now(), response_text text,
  response_at timestamptz, reviewer_id uuid, reviewee_id uuid, job_id uuid, status text, feedback_visible_at timestamptz);
CREATE TABLE public.declutter_wanted (id uuid DEFAULT gen_random_uuid(), what text, category text, max_price_cents int,
  created_at timestamptz DEFAULT now(), user_id uuid, status text DEFAULT 'open', public boolean DEFAULT true,
  removed_at timestamptz, expires_at timestamptz DEFAULT now() + interval '7 days', is_seed boolean DEFAULT false);
CREATE FUNCTION public.mask_job_location(l text) RETURNS text LANGUAGE sql AS $$ SELECT l $$;
CREATE FUNCTION public.declutter_member_out(u uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
CREATE FUNCTION public.declutter_seller_out(u uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
CREATE FUNCTION public.declutter_seller_hidden(u uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
CREATE FUNCTION public.declutter_open_to_guests() RETURNS boolean LANGUAGE sql AS $$ SELECT true $$;
CREATE FUNCTION public.member_under_18(u uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
CREATE FUNCTION public.is_test_member(u uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT u = '${TESTER}'::uuid $$;
CREATE FUNCTION public.profile_review_same_person(a uuid, b uuid) RETURNS boolean LANGUAGE sql
  AS $$ SELECT (a = '${TWIN}'::uuid AND b = '${SELLER}'::uuid) OR (a = '${SELLER}'::uuid AND b = '${TWIN}'::uuid) $$;
CREATE FUNCTION public.member_display_name(n text) RETURNS text LANGUAGE sql AS $$ SELECT n $$;
CREATE FUNCTION public.review_text(f text, t text[]) RETURNS text LANGUAGE sql AS $$ SELECT f $$;
CREATE FUNCTION public.seed_hidden_from_caller() RETURNS boolean LANGUAGE sql AS $$ SELECT true $$;
`);
await db.exec(cut("20261114234033_guests_read_masked_job_text.sql", "mask_guest_contact"));
await db.exec(cut("20261005184940_offer_deadline_before_start.sql", "job_offer_cutoff"));
// The real stats read the seller card counts from (newest definition).
await db.exec(cut("20261105171508_public_profile_stats_same_person.sql", "get_public_profile_stats"));

await db.exec(cut("20261112010100_declutter_names_hidden_across_block_or_ban.sql", "declutter_names_hidden"));
await db.exec(cut("20261028210552_declutter_sale_notices_name_inline.sql", "declutter_order_items_named"));
await db.exec(cut("20261105171508_public_profile_stats_same_person.sql", "get_public_profile_stats"));
await db.exec(cut("20261103055505_declutter_shops_homes_messages_not_found_is_404.sql", "declutter_leave_review"));
await db.exec(cut("20261102040000_declutter_review_report.sql", "declutter_visible_reviews"));
await db.exec(cut("20261108001932_last_active_band_and_seller_badge_blocks.sql", "declutter_seller_sold_count"));
await db.exec(cut("20261108001932_last_active_band_and_seller_badge_blocks.sql", "declutter_seller_on_time_handovers"));
await db.exec(cut("20261206142829_public_profile_declutter_reviews.sql", "public_profile_by_handle"));
await db.exec(`GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO authenticated, anon;
  GRANT SELECT, INSERT, UPDATE ON ALL TABLES IN SCHEMA public TO authenticated, anon;`);

await db.exec(BASE);
await db.exec(FTUD);
let applied = 0;
if (!skip) {
  for (let i = 0; i < 3; i++) {
    await db.exec(NEW);
    applied++;
  }
}
check("the migration applies three times", skip || applied === 3, `applied ${applied}`);
let fixApplied = 0;
if (!skipFix) {
  for (let i = 0; i < 3; i++) {
    await db.exec(FIX);
    fixApplied++;
  }
}
check("20261212020404 applies three times", skipFix || fixApplied === 3, `applied ${fixApplied}`);
for (const [u, name] of [[SELLER, "Sally S."], [BUYER, "Bea B."], [BUYER2, "Bo B."], [TESTER, "Tess T."], [TWIN, "Sally T."],
  [BLOCKER, "Blake B."], [BADGE, "Gus G."], [BADGE2, "Hal H."]]) {
  await db.query(`INSERT INTO public.profiles (user_id, full_name, handle) VALUES ($1, $2, $3)`, [u, name, name.split(" ")[0].toLowerCase()]);
}
await db.query(`INSERT INTO public.user_blocks (blocker_id, blocked_id) VALUES ($1, $2)`, [BLOCKER, SELLER]);

async function order({ seller = SELLER, buyer = BUYER, days = 20, seed = false, price = 500, title = "Lamp" } = {}) {
  const id = (await db.query(`INSERT INTO public.declutter_orders (seller_id, buyer_id, status, handed_over_at, closed_at, is_seed)
    VALUES ($1, $2, 'handed_over', now() - make_interval(days => $3), now() - make_interval(days => $3), $4) RETURNING id`,
    [seller, buyer, days, seed])).rows[0].id;
  const item = (await db.query(`INSERT INTO public.declutter_items (seller_id, title) VALUES ($1, $2) RETURNING id`, [seller, title])).rows[0].id;
  await db.query(`INSERT INTO public.declutter_cart_items (order_id, item_id, price_cents) VALUES ($1, $2, $3)`, [id, item, price]);
  return id;
}
async function refund(o, cents) {
  const f = (await db.query(`INSERT INTO public.declutter_refunds (refund_cents, status) VALUES ($1, 'succeeded') RETURNING id`, [cents])).rows[0].id;
  await db.query(`INSERT INTO public.declutter_refund_requests (order_id, status, refund_id) VALUES ($1, 'agreed', $2)`, [o, f]);
}
async function review(o, { by = BUYER, about = SELLER, side = "buyer", stars = 5, comment = null } = {}) {
  await db.query(`INSERT INTO public.declutter_reviews (order_id, reviewer_id, reviewee_id, reviewer_side, stars, comment)
    VALUES ($1, $2, $3, $4, $5, $6)`, [o, by, about, side, stars, comment]);
}
async function as(sub, sql) {
  await db.exec(`RESET ROLE; SET request.jwt.claim.sub = '${sub ?? ""}'; SET ROLE ${sub ? "authenticated" : "anon"};`);
  try {
    return { rows: (await db.query(sql)).rows };
  } catch (e) {
    return { error: e.message };
  } finally {
    await db.exec(`RESET ROLE;`);
  }
}
const leave = (sub, o) => as(sub, `SELECT public.declutter_leave_review('${o}', 4, 'Good', '{}') AS id`);


const o1 = await order({ days: 20 });
await review(o1, { by: BUYER, about: SELLER, side: "buyer", stars: 5, comment: "Great" });
await review(o1, { by: SELLER, about: BUYER, side: "seller", stars: 4, comment: "Nice" });
const o2 = await order({ buyer: BUYER2, days: 20 });
await review(o2, { by: BUYER2, about: SELLER, side: "buyer", stars: 3, comment: "Fine" });
const asBuyer = await as(BUYER, `SELECT * FROM public.declutter_visible_reviews('${SELLER}')`);
const mineRows = (asBuyer.rows ?? []).filter((x) => x.mine === true);
const otherRows = (asBuyer.rows ?? []).filter((x) => x.mine === false);
check("DEC-509: the writer's own review is marked mine", mineRows.length === 1 && mineRows[0].comment === "Great", asBuyer.error ?? JSON.stringify(asBuyer.rows));
check("DEC-509: someone else's review is not mine", otherRows.length === 1 && otherRows[0].comment === "Fine", asBuyer.error ?? "");
const asSeller = await as(SELLER, `SELECT * FROM public.declutter_visible_reviews('${SELLER}')`);
check("DEC-509: the reviewee sees none as mine", (asSeller.rows ?? []).length === 2 && (asSeller.rows ?? []).every((x) => x.mine === false), asSeller.error ?? "");

const gone = await order({ days: 3 });
await db.query(`UPDATE public.declutter_orders SET seller_id = NULL WHERE id = $1`, [gone]);
const rg = await leave(BUYER, gone);
check("DEC-511: a review about a deleted account is refused", /other_side_gone/.test(rg.error ?? ""), rg.error ?? JSON.stringify(rg.rows));
const none = (await db.query(`SELECT count(*)::int AS n FROM public.declutter_reviews WHERE order_id = $1`, [gone])).rows[0].n;
check("DEC-511: and nothing is saved", none === 0, `rows ${none}`);
const fine = await order({ days: 3 });
const rf = await leave(BUYER, fine);
check("DEC-511: a normal review still goes through", !!rf.rows?.[0]?.id, rf.error ?? "");


// FTUD-280/281 survive Q5-39 (20261212020404).
const anon = await as(null, `SELECT public.declutter_visible_reviews('${SELLER}')`);
check("visible reviews: anon still has no EXECUTE", /permission denied/.test(anon.error ?? ""), anon.error ?? JSON.stringify(anon.rows));
await db.query(`UPDATE public.declutter_reviews SET response_text = 'Thank you', response_at = now() WHERE order_id = $1 AND reviewer_side = 'buyer'`, [o1]);
const withReply = await as(BUYER, `SELECT * FROM public.declutter_visible_reviews('${SELLER}')`);
const great = (withReply.rows ?? []).find((x) => x.comment === "Great");
check("FTUD-281: the reviewee's public reply rides along with mine", great?.response_text === "Thank you" && great?.mine === true,
  withReply.error ?? JSON.stringify(withReply.rows));
const retired = await as(SELLER, `SELECT public.declutter_leave_review('${fine}', 4, 'Good', '{on_time}') AS id`);
check("FTUD-280: a retired tag is refused on a new review", /invalid_tags/.test(retired.error ?? ""), retired.error ?? JSON.stringify(retired.rows));
const offered = await as(SELLER, `SELECT public.declutter_leave_review('${fine}', 4, 'Good', '{friendly}') AS id`);
check("FTUD-280: an offered tag goes through", !!offered.rows?.[0]?.id, offered.error ?? "");
const gone2 = await order({ days: 3 });
await db.query(`UPDATE public.declutter_orders SET buyer_id = NULL WHERE id = $1`, [gone2]);
const rg2 = await as(SELLER, `SELECT public.declutter_leave_review('${gone2}', 4, 'Good', '{friendly}') AS id`);
check("DEC-511 kept by 20261212020404: a review of a deleted buyer is refused", /other_side_gone/.test(rg2.error ?? ""), rg2.error ?? JSON.stringify(rg2.rows));

console.log(failures ? `${failures} FAILED` : "ALL PASS");
process.exit(failures ? 1 : 0);
