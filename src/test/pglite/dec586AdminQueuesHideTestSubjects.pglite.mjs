#!/usr/bin/env node
/**
 * PGlite proof for DEC-586 (Declutter deep audit 12-03):
 * 20261212190030_dec586_declutter_admin_queues_hide_test_subjects.sql, applied 3x for replay-safety.
 * The admin Declutter queues (declutter_admin_pending_items, declutter_admin_open_problems) hide every test subject
 * (public.is_test_subject: is_seed, a test_accounts row, a fixture email), not only is_seed rows; p_include_test still
 * shows them; real members still show; a member is still refused.
 *
 *   node src/test/pglite/dec586AdminQueuesHideTestSubjects.pglite.mjs                     # ALL PASS
 *   NEW_MIGRATION=skip node src/test/pglite/dec586AdminQueuesHideTestSubjects.pglite.mjs  # RED: 20261209205500's CREATE
 *
 * World: the Q4-55 proof's (src/test/pglite/fixQueueQ455.pglite.mjs), stubs said there. Real here: is_test_subject
 * (20261030143141), is_test_member (20261030015205) and is_fixture_email (20260926040523), over a stub auth.users and
 * test_accounts. pglite from ~/.lh-pglite (PGLITE_DIR).
 */
import os from "node:os";
import { readFileSync } from "node:fs";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const FIX = "20261212190030_dec586_declutter_admin_queues_hide_test_subjects.sql";
const PREV = "20261209205500_q4_55_declutter_admin_problem_and_review_reads.sql";
const skip = process.env.NEW_MIGRATION === "skip";
if (skip) console.log("NEW_MIGRATION=skip: the previous newest CREATE of both functions (expect FAILs)");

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
const U = (n) => `5a860000-0000-4000-8000-${String(n).padStart(12, "0")}`;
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
await db.exec(`CREATE TABLE auth.users (id uuid PRIMARY KEY, email text); CREATE TABLE public.test_accounts (user_id uuid PRIMARY KEY);`);
await db.exec(fnFrom("20260926040523_seed_flag_derived_at_birth.sql", "is_fixture_email"));
await db.exec(fnFrom("20261030015205_test_data_never_counts.sql", "is_test_member"));
await db.exec(fnFrom("20261030143141_admin_alerts_skip_test_accounts.sql", "is_test_subject"));
if (skip) await db.exec(readFileSync(DIR + PREV, "utf8"));
else for (let i = 0; i < 3; i++) await db.exec(readFileSync(DIR + FIX, "utf8"));

const q = async (sql, p = []) => (await db.query(sql, p)).rows;
const as = async (uid, sql, p = []) => { await db.exec(`SET request.uid = '${uid}'`); try { return await q(sql, p); } finally { await db.exec("RESET request.uid"); } };
const tryAs = async (uid, sql, p = []) => { try { return { rows: await as(uid, sql, p) }; } catch (e) { return { error: String(e.message ?? e) }; } };

// Sellers: a real one, a seed one, one only in test_accounts, one with a fixture email (none of the last two is_seed).
const SEED = U(4), LISTED = U(5), FIXTURE = U(6);
await q(`INSERT INTO public.profiles VALUES ($1, 'Sam Seller', false), ($2, 'Bea Buyer', false), ($3, 'Max Member', false),
  ($4, 'Seed Seller', true), ($5, 'Listed Tester', false), ($6, 'Fixture Tester', false)`, [SELLER, BUYER, MEMBER, SEED, LISTED, FIXTURE]);
await q(`INSERT INTO auth.users VALUES ($1, 'sam@gmail.com'), ($2, 'bea@gmail.com'), ($3, 'tester@mailinator.com'), ($4, 'listed@gmail.com')`, [SELLER, BUYER, FIXTURE, LISTED]);
await q(`INSERT INTO public.test_accounts VALUES ($1)`, [LISTED]);

// ---------- the review queue ----------
const items = [[U(41), SELLER, "Real lamp"], [U(42), SEED, "Seed lamp"], [U(43), LISTED, "Listed lamp"], [U(44), FIXTURE, "Fixture lamp"]];
for (const [id, s, t] of items) {
  await q(`INSERT INTO public.declutter_items (id, seller_id, title, status, submitted_at) VALUES ($1, $2, $3, 'pending_review', now())`, [id, s, t]);
  await q(`INSERT INTO public.declutter_item_private (item_id) VALUES ($1)`, [id]);
}
const pend = await tryAs(ADMIN, `SELECT * FROM public.declutter_admin_pending_items(false)`);
const titles = (pend.rows ?? []).map((r) => r.title).sort();
check(titles.length > 0, "inventory floor: the review queue returns rows", pend.error ?? titles);
check(JSON.stringify(titles) === JSON.stringify(["Real lamp"]), "DEC-586 the review queue hides seed, test_accounts and fixture-email sellers", titles);
const pendAll = (await tryAs(ADMIN, `SELECT * FROM public.declutter_admin_pending_items(true)`)).rows ?? [];
check(pendAll.length === 4, "Show test accounts still shows all four", pendAll.map((r) => r.title));
const refusedPend = await tryAs(MEMBER, `SELECT * FROM public.declutter_admin_pending_items(false)`);
check(/not_admin/.test(refusedPend.error ?? ""), "authz: a member can't read the review queue", refusedPend);

// ---------- the problems queue ----------
await q(`INSERT INTO public.declutter_orders (id, buyer_id, seller_id, status, handover, total_cents) VALUES
  ($1, $2, $3, 'paid', 'porch', 1000), ($4, $5, $3, 'paid', 'porch', 1000), ($6, $2, $7, 'paid', 'porch', 1000)`,
  [U(11), BUYER, SELLER, U(12), FIXTURE, U(13), LISTED]);
await q(`INSERT INTO public.declutter_problems (id, order_id, reporter_id, reporter_side, reason, note) VALUES
  ($1, $2, $3, 'buyer', 'damaged', 'Real problem'), ($4, $5, $6, 'buyer', 'damaged', 'Fixture buyer problem'),
  ($7, $8, $3, 'buyer', 'damaged', 'Listed seller problem')`, [U(21), U(11), BUYER, U(22), U(12), FIXTURE, U(23), U(13)]);
const open = await tryAs(ADMIN, `SELECT * FROM public.declutter_admin_open_problems(false)`);
const notes = (open.rows ?? []).map((r) => r.note).sort();
check(notes.length > 0, "inventory floor: the problems queue returns rows", open.error ?? notes);
check(JSON.stringify(notes) === JSON.stringify(["Real problem"]), "DEC-586 the problems queue hides a test buyer's and a test seller's sale", notes);
const openAll = (await tryAs(ADMIN, `SELECT * FROM public.declutter_admin_open_problems(true)`)).rows ?? [];
check(openAll.length === 3, "Show test accounts still shows all three problems", openAll.map((r) => r.note));
const refusedOpen = await tryAs(MEMBER, `SELECT * FROM public.declutter_admin_open_problems(false)`);
check(/not_admin/.test(refusedOpen.error ?? ""), "authz: a member can't read the open problems", refusedOpen);

console.log(failures ? `\n${failures} FAILED` : "\nALL PASS");
process.exit(failures ? 1 : 0);
