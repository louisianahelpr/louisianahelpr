#!/usr/bin/env node
/**
 * PGlite proof for 20261212191152_helpr_open_deliveries_nearest_saved_area (DEC-224, Declutter fix round 2 12-12).
 *
 *   node src/test/pglite/helprOpenDeliveriesSavedArea.pglite.mjs                     # after (3x replay)
 *   NEW_MIGRATION=skip node src/test/pglite/helprOpenDeliveriesSavedArea.pglite.mjs  # RED: the newest before it
 *
 * World: helpr_tasks / helpr_task_events / declutter_* tables with the columns read, profiles (user_id, latitude,
 * longitude), the REAL helpr_task_items, and helpr_tasks_open_near: the newest CREATE before this migration (SKIP) or
 * this migration's file, run verbatim 3 times. Stubbed, and said so: helpr_task_distance_m is a flat-earth distance in
 * metres (69 miles a degree), enough to order and count miles; feature/assert/vehicle/block/mode/held stubs as in
 * helprOpenDeliveriesItemPhoto.pglite.mjs. Not read against prod. [fix] checks FAIL on the before state.
 */
import os from "node:os";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG_DIR = fileURLToPath(new URL("../../../supabase/migrations/", import.meta.url));
const FILES = readdirSync(MIG_DIR).filter((f) => f.endsWith(".sql")).sort();
const THIS = "20261212191152_helpr_open_deliveries_nearest_saved_area.sql";
const SKIP = process.env.NEW_MIGRATION === "skip";

/** The newest CREATE of `name` in a migration before `before` (any dollar-quote tag). */
function newest(name, before = THIS) {
  for (let i = FILES.length - 1; i >= 0; i--) {
    if (FILES[i] >= before) continue;
    const src = readFileSync(MIG_DIR + FILES[i], "utf8");
    const start = src.lastIndexOf(`CREATE OR REPLACE FUNCTION public.${name}(`);
    if (start < 0) continue;
    const tag = /AS\s+(\$[A-Za-z_]*\$)/.exec(src.slice(start))[1];
    const open = src.indexOf(tag, start);
    return { file: FILES[i], sql: src.slice(start, src.indexOf(tag, open + tag.length) + tag.length) + ";" };
  }
  throw new Error(`${name}: no definition before ${before}`);
}

let failures = 0;
const check = (ok, name) => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}`); if (!ok) failures++; };

const ME = "11111111-1111-1111-1111-111111111111";
const NOWHERE = "22222222-2222-2222-2222-222222222222";
const BUYER = "44444444-4444-4444-4444-444444444444";
const NEAR = "a0000000-0000-0000-0000-000000000001";
const FAR = "a0000000-0000-0000-0000-000000000002";

const db = new PGlite();
await db.exec(`
  CREATE ROLE authenticated; CREATE ROLE anon; CREATE ROLE service_role;
  CREATE TABLE public.helpr_tasks (
    id uuid PRIMARY KEY, source_kind text, source_id uuid, status text, size text, title text,
    pickup_area text, dropoff_area text, trip_miles integer, pickup_lat numeric, pickup_lng numeric,
    pay_cents integer, fee_cents integer, open_until timestamptz, latest_pickup_at timestamptz,
    customer_id uuid, pickup_contact_id uuid);
  CREATE TABLE public.helpr_task_events (id bigserial PRIMARY KEY, task_id uuid, task_event text, actor_id uuid);
  CREATE TABLE public.declutter_problems (id bigserial PRIMARY KEY, order_id uuid, status text);
  CREATE TABLE public.declutter_items (id uuid PRIMARY KEY, title text, status text, porch_ok boolean, pickup_address text);
  CREATE TABLE public.declutter_cart_items (id uuid PRIMARY KEY, order_id uuid, item_id uuid);
  CREATE TABLE public.declutter_item_photos (item_id uuid, storage_path text, position integer);
  CREATE TABLE public.profiles (user_id uuid PRIMARY KEY, latitude numeric, longitude numeric);
  CREATE FUNCTION public.helpr_task_source_require_feature(text) RETURNS void LANGUAGE sql AS $$ SELECT $$;
  CREATE FUNCTION public.helpr_task_assert_helpr() RETURNS uuid LANGUAGE sql AS $$ SELECT current_setting('test.uid')::uuid $$;
  CREATE FUNCTION public.helpr_task_distance_m(numeric, numeric, numeric, numeric) RETURNS numeric LANGUAGE sql
    AS $$ SELECT sqrt(power($1 - $3, 2) + power($2 - $4, 2)) * 69 * 1609.344 $$;
  CREATE FUNCTION public.helpr_payout_round_down_cents(integer) RETURNS integer LANGUAGE sql AS $$ SELECT $1 $$;
  CREATE FUNCTION public.helpr_task_vehicle_fits(uuid, text) RETURNS boolean LANGUAGE sql AS $$ SELECT true $$;
  CREATE FUNCTION public.are_users_blocked(uuid, uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
  CREATE FUNCTION public.helpr_task_same_stripe_mode(uuid, uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT true $$;
  CREATE FUNCTION public.feature_enabled_for_user(text, uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT true $$;
  CREATE FUNCTION public.helpr_task_source_held(text, uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
`);
await db.exec(newest("helpr_task_items").sql);

// Lafayette Helpr (30.22, -92.02). FAR is Shreveport and closes first; NEAR is Lafayette and closes later.
const task = (id, title, lat, lng, hours) => `('${id}', 'shop_delivery', null, 'open', 'small', '${title}', 'x', 'y', 3,
  ${lat}, ${lng}, 2500, 500, now() + interval '${hours} hours', now() + interval '${hours} hours', '${BUYER}', null)`;
await db.exec(`
  INSERT INTO public.helpr_tasks VALUES ${task(FAR, "Shreveport", 32.52, -93.75, 2)}, ${task(NEAR, "Lafayette", 30.22, -92.03, 20)};
  INSERT INTO public.profiles VALUES ('${ME}', 30.2241, -92.0198), ('${NOWHERE}', null, null);
`);

const fnSql = SKIP ? newest("helpr_tasks_open_near").sql : readFileSync(MIG_DIR + THIS, "utf8");
for (let i = 0; i < (SKIP ? 1 : 3); i++) await db.exec(fnSql);
console.log(SKIP ? `before: ${newest("helpr_tasks_open_near").file}` : `after: ${THIS}, applied 3x`);

const list = async (uid, args) => { await db.exec(`SET test.uid = '${uid}'`); return (await db.query(`SELECT * FROM public.helpr_tasks_open_near(${args}, 50)`)).rows; };

const saved = await list(ME, "null, null");
check(saved.length === 2, "[keep] both open deliveries are listed (no radius)");
check(saved[0]?.task_id === NEAR, "[fix] no position sent: the nearest to the saved area comes first, not the soonest-closing far one");
check(saved[0]?.miles_to_pickup === 1 && saved[1]?.miles_to_pickup > 100, "[fix] no position sent: miles from the saved area are shown");
const sent = await list(ME, "32.5, -93.7");
check(sent[0]?.task_id === FAR && sent[0]?.miles_to_pickup >= 1, "[keep] a sent position still wins over the saved area");
const none = await list(NOWHERE, "null, null");
check(none[0]?.task_id === FAR && none.every((r) => r.miles_to_pickup === null), "[keep] no saved area: soonest first, no miles, as before");
let refused = "";
try { await list(ME, "95, -91"); } catch (e) { refused = e.message; }
check(refused.includes("invalid_location"), "[keep] a bad position is still refused");
const acl = await db.query("SELECT proacl::text AS acl FROM pg_proc WHERE proname = 'helpr_tasks_open_near'");
check(!/(^|[{,])anon=/.test(acl.rows[0].acl ?? "") && !/(^|[{,])=X/.test(acl.rows[0].acl ?? ""), "[keep] no EXECUTE for PUBLIC or anon");

console.log(failures ? `\n${failures} FAILED` : "\nall passed");
process.exit(failures ? 1 : 0);
