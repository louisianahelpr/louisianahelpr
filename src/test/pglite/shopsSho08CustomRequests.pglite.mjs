#!/usr/bin/env node
/**
 * PGlite proof for 20261215233100_shops_sho08_custom_requests.sql (Shops deep audit 12-03, lane ml-sho-08):
 *   SHO-334 the shop's request rows carry the buyer's first name (never the buyer's own rows, never when hidden);
 *   SHO-335 (a) the shop is told its price ended, (c) a price whose Stripe page is open is not ended under the buyer;
 *   SHO-326 ordering a price already ordered says quote_already_ordered.
 *
 *   node src/test/pglite/shopsSho08CustomRequests.pglite.mjs                    # ALL PASS (migration applied 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/shopsSho08CustomRequests.pglite.mjs # RED (the older bodies only)
 *   MIGRATION_PATH=<planted copy> node ...                                       # RED on a planted defect
 *
 * Stubbed, and said so: tables cut to the columns read; the gates (feature, ban, strikes, age, blocks, hidden names)
 * are stubs driven by small tables; declutter_notify records. NEW_MIGRATION=skip applies the older newest bodies of
 * the three functions (20261207112408, 20261112091830, 20261206213618) so the red is the behaviour, not a missing name.
 */
import os from "node:os";
import { readFileSync } from "node:fs";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG_DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const THIS = process.env.MIGRATION_PATH ?? MIG_DIR + "20261215233100_shops_sho08_custom_requests.sql";
const skip = process.env.NEW_MIGRATION === "skip";
let failures = 0;
const check = (ok, name, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${!ok && detail ? `  (${detail})` : ""}`); if (!ok) failures++; };

/** The newest CREATE of a function in one older migration, verbatim (any dollar tag). */
function cutFn(file, name) {
  const s = readFileSync(MIG_DIR + file, "utf8");
  const at = s.lastIndexOf(`CREATE OR REPLACE FUNCTION public.${name}(`);
  const tag = /AS\s+(\$[a-zA-Z_]*\$)/.exec(s.slice(at));
  const bodyStart = at + tag.index + tag[0].length;
  return `${s.slice(at, s.indexOf(tag[1], bodyStart) + tag[1].length)};`;
}

const U = (n) => `5c0b5a0e-0000-0000-0000-${String(n).padStart(12, "0")}`;
const BUYER = U(1), OWNER = U(2), HIDDEN = U(3), SHOP = U(10);
const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
CREATE TABLE public.shops (id uuid PRIMARY KEY, owner_id uuid, name text);
CREATE TABLE public.profiles (user_id uuid PRIMARY KEY, full_name text);
CREATE TABLE public.hidden (a uuid, b uuid);
CREATE TABLE public.shop_custom_requests (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), shop_id uuid, buyer_id uuid, description text DEFAULT 'x',
  wanted_date date, payment_plan text DEFAULT 'full_hold', status text DEFAULT 'requested', quote_cents integer, quote_note text,
  ready_from date, closed_reason text, quoted_at timestamptz, expires_at timestamptz, closed_at timestamptz, subtype text, order_id uuid,
  created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now());
CREATE TABLE public.shop_orders (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), buyer_id uuid, custom_request_id uuid, status text,
  created_at timestamptz DEFAULT now());
CREATE TABLE public.shop_item_subtypes (slug text, kind text);
CREATE TABLE public.notices (user_id uuid, title text, message text);
CREATE FUNCTION public.require_feature(k text) RETURNS void LANGUAGE sql AS $$ SELECT $$;
CREATE FUNCTION public.is_caller_banned() RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
CREATE FUNCTION public.shop_active_strike_count(u uuid) RETURNS integer LANGUAGE sql AS $$ SELECT 0 $$;
CREATE FUNCTION public.member_under_18(u uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
CREATE FUNCTION public.are_users_blocked(x uuid, y uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
CREATE FUNCTION public.declutter_names_hidden(x uuid, y uuid) RETURNS boolean LANGUAGE sql AS
  $$ SELECT EXISTS (SELECT 1 FROM public.hidden h WHERE (h.a = x AND h.b = y) OR (h.a = y AND h.b = x)) $$;
CREATE FUNCTION public.shop_local_today() RETURNS date LANGUAGE sql AS $$ SELECT (now() AT TIME ZONE 'America/Chicago')::date $$;
CREATE FUNCTION public.declutter_notify(u uuid, ty text, ti text, m text, l text, a uuid DEFAULT NULL) RETURNS void LANGUAGE sql AS
  $$ INSERT INTO public.notices VALUES (u, ti, m) $$;
INSERT INTO public.shops VALUES ('${SHOP}', '${OWNER}', 'Bayou Bakes');
INSERT INTO public.profiles VALUES ('${BUYER}', '  Ann Marie Boudreaux'), ('${HIDDEN}', 'Hidden Person'), ('${OWNER}', 'Owner Person');
INSERT INTO public.hidden VALUES ('${OWNER}', '${HIDDEN}');
`);
if (skip) {
  await db.exec(cutFn("20261207112408_shops_close_request_reason.sql", "shops_my_custom_requests"));
  await db.exec(cutFn("20261112091830_shops_custom_request_lapse.sql", "shop_custom_request_sweep"));
  await db.exec(cutFn("20261206213618_shops_custom_price_ready_from.sql", "shops_order_custom_quote"));
} else {
  const mig = readFileSync(THIS, "utf8");
  for (let k = 1; k <= 3; k++) await db.exec(mig);
}
const q = async (s) => (await db.query(s)).rows;
const as = async (uid, sql) => {
  try { await q(`SELECT set_config('request.jwt.claim.sub', '${uid}', false)`); return (await q(sql))[0]; } catch (e) { return { err: e.message }; }
};

// SHO-334.
await q(`INSERT INTO public.shop_custom_requests (shop_id, buyer_id, description) VALUES ('${SHOP}', '${BUYER}', 'cake'), ('${SHOP}', '${HIDDEN}', 'pie')`);
const shopRows = (await as(OWNER, `SELECT public.shops_my_custom_requests() AS r`)).r ?? [];
const cake = shopRows.find((x) => x.description === "cake");
const pie = shopRows.find((x) => x.description === "pie");
check(cake?.buyer_first_name === "Ann", "the shop reads the buyer's first name (SHO-334)", JSON.stringify(cake));
check(pie !== undefined && (pie.buyer_first_name ?? null) === null, "no name when names are hidden", JSON.stringify(pie));
const buyerRows = (await as(BUYER, `SELECT public.shops_my_custom_requests() AS r`)).r ?? [];
check(buyerRows.length === 1 && (buyerRows[0].buyer_first_name ?? null) === null, "the buyer's own rows carry no name", JSON.stringify(buyerRows));

// SHO-335.
const quoted = async () => (await q(`INSERT INTO public.shop_custom_requests (shop_id, buyer_id, status, quote_cents, quoted_at, expires_at)
  VALUES ('${SHOP}', '${BUYER}', 'quoted', 2500, now() - interval '8 days', now() - interval '1 day') RETURNING id`))[0].id;
const ended = await quoted();
const paying = await quoted();
await q(`INSERT INTO public.shop_orders (buyer_id, custom_request_id, status) VALUES ('${BUYER}', '${paying}', 'awaiting_hold')`);
const staleOrderReq = await quoted();
await q(`INSERT INTO public.shop_orders (buyer_id, custom_request_id, status, created_at) VALUES ('${BUYER}', '${staleOrderReq}', 'awaiting_hold', now() - interval '2 hours')`);
await q(`SELECT public.shop_custom_request_sweep()`);
const st = async (id) => (await q(`SELECT status FROM public.shop_custom_requests WHERE id = '${id}'`))[0].status;
check((await st(ended)) === "expired", "a price past 7 days ends");
check((await st(paying)) === "quoted", "a price whose Stripe page is open is not ended under the buyer (SHO-335 c)", await st(paying));
check((await st(staleOrderReq)) === "expired", "a page older than its lifetime no longer holds the price open", await st(staleOrderReq));
const shopTold = await q(`SELECT message FROM public.notices WHERE user_id = '${OWNER}' AND title = 'Custom order price ended'`);
check(shopTold.length === 2 && /without an order/.test(shopTold[0].message), "the shop is told each price ended unordered (SHO-335 a)", JSON.stringify(shopTold));

// SHO-326.
const ordered = (await q(`INSERT INTO public.shop_custom_requests (shop_id, buyer_id, status, quote_cents, quoted_at, expires_at)
  VALUES ('${SHOP}', '${BUYER}', 'accepted', 2500, now(), now() + interval '7 days') RETURNING id`))[0].id;
const again = await as(BUYER, `SELECT public.shops_order_custom_quote('${ordered}', '${SHOP}', current_date + 3, NULL) AS r`);
check(/quote_already_ordered/.test(again.err ?? ""), "ordering a price already ordered says so (SHO-326)", JSON.stringify(again));
const gone = await as(BUYER, `SELECT public.shops_order_custom_quote('${ended}', '${SHOP}', current_date + 3, NULL) AS r`);
check(/quote_not_open/.test(gone.err ?? ""), "an ended price still says quote_not_open", JSON.stringify(gone));

const acl = async (n) => (await q(`SELECT proacl::text a FROM pg_proc WHERE proname = '${n}'`))[0]?.a ?? "";
check(/authenticated=X/.test(await acl("shops_my_custom_requests")) && !/anon=/.test(await acl("shops_my_custom_requests")), "my requests: members only");
check(/service_role=X/.test(await acl("shop_custom_request_sweep")) && !/authenticated=|anon=/.test(await acl("shop_custom_request_sweep")), "sweep: service_role only");
check(/authenticated=X/.test(await acl("shops_order_custom_quote")) && !/anon=/.test(await acl("shops_order_custom_quote")), "order a price: members only");

console.log(failures ? `\n${failures} FAIL` : "\nALL PASS");
process.exit(failures ? 1 : 0);
