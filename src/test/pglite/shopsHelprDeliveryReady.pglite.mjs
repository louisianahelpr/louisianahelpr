#!/usr/bin/env node
/**
 * PGlite proof for 20261216191530_shops_helpr_delivery_ready.sql (SHO-093 / SHO-082, Shops deep audit 12-03).
 * shops_helpr_delivery_ready(shop) is true only when helpr_delivery is on AND the pickup address has a map point, the
 * same test shop_set_order_helpr_delivery applies; false for no address, an address with no point, Helpr off, or no
 * such shop. anon cannot call it.
 *
 *   node src/test/pglite/shopsHelprDeliveryReady.pglite.mjs                    # ALL PASS (migration 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/shopsHelprDeliveryReady.pglite.mjs # RED: the function does not exist
 *   MIGRATION_PATH=<planted copy> node ...                                      # RED on a planted defect
 *
 * Stubbed, and said so: shops and shop_pickup_addresses cut to the columns read.
 */
import os from "node:os";
import { readFileSync } from "node:fs";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG_DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const THIS = process.env.MIGRATION_PATH ?? MIG_DIR + "20261216191530_shops_helpr_delivery_ready.sql";
const skip = process.env.NEW_MIGRATION === "skip";
let failures = 0;
const check = (ok, name, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${!ok && detail ? `  (${detail})` : ""}`); if (!ok) failures++; };
const S = (n) => `5a0b5a0c-0000-0000-0000-${String(n).padStart(12, "0")}`;

const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE TABLE public.shops (id uuid PRIMARY KEY, helpr_delivery boolean NOT NULL DEFAULT false);
CREATE TABLE public.shop_pickup_addresses (shop_id uuid PRIMARY KEY, lat numeric, lng numeric);
INSERT INTO public.shops VALUES ('${S(1)}', true), ('${S(2)}', true), ('${S(3)}', true), ('${S(4)}', false);
INSERT INTO public.shop_pickup_addresses VALUES ('${S(1)}', 30.2, -92.0), ('${S(2)}', NULL, NULL), ('${S(4)}', 30.2, -92.0);
`);
if (!skip) {
  const mig = readFileSync(THIS, "utf8");
  for (let k = 1; k <= 3; k++) await db.exec(mig);
}
const ready = async (id) => {
  try { return (await db.query(`SELECT public.shops_helpr_delivery_ready('${id}') AS r`)).rows[0].r; }
  catch (e) { return `error: ${e.message}`; }
};
check((await ready(S(1))) === true, "Helpr on and the address found on the map: ready");
check((await ready(S(2))) === false, "Helpr on, address saved but not found on the map: not ready", String(await ready(S(2))));
check((await ready(S(3))) === false, "Helpr on, no pickup address: not ready", String(await ready(S(3))));
check((await ready(S(4))) === false, "Helpr off: not ready", String(await ready(S(4))));
check((await ready(S(9))) === false, "no such shop: not ready", String(await ready(S(9))));
const grants = async (role) => {
  try { return (await db.query(`SELECT has_function_privilege('${role}', 'public.shops_helpr_delivery_ready(uuid)', 'EXECUTE') AS g`)).rows[0].g; }
  catch (e) { return `error: ${e.message}`; }
};
check((await grants("anon")) === false, "anon cannot call it", String(await grants("anon")));
check((await grants("authenticated")) === true, "a member can call it", String(await grants("authenticated")));
console.log(failures === 0 ? "ALL PASS" : `${failures} FAILED`);
process.exit(failures === 0 ? 0 : 1);
