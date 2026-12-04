#!/usr/bin/env node
/**
 * PGlite proof for 20261203201747_declutter_booked_notice_names_door_place.sql (fix queue 12-03 Q1-06 review, DEC-159):
 * the seller's "Pickup booked" / "Pickup time changed" notice from declutter_book_pickup names the door place the buyer
 * picked at checkout (declutter_order_porch_places): "Pickup is Thu Dec 3 at 3:00 PM, at Office (412 Jefferson St)."
 *
 *   node src/test/pglite/declutterBookedNoticeNamesDoorPlace.pglite.mjs                     # ALL PASS (applied 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/declutterBookedNoticeNamesDoorPlace.pglite.mjs  # RED: the old body
 *
 * The old body is cut out of 20261103221614 (its CREATE through its GRANT), so the skip run reads exactly what prod has.
 * The helpers it calls (lock, side, windows, the porch window words, the handover code) are small stubs here; their
 * own rules have their own proofs. declutter_notify is a plain insert.
 */
import { readFileSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const url = (p) => new URL(`../../../supabase/migrations/${p}`, import.meta.url).pathname;
const OLD_FILE = readFileSync(url("20261103221614_q2390_review_refund_withdraw_no_show_cancel_book_not_found_is_404.sql"), "utf8");
const from = OLD_FILE.indexOf("CREATE OR REPLACE FUNCTION public.declutter_book_pickup(p_order_id uuid, p_slot_start timestamptz)");
const toMark = "GRANT EXECUTE ON FUNCTION public.declutter_book_pickup(uuid, timestamptz) TO authenticated, service_role;";
const BASE = OLD_FILE.slice(from, OLD_FILE.indexOf(toMark) + toMark.length);
const NEW = readFileSync(process.env.MIGRATION_PATH ?? url("20261203201747_declutter_booked_notice_names_door_place.sql"), "utf8");
const skip = process.env.NEW_MIGRATION === "skip";
if (skip) console.log("NEW_MIGRATION=skip: running the OLD declutter_book_pickup (expect FAILs)");
let pass = 0;
let fail = 0;
const ok = (cond, msg) => { if (cond) { pass++; console.log(`PASS ${msg}`); } else { fail++; console.log(`FAIL ${msg}`); } };
ok(from > 0 && BASE.length > 1000, "the old body is found in 20261103221614");

const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const [BUYER, SELLER] = [1, 2].map(id);

const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT NULLIF(current_setting('test.uid', true), '')::uuid $$;
CREATE TABLE public.declutter_orders (id uuid PRIMARY KEY, buyer_id uuid, seller_id uuid, status text, handover text, paid_at timestamptz,
  pickup_slot_start timestamptz, pickup_slot_end timestamptz);
CREATE TABLE public.declutter_bookings (order_id uuid PRIMARY KEY, buyer_id uuid, seller_id uuid, slot_start timestamptz, slot_end timestamptz,
  porch_mode text, porch_until timestamptz, buyer_reschedules integer NOT NULL DEFAULT 0, seller_reschedules integer NOT NULL DEFAULT 0,
  buyer_rebooked boolean NOT NULL DEFAULT false, updated_at timestamptz);
CREATE TABLE public.declutter_handovers (order_id uuid PRIMARY KEY, code text);
CREATE TABLE public.declutter_problems (order_id uuid, status text);
CREATE TABLE public.declutter_order_porch_places (order_id uuid PRIMARY KEY, label text, area text, address text);
CREATE TABLE public.notifications (id serial PRIMARY KEY, user_id uuid, title text, message text, link text);
CREATE FUNCTION public.is_caller_banned() RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
CREATE FUNCTION public.declutter_lock_order(p uuid) RETURNS public.declutter_orders LANGUAGE sql AS $$ SELECT * FROM public.declutter_orders WHERE id = p FOR UPDATE $$;
CREATE FUNCTION public.declutter_order_side(b uuid, s uuid, u uuid) RETURNS text LANGUAGE sql AS
  $$ SELECT CASE WHEN u = b THEN 'buyer' WHEN u = s THEN 'seller' END $$;
CREATE FUNCTION public.declutter_order_slot_in_windows(o uuid, s uuid, t timestamptz) RETURNS boolean LANGUAGE sql AS $$ SELECT true $$;
CREATE FUNCTION public.declutter_checkout_pickup_end(o uuid, s uuid, h text, t timestamptz) RETURNS timestamptz LANGUAGE sql AS $$ SELECT NULL::timestamptz $$;
CREATE FUNCTION public.declutter_pickup_when(o uuid) RETURNS text LANGUAGE sql AS $$ SELECT 'Sat 12/5, 3–5 PM' $$;
CREATE FUNCTION public.declutter_new_handover_code() RETURNS text LANGUAGE sql AS $$ SELECT '1234' $$;
CREATE FUNCTION public.declutter_notify(p_user uuid, p_type text, p_title text, p_message text, p_link text, p_other uuid DEFAULT NULL)
  RETURNS void LANGUAGE sql AS $$ INSERT INTO public.notifications (user_id, title, message, link) VALUES (p_user, p_title, p_message, p_link) $$;
`);
await db.exec(BASE);
if (!skip) {
  for (let i = 0; i < 3; i++) {
    try { await db.exec(NEW); ok(true, `the migration applies (run ${i + 1} of 3)`); } catch (e) { ok(false, `the migration applies (run ${i + 1}): ${e.message}`); }
  }
}
const q = async (sql, params) => { try { return (await db.query(sql, params)).rows; } catch (e) { return { error: e.message }; } };
let n = 100;
async function order(handover, place) {
  const oid = id(++n);
  await q(`INSERT INTO public.declutter_orders (id, buyer_id, seller_id, status, handover, paid_at) VALUES ($1, $2, $3, 'paid', $4, now())`, [oid, BUYER, SELLER, handover]);
  if (place) await q(`INSERT INTO public.declutter_order_porch_places VALUES ($1, $2, $3, $4)`, [oid, place.label, place.area, place.address]);
  return oid;
}
const book = async (uid, oid, hoursAhead) => {
  await q(`SELECT set_config('test.uid', $1, false)`, [uid]);
  const r = await q(`SELECT public.declutter_book_pickup($1, date_trunc('hour', now()) + make_interval(hours => $2)) AS r`, [oid, hoursAhead]);
  await q(`SELECT set_config('test.uid', '', false)`);
  return r;
};
const lastTo = async (uid) => (await q(`SELECT title, message FROM public.notifications WHERE user_id = $1 ORDER BY id DESC LIMIT 1`, [uid]))?.[0] ?? {};
const WHEN = "[A-Z][a-z]{2} [A-Z][a-z]{2} \\d{1,2} at \\d{1,2}:\\d{2} [AP]M";

const DOOR = await order("pickup_home", { label: "Office", area: "Lafayette", address: "412 Jefferson St, Lafayette" });
const r1 = await book(BUYER, DOOR, 30);
const m1 = await lastTo(SELLER);
ok(!r1.error && m1.title === "Pickup booked" && new RegExp(`^Pickup is ${WHEN}, at Office \\(412 Jefferson St, Lafayette\\)\\.$`).test(m1.message ?? ""),
   `DEC-159 review: the seller's "Pickup booked" names the place the buyer picked (${m1.message ?? JSON.stringify(r1)})`);
await book(BUYER, DOOR, 50);
const m2 = await lastTo(SELLER);
ok(m2.title === "Pickup time changed" && /, at Office \(412 Jefferson St, Lafayette\)\.$/.test(m2.message ?? ""), `DEC-159 review:   and so does "Pickup time changed" (${m2.message})`);
await book(SELLER, DOOR, 70);
const m3 = await lastTo(BUYER);
ok(new RegExp(`^Pickup is ${WHEN}\\.$`).test(m3.message ?? ""), `DEC-159 review:   the buyer's notice (a seller's move) reads as before (${m3.message})`);

const NOLABEL = await order("pickup_home", { label: null, area: "Lafayette", address: "9 Pine St" });
await book(BUYER, NOLABEL, 30);
ok(/, at 9 Pine St\.$/.test((await lastTo(SELLER)).message ?? ""), `DEC-159 review:   a place with no label names its address (${(await lastTo(SELLER)).message})`);
const NOPLACE = await order("pickup_home", null);
await book(BUYER, NOPLACE, 30);
ok(new RegExp(`^Pickup is ${WHEN}\\.$`).test((await lastTo(SELLER)).message ?? ""), `DEC-159 review:   an order with no frozen place reads as before (${(await lastTo(SELLER)).message})`);
const MEET = await order("meetup", { label: "Office", area: "Lafayette", address: "412 Jefferson St" });
await book(BUYER, MEET, 30);
ok(new RegExp(`^Pickup is ${WHEN}\\.$`).test((await lastTo(SELLER)).message ?? ""), `DEC-159 review:   a meetup reads as before (${(await lastTo(SELLER)).message})`);
const PORCH = await order("porch", { label: "Home", area: "Lafayette", address: "1 Oak St" });
await book(BUYER, PORCH, 30);
ok((await lastTo(SELLER)).message === "Pickup is Sat 12/5, 3–5 PM.", `DEC-159 review:   a porch pickup keeps its window words (${(await lastTo(SELLER)).message})`);

const acl = await q(`SELECT coalesce(proacl::text, '') a FROM pg_proc WHERE proname = 'declutter_book_pickup'`);
ok(Array.isArray(acl) && acl.length === 1 && !/anon=|(^|[{,])=X/.test(acl[0].a) && /authenticated=X/.test(acl[0].a), `grants as before: never anon or PUBLIC (${JSON.stringify(acl)})`);

console.log(`\n${pass} PASS, ${fail} FAIL`);
process.exit(fail ? 1 : 0);
