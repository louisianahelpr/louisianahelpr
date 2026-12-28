#!/usr/bin/env node
/**
 * PGlite proof for DBU-01: 20261228061101_dbu01_open_orders_never_leave_the_list.sql. An order that is still open never
 * leaves declutter_my_cart, whatever its age; a finished one older than 30 days comes back with p_older => true only.
 *
 *   node src/test/pglite/dbu01OpenOrdersStay.pglite.mjs                     # ALL PASS (migration 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/dbu01OpenOrdersStay.pglite.mjs  # RED: the old paid orders are gone
 *
 * World: the PREVIOUS declutter_my_cart (20261226085416) on cut-down tables carrying the columns it reads.
 */
import os from "node:os";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG_DIR = fileURLToPath(new URL("../../../supabase/migrations/", import.meta.url));
const prev = readFileSync(MIG_DIR + "20261226085416_sell01_my_cart_seller_state.sql", "utf8");
const mig = readFileSync(MIG_DIR + "20261228061101_dbu01_open_orders_never_leave_the_list.sql", "utf8");

let failures = 0;
const check = (ok, name) => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}`); if (!ok) failures++; };
const U = (n) => `11111111-0000-0000-0000-0000000000${String(n).padStart(2, "0")}`;
const SAM = U(1), ANN = U(2), EVE = U(3);
const O = (n) => `33333333-0000-0000-0000-0000000000${String(n).padStart(2, "0")}`;

const db = await PGlite.create();
await db.exec(`
  CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
  CREATE SCHEMA auth;
  CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS
    $f$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $f$;
  CREATE FUNCTION public.seed_hidden_in_discovery() RETURNS boolean LANGUAGE sql STABLE AS $f$ SELECT true $f$;
  CREATE FUNCTION public.declutter_hold_length(p_price integer, p_source text) RETURNS interval LANGUAGE sql STABLE AS $f$ SELECT interval '24 hours' $f$;
  CREATE TABLE public.declutter_items (id uuid PRIMARY KEY, title text, porch_ok boolean, handovers text[], is_seed boolean NOT NULL DEFAULT false);
  CREATE TABLE public.declutter_item_photos (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), item_id uuid NOT NULL,
    storage_path text NOT NULL, position integer NOT NULL);
  CREATE TABLE public.declutter_orders (id uuid PRIMARY KEY, status text, handover text, premium_cents integer,
    total_cents integer, delivery_cents integer, stripe_checkout_session_id text, book_by timestamptz);
  CREATE TABLE public.declutter_order_deliveries (order_id uuid, task_id uuid);
  CREATE TABLE public.declutter_bookings (order_id uuid PRIMARY KEY, slot_start timestamptz);
  CREATE FUNCTION public.declutter_seller_delivery_rules() RETURNS jsonb LANGUAGE sql IMMUTABLE AS $f$ SELECT '{"not_delivered_after_minutes": 60}'::jsonb $f$;
  CREATE TABLE public.profiles (user_id uuid, full_name text);
  CREATE FUNCTION public.declutter_names_hidden(a uuid, b uuid) RETURNS boolean LANGUAGE sql STABLE AS $f$ SELECT false $f$;
  CREATE FUNCTION public.member_display_name(a text, b text) RETURNS text LANGUAGE sql IMMUTABLE AS $f$ SELECT a $f$;
  CREATE TABLE public.declutter_handovers (order_id uuid PRIMARY KEY, set_out_at timestamptz, picked_up_at timestamptz,
    confirmed_at timestamptz, seller_confirmed_at timestamptz, no_show_reported_at timestamptz,
    no_show_answer_by timestamptz, buyer_no_show_reported_at timestamptz, buyer_no_show_answer_by timestamptz);
  CREATE TABLE public.declutter_seller_deliveries (order_id uuid PRIMARY KEY, status text, slot_end timestamptz,
    delivered_at timestamptz, proposed_start timestamptz, proposed_by text);
  CREATE TABLE public.shipments (declutter_order_id uuid, accepted_at timestamptz);
  CREATE TABLE public.declutter_problems (order_id uuid, status text);
  CREATE TABLE public.declutter_refund_requests (order_id uuid, status text);
  CREATE TABLE public.declutter_cart_items (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), item_id uuid, item_title text,
    seller_id uuid, buyer_id uuid, list_price_cents integer, price_cents integer, status text, checkout_by timestamptz,
    order_id uuid, closed_at timestamptz, swap_id uuid, source text, created_at timestamptz NOT NULL DEFAULT now());
`);
// name, days since bought, order status, extra
const line = async (n, name, days, status, extra = "") => {
  await db.exec(`INSERT INTO public.declutter_orders (id, status, handover, total_cents) VALUES ('${O(n)}', '${status}', 'porch', 1000);
    INSERT INTO public.declutter_cart_items (item_title, seller_id, buyer_id, price_cents, status, checkout_by, order_id, created_at)
      VALUES ('${name}', '${SAM}', '${ANN}', 1000, '${status === "refunded" ? "cancelled_by_seller" : "paid"}', now() - interval '${days} days', '${O(n)}', now() - interval '${days} days'); ${extra}`);
};
await line(1, "Old, paid", 45, "paid");
await line(2, "Old, handed over, problem open", 45, "handed_over", `INSERT INTO public.declutter_problems VALUES ('${O(2)}', 'open');`);
await line(3, "Old, handed over, refund offered", 45, "handed_over", `INSERT INTO public.declutter_refund_requests VALUES ('${O(3)}', 'offered');`);
await line(4, "Old, handed over yesterday", 45, "handed_over", `INSERT INTO public.declutter_handovers (order_id, confirmed_at) VALUES ('${O(4)}', now() - interval '1 day');`);
await line(5, "Old, finished", 45, "handed_over", `INSERT INTO public.declutter_handovers (order_id, confirmed_at) VALUES ('${O(5)}', now() - interval '40 days');`);
await line(6, "Old, refunded", 50, "refunded");
await line(7, "New, paid", 2, "paid");
await line(8, "Old, never paid", 45, "expired");
await db.exec(prev);

const runs = process.env.NEW_MIGRATION === "skip" ? 0 : 3;
let applyError = null;
for (let i = 0; i < runs; i++) {
  try { await db.exec(mig); } catch (e) { applyError = String(e.message ?? e); break; }
}
check(applyError === null, `applied x${runs} -> ${applyError ?? "ok"}`);
const titles = async (uid, call) => {
  await db.exec(`SELECT set_config('request.jwt.claim.sub', '${uid}', false)`);
  try { return (await db.query(`SELECT item_title FROM public.${call}`)).rows.map((r) => r.item_title); } catch (e) { return [String(e.message ?? e)]; }
};
const same = (a, b) => JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());
const OPEN = ["Old, paid", "Old, handed over, problem open", "Old, handed over, refund offered", "Old, handed over yesterday", "New, paid"];
for (const [who, uid] of [["buyer", ANN], ["seller", SAM]]) {
  const now = await titles(uid, "declutter_my_cart()");
  check(same(now, OPEN), `${who}: every open order is listed, whatever its age -> ${JSON.stringify(now)}`);
  const older = await titles(uid, "declutter_my_cart(p_older => true)");
  check(same(older, ["Old, finished", "Old, refunded"]), `${who}: older finished orders are found, and only those -> ${JSON.stringify(older)}`);
}
check((await titles(EVE, "declutter_my_cart(p_older => true)")).length === 0, "someone on neither side gets no rows");
// 250 finished lines this month never push an open order out.
await db.exec(`INSERT INTO public.declutter_cart_items (item_title, seller_id, buyer_id, price_cents, status, checkout_by) SELECT 'Ended ' || g, '${SAM}', '${ANN}', 100, 'missed', now() - interval '60 days' FROM generate_series(1, 250) g`);
const many = await titles(ANN, "declutter_my_cart()");
check(OPEN.filter((t) => t !== "Old, handed over yesterday").every((t) => many.includes(t)) && many.length <= 210, `the 200-row cap drops finished lines, never an open order (${many.length} rows)`);
const g = (await db.query(`SELECT has_function_privilege('anon', oid, 'EXECUTE') AS anon, has_function_privilege('authenticated', oid, 'EXECUTE') AS auth FROM pg_proc WHERE proname = 'declutter_my_cart'`)).rows;
check(g.length === 1 && g[0].anon === false && g[0].auth === true, `one function; anon no, authenticated yes -> ${JSON.stringify(g)}`);
console.log(failures ? `${failures} FAILED` : "ALL PASS");
process.exit(failures ? 1 : 0);
