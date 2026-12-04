#!/usr/bin/env node
/**
 * PGlite proof for 20261203191532_declutter_no_open_times_no_strike.sql (fix queue 12-03 Q1-06, DEC-158 server half).
 *
 *   node src/test/pglite/declutterNoOpenTimesNoStrike.pglite.mjs                     # ALL PASS (applied 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/declutterNoOpenTimesNoStrike.pglite.mjs  # RED: the old sweep strikes
 *
 * The sweep, declutter_order_had_open_slot, declutter_order_slot_in_windows and declutter_slot_in_windows are the
 * NEWEST CREATEs in supabase/migrations (newestFunction); NEW_MIGRATION=skip loads the sweep as 20261117041858 has it.
 * The money and notice helpers have their own proofs and are stubbed to record the call.
 *   - a door order, unbooked at paid + 7 days, whose seller had pickup times open: closed as buyer_no_show + strike
 *   - a door order whose seller had no time open before the deadline: admin_no_fault, no strike, both told why
 *   - a porch order whose frozen place's hours had no time open: the same
 *   - a porch order whose frozen place's hours had a time open: buyer_no_show (the frozen hours are read first)
 *   - declutter_order_had_open_slot is service_role only
 */
import { readFileSync } from "node:fs";
import os from "node:os";
import { newestFunction } from "./lib/fixedClock.mjs";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const skip = process.env.NEW_MIGRATION === "skip";
if (skip) console.log("NEW_MIGRATION=skip: running the OLD sweep (expect FAILs)");

let pass = 0;
let fail = 0;
const ok = (cond, msg) => { if (cond) { pass++; console.log(`PASS ${msg}`); } else { fail++; console.log(`FAIL ${msg}`); } };

/** The newest CREATE of a function in one older migration, verbatim (any dollar tag). */
function cutFn(file, name) {
  const s = readFileSync(new URL(`../../../supabase/migrations/${file}`, import.meta.url).pathname, "utf8");
  const at = s.lastIndexOf(`CREATE OR REPLACE FUNCTION public.${name}(`);
  const tag = /AS\s+(\$[a-zA-Z_]*\$)/.exec(s.slice(at));
  const bodyStart = at + tag.index + tag[0].length;
  const close = s.indexOf(tag[1], bodyStart) + tag[1].length;
  return `${s.slice(at, s.indexOf(";", close) + 1)}`;
}

const db = new PGlite();
const q = async (sql, params) => { try { return (await db.query(sql, params)).rows; } catch (e) { return { error: e.message }; } };
await db.exec(`
SET TIME ZONE 'UTC';
CREATE ROLE service_role; CREATE ROLE authenticated; CREATE ROLE anon;
CREATE TABLE public.declutter_orders (
  id uuid PRIMARY KEY, status text DEFAULT 'paid', handover text, paid_at timestamptz, book_by timestamptz,
  buyer_id uuid DEFAULT gen_random_uuid(), seller_id uuid DEFAULT gen_random_uuid(), is_seed boolean DEFAULT false, paid_with text DEFAULT 'card');
CREATE TABLE public.declutter_bookings (order_id uuid PRIMARY KEY, slot_start timestamptz, pickup_day date);
CREATE TABLE public.declutter_handovers (
  order_id uuid PRIMARY KEY, code text, set_out_photo_path text, set_out_at timestamptz, no_show_reported_at timestamptz,
  no_show_answer_by timestamptz, seller_confirmed_at timestamptz, held_nudged_at timestamptz);
CREATE TABLE public.declutter_problems (order_id uuid, status text, reporter_id uuid, reporter_side text, reason text, note text, photo_paths text[]);
CREATE TABLE public.declutter_seller_deliveries (
  order_id uuid PRIMARY KEY, status text, delivered_at timestamptz, handoff text, slot_start timestamptz, slot_end timestamptz,
  buyer_id uuid, seller_id uuid, dropoff_area text, reminded_hours int[] DEFAULT '{}', updated_at timestamptz);
CREATE TABLE public.declutter_pickup_windows (seller_id uuid, weekday smallint, starts_local time, ends_local time);
CREATE TABLE public.declutter_order_porch_places (order_id uuid PRIMARY KEY, windows jsonb);
CREATE TABLE public.declutter_order_meetups (order_id uuid, spot_id uuid);
CREATE TABLE public.declutter_meetup_spots (id uuid, seller_id uuid, windows jsonb);
CREATE TABLE public.test_accounts (user_id uuid);
CREATE TABLE public.profiles (user_id uuid, is_seed boolean);
CREATE TABLE public.user_roles (user_id uuid, role text);
CREATE TABLE public.notification_preferences (user_id uuid, declutter_pickups boolean);
CREATE TABLE public.calls (what text);
CREATE FUNCTION public.declutter_lock_order(p uuid) RETURNS public.declutter_orders LANGUAGE sql AS $$ SELECT * FROM public.declutter_orders WHERE id = p $$;
CREATE FUNCTION public.declutter_complete_handover(p uuid, by text) RETURNS void LANGUAGE sql AS $$ INSERT INTO public.calls VALUES ('complete:' || by) $$;
CREATE FUNCTION public.declutter_close_paid_order(p uuid, why text, fault text, strike text, note text) RETURNS void LANGUAGE sql AS
  $$ INSERT INTO public.calls VALUES ('close:' || why || ':' || coalesce(fault, 'no strike')); UPDATE public.declutter_orders SET status = 'refunded' WHERE id = p $$;
CREATE FUNCTION public.declutter_notify(p_user uuid, p_type text, p_title text, p_body text, p_link text, p_other uuid DEFAULT NULL) RETURNS void LANGUAGE sql AS
  $$ INSERT INTO public.calls VALUES ('notify:' || p_title || ':' || p_body) $$;
CREATE FUNCTION public.declutter_notify_strict(p_user uuid, p_type text, p_title text, p_body text, p_link text, p_other uuid DEFAULT NULL) RETURNS void LANGUAGE sql AS $$ INSERT INTO public.calls VALUES ('notify:' || p_title) $$;
CREATE FUNCTION public.declutter_pickup_remind(p_user uuid, p_title text, p_body text, p_link text, p_other uuid) RETURNS void LANGUAGE sql AS $$ INSERT INTO public.calls VALUES ('remind:' || p_title) $$;
CREATE FUNCTION public.declutter_delivery_when(t timestamptz) RETURNS text LANGUAGE sql AS $$ SELECT 'tomorrow' $$;
CREATE FUNCTION public.declutter_new_handover_code() RETURNS text LANGUAGE sql AS $$ SELECT '1234' $$;
CREATE FUNCTION public.declutter_held_address_closed(p uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
CREATE FUNCTION public.declutter_order_is_porch_day(p uuid, d smallint) RETURNS boolean LANGUAGE sql AS $$ SELECT true $$;
CREATE FUNCTION public.is_test_subject(u uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
CREATE FUNCTION public.log_cron_defect(a text, b text, c text) RETURNS void LANGUAGE sql AS $$ INSERT INTO public.calls VALUES ('defect:' || c) $$;
`);
for (const name of ["declutter_pickup_anchor", "declutter_seller_delivery_rules", "declutter_slot_in_windows", "declutter_order_slot_in_windows"]) {
  await db.exec(newestFunction(name).stmt);
}
const MIGRATION = readFileSync(new URL("../../../supabase/migrations/20261203191532_declutter_no_open_times_no_strike.sql", import.meta.url).pathname, "utf8");
if (skip) {
  await db.exec(cutFn("20261117041858_seed_rows_skip_handover_and_dispute_sweeps.sql", "declutter_handover_sweep"));
} else {
  for (let i = 0; i < 3; i++) {
    try { await db.exec(MIGRATION); ok(true, `the migration applies (run ${i + 1} of 3)`); } catch (e) { ok(false, `the migration applies (run ${i + 1}): ${e.message}`); }
  }
  ok(newestFunction("declutter_handover_sweep").file === "20261203191532_declutter_no_open_times_no_strike.sql", "the sweep proved here is the newest definition");
}

let n = 0;
const id = () => `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`;
const DAY = 86_400_000;
/** A paid order 8 days ago, never booked. */
async function order(handover, { sellerWindows = null, placeWindows = null } = {}) {
  const oid = id();
  const seller = id();
  const paid = new Date(Date.now() - 8 * DAY);
  await q(`INSERT INTO public.declutter_orders (id, handover, paid_at, book_by, seller_id) VALUES ($1, $2, $3, $4, $5)`,
    [oid, handover, paid.toISOString(), new Date(paid.getTime() + 7 * DAY).toISOString(), seller]);
  await q(`INSERT INTO public.declutter_bookings (order_id) VALUES ($1)`, [oid]);
  for (const w of sellerWindows ?? []) await q(`INSERT INTO public.declutter_pickup_windows VALUES ($1, $2, $3, $4)`, [seller, w.weekday, w.starts, w.ends]);
  if (placeWindows) await q(`INSERT INTO public.declutter_order_porch_places VALUES ($1, $2)`, [oid, JSON.stringify(placeWindows)]);
  return oid;
}
const everyDay = [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, starts: "09:00", ends: "17:00" }));
// A window too short to hold a 30-minute pickup: no time is open.
const tooShort = [{ weekday: 2, starts: "09:00", ends: "09:20" }];

const withTimes = await order("pickup_home", { sellerWindows: everyDay });
const noTimes = await order("pickup_home", { sellerWindows: tooShort });
const porchClosed = await order("porch", { sellerWindows: everyDay, placeWindows: [{ weekday: 3, starts: "10:00", ends: "10:15" }] });
const porchOpen = await order("porch", { sellerWindows: [], placeWindows: [{ weekday: 3, starts: "10:00", ends: "12:00" }] });

if (!skip) {
  const has = await q(`SELECT public.declutter_order_had_open_slot($1) AS a, public.declutter_order_had_open_slot($2) AS b,
    public.declutter_order_had_open_slot($3) AS c, public.declutter_order_had_open_slot($4) AS d`, [withTimes, noTimes, porchClosed, porchOpen]);
  ok(has[0]?.a === true && has[0]?.b === false && has[0]?.c === false && has[0]?.d === true,
    `DEC-158 declutter_order_had_open_slot reads the frozen hours first, then the seller's times (${JSON.stringify(has)})`);
}

const r = (await q(`SELECT public.declutter_handover_sweep() AS r`))[0]?.r ?? {};
const calls = (await q(`SELECT what FROM public.calls`)).map((c) => c.what);
const closes = calls.filter((c) => c.startsWith("close:"));
ok(closes.filter((c) => c === "close:buyer_no_show:buyer").length === 2, `DEC-158 an order that had an open time keeps the buyer's no-show and strike (${closes.join(", ")})`);
ok(closes.filter((c) => c === "close:admin_no_fault:no strike").length === 2, `DEC-158 an order with no open time closes as nobody's fault, with no strike (${closes.join(", ")})`);
ok(r.no_open_times === 2 && r.not_picked_up === 2, `DEC-158 the sweep counts them apart (${JSON.stringify(r)})`);
const told = calls.filter((c) => c.startsWith("notify:No pickup time was open:"));
ok(told.length === 4 && told.some((c) => /before your pickup deadline, so the order is cancelled\. You get no strike\./.test(c))
   && told.some((c) => /None of your pickup times were open before the buyer's pickup deadline/.test(c)),
   `DEC-158 the buyer and the seller are both told why (${told.length})`);
ok(!calls.some((c) => c.startsWith("defect:")), `no step failed (${calls.filter((c) => c.startsWith("defect:")).join(", ")})`);

if (!skip) {
  const acl = await q(`SELECT coalesce(proacl::text, '') a FROM pg_proc WHERE proname = 'declutter_order_had_open_slot'`);
  ok(Array.isArray(acl) && acl.length === 1 && !/(^|[{,])(anon|authenticated)=|(^|[{,])=X/.test(acl[0].a) && /service_role=X/.test(acl[0].a),
    `declutter_order_had_open_slot is service_role only (${JSON.stringify(acl)})`);
}

console.log(`\n${pass} PASS, ${fail} FAIL`);
process.exit(fail ? 1 : 0);
