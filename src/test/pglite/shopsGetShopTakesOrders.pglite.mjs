#!/usr/bin/env node
/**
 * PGlite proof for 20261203182427_shops_get_shop_takes_orders.sql (SHO-038, fix queue 12-03 Q1-08).
 *
 *   node src/test/pglite/shopsGetShopTakesOrders.pglite.mjs                    # ALL PASS (migration 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/shopsGetShopTakesOrders.pglite.mjs # RED: the definition before it
 *
 * shops_get_shop says takes_orders = false for a shop with no pickup address (the trigger
 * trg_shop_orders_need_pickup_address refuses every order then), true once it has one, and to the owner and a
 * buyer alike. Everything the definition before it returned is still there.
 *
 * Stubbed, and said so: tables cut to the columns read; auth.uid() from a setting; require_feature, shop_visible_to,
 * shop_takes_custom, shop_owner_rating and shop_badges are fixed stubs.
 */
import os from "node:os";
import { readFileSync } from "node:fs";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG_DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const THIS = process.env.MIGRATION_PATH ?? MIG_DIR + "20261203182427_shops_get_shop_takes_orders.sql";
const skip = process.env.NEW_MIGRATION === "skip";
let failures = 0;
const check = (ok, name, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${!ok && detail ? `  (${detail})` : ""}`); if (!ok) failures++; };
const U = (n) => `9b0b9b0d-0000-0000-0000-${String(n).padStart(12, "0")}`;
const BUYER = U(1), SELLER = U(2), SHOP = U(3);
function fnFrom(file, name) {
  const t = readFileSync(MIG_DIR + file, "utf8");
  const s = t.lastIndexOf(`CREATE OR REPLACE FUNCTION public.${name}(`);
  const tag = t.slice(s).match(/\nAS (\$[a-z_]*\$)/)[1];
  const open = t.indexOf(`\nAS ${tag}`, s) + 4 + tag.length;
  return t.slice(s, t.indexOf(`\n${tag}`, open) + 1 + tag.length) + ";";
}
const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $f$ SELECT nullif(current_setting('test.uid', true), '')::uuid $f$;
CREATE TABLE public.shops (id uuid PRIMARY KEY, owner_id uuid, name text, hidden_at timestamptz, paused boolean DEFAULT false,
  offers_selling boolean DEFAULT true, offers_quotes boolean DEFAULT false, about text DEFAULT '', category text DEFAULT 'bakery',
  parishes_served text[] DEFAULT '{}', area_label text DEFAULT 'Broussard', storefront boolean DEFAULT false, pin_lat numeric,
  pin_lng numeric, sos_number text, hidden_reason text, custom_orders text DEFAULT 'off', created_at timestamptz DEFAULT now());
CREATE TABLE public.shop_hours (shop_id uuid, weekday smallint, opens_local time DEFAULT '09:00', closes_local time DEFAULT '17:00');
CREATE TABLE public.shop_pickup_addresses (shop_id uuid PRIMARY KEY, owner_id uuid, line1 text);
CREATE TABLE public.shop_follows (shop_id uuid, user_id uuid);
CREATE TABLE public.shop_photos (id uuid, shop_id uuid, photo_kind text, storage_path text, position integer);
CREATE FUNCTION public.require_feature(text) RETURNS void LANGUAGE sql AS 'SELECT NULL::void';
CREATE FUNCTION public.shop_visible_to(uuid, uuid) RETURNS boolean LANGUAGE sql AS 'SELECT true';
CREATE FUNCTION public.shop_takes_custom(uuid) RETURNS boolean LANGUAGE sql AS 'SELECT false';
CREATE FUNCTION public.shop_owner_rating(uuid) RETURNS TABLE (rating numeric, review_count integer) LANGUAGE sql AS 'SELECT NULL::numeric, 0';
CREATE FUNCTION public.shop_badges(uuid) RETURNS jsonb LANGUAGE sql AS $f$ SELECT '[]'::jsonb $f$;
INSERT INTO public.shops (id, owner_id, name, pin_lat, pin_lng) VALUES ('${SHOP}', '${SELLER}', 'Bayou Bakes', 30.15, -91.96);
`);
// The definition before this migration (the newest CREATE of shops_get_shop before it).
await db.exec(fnFrom("20261203154755_shops_custom_only_and_setup.sql", "shops_get_shop"));
const before = await (async () => { await db.exec(`SELECT set_config('test.uid', '${BUYER}', false)`); return (await db.query(`SELECT public.shops_get_shop('${SHOP}') AS s`)).rows[0].s; })();
if (!skip) {
  const mig = readFileSync(THIS, "utf8");
  for (let k = 1; k <= 3; k++) await db.exec(mig);
}
const get = async (uid) => {
  await db.exec(`SELECT set_config('test.uid', '${uid}', false)`);
  try { return (await db.query(`SELECT public.shops_get_shop('${SHOP}') AS s`)).rows[0].s; } catch (e) { return { error: e.message }; }
};
try {
  const noAddr = await get(BUYER);
  check(noAddr.takes_orders === false, "SHO-038 a shop with no pickup address: takes_orders is false for a buyer", JSON.stringify(noAddr.takes_orders));
  check((await get(SELLER)).takes_orders === false, "SHO-038 the owner reads the same takes_orders = false");
  await db.exec(`INSERT INTO public.shop_pickup_addresses VALUES ('${SHOP}', '${SELLER}', '12 Home St')`);
  check((await get(BUYER)).takes_orders === true, "SHO-038 once the shop has a pickup address: takes_orders is true");
  const after = await get(BUYER);
  const missing = Object.keys(before).filter((k) => !(k in after));
  check(missing.length === 0, "every field the definition before it returned is still returned", missing.join(","));
  const acl = (await db.query(`SELECT proacl::text a FROM pg_proc WHERE proname = 'shops_get_shop'`)).rows[0].a;
  check(!/anon=/.test(acl) && /authenticated=X/.test(acl), "grants: authenticated may run it, anon may not", acl);
  // The yes/no helper is service_role only (shopsPickupAddress.test.ts check 4): no member calls it directly.
  const helper = (await db.query(`SELECT proacl::text a FROM pg_proc WHERE proname = 'shop_takes_orders'`)).rows[0]?.a ?? "";
  check(/service_role=X/.test(helper) && !/(anon|authenticated)=/.test(helper) && !/(^|[{,])=X/.test(helper), "shop_takes_orders: service_role only", helper);
} catch (e) { check(false, `threw: ${e.message}`); }
console.log(failures ? `\n${failures} FAIL` : "\nALL PASS");
process.exit(failures ? 1 : 0);
