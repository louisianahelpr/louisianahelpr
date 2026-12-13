#!/usr/bin/env node
/**
 * PGlite proof for DEC-236 (Declutter deep audit 12-03): 20261213072439_dec236_declutter_problem_buyer_side.sql,
 * applied 3x. On a Helpr-reported problem the buyer and the seller each add their own side: neither erases the other,
 * each reads their own back from declutter_order_problem, the admin queue returns both, the Helpr's notice opens
 * Deliver, and a deleted buyer's side is scrubbed without touching the seller's. A buyer-reported problem is unchanged.
 *
 *   node src/test/pglite/dec236ProblemBuyerSide.pglite.mjs                     # ALL PASS
 *   NEW_MIGRATION=skip node src/test/pglite/dec236ProblemBuyerSide.pglite.mjs  # RED: the newest definitions before it
 *
 * Without the new migration the PREVIOUS newest definitions are loaded from their own files (same extraction), so the
 * red run is the real old behaviour, not a missing function. Stubs: auth.uid, has_role, is_caller_banned,
 * declutter_notify (records), declutter_order_items_named, member_display_name, declutter_active_strike_count,
 * is_test_subject. pglite from ~/.lh-pglite (PGLITE_DIR).
 */
import os from "node:os";
import { readFileSync } from "node:fs";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const FIX = "20261213072439_dec236_declutter_problem_buyer_side.sql";
const skip = process.env.NEW_MIGRATION === "skip";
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
const U = (n) => `23600000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const BUYER = U(1), SELLER = U(2), HELPR = U(3), ADMIN = U(9), ORDER = U(21), ORDER2 = U(22), PROB = U(31), PROB2 = U(32);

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
  CREATE FUNCTION public.is_caller_banned() RETURNS boolean LANGUAGE sql AS $f$ SELECT false $f$;
  CREATE FUNCTION public.is_test_subject(u uuid) RETURNS boolean LANGUAGE sql AS $f$ SELECT false $f$;
  CREATE FUNCTION public.member_display_name(n text) RETURNS text LANGUAGE sql AS $f$ SELECT n $f$;
  CREATE FUNCTION public.declutter_active_strike_count(u uuid) RETURNS integer LANGUAGE sql AS $f$ SELECT 0 $f$;
  CREATE TABLE public.notes (user_id uuid, kind text, title text, message text, link text);
  CREATE FUNCTION public.declutter_notify(p_user uuid, p_kind text, p_title text, p_message text, p_link text, p_actor uuid DEFAULT NULL)
    RETURNS void LANGUAGE sql AS $f$ INSERT INTO public.notes VALUES (p_user, p_kind, p_title, p_message, p_link) $f$;
  CREATE TABLE public.profiles (user_id uuid PRIMARY KEY, full_name text);
  CREATE TABLE public.declutter_orders (id uuid PRIMARY KEY, buyer_id uuid, seller_id uuid, status text, handover text,
    items_cents integer, bundle_discount_cents integer, delivery_cents integer, premium_cents integer, tax_cents integer,
    total_cents integer, paid_at timestamptz, is_seed boolean NOT NULL DEFAULT false);
  CREATE FUNCTION public.declutter_lock_order(p uuid) RETURNS public.declutter_orders LANGUAGE sql
    AS $f$ SELECT * FROM public.declutter_orders WHERE id = p FOR UPDATE $f$;
  CREATE FUNCTION public.declutter_order_side(b uuid, s uuid, u uuid) RETURNS text LANGUAGE sql
    AS $f$ SELECT CASE WHEN u = b THEN 'buyer' WHEN u = s THEN 'seller' END $f$;
  CREATE FUNCTION public.declutter_order_items_named(o uuid) RETURNS text LANGUAGE sql AS $f$ SELECT '"Lamp"' $f$;
  CREATE TABLE public.declutter_problems (id uuid PRIMARY KEY, order_id uuid, reporter_id uuid, reporter_side text, reason text,
    note text, photo_paths text[] NOT NULL DEFAULT '{}', status text NOT NULL DEFAULT 'open', decision text, decided_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(), other_side_note text, other_side_photo_paths text[] NOT NULL DEFAULT '{}',
    other_side_at timestamptz, buyer_wants text);
  CREATE TABLE public.declutter_handovers (order_id uuid, set_out_photo_path text, set_out_at timestamptz, picked_up_photo_path text,
    picked_up_at timestamptz, picked_up_distance_m integer, confirmed_at timestamptz, confirmed_by text,
    missed_set_out_photo_path text, set_out_note text);
  CREATE TABLE public.declutter_refund_requests (order_id uuid, offer_cents integer, reason text, note text, photo_paths text[],
    status text, return_way text, return_dropped_off_at timestamptz, return_photo_path text, returned_photo_path text,
    seller_note text, return_address text, return_lat double precision, return_lng double precision);
  CREATE TABLE public.declutter_cart_items (id uuid, order_id uuid, item_id uuid, created_at timestamptz);
  CREATE TABLE public.declutter_items (id uuid, title text);
  CREATE TABLE public.declutter_item_photos (item_id uuid, storage_path text, position integer);
  CREATE TABLE public.declutter_order_deliveries (order_id uuid, dropoff_address text, dropoff_area text, dropoff_lat double precision, dropoff_lng double precision);
  CREATE TABLE public.helpr_tasks (id uuid, status text, customer_id uuid, pickup_contact_id uuid, pickup_address text, pickup_area text,
    pickup_lat double precision, pickup_lng double precision, dropoff_address text, dropoff_area text, dropoff_lat double precision, dropoff_lng double precision);
  CREATE TABLE public.declutter_reviews (reviewer_id uuid, comment text, tags text[] NOT NULL DEFAULT '{}');

  INSERT INTO public.declutter_orders (id, buyer_id, seller_id, status, handover) VALUES
    ('${ORDER}', '${BUYER}', '${SELLER}', 'paid', 'delivery'), ('${ORDER2}', '${BUYER}', '${SELLER}', 'handed_over', 'porch');
  INSERT INTO public.declutter_problems (id, order_id, reporter_id, reporter_side, reason, note) VALUES
    ('${PROB}', '${ORDER}', '${HELPR}', 'helpr', 'damaged', 'It was broken at pickup'),
    ('${PROB2}', '${ORDER2}', '${BUYER}', 'buyer', 'damaged', 'Cracked');
`);
if (skip) {
  // The newest definitions before this migration, from their own files.
  await db.exec(fnFrom("20261211210100_q5_16_declutter_admin_links_free_count_late_pay_notice.sql", "declutter_problem_add_side"));
  await db.exec(fnFrom("20261103061500_homes_declutter_helpr_reads_not_found_is_404.sql", "declutter_order_problem"));
} else {
  const sql = readFileSync(DIR + FIX, "utf8");
  for (let i = 0; i < 3; i++) await db.exec(sql);
}
const as = async (uid, q) => {
  await db.exec(`SELECT set_config('request.uid', '${uid}', false)`);
  try { return { rows: (await db.query(q)).rows }; } catch (e) { return { error: String(e.message ?? e) }; }
};
const side = (uid, prob, note) => as(uid, `SELECT public.declutter_problem_add_side('${prob}', '${note}', '{}') AS a`);
const mine = async (uid, order) => (await as(uid, `SELECT public.declutter_order_problem('${order}') AS p`)).rows?.[0]?.p ?? null;

check(!(await side(SELLER, PROB, "It left here in one piece")).error, "the seller adds a side to the Helpr's problem");
check(!(await side(BUYER, PROB, "It came broken")).error, "the buyer adds a side to the same problem");
check((await mine(SELLER, ORDER))?.other_side_note === "It left here in one piece", "the seller reads back their own side, not the buyer's", await mine(SELLER, ORDER));
check((await mine(BUYER, ORDER))?.other_side_note === "It came broken", "the buyer reads back their own side", await mine(BUYER, ORDER));
const row = (await db.query(`SELECT other_side_note, ${skip ? "NULL AS buyer_side_note" : "buyer_side_note"} FROM public.declutter_problems WHERE id = '${PROB}'`)).rows[0];
check(row.other_side_note === "It left here in one piece" && row.buyer_side_note === "It came broken", "both sides are stored, neither erased", row);
const note = (await db.query(`SELECT link FROM public.notes WHERE user_id = '${HELPR}' ORDER BY link LIMIT 1`)).rows[0];
check(note?.link === "/declutter?tab=deliver", "the Helpr reporter's notice opens Deliver", note);

if (!skip) {
  const adm = (await as(ADMIN, `SELECT other_side_note, buyer_side_note FROM public.declutter_admin_open_problems(true) WHERE problem_id = '${PROB}'`)).rows?.[0];
  check(adm?.other_side_note === "It left here in one piece" && adm?.buyer_side_note === "It came broken", "the admin queue returns the seller's and the buyer's side", adm);
} else check(false, "the admin queue returns the seller's and the buyer's side");

// A buyer-reported problem keeps its one other side (the seller's).
check(!(await side(SELLER, PROB2, "Was fine when it left")).error, "the seller answers a buyer's problem");
check((await mine(BUYER, ORDER2))?.other_side_note === "Was fine when it left", "the buyer (reporter) reads the seller's side");
check(/problem_side_is_yours/.test((await side(BUYER, PROB2, "x")).error ?? ""), "the reporting buyer still cannot add an other side");

if (!skip) {
  await db.exec(`SELECT set_config('request.uid', '', false)`);
  await db.query(`SELECT public.declutter_scrub_member('${BUYER}')`);
  const after = (await db.query(`SELECT other_side_note, buyer_side_note FROM public.declutter_problems WHERE id = '${PROB}'`)).rows[0];
  check(after.buyer_side_note === null && after.other_side_note === "It left here in one piece", "a deleted buyer's side is scrubbed, the seller's kept", after);
} else check(false, "a deleted buyer's side is scrubbed, the seller's kept");
console.log(failures ? `${failures} FAILED` : "ALL PASS");
process.exit(failures ? 1 : 0);
