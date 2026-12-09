#!/usr/bin/env node
/**
 * PGlite proof for 20261208040000_declutter_reviews_badges_close_and_notify.sql (fix queue 12-03, packet Q4-34).
 *
 *   node src/test/pglite/q434DeclutterReviewsBadges.pglite.mjs                    # GREEN: applied 3x
 *   NEW_MIGRATION=skip node src/test/pglite/q434DeclutterReviewsBadges.pglite.mjs # RED: the bodies before it
 *
 * DEC-497: declutter_leave_review takes a review on day 13 after the handover and refuses it on day 15.
 * DEC-498: declutter_visible_reviews, get_public_profile_stats and public_profile_by_handle leave out a sale refunded in
 *   full (a part refund still counts); the list also leaves out test and same-person reviews; leave_review refuses a
 *   review on a sale refunded in full.
 * DEC-499: declutter_seller_sold_count and declutter_seller_on_time_handovers skip test data, test buyers, the seller's
 *   own second account and a sale refunded in full; a free handover still counts toward the on-time badge.
 * DEC-496 part 1 / FTU-0426: a review tells the person it is about; skipped for a test member and a blocked pair.
 *
 * The "before" bodies are cut from each function's newest definition before this migration. Real: declutter_names_hidden,
 * declutter_order_items_named. Stubbed (said in the SQL below): is_test_member, profile_review_same_person,
 * member_display_name, declutter_full_refund_cents (the order's line prices), declutter_notify (writes the row as given),
 * require_feature, seed_hidden_for, is_caller_banned, contact_leak_reason, declutter_review_tags_for, declutter_order_side.
 * pglite is not a dependency (CLAUDE.md): loaded from ~/.lh-pglite (override with PGLITE_DIR).
 */
import { readFileSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIGDIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const read = (f) => readFileSync(f.startsWith("/") ? f : MIGDIR + f, "utf8");
const NEW = read(process.env.MIGRATION_PATH ?? "20261208040000_declutter_reviews_badges_close_and_notify.sql");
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
CREATE FUNCTION public.declutter_review_tags_for(s text) RETURNS text[] LANGUAGE sql AS $$ SELECT ARRAY['friendly','on_time']::text[] $$;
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

let applied = 0;
if (!skip) {
  for (let i = 0; i < 3; i++) {
    await db.exec(NEW);
    applied++;
  }
}
check("the migration applies three times", skip || applied === 3, `applied ${applied}`);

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

// ── DEC-497: the window closes 14 days after the handover ──
const d13 = await order({ days: 13 });
const d15 = await order({ days: 15 });
let r = await leave(BUYER, d13);
check("DEC-497: a review on day 13 is taken", !!r.rows?.[0]?.id, r.error);
r = await leave(BUYER, d15);
check("DEC-497: a review on day 15 is refused as review_window_closed", /review_window_closed/.test(r.error ?? ""), r.error ?? "taken");

// ── DEC-498: a sale refunded in full takes no review; a part refund still does ──
const full = await order({ days: 2 });
await refund(full, 500);
const part = await order({ days: 2 });
await refund(part, 200);
r = await leave(BUYER, full);
check("DEC-498: a review on a sale refunded in full is refused as sale_refunded", /sale_refunded/.test(r.error ?? ""), r.error ?? "taken");
r = await leave(BUYER, part);
check("DEC-498: a review on a part-refunded sale is taken", !!r.rows?.[0]?.id, r.error);

// Reviews about SELLER that are already public (20 days old): one counted, and one each left out.
const ok1 = await order({ buyer: BUYER2 });
await review(ok1, { by: BUYER2, comment: "counted" });
const refunded = await order({ buyer: BUYER2 });
await review(refunded, { by: BUYER2, stars: 1, comment: "refunded in full" });
await refund(refunded, 500);
const twin = await order({ buyer: TWIN });
await review(twin, { by: TWIN, comment: "twin" });
const tester = await order({ buyer: TESTER });
await review(tester, { by: TESTER, comment: "tester" });

const list = (await as(BUYER2, `SELECT comment FROM public.declutter_visible_reviews('${SELLER}')`)).rows?.map((x) => x.comment) ?? [];
check("DEC-498: the review list shows the counted review", list.includes("counted"), JSON.stringify(list));
for (const c of ["refunded in full", "twin", "tester"]) {
  check(`DEC-498: the review list leaves out the ${c} review`, !list.includes(c), JSON.stringify(list));
}
const stats = (await db.query(`SELECT review_count FROM public.get_public_profile_stats(ARRAY['${SELLER}'::uuid])`)).rows[0]?.review_count;
// Counted for SELLER: ok1 + d13 (BUYER's, but 13 days old and one-sided: still blind) => only ok1. part's review is blind too.
check("DEC-498: the star rating leaves out a sale refunded in full (1 counted)", stats === 1, `count ${stats}`);
const page = (await as(BUYER2, `SELECT public.public_profile_by_handle('sally') AS p`)).rows?.[0]?.p?.declutter;
check("DEC-498: /u's Declutter reviews match the star rating", page?.review_total === stats, `page ${page?.review_total}, card ${stats}`);

// ── DEC-499: "N sold" and the on-time badge ──
// SELLER's paid handed-over lines: d13, d15, full(refunded), part, ok1, refunded(refunded), twin, tester = 8 before.
const sold = (await as(BUYER2, `SELECT public.declutter_seller_sold_count('${SELLER}') AS n`)).rows?.[0]?.n;
check("DEC-499: N sold skips refunded-in-full, same-person and test-buyer sales (4 of 8)", sold === 4, `sold ${sold}`);
check("DEC-499: /u's N sold matches", page?.sold === 4, `page ${page?.sold}`);
await order({ seller: SELLER, buyer: BUYER2, seed: true });
const sold2 = (await as(BUYER2, `SELECT public.declutter_seller_sold_count('${SELLER}') AS n`)).rows?.[0]?.n;
check("DEC-499: a test order is not sold", sold2 === 4, `sold ${sold2}`);
// BADGE: 4 real handovers (one free) + one to their own second account => not 5.
for (const b of [BUYER, BUYER2, BUYER, BUYER2]) await order({ seller: BADGE, buyer: b, days: 30, price: b === BUYER ? 0 : 500 });
await db.exec(`CREATE OR REPLACE FUNCTION public.profile_review_same_person(a uuid, b uuid) RETURNS boolean LANGUAGE sql
  AS $$ SELECT (a = '${TWIN}'::uuid AND b IN ('${SELLER}'::uuid, '${BADGE}'::uuid)) OR (b = '${TWIN}'::uuid AND a IN ('${SELLER}'::uuid, '${BADGE}'::uuid)) $$;`);
await order({ seller: BADGE, buyer: TWIN, days: 30 });
let badge = (await as(BUYER2, `SELECT public.declutter_seller_on_time_handovers('${BADGE}') AS b`)).rows?.[0]?.b;
check("DEC-499: a handover to the seller's own second account doesn't earn the on-time badge", badge === false, `badge ${badge}`);
await order({ seller: BADGE, buyer: BUYER2, days: 30 });
badge = (await as(BUYER2, `SELECT public.declutter_seller_on_time_handovers('${BADGE}') AS b`)).rows?.[0]?.b;
check("DEC-499: 5 real handovers (one free) earn it", badge === true, `badge ${badge}`);
for (const b of [BUYER, BUYER2, BUYER, BUYER2]) await order({ seller: BADGE2, buyer: b, days: 30 });
const t1 = await order({ seller: BADGE2, buyer: TESTER, days: 30 });
badge = (await as(BUYER2, `SELECT public.declutter_seller_on_time_handovers('${BADGE2}') AS b`)).rows?.[0]?.b;
check("DEC-499: a handover to a test buyer doesn't count", badge === false, `badge ${badge}`);
await db.query(`UPDATE public.declutter_orders SET buyer_id = $1 WHERE id = $2`, [BUYER, t1]);
await refund(t1, 500);
badge = (await as(BUYER2, `SELECT public.declutter_seller_on_time_handovers('${BADGE2}') AS b`)).rows?.[0]?.b;
check("DEC-499: a sale refunded in full doesn't count", badge === false, `badge ${badge}`);

// ── DEC-496 part 1: the person reviewed is told ──
const n1 = await order({ days: 1, title: "Oak desk" });
await db.query(`DELETE FROM public.notifications`);
r = await leave(BUYER, n1);
let notes = (await db.query(`SELECT n.*, s.other FROM public.notifications n LEFT JOIN public.stub_notify_other s ON s.notification_id = n.id WHERE n.user_id = $1`, [SELLER])).rows;
check("DEC-496: the seller is told they have a new review", notes.length === 1 && notes[0].title === "You have a new review"
  && notes[0].message === 'Bea B. reviewed you for "Oak desk". It shows once you review them too, or 14 days after the handover.'
  && notes[0].type === "declutter_sales" && notes[0].other === BUYER, JSON.stringify(notes));
check("DEC-496: ...and the link opens their review sheet on Selling", notes[0]?.link === `/declutter?tab=selling&order=${n1}&review=1`, notes[0]?.link);
r = await as(SELLER, `SELECT public.declutter_leave_review('${n1}', 5, NULL, '{}') AS id`);
notes = (await db.query(`SELECT n.*, s.other FROM public.notifications n LEFT JOIN public.stub_notify_other s ON s.notification_id = n.id WHERE n.user_id = $1`, [BUYER])).rows;
check("DEC-496: once both reviewed, the first reviewer hears both are up", notes.length === 1 && notes[0].title === "New review from Sally S."
  && notes[0].message === 'Sally S. reviewed you for "Oak desk". You both left a review, so both are up now.' && notes[0].link === "/profile?tab=reviews",
  JSON.stringify(notes) + (r.error ?? ""));
await db.query(`DELETE FROM public.notifications`);
const n2 = await order({ buyer: TESTER, days: 1 });
await leave(TESTER, n2);
const n3 = await order({ buyer: BLOCKER, days: 1 });
await leave(BLOCKER, n3);
const n4 = await order({ buyer: BUYER2, days: 1, seed: true });
await review(n4, { by: BUYER2 });
const quiet = (await db.query(`SELECT count(*)::int AS n FROM public.notifications`)).rows[0].n;
check("DEC-496: no notice for a test member, a blocked pair or a test order", quiet === 0, `notices ${quiet}`);
const trig = (await db.query(`SELECT count(*)::int AS n FROM pg_trigger WHERE tgname = 'trg_declutter_reviews_notify_reviewee'`)).rows[0].n;
check("DEC-496: one notify trigger after three applies", trig === 1, `triggers ${trig}`);

console.log(failures ? `\n${failures} FAIL` : "\nALL PASS");
process.exit(failures ? 1 : 0);
