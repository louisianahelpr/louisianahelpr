#!/usr/bin/env node
/**
 * PGlite proof for 20261203233507_declutter_order_pickup_windows_meetup_spot.sql (fix queue 12-03 Q4-30, DEC-161).
 *
 *   node src/test/pglite/declutterMeetupSpotChips.pglite.mjs                     # ALL PASS (applied 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/declutterMeetupSpotChips.pglite.mjs  # RED: the old read offers the seller's usual hours
 *
 * declutter_order_slot_in_windows and declutter_slot_in_windows are the NEWEST CREATEs in supabase/migrations
 * (newestFunction); NEW_MIGRATION=skip loads declutter_order_pickup_windows as 20261103052255 has it.
 *   - a meetup at the seller's own spot (Wed 10:00-12:00) offers the spot's hours, not the seller's usual Mon 9-5
 *   - every chip start the read gives (each 30-minute step inside a window, as pickupDays() builds them) passes the
 *     booking check declutter_order_slot_in_windows
 *   - a meetup at an admin spot (no seller) and a door pickup still offer the seller's usual hours
 *   - the grants are unchanged: authenticated and service_role, never anon
 */
import { readFileSync } from "node:fs";
import os from "node:os";
import { newestFunction } from "./lib/fixedClock.mjs";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const skip = process.env.NEW_MIGRATION === "skip";
if (skip) console.log("NEW_MIGRATION=skip: running the OLD read (expect FAILs)");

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
CREATE SCHEMA auth;
CREATE TABLE public._who (uid uuid);
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT uid FROM public._who LIMIT 1 $$;
CREATE FUNCTION public.require_feature(k text) RETURNS void LANGUAGE sql AS $$ SELECT NULL::void $$;
CREATE TABLE public.declutter_orders (
  id uuid PRIMARY KEY, status text DEFAULT 'paid', handover text, paid_at timestamptz DEFAULT now(),
  buyer_id uuid, seller_id uuid);
CREATE TABLE public.helpr_tasks (source_kind text, source_id uuid, helpr_id uuid, status text);
CREATE TABLE public.declutter_pickup_windows (seller_id uuid, weekday smallint, starts_local time, ends_local time);
CREATE TABLE public.declutter_order_porch_places (order_id uuid PRIMARY KEY, windows jsonb);
CREATE TABLE public.declutter_order_meetups (order_id uuid, spot_id uuid);
CREATE TABLE public.declutter_meetup_spots (id uuid, seller_id uuid, windows jsonb);
CREATE FUNCTION public.declutter_order_is_porch_day(p uuid, d smallint) RETURNS boolean LANGUAGE sql AS $$ SELECT true $$;
`);
for (const name of ["declutter_slot_in_windows", "declutter_order_slot_in_windows"]) {
  await db.exec(newestFunction(name).stmt);
}
const MIGRATION = readFileSync(new URL("../../../supabase/migrations/20261203233507_declutter_order_pickup_windows_meetup_spot.sql", import.meta.url).pathname, "utf8");
if (skip) {
  await db.exec(cutFn("20261103052255_declutter_wanted_homes_admin_not_found_is_404.sql", "declutter_order_pickup_windows"));
} else {
  for (let i = 0; i < 3; i++) {
    try { await db.exec(MIGRATION); ok(true, `the migration applies (run ${i + 1} of 3)`); } catch (e) { ok(false, `the migration applies (run ${i + 1}): ${e.message}`); }
  }
  // DEC-195 (20261211170000) restated it: the hours of a meetup with no spot. The newest body is the one proved below.
  const newest = newestFunction("declutter_order_pickup_windows");
  await db.exec(newest.stmt);
  ok(newest.file === "20261211170000_declutter_no_helpr_becomes_a_meetup.sql", "the read proved here is the newest definition");
}

const BUYER = "00000000-0000-4000-8000-0000000000b1";
const SELLER = "00000000-0000-4000-8000-0000000000c1";
await q(`INSERT INTO public._who VALUES ($1)`, [BUYER]);
await q(`INSERT INTO public.declutter_pickup_windows VALUES ($1, 1, '09:00', '17:00')`, [SELLER]);
const SPOT_HOURS = [{ weekday: 3, starts: "10:00", ends: "12:00" }];
const ids = { sellerSpot: "00000000-0000-4000-8000-000000000001", adminSpot: "00000000-0000-4000-8000-000000000002", door: "00000000-0000-4000-8000-000000000003" };
await q(`INSERT INTO public.declutter_meetup_spots VALUES ('00000000-0000-4000-8000-0000000000a1', $1, $2), ('00000000-0000-4000-8000-0000000000a2', NULL, NULL)`, [SELLER, JSON.stringify(SPOT_HOURS)]);
for (const [k, h] of [["sellerSpot", "meetup"], ["adminSpot", "meetup"], ["door", "pickup_home"]]) {
  await q(`INSERT INTO public.declutter_orders (id, handover, buyer_id, seller_id) VALUES ($1, $2, $3, $4)`, [ids[k], h, BUYER, SELLER]);
}
await q(`INSERT INTO public.declutter_order_meetups VALUES ($1, '00000000-0000-4000-8000-0000000000a1'), ($2, '00000000-0000-4000-8000-0000000000a2')`, [ids.sellerSpot, ids.adminSpot]);

const windows = async (oid) => q(`SELECT weekday, starts::text AS starts, ends::text AS ends FROM public.declutter_order_pickup_windows($1)`, [oid]);

/** Every chip start pickupDays() builds from these windows on the next 14 days: each 30-minute step, an hour short of the end. */
function chipStarts(ws) {
  const out = [];
  const base = Date.UTC(2026, 11, 7); // Mon, Dec 7 2026
  for (let d = 0; d < 14; d++) {
    const day = new Date(base + d * 86_400_000);
    for (const w of ws) {
      if (w.weekday !== day.getUTCDay()) continue;
      const [sh, sm] = w.starts.split(":").map(Number);
      const [eh, em] = w.ends.split(":").map(Number);
      for (let m = sh * 60 + sm; m + 30 <= eh * 60 + em - 30; m += 30) {
        const local = `${day.toISOString().slice(0, 10)} ${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
        out.push(local);
      }
    }
  }
  return out;
}

const spotWs = await windows(ids.sellerSpot);
ok(Array.isArray(spotWs) && spotWs.length === 1 && spotWs[0].weekday === 3 && spotWs[0].starts === "10:00:00" && spotWs[0].ends === "12:00:00",
  `DEC-161 a meetup at the seller's own spot offers the spot's hours (${JSON.stringify(spotWs)})`);
const chips = Array.isArray(spotWs) ? chipStarts(spotWs) : [];
let refused = 0;
for (const local of chips) {
  const r = await q(`SELECT public.declutter_order_slot_in_windows($1, $2, ($3::timestamp AT TIME ZONE 'America/Chicago')) AS ok`, [ids.sellerSpot, SELLER, local]);
  if (!(Array.isArray(r) && r[0]?.ok === true)) refused++;
}
ok(chips.length > 0 && refused === 0, `DEC-161 every chip the read gives passes the booking check (${chips.length} chips, ${refused} refused)`);

const adminWs = await windows(ids.adminSpot);
const doorWs = await windows(ids.door);
ok(Array.isArray(adminWs) && adminWs.length === 1 && adminWs[0].weekday === 1, `an admin spot meetup keeps the seller's usual hours (${JSON.stringify(adminWs)})`);
ok(Array.isArray(doorWs) && doorWs.length === 1 && doorWs[0].weekday === 1, `a door pickup keeps the seller's usual hours (${JSON.stringify(doorWs)})`);

if (!skip) {
  const acl = await q(`SELECT coalesce(proacl::text, '') a FROM pg_proc WHERE proname = 'declutter_order_pickup_windows'`);
  ok(Array.isArray(acl) && acl.length === 1 && /authenticated=X/.test(acl[0].a) && /service_role=X/.test(acl[0].a) && !/(^|[{,])anon=|(^|[{,])=X/.test(acl[0].a),
    `grants unchanged: authenticated and service_role, never anon (${JSON.stringify(acl)})`);
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
