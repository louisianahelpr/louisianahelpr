#!/usr/bin/env node
/**
 * Who gets the money on a porch pickup, for each order of taps (review of DBU-04, 2026-12-28; the table is
 * docs/specs/declutter-porch-pickup.md). The two outcomes that must never happen by themselves:
 *   - a buyer who has the item gets the money back;
 *   - a seller who never put it out is paid.
 * The real functions run: booking, porch photo, "I got it", "It wasn't put out", problems, the two 24-hour triggers and the
 * hourly sweep. Only the two endings are stand-ins, and they record which one was reached.
 *
 *   node src/test/pglite/porchWhoGetsTheMoney.pglite.mjs                    # ALL PASS (migrations 3x)
 *   PLANT=buyer-move node src/test/pglite/porchWhoGetsTheMoney.pglite.mjs   # RED: the buyer may move it once it is out
 *   PLANT=seller-move node src/test/pglite/porchWhoGetsTheMoney.pglite.mjs  # RED: after a seller's move the report refunds by itself
 */
import os from "node:os";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG_DIR = fileURLToPath(new URL("../../../supabase/migrations/", import.meta.url));
const read = (f) => readFileSync(MIG_DIR + f, "utf8");
function cutFn(src, name) {
  const at = src.lastIndexOf(`CREATE OR REPLACE FUNCTION public.${name}(`);
  if (at < 0) throw new Error(`${name} not found`);
  const tag = /AS\s+(\$[a-zA-Z_]*\$)/.exec(src.slice(at));
  const body = at + tag.index + tag[0].length;
  return `${src.slice(at, src.indexOf(tag[1], body) + tag[1].length)};`;
}
const PLANTS = {
  "buyer-move": ["IF o.handover = 'porch' AND EXISTS (SELECT 1 FROM public.declutter_handovers h WHERE h.order_id = o.id AND h.set_out_at IS NOT NULL\n", "IF false AND EXISTS (SELECT 1 FROM public.declutter_handovers h WHERE h.order_id = o.id AND h.set_out_at IS NOT NULL\n"],
  "seller-move": ["h.missed_set_out_photo_path IS NOT NULL AND b.seller_reschedules >= 1", "false"],
};
let PORCH = read("20261228061307_dbu_porch_pickup_one_table_of_states.sql");
if (process.env.PLANT) {
  const [find, put] = PLANTS[process.env.PLANT];
  if (PORCH.split(find).length !== 2) throw new Error("the planted text is not there exactly once");
  PORCH = PORCH.replace(find, () => put);
}
const BOTH = read("20261031004529_declutter_handover_both_confirm.sql");
const PROBLEMS = read("20261228061409_dbu10_dbu15_refund_return_and_free_problem_words.sql");
const SWEEP = read("20261228061203_dbu09_porch_reminders_say_a_step_that_works.sql");
const REAL = [
  cutFn(read("20261101230519_declutter_book_by.sql"), "declutter_pickup_when"),
  cutFn(PROBLEMS, "declutter_report_problem"), cutFn(PROBLEMS, "declutter_answer_no_show"),
  cutFn(read("20261215210440_dec175_buyer_answers_seller_no_show.sql"), "declutter_withdraw_problem"),
  cutFn(read("20261211171158_declutter_rough_pickup_spot.sql"), "declutter_porch_photo"),
  cutFn(read("20261230002531_porch_buyer_finishes_without_photo.sql"), "declutter_confirm_handover"),
  cutFn(BOTH, "declutter_start_no_show_answer"),
  cutFn(BOTH, "declutter_refuse_given_during_no_show"), cutFn(BOTH, "declutter_refuse_move_during_no_show"),
];

let failures = 0;
const check = (ok, name) => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}`); if (!ok) failures++; };
const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const [BUYER, SELLER] = [1, 2].map(id);
const db = await PGlite.create();
const fn = (sig, ret, body) => `CREATE FUNCTION public.${sig} RETURNS ${ret} LANGUAGE sql AS $$ ${body} $$;`;
await db.exec(`
SET check_function_bodies = off;
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth; CREATE SCHEMA storage;
CREATE TABLE storage.objects (bucket_id text, name text);
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
CREATE TABLE public.declutter_orders (id uuid PRIMARY KEY, status text NOT NULL DEFAULT 'paid', handover text NOT NULL DEFAULT 'porch', paid_with text NOT NULL DEFAULT 'card',
  buyer_id uuid, seller_id uuid, paid_at timestamptz NOT NULL DEFAULT now(), handed_over_at timestamptz, book_by timestamptz, pickup_slot_start timestamptz, pickup_slot_end timestamptz,
  ended text, is_seed boolean DEFAULT false);
CREATE TABLE public.declutter_bookings (order_id uuid PRIMARY KEY, buyer_id uuid, seller_id uuid, slot_start timestamptz, slot_end timestamptz, pickup_day date, porch_mode text,
  porch_until timestamptz, buyer_missed_at timestamptz, buyer_reschedules integer NOT NULL DEFAULT 0, seller_reschedules integer NOT NULL DEFAULT 0,
  buyer_rebooked boolean NOT NULL DEFAULT false, reminded_slot_start timestamptz, updated_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE public.declutter_handovers (order_id uuid PRIMARY KEY, code text, set_out_at timestamptz, set_out_photo_path text, set_out_note text, set_out_distance_m integer,
  missed_set_out_photo_path text, picked_up_at timestamptz, picked_up_photo_path text, picked_up_distance_m integer, confirmed_at timestamptz, seller_confirmed_at timestamptz,
  no_show_reported_at timestamptz, no_show_answer_by timestamptz, buyer_no_show_reported_at timestamptz, buyer_no_show_answer_by timestamptz, held_nudged_at timestamptz, porch_quiet_alerted_at timestamptz);
CREATE TABLE public.declutter_problems (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid, reporter_id uuid, reporter_side text, reason text, note text, photo_paths text[],
  status text NOT NULL DEFAULT 'open', withdrawn_at timestamptz, other_side_note text, other_side_photo_paths text[], other_side_at timestamptz, is_seed boolean);
CREATE TABLE public.declutter_refund_requests (order_id uuid, status text, problem_id uuid, return_agreed_at timestamptz);
CREATE TABLE public.declutter_items (id uuid PRIMARY KEY, title text);
CREATE TABLE public.declutter_cart_items (item_id uuid, order_id uuid);
CREATE TABLE public.declutter_order_meetups (order_id uuid, spot_name text);
CREATE TABLE public.declutter_seller_deliveries (order_id uuid PRIMARY KEY, buyer_id uuid, seller_id uuid, status text, slot_start timestamptz, slot_end timestamptz, delivered_at timestamptz,
  handoff text, dropoff_area text, reminded_hours integer[], updated_at timestamptz);
CREATE TABLE public.shipments (declutter_order_id uuid, tracking_status text, delivered_at timestamptz);
CREATE TABLE public.test_accounts (user_id uuid);
CREATE TABLE public.profiles (user_id uuid, full_name text, is_seed boolean);
CREATE TABLE public.notification_preferences (user_id uuid, declutter_pickups boolean);
CREATE TABLE public.user_roles (user_id uuid, role text);
CREATE TABLE public.defects (what text);
${fn("is_caller_banned()", "boolean", "SELECT false")}
${fn("is_test_subject(u uuid)", "boolean", "SELECT false")}
${fn("declutter_order_side(b uuid, s uuid, u uuid)", "text", "SELECT CASE WHEN b = u THEN 'buyer' WHEN s = u THEN 'seller' END")}
${fn("declutter_lock_order(p uuid)", "public.declutter_orders", "SELECT * FROM public.declutter_orders WHERE id = p FOR UPDATE")}
CREATE FUNCTION public.declutter_pickup_anchor(s timestamptz, d date) RETURNS timestamptz LANGUAGE sql STABLE AS
  $$ SELECT CASE WHEN d IS NOT NULL THEN ((d + 1)::timestamp AT TIME ZONE 'America/Chicago') ELSE s END $$;
${fn("declutter_order_slot_in_windows(o uuid, s uuid, t timestamptz)", "boolean", "SELECT true")}
${fn("declutter_order_had_open_slot(o uuid)", "boolean", "SELECT true")}
${fn("declutter_checkout_pickup_end(o uuid, s uuid, h text, t timestamptz)", "timestamptz", "SELECT t + interval '2 hours'")}
${fn("declutter_door_place_line(o uuid, s uuid)", "text", "SELECT NULL::text")}
${fn("declutter_new_handover_code()", "text", "SELECT 'x'")}
${fn("declutter_order_items_named(p uuid)", "text", "SELECT '\"Lamp\"'")}
${fn("declutter_held_address_closed(p uuid)", "boolean", "SELECT false")}
${fn("declutter_problem_window_open(p uuid)", "boolean", "SELECT false")}
${fn("handover_photo_is_fresh(b text, p text)", "boolean", "SELECT true")}
CREATE FUNCTION public.declutter_order_rough_spots(p uuid) RETURNS TABLE (x integer) LANGUAGE sql AS $$ SELECT 1 WHERE false $$;
CREATE FUNCTION public.declutter_order_pickup_points(p uuid) RETURNS TABLE (lat numeric, lng numeric) LANGUAGE sql AS $$ SELECT 30.45::numeric, -91.15::numeric $$;
${fn("declutter_seller_delivery_rules()", "jsonb", "SELECT '{\"auto_confirm_hours\": 24, \"reminder_hours\": [24, 1], \"not_delivered_after_minutes\": 60}'::jsonb")}
${fn("declutter_notice_about(p uuid)", "void", "SELECT")}
${fn("declutter_notice_ref(p uuid)", "void", "SELECT")}
${fn("declutter_notify(u uuid, y text, t text, m text, l text, o uuid DEFAULT NULL)", "void", "SELECT")}
${fn("declutter_notify_strict(u uuid, y text, t text, m text, l text, o uuid DEFAULT NULL)", "void", "SELECT")}
${fn("declutter_pickup_remind(u uuid, t text, m text, l text, o uuid DEFAULT NULL)", "void", "SELECT")}
${fn("log_cron_defect(a text, b text, c text)", "void", "INSERT INTO public.defects VALUES (c)")}
${fn("declutter_complete_handover(p uuid, m text)", "jsonb", "UPDATE public.declutter_orders SET status = 'handed_over', ended = 'seller paid: ' || m WHERE id = p RETURNING '{}'::jsonb")}
${fn("declutter_close_paid_order(p uuid, r text, s text, k text, n text)", "jsonb", "UPDATE public.declutter_orders SET status = 'refunded', ended = 'buyer refunded: ' || r WHERE id = p RETURNING '{}'::jsonb")}
${REAL.join("\n")}
CREATE TRIGGER a BEFORE UPDATE OF set_out_at ON public.declutter_handovers FOR EACH ROW
  WHEN (NEW.set_out_at IS DISTINCT FROM OLD.set_out_at AND NEW.set_out_at IS NOT NULL) EXECUTE FUNCTION public.declutter_refuse_given_during_no_show();
CREATE TRIGGER b BEFORE UPDATE OF slot_start, pickup_day ON public.declutter_bookings FOR EACH ROW
  WHEN (NEW.slot_start IS DISTINCT FROM OLD.slot_start OR NEW.pickup_day IS DISTINCT FROM OLD.pickup_day) EXECUTE FUNCTION public.declutter_refuse_move_during_no_show();
`);
for (let i = 0; i < 3; i++) { await db.exec(cutFn(SWEEP, "declutter_handover_sweep")); await db.exec("SET check_function_bodies = off;"); await db.exec(PORCH); }

let n = 100;
const call = async (u, sql) => {
  await db.exec(`SELECT set_config('request.jwt.claim.sub', '${u}', false)`);
  try { return (await db.query(`SELECT ${sql} AS r`)).rows[0].r; } catch (e) { return String(e.message); }
};
/** One order booked for right now, with its 2-hour window, and every tap either side has. */
async function sale() {
  const o = id(++n);
  await db.exec(`INSERT INTO public.declutter_orders (id, buyer_id, seller_id, pickup_slot_start, pickup_slot_end) VALUES ('${o}', '${BUYER}', '${SELLER}', now(), now() + interval '2 hours');
    INSERT INTO public.declutter_bookings (order_id, buyer_id, seller_id, slot_start, slot_end) VALUES ('${o}', '${BUYER}', '${SELLER}', now(), now() + interval '30 minutes');
    INSERT INTO public.declutter_handovers (order_id, code) VALUES ('${o}', 'x');`);
  /** Time passes: everything already on this order gets older by that much. */
  const wait = (hours) => db.exec(`
    UPDATE public.declutter_orders SET paid_at = paid_at - interval '${hours} hours', pickup_slot_start = pickup_slot_start - interval '${hours} hours', pickup_slot_end = pickup_slot_end - interval '${hours} hours' WHERE id = '${o}';
    ALTER TABLE public.declutter_bookings DISABLE TRIGGER USER; ALTER TABLE public.declutter_handovers DISABLE TRIGGER USER;
    UPDATE public.declutter_bookings SET slot_start = slot_start - interval '${hours} hours', slot_end = slot_end - interval '${hours} hours', porch_until = porch_until - interval '${hours} hours' WHERE order_id = '${o}';
    UPDATE public.declutter_handovers SET set_out_at = set_out_at - interval '${hours} hours', no_show_reported_at = no_show_reported_at - interval '${hours} hours', no_show_answer_by = no_show_answer_by - interval '${hours} hours',
      buyer_no_show_reported_at = buyer_no_show_reported_at - interval '${hours} hours', buyer_no_show_answer_by = buyer_no_show_answer_by - interval '${hours} hours', held_nudged_at = held_nudged_at - interval '${hours} hours' WHERE order_id = '${o}';
    ALTER TABLE public.declutter_bookings ENABLE TRIGGER USER; ALTER TABLE public.declutter_handovers ENABLE TRIGGER USER;`);
  const photo = async () => {
    const path = `${SELLER}/declutter/handover/${o}/${++n}.jpg`;
    await db.exec(`INSERT INTO storage.objects VALUES ('declutter-handover', '${path}')`);
    return call(SELLER, `public.declutter_porch_photo('${o}', '${path}', 30.45, -91.15)`);
  };
  const problem = async () => (await db.query(`SELECT id, status FROM public.declutter_problems WHERE order_id = '${o}' ORDER BY status = 'open' DESC LIMIT 1`)).rows[0];
  return {
    wait, photo, problem,
    move: (who, when) => call(who, `public.declutter_book_pickup('${o}', now() + interval '${when}')`),
    gotIt: () => call(BUYER, `public.declutter_confirm_handover('${o}', 'buyer', NULL)`),
    notPutOut: () => call(BUYER, `public.declutter_report_no_show('${o}')`),
    missedIt: () => call(SELLER, `public.declutter_report_no_show('${o}')`),
    answer: () => call(SELLER, `public.declutter_answer_no_show('${o}', 'I put it out', '{}')`),
    report: (who, reason) => call(who, `public.declutter_report_problem('${o}', '${reason}', 'words', '{}')`),
    takeBack: async (who) => call(who, `public.declutter_withdraw_problem('${(await problem()).id}')`),
    /** How it stands after the hourly sweep: paid, refunded, with our team, or still held. */
    end: async () => {
      await db.query("SELECT public.declutter_handover_sweep()");
      const r = (await db.query(`SELECT status, ended FROM public.declutter_orders WHERE id = '${o}'`)).rows[0];
      return r.ended ?? ((await problem())?.status === "open" ? "our team decides" : "held");
    },
  };
}
const is = async (s, want, name) => { const got = await s.end(); check(got === want, `${name} -> ${got}`); };

console.log("A. The buyer has the item. Can the money come back by itself?");
let s = await sale();
await s.photo();
const refused = await s.move(BUYER, "2 days");
check(/seller_set_out/.test(String(refused)), `A1 it is out, and the buyer moves it two days on: refused -> ${JSON.stringify(refused)}`);
await s.wait(74); await s.notPutOut(); await s.wait(25);
await is(s, "seller paid: auto", "A1 and it ends as a pickup nobody spoke about");

s = await sale();
await s.photo();
check((await s.move(BUYER, "1 minute"))?.result === "rescheduled", "A2 another time the same day: taken");
await s.wait(3);
check(/seller_set_out/.test(String(await s.notPutOut())), "A2 the photo still counts, so \"It wasn't put out\" is refused");
await s.wait(25);
await is(s, "seller paid: auto", "A2");

s = await sale();
await s.photo();
check((await s.move(SELLER, "2 days"))?.result === "seller_rescheduled", "A3 the seller moves it, not knowing it is gone: taken, and the photo stops counting");
await s.wait(51);
const told = await s.notPutOut();
check(told?.result === "team_told", `A3 the buyer says it wasn't put out: our team, no 24-hour clock -> ${JSON.stringify(told)}`);
await s.wait(25);
await is(s, "our team decides", "A3");

s = await sale();
await s.photo(); await s.report(BUYER, "not_received"); await s.wait(30);
await is(s, "our team decides", "A4 the photo is in and the buyer says it isn't there");

s = await sale();
await s.wait(3); await s.report(BUYER, "other"); await s.takeBack(BUYER);
check(/problem_taken_back/.test(String(await s.notPutOut())), "A5 \"I have it\" taken back, then \"It wasn't put out\": refused");
await s.wait(30);
await is(s, "held", "A5");

s = await sale();
await s.wait(3); await s.notPutOut();
check(/no_show_reported|porch_day_over/.test(String(await s.photo())), "A6 while the 24 hours run, no late photo");
check(/no_show_waiting/.test(String(await s.move(SELLER, "2 days"))) && /no_show_waiting/.test(String(await s.move(BUYER, "2 days"))), "A6 and no move, by either side");
await s.answer(); await s.wait(30);
await is(s, "our team decides", "A6 no photo was ever posted, and the seller answers");

s = await sale();
await s.wait(3); await s.notPutOut(); await s.wait(25);
await is(s, "buyer refunded: seller_no_show", "A7 no photo was ever posted, and the seller says nothing for 24 hours (existing rule)");

s = await sale();
await s.photo(); await s.wait(26);
check((await s.missedIt())?.result === "buyer_may_rebook", "A8 the seller says the buyer never came");
await s.wait(24 * 7);
await is(s, "buyer refunded: buyer_no_show", "A8 the buyer never books again (existing rule, on the seller's own word; the buyer gets a strike)");

s = await sale();
await s.photo(); await s.wait(26); await s.missedIt(); await s.move(BUYER, "1 day"); await s.wait(27); await s.notPutOut(); await s.wait(25);
await is(s, "buyer refunded: seller_no_show", "A9 the seller says the buyer never came, the buyer books again, then says it wasn't put out, and the seller says nothing for 24 hours (existing rule)");

s = await sale();
await s.photo(); await s.move(SELLER, "1 day"); await s.wait(24); await s.photo(); await s.wait(26); await s.missedIt(); await s.move(BUYER, "1 day"); await s.wait(27);
check((await s.notPutOut())?.result === "team_told", "A10 as A9, but the seller had moved the day: our team, no 24-hour clock");
await s.wait(25);
await is(s, "our team decides", "A10");

s = await sale();
check((await s.move(BUYER, "1 day"))?.result === "rescheduled", "A11 the photo was not posted, the buyer took it, and moves the day: taken, nothing shows it was out");
await s.wait(27);
await is(s, "held", "A11 while nobody says anything");
check((await s.notPutOut())?.result === "seller_told", "A11 the buyer says it wasn't put out: the seller has the usual 24 hours");
await s.wait(25);
await is(s, "buyer refunded: seller_no_show", "A11 and the seller says nothing for 24 hours (existing rule)");

s = await sale();
await s.photo(); await s.wait(26); await s.missedIt(); await s.move(BUYER, "1 day"); await s.wait(24); await s.photo(); await s.wait(3);
check(/too_early/.test(String(await s.missedIt())), "A12 the seller says \"didn't come\" again before the pickup day is over: refused");
await s.wait(20);
check((await s.missedIt())?.result === "buyer_told","A12 the seller says \"didn't come\" a second time: the buyer has 24 hours to answer");
await s.wait(25);
await is(s, "buyer refunded: buyer_no_show", "A12 and the buyer says nothing (existing rule; the buyer gets a strike)");

s = await sale();
await s.photo();
check(/seller_set_out/.test(String(await s.move(BUYER, "2 days"))), "A13 it is out, the buyer can't come and the seller won't move it: no other day");
await s.wait(26);
await is(s, "seller paid: auto", "A13 and nobody says anything");

s = await sale();
await s.wait(3); await s.gotIt();
await is(s, "seller paid: buyer", "A14 no photo, and the buyer says \"I have it\" (owner 2026-12-29)");

console.log("B. It was never put out. Can the seller be paid by itself?");
s = await sale();
await s.wait(24 * 10);
await is(s, "held", "B1 no photo and nobody says anything");

s = await sale();
await s.photo(); await s.move(SELLER, "2 days"); await s.wait(48 + 26);
await is(s, "held", "B2 out once, moved by the seller, not put out again: the old photo pays nobody");

s = await sale();
await s.wait(3); await s.report(SELLER, "other"); await s.wait(30);
await is(s, "our team decides", "B3 the seller says \"The buyer has it\" with no photo");

s = await sale();
await s.move(BUYER, "1 hour");
check(/porch_photo_not_in/.test(String(await s.gotIt())), "B4 \"I have it\" before any photo and before the booked time: refused");
await s.wait(26);
check(/porch_day_over/.test(String(await s.photo())), "B5 a photo after the pickup day: refused");

s = await sale();
await s.photo(); await s.wait(26);
await is(s, "seller paid: auto", "B6 a photo, then the item taken back in, and the buyer says nothing for 24 hours (existing rule)");

console.log("C. The ordinary endings still work.");
s = await sale();
await s.photo(); await s.gotIt();
await is(s, "seller paid: buyer", "C1 out, and the buyer has it");
s = await sale();
await s.move(SELLER, "2 days"); await s.wait(51);
check((await s.notPutOut())?.result === "seller_told", "C2 moved by the seller before it was ever out, and not put out: the seller has the usual 24 hours");
s = await sale();
await s.photo(); await s.wait(26); await s.missedIt();
check((await s.move(BUYER, "1 day"))?.result === "rebooked", "C3 a missed buyer can still book again");
await s.wait(27);
check((await s.notPutOut())?.result === "seller_told", "C3 and if it isn't put out then, the seller has the usual 24 hours");
const defects = (await db.query("SELECT what FROM public.defects")).rows;
check(defects.length === 0, `the sweep had no error -> ${JSON.stringify(defects.slice(0, 3))}`);
console.log(failures ? `${failures} FAILED` : "ALL PASS");
process.exit(failures ? 1 : 0);
