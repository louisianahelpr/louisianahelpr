#!/usr/bin/env node
/**
 * PGlite proof for 20261215120500_sho246_held_order_where.sql (Shops deep audit 12-03, SHO-246).
 *
 *   - the shop of a HELD shop-delivery order gets the drop-off town and the measured miles, never the street or ZIP;
 *   - the shop of a HELD at-home service order gets the work town (no miles);
 *   - NULL for the buyer, a stranger, an accepted order (the street shows there instead), a banned shop and a pickup;
 *   - anon cannot run it; a signed-out call raises not_authenticated;
 *   - the migration runs verbatim 3x (replay-safe).
 * Run: node src/test/pglite/sho246HeldOrderWhere.pglite.mjs  (NEW_MIGRATION=skip: expect FAILs)
 */
import os from "node:os";
import { readFileSync } from "node:fs";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG = new URL("../../../supabase/migrations/20261215120500_sho246_held_order_where.sql", import.meta.url).pathname;
const skip = process.env.NEW_MIGRATION === "skip";
if (skip) console.log("NEW_MIGRATION=skip: running WITHOUT the new migration (expect FAILs)");

let pass = 0;
let fail = 0;
const ok = (cond, label, detail = "") => {
  if (cond) pass++;
  else fail++;
  console.log(`${cond ? "PASS" : "FAIL"}  ${label}${!cond && detail ? `  (${detail})` : ""}`);
};

const SHOP = "aaaaaaaa-0000-4000-8000-000000000001";
const BUYER = "bbbbbbbb-0000-4000-8000-000000000002";
const STRANGER = "cccccccc-0000-4000-8000-000000000003";
const BANNED = "dddddddd-0000-4000-8000-000000000004";
const o = (n) => `00000000-0000-4000-8000-00000000000${n}`;
const db = new PGlite();
await db.exec(`
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN CREATE ROLE service_role; END IF;
END $$;
CREATE SCHEMA IF NOT EXISTS auth;
GRANT USAGE ON SCHEMA public, auth TO anon, authenticated;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
GRANT EXECUTE ON FUNCTION auth.uid() TO anon, authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO anon, authenticated;
CREATE FUNCTION public.is_caller_banned() RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT auth.uid() = '${BANNED}'::uuid $$;
CREATE TABLE public.shop_orders (id uuid PRIMARY KEY, buyer_id uuid, seller_id uuid, status text, fulfillment text, delivery_miles smallint);
CREATE TABLE public.shop_order_delivery_addresses (order_id uuid PRIMARY KEY, line1 text, line2 text, city text, postal_code text);
CREATE TABLE public.shop_order_service_addresses (order_id uuid PRIMARY KEY, line1 text, city text, state text, postal_code text);
REVOKE ALL ON public.shop_orders, public.shop_order_delivery_addresses, public.shop_order_service_addresses FROM PUBLIC, anon, authenticated;
INSERT INTO public.shop_orders VALUES
  ('${o(1)}', '${BUYER}', '${SHOP}', 'held', 'shop_delivers', 7),
  ('${o(2)}', '${BUYER}', '${SHOP}', 'held', 'pickup', NULL),
  ('${o(3)}', '${BUYER}', '${SHOP}', 'accepted', 'shop_delivers', 7),
  ('${o(4)}', '${BUYER}', '${SHOP}', 'held', 'pickup', NULL),
  ('${o(5)}', '${BUYER}', '${BANNED}', 'held', 'shop_delivers', 3);
INSERT INTO public.shop_order_delivery_addresses VALUES
  ('${o(1)}', '100 Main St', 'Apt 2', ' Lafayette ', '70501'),
  ('${o(3)}', '100 Main St', NULL, 'Lafayette', '70501'),
  ('${o(5)}', '9 Oak St', NULL, 'Breaux Bridge', '70517');
INSERT INTO public.shop_order_service_addresses VALUES ('${o(2)}', '5 Pine Rd', 'Scott', 'LA', '70583');
`);
if (!skip) for (let i = 0; i < 3; i++) await db.exec(readFileSync(MIG, "utf8"));
ok(true, "applied 3x without error (replay-safe)");

async function as(uid, id) {
  await db.exec(`SET ROLE authenticated; SELECT set_config('request.jwt.claim.sub', '${uid}', false);`);
  try {
    return (await db.query(`SELECT public.shops_held_order_where('${id}') AS j`)).rows[0].j;
  } catch (e) {
    return `error: ${e.message}`;
  } finally {
    await db.exec("RESET ROLE;");
  }
}

const d = await as(SHOP, o(1));
ok(JSON.stringify(d) === JSON.stringify({ city: "Lafayette", kind: "delivery", miles: 7 }), "the shop of a held delivery gets the town and the miles only", JSON.stringify(d));
const s = await as(SHOP, o(2));
ok(JSON.stringify(s) === JSON.stringify({ city: "Scott", kind: "service", miles: null }), "the shop of a held at-home service gets the work town", JSON.stringify(s));
ok((await as(BUYER, o(1))) === null, "the buyer gets NULL (they have their own address)");
ok((await as(STRANGER, o(1))) === null, "a stranger gets NULL");
ok((await as(SHOP, o(3))) === null, "an accepted order gets NULL (the street shows there)");
ok((await as(SHOP, o(4))) === null, "a pickup gets NULL");
ok((await as(BANNED, o(5))) === null, "a banned shop gets NULL");
ok(String(await as("", o(1))).includes("not_authenticated"), "a signed-out call is refused");
let anonRefused = false;
try {
  await db.exec("SET ROLE anon;");
  await db.query(`SELECT public.shops_held_order_where('${o(1)}')`);
} catch (e) {
  anonRefused = /permission denied/.test(String(e?.message));
} finally {
  await db.exec("RESET ROLE;");
}
ok(anonRefused, "anon cannot run it");

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
