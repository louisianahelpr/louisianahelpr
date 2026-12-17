#!/usr/bin/env node
/**
 * PGlite proof for 20261216191900_shops_pickup_address_change_tells_buyers.sql (Shops audit 12-03, SHO-075).
 *
 *   node src/test/pglite/shopsPickupAddressChangeTellsBuyers.pglite.mjs                     # ALL PASS (migration 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/shopsPickupAddressChangeTellsBuyers.pglite.mjs  # RED
 *   MIGRATION_PATH=<planted copy> node ...                                                  # RED on a planted defect
 *
 * World: shop_orders / shop_order_lines / shop_pickup_addresses cut to the columns read; shop_local_today stubbed to
 * Dec 15; declutter_notify records (user, title, message, link). Orders cover every branch of the reveal rule
 * (shops_order_pickup_address, 20261203154334).
 */
import { readFileSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const THIS = process.env.MIGRATION_PATH ?? `${DIR}20261216191900_shops_pickup_address_change_tells_buyers.sql`;
const skip = process.env.NEW_MIGRATION === "skip";

let failures = 0;
const check = (ok, name, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${!ok && detail ? `  (${detail})` : ""}`);
  if (!ok) failures++;
};
const U = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const OWNER = U(1), SHOP = U(2), OTHER_SHOP = U(3);
const B = { ok: U(11), held: U(12), old: U(13), digital: U(14), shopDel: U(15), helpr: U(16), fellBack: U(17), atBuyer: U(18), other: U(19), recent: U(20) };

const db = new PGlite();
await db.exec(`
  CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
  CREATE FUNCTION public.shop_local_today() RETURNS date LANGUAGE sql STABLE AS $$ SELECT DATE '2026-12-15' $$;
  CREATE TABLE public.notices (user_id uuid, title text, message text, link text);
  CREATE FUNCTION public.declutter_notify(p_user uuid, p_type text, p_title text, p_message text, p_link text, p_other uuid DEFAULT NULL)
    RETURNS void LANGUAGE sql AS $$ INSERT INTO public.notices VALUES (p_user, p_title, p_message, p_link) $$;
  CREATE TABLE public.shop_orders (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), shop_id uuid, buyer_id uuid, seller_id uuid, status text,
    ready_date date, is_digital boolean NOT NULL DEFAULT false, fulfillment text NOT NULL DEFAULT 'pickup', helpr_unfilled_at timestamptz);
  CREATE TABLE public.shop_order_lines (order_id uuid, at_buyer boolean NOT NULL DEFAULT false);
  CREATE TABLE public.shop_pickup_addresses (shop_id uuid PRIMARY KEY, owner_id uuid, line1 text, line2 text, city text, postal_code text,
    lat double precision);
  INSERT INTO public.shop_pickup_addresses VALUES ('${SHOP}', '${OWNER}', '12 Oak St', NULL, 'Lafayette', '70501', NULL),
    ('${OTHER_SHOP}', '${OWNER}', '1 Elm St', NULL, 'Lafayette', '70501', NULL);
  INSERT INTO public.shop_orders (shop_id, buyer_id, seller_id, status, ready_date, is_digital, fulfillment, helpr_unfilled_at) VALUES
    ('${SHOP}', '${B.ok}', '${OWNER}', 'accepted', DATE '2026-12-17', false, 'pickup', NULL),
    ('${SHOP}', '${B.held}', '${OWNER}', 'held', DATE '2026-12-17', false, 'pickup', NULL),
    ('${SHOP}', '${B.old}', '${OWNER}', 'accepted', DATE '2026-12-01', false, 'pickup', NULL),
    ('${SHOP}', '${B.recent}', '${OWNER}', 'accepted', DATE '2026-12-08', false, 'pickup', NULL),
    ('${SHOP}', '${B.digital}', '${OWNER}', 'accepted', DATE '2026-12-17', true, 'pickup', NULL),
    ('${SHOP}', '${B.shopDel}', '${OWNER}', 'accepted', DATE '2026-12-17', false, 'shop_delivers', NULL),
    ('${SHOP}', '${B.helpr}', '${OWNER}', 'accepted', DATE '2026-12-17', false, 'helpr_delivers', NULL),
    ('${SHOP}', '${B.fellBack}', '${OWNER}', 'accepted', DATE '2026-12-17', false, 'helpr_delivers', now()),
    ('${SHOP}', '${B.atBuyer}', '${OWNER}', 'accepted', DATE '2026-12-17', false, 'pickup', NULL),
    ('${OTHER_SHOP}', '${B.other}', '${OWNER}', 'accepted', DATE '2026-12-17', false, 'pickup', NULL);
  INSERT INTO public.shop_order_lines SELECT id, buyer_id = '${B.atBuyer}' FROM public.shop_orders;
`);
if (!skip) {
  const mig = readFileSync(THIS, "utf8");
  for (let k = 1; k <= 3; k++) await db.exec(mig);
}
const told = async () => (await db.query(`SELECT user_id, title, message, link FROM public.notices ORDER BY user_id`)).rows;

try {
  // 1. A change that is not the address (the map point) tells nobody.
  await db.query(`UPDATE public.shop_pickup_addresses SET lat = 30.2 WHERE shop_id = $1`, [SHOP]);
  check((await told()).length === 0, "a map-point update tells nobody");
  // 2. Saving the same address again tells nobody.
  await db.query(`UPDATE public.shop_pickup_addresses SET line1 = '12 Oak St' WHERE shop_id = $1`, [SHOP]);
  check((await told()).length === 0, "saving the same address again tells nobody");
  // 3. A new street: exactly the buyers who can read the address.
  await db.query(`UPDATE public.shop_pickup_addresses SET line1 = '40 Pine St' WHERE shop_id = $1`, [SHOP]);
  const rows = await told();
  const who = rows.map((r) => r.user_id).sort();
  check(JSON.stringify(who) === JSON.stringify([B.ok, B.fellBack, B.recent].sort()),
    "an accepted pickup, a Helpr delivery that fell back to pickup, and an order within 7 days after its date are told; held, older, download, delivery, at-buyer and other-shop orders are not",
    JSON.stringify(who));
  const okRow = rows.find((r) => r.user_id === B.ok);
  check(okRow?.title === "Pickup address changed" && okRow?.link === "/shops/orders"
    && okRow?.message === "The shop changed its pickup address for your order for December 17. Open the order to see the new address before you go.",
    "the notice names the order's day and links to the orders, never the address", JSON.stringify(okRow));
  check(!rows.some((r) => /Pine|Oak/.test(r.message)), "no notice carries the address");
  // 4. A ZIP change alone tells them again (one notice each).
  await db.query(`UPDATE public.shop_pickup_addresses SET postal_code = '70503' WHERE shop_id = $1`, [SHOP]);
  check((await told()).length === 6, "a ZIP change tells the same three buyers again", String((await told()).length));
  const g = (await db.query(`SELECT has_function_privilege('authenticated', 'public.shop_pickup_address_changed_tell_buyers()', 'EXECUTE') AS a`)).rows[0];
  check(skip || g.a === false, "members cannot run the trigger function", JSON.stringify(g));
} catch (e) {
  check(false, "the proof ran", e.message);
}
console.log(failures === 0 ? "ALL PASS" : `${failures} failed`);
process.exit(failures === 0 ? 0 : 1);
