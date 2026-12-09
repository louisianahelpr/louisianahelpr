#!/usr/bin/env node
/**
 * PGlite proof for 20261207235500_helpr_route_return_stop (FTU-1264).
 *
 *   node src/test/pglite/helprRouteReturnStop.pglite.mjs                # after (3x replay)
 *   NEW_MIGRATION=skip node src/test/pglite/helprRouteReturnStop.pglite.mjs   # before: must FAIL
 *   MUTANT=<name> node src/test/pglite/helprRouteReturnStop.pglite.mjs  # a planted defect: must FAIL
 *
 * World: the REAL helpr_task_distance_m, helpr_route_leg_miles and helpr_route_plan (newest definitions), the
 * migration verbatim, and helpr_tasks with the columns the function reads. Stubbed, and said so: auth.uid(), the
 * feature switch, the hold, helpr_task_dropoff_shows_at (always shown) and helpr_task_items (none).
 */
import os from "node:os";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG_DIR = fileURLToPath(new URL("../../../supabase/migrations/", import.meta.url));
const FILES = readdirSync(MIG_DIR).filter((f) => f.endsWith(".sql")).sort();
const THIS = "20261207235500_helpr_route_return_stop.sql";
const SKIP = process.env.NEW_MIGRATION === "skip";
const MUTANT = process.env.MUTANT ?? "";

/** The newest CREATE of `name` in a migration before `before` (any dollar-quote tag). */
function newest(name, before = THIS) {
  for (let i = FILES.length - 1; i >= 0; i--) {
    if (FILES[i] >= before) continue;
    const src = readFileSync(MIG_DIR + FILES[i], "utf8");
    const start = src.lastIndexOf(`CREATE OR REPLACE FUNCTION public.${name}(`);
    if (start < 0) continue;
    const tag = /AS\s+(\$[A-Za-z_]*\$)/.exec(src.slice(start))[1];
    const open = src.indexOf(tag, start);
    return src.slice(start, src.indexOf(tag, open + tag.length) + tag.length) + ";";
  }
  throw new Error(`${name}: no definition before ${before}`);
}

const MUTANTS = {
  // The retry at the buyer's door loses its drop-off.
  retry: ["AND t.stuck_stage <> 'retrying' THEN", "THEN"],
  // A return still goes to the buyer.
  address: ["'address', CASE WHEN p->>'kind' IN ('pickup', 'return') THEN t.pickup_address", "'address', CASE WHEN p->>'kind' IN ('pickup') THEN t.pickup_address"],
  // The return is pinned at the buyer's point.
  point: ["'lat', CASE WHEN p->>'kind' IN ('pickup', 'return') THEN t.pickup_lat", "'lat', CASE WHEN p->>'kind' IN ('pickup') THEN t.pickup_lat"],
  // Waiting stages still show a stop (the drop-off).
  waiting: ["      END IF;\n      CONTINUE;\n    END IF;", "      END IF;\n    END IF;"],
};
if (MUTANT && !MUTANTS[MUTANT]) throw new Error(`unknown MUTANT ${MUTANT}`);

let sql = readFileSync(MIG_DIR + THIS, "utf8");
if (MUTANT) {
  if (!sql.includes(MUTANTS[MUTANT][0])) throw new Error(`mutant ${MUTANT}: anchor gone`);
  sql = sql.replace(MUTANTS[MUTANT][0], MUTANTS[MUTANT][1]);
}

const db = new PGlite();
await db.exec(`
  CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
  CREATE TABLE public.helpr_tasks (
    id uuid PRIMARY KEY, source_kind text NOT NULL DEFAULT 'declutter_delivery', source_id uuid, status text NOT NULL,
    size text NOT NULL DEFAULT 'small', pickup_lat numeric DEFAULT 30.45, pickup_lng numeric DEFAULT -91.18, customer_id uuid,
    pickup_contact_id uuid, helpr_id uuid, pickup_slot_start timestamptz,
    title text DEFAULT 'Item', pickup_area text DEFAULT 'Mid City', dropoff_area text DEFAULT 'Garden District',
    pickup_address text DEFAULT '12 Seller St', dropoff_address text DEFAULT '99 Buyer Ave',
    dropoff_lat numeric DEFAULT 30.40, dropoff_lng numeric DEFAULT -91.10, handed_over_at timestamptz, handed_over_to uuid,
    stuck_stage text);
  CREATE TABLE public.test_me (id uuid);
  CREATE SCHEMA auth;
  CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $f$ SELECT id FROM public.test_me $f$;
  CREATE FUNCTION public.helpr_task_dropoff_shows_at(uuid, text, timestamptz) RETURNS timestamptz LANGUAGE sql STABLE AS $f$ SELECT '-infinity'::timestamptz $f$;
  CREATE FUNCTION public.helpr_task_items(text, uuid) RETURNS jsonb LANGUAGE sql STABLE AS $f$ SELECT '[]'::jsonb $f$;
  CREATE FUNCTION public.helpr_task_source_require_feature(text) RETURNS void LANGUAGE sql AS $f$ SELECT $f$;
  CREATE FUNCTION public.helpr_task_source_held(text, uuid) RETURNS boolean LANGUAGE sql STABLE AS $f$ SELECT false $f$;
`);
await db.exec(newest("helpr_task_distance_m"));
await db.exec(newest("helpr_route_leg_miles"));
await db.exec(newest("helpr_route_plan"));
await db.exec(newest("helpr_my_route")); // The route before this migration: what NEW_MIGRATION=skip tests.
if (!SKIP) for (let i = 0; i < 3; i++) await db.exec(sql);

let failed = 0;
let passed = 0;
function check(ok, label) {
  console.log(`${ok ? "PASS" : "FAIL"}  ${label}`);
  if (ok) passed++; else failed++;
}

const ME = "00000000-0000-0000-0000-000000000001";
const T = (n) => `20000000-0000-0000-0000-00000000000${n}`;
await db.query(`INSERT INTO public.test_me VALUES ($1)`, [ME]);
const soon = new Date(Date.now() + 86_400_000).toISOString();
const add = (id, status, stage) => db.query(
  `INSERT INTO public.helpr_tasks (id, status, helpr_id, pickup_slot_start, stuck_stage) VALUES ($1, $2, $3, $4, $5)`,
  [id, status, ME, soon, stage]);
await add(T(1), "picked_up", null);          // on its way: a drop-off
await add(T(2), "picked_up", "returning");   // going back to the seller
await add(T(3), "picked_up", "retrying");    // the one retry at the door
await add(T(4), "picked_up", "waiting_fix");
await add(T(5), "picked_up", "returned");
await add(T(6), "picked_up", "awaiting_choice");
await add(T(7), "picked_up", "collecting");
const route = (await db.query(`SELECT public.helpr_my_route(NULL, NULL) AS r`)).rows[0].r;
const of = (id) => route.stops.filter((s) => s.task_id === id);

check(of(T(1)).length === 1 && of(T(1))[0].kind === "dropoff" && of(T(1))[0].address === "99 Buyer Ave", "(control) a delivery on its way: one drop-off at the buyer");
check(of(T(3)).length === 1 && of(T(3))[0].kind === "dropoff", "retrying: the retry keeps its drop-off at the buyer's door");
const back = of(T(2));
check(back.length === 1 && back[0].kind === "return", `returning: one stop, kind 'return' (${back.map((s) => s.kind).join()})`);
check(back[0]?.address === "12 Seller St" && back[0]?.area === "Mid City", `returning: at the seller's address, never the buyer's (${back[0]?.address})`);
check(Number(back[0]?.lat) === 30.45 && Number(back[0]?.lng) === -91.18, "returning: pinned at the seller's point");
check(back[0]?.place === "seller" && back[0]?.address_shows_at === null, "returning: place 'seller', nothing waits to show");
for (const [n, stage] of [[4, "waiting_fix"], [5, "returned"], [6, "awaiting_choice"], [7, "collecting"]]) {
  check(of(T(n)).length === 0, `${stage}: no stop (nowhere to drive)`);
}
check(route.stops.every((s) => s.task_id !== T(2) || s.address !== "99 Buyer Ave"), "no stop of a return sends the Helpr to the buyer");
const acl = (await db.query(`SELECT proacl::text AS a FROM pg_proc WHERE proname = 'helpr_my_route'`)).rows[0].a ?? "";
check(!/(^|[{,])anon=/.test(acl) && !/(^|[{,])=X/.test(acl) && /authenticated=X/.test(acl), `members only, not anon or public (${acl})`);

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
