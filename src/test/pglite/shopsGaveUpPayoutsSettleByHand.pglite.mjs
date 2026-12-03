#!/usr/bin/env node
/**
 * PGlite proof for 20261203162815_shops_gave_up_payouts_settle_by_hand.sql (fix queue 12-03, Q1-04: SHO-441).
 *
 * A shop payout or Shops refund that used its 12 tries ('failed', attempts >= 12) is listed in Payouts held for review
 * as gave_up, and the admin can record the hand payment: admin_payout_settle_by_hand ('shop' with a tr_ id, 'shop_refund'
 * with "other: ...") and shops_admin_settle_held_refund (a Stripe-checked re_ id). A row still being retried
 * (attempts < 12) is neither listed nor settled. The shop may read its payout's attempts.
 *
 *   node src/test/pglite/shopsGaveUpPayoutsSettleByHand.pglite.mjs                    # ALL OK (migration applied 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/shopsGaveUpPayoutsSettleByHand.pglite.mjs # RED (the shipped bodies)
 *   MIGRATION_PATH=<planted copy> node ...                                            # RED on a planted defect
 *
 * World: cut-down prod-shaped tables. The three bodies are the new file's (or, with NEW_MIGRATION=skip, cut VERBATIM
 * from their newest shipped CREATE: 20261106203016, 20261019071055). money_ref_in_use is cut verbatim from
 * 20261019070737. Stubs: has_role (ADMIN), shop_hold_order_for_hand_refund (records the call).
 */
import { readFileSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const NEW = `${DIR}20261203162815_shops_gave_up_payouts_settle_by_hand.sql`;
const SKIP = process.env.NEW_MIGRATION === "skip";

function cutFn(file, name) {
  const s = readFileSync(`${DIR}${file}`, "utf8");
  const at = s.lastIndexOf(`CREATE OR REPLACE FUNCTION public.${name}(`);
  if (at < 0) throw new Error(`${name} not in ${file}`);
  const tag = /AS\s+(\$[a-zA-Z_]*\$)/.exec(s.slice(at));
  const bodyStart = at + tag.index + tag[0].length;
  const end = s.indexOf(tag[1], bodyStart) + tag[1].length;
  return `${s.slice(at, end)};`;
}

const U = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const ADMIN = U(1), BUYER = U(2), OWNER = U(3);
const ORDER_A = U(20), ORDER_B = U(21), ORDER_C = U(22), ORDER_D = U(23);
const PAY_GAVE_UP = U(30), PAY_RETRYING = U(31);
const REF_GAVE_UP = U(40), REF_RETRYING = U(41), REF_GAVE_UP_2 = U(42);

const db = new PGlite();
await db.exec(`
  CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
  CREATE SCHEMA auth;
  CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('test.uid', true), '')::uuid $$;
  CREATE TYPE public.app_role AS ENUM ('admin', 'user');
  CREATE FUNCTION public.has_role(u uuid, r public.app_role) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT u = '${ADMIN}'::uuid $$;
  CREATE TABLE public.profiles (user_id uuid PRIMARY KEY, stripe_account_id text);
  CREATE TABLE public.admin_audit_log (admin_id uuid, action text, target_type text, target_id text, details jsonb);
  CREATE TABLE public.shop_orders (id uuid PRIMARY KEY, buyer_id uuid, seller_id uuid, payment_livemode boolean DEFAULT false);
  CREATE TABLE public.shop_payouts (id uuid PRIMARY KEY, order_id uuid NOT NULL UNIQUE, amount_cents int NOT NULL, status text NOT NULL,
    stripe_transfer_id text, attempts int NOT NULL DEFAULT 0, last_error text, review_reason text, review_held_at timestamptz,
    settled_by_hand_ref text, settled_by_hand_cents int, settled_by_hand_note text, executed_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now());
  CREATE TABLE public.shop_refunds (id uuid PRIMARY KEY, order_id uuid NOT NULL, refund_cents int NOT NULL, status text NOT NULL,
    stripe_payment_intent_id text NOT NULL, stripe_refund_id text, attempts int NOT NULL DEFAULT 0, last_error text,
    review_reason text, review_held_at timestamptz, settled_by_hand_ref text, settled_by_hand_cents int, settled_by_hand_note text,
    executed_at timestamptz, created_at timestamptz NOT NULL DEFAULT now());
  CREATE TABLE public.shop_hand_refunds (stripe_refund_id text PRIMARY KEY, stripe_payment_intent_id text NOT NULL, order_id uuid NOT NULL,
    shop_refund_id uuid, amount_cents int NOT NULL, livemode boolean, recorded_how text NOT NULL, recorded_by uuid, outcome text NOT NULL,
    note text, failed_at timestamptz);
  CREATE TABLE public.shop_hold_calls (order_id uuid, why text);
  CREATE FUNCTION public.shop_hold_order_for_hand_refund(p_order_id uuid, p_why text) RETURNS void LANGUAGE sql AS
    $$ INSERT INTO public.shop_hold_calls VALUES (p_order_id, p_why) $$;
  CREATE TABLE public.declutter_payouts (id uuid PRIMARY KEY, order_id uuid, seller_id uuid, amount_cents int, status text,
    stripe_transfer_id text, review_reason text, review_held_at timestamptz, settled_by_hand_ref text, settled_by_hand_cents int,
    settled_by_hand_note text, executed_at timestamptz);
  CREATE TABLE public.declutter_manager_payouts (LIKE public.declutter_payouts INCLUDING ALL);
  ALTER TABLE public.declutter_manager_payouts ADD COLUMN manager_id uuid;
  CREATE TABLE public.helpr_tasks (id uuid PRIMARY KEY, source_kind text, source_id uuid);
  CREATE TABLE public.helpr_task_payouts (id uuid PRIMARY KEY, task_id uuid, helpr_id uuid, amount_cents int, status text,
    stripe_transfer_id text, attempts int DEFAULT 0, last_error text, review_reason text, review_held_at timestamptz,
    settled_by_hand_ref text, settled_by_hand_cents int, settled_by_hand_note text, executed_at timestamptz, created_at timestamptz DEFAULT now());
  CREATE TABLE public.declutter_orders (id uuid PRIMARY KEY, buyer_id uuid);
  CREATE TABLE public.declutter_refunds (id uuid PRIMARY KEY, order_id uuid, refund_cents int, status text, review_reason text,
    review_held_at timestamptz, stripe_payment_intent_id text, stripe_refund_ref text, payment_livemode boolean,
    settled_by_hand_ref text, settled_by_hand_cents int, settled_by_hand_note text, executed_at timestamptz);
  CREATE TABLE public.declutter_delivery_refunds (id uuid PRIMARY KEY, order_id uuid, refund_cents int, status text, attempts int DEFAULT 0,
    last_error text, review_reason text, review_held_at timestamptz, stripe_payment_intent_id text, stripe_refund_ref text,
    settled_by_hand_ref text, settled_by_hand_cents int, settled_by_hand_note text, executed_at timestamptz, created_at timestamptz DEFAULT now());
  CREATE TABLE public.declutter_delivery_raises (id uuid PRIMARY KEY, order_id uuid, refund_cents int, status text, refund_attempts int DEFAULT 0,
    refund_last_error text, stripe_payment_intent_id text, stripe_refund_ref text, refunded_at timestamptz, updated_at timestamptz,
    created_at timestamptz DEFAULT now());
  CREATE TABLE public.declutter_hand_refunds (stripe_refund_id text PRIMARY KEY, stripe_payment_intent_id text, order_id uuid,
    refund_row_id uuid, amount_cents int, livemode boolean, hand_outcome text, failed_at timestamptz);
  CREATE TABLE public.payout_settlements (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), stripe_ref text UNIQUE, off_stripe_note text,
    row_kind text NOT NULL, row_id uuid NOT NULL, amount_cents int NOT NULL);
  CREATE TABLE public.payout_payee_waits (payout_kind text, payout_id uuid);
`);
await db.exec(cutFn("20261019070737_payout_waits_for_payee_setup.sql", "money_ref_in_use"));

if (SKIP) {
  await db.exec(cutFn("20261106203016_shops_helpr_delivery_reads.sql", "admin_payouts_held_for_review"));
  await db.exec(cutFn("20261106203016_shops_helpr_delivery_reads.sql", "admin_payout_settle_by_hand"));
  await db.exec(cutFn("20261019071055_shops_refunds_cancels_strikes.sql", "shops_admin_settle_held_refund"));
} else {
  const sql = readFileSync(process.env.MIGRATION_PATH ?? NEW, "utf8");
  for (let i = 0; i < 3; i++) await db.exec(sql);
}

await db.exec(`
  INSERT INTO public.profiles VALUES ('${OWNER}', 'acct_shop'), ('${BUYER}', NULL);
  INSERT INTO public.shop_orders (id, buyer_id, seller_id) VALUES
    ('${ORDER_A}', '${BUYER}', '${OWNER}'), ('${ORDER_B}', '${BUYER}', '${OWNER}'),
    ('${ORDER_C}', '${BUYER}', '${OWNER}'), ('${ORDER_D}', '${BUYER}', '${OWNER}');
  INSERT INTO public.shop_payouts (id, order_id, amount_cents, status, attempts, last_error) VALUES
    ('${PAY_GAVE_UP}', '${ORDER_A}', 1800, 'failed', 12, 'account_closed'),
    ('${PAY_RETRYING}', '${ORDER_B}', 900, 'failed', 11, 'rate_limited');
  INSERT INTO public.shop_refunds (id, order_id, refund_cents, status, stripe_payment_intent_id, attempts, last_error) VALUES
    ('${REF_GAVE_UP}', '${ORDER_C}', 1500, 'failed', 'pi_c', 12, 'charge_disputed'),
    ('${REF_RETRYING}', '${ORDER_B}', 700, 'failed', 'pi_b', 3, 'rate_limited'),
    ('${REF_GAVE_UP_2}', '${ORDER_D}', 1100, 'failed', 'pi_d', 12, 'card_expired');
`);

let failures = 0;
const ok = (cond, msg) => { console.log(`${cond ? "ok  " : "FAIL"} ${msg}`); if (!cond) failures++; };
async function asUser(uid, fn) {
  await db.exec(`SELECT set_config('test.uid', '${uid ?? ""}', false)`);
  try { return await fn(); } finally { await db.exec(`SELECT set_config('test.uid', '', false)`); }
}
async function refusal(p) {
  try { await p; return null; } catch (e) { return e.message; }
}

// 1. Payouts held for review lists the gave-up shop payout and refunds (gave_up), never the rows still retried.
const held = await asUser(ADMIN, async () => (await db.query(`SELECT public.admin_payouts_held_for_review() AS j`)).rows[0].j);
const row = (kind, id) => held.find((h) => h.kind === kind && h.id === id);
const gp = row("shop", PAY_GAVE_UP);
ok(gp && gp.gave_up === true && gp.reason === "gave_up: account_closed" && gp.stripe_group === `shop_order_${ORDER_A}`
  && gp.payee_id === OWNER && gp.amount_cents === 1800, "a shop payout past its 12 tries is listed as gave_up for the shop");
ok(!row("shop", PAY_RETRYING), "a shop payout still being retried (11 tries) is not listed");
const gr = row("shop_refund", REF_GAVE_UP);
ok(gr && gr.gave_up === true && gr.reason === "gave_up: charge_disputed" && gr.stripe_group === "pi_c" && gr.payee_id === BUYER,
  "a Shops refund past its 12 tries is listed as gave_up for the buyer");
ok(!row("shop_refund", REF_RETRYING), "a Shops refund still being retried (3 tries) is not listed");

// 2. admin_payout_settle_by_hand records the hand transfer on the gave-up shop payout.
const settledPay = await asUser(ADMIN, () => refusal(db.query(
  `SELECT public.admin_payout_settle_by_hand('shop', $1, 'tr_handpaid1', 1800, 'Paid the shop in Stripe')`, [PAY_GAVE_UP])));
ok(settledPay === null, `the gave-up shop payout settles by hand (${settledPay ?? "settled"})`);
const p1 = (await db.query(`SELECT status, stripe_transfer_id, settled_by_hand_cents FROM public.shop_payouts WHERE id = $1`, [PAY_GAVE_UP])).rows[0];
ok(p1.status === "succeeded" && p1.stripe_transfer_id === "tr_handpaid1" && p1.settled_by_hand_cents === 1800,
  `the shop payout is 'succeeded' with the hand transfer (${JSON.stringify(p1)})`);
const retrying = await asUser(ADMIN, () => refusal(db.query(
  `SELECT public.admin_payout_settle_by_hand('shop', $1, 'tr_early1', 900, 'too early')`, [PAY_RETRYING])));
ok(retrying !== null && retrying.includes("not_held_for_review"), `a shop payout still being retried is refused (${retrying})`);

// 3. A gave-up Shops refund settles with "other: ..." for its whole amount.
const other = await asUser(ADMIN, () => refusal(db.query(
  `SELECT public.admin_payout_settle_by_hand('shop_refund', $1, 'other: mailed a check', 1100, 'Refunded by check')`, [REF_GAVE_UP_2])));
ok(other === null, `a gave-up Shops refund settles with "other: ..." (${other ?? "settled"})`);
const r2 = (await db.query(`SELECT status FROM public.shop_refunds WHERE id = $1`, [REF_GAVE_UP_2])).rows[0];
ok(r2.status === "settled_by_hand", `the refund is settled_by_hand (${r2.status})`);

// 4. The Stripe-checked re_ path (shop-checkout's admin_settle_held_refund) settles a gave-up refund too.
const viaStripe = await refusal(db.query(
  `SELECT public.shops_admin_settle_held_refund($1, $2, 're_handrefund1', 1500, 'Refunded in Stripe')`, [ADMIN, REF_GAVE_UP]));
ok(viaStripe === null, `shops_admin_settle_held_refund settles a gave-up refund (${viaStripe ?? "settled"})`);
const r1 = (await db.query(`SELECT status, stripe_refund_id FROM public.shop_refunds WHERE id = $1`, [REF_GAVE_UP])).rows[0];
ok(r1.status === "succeeded" && r1.stripe_refund_id === "re_handrefund1", `the refund is 'succeeded' (${JSON.stringify(r1)})`);
const early = await refusal(db.query(
  `SELECT public.shops_admin_settle_held_refund($1, $2, 're_early1', 700, 'too early')`, [ADMIN, REF_RETRYING]));
ok(early !== null && early.includes("not_held_for_review"), `a refund still being retried is refused there (${early})`);

// 5. Settled rows leave the list; the shop can read its payout's attempts.
const after = await asUser(ADMIN, async () => (await db.query(`SELECT public.admin_payouts_held_for_review() AS j`)).rows[0].j);
ok(!after.some((h) => [PAY_GAVE_UP, REF_GAVE_UP, REF_GAVE_UP_2].includes(h.id)), "settled rows leave Payouts held for review");
const grant = (await db.query(`SELECT has_column_privilege('authenticated', 'public.shop_payouts', 'attempts', 'SELECT') AS g`)).rows[0].g;
ok(grant === true, "the shop may read its payout's attempts");

if (failures > 0) { console.log(`\n${failures} FAILED`); process.exit(1); }
console.log("\nALL OK");
