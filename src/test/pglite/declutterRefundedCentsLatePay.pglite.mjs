#!/usr/bin/env node
/**
 * PGlite proof for <ts>_declutter_refunded_cents_late_pay (fix queue 1203 Q4-10 DEC-137): declutter_my_refunded_cents
 * also returns the refund on the caller's own EXPIRED order that never got a payment intent (a payment recorded after
 * the hold closed or after the seller called it off), so the ended Buying line stops saying "Nothing was charged."
 *
 *   node src/test/pglite/declutterRefundedCentsLatePay.pglite.mjs                     # ALL PASS (migration 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/declutterRefundedCentsLatePay.pglite.mjs  # RED (previous body)
 *
 * World: the columns the function reads, cut down. Stubbed, and said so: auth.uid() from a setting, require_feature
 * a no-op.
 */
import os from "node:os";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG_DIR = fileURLToPath(new URL("../../../supabase/migrations/", import.meta.url));
const THIS = readdirSync(MIG_DIR).find((f) => f.endsWith("_declutter_refunded_cents_late_pay.sql"));
if (!THIS) throw new Error("migration not found");
const PREV = readFileSync(MIG_DIR + "20261102033426_declutter_my_refunded_cents.sql", "utf8");
const p0 = PREV.indexOf("CREATE OR REPLACE FUNCTION public.declutter_my_refunded_cents(");
const prevBody = PREV.slice(p0, PREV.indexOf("$fn$;", PREV.indexOf("AS $fn$", p0) + 7) + 5);

const db = new PGlite();
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log("PASS", m); } else { fail++; console.log("FAIL", m); } };
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('t.uid', true), '')::uuid $$;
CREATE FUNCTION public.require_feature(k text) RETURNS void LANGUAGE sql AS $$ SELECT $$;
CREATE TABLE public.declutter_orders (id uuid PRIMARY KEY, buyer_id uuid, status text NOT NULL, stripe_payment_intent_id text);
CREATE TABLE public.declutter_refunds (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid, stripe_payment_intent_id text,
  refund_cents integer, status text, stripe_refund_ref text);
CREATE TABLE public.declutter_hand_refunds (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), stripe_payment_intent_id text,
  stripe_refund_id text, amount_cents integer, failed_at timestamptz);
CREATE TABLE public.declutter_delivery_refunds (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid,
  stripe_payment_intent_id text, refund_cents integer, status text);
`);
await db.exec(prevBody);
const migration = readFileSync(MIG_DIR + THIS, "utf8");
if (process.env.NEW_MIGRATION !== "skip") for (let i = 0; i < 3; i++) await db.exec(migration);

const B = "00000000-0000-0000-0000-0000000000b1", X = "00000000-0000-0000-0000-0000000000c1";
const LATE = "10000000-0000-0000-0000-000000000001", CALLED = "10000000-0000-0000-0000-000000000002";
const UNPAID = "10000000-0000-0000-0000-000000000003", PAID = "10000000-0000-0000-0000-000000000004";
const OTHER = "10000000-0000-0000-0000-000000000005", FAILED = "10000000-0000-0000-0000-000000000006";
await db.exec(`
INSERT INTO public.declutter_orders VALUES
  ('${LATE}','${B}','expired',NULL), ('${CALLED}','${B}','expired',NULL), ('${UNPAID}','${B}','expired',NULL),
  ('${PAID}','${B}','refunded','pi_paid'), ('${OTHER}','${X}','expired',NULL), ('${FAILED}','${B}','expired',NULL);
INSERT INTO public.declutter_refunds (order_id, stripe_payment_intent_id, refund_cents, status) VALUES
  ('${LATE}','pi_late',4270,'pending'), ('${CALLED}','pi_called',3500,'succeeded'),
  ('${PAID}','pi_paid',2000,'succeeded'), ('${OTHER}','pi_other',999,'succeeded'), ('${FAILED}','pi_failed',1200,'failed');
`);
await db.exec(`SELECT set_config('t.uid', '${B}', false)`);
const rows = (await db.query(`SELECT order_id, refunded_cents FROM public.declutter_my_refunded_cents(ARRAY['${LATE}','${CALLED}','${UNPAID}','${PAID}','${OTHER}','${FAILED}']::uuid[])`)).rows;
const got = (o) => rows.filter((r) => r.order_id === o).map((r) => r.refunded_cents);
ok(got(LATE).length === 1 && got(LATE)[0] === 4270, "DEC-137: a late payment on a closed order (refund pending) reads 4270");
ok(got(CALLED).length === 1 && got(CALLED)[0] === 3500, "DEC-137: the seller called it off after the payment: 3500");
ok(got(UNPAID).length === 0, "an expired order nobody paid has no row (still 'Nothing was charged')");
ok(got(PAID).length === 1 && got(PAID)[0] === 2000, "the paid-then-refunded order reads as before, once");
ok(got(OTHER).length === 0, "another buyer's order is never returned");
ok(got(FAILED).length === 0, "a failed refund is not called money coming back");
const acl = (await db.query("SELECT proacl::text AS a FROM pg_proc WHERE proname = 'declutter_my_refunded_cents'")).rows[0].a;
ok(!/anon=/.test(acl) && !/(^|[{,])=X/.test(acl) && /authenticated=X/.test(acl), `grants: authenticated + service_role only (${acl})`);
console.log(`\n${pass} PASS, ${fail} FAIL`);
process.exit(fail ? 1 : 0);
