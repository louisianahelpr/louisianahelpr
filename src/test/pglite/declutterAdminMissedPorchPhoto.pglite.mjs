#!/usr/bin/env node
/**
 * PGlite proof for 20261203201746_declutter_admin_problem_keeps_missed_porch_photo.sql (fix queue 12-03 Q1-06 review,
 * DEC-155): after the porch seller reports a missed pickup, set_out_photo_path is NULL and the old photo sits in
 * declutter_handovers.missed_set_out_photo_path (20261203175522; declutterPorchNoShowAndFreePause.pglite.mjs proves
 * that move). The admin's problem detail (declutter_admin_open_problems) must still carry that photo.
 *
 *   node src/test/pglite/declutterAdminMissedPorchPhoto.pglite.mjs                     # ALL PASS (applied 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/declutterAdminMissedPorchPhoto.pglite.mjs  # RED: the old read (20261029231235)
 *
 * The old body is cut out of 20261029231235 (its DROP through its GRANT) so the skip run reads exactly what prod has.
 */
import { readFileSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const url = (p) => new URL(`../../../supabase/migrations/${p}`, import.meta.url).pathname;
const OLD_FILE = readFileSync(url("20261029231235_declutter_admin_part_refund.sql"), "utf8");
const from = OLD_FILE.indexOf("DROP FUNCTION IF EXISTS public.declutter_admin_open_problems(boolean);");
const toMark = "GRANT EXECUTE ON FUNCTION public.declutter_admin_open_problems(boolean) TO authenticated, service_role;";
const BASE = OLD_FILE.slice(from, OLD_FILE.indexOf(toMark) + toMark.length);
const NEW = readFileSync(process.env.MIGRATION_PATH ?? url("20261203201746_declutter_admin_problem_keeps_missed_porch_photo.sql"), "utf8");
const skip = process.env.NEW_MIGRATION === "skip";
if (skip) console.log("NEW_MIGRATION=skip: running the OLD admin read (expect FAILs)");
let pass = 0;
let fail = 0;
const ok = (cond, msg) => { if (cond) { pass++; console.log(`PASS ${msg}`); } else { fail++; console.log(`FAIL ${msg}`); } };
ok(from > 0 && BASE.includes("CREATE OR REPLACE FUNCTION public.declutter_admin_open_problems"), "the old body is found in 20261029231235");

const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const [BUYER, SELLER, ADMIN, ORDER, SEED_ORDER] = [1, 2, 3, 10, 11].map(id);
const OLD_PHOTO = `${SELLER}/declutter/handover/${ORDER}/out-1.jpg`;

const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT NULLIF(current_setting('test.uid', true), '')::uuid $$;
CREATE TYPE public.app_role AS ENUM ('admin', 'user');
CREATE TABLE public.user_roles (user_id uuid, role text);
CREATE FUNCTION public.has_role(p_user uuid, p_role public.app_role) RETURNS boolean LANGUAGE sql STABLE AS
  $$ SELECT EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id = p_user AND r.role = p_role::text) $$;
CREATE FUNCTION public.member_display_name(p_full text, p_fallback text DEFAULT 'A member') RETURNS text LANGUAGE sql IMMUTABLE AS
  $$ SELECT COALESCE(NULLIF(split_part(btrim(p_full), ' ', 1), ''), p_fallback) $$;
CREATE TABLE public.profiles (user_id uuid PRIMARY KEY, full_name text);
CREATE TABLE public.declutter_orders (id uuid PRIMARY KEY, buyer_id uuid, seller_id uuid, status text, handover text, items_cents integer,
  bundle_discount_cents integer, delivery_cents integer, premium_cents integer, tax_cents integer, total_cents integer, paid_at timestamptz,
  is_seed boolean NOT NULL DEFAULT false);
CREATE TABLE public.declutter_problems (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid, reporter_side text, reason text, note text,
  photo_paths text[], created_at timestamptz NOT NULL DEFAULT now(), status text NOT NULL DEFAULT 'open', other_side_note text, other_side_photo_paths text[]);
CREATE TABLE public.declutter_handovers (order_id uuid PRIMARY KEY, set_out_photo_path text, set_out_at timestamptz, picked_up_photo_path text,
  picked_up_at timestamptz, picked_up_distance_m integer, confirmed_at timestamptz, confirmed_by text, missed_set_out_photo_path text);
CREATE TABLE public.declutter_refund_requests (order_id uuid, offer_cents integer);
CREATE TABLE public.declutter_items (id uuid PRIMARY KEY, title text);
CREATE TABLE public.declutter_item_photos (item_id uuid, storage_path text, position integer);
CREATE TABLE public.declutter_cart_items (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), item_id uuid, order_id uuid, created_at timestamptz NOT NULL DEFAULT now());
INSERT INTO public.user_roles VALUES ('${ADMIN}', 'admin');
INSERT INTO public.profiles VALUES ('${BUYER}', 'Ann Buyer'), ('${SELLER}', 'Sam Seller');
INSERT INTO public.declutter_orders VALUES ('${ORDER}', '${BUYER}', '${SELLER}', 'paid', 'porch', 2500, 0, 0, 0, 0, 2500, now() - interval '3 days', false),
  ('${SEED_ORDER}', '${BUYER}', '${SELLER}', 'paid', 'porch', 900, 0, 0, 0, 0, 900, now() - interval '3 days', true);
INSERT INTO public.declutter_items VALUES ('${id(20)}', 'Crib');
INSERT INTO public.declutter_cart_items (item_id, order_id) VALUES ('${id(20)}', '${ORDER}');
-- The seller reported the missed pickup: the porch photo moved to missed_set_out_photo_path (20261203175522).
INSERT INTO public.declutter_handovers (order_id, set_out_photo_path, set_out_at, missed_set_out_photo_path) VALUES ('${ORDER}', NULL, NULL, '${OLD_PHOTO}');
INSERT INTO public.declutter_handovers (order_id, missed_set_out_photo_path) VALUES ('${SEED_ORDER}', 'x/declutter/handover/${SEED_ORDER}/s.jpg');
-- The buyer later reports a problem on the rebooked pickup.
INSERT INTO public.declutter_problems (order_id, reporter_side, reason, note, photo_paths) VALUES ('${ORDER}', 'buyer', 'not_received', 'It was not there', '{}'),
  ('${SEED_ORDER}', 'buyer', 'not_received', 'seed', '{}');
`);
await db.exec(BASE);
if (!skip) {
  for (let i = 0; i < 3; i++) {
    try { await db.exec(NEW); ok(true, `the migration applies (run ${i + 1} of 3)`); } catch (e) { ok(false, `the migration applies (run ${i + 1}): ${e.message}`); }
  }
}
const q = async (sql, params) => { try { return (await db.query(sql, params)).rows; } catch (e) { return { error: e.message }; } };
const asUser = async (uid, sql) => { await q(`SELECT set_config('test.uid', $1, false)`, [uid ?? ""]); const r = await q(sql); await q(`SELECT set_config('test.uid', '', false)`); return r; };

const rows = await asUser(ADMIN, `SELECT * FROM public.declutter_admin_open_problems(false)`);
const row = Array.isArray(rows) ? rows.find((r) => r.order_id === ORDER) : null;
ok(!!row && row.set_out_photo_path === null, `the order's live porch photo is cleared, as the missed-pickup report left it (${JSON.stringify(row?.set_out_photo_path)})`);
ok(!!row && row.missed_set_out_photo_path === OLD_PHOTO, `DEC-155 review: the admin's problem detail still carries the missed day's porch photo (${JSON.stringify(row?.missed_set_out_photo_path ?? rows)})`);
ok(!!row && row.item_titles?.[0] === "Crib" && row.seller_name === "Sam" && row.reporter_side === "buyer", "  the rest of the row reads as before (item, seller, reporter)");
ok(Array.isArray(rows) && !rows.some((r) => r.order_id === SEED_ORDER), "  a test order stays hidden without Show test listings");
const withTest = await asUser(ADMIN, `SELECT order_id FROM public.declutter_admin_open_problems(true)`);
ok(Array.isArray(withTest) && withTest.some((r) => r.order_id === SEED_ORDER), "  and shows with it");
const refused = await asUser(BUYER, `SELECT * FROM public.declutter_admin_open_problems(false)`);
ok(!!refused?.error && /not_admin/.test(refused.error), `  a member who is not an admin is refused (${JSON.stringify(refused)})`);
const acl = await q(`SELECT coalesce(proacl::text, '') a FROM pg_proc WHERE proname = 'declutter_admin_open_problems'`);
ok(Array.isArray(acl) && acl.length === 1 && !/anon=|(^|[{,])=X/.test(acl[0].a) && /authenticated=X/.test(acl[0].a), `  grants as before: never anon or PUBLIC (${JSON.stringify(acl)})`);

console.log(`\n${pass} PASS, ${fail} FAIL`);
process.exit(fail ? 1 : 0);
