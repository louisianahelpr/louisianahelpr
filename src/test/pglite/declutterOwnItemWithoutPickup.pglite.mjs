#!/usr/bin/env node
/**
 * PGlite proof for 20261228060557_declutter_own_item_without_pickup_is_empty.
 *   node src/test/pglite/declutterOwnItemWithoutPickup.pglite.mjs                     # all PASS (applied 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/declutterOwnItemWithoutPickup.pglite.mjs  # RED: 20261103044329's body
 * Proves: the seller's own item with no private row answers no rows; with one, their row; someone else's item (with or
 * without a private row), an unknown item and a signed-out caller still answer item_not_found, code PT404; the switch is
 * still asked; grants by role name. pglite is not a dependency (CLAUDE.md): loaded from ~/.lh-pglite.
 */
import os from "node:os";
import { readFileSync } from "node:fs";

const { PGlite } = await import(`${process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const db = new PGlite();
const ME = "00000000-0000-4000-8000-000000000001", OTHER = "00000000-0000-4000-8000-000000000002";
const item = (n) => `10000000-0000-4000-8000-00000000000${n}`;
await db.exec(`
  CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; CREATE SCHEMA auth;
  CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('t.uid', true), '')::uuid $$;
  CREATE TABLE public.declutter_items (id uuid PRIMARY KEY, seller_id uuid NOT NULL);
  CREATE TABLE public.declutter_item_private (item_id uuid PRIMARY KEY, seller_id uuid NOT NULL, floor_price_cents integer,
    pickup_address text, pickup_lat numeric, pickup_lng numeric, auto_offers boolean);
  CREATE TABLE public.asked (key text);
  CREATE FUNCTION public.declutter_in_agreed_sale(uuid, uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT false $$;
  -- The real one raises when the switch is off for the caller; the setting stands in for it.
  CREATE FUNCTION public.require_feature(k text) RETURNS void LANGUAGE plpgsql STABLE AS $$ BEGIN
    IF current_setting('t.off', true) = k THEN RAISE EXCEPTION 'feature_disabled' USING ERRCODE = '42501'; END IF; END $$;
  INSERT INTO public.declutter_items VALUES ('${item(1)}', '${ME}'), ('${item(2)}', '${ME}'), ('${item(3)}', '${OTHER}'), ('${item(4)}', '${OTHER}');
  INSERT INTO public.declutter_item_private VALUES ('${item(1)}', '${ME}', 500, '100 Audit Way', 30.22, -92.02, true),
    ('${item(3)}', '${OTHER}', 900, 'private', 30, -92, false);`);
// The body prod ran before (20261103044329), so the skip run is red on the real old answer.
const before = readFileSync(`${MIG}20261103044329_declutter_shops_rentals_reads_not_found_is_404.sql`, "utf8");
const old = /CREATE OR REPLACE FUNCTION public\.declutter_seller_item_private[\s\S]*?\$(\w*)\$[\s\S]*?\$\1\$;/.exec(before)?.[0];
if (!old) throw new Error("the 20261103044329 body was not found");
await db.exec(old);
if (process.env.NEW_MIGRATION !== "skip") {
  const sql = readFileSync(`${MIG}20261228060557_declutter_own_item_without_pickup_is_empty.sql`, "utf8");
  for (let i = 0; i < 3; i++) await db.exec(sql);
}
let fail = 0;
const ok = (cond, label) => { if (!cond) fail++; console.log(`${cond ? "PASS" : "FAIL"}  ${label}`); };
const ask = async (uid, id) => {
  await db.query(`SELECT set_config('t.uid', $1, false)`, [uid ?? ""]);
  try { return { rows: (await db.query("SELECT * FROM public.declutter_seller_item_private($1)", [id])).rows }; }
  catch (e) { return { code: e.code, message: e.message }; }
};
const refused = (r) => r.code === "PT404" && r.message === "item_not_found";
const mine = await ask(ME, item(1));
ok(mine.rows?.length === 1 && mine.rows[0].pickup_address === "100 Audit Way" && mine.rows[0].auto_offers === true, "my item with a saved pickup: my row");
ok((await ask(ME, item(2))).rows?.length === 0, "my item with no saved pickup: no rows, no error");
ok(refused(await ask(ME, item(3))), "someone else's item: item_not_found");
ok(refused(await ask(ME, item(4))), "someone else's item with no saved pickup: the same answer");
ok(refused(await ask(ME, item(9))), "an item that does not exist: item_not_found");
ok(refused(await ask(null, item(2))), "signed out: item_not_found");
await db.query(`SELECT set_config('t.off', 'declutter', false)`);
ok((await ask(ME, item(2))).code === "42501", "the switch is still asked");
const priv = async (role) => (await db.query(`SELECT has_function_privilege($1, 'public.declutter_seller_item_private(uuid)', 'EXECUTE') v`, [role])).rows[0].v;
ok(await priv("authenticated") === true && await priv("anon") === false, "members only");
console.log(fail ? `${fail} FAILED` : "all passed");
process.exit(fail ? 1 : 0);
