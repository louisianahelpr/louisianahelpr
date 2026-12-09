#!/usr/bin/env node
/**
 * PGlite proof for fix queue 1203, packet Q4-55: 20261209205500_q4_55_declutter_admin_problem_and_review_reads.sql,
 * applied 3x for replay-safety.
 *   DEC-244  declutter_admin_open_problems returns the refund request's words, photos, state, return proof and the
 *            seller's answer.
 *   DEC-257  it returns buyer_wants and puts a safety report first; declutter_report_problem titles the admin notice
 *            "Declutter SAFETY report" for a safety report (any other reason keeps "Declutter problem reported").
 *   DEC-577  it returns each side's active Declutter strikes (an expired or removed strike is not counted).
 *   DEC-580  declutter_admin_problem_case returns helpr_stuck_at.
 *   DEC-578  declutter_admin_pending_items returns seller_name and was_live.
 *   DEC-575  declutter_admin_remove_question tells the asker (question) or the seller (answer), with the reason;
 *            declutter_admin_remove_review tells the reviewer; test subjects tell nobody.
 *   Every admin read still refuses a non-admin.
 *
 *   node src/test/pglite/fixQueueQ455.pglite.mjs                     # ALL PASS
 *   NEW_MIGRATION=skip node src/test/pglite/fixQueueQ455.pglite.mjs  # RED: each function's previous newest CREATE
 *
 * Real: the six functions, declutter_active_strike_count (20261014193955). Stubbed, and said so: tables cut to the
 * columns read; auth.uid from request.uid; has_role reads user_roles; require_feature always on; member_display_name
 * returns the name; declutter_lock_order / declutter_order_side / declutter_problem_window_open / is_caller_banned /
 * declutter_order_items_named are one-liners; declutter_notify records. pglite from ~/.lh-pglite (PGLITE_DIR).
 */
import os from "node:os";
import { readFileSync } from "node:fs";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const FIX = "20261209205500_q4_55_declutter_admin_problem_and_review_reads.sql";
const OLD = {
  declutter_admin_open_problems: "20261203201746_declutter_admin_problem_keeps_missed_porch_photo.sql",
  declutter_admin_problem_case: "20261103052255_declutter_wanted_homes_admin_not_found_is_404.sql",
  declutter_admin_pending_items: "20261028194414_declutter_admin_pending_include_test.sql",
  declutter_report_problem: "20261209171446_q4_46_declutter_refund_reads_and_notices.sql",
  declutter_admin_remove_question: "20261103055505_declutter_shops_homes_messages_not_found_is_404.sql",
  declutter_admin_remove_review: "20261103052255_declutter_wanted_homes_admin_not_found_is_404.sql",
};
const skip = process.env.NEW_MIGRATION === "skip";
if (skip) console.log("NEW_MIGRATION=skip: each function's previous newest CREATE (expect FAILs)");

let failures = 0;
const check = (ok, name, got) => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok || got === undefined ? "" : ` -> ${JSON.stringify(got)}`}`);
  if (!ok) failures++;
};
function fnFrom(file, name) {
  const t = readFileSync(DIR + file, "utf8");
  const s = t.lastIndexOf(`CREATE OR REPLACE FUNCTION public.${name}(`);
  if (s < 0) throw new Error(`${name} not in ${file}`);
  const tag = t.slice(s).match(/\n\s*AS (\$[a-z_]*\$)/)[1];
  const open = t.indexOf(`AS ${tag}`, s);
  return t.slice(s, t.indexOf(`${tag};`, open + tag.length + 3) + tag.length + 1);
}
const U = (n) => `4a550000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const SELLER = U(1), BUYER = U(2), MEMBER = U(3), ADMIN = U(9);

const db = new PGlite();
await db.exec(`
  CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
  CREATE SCHEMA auth;
  CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $f$ SELECT nullif(current_setting('request.uid', true), '')::uuid $f$;
  CREATE SCHEMA storage; CREATE TABLE storage.objects (bucket_id text, name text);
  CREATE TYPE public.app_role AS ENUM ('admin', 'user');
  CREATE TABLE public.user_roles (user_id uuid, role public.app_role);
  INSERT INTO public.user_roles VALUES ('${ADMIN}', 'admin');
  CREATE FUNCTION public.has_role(u uuid, r public.app_role) RETURNS boolean LANGUAGE sql STABLE
    AS $f$ SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = u AND role = r) $f$;
  CREATE FUNCTION public.require_feature(p text) RETURNS void LANGUAGE sql AS $f$ SELECT $f$;
  CREATE FUNCTION public.is_caller_banned() RETURNS boolean LANGUAGE sql AS $f$ SELECT false $f$;
  CREATE TABLE public.profiles (user_id uuid PRIMARY KEY, full_name text, is_seed boolean NOT NULL DEFAULT false);
  CREATE FUNCTION public.member_display_name(n text) RETURNS text LANGUAGE sql AS $f$ SELECT n $f$;
  CREATE TABLE public.declutter_orders (id uuid PRIMARY KEY, buyer_id uuid, seller_id uuid, status text, handover text,
    items_cents integer, bundle_discount_cents integer, delivery_cents integer, premium_cents integer, tax_cents integer,
    total_cents integer, paid_at timestamptz, is_seed boolean NOT NULL DEFAULT false);
  CREATE TABLE public.declutter_problems (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid, reporter_id uuid,
    reporter_side text, reason text, note text, photo_paths text[] NOT NULL DEFAULT '{}', status text NOT NULL DEFAULT 'open',
    created_at timestamptz NOT NULL DEFAULT now(), other_side_note text, other_side_photo_paths text[] NOT NULL DEFAULT '{}',
    buyer_wants text);
  CREATE TABLE public.declutter_handovers (order_id uuid, set_out_photo_path text, set_out_at timestamptz, picked_up_photo_path text,
    picked_up_at timestamptz, picked_up_distance_m integer, confirmed_at timestamptz, confirmed_by text, missed_set_out_photo_path text);
  CREATE TABLE public.declutter_refund_requests (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid UNIQUE, reason text,
    note text, status text, offer_cents integer, photo_paths text[] NOT NULL DEFAULT '{}', return_way text,
    return_dropped_off_at timestamptz, return_photo_path text, returned_photo_path text, seller_note text, problem_id uuid);
  CREATE TABLE public.declutter_items (id uuid PRIMARY KEY, seller_id uuid, title text, description text, category text,
    condition_stars smallint, delivery_size text, price_cents integer, area_label text, submitted_at timestamptz, status text,
    admin_approved_at timestamptz, live_at timestamptz, is_seed boolean NOT NULL DEFAULT false);
  CREATE TABLE public.declutter_item_private (item_id uuid, ai_checked_at timestamptz, ai_flag_reason text);
  CREATE TABLE public.declutter_item_photos (item_id uuid, storage_path text, position integer);
  CREATE TABLE public.declutter_cart_items (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid, item_id uuid,
    created_at timestamptz DEFAULT now());
  CREATE TABLE public.declutter_strikes (user_id uuid, removed_at timestamptz, expires_at timestamptz);
  CREATE TABLE public.declutter_bookings (order_id uuid, slot_start timestamptz, pickup_day date);
  CREATE TABLE public.declutter_seller_deliveries (order_id uuid, status text, slot_start timestamptz, delivered_at timestamptz);
  CREATE TABLE public.declutter_order_deliveries (order_id uuid, task_id uuid);
  CREATE TABLE public.helpr_tasks (id uuid PRIMARY KEY, helpr_id uuid, released_helpr_id uuid, accepted_at timestamptz,
    picked_up_at timestamptz, pickup_photo_path text, delivered_at timestamptz, dropoff_photo_path text,
    dropoff_distance_m integer, stuck_at timestamptz);
  CREATE TABLE public.user_violations (user_id uuid, violation_type text, description text);
  CREATE TABLE public.declutter_payouts (order_id uuid PRIMARY KEY);
  CREATE TABLE public.declutter_questions (id uuid PRIMARY KEY, item_id uuid, asker_id uuid, question text, answer text,
    answered_at timestamptz, removed_at timestamptz);
  CREATE TABLE public.declutter_reviews (id uuid PRIMARY KEY, order_id uuid, reviewer_id uuid, reviewee_id uuid, reviewer_side text,
    stars integer, comment text, removed_at timestamptz, is_seed boolean NOT NULL DEFAULT false);
  CREATE TABLE public.reports (id uuid PRIMARY KEY, reported_type text, reported_id uuid, status text);
  CREATE TABLE public.admin_audit_log (admin_id uuid, action text, target_type text, target_id text, details jsonb);
  CREATE FUNCTION public.declutter_lock_order(p uuid) RETURNS public.declutter_orders LANGUAGE sql
    AS $f$ SELECT * FROM public.declutter_orders WHERE id = p $f$;
  CREATE FUNCTION public.declutter_order_side(b uuid, s uuid, u uuid) RETURNS text LANGUAGE sql
    AS $f$ SELECT CASE WHEN u = b THEN 'buyer' WHEN u = s THEN 'seller' END $f$;
  CREATE FUNCTION public.declutter_problem_window_open(p uuid) RETURNS boolean LANGUAGE sql AS $f$ SELECT true $f$;
  CREATE FUNCTION public.declutter_order_items_named(p uuid) RETURNS text LANGUAGE sql AS $f$ SELECT '"Oak chair"' $f$;
  CREATE TABLE public.told (user_id uuid, title text, message text, link text);
  CREATE FUNCTION public.declutter_notify(u uuid, ty text, ti text, m text, l text, o uuid DEFAULT NULL) RETURNS void
    LANGUAGE sql AS $f$ INSERT INTO public.told VALUES (u, ti, m, l) $f$;
`);
await db.exec(fnFrom("20261014193955_declutter_foundation.sql", "declutter_active_strike_count"));
if (skip) for (const [name, file] of Object.entries(OLD)) await db.exec(fnFrom(file, name));
else for (let i = 0; i < 3; i++) await db.exec(readFileSync(DIR + FIX, "utf8"));

const q = async (sql, p = []) => (await db.query(sql, p)).rows;
const as = async (uid, sql, p = []) => { await db.exec(`SET request.uid = '${uid}'`); try { return await q(sql, p); } finally { await db.exec("RESET request.uid"); } };
const tryAs = async (uid, sql, p = []) => { try { return { rows: await as(uid, sql, p) }; } catch (e) { return { error: String(e.message ?? e) }; } };

// ---------- the order, its refund request and two problems ----------
await q(`INSERT INTO public.profiles VALUES ($1, 'Sam Seller', false), ($2, 'Bea Buyer', false), ($3, 'Max Member', false)`, [SELLER, BUYER, MEMBER]);
await q(`INSERT INTO public.declutter_orders (id, buyer_id, seller_id, status, handover, total_cents) VALUES
  ($1, $2, $3, 'handed_over', 'porch', 4000), ($4, $2, $3, 'paid', 'delivery', 3000)`, [U(11), BUYER, SELLER, U(12)]);
await q(`INSERT INTO public.declutter_refund_requests (order_id, reason, note, status, photo_paths, return_way, return_dropped_off_at,
  return_photo_path, returned_photo_path, seller_note) VALUES ($1, 'not_as_described', 'The drawer is broken', 'to_admin',
  '{b/declutter/refund/1.jpg}', 'drop_off', '2026-12-08T15:00:00Z', 'b/declutter/return/1.jpg', NULL, 'It was fine when it left')`, [U(11)]);
await q(`INSERT INTO public.declutter_problems (id, order_id, reporter_id, reporter_side, reason, note, created_at, buyer_wants) VALUES
  ($1, $2, $3, 'buyer', 'not_as_described', 'Ask Louisiana Helpr to look', '2026-12-01', 'refund'),
  ($4, $5, $3, 'buyer', 'safety', 'The seller threatened me', '2026-12-05', NULL)`, [U(21), U(11), BUYER, U(22), U(12)]);
await q(`INSERT INTO public.declutter_strikes VALUES ($1, NULL, now() + interval '30 days'), ($1, NULL, now() + interval '30 days'),
  ($1, now(), now() + interval '30 days'), ($2, NULL, now() - interval '1 day')`, [SELLER, BUYER]);

// ---------- DEC-244 / DEC-257 / DEC-577: the open problems read ----------
const open = await tryAs(ADMIN, `SELECT * FROM public.declutter_admin_open_problems(false)`);
const rows = open.rows ?? [];
check(rows[0]?.reason === "safety", "DEC-257 a safety report comes first, though it came later", rows.map((r) => r.reason));
const nad = rows.find((r) => r.problem_id === U(21));
check(nad?.buyer_wants === "refund", "DEC-257 the read says what the buyer asked for", nad?.buyer_wants ?? open.error);
check(nad?.refund_note === "The drawer is broken" && nad?.refund_reason === "not_as_described" && nad?.refund_status === "to_admin",
  "DEC-244 the refund request's words, reason and state", nad ? [nad.refund_note, nad.refund_reason, nad.refund_status] : open.error);
check(JSON.stringify(nad?.refund_photo_paths) === JSON.stringify(["b/declutter/refund/1.jpg"]), "DEC-244 the refund request's photos", nad?.refund_photo_paths);
check(nad?.return_way === "drop_off" && nad?.return_photo_path === "b/declutter/return/1.jpg" && nad?.return_dropped_off_at != null
  && nad?.returned_photo_path === null, "DEC-244 the return proof", nad ? [nad.return_way, nad.return_photo_path, nad.return_dropped_off_at] : undefined);
check(nad?.refund_seller_note === "It was fine when it left", "DEC-244 the seller's answer", nad?.refund_seller_note);
check(nad?.seller_strikes === 2 && nad?.buyer_strikes === 0, "DEC-577 active strikes only (a removed one and an expired one don't count)",
  nad ? [nad.seller_strikes, nad.buyer_strikes] : undefined);
const refusedOpen = await tryAs(MEMBER, `SELECT * FROM public.declutter_admin_open_problems(false)`);
check(/not_admin/.test(refusedOpen.error ?? ""), "authz: a member can't read the open problems", refusedOpen);

// ---------- DEC-580: stuck_at on the case read ----------
await q(`INSERT INTO public.helpr_tasks (id, helpr_id, accepted_at, picked_up_at, stuck_at) VALUES ($1, $2, now(), now(), '2026-12-06T10:00:00Z')`, [U(31), MEMBER]);
await q(`INSERT INTO public.declutter_order_deliveries VALUES ($1, $2)`, [U(12), U(31)]);
const kase = await tryAs(ADMIN, `SELECT * FROM public.declutter_admin_problem_case($1)`, [U(22)]);
check(kase.rows?.[0]?.helpr_stuck_at != null, "DEC-580 the case read says the Helpr reported they can't finish", kase.rows?.[0] ?? kase.error);
const refusedCase = await tryAs(MEMBER, `SELECT * FROM public.declutter_admin_problem_case($1)`, [U(22)]);
check(/not_admin/.test(refusedCase.error ?? ""), "authz: a member can't read the case", refusedCase);

// ---------- DEC-578: the review queue ----------
await q(`INSERT INTO public.declutter_items (id, seller_id, title, status, submitted_at, live_at) VALUES
  ($1, $2, 'Lamp', 'pending_review', now(), '2026-11-01'), ($3, $2, 'Rug', 'pending_review', now(), NULL)`, [U(41), SELLER, U(42)]);
await q(`INSERT INTO public.declutter_item_private (item_id) VALUES ($1), ($2)`, [U(41), U(42)]);
const pend = await tryAs(ADMIN, `SELECT * FROM public.declutter_admin_pending_items(false)`);
const lamp = pend.rows?.find((r) => r.item_id === U(41));
const rug = pend.rows?.find((r) => r.item_id === U(42));
check(lamp?.seller_name === "Sam Seller", "DEC-578 the queue names the seller", lamp?.seller_name ?? pend.error);
check(lamp?.was_live === true && rug?.was_live === false, "DEC-578 the queue says which listing was live before", [lamp?.was_live, rug?.was_live]);
const refusedPend = await tryAs(MEMBER, `SELECT * FROM public.declutter_admin_pending_items(false)`);
check(/not_admin/.test(refusedPend.error ?? ""), "authz: a member can't read the review queue", refusedPend);

// ---------- DEC-257: the admin notice for a safety report ----------
await q(`INSERT INTO public.declutter_orders (id, buyer_id, seller_id, status, handover, total_cents) VALUES ($1, $2, $3, 'paid', 'porch', 1000),
  ($4, $2, $3, 'paid', 'porch', 1000)`, [U(13), BUYER, SELLER, U(14)]);
await as(BUYER, `SELECT public.declutter_report_problem($1, 'safety', 'He showed up angry', '{}')`, [U(13)]);
await as(BUYER, `SELECT public.declutter_report_problem($1, 'damaged', 'Leg is cracked', '{}')`, [U(14)]);
const toAdmin = (await q(`SELECT title, message FROM public.told WHERE user_id = $1`, [ADMIN])).map((r) => r.title);
check(toAdmin.includes("Declutter SAFETY report"), "DEC-257 a safety report's admin notice says SAFETY", toAdmin);
check(toAdmin.includes("Declutter problem reported"), "DEC-257 control: any other reason keeps the usual title", toAdmin);
await q(`DELETE FROM public.told`);

// ---------- DEC-575: the author is told ----------
await q(`INSERT INTO public.declutter_items (id, seller_id, title, status, is_seed) VALUES ($1, $2, 'Oak chair', 'live', false),
  ($3, $2, 'Test chair', 'live', true)`, [U(51), SELLER, U(52)]);
await q(`INSERT INTO public.declutter_questions (id, item_id, asker_id, question, answer) VALUES
  ($1, $2, $3, 'Any scratches?', 'Call me at 555'), ($4, $2, $3, 'Rude words', NULL), ($5, $6, $3, 'Test q', NULL)`,
  [U(61), U(51), MEMBER, U(62), U(63), U(52)]);
await as(ADMIN, `SELECT public.declutter_admin_remove_question($1, 'answer', 'Phone numbers stay in the app', NULL)`, [U(61)]);
await as(ADMIN, `SELECT public.declutter_admin_remove_question($1, 'question', 'Be kind', NULL)`, [U(62)]);
await as(ADMIN, `SELECT public.declutter_admin_remove_question($1, 'question', 'Test', NULL)`, [U(63)]);
const toSellerQ = await q(`SELECT title, message, link FROM public.told WHERE user_id = $1`, [SELLER]);
const toAsker = await q(`SELECT title, message, link FROM public.told WHERE user_id = $1`, [MEMBER]);
check(toSellerQ.length === 1 && toSellerQ[0].title === "Your answer was removed"
  && toSellerQ[0].message === 'Louisiana Helpr removed your answer on "Oak chair". Why: Phone numbers stay in the app',
  "DEC-575 the seller is told their answer was removed, and why", toSellerQ);
check(toAsker.length === 1 && toAsker[0].title === "Your question was removed" && /Why: Be kind$/.test(toAsker[0].message)
  && toAsker[0].link === `/declutter/item/${U(51)}`, "DEC-575 the asker is told their question was removed (a test listing's tells nobody)", toAsker);
await q(`DELETE FROM public.told`);
await q(`INSERT INTO public.declutter_reviews (id, order_id, reviewer_id, reviewee_id, reviewer_side, stars, comment, is_seed) VALUES
  ($1, $2, $3, $4, 'buyer', 1, 'Scammer', false), ($5, $2, $3, $4, 'seller', 1, 'Test', true)`, [U(71), U(11), BUYER, SELLER, U(72)]);
await as(ADMIN, `SELECT public.declutter_admin_remove_review($1, 'Name-calling', NULL)`, [U(71)]);
await as(ADMIN, `SELECT public.declutter_admin_remove_review($1, 'Test', NULL)`, [U(72)]);
const toReviewer = await q(`SELECT title, message, link FROM public.told`);
check(toReviewer.length === 1 && toReviewer[0].title === "Your review was removed"
  && toReviewer[0].message === 'Louisiana Helpr removed your review on "Oak chair". Why: Name-calling'
  && toReviewer[0].link === "/declutter?tab=buying", "DEC-575 the reviewer is told (a test review tells nobody)", toReviewer);

console.log(failures ? `\n${failures} FAILED` : "\nALL PASS");
process.exit(failures ? 1 : 0);
