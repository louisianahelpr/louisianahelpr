#!/usr/bin/env node
/**
 * PGlite proof for 20261221209008_shops_inform_near_line_alert.sql (SHO-521).
 *
 * Admins are told once when a shop reaches 150 sales or $4,000 in 12 months, once more when it reaches both legal
 * numbers (200 sales and $5,000), never for seed orders, test members, uncaptured holds or sales over 12 months old.
 *
 *   node src/test/pglite/shopsInformNearLine.pglite.mjs                      # ALL PASS (migration 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/shopsInformNearLine.pglite.mjs   # RED (no sweep)
 *   MIGRATION_PATH=<planted copy> node src/test/pglite/shopsInformNearLine.pglite.mjs
 *
 * Lifted: the real admin_activity_notice (20261112061000). Stubs: is_test_subject (public.test_ids), has_role,
 * member_display_name, and the columns of shops and shop_orders the sweep reads.
 */
import { readFileSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const SQL = readFileSync(process.env.MIGRATION_PATH ?? `${DIR}20261221209008_shops_inform_near_line_alert.sql`, "utf8");
const bellSql = readFileSync(`${DIR}20261112061000_admin_activity_bell.sql`, "utf8");
const at = bellSql.indexOf("CREATE OR REPLACE FUNCTION public.admin_activity_notice(");
const NOTICE = bellSql.slice(at, bellSql.indexOf("$fn$;", at) + 5);

const U = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const ADMIN = U(1), TESTER = U(3), BUYER = U(4);
const db = new PGlite();
await db.exec(`
  CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
  CREATE TABLE public.test_ids (id uuid PRIMARY KEY);
  INSERT INTO public.test_ids VALUES ('${TESTER}');
  CREATE FUNCTION public.is_test_subject(p uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT EXISTS (SELECT 1 FROM public.test_ids WHERE id = p) $$;
  CREATE TABLE public.user_roles (user_id uuid, role text);
  INSERT INTO public.user_roles VALUES ('${ADMIN}', 'admin');
  CREATE FUNCTION public.has_role(p uuid, r text) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = p AND role = r) $$;
  CREATE TABLE public.profiles (user_id uuid, full_name text);
  CREATE FUNCTION public.member_display_name(t text) RETURNS text LANGUAGE sql AS $$ SELECT t $$;
  CREATE TABLE public.notifications (user_id uuid, title text, message text, type text, link text, actor_id uuid, read boolean DEFAULT false, created_at timestamptz DEFAULT now());
  CREATE TABLE public.admin_activity_last (actor_id uuid, kind text, sent_at timestamptz, n int, PRIMARY KEY (actor_id, kind));
  CREATE TABLE public.shops (id uuid PRIMARY KEY, owner_id uuid NOT NULL, name text NOT NULL, is_seed boolean NOT NULL DEFAULT false);
  CREATE TABLE public.shop_orders (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), shop_id uuid, buyer_id uuid, items_cents integer NOT NULL,
    captured_at timestamptz, is_seed boolean NOT NULL DEFAULT false);
`);
await db.exec(NOTICE);
if (process.env.NEW_MIGRATION !== "skip") for (let i = 0; i < 3; i++) await db.exec(SQL);

let failed = 0;
const check = (ok, name, detail = "") => { if (ok) console.log(`PASS ${name}`); else { failed++; console.log(`FAIL ${name} ${detail}`); } };
const sweep = async () => { try { return (await db.query("SELECT public.shops_inform_near_line_sweep() AS n")).rows[0].n; } catch (e) { return `error: ${e.message}`; } };
const bell = async (owner) => (await db.query("SELECT title, message, link, type FROM public.notifications WHERE actor_id = $1 ORDER BY created_at", [owner])).rows;
const shop = (n, name, owner = U(100 + n), seed = false) =>
  db.query("INSERT INTO public.shops VALUES ($1, $2, $3, $4)", [U(n), owner, name, seed]).then(() => owner);
const sell = (n, count, cents, { when = "10 days", buyer = BUYER, seed = false, captured = true } = {}) =>
  db.query(`INSERT INTO public.shop_orders (shop_id, buyer_id, items_cents, captured_at, is_seed)
            SELECT $1, $2, $3, CASE WHEN $4 THEN now() - $5::interval END, $6 FROM generate_series(1, $7::int)`,
    [U(n), buyer, cents, captured, when, seed, count]);

const few = await shop(10, "Quiet Shop"); await sell(10, 149, 2684); // 149 sales, $3,999.16
const many = await shop(11, "Many Small Sales"); await sell(11, 150, 100);
const rich = await shop(12, "Few Big Sales"); await sell(12, 2, 200000);
const old = await shop(13, "Old Sales"); await sell(13, 160, 5000, { when: "13 months" });
const holds = await shop(14, "Holds Only"); await sell(14, 160, 5000, { captured: false });
const seedOrders = await shop(15, "Seed Orders"); await sell(15, 160, 5000, { seed: true });
const seedShop = await shop(16, "Seed Shop", U(116), true); await sell(16, 160, 5000);
await shop(17, "Tester Shop", TESTER); await sell(17, 160, 5000);
const testBuyers = await shop(18, "Test Buyers"); await sell(18, 160, 5000, { buyer: TESTER });
const legal = await shop(19, "Over Already"); await sell(19, 200, 2500);
const manyNotRich = await shop(20, "Two Hundred Small"); await sell(20, 200, 2499);
const goneBuyers = await shop(21, "Deleted Buyers"); await sell(21, 150, 100, { buyer: null });

const first = await sweep();
check(first === 5, "the first run tells about exactly the five shops at a line", String(first));
let b = await bell(many);
check(b.length === 1 && b[0].title === "Shop is near the federal seller line"
  && b[0].message === "Many Small Sales has 150 sales and $150.00 in the last 12 months. At 200 sales and $5,000 the law gives us 10 days to check its bank, tax ID and contact details."
  && b[0].link === "/admin?view=shops" && b[0].type === "admin_activity", "150 sales rings, with the numbers", JSON.stringify(b));
b = await bell(rich);
check(b.length === 1 && b[0].message.includes("2 sales and $4,000.00"), "$4,000 rings on its own", JSON.stringify(b));
b = await bell(legal);
check(b.length === 1 && b[0].title === "Shop is over the federal seller line", "200 sales and $5,000 rings as over, once", JSON.stringify(b));
b = await bell(manyNotRich);
check(b.length === 1 && b[0].title === "Shop is near the federal seller line", "200 sales under $5,000 is near, not over", JSON.stringify(b));
check((await bell(goneBuyers)).length === 1, "sales to buyers whose accounts are gone still count");
for (const [who, name] of [[few, "149 sales and under $4,000"], [old, "sales over 12 months old"], [holds, "holds never captured"],
  [seedOrders, "seed orders"], [seedShop, "a seed shop"], [TESTER, "a test member's shop"], [testBuyers, "sales to test members"]])
  check(first === 5 && (await bell(who)).length === 0, `${name} never ring`);

const second = await sweep();
check(second === 0, "the next day says nothing new", String(second));
await sell(11, 50, 10000); // Many Small Sales: 200 sales, $5,150
const third = await sweep();
b = await bell(many);
check(third === 1 && b.length === 2 && b.some((x) => x.title === "Shop is over the federal seller line"), "passing the legal line rings a second time", JSON.stringify([third, b]));
check((await sweep()) === 0, "and only once");
if (first === 5) await db.query("UPDATE public.shop_inform_alerts SET alerted_at = now() - interval '13 months' WHERE shop_id = $1", [U(12)]);
if (first === 5) await db.query("UPDATE public.admin_activity_last SET sent_at = now() - interval '13 months'");
check((await sweep()) === 1 && (await bell(rich)).length === 2, "a shop still near a year later rings again");
const priv = await db.query("SELECT has_function_privilege('authenticated', 'public.shops_inform_near_line_sweep()', 'EXECUTE') AS f, has_table_privilege('authenticated', 'public.shop_inform_alerts', 'SELECT') AS t")
  .then((r) => r.rows[0], () => ({ f: true, t: true }));
check(!priv.f && !priv.t, "members can neither run the sweep nor read the table");

console.log(failed ? `${failed} FAILED` : "ALL PASS");
process.exit(failed ? 1 : 0);
