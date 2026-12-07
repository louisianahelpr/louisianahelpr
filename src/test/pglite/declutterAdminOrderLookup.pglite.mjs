#!/usr/bin/env node
/**
 * PGlite proof for 20261207103238_declutter_admin_order_lookup.sql (fix queue 12-03 Q1-05, DEC-570): the admin's
 * Declutter order lookup.
 *
 *   node src/test/pglite/declutterAdminOrderLookup.pglite.mjs                     # ALL PASS (applied 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/declutterAdminOrderLookup.pglite.mjs  # RED: no such function
 *
 * declutter_admin_orders finds an order by the buyer's or seller's name or email, an item title, or the start of the
 * order id; returns its items, both people, the paid total, the refunds (total, newest status and date), the payout
 * (status, amount, sent date, transfer id) and the newest problem; leaves out unpaid checkouts, test orders and test
 * accounts unless asked; returns nothing for a 1-character search; treats % and _ as plain characters; admins only.
 */
import { readFileSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const url = (p) => new URL(`../../../supabase/migrations/${p}`, import.meta.url).pathname;
const NEW = readFileSync(process.env.MIGRATION_PATH ?? url("20261207103238_declutter_admin_order_lookup.sql"), "utf8");
const skip = process.env.NEW_MIGRATION === "skip";
if (skip) console.log("NEW_MIGRATION=skip: the function does not exist (expect FAILs)");
let pass = 0;
let fail = 0;
const ok = (cond, msg) => { if (cond) { pass++; console.log(`PASS ${msg}`); } else { fail++; console.log(`FAIL ${msg}`); } };

const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const [BUYER, SELLER, ADMIN, TESTER, OTHER] = [1, 2, 3, 4, 5].map(id);
const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth;
CREATE TABLE auth.users (id uuid PRIMARY KEY, email text);
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT NULLIF(current_setting('test.uid', true), '')::uuid $$;
CREATE TYPE public.app_role AS ENUM ('admin', 'user');
CREATE TABLE public.profiles (user_id uuid PRIMARY KEY, full_name text);
CREATE TABLE public.user_roles (user_id uuid, role text);
CREATE FUNCTION public.has_role(p_user uuid, p_role public.app_role) RETURNS boolean LANGUAGE sql STABLE AS
  $$ SELECT EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id = p_user AND r.role = p_role::text) $$;
CREATE FUNCTION public.member_display_name(p_full text, p_fallback text DEFAULT 'A member') RETURNS text LANGUAGE sql IMMUTABLE AS
  $$ SELECT COALESCE(NULLIF(split_part(btrim(p_full), ' ', 1), ''), p_fallback) $$;
CREATE TABLE public.test_list (user_id uuid PRIMARY KEY);
CREATE FUNCTION public.is_test_subject(p uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT EXISTS (SELECT 1 FROM public.test_list t WHERE t.user_id = p) $$;
CREATE TABLE public.declutter_orders (id uuid PRIMARY KEY, buyer_id uuid, seller_id uuid, status text NOT NULL, handover text NOT NULL DEFAULT 'porch',
  total_cents integer NOT NULL DEFAULT 2695, is_seed boolean NOT NULL DEFAULT false, created_at timestamptz NOT NULL DEFAULT clock_timestamp(), paid_at timestamptz DEFAULT now());
CREATE TABLE public.declutter_items (id uuid PRIMARY KEY, title text);
CREATE TABLE public.declutter_cart_items (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), item_id uuid, order_id uuid, created_at timestamptz NOT NULL DEFAULT clock_timestamp());
CREATE TABLE public.declutter_refunds (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid, refund_cents integer NOT NULL, status text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(), executed_at timestamptz);
CREATE TABLE public.declutter_payouts (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid UNIQUE, status text NOT NULL, amount_cents integer NOT NULL,
  stripe_transfer_id text, executed_at timestamptz);
CREATE TABLE public.declutter_problems (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid, status text, decision text, created_at timestamptz NOT NULL DEFAULT clock_timestamp());
CREATE FUNCTION public.declutter_order_items_named(p_order_id uuid) RETURNS text LANGUAGE sql STABLE AS $fn$
  SELECT CASE count(*) WHEN 0 THEN 'your item' WHEN 1 THEN format('"%s"', (array_agg(i.title ORDER BY c.created_at, c.id))[1])
         ELSE format('"%s" and %s more items', (array_agg(i.title ORDER BY c.created_at, c.id))[1], count(*) - 1) END
    FROM public.declutter_cart_items c JOIN public.declutter_items i ON i.id = c.item_id WHERE c.order_id = p_order_id;
$fn$;
INSERT INTO auth.users VALUES ('${BUYER}', 'annie.b@example.com'), ('${SELLER}', 'marie.t@example.com'), ('${TESTER}', 'tester@example.com'), ('${OTHER}', 'zed@example.com');
INSERT INTO public.profiles VALUES ('${BUYER}', 'Annie Boudreaux'), ('${SELLER}', 'Marie Thibodeaux'), ('${TESTER}', 'Test Person'), ('${OTHER}', 'Zed 100%_off');
INSERT INTO public.user_roles VALUES ('${ADMIN}', 'admin'), ('${BUYER}', 'user');
INSERT INTO public.test_list VALUES ('${TESTER}');
`);
if (!skip) {
  for (let i = 0; i < 3; i++) {
    try { await db.exec(NEW); ok(true, `the migration applies (run ${i + 1} of 3)`); } catch (e) { ok(false, `the migration applies (run ${i + 1}): ${e.message}`); }
  }
}
const q = async (sql, params) => { try { return (await db.query(sql, params)).rows; } catch (e) { return { error: e.message }; } };
const find = async (query, { uid = ADMIN, test = false } = {}) => {
  await db.query(`SELECT set_config('test.uid', $1, false)`, [uid]);
  return q(`SELECT * FROM public.declutter_admin_orders($1, $2)`, [query, test]);
};
let n = 100;
async function order({ buyer = BUYER, seller = SELLER, status = "paid", title = "Oak rocking chair", seed = false } = {}) {
  const oid = id(++n);
  const iid = id(++n);
  await q(`INSERT INTO public.declutter_orders (id, buyer_id, seller_id, status, is_seed) VALUES ($1, $2, $3, $4, $5)`, [oid, buyer, seller, status, seed]);
  await q(`INSERT INTO public.declutter_items VALUES ($1, $2)`, [iid, title]);
  await q(`INSERT INTO public.declutter_cart_items (item_id, order_id) VALUES ($1, $2)`, [iid, oid]);
  return oid;
}
const ids = (r) => (Array.isArray(r) ? r.map((x) => x.order_id) : []);

const chair = await order();
// Explicit created_at: two rows in one INSERT can share a clock_timestamp() tick, and the tie then falls to the random id.
await q(`INSERT INTO public.declutter_refunds (order_id, refund_cents, status, created_at, executed_at) VALUES ($1, 1000, 'succeeded', '2026-12-05T09:00:00Z', '2026-12-05T10:00:00Z'), ($1, 500, 'pending', '2026-12-06T09:00:00Z', NULL)`, [chair]);
await q(`INSERT INTO public.declutter_problems (order_id, status, decision) VALUES ($1, 'decided', 'refund_part')`, [chair]);
const lamp = await order({ status: "handed_over", title: "Brass lamp" });
await q(`INSERT INTO public.declutter_payouts (order_id, status, amount_cents, stripe_transfer_id, executed_at) VALUES ($1, 'succeeded', 2500, 'tr_123', '2026-12-06T09:00:00Z')`, [lamp]);
const unpaid = await order({ status: "awaiting_payment", title: "Unpaid rug" });
const tester = await order({ buyer: TESTER, title: "Test sofa" });
const seeded = await order({ title: "Seed bench", seed: true });
const zed = await order({ buyer: OTHER, title: "Mirror" });

let r = await find("annie");
ok(ids(r).includes(chair) && ids(r).includes(lamp) && !ids(r).includes(unpaid), `DEC-570 a buyer's name finds their paid orders, never an unpaid checkout (${JSON.stringify(r?.error ?? ids(r).length)})`);
r = await find("marie.t@example");
ok(ids(r).includes(chair) && ids(r).includes(lamp), "DEC-570 a seller's email finds their orders");
r = await find("brass");
ok(ids(r).length === 1 && ids(r)[0] === lamp, "DEC-570 an item title finds its order");
r = await find(chair.slice(0, 8));
ok(ids(r).includes(chair), "DEC-570 the first 8 characters of the order id find it");
r = await find("Oak");
const row = Array.isArray(r) ? r.find((x) => x.order_id === chair) : null;
ok(row && row.items === '"Oak rocking chair"' && row.buyer_name === "Annie" && row.seller_name === "Marie" && row.buyer_id === BUYER && row.seller_id === SELLER
   && row.total_cents === 2695 && row.refunded_cents === 1500 && row.refund_status === "pending" && row.problem_status === "decided" && row.problem_decision === "refund_part",
   `DEC-570 a row carries the items, both people, the paid total, the refunds and the problem (${JSON.stringify(row)})`);
r = await find("brass lamp");
const l = Array.isArray(r) ? r[0] : null;
ok(l && l.payout_status === "succeeded" && l.payout_cents === 2500 && l.payout_transfer_id === "tr_123" && l.payout_sent_at && l.refunded_cents === null,
   `DEC-570 a row carries the payout's status, amount, sent date and Stripe transfer (${JSON.stringify(l)})`);
r = await find("sofa");
ok(Array.isArray(r) && r.length === 0, "DEC-570 a test account's order is left out by default");
r = await find("sofa", { test: true });
ok(ids(r).includes(tester), "DEC-570 a test account's order shows when asked");
r = await find("bench");
ok(Array.isArray(r) && r.length === 0, "DEC-570 a seed order is left out by default");
r = await find("a");
ok(Array.isArray(r) && r.length === 0, "DEC-570 a 1-character search returns nothing");
r = await find("%");
ok(Array.isArray(r) && r.length === 0, "DEC-570 a lone % is not a wildcard");
r = await find("0%_o");
ok(ids(r).length === 1 && ids(r)[0] === zed, "DEC-570 % and _ match only themselves");
r = await find("annie", { uid: BUYER });
ok(/not_admin/.test(r?.error ?? ""), `DEC-570 a member cannot search orders (${r?.error})`);
const acl = await q(`SELECT proacl::text AS acl FROM pg_proc WHERE proname = 'declutter_admin_orders'`);
ok(acl.length === 1 && !/(^|[{,])anon=/.test(acl[0].acl) && !/(^|[{,])=X/.test(acl[0].acl), `DEC-570 not callable by anon or PUBLIC (${acl[0]?.acl})`);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
