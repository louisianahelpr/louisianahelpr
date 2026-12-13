#!/usr/bin/env node
/**
 * PGlite proof for DEC-604 (Declutter deep audit 12-03): 20261213073124_dec604_admin_open_problems_one_read.sql,
 * applied 3x on top of DEC-236's definition. declutter_admin_open_problems carries each problem's case facts
 * (declutter_admin_problem_case's row) and its chat and questions (declutter_admin_problem_talk's rows, in order), so
 * the admin card needs no per-problem reads; a problem with no talk gets [], and a non-admin is still refused.
 *
 *   node src/test/pglite/dec604AdminOpenProblemsOneRead.pglite.mjs                     # ALL PASS
 *   NEW_MIGRATION=skip node src/test/pglite/dec604AdminOpenProblemsOneRead.pglite.mjs  # RED: DEC-236's list only
 *
 * The two per-problem reads are stubbed by their real signatures (their own rules are proven by their own tests);
 * the rest of the schema and stubs are DEC-236's proof's. pglite from ~/.lh-pglite (PGLITE_DIR).
 */
import os from "node:os";
import { readFileSync } from "node:fs";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const FIX = "20261213073124_dec604_admin_open_problems_one_read.sql";
const BASE = "20261213072439_dec236_declutter_problem_buyer_side.sql";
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
const U = (n) => `60400000-0000-4000-8000-${String(n).padStart(12, "0")}`;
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
await db.exec(`
  CREATE FUNCTION public.declutter_admin_problem_case(p_problem_id uuid)
  RETURNS TABLE(handover text, order_status text, slot_start timestamptz, pickup_day date,
    seller_delivery_status text, seller_delivery_slot_start timestamptz, seller_delivered_at timestamptz,
    helpr_accepted_at timestamptz, helpr_picked_up_at timestamptz, helpr_pickup_photo_path text,
    helpr_delivered_at timestamptz, helpr_dropoff_photo_path text, helpr_dropoff_distance_m integer,
    helpr_has_delivery_strike boolean, helpr_stuck_at timestamptz)
  LANGUAGE sql STABLE AS $f$
    SELECT o.handover, o.status, NULL::timestamptz, NULL::date, NULL::text, NULL::timestamptz, NULL::timestamptz, NULL::timestamptz,
      NULL::timestamptz, 'h/declutter/p.jpg'::text, NULL::timestamptz, NULL::text, NULL::integer, false, NULL::timestamptz
      FROM public.declutter_problems p JOIN public.declutter_orders o ON o.id = p.order_id WHERE p.id = p_problem_id $f$;
  CREATE FUNCTION public.declutter_admin_problem_talk(p_problem_id uuid)
  RETURNS TABLE(kind text, side text, body text, said_at timestamptz, answer text, answered_at timestamptz, removed boolean, photo_path text)
  LANGUAGE sql STABLE AS $f$
    SELECT * FROM (VALUES ('chat'::text, 'buyer'::text, 'first'::text, '2026-12-01T10:00:00Z'::timestamptz, NULL::text, NULL::timestamptz, false, NULL::text),
                          ('chat', 'seller', 'second', '2026-12-01T11:00:00Z'::timestamptz, NULL, NULL::timestamptz, false, NULL)) v
     WHERE p_problem_id = '${PROB}' $f$;
`);
await db.exec(readFileSync(DIR + BASE, "utf8"));
if (!skip) { const sql = readFileSync(DIR + FIX, "utf8"); for (let i = 0; i < 3; i++) await db.exec(sql); }
const as = async (uid, q) => {
  await db.exec(`SELECT set_config('request.uid', '${uid}', false)`);
  try { return { rows: (await db.query(q)).rows }; } catch (e) { return { error: String(e.message ?? e) }; }
};
const list = await as(ADMIN, `SELECT * FROM public.declutter_admin_open_problems(true) ORDER BY problem_id`);
check(!list.error && list.rows.length === 2, "the admin reads both open problems", list.error ?? list.rows?.length);
const one = list.rows?.find((r) => r.problem_id === PROB) ?? {};
const two = list.rows?.find((r) => r.problem_id === PROB2) ?? {};
check(one.case_facts?.handover === "delivery" && one.case_facts?.order_status === "paid", "each row carries its case facts", one.case_facts);
check(one.case_facts?.helpr_pickup_photo_path === "h/declutter/p.jpg", "the case facts keep the Helpr photo path", one.case_facts);
check(Array.isArray(one.talk) && one.talk.map((t) => t.body).join(",") === "first,second", "the talk comes in the read's own order", one.talk);
check(!!one.talk?.[0] && !("ordinality" in one.talk[0]) && one.talk[0].side === "buyer", "talk rows keep the read's columns only", one.talk?.[0]);
check(Array.isArray(two.talk) && two.talk.length === 0, "a problem with no talk gets an empty list", two.talk);
check(two.case_facts?.handover === "porch", "the second problem carries its own case", two.case_facts);
// DEC-604 review: the rail's count asks without the case and chat (neither per-problem read runs).
const light = await as(ADMIN, `SELECT count(*)::int AS n, count(case_facts)::int AS c, count(talk)::int AS t FROM public.declutter_admin_open_problems(true, false)`);
check(!light.error && light.rows[0].n === 2 && light.rows[0].c === 0 && light.rows[0].t === 0, "a count call (p_with_case false) carries neither", light.error ?? light.rows?.[0]);
const denied = await as(BUYER, `SELECT * FROM public.declutter_admin_open_problems(true)`);
check(!!denied.error || (denied.rows ?? []).length === 0, "a non-admin is still refused", denied);
console.log(failures ? `${failures} FAILED` : "ALL PASS");
process.exit(failures ? 1 : 0);
