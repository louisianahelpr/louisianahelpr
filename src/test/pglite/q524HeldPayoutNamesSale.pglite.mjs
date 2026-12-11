#!/usr/bin/env node
/**
 * PGlite proof for 20261211220200_q5_24_held_payouts_name_the_sale (DEC-301): admin_payouts_held_for_review returns
 * order_id and items for a held 'declutter' payout and a held 'declutter_manager' share, and neither key for other kinds.
 *
 *   node src/test/pglite/q524HeldPayoutNamesSale.pglite.mjs                       # all PASS
 *   NEW_MIGRATION=skip node src/test/pglite/q524HeldPayoutNamesSale.pglite.mjs    # RED: the previous function body
 *
 * The world is stubbed (only the tables the function reads); declutter_order_items_named is a stub returning '"Oak chair"'.
 */
import os from "node:os";
import { readFileSync } from "node:fs";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG_DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const PREV = "20261203162815_shops_gave_up_payouts_settle_by_hand.sql";
const THIS = "20261211220200_q5_24_held_payouts_name_the_sale.sql";
const fnOnly = (sql) => sql.slice(sql.indexOf("CREATE OR REPLACE FUNCTION public.admin_payouts_held_for_review()"), sql.indexOf("GRANT EXECUTE ON FUNCTION public.admin_payouts_held_for_review()"));
const sql = process.env.NEW_MIGRATION === "skip" ? readFileSync(MIG_DIR + PREV, "utf8") : readFileSync(MIG_DIR + THIS, "utf8");

const U = (n) => `eeeeeeee-0000-0000-0000-${String(n).padStart(12, "0")}`;
const ADMIN = U(1), SELLER = U(6), MGR = U(5), BUYER = U(3), ORDER = U(10);
const WORLD = `
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
CREATE TABLE public.user_roles (user_id uuid, role text);
CREATE FUNCTION public.has_role(_user_id uuid, _role text) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = _user_id AND role = _role) $$;
CREATE FUNCTION public.declutter_order_items_named(p uuid) RETURNS text LANGUAGE sql AS $$ SELECT '"Oak chair"' $$;
CREATE TABLE public.profiles (user_id uuid PRIMARY KEY, stripe_account_id text);
CREATE TABLE public.declutter_orders (id uuid PRIMARY KEY, buyer_id uuid);
CREATE TABLE public.declutter_payouts (id uuid PRIMARY KEY, order_id uuid, seller_id uuid, amount_cents integer, status text, review_reason text, review_held_at timestamptz, stripe_transfer_id text);
CREATE TABLE public.declutter_manager_payouts (id uuid PRIMARY KEY, order_id uuid, manager_id uuid, amount_cents integer, status text, review_reason text, review_held_at timestamptz, stripe_transfer_id text);
CREATE TABLE public.helpr_tasks (id uuid PRIMARY KEY, source_kind text, source_id uuid);
CREATE TABLE public.helpr_task_payouts (id uuid PRIMARY KEY, task_id uuid, helpr_id uuid, amount_cents integer, status text, attempts integer DEFAULT 0, last_error text, created_at timestamptz DEFAULT now(), review_reason text, review_held_at timestamptz, stripe_transfer_id text);
CREATE TABLE public.shop_orders (id uuid PRIMARY KEY, seller_id uuid, buyer_id uuid);
CREATE TABLE public.shop_payouts (id uuid PRIMARY KEY, order_id uuid, amount_cents integer, status text, attempts integer DEFAULT 0, last_error text, created_at timestamptz DEFAULT now(), review_reason text, review_held_at timestamptz, stripe_transfer_id text);
CREATE TABLE public.declutter_refunds (id uuid PRIMARY KEY, order_id uuid, refund_cents integer, status text, review_reason text, review_held_at timestamptz, stripe_payment_intent_id text);
CREATE TABLE public.declutter_delivery_refunds (id uuid PRIMARY KEY, order_id uuid, refund_cents integer, status text, attempts integer DEFAULT 0, last_error text, created_at timestamptz DEFAULT now(), review_reason text, review_held_at timestamptz, stripe_payment_intent_id text);
CREATE TABLE public.declutter_delivery_raises (id uuid PRIMARY KEY, order_id uuid, refund_cents integer, status text, refund_attempts integer DEFAULT 0, refund_last_error text, created_at timestamptz DEFAULT now(), stripe_payment_intent_id text);
CREATE TABLE public.shop_refunds (id uuid PRIMARY KEY, order_id uuid, refund_cents integer, status text, attempts integer DEFAULT 0, last_error text, created_at timestamptz DEFAULT now(), review_reason text, review_held_at timestamptz, stripe_payment_intent_id text);
`;
let failures = 0;
const check = (ok, name) => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}`); if (!ok) failures++; };
const db = new PGlite();
await db.exec(WORLD);
await db.exec(fnOnly(sql));
await db.exec(`INSERT INTO public.user_roles VALUES ('${ADMIN}', 'admin');
INSERT INTO public.declutter_orders VALUES ('${ORDER}', '${BUYER}');
INSERT INTO public.declutter_payouts VALUES ('${U(20)}', '${ORDER}', '${SELLER}', 4000, 'held_for_review', 'x', now(), NULL);
INSERT INTO public.declutter_manager_payouts VALUES ('${U(21)}', '${ORDER}', '${MGR}', 700, 'held_for_review', 'x', now(), NULL);
INSERT INTO public.declutter_refunds VALUES ('${U(22)}', '${ORDER}', 900, 'held_for_review', 'x', now(), 'pi_1');`);
await db.exec(`SELECT set_config('request.jwt.claim.sub', '${ADMIN}', false);`);
const rows = (await db.query(`SELECT public.admin_payouts_held_for_review() AS l`)).rows[0].l;
const by = (k) => rows.find((r) => r.kind === k);
check(by("declutter")?.order_id === ORDER && by("declutter")?.items === '"Oak chair"', `declutter row names the sale (${JSON.stringify(by("declutter"))})`);
check(by("declutter_manager")?.order_id === ORDER && by("declutter_manager")?.items === '"Oak chair"', "manager share names the sale");
const ref = by("declutter_refund");
check(ref && (ref.order_id == null) && (ref.items == null), "a refund row carries no order_id or items");
console.log(failures ? `\n${failures} FAILED` : "\nALL PASS");
process.exit(failures ? 1 : 0);
