#!/usr/bin/env node
/**
 * PGlite proof for 20261207102228_shops_paused_order_reads.sql (SHO-004 review, fix queue 12-03 Q1-04): with Shops
 * switched off, the buyer and the shop of an open order (held, accepted, handed_over) still read the order's work
 * address (shops_order_service_address) and Helpr task (shops_order_helpr_task), so the order can be finished.
 *   - Shops off: the buyer and the shop get the address / the task id on an open order;
 *   - Shops off: a stranger, a closed order (completed) and no sign-in still get feature_disabled;
 *   - Shops on: unchanged (stranger order_not_found; the shop sees no address on a held order);
 *   - neither PUBLIC nor anon may call either function.
 *
 *   node src/test/pglite/shopsPausedOrderReads.pglite.mjs                     # ALL OK (applied 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/shopsPausedOrderReads.pglite.mjs  # RED (the old definitions)
 */
import { readFileSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const url = (p) => new URL(`../../../supabase/migrations/${p}`, import.meta.url).pathname;
const read = (p) => readFileSync(url(p), "utf8");
// The previous newest definitions (applied first, as on prod), then the new migration.
const OLD_ADDRESS = read("20261106164313_shops_service_at_buyer.sql").match(/CREATE OR REPLACE FUNCTION public\.shops_order_service_address[\s\S]*?\$fn\$;\s*REVOKE[^;]*;\s*GRANT[^;]*;/)[0];
const OLD_TASK = read("20261107164311_shops_order_helpr_task.sql");
const NEW = read("20261207102228_shops_paused_order_reads.sql");

const id = (n) => `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`;
const [BUYER, SHOP, STRANGER] = [1, 11, 31].map(id);
const [O_ACC, O_HELD, O_HANDED, O_DONE, O_HELPR, O_HELPR_DONE] = [91, 92, 93, 94, 95, 96].map(id);
const TASK = id(81);

const SCHEMA = `
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN CREATE ROLE service_role; END IF;
END $$;
CREATE SCHEMA IF NOT EXISTS auth;
GRANT USAGE ON SCHEMA auth, public TO anon, authenticated, service_role;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
GRANT EXECUTE ON FUNCTION auth.uid() TO anon, authenticated, service_role;
-- As 20261012031120: feature_enabled_for / require_feature (feature_disabled 42501 when off for the caller).
CREATE TABLE public.switch_off (k text);
CREATE FUNCTION public.feature_enabled_for(p_key text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$
  SELECT (SELECT auth.uid()) IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.switch_off WHERE k = p_key) $$;
CREATE FUNCTION public.require_feature(p_key text) RETURNS void LANGUAGE plpgsql STABLE SECURITY DEFINER AS $$
BEGIN
  IF NOT public.feature_enabled_for(p_key) THEN RAISE EXCEPTION 'feature_disabled' USING ERRCODE = '42501'; END IF;
END $$;
CREATE FUNCTION public.is_caller_banned() RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT false $$;
GRANT EXECUTE ON FUNCTION public.feature_enabled_for(text), public.require_feature(text), public.is_caller_banned() TO authenticated;
CREATE TABLE public.shop_orders (id uuid PRIMARY KEY, buyer_id uuid, seller_id uuid, status text NOT NULL,
  fulfillment text NOT NULL DEFAULT 'pickup');
CREATE TABLE public.shop_order_service_addresses (order_id uuid PRIMARY KEY, line1 text, city text, state text, postal_code text);
CREATE TABLE public.helpr_tasks (id uuid PRIMARY KEY, source_kind text NOT NULL, source_id uuid NOT NULL, status text NOT NULL);
REVOKE ALL ON TABLE public.shop_orders, public.shop_order_service_addresses, public.helpr_tasks FROM PUBLIC, anon, authenticated;
`;

const db = new PGlite();
await db.exec("SET check_function_bodies = off;");
await db.exec(SCHEMA);
await db.exec(OLD_ADDRESS);
await db.exec(OLD_TASK);
if (process.env.NEW_MIGRATION !== "skip") for (let i = 0; i < 3; i++) await db.exec(NEW);

await db.exec(`
INSERT INTO public.shop_orders (id, buyer_id, seller_id, status, fulfillment) VALUES
  ('${O_ACC}', '${BUYER}', '${SHOP}', 'accepted', 'pickup'),
  ('${O_HELD}', '${BUYER}', '${SHOP}', 'held', 'pickup'),
  ('${O_HANDED}', '${BUYER}', '${SHOP}', 'handed_over', 'pickup'),
  ('${O_DONE}', '${BUYER}', '${SHOP}', 'completed', 'pickup'),
  ('${O_HELPR}', '${BUYER}', '${SHOP}', 'accepted', 'helpr_delivers'),
  ('${O_HELPR_DONE}', '${BUYER}', '${SHOP}', 'completed', 'helpr_delivers');
INSERT INTO public.shop_order_service_addresses VALUES
  ('${O_ACC}', '1 Oak St', 'Lafayette', 'LA', '70501'), ('${O_HELD}', '2 Oak St', 'Lafayette', 'LA', '70501'),
  ('${O_HANDED}', '3 Oak St', 'Lafayette', 'LA', '70501'), ('${O_DONE}', '4 Oak St', 'Lafayette', 'LA', '70501');
INSERT INTO public.helpr_tasks VALUES ('${TASK}', 'shop_delivery', '${O_HELPR}', 'booked'), ('${id(82)}', 'shop_delivery', '${O_HELPR_DONE}', 'confirmed');
`);

let pass = 0;
let fail = 0;
const ok = (cond, label) => {
  if (cond) pass++;
  else fail++;
  console.log(`${cond ? "PASS" : "FAIL"}  ${label}`);
};
async function as(uid, sql, role = "authenticated") {
  try {
    if (uid) await db.exec(`SET request.jwt.claim.sub = '${uid}';`);
    await db.exec(`SET ROLE ${role};`);
    return (await db.query(sql)).rows;
  } catch (e) {
    return { error: String(e.message ?? e), code: e.code };
  } finally {
    await db.exec(`RESET ROLE; RESET request.jwt.claim.sub;`);
  }
}
const refused = (r, re) => !Array.isArray(r) && re.test(r.error);
const val = (r) => (Array.isArray(r) ? r[0]?.v ?? null : `ERR ${r.error}`);
const addr = (o) => `SELECT public.shops_order_service_address('${o}') AS v`;
const task = (o) => `SELECT public.shops_order_helpr_task('${o}') AS v`;

// Shops switched OFF.
await db.exec(`INSERT INTO public.switch_off VALUES ('shops');`);
ok(val(await as(SHOP, addr(O_ACC)))?.line1 === "1 Oak St", "off: the shop reads the work address of its accepted order");
ok(val(await as(SHOP, addr(O_HANDED)))?.line1 === "3 Oak St", "off: the shop reads the work address of a handed_over order");
ok(val(await as(BUYER, addr(O_HELD)))?.line1 === "2 Oak St", "off: the buyer reads the address of a held order");
ok(val(await as(SHOP, addr(O_HELD))) === null, "off: the shop still sees no address before it said yes (held)");
ok(refused(await as(STRANGER, addr(O_ACC)), /feature_disabled/), "off: a stranger is still refused (feature_disabled)");
ok(refused(await as(SHOP, addr(O_DONE)), /feature_disabled/), "off: a closed (completed) order is still refused");
ok(refused(await as(null, addr(O_ACC)), /feature_disabled/), "off: no sign-in is refused (feature_disabled)");
ok(val(await as(SHOP, task(O_HELPR))) === TASK, "off: the shop gets the Helpr task of its accepted order");
ok(val(await as(BUYER, task(O_HELPR))) === TASK, "off: the buyer gets the Helpr task of the order");
ok(refused(await as(STRANGER, task(O_HELPR)), /feature_disabled/), "off: a stranger is still refused the task (feature_disabled)");
ok(refused(await as(SHOP, task(O_HELPR_DONE)), /feature_disabled/), "off: a closed Helpr order is still refused");
ok(refused(await as(null, task(O_HELPR)), /not_authenticated/), "off: no sign-in is refused the task");

// Shops switched ON: unchanged.
await db.exec(`DELETE FROM public.switch_off;`);
ok(val(await as(BUYER, addr(O_DONE)))?.line1 === "4 Oak St", "on: the buyer reads a completed order's address as before");
ok(refused(await as(STRANGER, addr(O_ACC)), /order_not_found/), "on: a stranger gets order_not_found");
ok(refused(await as(STRANGER, task(O_HELPR)), /order_not_found/), "on: a stranger gets order_not_found for the task");
ok(val(await as(SHOP, task(O_HELPR_DONE))) === id(82), "on: the shop gets a completed order's task as before");
ok(val(await as(SHOP, task(O_ACC))) === null, "on: a pickup order has no Helpr task");

// Grants.
const acl = (await db.query(`SELECT proname, proacl::text AS a FROM pg_proc WHERE proname IN ('shops_order_service_address','shops_order_helpr_task')`)).rows;
ok(acl.length === 2 && acl.every((r) => !/(^|[{,])=X/.test(r.a) && !/anon=/.test(r.a)), "neither PUBLIC nor anon may call either function");

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) {
  console.log("RED");
  process.exit(1);
}
console.log("ALL OK");
