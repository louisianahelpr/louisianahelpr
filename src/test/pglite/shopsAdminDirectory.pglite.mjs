#!/usr/bin/env node
/**
 * PGlite proof for fix queue 1203, packet Q2-05, SHO-444:
 *   20261207121604_shops_admin_directory.sql
 *     shops_admin_directory(p_search, p_hidden_only): admin only, read only. Finds shops by name, owner's name or an
 *     order id prefix; lists hidden shops with the reason, date and who hid them; gives each shop's active strikes and
 *     open order ids; and returns the last 50 orders (or the orders matching the search). Test rows never show.
 *
 *   node src/test/pglite/shopsAdminDirectory.pglite.mjs                     # ALL PASS (the migration applied 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/shopsAdminDirectory.pglite.mjs  # RED: no such function before it
 *
 * World: the columns the function reads, from shops (20261017061155 + hidden_* + closed_at 20261207103734),
 * shop_orders (20261018164442), shop_order_lines and profiles. Stubbed, and said so: has_role reads a user_roles
 * table; shop_active_strike_count counts a strikes table's rows (its real body is 20261018164444's).
 *
 * pglite is not a dependency (CLAUDE.md): loaded from ~/.lh-pglite (PGLITE_DIR).
 */
import os from "node:os";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG_DIR = fileURLToPath(new URL("../../../supabase/migrations/", import.meta.url));
const MIG = readdirSync(MIG_DIR).find((x) => x.endsWith("_shops_admin_directory.sql"));
if (!MIG) throw new Error("_shops_admin_directory.sql not found");

let failures = 0;
const check = (ok, name) => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}`); if (!ok) failures++; };
const U = (n) => `11111111-0000-0000-0000-0000000000${String(n).padStart(2, "0")}`;
const S = (n) => `22222222-0000-0000-0000-0000000000${String(n).padStart(2, "0")}`;
const O = (n) => `33333333-0000-0000-0000-000000000${String(n).padStart(3, "0")}`;
const ADMIN = U(1), OWNER = U(2), BUYER = U(3), TEST_MEMBER = U(4), OWNER2 = U(5), PLAIN = U(6);

const db = await PGlite.create();
await db.exec(`
  CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
  CREATE SCHEMA auth;
  CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS
    $f$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $f$;
  CREATE TABLE public.user_roles (user_id uuid, role text);
  CREATE FUNCTION public.has_role(p uuid, r text) RETURNS boolean LANGUAGE sql STABLE AS
    $f$ SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = p AND role = r) $f$;
  CREATE TABLE public.strikes (user_id uuid);
  CREATE FUNCTION public.shop_active_strike_count(p_user_id uuid) RETURNS integer LANGUAGE sql STABLE AS
    $f$ SELECT count(*)::integer FROM public.strikes WHERE user_id = p_user_id $f$;
  CREATE TABLE public.profiles (user_id uuid PRIMARY KEY, full_name text, is_seed boolean NOT NULL DEFAULT false);
  CREATE TABLE public.shops (id uuid PRIMARY KEY, owner_id uuid, name text, created_at timestamptz NOT NULL DEFAULT now(),
    paused boolean NOT NULL DEFAULT false, closed_at timestamptz, hidden_at timestamptz, hidden_by uuid, hidden_reason text,
    is_seed boolean NOT NULL DEFAULT false);
  CREATE TABLE public.shop_orders (id uuid PRIMARY KEY, shop_id uuid, buyer_id uuid, seller_id uuid, status text,
    close_reason text, captured_at timestamptz, total_cents integer, ready_date date, fulfillment text,
    is_digital boolean NOT NULL DEFAULT false, created_at timestamptz NOT NULL DEFAULT now(), is_seed boolean NOT NULL DEFAULT false);
  CREATE TABLE public.shop_order_lines (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid, title text, quantity integer);

  INSERT INTO public.user_roles VALUES ('${ADMIN}', 'admin');
  INSERT INTO public.profiles VALUES ('${ADMIN}', 'Ada Admin', false), ('${OWNER}', 'Olive Owner', false),
    ('${BUYER}', 'Tom Hebert', false), ('${TEST_MEMBER}', 'Test Person', true), ('${OWNER2}', 'Paul Prejean', false),
    ('${PLAIN}', 'Plain Member', false);
  INSERT INTO public.strikes VALUES ('${OWNER}'), ('${OWNER}');
  INSERT INTO public.shops (id, owner_id, name, created_at, hidden_at, hidden_by, hidden_reason, paused, is_seed) VALUES
    ('${S(1)}', '${OWNER}', 'Bayou Bakes', now() - interval '3 days', NULL, NULL, NULL, false, false),
    ('${S(2)}', '${OWNER2}', '100% Pralines', now() - interval '2 days', now() - interval '1 day', '${ADMIN}', 'Sold things it cannot sell', false, false),
    ('${S(3)}', '${OWNER2}', 'Test Kitchen', now() - interval '1 day', NULL, NULL, NULL, false, true),
    ('${S(4)}', '${TEST_MEMBER}', 'Seed Owner Shop', now(), NULL, NULL, NULL, false, false),
    ('${S(5)}', '${PLAIN}', 'Paused Pies', now() - interval '4 days', NULL, NULL, NULL, true, false);
`);
// 55 real orders at Bayou Bakes (newest = O(55)), one seed order, one with a test buyer, and statuses for open ids.
let rows = [];
for (let i = 1; i <= 55; i++) {
  const status = i === 55 ? "held" : i === 54 ? "accepted" : i === 53 ? "handed_over" : "declined";
  rows.push(`('${O(i)}', '${S(1)}', '${BUYER}', '${OWNER}', '${status}', 2000 + ${i}, now() - interval '${100 - i} minutes')`);
}
await db.exec(`INSERT INTO public.shop_orders (id, shop_id, buyer_id, seller_id, status, total_cents, created_at) VALUES ${rows.join(", ")};
  INSERT INTO public.shop_orders (id, shop_id, buyer_id, seller_id, status, total_cents, created_at, is_seed) VALUES
    ('${O(900)}', '${S(1)}', '${BUYER}', '${OWNER}', 'held', 100, now(), true),
    ('${O(901)}', '${S(1)}', '${TEST_MEMBER}', '${OWNER}', 'held', 100, now(), false);
  INSERT INTO public.shop_order_lines (order_id, title, quantity) VALUES ('${O(55)}', 'Pralines', 2), ('${O(55)}', 'King cake', 1);`);

if (process.env.NEW_MIGRATION !== "skip") {
  const sql = readFileSync(MIG_DIR + MIG, "utf8");
  for (let i = 0; i < 3; i++) await db.exec(sql);
}

async function as(uid, search, hiddenOnly) {
  await db.exec(`SELECT set_config('request.jwt.claim.sub', '${uid ?? ""}', false)`);
  try {
    const r = await db.query("SELECT public.shops_admin_directory($1, $2) AS d", [search, hiddenOnly]);
    return { d: r.rows[0].d };
  } catch (e) {
    return { err: String(e.message ?? e) };
  }
}

// 1. Admin only.
check(/admin_only/.test((await as(BUYER, null, false)).err ?? ""), "an ordinary member is refused (admin_only)");
check(/admin_only/.test((await as(null, null, false)).err ?? ""), "no signed-in user is refused (admin_only)");
try {
  const g = await db.query(`SELECT has_function_privilege('anon', 'public.shops_admin_directory(text, boolean)', 'EXECUTE') AS a,
                                   has_function_privilege('authenticated', 'public.shops_admin_directory(text, boolean)', 'EXECUTE') AS u`);
  check(g.rows[0].a === false && g.rows[0].u === true, "anon cannot run it; authenticated can (the admin check is inside)");
} catch (e) {
  check(false, `grants readable (${e.message})`);
}

// 2. Recent orders: the last 50 real orders, newest first, no test rows.
const all = await as(ADMIN, null, false);
const orders = all.d?.orders ?? [];
check(orders.length === 50, `no search: exactly 50 orders (got ${orders.length})`);
check(orders[0]?.order_id === O(55) && orders[49]?.order_id === O(6), "newest first: O55 first, O6 last");
check(!orders.some((o) => o.order_id === O(900) || o.order_id === O(901)), "a seed order and a test buyer's order are left out");
check(orders[0]?.buyer_name === "Tom Hebert" && orders[0]?.shop_name === "Bayou Bakes" && orders[0]?.lines?.length === 2,
  "each order carries the buyer's name, the shop's name and its lines");

// 3. Shops with no search: newest real shops; test shops and test owners' shops left out; state and strikes.
const shops = all.d?.shops ?? [];
const ids = shops.map((s) => s.shop_id);
check(!ids.includes(S(3)) && !ids.includes(S(4)), "a seed shop and a test member's shop are left out");
check(ids.join() === [S(2), S(1), S(5)].join(), "the rest, newest first");
const bayou = shops.find((s) => s.shop_id === S(1));
check(bayou?.status === "open" && bayou?.active_strikes === 2 && bayou?.owner_name === "Olive Owner", "Bayou Bakes: open, 2 active strikes, owner named");
check(JSON.stringify(bayou?.open_order_ids) === JSON.stringify([O(54), O(55)]), "open orders are the held and accepted ones (real only), full ids");
check(shops.find((s) => s.shop_id === S(5))?.status === "paused", "a paused shop reads paused");

// 4. Hidden only.
const hidden = (await as(ADMIN, null, true)).d?.shops ?? [];
check(hidden.length === 1 && hidden[0].shop_id === S(2) && hidden[0].status === "hidden"
  && hidden[0].hidden_reason === "Sold things it cannot sell" && hidden[0].hidden_by_name === "Ada Admin" && !!hidden[0].hidden_at,
  "Hidden shops only: the one hidden shop, with why, when and who");

// 5. Search by shop name, owner's name, buyer's name and order id prefix.
const byName = (await as(ADMIN, "bayou", false)).d;
check(byName?.shops?.length === 1 && byName.shops[0].shop_id === S(1) && byName.orders.length === 50, "shop name (any case) finds the shop and its orders");
const byOwner = (await as(ADMIN, "Prejean", false)).d;
check(byOwner?.shops?.length === 1 && byOwner.shops[0].shop_id === S(2), "owner's name finds their shop (not the test one)");
const byBuyer = (await as(ADMIN, "hebert", false)).d;
check(byBuyer?.shops?.length === 0 && byBuyer.orders.length === 50, "buyer's name finds orders, never a shop");
const byId = (await as(ADMIN, O(42).slice(0, 36).toUpperCase(), false)).d;
check(byId?.orders?.length === 1 && byId.orders[0].order_id === O(42) && byId.shops.length === 1 && byId.shops[0].shop_id === S(1),
  "a pasted order id (any case) finds that one order and its shop");
const byPrefix = (await as(ADMIN, "33333333-0000-0000-0000-00000000005", false)).d;
check(byPrefix?.orders?.length === 6, `an id's start finds the orders it begins (O50-O55; got ${byPrefix?.orders?.length})`);
const noIdForWords = (await as(ADMIN, "deadbeef", false)).d;
check(noIdForWords?.orders?.length === 0 && noIdForWords.shops.length === 0, "a hex word that is no order's start finds nothing");

// 6. LIKE wildcards are plain text.
const pct = (await as(ADMIN, "%", false)).d;
check(pct?.shops?.length === 1 && pct.shops[0].shop_id === S(2), "'%' matches only a name with a % in it, never every shop");
const und = (await as(ADMIN, "_", false)).d;
check(und?.shops?.length === 0 && und.orders.length === 0, "'_' matches only a real underscore");

// 7. Read only.
const def = (await db.query(`SELECT prosrc, provolatile FROM pg_proc WHERE proname = 'shops_admin_directory'`)).rows[0];
check(def?.provolatile === "s" && !/\b(INSERT|UPDATE|DELETE)\b/.test(def?.prosrc ?? "INSERT"), "STABLE, with no INSERT/UPDATE/DELETE");

console.log(failures ? `\n${failures} FAILED` : "\nALL PASS");
process.exit(failures ? 1 : 0);
