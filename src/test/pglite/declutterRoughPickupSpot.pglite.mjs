#!/usr/bin/env node
/**
 * PGlite proof for 20261211171158_declutter_rough_pickup_spot.sql (FTU-0850 / DEC-310, owner Fri Dec 11 2026).
 *
 *   node src/test/pglite/declutterRoughPickupSpot.pglite.mjs                    # GREEN: applied 3x
 *   NEW_MIGRATION=skip node src/test/pglite/declutterRoughPickupSpot.pglite.mjs # RED: the bodies before it
 *   MUTANT=<name> node src/test/pglite/declutterRoughPickupSpot.pglite.mjs      # RED on each planted defect (see MUTANTS)
 *
 * A seller whose house the map can't find posts with the town point. Until they confirm it: the buyer gets the address
 * and no map point, Helpr delivery is refused at the quote and at checkout, the porch photo is refused, and the seller
 * is reminded. Confirming (within 40 km) sets the real point on the place, the order and the listings at that address,
 * and everything opens. A seller with an exact point sees no change. Nobody can confirm or read another seller's spot.
 * Real bodies: the migration's and, with NEW_MIGRATION=skip, the newest before it. What they call is stubbed.
 * pglite is loaded from ~/.lh-pglite (CLAUDE.md).
 */
import { readFileSync, readdirSync } from "node:fs";
import os from "node:os";
import { installClock, newestFunction, onFixedClock, setClock } from "./lib/fixedClock.mjs";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIGDIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const FILE = readdirSync(MIGDIR).find((f) => f.endsWith("_declutter_rough_pickup_spot.sql"));
const skip = process.env.NEW_MIGRATION === "skip";
const mutant = process.env.MUTANT;
const MUTANTS = {
  pin: ["SELECT v_pp.address, CASE WHEN k.lat IS NULL THEN v_pp.lat END", "SELECT v_pp.address, v_pp.lat"],
  item: ["CASE WHEN v_access = 'seller' OR k.lat IS NULL THEN p.pickup_lat END", "p.pickup_lat"],
  place: ["CASE WHEN v_open AND (v_side = 'seller' OR k.lat IS NULL) THEN pp.lat::numeric END", "CASE WHEN v_open THEN pp.lat::numeric END"],
  price: ["  IF v_rough THEN", "  IF false THEN"],
  ready: ["  IF v_side = 'seller' AND EXISTS (SELECT 1 FROM public.declutter_order_rough_spots(o.id)) THEN", "  IF false THEN"],
  far: ["  IF v_far > 40000 THEN", "  IF false THEN"],
  daily: ["OR r.reminded_at > now() - interval '24 hours'", "OR false"],
  back: ["    v_max := 40000;", "    v_max := 200;"],
  // The review of 12-11: directions, the place a door photo is measured from, and a return nobody could check.
  set: ["  IF v_set > 0 THEN", "  IF false THEN"],
  door: ["FROM public.declutter_order_pickup_points(o.id) pt;\n      IF v_m IS NULL", "FROM (SELECT p.pickup_lat AS lat, p.pickup_lng AS lng FROM public.declutter_cart_items c JOIN public.declutter_item_private p ON p.item_id = c.item_id WHERE c.order_id = o.id) pt;\n      IF v_m IS NULL"],
  unchecked: ["return_spot_unchecked = v_max > 200", "return_spot_unchecked = false"],
  words: ["    CASE WHEN v_max > 200\n", "    CASE WHEN false\n"],
  returning: ["rr.status = 'returning' AND rr.return_way = 'drop_off'", "false"],
};
let NEW = readFileSync(MIGDIR + FILE, "utf8");
if (mutant) {
  const [from, to] = MUTANTS[mutant];
  if (!NEW.includes(from)) throw new Error(`mutant ${mutant}: anchor gone`);
  NEW = NEW.replace(from, to);
}

let failures = 0;
const check = (name, ok, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok || !detail ? "" : `  (${detail})`}`);
  if (!ok) failures++;
};

/** The newest definition of a function before this migration. */
function newest(name) {
  let found = null;
  for (const f of readdirSync(MIGDIR).filter((x) => x.endsWith(".sql") && x < FILE).sort()) {
    const sql = readFileSync(MIGDIR + f, "utf8");
    const start = sql.search(new RegExp(`CREATE OR REPLACE FUNCTION public\\.${name}\\(`));
    if (start < 0) continue;
    const tag = sql.slice(start).match(/AS (\$[a-z_]*\$)/)[1];
    const open = sql.indexOf(tag, start);
    found = sql.slice(start, sql.indexOf(tag, open + tag.length) + tag.length) + ";";
  }
  if (!found) throw new Error(`no ${name}`);
  return found;
}

const SELLER = "b0000000-0000-4000-8000-000000000001";
const BUYER = "b0000000-0000-4000-8000-000000000002";
const OTHER = "b0000000-0000-4000-8000-000000000003";
const EXACT = "b0000000-0000-4000-8000-000000000004";
const DOOR = "b0000000-0000-4000-8000-000000000005";
const O = (n) => `c0000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const I = (n) => `e0000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const P = (n) => `d0000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const TOWN = { lat: 30.5, lng: -92.1 };
const HOUSE = { lat: 30.561234, lng: -92.154321 };
const ADDR = "12 Bayou Rd, Exampleville, LA 70000";

const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth; CREATE SCHEMA storage; CREATE SCHEMA cron;
CREATE TABLE auth.users (id uuid PRIMARY KEY);
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
CREATE TABLE storage.objects (bucket_id text, name text, created_at timestamptz DEFAULT now());
CREATE TABLE cron.jobs_seen (name text PRIMARY KEY, schedule text, command text);
CREATE FUNCTION cron.schedule(n text, s text, c text) RETURNS bigint LANGUAGE sql AS $$
  INSERT INTO cron.jobs_seen VALUES (n, s, c) ON CONFLICT (name) DO UPDATE SET schedule = s, command = c; SELECT 1::bigint $$;
CREATE TABLE public.cron_work_expectations (jobname text PRIMARY KEY, expected_max_gap interval, note text, work_visibility text, work_exempt_reason text);
CREATE TABLE public.error_logs (severity text, message text, tags jsonb, context jsonb);
CREATE TABLE public.declutter_orders (id uuid PRIMARY KEY, buyer_id uuid, seller_id uuid, status text, handover text,
  paid_at timestamptz DEFAULT now(), paid_with text DEFAULT 'card');
CREATE TABLE public.declutter_items (id uuid PRIMARY KEY, seller_id uuid, title text);
CREATE TABLE public.declutter_item_private (item_id uuid PRIMARY KEY, seller_id uuid, pickup_address text, pickup_lat numeric(9,6), pickup_lng numeric(9,6));
CREATE TABLE public.declutter_cart_items (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid, buyer_id uuid, seller_id uuid, item_id uuid,
  status text DEFAULT 'paid', checkout_by timestamptz DEFAULT now() + interval '1 day', created_at timestamptz DEFAULT now());
CREATE TABLE public.declutter_bookings (order_id uuid PRIMARY KEY, slot_start timestamptz, pickup_day date);
CREATE TABLE public.declutter_handovers (order_id uuid PRIMARY KEY, set_out_at timestamptz, set_out_photo_path text, set_out_distance_m integer,
  picked_up_photo_path text, picked_up_at timestamptz, picked_up_distance_m integer, seller_confirmed_at timestamptz, code text, no_show_reported_at timestamptz);
CREATE TABLE public.declutter_problems (order_id uuid, status text);
CREATE TABLE public.declutter_porch_places (id uuid PRIMARY KEY, seller_id uuid, label text, address text, area text, lat numeric(9,6), lng numeric(9,6), updated_at timestamptz);
CREATE TABLE public.declutter_porch_place_choices (buyer_id uuid, seller_id uuid, place_id uuid);
CREATE TABLE public.declutter_order_porch_places (order_id uuid PRIMARY KEY, seller_id uuid, label text, area text, address text, lat numeric(9,6), lng numeric(9,6), weekdays smallint[] DEFAULT '{1}');
CREATE TABLE public.declutter_order_deliveries (order_id uuid PRIMARY KEY);
CREATE TABLE public.declutter_refund_requests (id uuid PRIMARY KEY, order_id uuid, status text, return_way text, return_day date, return_photo_path text, return_dropped_off_at timestamptz,
  answer_by timestamptz, offer_answer_by timestamptz, offer_cents integer, return_by timestamptz DEFAULT now() - interval '1 hour', created_at timestamptz DEFAULT now());
CREATE TABLE public.to_admin (request_id uuid, why text);
CREATE FUNCTION public.declutter_refund_request_to_admin(i uuid, w text) RETURNS uuid LANGUAGE sql AS $$
  INSERT INTO public.to_admin VALUES (i, w); UPDATE public.declutter_refund_requests SET status = 'to_admin' WHERE id = i RETURNING id $$;
CREATE FUNCTION public.declutter_return_backstop_at(r public.declutter_refund_requests) RETURNS timestamptz LANGUAGE sql AS $$ SELECT r.return_by $$;
CREATE FUNCTION public.log_cron_defect(text, text, text) RETURNS void LANGUAGE sql AS $$ INSERT INTO public.to_admin VALUES (NULL, 'DEFECT ' || $1 || $3) $$;
CREATE TABLE public.notes (user_id uuid, title text, body text, link text, about text);
CREATE FUNCTION public.require_feature(text) RETURNS void LANGUAGE sql AS $$ SELECT $$;
CREATE FUNCTION public.is_caller_banned() RETURNS boolean LANGUAGE sql AS $$ SELECT COALESCE(current_setting('test.banned', true), '') = 'yes' $$;
CREATE FUNCTION public.declutter_assert_member(boolean) RETURNS uuid LANGUAGE plpgsql AS $$ BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501'; END IF; RETURN auth.uid(); END $$;
CREATE FUNCTION public.declutter_held_address_closed(uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
CREATE FUNCTION public.declutter_in_agreed_sale(uuid, uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
CREATE FUNCTION public.declutter_address_access(i uuid, u uuid) RETURNS text LANGUAGE sql AS $$
  SELECT CASE WHEN it.seller_id = u THEN 'seller' WHEN EXISTS (SELECT 1 FROM public.declutter_cart_items c JOIN public.declutter_orders o ON o.id = c.order_id
    WHERE c.item_id = it.id AND o.status = 'paid' AND o.buyer_id = u) THEN 'paid_buyer' END FROM public.declutter_items it WHERE it.id = i $$;
CREATE FUNCTION public.declutter_lock_order(p uuid) RETURNS public.declutter_orders LANGUAGE sql AS $$ SELECT * FROM public.declutter_orders WHERE id = p $$;
CREATE FUNCTION public.declutter_order_side(b uuid, s uuid, u uuid) RETURNS text LANGUAGE sql AS $$ SELECT CASE WHEN u = b THEN 'buyer' WHEN u = s THEN 'seller' END $$;
CREATE FUNCTION public.declutter_seller_out(uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
CREATE FUNCTION public.are_users_blocked(uuid, uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
CREATE FUNCTION public.handover_photo_is_fresh(text, text) RETURNS boolean LANGUAGE sql AS $$ SELECT true $$;
CREATE FUNCTION public.declutter_return_photo_ok(uuid, uuid, text) RETURNS boolean LANGUAGE sql AS $$ SELECT true $$;
CREATE FUNCTION public.declutter_complete_handover(uuid, text) RETURNS jsonb LANGUAGE sql AS $$ SELECT '{}'::jsonb $$;
CREATE FUNCTION public.declutter_new_handover_code() RETURNS text LANGUAGE sql AS $$ SELECT 'x' $$;
CREATE FUNCTION public.declutter_notice_ref(uuid) RETURNS void LANGUAGE sql AS $$ SELECT $$;
CREATE FUNCTION public.declutter_notice_about(p uuid) RETURNS void LANGUAGE sql AS $$ SELECT set_config('test.about', COALESCE(p::text, ''), false) $$;
CREATE FUNCTION public.declutter_notify(u uuid, k text, title text, body text, link text, actor uuid) RETURNS void LANGUAGE sql
  AS $$ INSERT INTO public.notes VALUES (u, title, body, link) $$;
CREATE FUNCTION public.declutter_pickup_remind(u uuid, title text, body text, link text, actor uuid) RETURNS void LANGUAGE sql
  AS $$ INSERT INTO public.notes VALUES (u, title, body, link, current_setting('test.about', true)) $$;
CREATE FUNCTION public.declutter_delivery_compute(uuid, uuid, uuid[]) RETURNS TABLE (road_miles integer, size text, delivery_cents integer,
  base_cents integer, per_mile_cents integer, size_cents integer, dropoff_area text) LANGUAGE sql AS $$ SELECT 4, 'small', 1200, 600, 600, 0, 'Town' $$;
INSERT INTO auth.users VALUES ('${SELLER}'), ('${BUYER}'), ('${OTHER}'), ('${EXACT}'), ('${DOOR}');
`);
await db.exec([newest("helpr_task_distance_m"), newest("declutter_order_items_named"), newest("declutter_order_pickup_points"),
  ...["declutter_item_address", "declutter_order_place", "declutter_delivery_quote", "declutter_porch_photo", "declutter_seller_picked_up", "declutter_return_dropped_off", "declutter_refund_request_sweep"].map(newest)].join("\n"));
if (skip) console.log("NEW_MIGRATION=skip: the bodies before the migration (expect FAILs)");
else for (let i = 1; i <= 3; i++) {
  try { await db.exec(NEW); check(`the migration applies (run ${i} of 3)`, true); } catch (e) { check(`the migration applies (run ${i} of 3)`, false, e.message); }
}

const svc = async (sql, p = []) => (await db.query(sql, p)).rows;
const as = async (uid, sql, p = []) => {
  await db.query(`SELECT set_config('request.jwt.claim.sub', $1, false)`, [uid ?? ""]);
  try { return (await db.query(sql, p)).rows; } catch (e) { return { error: e.message }; } finally {
    await db.query(`SELECT set_config('request.jwt.claim.sub', '', false)`);
  }
};
const err = (r, code) => !Array.isArray(r) && r.error.includes(code);
const show = (r) => JSON.stringify(r)?.slice(0, 240);

// The seller posts with the town point: the mark, a saved place, a listing. The exact seller has no mark.
check("the seller marks the town point", Array.isArray(await as(SELLER, `SELECT public.declutter_mark_rough_pickup_point($1, $2)`, [TOWN.lat, TOWN.lng])));
check("  marking it again is fine", Array.isArray(await as(SELLER, `SELECT public.declutter_mark_rough_pickup_point($1, $2)`, [TOWN.lat, TOWN.lng])));
check("  signed out cannot", err(await as(null, `SELECT public.declutter_mark_rough_pickup_point($1, $2)`, [TOWN.lat, TOWN.lng]), "not_authenticated"));
check("  no coordinates is refused", err(await as(SELLER, `SELECT public.declutter_mark_rough_pickup_point(NULL, 1)`), "invalid_location"));
await as(DOOR, `SELECT public.declutter_mark_rough_pickup_point($1, $2)`, [TOWN.lat, TOWN.lng]);
for (const [n, seller, handover, status] of [[1, SELLER, "porch", "paid"], [2, EXACT, "porch", "paid"], [3, DOOR, "pickup_home", "paid"], [4, SELLER, "meetup", "paid"]]) {
  await svc(`INSERT INTO public.declutter_items VALUES ($1, $2, $3)`, [I(n), seller, `Oak chair ${n}`]);
  await svc(`INSERT INTO public.declutter_item_private VALUES ($1, $2, $3, $4, $5)`, [I(n), seller, ADDR, TOWN.lat, TOWN.lng]);
  await svc(`INSERT INTO public.declutter_orders (id, buyer_id, seller_id, status, handover) VALUES ($1, $2, $3, $4, $5)`, [O(n), BUYER, seller, status, handover]);
  await svc(`INSERT INTO public.declutter_cart_items (order_id, buyer_id, seller_id, item_id) VALUES ($1, $2, $3, $4)`, [O(n), BUYER, seller, I(n)]);
  await svc(`INSERT INTO public.declutter_handovers (order_id) VALUES ($1)`, [O(n)]);
  await svc(`INSERT INTO public.declutter_bookings VALUES ($1, now() - interval '1 minute', (now() AT TIME ZONE 'America/Chicago')::date)`, [O(n)]);
}
for (const [n, seller] of [[1, SELLER], [2, EXACT]]) {
  await svc(`INSERT INTO public.declutter_porch_places (id, seller_id, label, address, area, lat, lng) VALUES ($1, $2, 'Home', $3, 'Exampleville', $4, $5)`, [P(n), seller, `${ADDR} `, TOWN.lat, TOWN.lng]);
  await svc(`INSERT INTO public.declutter_order_porch_places (order_id, seller_id, label, area, address, lat, lng) VALUES ($1, $2, 'Home', 'Exampleville', $3, $4, $5)`, [O(n), seller, ADDR, TOWN.lat, TOWN.lng]);
  await svc(`INSERT INTO public.declutter_porch_place_choices VALUES ($1, $2, $3)`, [BUYER, seller, P(n)]);
}
// A line still in each seller's cart, for the delivery quote.
for (const [n, seller] of [[11, SELLER], [12, EXACT], [13, DOOR]]) {
  await svc(`INSERT INTO public.declutter_items VALUES ($1, $2, 'Lamp')`, [I(n), seller]);
  await svc(`INSERT INTO public.declutter_item_private VALUES ($1, $2, $3, $4, $5)`, [I(n), seller, ADDR, TOWN.lat, TOWN.lng]);
  await svc(`INSERT INTO public.declutter_cart_items (buyer_id, seller_id, item_id, status) VALUES ($1, $2, $3, 'in_cart')`, [BUYER, seller, I(n)]);
}

const address = async (uid, n) => (await as(uid, `SELECT * FROM public.declutter_item_address($1)`, [I(n)]))[0];
const orderPlace = async (uid, n) => (await as(uid, `SELECT * FROM public.declutter_order_place($1)`, [O(n)]))[0];
let a = await address(BUYER, 1);
check("before it is confirmed the buyer gets the address and no map point", a?.pickup_address === ADDR && a.pickup_lat === null && a.pickup_lng === null, show(a));
a = await address(BUYER, 3);
check("  the same for a sale with no frozen place", a?.pickup_address === ADDR && a.pickup_lat === null && a.pickup_lng === null, show(a));
a = await orderPlace(BUYER, 1);
check("  and from the order's place", a?.address === ADDR && a.lat === null && a.lng === null, show(a));
a = await address(SELLER, 1);
check("the seller still reads their own point", Number(a?.pickup_lat) === TOWN.lat, show(a));
a = await address(BUYER, 2);
check("an exact seller's buyer gets the point as before", Number(a?.pickup_lat) === TOWN.lat && Number((await orderPlace(BUYER, 2))?.lat) === TOWN.lat, show(a));

const quote = (seller) => as(BUYER, `SELECT public.declutter_delivery_quote($1) AS q`, [seller]);
check("Helpr delivery is not priced from the saved place's town point", err(await quote(SELLER), "delivery_unavailable"), show(await quote(SELLER)));
check("  nor from a listing's", err(await quote(DOOR), "delivery_unavailable"), show(await quote(DOOR)));
check("  an exact seller's is priced as before", (await quote(EXACT))?.[0]?.q?.delivery_cents === 1200, show(await quote(EXACT)));
const deliver = async (n) => { const r = await as(BUYER, `INSERT INTO public.declutter_order_deliveries VALUES ($1) RETURNING order_id`, [O(n)]); return r; };
check("checkout can't write a delivery on it either", err(await deliver(1), "delivery_unavailable") && err(await deliver(3), "delivery_unavailable"));
check("  an exact seller's order can", Array.isArray(await deliver(2)));

const photo = async (uid, n, p, name) => {
  const path = `${uid}/declutter/handover/${O(n)}/${name}.jpg`;
  await svc(`INSERT INTO storage.objects (bucket_id, name) VALUES ('declutter-handover', $1)`, [path]);
  return as(uid, `SELECT public.declutter_porch_photo($1, $2, $3, $4) AS r`, [O(n), path, p.lat, p.lng]);
};
check("the seller can't mark it ready, at home or at the town point", err(await photo(SELLER, 1, HOUSE, "a"), "pickup_spot_needed") && err(await photo(SELLER, 1, TOWN, "b"), "pickup_spot_needed"), show(await photo(SELLER, 1, HOUSE, "c")));
check("  an exact seller can", (await photo(EXACT, 2, TOWN, "a"))?.[0]?.r?.result === "set_out");
const doorPath = `${DOOR}/declutter/handover/${O(3)}/d.jpg`;
await svc(`INSERT INTO storage.objects (bucket_id, name) VALUES ('declutter-handover', $1)`, [doorPath]);
check("a door-pickup photo asks for the spot first", err(await as(DOOR, `SELECT public.declutter_seller_picked_up($1, $2, $3, $4)`, [O(3), doorPath, HOUSE.lat, HOUSE.lng]), "pickup_spot_needed"));

// What is left to confirm.
let mine = await as(SELLER, `SELECT * FROM public.declutter_my_unconfirmed_spots()`);
check("the seller sees one address to confirm, and only the sale the buyer comes to the house for", mine.length === 1 && mine[0].address === ADDR && JSON.stringify(mine[0].order_ids) === JSON.stringify([O(1)]), show(mine));
check("  another member sees nothing", (await as(OTHER, `SELECT * FROM public.declutter_my_unconfirmed_spots()`)).length === 0);
check("  an exact seller sees nothing", (await as(EXACT, `SELECT * FROM public.declutter_my_unconfirmed_spots()`)).length === 0);

// The reminder.
const sweep = async () => (await svc(`SELECT public.declutter_confirm_spot_reminder_sweep() AS n`))[0].n;
const told = async (uid) => svc(`SELECT * FROM public.notes WHERE user_id = $1 AND title = 'Confirm your pickup spot'`, [uid]);
if (!skip) {
  check("each seller with a buyer coming is told once", (await sweep()) === 2 && (await told(SELLER)).length === 1 && (await told(DOOR)).length === 1);
  const n = (await told(SELLER))[0];
  check("  it names the item and opens that sale", n.body.includes('"Oak chair 1"') && n.about === O(1) && n.link === "/declutter?tab=selling", show(n));
  check("  not again the same day", (await sweep()) === 0);
  await svc(`UPDATE public.declutter_rough_pickup_points SET reminded_at = now() - interval '25 hours'`);
  check("  again the next day", (await sweep()) === 2);
  await svc(`UPDATE public.declutter_rough_pickup_points SET reminded_at = now() - interval '25 hours', reminders = 6`);
  check("  six times at most for one sale", (await sweep()) === 0);
  // The day between two reminders, to the minute, on a clock the probe sets (clockFunctionsProven).
  await installClock(db);
  const sweepSql = newestFunction("declutter_confirm_spot_reminder_sweep").stmt;
  await db.exec(onFixedClock(mutant === "daily" ? sweepSql.replace(...MUTANTS.daily) : sweepSql));
  await svc(`UPDATE public.declutter_rough_pickup_points SET reminded_order = NULL, reminded_at = NULL, reminders = 0`);
  const at = async (iso) => { await setClock(db, iso); return sweep(); };
  check("  on a set clock: told at 9 AM, quiet at 8:59 the next day, told again at 9", (await at("2027-01-05T15:00:00Z")) === 2
    && (await at("2027-01-06T14:59:00Z")) === 0 && (await at("2027-01-06T15:00:00Z")) === 2);
  check("  nobody else is told", (await svc(`SELECT 1 FROM public.notes WHERE title = 'Confirm your pickup spot' AND user_id NOT IN ($1, $2)`, [SELLER, DOOR])).length === 0);
  check("  no reminder failed", (await svc(`SELECT * FROM public.error_logs`)).length === 0, show(await svc(`SELECT * FROM public.error_logs`)));
}

// The buyer brings a door pickup back before the spot was ever confirmed: at the real house, 8 km from the town point.
await svc(`INSERT INTO public.declutter_refund_requests (id, order_id, status, return_way, return_day) VALUES ($1, $2, 'returning', 'drop_off', current_date - 2)`, [P(91), O(3)]);
await svc(`UPDATE public.declutter_orders SET status = 'handed_over' WHERE id = $1`, [O(3)]);
mine = await as(DOOR, `SELECT * FROM public.declutter_my_unconfirmed_spots()`);
check("while the item is on its way back the seller is asked for the spot on that sale", Array.isArray(mine) && JSON.stringify(mine.flatMap((m) => m.order_ids)) === JSON.stringify([O(3)]), show(mine));
const back = (p) => as(BUYER, `SELECT public.declutter_return_dropped_off($1, 'x', $2, $3) AS r`, [P(91), p.lat, p.lng]);
check("a return from another parish is still refused", err(await back({ lat: 32.5, lng: -93.7 }), "not_at_pickup"));
check("a return at the real house is taken", (await back(HOUSE))?.[0]?.r?.result === "dropped_off", show(await back(HOUSE)));
let notice = await svc(`SELECT body FROM public.notes WHERE user_id = $1 AND title = 'The buyer brought the item back'`, [DOOR]);
check("  the seller is told the spot could not be checked", notice.length === 1 && /^The buyer says .*We couldn't check the spot on the map/.test(notice[0].body), show(notice));
check("  once it is back, that sale asks nothing more", (await as(DOOR, `SELECT * FROM public.declutter_my_unconfirmed_spots()`)).length === 0);
// An exact seller's return: 200 m, as before, and said as before.
await svc(`INSERT INTO public.declutter_refund_requests (id, order_id, status, return_way, return_day) VALUES ($1, $2, 'returning', 'drop_off', current_date - 2)`, [P(92), O(2)]);
const back2 = (p) => as(BUYER, `SELECT public.declutter_return_dropped_off($1, 'x', $2, $3) AS r`, [P(92), p.lat, p.lng]);
check("an exact seller's return is still held to 200 m", err(await back2(HOUSE), "not_at_pickup") && (await back2(TOWN))?.[0]?.r?.result === "dropped_off");
notice = await svc(`SELECT body FROM public.notes WHERE user_id = $1 AND title = 'The buyer brought the item back'`, [EXACT]);
check("  and the seller reads it as before", notice.length === 1 && notice[0].body.startsWith("The buyer left the item at your pickup address"), show(notice));
await svc(`SELECT public.declutter_refund_request_sweep()`);
const why = Object.fromEntries((await svc(`SELECT request_id, why FROM public.to_admin`)).map((r) => [r.request_id, r.why]));
check("an admin is told the photo's place was not checked, for that return only", /was not checked: the map could not find the seller's address$/.test(why[P(91)] ?? "") && /did not confirm getting it back$/.test(why[P(92)] ?? ""), show(why));
await svc(`UPDATE public.declutter_orders SET status = 'paid' WHERE id = $1`, [O(3)]);

// Confirming.
const confirm = (uid, addr, p) => as(uid, `SELECT public.declutter_confirm_pickup_spot($1, $2, $3) AS n`, [addr, p.lat, p.lng]);
check("from another parish it is refused, and nothing moves", err(await confirm(SELLER, ADDR, { lat: 32.5, lng: -93.7 }), "spot_far_from_address")
  && Number((await svc(`SELECT lat FROM public.declutter_porch_places WHERE id = $1`, [P(1)]))[0].lat) === TOWN.lat);
check("with no location it is refused", err(await as(SELLER, `SELECT public.declutter_confirm_pickup_spot($1, NULL, NULL)`, [ADDR]), "location_required"));
check("signed out is refused", err(await confirm(null, ADDR, HOUSE), "not_authenticated"));
check("another member's confirm sets nothing", (await confirm(OTHER, ADDR, HOUSE))?.[0]?.n === 0);
await svc(`SELECT set_config('test.banned', 'yes', false)`);
check("a banned seller is refused", err(await confirm(SELLER, ADDR, HOUSE), "account_restricted"));
await svc(`SELECT set_config('test.banned', '', false)`);
// The same town point at a second address of this seller: it must stay to confirm.
await svc(`INSERT INTO public.declutter_porch_places (id, seller_id, label, address, area, lat, lng) VALUES ($1, $2, 'Camp', '9 Camp Rd, Exampleville, LA', 'Exampleville', $3, $4)`, [P(3), SELLER, TOWN.lat, TOWN.lng]);
const done = await confirm(SELLER, "12  bayou rd, Exampleville, LA 70000", HOUSE);
check("at home, the place, the order and the three listings at that address take the real point", done?.[0]?.n === 5, show(done));
const bySeller = async (uid, n) => { const r = await as(uid, `SELECT public.declutter_item_spot_set_by_seller($1) AS b`, [n == null ? null : I(n)]); return Array.isArray(r) ? r[0].b : r.error; };
check("the buyer's card is told the seller set this one, and only this one", (await bySeller(BUYER, 1)) === true && (await bySeller(BUYER, 2)) === false && (await bySeller(BUYER, 3)) === false, show([await bySeller(BUYER, 1), await bySeller(BUYER, 2), await bySeller(BUYER, 3)]));
check("  a stranger is refused, as the address is, and no item is no", String(await bySeller(OTHER, 1)).includes("item_not_found") && (await bySeller(BUYER, null)) === false);
a = await address(BUYER, 1);
check("the buyer now gets the real point", Number(a?.pickup_lat) === HOUSE.lat && Number(a?.pickup_lng) === HOUSE.lng, show(a));
check("the porch photo is taken at the house", (await photo(SELLER, 1, HOUSE, "z"))?.[0]?.r?.result === "set_out");
check("Helpr delivery is priced", (await quote(SELLER))?.[0]?.q?.delivery_cents === 1200);
mine = await as(SELLER, `SELECT * FROM public.declutter_my_unconfirmed_spots()`);
check("the other address is still to confirm", mine.length === 1 && mine[0].address.startsWith("9 Camp Rd") && mine[0].order_ids.length === 0, show(mine));
check("another seller's rows at the same address never move", Number((await svc(`SELECT pickup_lat FROM public.declutter_item_private WHERE item_id = $1`, [I(3)]))[0].pickup_lat) === TOWN.lat);
check("confirming again is fine and sets nothing", (await confirm(SELLER, ADDR, HOUSE))?.[0]?.n === 0);
await confirm(DOOR, ADDR, TOWN);
check("a seller who really is on the town point is confirmed too", (await as(DOOR, `SELECT * FROM public.declutter_my_unconfirmed_spots()`)).length === 0 && (await address(BUYER, 3))?.pickup_lat !== null);

// "I'm at this address" while posting: kept as the seller's own, for them alone.
await svc(`INSERT INTO public.declutter_items VALUES ($1, $2, 'Desk')`, [I(21), OTHER]);
await svc(`INSERT INTO public.declutter_item_private VALUES ($1, $2, $3, $4, $5)`, [I(21), OTHER, ADDR, HOUSE.lat, HOUSE.lng]);
check("another seller's mark on the same point says nothing about mine", (await bySeller(OTHER, 21)) === false);
check("  signed out can't mark, and no coordinates is refused", err(await as(null, `SELECT public.declutter_mark_seller_set_point(30, -92)`), "not_authenticated")
  && err(await as(OTHER, `SELECT public.declutter_mark_seller_set_point(NULL, -92)`), "invalid_location"));
await as(OTHER, `SELECT public.declutter_mark_seller_set_point($1, $2)`, [HOUSE.lat + 0.0000001, HOUSE.lng]);
check("  marked at posting, it is the seller's own", (await bySeller(OTHER, 21)) === true);

// A door pickup whose order froze an exact place while the listing kept its old rough point: the order's place decides.
await svc(`INSERT INTO public.declutter_rough_pickup_points (seller_id, lat, lng) VALUES ($1, $2, $3)`, [OTHER, TOWN.lat, TOWN.lng]);
await svc(`INSERT INTO public.declutter_items VALUES ($1, $2, 'Bench')`, [I(5), OTHER]);
await svc(`INSERT INTO public.declutter_item_private VALUES ($1, $2, '12 Bayuo Rd', $3, $4)`, [I(5), OTHER, TOWN.lat, TOWN.lng]);
await svc(`INSERT INTO public.declutter_orders (id, buyer_id, seller_id, status, handover) VALUES ($1, $2, $3, 'paid', 'pickup_home')`, [O(5), BUYER, OTHER]);
await svc(`INSERT INTO public.declutter_cart_items (order_id, buyer_id, seller_id, item_id) VALUES ($1, $2, $3, $4)`, [O(5), BUYER, OTHER, I(5)]);
await svc(`INSERT INTO public.declutter_bookings VALUES ($1, now() - interval '1 minute', current_date)`, [O(5)]);
await svc(`INSERT INTO public.declutter_order_porch_places (order_id, seller_id, label, area, address, lat, lng) VALUES ($1, $2, 'Home', 'Exampleville', $3, $4, $5)`, [O(5), OTHER, ADDR, HOUSE.lat, HOUSE.lng]);
const benchPath = `${OTHER}/declutter/handover/${O(5)}/e.jpg`;
await svc(`INSERT INTO storage.objects (bucket_id, name) VALUES ('declutter-handover', $1)`, [benchPath]);
const bench = (p) => as(OTHER, `SELECT public.declutter_seller_picked_up($1, $2, $3, $4) AS r`, [O(5), benchPath, p.lat, p.lng]);
check("no sale asks for a spot there", (await as(OTHER, `SELECT * FROM public.declutter_my_unconfirmed_spots()`)).length === 0);
check("  a photo at the town point is refused", err(await bench(TOWN), "not_at_pickup"), show(await bench(TOWN)));
check("  a photo at the frozen place is taken", (await bench(HOUSE))?.[0]?.r?.result === "seller_confirmed", show(await bench(HOUSE)));

// Who can call what.
const acl = await svc(`SELECT proname, coalesce(proacl::text, '') AS a FROM pg_proc WHERE proname LIKE ANY (ARRAY['declutter_%rough%', 'declutter_my_unconfirmed%', 'declutter_confirm%spot%', 'declutter_order_delivery_needs_spot', 'declutter_mark_seller_set_point', 'declutter_item_spot_set_by_seller'])`);
const client = ["declutter_mark_seller_set_point", "declutter_item_spot_set_by_seller", "declutter_mark_rough_pickup_point", "declutter_my_unconfirmed_spots", "declutter_confirm_pickup_spot"];
check("members call five functions, the rest are service only, and signed-out visitors none", acl.length === 9
  && acl.every((r) => !/anon=X|(^|[{,])=X/.test(r.a) && /authenticated=X/.test(r.a) === client.includes(r.proname)), show(acl));
const table = (await svc(`SELECT has_table_privilege('authenticated', 'public.declutter_rough_pickup_points', 'SELECT') AS r, relrowsecurity AS s FROM pg_class WHERE relname = 'declutter_rough_pickup_points'`))[0];
check("the table has no client read", table && !table.r && table.s);
const own = (await svc(`SELECT has_table_privilege('authenticated', 'public.declutter_seller_set_points', 'SELECT') AS r, relrowsecurity AS s FROM pg_class WHERE relname = 'declutter_seller_set_points'`))[0];
check("  nor the seller's own points", own && !own.r && own.s);
check("the reminder is on a schedule", (await svc(`SELECT 1 FROM cron.jobs_seen WHERE name = 'declutter-confirm-spot-reminders'`)).length === 1);

console.log(failures ? `\n${failures} FAILED` : "\nALL PASS");
process.exit(failures ? 1 : 0);
