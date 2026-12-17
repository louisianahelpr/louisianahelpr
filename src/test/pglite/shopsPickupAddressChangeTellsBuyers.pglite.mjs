#!/usr/bin/env node
/**
 * PGlite proof for 20261217013213_shops_pickup_address_change_tells_buyers.sql (SHO-075, Shops deep audit 12-03).
 * A changed pickup address tells each buyer who reads it on an order now (accepted pickup orders), and no one else;
 * a save that changes nothing tells no one; the owner's count names those buyers, and only the owner's own.
 *
 *   node src/test/pglite/shopsPickupAddressChangeTellsBuyers.pglite.mjs                    # ALL PASS (migration 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/shopsPickupAddressChangeTellsBuyers.pglite.mjs # RED: no notice, no count
 *
 * Stubbed, and said so: tables cut to the columns read; auth.uid() from a setting; shop_local_today() = current_date;
 * declutter_notify records.
 */
import os from "node:os";
import { readFileSync } from "node:fs";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG_DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const THIS = process.env.MIGRATION_PATH ?? MIG_DIR + "20261217013213_shops_pickup_address_change_tells_buyers.sql";
const skip = process.env.NEW_MIGRATION === "skip";
let failures = 0;
const check = (ok, name, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${!ok && detail ? `  (${detail})` : ""}`); if (!ok) failures++; };
const U = (n) => `5a0b5a3f-0000-0000-0000-${String(n).padStart(12, "0")}`;
const OWNER = U(1), OTHER_OWNER = U(2), B_ACC = U(3), B_HELD = U(4), B_DEL = U(5), B_HOME = U(6), B_OLD = U(7), B_FALLBACK = U(8), B_OTHER = U(9);
const SHOP = U(20), OTHER_SHOP = U(21);
const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('test.uid', true), '')::uuid $$;
CREATE FUNCTION public.shop_local_today() RETURNS date LANGUAGE sql STABLE AS $$ SELECT current_date $$;
CREATE TABLE public.shop_orders (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), buyer_id uuid, seller_id uuid, shop_id uuid, status text NOT NULL,
  ready_date date NOT NULL DEFAULT current_date + 2, is_digital boolean NOT NULL DEFAULT false, fulfillment text NOT NULL DEFAULT 'pickup',
  helpr_unfilled_at timestamptz);
CREATE TABLE public.shop_order_lines (order_id uuid, at_buyer boolean NOT NULL DEFAULT false);
CREATE TABLE public.shop_pickup_addresses (shop_id uuid PRIMARY KEY, owner_id uuid, line1 text, line2 text, city text, postal_code text);
CREATE TABLE public.notices (user_id uuid, title text, message text, link text);
CREATE FUNCTION public.declutter_notify(u uuid, ty text, ti text, m text, l text, a uuid DEFAULT NULL) RETURNS void LANGUAGE sql AS
  $f$ INSERT INTO public.notices VALUES (u, ti, m, l) $f$;
INSERT INTO public.shop_pickup_addresses VALUES ('${SHOP}', '${OWNER}', '1 Main St', NULL, 'Thibodaux', '70301'),
  ('${OTHER_SHOP}', '${OTHER_OWNER}', '9 Elm St', NULL, 'Houma', '70360');
INSERT INTO public.shop_orders (buyer_id, seller_id, shop_id, status, fulfillment, helpr_unfilled_at, ready_date) VALUES
  ('${B_ACC}', '${OWNER}', '${SHOP}', 'accepted', 'pickup', NULL, current_date + 2),
  ('${B_HELD}', '${OWNER}', '${SHOP}', 'held', 'pickup', NULL, current_date + 2),
  ('${B_DEL}', '${OWNER}', '${SHOP}', 'accepted', 'shop_delivers', NULL, current_date + 2),
  ('${B_OLD}', '${OWNER}', '${SHOP}', 'accepted', 'pickup', NULL, current_date - 10),
  ('${B_FALLBACK}', '${OWNER}', '${SHOP}', 'accepted', 'helpr_delivers', now(), current_date + 1),
  ('${B_OTHER}', '${OTHER_OWNER}', '${OTHER_SHOP}', 'accepted', 'pickup', NULL, current_date + 2);
INSERT INTO public.shop_orders (id, buyer_id, seller_id, shop_id, status) VALUES ('${U(30)}', '${B_HOME}', '${OWNER}', '${SHOP}', 'accepted');
INSERT INTO public.shop_order_lines VALUES ('${U(30)}', true);
`);
if (!skip) {
  const mig = readFileSync(THIS, "utf8");
  for (let k = 1; k <= 3; k++) {
    let err = null;
    try { await db.exec(mig); } catch (e) { err = e.message; }
    check(!err, `migration applies (run ${k})`, err ?? "");
  }
}
const q = async (s) => (await db.query(s)).rows;
const told = async () => (await q(`SELECT user_id FROM public.notices WHERE title = 'Pickup address changed' ORDER BY user_id`)).map((r) => r.user_id);
try {
  await db.exec(`UPDATE public.shop_pickup_addresses SET line1 = '1 Main St' WHERE shop_id = '${SHOP}'`);
  check((await told()).length === 0, "a save that changes nothing tells no one", JSON.stringify(await told()));
  await db.exec(`UPDATE public.shop_pickup_addresses SET line1 = '22 Canal St' WHERE shop_id = '${SHOP}'`);
  const t = await told();
  check(JSON.stringify(t) === JSON.stringify([B_ACC, B_FALLBACK].sort()),
    "SHO-075: an address change tells the accepted pickup buyers (and a Helpr order that fell back to pickup), no one else", JSON.stringify(t));
  const n = (await q(`SELECT message, link FROM public.notices WHERE user_id = '${B_ACC}'`))[0] ?? {};
  check(/changed its pickup address/.test(n.message ?? "") && n.link === "/shops/orders", "the notice says so and links to the buyer's orders", JSON.stringify(n));
  await db.exec(`SELECT set_config('test.uid', '${OWNER}', false)`);
  const c = (await q(`SELECT public.shops_my_pickup_open_order_count() AS c`))[0]?.c;
  check(c === 2, "the owner's count is those 2 buyers", String(c));
  await db.exec(`SELECT set_config('test.uid', '${B_ACC}', false)`);
  const c2 = (await q(`SELECT public.shops_my_pickup_open_order_count() AS c`))[0]?.c;
  check(c2 === 0, "a member with no shop counts 0 (never another shop's buyers)", String(c2));
  const g = (await q(`SELECT has_function_privilege('anon', 'public.shops_my_pickup_open_order_count()', 'EXECUTE') AS a,
    has_function_privilege('authenticated', 'public.shop_pickup_address_open_orders(uuid, uuid)', 'EXECUTE') AS b`))[0];
  check(g.a === false && g.b === false, "anon cannot count; members cannot call the order list helper", JSON.stringify(g));
} catch (err) { check(false, `threw: ${err.message}`); }
console.log(failures ? `\n${failures} FAIL` : "\nALL PASS");
process.exit(failures ? 1 : 0);
