#!/usr/bin/env node
/**
 * PGlite proof for fix queue 1203, packet Q2-07, SHO-194: 20261206212944_shops_full_days_skip_preorders_downloads.sql.
 * shops_order_terms.full_days lists exactly the days shop_day_count (the server's cap check) calls full.
 *
 *   node src/test/pglite/fixQueueQ207FullDays.pglite.mjs                     # ALL PASS (the migration 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/fixQueueQ207FullDays.pglite.mjs  # RED: 20261103073509's body
 *
 * World: shops_order_terms and shop_day_count VERBATIM. Stubbed: tables cut to the columns read; the gates say yes.
 */
import os from "node:os";
import { readFileSync } from "node:fs";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const FIX = "20261206212944_shops_full_days_skip_preorders_downloads.sql";

let failures = 0;
const check = (ok, name, got) => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok || got === undefined ? "" : ` -> ${JSON.stringify(got)}`}`);
  if (!ok) failures++;
};
function fnFrom(file, name) {
  const t = readFileSync(DIR + file, "utf8");
  const s = t.lastIndexOf(`CREATE OR REPLACE FUNCTION public.${name}(`);
  const tag = t.slice(s).match(/\nAS (\$[a-z_]*\$)/)[1];
  const open = t.indexOf(`AS ${tag}`, s) + tag.length + 3;
  return `${t.slice(s, t.indexOf(tag, open) + tag.length)};`;
}
const U = (n) => `5a0b5a0c-0000-4000-8000-${String(n).padStart(12, "0")}`;
const OWNER = U(1), SHOP = U(3);
const db = new PGlite();
await db.exec(`
  CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
  CREATE SCHEMA auth;
  CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $f$ SELECT '${U(2)}'::uuid $f$;
  CREATE TABLE public.shops (id uuid PRIMARY KEY, owner_id uuid, cancel_policy text, ready_tap_cancel text, paused boolean, daily_order_cap integer);
  CREATE TABLE public.shop_hours (shop_id uuid, weekday integer);
  CREATE TABLE public.shop_orders (seller_id uuid, ready_date date, status text, preorder_item_id uuid, is_digital boolean NOT NULL DEFAULT false);
  CREATE FUNCTION public.shop_local_today() RETURNS date LANGUAGE sql STABLE AS $f$ SELECT DATE '2026-12-06' $f$;
  CREATE FUNCTION public.require_feature(text) RETURNS void LANGUAGE sql AS $f$ SELECT $f$;
  CREATE FUNCTION public.is_caller_banned() RETURNS boolean LANGUAGE sql AS $f$ SELECT false $f$;
  CREATE FUNCTION public.shop_visible_to(uuid, uuid) RETURNS boolean LANGUAGE sql AS $f$ SELECT true $f$;
  CREATE FUNCTION public.are_users_blocked(uuid, uuid) RETURNS boolean LANGUAGE sql AS $f$ SELECT false $f$;
  INSERT INTO public.shops VALUES ('${SHOP}', '${OWNER}', 'day_before', 'off', false, 3);
  -- Dec 6: 3 downloads. Dec 20: 3 preorders. Dec 10: 3 ordinary orders. Dec 11: 2 ordinary, 1 download, 1 preorder.
  INSERT INTO public.shop_orders SELECT '${OWNER}', DATE '2026-12-06', 'accepted', NULL, true FROM generate_series(1, 3);
  INSERT INTO public.shop_orders SELECT '${OWNER}', DATE '2026-12-20', 'accepted', '${U(9)}', false FROM generate_series(1, 3);
  INSERT INTO public.shop_orders SELECT '${OWNER}', DATE '2026-12-10', 'held', NULL, false FROM generate_series(1, 3);
  INSERT INTO public.shop_orders VALUES ('${OWNER}', '2026-12-11', 'held', NULL, false), ('${OWNER}', '2026-12-11', 'accepted', NULL, false),
    ('${OWNER}', '2026-12-11', 'handed_over', NULL, true), ('${OWNER}', '2026-12-11', 'accepted', '${U(9)}', false);
`);
await db.exec(fnFrom("20261108185110_shops_digital_checkout.sql", "shop_day_count"));
await db.exec(fnFrom("20261103073509_shop_checkout_reach_not_found_is_404.sql", "shops_order_terms"));
if (process.env.NEW_MIGRATION !== "skip") {
  for (let n = 0; n < 3; n++) await db.exec(readFileSync(DIR + FIX, "utf8"));
}
const full = async () => (await db.query(`SELECT public.shops_order_terms('${SHOP}') AS t`)).rows[0].t.full_days;
const days = await full();
check(!days.includes("2026-12-06"), "SHO-194 3 downloads today and a cap of 3: today stays open", days);
check(!days.includes("2026-12-20"), "SHO-194 3 preorders ready by a day leave that day open", days);
check(days.includes("2026-12-10"), "SHO-194 3 ordinary orders still fill the day", days);
check(!days.includes("2026-12-11"), "SHO-194 2 ordinary orders with a download and a preorder leave the day open", days);
const server = (await db.query(`SELECT d::date::text AS d FROM generate_series(DATE '2026-12-06', DATE '2027-03-06', interval '1 day') d
  WHERE public.shop_day_count('${OWNER}', d::date, ARRAY['held', 'accepted', 'handed_over']) >= 3 ORDER BY d`)).rows.map((r) => r.d);
check(JSON.stringify(days) === JSON.stringify(server), "SHO-194 the calendar's full days are exactly the server's", { days, server });
await db.exec(`UPDATE public.shops SET daily_order_cap = NULL`);
check((await full()).length === 0, "SHO-194 a shop with no cap has no full days");
console.log(failures ? `\n${failures} FAILED` : "\nALL PASS");
process.exit(failures ? 1 : 0);
