#!/usr/bin/env node
/**
 * PGlite proof for 20261222070301 (SHO-424): shop_badges.verified is payouts on + 5 handed-over orders from 5 different
 * buyers + no active Shops strike, each condition on its own, and it never asks for an ID check.
 *   node src/test/pglite/sho424VerifiedShop.pglite.mjs                    # ALL OK (new migration applied 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/sho424VerifiedShop.pglite.mjs # red
 */
import { readFileSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const strikes = readFileSync(`${DIR}20261018164444_shops_own_strike_count.sql`, "utf8");
const strikeFn = strikes.slice(strikes.indexOf("CREATE OR REPLACE FUNCTION public.shop_active_strike_count"));
const db = new PGlite();
await db.exec(`
  CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
  CREATE TABLE public.profiles (user_id uuid PRIMARY KEY, idv_status text, stripe_payouts_enabled boolean);
  CREATE TABLE public.shop_categories (slug text PRIMARY KEY, group_slug text, label text);
  CREATE TABLE public.shops (id uuid PRIMARY KEY, owner_id uuid, category text, sos_verified_at timestamptz);
  CREATE TABLE public.shop_permits (shop_id uuid, status text, expires_on date);
  CREATE TABLE public.helper_credentials (user_id uuid, credential_type text, status text, expiration_date date, trade_category text);
  CREATE TABLE public.shop_orders (shop_id uuid, buyer_id uuid, status text, is_seed boolean NOT NULL DEFAULT false);
  CREATE TABLE public.shop_strikes (user_id uuid, removed_at timestamptz, expires_at timestamptz);
`);
await db.exec(strikeFn.slice(0, strikeFn.indexOf("$fn$;") + 5));
const old = readFileSync(`${DIR}20261221210840_sho427_shop_badges_match_the_shop.sql`, "utf8");
await db.exec(old);
if (process.env.NEW_MIGRATION !== "skip") {
  const sql = readFileSync(process.env.MIGRATION_PATH ?? `${DIR}20261222070301_sho424_verified_shop_badge.sql`, "utf8");
  for (let i = 0; i < 3; i++) await db.exec(sql);
}
const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const [O, S, S2] = [id(1), id(2), id(3)];
let bad = 0;
const check = async (name, want, { payouts = true, orders = 5, sameBuyer = false, status = "handed_over", shop = S, seed = false, strike = null } = {}) => {
  await db.exec(`TRUNCATE public.shops, public.profiles, public.shop_orders, public.shop_strikes`);
  await db.query(`INSERT INTO public.profiles VALUES ($1, NULL, $2)`, [O, payouts]);
  await db.query(`INSERT INTO public.shops VALUES ($1, $2, $3, NULL)`, [S, O, "bakery"]);
  for (let i = 0; i < orders; i++)
    await db.query(`INSERT INTO public.shop_orders VALUES ($1, $2, $3, $4)`, [shop, sameBuyer ? id(10) : id(10 + i), status, seed]);
  if (strike) await db.exec(`INSERT INTO public.shop_strikes VALUES (\x27${O}\x27, ${strike})`);
  const b = (await db.query(`SELECT public.shop_badges($1) b`, [S])).rows[0].b;
  const good = b.verified === want && b.id_checked === false && b.registered === false;
  if (!good) bad++;
  console.log(good ? "OK  " : "FAIL", name, good ? "" : JSON.stringify(b));
};
await check("payouts on, 5 buyers, no strike: verified with no ID check", true);
await check("payouts off", false, { payouts: false });
await check("payouts never set up", false, { payouts: null });
await check("4 buyers are not 5", false, { orders: 4 });
await check("one buyer five times is not 5", false, { sameBuyer: true });
await check("refunded orders do not count", false, { status: "refunded" });
await check("orders still being made do not count", false, { status: "accepted" });
await check("another shop\x27s orders do not count", false, { shop: S2 });
await check("test orders do not count", false, { seed: true });
await check("an active strike takes it away", false, { strike: "NULL, now() + interval \x2730 days\x27" });
await check("an expired strike does not", true, { strike: "NULL, now() - interval \x271 day\x27" });
await check("a removed strike does not", true, { strike: "now(), now() + interval \x2730 days\x27" });
for (const role of ["anon", "authenticated"]) {
  const acl = (await db.query(`SELECT has_function_privilege($1,\x27public.shop_badges(uuid)\x27,\x27EXECUTE\x27) a`, [role])).rows[0].a;
  if (acl) { bad++; console.log(`FAIL ${role} can run it`); }
}
console.log(bad ? `${bad} FAILED` : "ALL OK");
process.exit(bad ? 1 : 0);
