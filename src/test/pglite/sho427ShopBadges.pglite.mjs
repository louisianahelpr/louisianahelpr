#!/usr/bin/env node
/**
 * PGlite proof for 20261221210840 (SHO-427; newest body 20261222070301): a shop's Licensed / Insured badges count only a credential that can speak
 * for what the shop sells.
 *   node src/test/pglite/sho427ShopBadges.pglite.mjs                    # ALL OK (new migration applied 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/sho427ShopBadges.pglite.mjs # red
 */
import { readFileSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const old = readFileSync(`${DIR}20261110195956_shops_paperwork_queue.sql`, "utf8");
const oldFn = old.slice(old.indexOf("CREATE OR REPLACE FUNCTION public.shop_badges"));
const db = new PGlite();
await db.exec(`
  CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
  CREATE TABLE public.profiles (user_id uuid PRIMARY KEY, idv_status text, stripe_payouts_enabled boolean);
  CREATE TABLE public.shop_orders (shop_id uuid, buyer_id uuid, status text, is_seed boolean);
  CREATE FUNCTION public.shop_active_strike_count(uuid) RETURNS integer LANGUAGE sql AS $$ SELECT 0 $$;
  CREATE TABLE public.shop_categories (slug text PRIMARY KEY, group_slug text, label text);
  CREATE TABLE public.shops (id uuid PRIMARY KEY, owner_id uuid, category text, sos_verified_at timestamptz);
  CREATE TABLE public.shop_permits (shop_id uuid, status text, expires_on date);
  CREATE TABLE public.helper_credentials (user_id uuid, credential_type text, status text, expiration_date date, trade_category text);
  INSERT INTO public.shop_categories VALUES ('bakery','food_drink','Bakery'), ('bounce_houses','events_party','Bounce houses'),
    ('electrical','trades','Electrical'), ('plumbing','trades','Plumbing'), ('hvac','trades','HVAC');
`);
await db.exec(oldFn.slice(0, oldFn.indexOf("$fn$;") + 5));
if (process.env.NEW_MIGRATION !== "skip") {
  const sql = readFileSync(process.env.MIGRATION_PATH ?? `${DIR}20261222070301_sho424_verified_shop_badge.sql`, "utf8");
  for (let i = 0; i < 3; i++) await db.exec(sql);
}
const O = "00000000-0000-4000-8000-000000000001", S = "00000000-0000-4000-8000-000000000002";
let bad = 0;
const badges = async (category, trade, expires = null) => {
  await db.exec(`TRUNCATE public.shops, public.helper_credentials, public.profiles`);
  await db.query(`INSERT INTO public.profiles VALUES ($1, 'verified')`, [O]);
  await db.query(`INSERT INTO public.shops VALUES ($1, $2, $3, now())`, [S, O, category]);
  for (const t of ["trade_license", "insurance"])
    await db.query(`INSERT INTO public.helper_credentials VALUES ($1, $2, 'verified', $3, $4)`, [O, t, expires, trade]);
  return (await db.query(`SELECT public.shop_badges($1) b`, [S])).rows[0].b;
};
const check = async (name, args, want) => {
  const b = await badges(...args);
  const good = b.licensed === want && b.insured === want && b.id_checked === true && b.registered === true && b.permit === false;
  if (!good) bad++;
  console.log(good ? "OK  " : "FAIL", name, good ? "" : JSON.stringify(b));
};
await check("a bakery gets neither from a Helpr credential", ["bakery", null], false);
await check("a bounce house shop gets neither", ["bounce_houses", null], false);
await check("an electrical shop keeps both", ["electrical", null], true);
await check("an electrician's license is not a plumber's", ["plumbing", "Electrical"], false);
await check("the named trade matches its own shop (label)", ["hvac", "HVAC"], true);
await check("an expired one shows nothing", ["electrical", null, "2020-01-01"], false);
const acl = (await db.query(`SELECT has_function_privilege('anon','public.shop_badges(uuid)','EXECUTE') a`)).rows[0].a;
if (acl) { bad++; console.log("FAIL anon can run it"); }
console.log(bad ? `${bad} FAILED` : "ALL OK");
process.exit(bad ? 1 : 0);
