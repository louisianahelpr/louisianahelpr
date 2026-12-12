#!/usr/bin/env node
/**
 * PGlite proof for 20261211210741_declutter_ship_to_any_us_state (OWN-10, 2026-12-11): a Declutter buyer may have an
 * item shipped to any of the 50 states or DC; a Shops shipment keeps the Louisiana ZIP rule; a redacted address passes.
 * The two tables are built with the ship_to CHECKs exactly as prod has them (pg_get_constraintdef, read 2026-12-11),
 * then the migration is applied 3 times (replay-safe).
 *
 *   node src/test/pglite/shipToAnyUsState.pglite.mjs                     # all PASS
 *   NEW_MIGRATION=skip node src/test/pglite/shipToAnyUsState.pglite.mjs  # RED: out-of-state rows refused
 *   MIGRATION_PATH=<planted copy> node src/test/pglite/shipToAnyUsState.pglite.mjs
 *
 * pglite is not a dependency (CLAUDE.md): loaded from ~/.lh-pglite.
 */
import os from "node:os";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const MIG = process.env.MIGRATION_PATH
  ?? fileURLToPath(new URL("../../../supabase/migrations/20261211210741_declutter_ship_to_any_us_state.sql", import.meta.url));
const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const db = new PGlite();

// The prod CHECKs before this migration, verbatim from pg_get_constraintdef (2026-12-11).
await db.exec(`
CREATE TABLE public.shipping_quotes (id serial PRIMARY KEY, ship_to jsonb NOT NULL,
  CONSTRAINT shipping_quotes_ship_to_check CHECK (((jsonb_typeof(ship_to) = 'object'::text) AND COALESCE(((ship_to ->> 'zip'::text) ~ '^(70[013-8]|71[0-4])[0-9]{2}(-[0-9]{4})?$'::text), false) AND (pg_column_size(ship_to) <= 2048))));
CREATE TABLE public.shipments (id serial PRIMARY KEY, declutter_order_id uuid, shop_order_id uuid, ship_to jsonb NOT NULL,
  CONSTRAINT shipments_ship_to_check CHECK (((jsonb_typeof(ship_to) = 'object'::text) AND (COALESCE(((ship_to ->> 'zip'::text) ~ '^(70[013-8]|71[0-4])[0-9]{2}(-[0-9]{4})?$'::text), false) OR COALESCE(((ship_to -> 'redacted'::text) = 'true'::jsonb), false)) AND (pg_column_size(ship_to) <= 2048))));
`);
if (process.env.NEW_MIGRATION !== "skip") {
  const sql = readFileSync(MIG, "utf8");
  for (let i = 0; i < 3; i++) await db.exec(sql);
}

let pass = 0;
let fail = 0;
const ok = (cond, label) => { if (cond) pass++; else fail++; console.log(`${cond ? "PASS" : "FAIL"}  ${label}`); };
const tryIns = async (sql) => { try { await db.query(sql); return true; } catch { return false; } };
const addr = (state, zip) => `'${JSON.stringify({ street1: "1 Main St", city: "X", state, zip })}'::jsonb`;
const quote = (state, zip) => tryIns(`INSERT INTO public.shipping_quotes (ship_to) VALUES (${addr(state, zip)})`);
const declShip = (state, zip) => tryIns(`INSERT INTO public.shipments (declutter_order_id, ship_to) VALUES (gen_random_uuid(), ${addr(state, zip)})`);
const shopShip = (state, zip) => tryIns(`INSERT INTO public.shipments (shop_order_id, ship_to) VALUES (gen_random_uuid(), ${addr(state, zip)})`);

ok(await quote("LA", "70112"), "quote: a Louisiana address still passes");
ok(await quote("TX", "75001"), "quote: a Texas address passes (any US state)");
ok(await quote("AK", "99501-1234"), "quote: Alaska with ZIP+4 passes");
ok(await quote("DC", "20001"), "quote: DC passes");
ok(!(await quote("PR", "00901")), "quote: Puerto Rico refused (not in the 50 states + DC)");
ok(!(await quote("AE", "09001")), "quote: military mail refused");
ok(!(await quote("TX", "7500")), "quote: a 4-digit ZIP refused");
ok(!(await quote("TX", "00000")), "quote: ZIP 00000 refused");
ok(!(await tryIns(`INSERT INTO public.shipping_quotes (ship_to) VALUES ('{"zip":"75001"}'::jsonb)`)), "quote: a missing state refused");
ok(!(await tryIns(`INSERT INTO public.shipping_quotes (ship_to) VALUES ('{"state":"TX"}'::jsonb)`)), "quote: a missing ZIP refused");

ok(await declShip("CA", "94103"), "Declutter shipment: California passes");
ok(await declShip("LA", "70801"), "Declutter shipment: Louisiana passes");
ok(!(await declShip("GU", "96910")), "Declutter shipment: Guam refused");
ok(!(await tryIns(`INSERT INTO public.shipments (declutter_order_id, ship_to) VALUES (gen_random_uuid(), '{"zip":"94103"}'::jsonb)`)), "Declutter shipment: no state refused");

ok(await shopShip("LA", "70112"), "Shops shipment: Louisiana still passes");
ok(!(await shopShip("TX", "75001")), "Shops shipment: out of state still refused (Shops not part of OWN-10)");
ok(await tryIns(`INSERT INTO public.shipments (shop_order_id, ship_to) VALUES (gen_random_uuid(), '{"zip":"75001","redacted":true}'::jsonb)`), "redacted address passes (Shops)");
ok(await tryIns(`INSERT INTO public.shipments (declutter_order_id, ship_to) VALUES (gen_random_uuid(), '{"zip":"75001","redacted":true}'::jsonb)`), "redacted address passes (Declutter)");

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
