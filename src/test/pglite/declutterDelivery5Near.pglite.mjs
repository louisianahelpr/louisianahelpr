#!/usr/bin/env node
/**
 * PGlite proof for 20261211164915_declutter_helpr_delivery_5_flat_near (owner 2026-12-11: Declutter Helpr delivery is $5
 * for small and medium items within 5 road miles, per checkout; everything else as before; Shops unchanged). The old
 * price (20261101175628), the real road miles and the real Shops quote are loaded first, then the migration 3 times.
 * declutter_delivery_compute is RUN here, on the columns it reads.
 *
 *   node src/test/pglite/declutterDelivery5Near.pglite.mjs                    # all PASS
 *   NEW_MIGRATION=skip node src/test/pglite/declutterDelivery5Near.pglite.mjs # RED: the old price near by
 *   MIGRATION_PATH=<planted copy> node ...                                    # a mutant: must go RED
 */
import os from "node:os";
import { readFileSync } from "node:fs";

const url = (f) => new URL(`../../../supabase/migrations/${f}`, import.meta.url);
const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const skip = process.env.NEW_MIGRATION === "skip";
const OLD = readFileSync(url("20261101175628_declutter_delivery_price_6_plus_150.sql"), "utf8");
const NEW = readFileSync(process.env.MIGRATION_PATH ?? url("20261211164915_declutter_helpr_delivery_5_flat_near.sql"), "utf8");
const SHOPS = readFileSync(url("20261106194913_shops_helpr_delivery.sql"), "utf8");
function cutFn(file, name) {
  const s = readFileSync(url(file), "utf8");
  const at = s.lastIndexOf(`CREATE OR REPLACE FUNCTION public.${name}(`);
  if (at < 0) throw new Error(`${name} not in ${file}`);
  const tag = /AS\s+(\$[a-zA-Z_]*\$)/.exec(s.slice(at));
  const bodyStart = at + tag.index + tag[0].length;
  return `${s.slice(at, s.indexOf(tag[1], bodyStart) + tag[1].length)};`;
}
// Shops' own stored rule, word for word.
const SHOP_CHECK = /ADD CONSTRAINT shop_orders_fulfillment\s+(CHECK \([\s\S]*?ARRAY\['small'\]\)\)\));/.exec(SHOPS)?.[1]
  ?? (() => { throw new Error("shop_orders_fulfillment not found"); })();

const [BUYER, SELLER, SHOP] = [1, 2, 9].map((n) => `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`);
const PICK = [30.45, -91.15];

const db = new PGlite();
await db.exec(`
  CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
  CREATE TABLE public.declutter_route_miles (o_lat numeric, o_lng numeric, d_lat numeric, d_lng numeric, miles integer,
    routed_at timestamptz DEFAULT now(), PRIMARY KEY (o_lat, o_lng, d_lat, d_lng));
  CREATE TABLE public.declutter_route_health (id boolean PRIMARY KEY DEFAULT true, miss_until timestamptz);
  CREATE TABLE public.declutter_orders (id serial PRIMARY KEY, handover text NOT NULL, delivery_cents integer NOT NULL DEFAULT 0, note text,
    CONSTRAINT declutter_orders_delivery CHECK (delivery_cents >= 0 AND (handover <> 'delivery' OR delivery_cents >= 1000)));
  CREATE TABLE public.declutter_order_deliveries (order_id integer PRIMARY KEY, delivery_cents integer NOT NULL CHECK (delivery_cents >= 1000));
  CREATE TABLE public.declutter_delivery_dropoffs (buyer_id uuid, seller_id uuid, address text, area_label text, lat numeric, lng numeric, geocoded_at timestamptz);
  CREATE TABLE public.declutter_porch_places (id uuid PRIMARY KEY, seller_id uuid, address text, lat numeric, lng numeric);
  CREATE TABLE public.declutter_porch_place_choices (buyer_id uuid, seller_id uuid, place_id uuid);
  CREATE TABLE public.declutter_cart_items (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), item_id integer, buyer_id uuid, seller_id uuid, status text, checkout_by timestamptz);
  CREATE TABLE public.declutter_items (id integer PRIMARY KEY, delivery_size text);
  CREATE TABLE public.declutter_item_private (item_id integer PRIMARY KEY, pickup_address text, pickup_lat numeric, pickup_lng numeric);
  CREATE TABLE public.shops (id uuid PRIMARY KEY, helpr_delivery boolean);
  CREATE TABLE public.shop_pickup_addresses (shop_id uuid PRIMARY KEY, lat numeric, lng numeric);
  ${cutFn("20261017055505_declutter_helpr_delivery.sql", "helpr_task_distance_m")}
  ${cutFn("20261104105545_declutter_road_miles_routed.sql", "declutter_road_miles")}
  ${cutFn("20261017055505_declutter_helpr_delivery.sql", "helpr_task_fee_cents")}
`);
await db.exec(OLD);
await db.exec(`
  ${cutFn("20261106223244_shops_helpr_delivery_quote.sql", "shop_helpr_delivery_quote")}
  CREATE TABLE public.shop_orders (id serial PRIMARY KEY, fulfillment text, delivery_miles numeric, delivery_cents integer, note text,
    CONSTRAINT shop_orders_fulfillment ${SHOP_CHECK});
  INSERT INTO public.shops VALUES ('${SHOP}', true);
  INSERT INTO public.shop_pickup_addresses VALUES ('${SHOP}', ${PICK});
  -- Orders placed before the change: a 1 mile and a 5 mile one on each side.
  INSERT INTO public.shop_orders (fulfillment, delivery_miles, delivery_cents) VALUES ('helpr_delivers', 1, 750), ('helpr_delivers', 5, 1350);
  INSERT INTO public.declutter_orders (handover, delivery_cents) VALUES ('delivery', 750), ('delivery', 1350), ('porch', 0);
  INSERT INTO public.declutter_order_deliveries VALUES (1, 750), (2, 1350);
`);
const rows = async (q, p) => (await db.query(q, p)).rows;
const val = async (q, p) => Object.values((await rows(q, p))[0])[0];
// One drop-off per road mileage: the routed row under the exact key prices it (a point ~0.8 mi or more per mile away).
const dropFor = (miles) => [30.45 + miles * 0.0115, -91.15];
for (const m of [1, 5, 6]) {
  const [lat, lng] = dropFor(m);
  await db.query("INSERT INTO public.declutter_route_miles (o_lat, o_lng, d_lat, d_lng, miles) VALUES ($1,$2,$3,$4,$5)", [...PICK, lat, lng, m]);
}
const shopQuote = async (m) => val("SELECT (public.shop_helpr_delivery_quote($1,$2,$3)->>'delivery_cents')::int", [SHOP, ...dropFor(m)]);
const shopBefore = [await shopQuote(1), await shopQuote(5), await shopQuote(6)];
if (!skip) for (let i = 0; i < 3; i++) await db.exec(NEW);

let fails = 0;
const ok = (cond, what) => { console.log(`${cond ? "PASS" : "FAIL"}  ${what}`); if (!cond) fails++; };
const is = (got, want, what) => ok(JSON.stringify(got) === JSON.stringify(want), `${what} (${JSON.stringify(got)})`);
const tryRun = async (q) => { try { await db.exec(q); return true; } catch { return false; } };

// What declutter_delivery_compute answers a buyer (declutter_delivery_quote and declutter_start_checkout read this row).
async function quote(miles, sizes) {
  await db.exec("TRUNCATE public.declutter_cart_items, public.declutter_items, public.declutter_item_private, public.declutter_delivery_dropoffs");
  const [lat, lng] = dropFor(miles);
  await db.query("INSERT INTO public.declutter_delivery_dropoffs VALUES ($1,$2,'1 Drop Rd','Baton Rouge',$3,$4, now())", [BUYER, SELLER, lat, lng]);
  for (const [i, s] of sizes.entries()) {
    await db.query("INSERT INTO public.declutter_items VALUES ($1,$2)", [i, s]);
    await db.query("INSERT INTO public.declutter_item_private VALUES ($1,'2 Pick Rd',$2,$3)", [i, ...PICK]);
    await db.query("INSERT INTO public.declutter_cart_items (item_id, buyer_id, seller_id, status, checkout_by) VALUES ($1,$2,$3,'in_cart', now() + interval '1 hour')", [i, BUYER, SELLER]);
  }
  const r = (await rows("SELECT * FROM public.declutter_delivery_compute($1,$2,NULL)", [BUYER, SELLER]))[0];
  return [r.road_miles, r.delivery_cents, r.base_cents, r.per_mile_cents, r.size_cents];
}
//                                           miles, price, base, miles part, size part
is(await quote(1, ["small"]), [1, 500, 500, 0, 0], "1 mile, small: $5");
is(await quote(5, ["small"]), [5, 500, 500, 0, 0], "5 miles, small: $5");
is(await quote(6, ["small"]), [6, 1500, 600, 900, 0], "6 miles, small: $15, as before");
is(await quote(5, ["small", "small", "small"]), [5, 500, 500, 0, 0], "5 miles, three small items, one door: $5 once");
is(await quote(1, ["large"]), [1, 2750, 600, 150, 2000], "1 mile, large: $27.50, as before");
is(await quote(5, ["large"]), [5, 3350, 600, 750, 2000], "5 miles, large: $33.50, as before");
is(await quote(6, ["large"]), [6, 3500, 600, 900, 2000], "6 miles, large: $35, as before");
is(await quote(1, ["xl"]), [1, 4750, 600, 150, 4000], "1 mile, extra large: $47.50, as before");
is(await quote(5, ["xl"]), [5, 5350, 600, 750, 4000], "5 miles, extra large: $53.50, as before");
is(await quote(6, ["xl"]), [6, 5500, 600, 900, 4000], "6 miles, extra large: $55, as before");
is(await quote(5, ["small", "large"]), [5, 3350, 600, 750, 2000], "5 miles, a small and a large: the large price, as before");

// Shops: the same quote before and after, and an order already placed can still be updated.
is([await shopQuote(1), await shopQuote(5), await shopQuote(6)], shopBefore, "Shops quotes are unchanged");
is(shopBefore, [750, 1350, 1500], "Shops: $7.50, $13.50 and $15 at 1, 5 and 6 miles");
ok(await tryRun("UPDATE public.shop_orders SET note = 'later step'"), "shop orders placed within 5 miles still update");
ok(await tryRun("INSERT INTO public.shop_orders (fulfillment, delivery_miles, delivery_cents) VALUES ('helpr_delivers', 5, 1350)"), "a new shop order still freezes $13.50 at 5 miles");
ok(!(await tryRun("INSERT INTO public.shop_orders (fulfillment, delivery_miles, delivery_cents) VALUES ('helpr_delivers', 5, 500)")), "and never Declutter's $5");

// Frozen orders, and the floor.
is((await rows("SELECT delivery_cents AS c FROM public.declutter_orders ORDER BY id LIMIT 3")).map((r) => r.c), [750, 1350, 0], "orders already placed keep their price");
ok(await tryRun("UPDATE public.declutter_orders SET note = 'later step'"), "and still update");
ok(await tryRun("INSERT INTO public.declutter_orders (handover, delivery_cents) VALUES ('delivery', 500)"), "an order freezes $5");
ok(!(await tryRun("INSERT INTO public.declutter_orders (handover, delivery_cents) VALUES ('delivery', 499)")), "never under it");
ok(!(await tryRun("INSERT INTO public.declutter_orders (handover, delivery_cents) VALUES ('seller_delivery', 450)")), "the seller's own delivery keeps its $5 to $150 rule");
ok(await tryRun("INSERT INTO public.declutter_order_deliveries VALUES (3, 500)"), "a delivery freezes $5");
ok(!(await tryRun("INSERT INTO public.declutter_order_deliveries VALUES (4, 499)")), "never under it");
is(await val("SELECT public.helpr_task_fee_cents(500)"), 95, "the Helpr's fee rule is the same: 5% + 70c of $5");

if (!skip) {
  is(await val("SELECT public.declutter_helpr_delivery_cents(NULL, NULL)"), 500, "no miles counts as 1, no sizes as small");
  const acl = (await val("SELECT proacl::text FROM pg_proc WHERE proname = 'declutter_helpr_delivery_cents'")) ?? "";
  ok(/service_role=X/.test(acl) && !/(^|[{,])=X/.test(acl) && !/(anon|authenticated)=X/.test(acl), `the price function is service role only (${acl})`);
  const acl2 = (await val("SELECT proacl::text FROM pg_proc WHERE proname = 'declutter_delivery_compute'")) ?? "";
  ok(/service_role=X/.test(acl2) && !/(^|[{,])=X/.test(acl2) && !/(anon|authenticated)=X/.test(acl2), "so is declutter_delivery_compute, as before");
}
console.log(fails ? `\n${fails} FAILED` : "\nALL PASS");
process.exit(fails ? 1 : 0);
