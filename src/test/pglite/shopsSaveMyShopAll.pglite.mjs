#!/usr/bin/env node
/**
 * PGlite proof for 20261206204014_shops_save_my_shop_in_one.sql (fix queue 12-03 Q2-06, SHO-048): "Save my shop"
 * saves the shop's fields, its hours and the custom-orders switch in ONE call, so a refusal in any part leaves
 * nothing half saved (a new shop is not opened without its hours; an edit keeps its old name with its old hours).
 *
 *   node src/test/pglite/shopsSaveMyShopAll.pglite.mjs     # ALL PASS (migration 3x)
 *   MUTANT=<name> node ...                                 # each must FAIL
 *
 * Real: shops_save_my_shop_all (this file). Stubbed, and said so: the three functions it calls keep their names,
 * signatures and SECURITY DEFINER, and do the part this proof reads (shops_save_my_shop upserts the caller's shop and
 * refuses a short name as invalid_name; shops_set_hours replaces the hours and refuses a weekday past 6 as
 * invalid_hours; shops_set_custom_orders sets the switch and refuses deposit_50 as deposit_orders_closed). Their own
 * rules are proved in shopsProfiles.pglite.mjs and the custom-orders proofs. auth.uid() reads a setting; default
 * privileges grant new functions to anon and authenticated, as Supabase does.
 */
import os from "node:os";
import { readFileSync } from "node:fs";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG_DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const THIS = "20261206204014_shops_save_my_shop_in_one.sql";

const MUTANTS = {
  // The hours refusal swallowed: the old three-transaction shape (shop saved, hours not).
  hoursApart: ["  PERFORM public.shops_set_hours(p_hours);", "  BEGIN PERFORM public.shops_set_hours(p_hours); EXCEPTION WHEN OTHERS THEN NULL; END;"],
  customApart: ["    PERFORM public.shops_set_custom_orders(p_custom_orders);", "    BEGIN PERFORM public.shops_set_custom_orders(p_custom_orders); EXCEPTION WHEN OTHERS THEN NULL; END;"],
  nullCustomSent: ["  IF p_custom_orders IS NOT NULL THEN", "  IF true THEN"],
  anonCanCall: ["FROM PUBLIC, anon;", "FROM PUBLIC;"],
};

let failures = 0;
const check = (ok, name, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${!ok && detail ? `  (${detail})` : ""}`); if (!ok) failures++; };
const OWNER = "6e0b6e0c-0000-0000-0000-000000000002";

const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $f$ SELECT nullif(current_setting('test.uid', true), '')::uuid $f$;
CREATE TABLE public.shops (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), owner_id uuid UNIQUE, name text, custom_orders text NOT NULL DEFAULT 'off');
CREATE TABLE public.shop_hours (shop_id uuid, weekday smallint CHECK (weekday BETWEEN 0 AND 6), opens_local time, closes_local time);
CREATE FUNCTION public.shops_save_my_shop(p_name text, p_about text, p_category text, p_parishes_served text[], p_area_label text,
  p_storefront boolean, p_pin_lat numeric, p_pin_lng numeric, p_offers_selling boolean, p_offers_quotes boolean, p_sos_number text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER AS $f$
DECLARE v_id uuid;
BEGIN
  IF char_length(btrim(p_name)) < 2 THEN RAISE EXCEPTION 'invalid_name' USING ERRCODE = '22023'; END IF;
  INSERT INTO public.shops AS s (owner_id, name) VALUES (auth.uid(), btrim(p_name))
  ON CONFLICT (owner_id) DO UPDATE SET name = EXCLUDED.name RETURNING id INTO v_id;
  RETURN v_id;
END $f$;
CREATE FUNCTION public.shops_set_hours(p_hours jsonb) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER AS $f$
DECLARE v_shop uuid; v_n integer;
BEGIN
  SELECT id INTO v_shop FROM public.shops WHERE owner_id = auth.uid();
  IF NOT FOUND THEN RAISE EXCEPTION 'shop_not_found' USING ERRCODE = 'P0002'; END IF;
  DELETE FROM public.shop_hours WHERE shop_id = v_shop;
  BEGIN
    INSERT INTO public.shop_hours SELECT v_shop, (e ->> 'weekday')::smallint, (e ->> 'opens')::time, (e ->> 'closes')::time FROM jsonb_array_elements(p_hours) e;
  EXCEPTION WHEN check_violation THEN RAISE EXCEPTION 'invalid_hours' USING ERRCODE = '22023';
  END;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RETURN v_n;
END $f$;
CREATE FUNCTION public.shops_set_custom_orders(p_mode text) RETURNS text LANGUAGE plpgsql SECURITY DEFINER AS $f$
BEGIN
  IF p_mode IS NULL OR p_mode NOT IN ('off', 'full_hold', 'deposit_50') THEN RAISE EXCEPTION 'invalid_custom_orders' USING ERRCODE = '22023'; END IF;
  IF p_mode = 'deposit_50' THEN RAISE EXCEPTION 'deposit_orders_closed' USING ERRCODE = '55000'; END IF;
  UPDATE public.shops SET custom_orders = p_mode WHERE owner_id = auth.uid();
  RETURN p_mode;
END $f$;
SELECT set_config('test.uid', '${OWNER}', false);
-- As on Supabase: a new function in public is granted to anon and authenticated by default, so only an explicit
-- REVOKE ... FROM anon takes anon's away.
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO anon, authenticated;
`);
let mig = readFileSync(MIG_DIR + THIS, "utf8");
const M = process.env.MUTANT ?? "";
if (M) {
  const m = MUTANTS[M];
  if (!m || mig.split(m[0]).length < 2) throw new Error(`mutant ${M} did not apply`);
  mig = mig.split(m[0]).join(m[1]);
}
for (let k = 1; k <= 3; k++) await db.exec(mig);

const q = async (s) => (await db.query(s)).rows;
const H = (wd) => JSON.stringify(wd.map((d) => ({ weekday: d, opens: "09:00", closes: "17:00" })));
const save = async (name, days, custom) => {
  try {
    const r = await q(`SELECT public.shops_save_my_shop_all('${name}', '', 'baked_goods', ARRAY['Lafayette'], 'Broussard', false,
      30.1, -92.0, true, ${custom === "full_hold"}, '', '${H(days)}'::jsonb${custom === undefined ? "" : custom === null ? ", NULL" : `, '${custom}'`}) AS id`);
    return { id: r[0].id };
  } catch (e) { return { err: e.message }; }
};
const shop = async () => (await q(`SELECT name, custom_orders FROM public.shops WHERE owner_id = '${OWNER}'`))[0] ?? null;
const days = async () => (await q(`SELECT weekday FROM public.shop_hours ORDER BY weekday`)).map((r) => r.weekday);

try {
  // A new shop whose hours are refused is not opened at all.
  const bad = await save("Mimi's Kitchen".replaceAll("'", "''"), [1, 9], "full_hold");
  check(/invalid_hours/.test(bad.err ?? "") && (await shop()) === null && (await days()).length === 0,
    "SHO-048: a new shop with refused hours is not opened (nothing half saved)", JSON.stringify([bad, await shop(), await days()]));
  // All three together.
  const ok = await save("Mimi''s Kitchen", [1, 2, 3], "full_hold");
  check(!!ok.id && (await shop())?.name === "Mimi's Kitchen" && (await shop())?.custom_orders === "full_hold" && (await days()).join() === "1,2,3",
    "SHO-048: the shop, its hours and its custom-orders switch save in one call", JSON.stringify([ok, await shop(), await days()]));
  // An edit whose hours are refused keeps the old name and the old hours.
  const bad2 = await save("New Name", [0, 7], undefined);
  check(/invalid_hours/.test(bad2.err ?? "") && (await shop())?.name === "Mimi's Kitchen" && (await days()).join() === "1,2,3",
    "SHO-048: an edit with refused hours keeps the old name with the old hours", JSON.stringify([bad2, await shop(), await days()]));
  // A refused custom-orders mode undoes the name and hours too.
  const bad3 = await save("Other Name", [5], "deposit_50");
  check(/deposit_orders_closed/.test(bad3.err ?? "") && (await shop())?.name === "Mimi's Kitchen" && (await days()).join() === "1,2,3",
    "SHO-048: a refused custom-orders choice saves nothing else either", JSON.stringify([bad3, await shop(), await days()]));
  // NULL (or left out) leaves the switch as it is.
  const keep = await save("Mimi''s Bakery", [6], null);
  check(!keep.err && (await shop())?.name === "Mimi's Bakery" && (await shop())?.custom_orders === "full_hold" && (await days()).join() === "6",
    "SHO-048: no custom-orders choice leaves the switch alone", JSON.stringify([keep, await shop()]));
  // A short name is refused before anything else moves.
  const bad4 = await save("x", [0], "off");
  check(/invalid_name/.test(bad4.err ?? "") && (await shop())?.custom_orders === "full_hold" && (await days()).join() === "6",
    "SHO-048: the shop's own refusal stops the hours and the switch too", JSON.stringify([bad4, await shop()]));
  const grants = (await q(`SELECT has_function_privilege('anon', 'public.shops_save_my_shop_all(text,text,text,text[],text,boolean,numeric,numeric,boolean,boolean,text,jsonb,text)', 'EXECUTE') AS a,
    has_function_privilege('authenticated', 'public.shops_save_my_shop_all(text,text,text,text[],text,boolean,numeric,numeric,boolean,boolean,text,jsonb,text)', 'EXECUTE') AS u`))[0];
  check(grants.a === false && grants.u === true, "authz: anon can't call it; a signed-in member can", JSON.stringify(grants));
} catch (e) {
  check(false, `threw: ${e.message}`);
}

console.log(failures ? `\n${failures} FAIL` : "\nALL PASS");
process.exit(failures ? 1 : 0);
