#!/usr/bin/env node
/**
 * PGlite proof for 20261228061307_dbu_porch_pickup_one_table_of_states.sql (DBU-02, DBU-03, DBU-04, DBU-12), the server
 * half of docs/specs/declutter-porch-pickup.md.
 *
 *   node src/test/pglite/dbuPorchPickupStates.pglite.mjs                     # ALL PASS (migration 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/dbuPorchPickupStates.pglite.mjs  # RED: the bodies before it
 *
 * The old bodies come verbatim from their newest CREATE before this migration. The helpers they call are stubs that
 * record; declutter_pickup_when, declutter_pickup_anchor's rule and the tables' columns are the real ones.
 */
import os from "node:os";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG_DIR = fileURLToPath(new URL("../../../supabase/migrations/", import.meta.url));
const read = (f) => readFileSync(MIG_DIR + f, "utf8");
function cutFn(file, name) {
  const s = read(file);
  const at = Math.max(s.lastIndexOf(`CREATE OR REPLACE FUNCTION public.${name}(`), s.lastIndexOf(`CREATE FUNCTION public.${name}(`));
  if (at < 0) throw new Error(`${name} not in ${file}`);
  const tag = /AS\s+(\$[a-zA-Z_]*\$)/.exec(s.slice(at));
  const body = at + tag.index + tag[0].length;
  return `${s.slice(at, s.indexOf(tag[1], body) + tag[1].length)};`;
}
const OLD = [
  cutFn("20261101230519_declutter_book_by.sql", "declutter_pickup_when"),
  cutFn("20261215210440_dec175_buyer_answers_seller_no_show.sql", "declutter_report_no_show"),
  cutFn("20261207174354_declutter_booked_notice_names_the_item.sql", "declutter_book_pickup"),
  cutFn("20261211170000_declutter_no_helpr_becomes_a_meetup.sql", "declutter_pickup_reminder_sweep"),
  cutFn("20261228061101_dbu01_open_orders_never_leave_the_list.sql", "declutter_my_cart"),
];

let failures = 0;
const check = (ok, name) => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}`); if (!ok) failures++; };
const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const [BUYER, SELLER] = [1, 2].map(id);

const db = await PGlite.create();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
CREATE TABLE public.declutter_orders (id uuid PRIMARY KEY, status text NOT NULL DEFAULT 'paid', handover text NOT NULL DEFAULT 'porch',
  paid_with text NOT NULL DEFAULT 'card', buyer_id uuid, seller_id uuid, paid_at timestamptz NOT NULL DEFAULT now(), book_by timestamptz,
  pickup_slot_start timestamptz, pickup_slot_end timestamptz, premium_cents integer, total_cents integer, delivery_cents integer,
  stripe_checkout_session_id text, is_seed boolean DEFAULT false);
CREATE TABLE public.declutter_bookings (order_id uuid PRIMARY KEY, buyer_id uuid, seller_id uuid, slot_start timestamptz,
  slot_end timestamptz, pickup_day date, porch_mode text, porch_until timestamptz, buyer_missed_at timestamptz,
  buyer_reschedules integer NOT NULL DEFAULT 0, seller_reschedules integer NOT NULL DEFAULT 0, buyer_rebooked boolean NOT NULL DEFAULT false,
  reminded_slot_start timestamptz, updated_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE public.declutter_handovers (order_id uuid PRIMARY KEY, code text, set_out_at timestamptz, set_out_photo_path text,
  set_out_note text, set_out_distance_m integer, missed_set_out_photo_path text, picked_up_at timestamptz, confirmed_at timestamptz,
  seller_confirmed_at timestamptz, no_show_reported_at timestamptz, no_show_answer_by timestamptz, buyer_no_show_reported_at timestamptz,
  buyer_no_show_answer_by timestamptz, porch_quiet_alerted_at timestamptz,
  CONSTRAINT declutter_handovers_set_out CHECK ((set_out_at IS NULL) = (set_out_photo_path IS NULL)));
CREATE TABLE public.declutter_problems (order_id uuid, status text);
CREATE TABLE public.declutter_refund_requests (order_id uuid, status text);
CREATE TABLE public.declutter_items (id uuid PRIMARY KEY, title text, porch_ok boolean, handovers text[], is_seed boolean NOT NULL DEFAULT false);
CREATE TABLE public.declutter_item_photos (item_id uuid, storage_path text, position integer);
CREATE TABLE public.declutter_cart_items (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), item_id uuid, item_title text, seller_id uuid, buyer_id uuid,
  list_price_cents integer, price_cents integer, status text, checkout_by timestamptz, order_id uuid, closed_at timestamptz, swap_id uuid,
  source text, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE public.declutter_order_deliveries (order_id uuid, task_id uuid);
CREATE TABLE public.declutter_seller_deliveries (order_id uuid PRIMARY KEY, status text, slot_end timestamptz, delivered_at timestamptz,
  proposed_start timestamptz, proposed_by text);
CREATE TABLE public.shipments (declutter_order_id uuid, accepted_at timestamptz);
CREATE TABLE public.declutter_order_meetups (order_id uuid, spot_name text);
CREATE TABLE public.profiles (user_id uuid, full_name text);
CREATE TABLE public.user_roles (user_id uuid, role text);
CREATE TABLE public.error_logs (severity text, message text, tags jsonb, context jsonb);
CREATE TABLE public.notices (user_id uuid, title text, message text);
CREATE FUNCTION public.is_caller_banned() RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT false $$;
CREATE FUNCTION public.is_test_subject(p uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT false $$;
CREATE FUNCTION public.seed_hidden_in_discovery() RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT true $$;
CREATE FUNCTION public.declutter_hold_length(p integer, s text) RETURNS interval LANGUAGE sql STABLE AS $$ SELECT interval '24 hours' $$;
CREATE FUNCTION public.declutter_seller_delivery_rules() RETURNS jsonb LANGUAGE sql IMMUTABLE AS $$ SELECT '{"not_delivered_after_minutes": 60}'::jsonb $$;
CREATE FUNCTION public.declutter_names_hidden(a uuid, b uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT false $$;
CREATE FUNCTION public.member_display_name(a text, b text) RETURNS text LANGUAGE sql IMMUTABLE AS $$ SELECT a $$;
CREATE FUNCTION public.declutter_lock_order(p uuid) RETURNS public.declutter_orders LANGUAGE sql AS $$ SELECT * FROM public.declutter_orders WHERE id = p FOR UPDATE $$;
CREATE FUNCTION public.declutter_order_side(b uuid, s uuid, u uuid) RETURNS text LANGUAGE sql IMMUTABLE AS $$ SELECT CASE WHEN b = u THEN 'buyer' WHEN s = u THEN 'seller' END $$;
CREATE FUNCTION public.declutter_pickup_anchor(s timestamptz, d date) RETURNS timestamptz LANGUAGE sql STABLE AS
  $$ SELECT CASE WHEN d IS NOT NULL THEN ((d + 1)::timestamp AT TIME ZONE 'America/Chicago') ELSE s END $$;
CREATE FUNCTION public.declutter_start_no_show_answer(p uuid) RETURNS jsonb LANGUAGE sql AS $$ SELECT jsonb_build_object('result', 'seller_told') $$;
CREATE FUNCTION public.declutter_order_slot_in_windows(o uuid, s uuid, t timestamptz) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT true $$;
CREATE FUNCTION public.declutter_checkout_pickup_end(o uuid, s uuid, h text, t timestamptz) RETURNS timestamptz LANGUAGE sql STABLE AS $$ SELECT t + interval '2 hours' $$;
CREATE FUNCTION public.declutter_door_place_line(o uuid, s uuid) RETURNS text LANGUAGE sql STABLE AS $$ SELECT NULL::text $$;
CREATE FUNCTION public.declutter_new_handover_code() RETURNS text LANGUAGE sql AS $$ SELECT 'x' $$;
CREATE FUNCTION public.declutter_order_items_named(p uuid) RETURNS text LANGUAGE sql STABLE AS $$ SELECT '"Lamp"' $$;
CREATE FUNCTION public.declutter_notice_about(p uuid) RETURNS void LANGUAGE sql AS $$ SELECT $$;
CREATE FUNCTION public.declutter_notice_ref(p uuid) RETURNS void LANGUAGE sql AS $$ SELECT $$;
CREATE FUNCTION public.declutter_notify(u uuid, y text, t text, m text, l text, o uuid DEFAULT NULL) RETURNS void LANGUAGE sql AS $$ INSERT INTO public.notices VALUES (u, t, m) $$;
CREATE FUNCTION public.declutter_pickup_remind(u uuid, t text, m text, l text, o uuid DEFAULT NULL) RETURNS void LANGUAGE sql AS $$ INSERT INTO public.notices VALUES (u, t, m) $$;
INSERT INTO public.declutter_items VALUES ('${id(50)}', 'Lamp', true, '{porch}');
${OLD.join("\n")}
`);
const runs = process.env.NEW_MIGRATION === "skip" ? 0 : 3;
let applyError = null;
for (let i = 0; i < runs; i++) { try { await db.exec(read("20261228061307_dbu_porch_pickup_one_table_of_states.sql")); } catch (e) { applyError = String(e.message ?? e); break; } }
check(applyError === null, `applied x${runs} -> ${applyError ?? "ok"}`);

let n = 100;
/** A paid porch order with a 2-hour window starting `min` minutes from now; `out` minutes ago the photo went in. */
async function order(min, { out = null, extra = "" } = {}) {
  const o = id(++n);
  await db.exec(`INSERT INTO public.declutter_orders (id, buyer_id, seller_id, pickup_slot_start, pickup_slot_end) VALUES ('${o}', '${BUYER}', '${SELLER}', now() + interval '${min} minutes', now() + interval '${min + 120} minutes');
    INSERT INTO public.declutter_bookings (order_id, buyer_id, seller_id, slot_start, slot_end) SELECT id, buyer_id, seller_id, pickup_slot_start, pickup_slot_start + interval '30 minutes' FROM public.declutter_orders WHERE id = '${o}';
    INSERT INTO public.declutter_handovers (order_id, code, set_out_at, set_out_photo_path) VALUES ('${o}', 'x', ${out === null ? "NULL, NULL" : `now() - interval '${out} minutes', 'p.jpg'`});
    INSERT INTO public.declutter_cart_items (item_id, item_title, seller_id, buyer_id, price_cents, status, checkout_by, order_id) VALUES ('${id(50)}', 'Lamp', '${SELLER}', '${BUYER}', 1000, 'paid', now(), '${o}'); ${extra}`);
  return o;
}
const as = (u) => db.exec(`SELECT set_config('request.jwt.claim.sub', '${u}', false)`);
const call = async (u, sql) => { await as(u); try { return (await db.query(`SELECT ${sql} AS r`)).rows[0].r; } catch (e) { return `${e.message} | ${e.hint ?? ""}`; } };
const row = async (o) => (await db.query(`SELECT * FROM public.declutter_handovers WHERE order_id = '${o}'`)).rows[0];
const said = async (u) => { const r = (await db.query(`SELECT message FROM public.notices WHERE user_id = '${u}'`)).rows.map((x) => x.message); await db.exec("DELETE FROM public.notices"); return r.join(" / "); };

// DBU-03: 40 minutes into a 2-hour window, and once it ended.
const during = await call(BUYER, `public.declutter_report_no_show('${await order(-40)}')`);
check(/too_early/.test(String(during)) && /until the end of your pickup time/.test(String(during)), `DBU-03 40 minutes into the 2-hour window: too early -> ${JSON.stringify(during)}`);
const after = await call(BUYER, `public.declutter_report_no_show('${await order(-125)}')`);
check(after?.result === "seller_told", `DBU-03 once the window ended: taken -> ${JSON.stringify(after)}`);
const later = await order(-125, { extra: "" });
await db.exec(`UPDATE public.declutter_bookings SET porch_until = now() + interval '1 hour' WHERE order_id = '${later}'`);
check(/too_early/.test(String(await call(BUYER, `public.declutter_report_no_show('${later}')`))), "DBU-03 the seller's later \"out until\" is waited for");

// DBU-04: once it is out the buyer can't move it to another day (they may have it already); the seller's own move clears
// the photo; the same day keeps it. Who ends up with the money: porchWhoGetsTheMoney.pglite.mjs.
const moved = await order(-60, { out: 30 });
await db.exec("DELETE FROM public.notices");
const mv = await call(BUYER, `public.declutter_book_pickup('${moved}', now() + interval '3 days')`);
const m = await row(moved);
check(/^seller_set_out \| .*can't pick another day\. Message the seller: they can move it\./.test(String(mv)) && m.set_out_at !== null && m.set_out_photo_path === "p.jpg", `DBU-04 it is out: the buyer's move to another day is refused, and says what to do -> ${JSON.stringify(mv)}`);
check((await said(SELLER)) === "", "DBU-04 a refused move tells the seller nothing");
const early = await order(60 * 24);
await call(BUYER, `public.declutter_book_pickup('${early}', now() + interval '3 days')`);
check(/Put it out by then and post the porch photo/.test(await said(SELLER)), "DBU-04 not out yet: the buyer moves it, and the seller is told by when");
const bySeller = await order(60 * 24, { out: 5 });
await call(SELLER, `public.declutter_book_pickup('${bySeller}', now() + interval '4 days')`);
const toBuyer = await said(BUYER), kept = await row(bySeller);
check(kept.set_out_photo_path === null && kept.missed_set_out_photo_path === "p.jpg", "DBU-04 the seller moves it: the old photo no longer counts, and is kept");
check(kept.set_out_at === null && /We'll tell you when it's out\. Don't go before then\./.test(toBuyer), `DBU-04 the seller moves it: the buyer is told to wait for it -> ${toBuyer}`);
const same = await order(-60, { out: 10 });
await db.exec(`UPDATE public.declutter_handovers SET set_out_at = (((now() + interval '3 days') AT TIME ZONE 'America/Chicago')::date + time '12:00') AT TIME ZONE 'America/Chicago' WHERE order_id = '${same}'`);
await call(BUYER, `public.declutter_book_pickup('${same}', (((now() + interval '3 days') AT TIME ZONE 'America/Chicago')::date + time '15:00') AT TIME ZONE 'America/Chicago')`);
check((await row(same)).set_out_at !== null && !/Put it out/.test(await said(SELLER)), "DBU-04 moved within the day it is out: the photo stays and nobody is asked twice");

// DBU-12: the reminder an hour before.
await db.exec("DELETE FROM public.declutter_bookings; DELETE FROM public.notices;");
await order(55);
await db.query("SELECT public.declutter_pickup_reminder_sweep()");
const both = (await db.query("SELECT user_id, message FROM public.notices")).rows;
const b = both.find((x) => x.user_id === BUYER)?.message ?? "", s = both.find((x) => x.user_id === SELLER)?.message ?? "";
check(/^Your porch pickup of Lamp is \w{3} \d+\/\d+, .+–.+ [AP]M\. We'll tell you when it's out\. Don't go before then\. If you can't make it, move the time now in your order\.$/.test(b), `DBU-12 the buyer: the window, and not to go yet -> ${b}`);
check(/^The buyer picks up Lamp from your porch \w{3} \d+\/\d+, .+–.+ [AP]M\. Put it out and post the porch photo by \d+:\d\d [AP]M\.$/.test(s), `DBU-12 the seller: by when -> ${s}`);
await db.exec("DELETE FROM public.declutter_bookings; DELETE FROM public.notices;");
await order(55, { out: 5 });
await db.query("SELECT public.declutter_pickup_reminder_sweep()");
const outNow = (await db.query("SELECT user_id, message FROM public.notices")).rows;
check(outNow.length === 1 && outNow[0].user_id === BUYER && /It's out\. Pick it up, then tap I got it in Buying\./.test(outNow[0].message), `DBU-12 already out: only the buyer, told it's out -> ${JSON.stringify(outNow.map((x) => x.message))}`);
check((await db.query("SELECT count(*)::int AS n FROM public.error_logs")).rows[0].n === 0, "no reminder failed");

// DBU-02: the cart says when the window ended with no photo.
await db.exec("DELETE FROM public.declutter_cart_items");
const quiet = await order(-200), isOut = await order(-200, { out: 100 });
await as(BUYER);
const cart = (await db.query("SELECT order_id, buyer_state FROM public.declutter_my_cart()")).rows;
const late = (o) => cart.find((r) => r.order_id === o)?.buyer_state?.late_from ?? null;
check(late(quiet) !== null && Math.abs(Date.parse(late(quiet)) - (Date.now() - 80 * 60_000)) < 60_000, `DBU-02 no photo: late from the window's end -> ${late(quiet)}`);
check(late(isOut) === null, "DBU-02 the photo is in: not late");
console.log(failures ? `${failures} FAILED` : "ALL PASS");
process.exit(failures ? 1 : 0);
