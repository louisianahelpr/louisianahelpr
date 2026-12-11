#!/usr/bin/env node
/**
 * PGlite proof for 20261203222802_declutter_open_slot_counts_times_from_their_save.sql (fix queue 12-03 Q1-06 review,
 * DEC-158 follow-up).
 *
 *   node src/test/pglite/declutterOpenSlotCountsFromSave.pglite.mjs                     # ALL PASS (applied 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/declutterOpenSlotCountsFromSave.pglite.mjs  # RED: a late time counts for the past
 *
 * declutter_order_slot_in_windows and declutter_slot_in_windows are the NEWEST CREATEs in supabase/migrations
 * (newestFunction); NEW_MIGRATION=skip loads declutter_order_had_open_slot as 20261203191532 has it.
 *   - a meetup at no seller spot, paid 8 days ago, whose seller saved a time for every weekday only on day 7 with
 *     30 minutes left: no time was open (the past weekdays do not count), so the sweep gives no strike
 *   - a meetup seller saving on day 6 only a time on a weekday that already went by: no time open, no strike
 *   - the same seller saving every weekday on day 6: a time stays open on day 6 and 7, so the buyer could have booked
 *   - times saved before the payment: open, as before
 *   - a porch order with frozen place hours ignores when the seller's live times were saved
 *   - declutter_order_had_open_slot is still service_role only
 */
import { readFileSync } from "node:fs";
import os from "node:os";
import { newestFunction } from "./lib/fixedClock.mjs";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const skip = process.env.NEW_MIGRATION === "skip";
if (skip) console.log("NEW_MIGRATION=skip: running the OLD open-time check (expect FAILs)");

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
  buyer_id uuid DEFAULT gen_random_uuid(), seller_id uuid DEFAULT gen_random_uuid());
CREATE TABLE public.declutter_pickup_windows (
  seller_id uuid, weekday smallint, starts_local time, ends_local time, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE public.declutter_order_porch_places (order_id uuid PRIMARY KEY, windows jsonb);
CREATE TABLE public.declutter_order_meetups (order_id uuid, spot_id uuid);
CREATE TABLE public.declutter_meetup_spots (id uuid, seller_id uuid, windows jsonb);
CREATE FUNCTION public.declutter_order_is_porch_day(p uuid, d smallint) RETURNS boolean LANGUAGE sql AS $$ SELECT true $$;
`);
for (const name of ["declutter_slot_in_windows", "declutter_order_slot_in_windows"]) {
  await db.exec(newestFunction(name).stmt);
}
const FILE = "20261203222802_declutter_open_slot_counts_times_from_their_save.sql";
if (skip) {
  await db.exec(cutFn("20261203191532_declutter_no_open_times_no_strike.sql", "declutter_order_had_open_slot"));
} else {
  const MIGRATION = readFileSync(new URL(`../../../supabase/migrations/${FILE}`, import.meta.url).pathname, "utf8");
  for (let i = 0; i < 3; i++) {
    try { await db.exec(MIGRATION); ok(true, `the migration applies (run ${i + 1} of 3)`); } catch (e) { ok(false, `the migration applies (run ${i + 1}): ${e.message}`); }
  }
  ok(newestFunction("declutter_order_had_open_slot").file === FILE, "the open-time check proved here is the newest definition");
}

let n = 0;
const id = () => `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`;
const DAY = 86_400_000;
const paid = new Date(Date.now() - 8 * DAY);
const bookBy = new Date(paid.getTime() + 7 * DAY);
const everyDay = [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, starts: "00:00", ends: "23:59" }));
/** A paid, never-booked order; the seller's live times were saved at `savedAt`. */
async function order(handover, savedAt, { placeWindows = null, sellerWindows = everyDay } = {}) {
  const oid = id();
  const seller = id();
  await q(`INSERT INTO public.declutter_orders (id, handover, paid_at, book_by, seller_id) VALUES ($1, $2, $3, $4, $5)`,
    [oid, handover, paid.toISOString(), bookBy.toISOString(), seller]);
  for (const w of sellerWindows) {
    await q(`INSERT INTO public.declutter_pickup_windows VALUES ($1, $2, $3, $4, $5)`, [seller, w.weekday, w.starts, w.ends, savedAt.toISOString()]);
  }
  // A meetup chosen at checkout always has its spot row; without one it is the no-Helpr fallback (DEC-195), open any day.
  if (handover === "meetup") await q(`INSERT INTO public.declutter_order_meetups VALUES ($1, NULL)`, [oid]);
  if (placeWindows) await q(`INSERT INTO public.declutter_order_porch_places VALUES ($1, $2)`, [oid, JSON.stringify(placeWindows)]);
  return oid;
}

// Saved with 20 minutes left before book_by: no 30-minute slot fits after the save.
const lastMinute = await order("meetup", new Date(bookBy.getTime() - 20 * 60_000));
const daySix = await order("meetup", new Date(paid.getTime() + 6 * DAY));
const beforePay = await order("pickup_home", new Date(paid.getTime() - 3 * DAY));
// The frozen place had a time open; the seller's live times were saved after book_by.
const porchFrozen = await order("porch", new Date(bookBy.getTime() + 60_000), { placeWindows: [{ weekday: 0, starts: "00:00", ends: "23:59" }, { weekday: 1, starts: "00:00", ends: "23:59" }, { weekday: 2, starts: "00:00", ends: "23:59" }, { weekday: 3, starts: "00:00", ends: "23:59" }, { weekday: 4, starts: "00:00", ends: "23:59" }, { weekday: 5, starts: "00:00", ends: "23:59" }, { weekday: 6, starts: "00:00", ends: "23:59" }] });

// The reviewer's case: on day 6 a meetup seller saves one time, for a weekday that came on day 2 and won't come again
// before book_by. Step (b) must not strike the buyer.
const pastWeekday = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]
  .indexOf(new Date(paid.getTime() + 2.5 * DAY).toLocaleString("en-US", { timeZone: "America/Chicago", weekday: "short" }));
const pastDayOnly = await order("meetup", new Date(paid.getTime() + 6 * DAY), { sellerWindows: [{ weekday: pastWeekday, starts: "00:00", ends: "23:59" }] });

const has = async (oid) => (await q(`SELECT public.declutter_order_had_open_slot($1) AS a`, [oid]))[0]?.a;
ok(await has(lastMinute) === false, "DEC-158 times saved in the last minutes before the deadline do not count for the days before: no open time, no strike");
ok(await has(pastDayOnly) === false, `DEC-158 a time saved on day 6 for a weekday already gone by (${pastWeekday}) is not open for the buyer`);
ok(await has(daySix) === true, "DEC-158 times saved on day 6 count from day 6 on: the buyer could have booked");
ok(await has(beforePay) === true, "DEC-158 times saved before the payment count for the whole week, as before");
ok(await has(porchFrozen) === true, "DEC-158 a porch order's frozen place hours are read first, whenever the seller's own times were saved");

if (!skip) {
  const acl = await q(`SELECT coalesce(proacl::text, '') a FROM pg_proc WHERE proname = 'declutter_order_had_open_slot'`);
  ok(Array.isArray(acl) && acl.length === 1 && !/(^|[{,])(anon|authenticated)=|(^|[{,])=X/.test(acl[0].a) && /service_role=X/.test(acl[0].a),
    `declutter_order_had_open_slot is service_role only (${JSON.stringify(acl)})`);
}

console.log(`\n${pass} PASS, ${fail} FAIL`);
process.exit(fail ? 1 : 0);
