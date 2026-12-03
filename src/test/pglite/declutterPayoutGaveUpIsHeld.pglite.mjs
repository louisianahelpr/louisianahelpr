#!/usr/bin/env node
/**
 * PGlite proof for 20261203155413_declutter_payout_gave_up_is_held (fix queue 12-03, DEC-274): the failure that uses
 * a seller (or manager) payout's 12th try moves the row to held_for_review with review_reason 'gave_up: <error>', so
 * it shows in Held for review and can be released or settled by hand. Earlier failures stay 'failed' with back-off;
 * a success is unchanged; rows already stuck at 12 tries are held once by the migration.
 *
 *   node src/test/pglite/declutterPayoutGaveUpIsHeld.pglite.mjs                    # AFTER: migration applied 3x
 *   NEW_MIGRATION=skip node src/test/pglite/declutterPayoutGaveUpIsHeld.pglite.mjs # RED: the bodies before it
 *   NEW_MIGRATION=gate_any node src/test/pglite/declutterPayoutGaveUpIsHeld.pglite.mjs
 *     # RED for part 3: the manager queue as 20261203170617 left it (any settled hold unblocks the manager's share)
 *
 * pglite is not a dependency (CLAUDE.md): loaded from ~/.lh-pglite (PGLITE_DIR).
 */
import { readFileSync, readdirSync } from "node:fs";
import os from "node:os";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const NEW_FILE = "20261203155413_declutter_payout_gave_up_is_held.sql";
const MODE = process.env.NEW_MIGRATION ?? "";
if (MODE) console.log(`NEW_MIGRATION=${MODE}: running against the bodies before it (expect FAILs)`);

function bodyBefore(name) {
  const re = new RegExp(`CREATE\\s+(?:OR\\s+REPLACE\\s+)?FUNCTION\\s+public\\.${name}\\s*\\(`, "gi");
  let found = null;
  for (const f of readdirSync(MIG).filter((x) => x.endsWith(".sql") && x < NEW_FILE).sort()) {
    const sql = readFileSync(MIG + f, "utf8");
    const m = [...sql.matchAll(re)].at(-1);
    if (!m) continue;
    const open = /\bAS\s+(\$\w*\$)/i.exec(sql.slice(m.index));
    const close = sql.indexOf(open[1], m.index + open.index + open[0].length);
    found = sql.slice(m.index, sql.indexOf(";", close) + 1);
  }
  return found;
}

let failures = 0;
const check = (name, ok, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
  if (!ok) failures++;
};
const id = (n) => `50000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

const cols = `id uuid PRIMARY KEY, status text NOT NULL CHECK (status IN ('pending', 'succeeded', 'failed', 'nothing_due', 'held_for_review', 'settled_by_hand')),
  stripe_transfer_id text, executed_at timestamptz, last_error text, attempts integer NOT NULL DEFAULT 0, next_attempt_at timestamptz,
  review_reason text, review_held_at timestamptz`;
const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE TABLE public.declutter_payouts (${cols});
CREATE TABLE public.declutter_manager_payouts (${cols});
INSERT INTO public.declutter_payouts (id, status, attempts) VALUES ('${id(1)}', 'pending', 0), ('${id(2)}', 'failed', 11), ('${id(3)}', 'pending', 0), ('${id(4)}', 'failed', 11);
INSERT INTO public.declutter_payouts (id, status, attempts, last_error) VALUES ('${id(5)}', 'failed', 12, 'card expired');
INSERT INTO public.declutter_manager_payouts (id, status, attempts) VALUES ('${id(11)}', 'failed', 11), ('${id(12)}', 'pending', 3);
INSERT INTO public.declutter_manager_payouts (id, status, attempts, last_error) VALUES ('${id(13)}', 'failed', 14, 'account closed');
`);
if (MODE) {
  await db.exec(bodyBefore("declutter_payout_executed"));
  await db.exec(bodyBefore("declutter_manager_payout_executed"));
} else for (let i = 0; i < 3; i++) await db.exec(readFileSync(MIG + NEW_FILE, "utf8"));

const run = async (fn, pid, ok, err = null, tr = null) => (await db.query(`SELECT public.${fn}($1, $2, $3, $4) AS s`, [pid, tr, ok, err])).rows[0].s;
const row = async (table, pid) => (await db.query(`SELECT * FROM public.${table} WHERE id = $1`, [pid])).rows[0];

check("an early failure stays 'failed' with one more try counted", (await run("declutter_payout_executed", id(1), false, "network")) === "failed" && (await row("declutter_payouts", id(1))).attempts === 1);
const s12 = await run("declutter_payout_executed", id(2), false, "insufficient balance");
const r12 = await row("declutter_payouts", id(2));
check("the 12th failure holds the seller payout for review", s12 === "held_for_review" && r12.status === "held_for_review", s12);
check("with review_reason 'gave_up: <last error>' and a held time", r12.review_reason === "gave_up: insufficient balance" && r12.review_held_at !== null, String(r12.review_reason));
check("a success still records the transfer", (await run("declutter_payout_executed", id(3), true, null, "tr_123")) === "succeeded");
const sNotWhole = await run("declutter_payout_executed", id(4), false, "charge is not whole (refunded)");
check("a 'charge is not whole' last error is kept in the reason, for the admin words", sNotWhole === "held_for_review" && (await row("declutter_payouts", id(4))).review_reason === "gave_up: charge is not whole (refunded)");
check("a held row is not touched by a late result (only pending/failed rows are written)", (await run("declutter_payout_executed", id(2), true, null, "tr_late")) === "held_for_review");
const m12 = await run("declutter_manager_payout_executed", id(11), false, "no account");
check("the manager payout's 12th failure is held the same way", m12 === "held_for_review" && (await row("declutter_manager_payouts", id(11))).review_reason === "gave_up: no account", m12);
check("an early manager failure stays 'failed'", (await run("declutter_manager_payout_executed", id(12), false, "x")) === "failed");
const old = await row("declutter_payouts", id(5));
check("a seller row already stuck at 12 tries is held once by the migration", old.status === "held_for_review" && old.review_reason === "gave_up: card expired", old.status);
const oldM = await row("declutter_manager_payouts", id(13));
check("a manager row already stuck past 12 tries is held once by the migration", oldM.status === "held_for_review" && oldM.review_reason === "gave_up: account closed", oldM.status);
if (!MODE) {
  for (const fn of ["declutter_payout_executed", "declutter_manager_payout_executed"]) {
    const acl = (await db.query(`SELECT proacl::text AS a FROM pg_proc WHERE proname = $1`, [fn])).rows[0].a;
    check(`${fn}: only service_role may run it`, /service_role=X/.test(acl) && !/authenticated=X/.test(acl) && !/anon=X/.test(acl) && !/[{,]=X/.test(acl), acl);
  }
}

// ---- Part 2 (DEC-274 review follow-up, 20261203170617): the manager's share still goes out after staff settle the
// seller's gave-up payout by hand. RED: NEW_MIGRATION=skip runs the manager queue body before 20261203170617
// (20261111211749), which never offers the manager row again once the seller row has review_held_at set.
const MGR_FILE = "20261203170617_manager_share_after_seller_settled_by_hand.sql";
// Part 3 (DEC-274 second review, 20261203175351): only a seller row that gave up unblocks the manager's share by itself.
const GATE_FILE = "20261203175351_manager_share_waits_unless_gave_up.sql";
function newestBodyBefore(name, before) {
  const re = new RegExp(`CREATE\\s+(?:OR\\s+REPLACE\\s+)?FUNCTION\\s+public\\.${name}\\s*\\(`, "gi");
  let found = null;
  for (const f of readdirSync(MIG).filter((x) => x.endsWith(".sql") && x < before).sort()) {
    const sql = readFileSync(MIG + f, "utf8");
    const m = [...sql.matchAll(re)].at(-1);
    if (!m) continue;
    const open = /\bAS\s+(\$\w*\$)/i.exec(sql.slice(m.index));
    const close = sql.indexOf(open[1], m.index + open.index + open[0].length);
    found = sql.slice(m.index, sql.indexOf(";", close) + 1);
  }
  return found;
}
const db2 = new PGlite();
const cols2 = `${cols}, settled_by_hand_ref text, settled_by_hand_cents integer, settled_by_hand_note text`;
await db2.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('test.uid', true), '')::uuid $$;
CREATE FUNCTION public.has_role(uuid, text) RETURNS boolean LANGUAGE sql AS $$ SELECT $1 = '${id(900)}'::uuid AND $2 = 'admin' $$;
CREATE FUNCTION public.money_ref_in_use(text) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
CREATE FUNCTION public.declutter_sale_final(uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT true $$;
CREATE FUNCTION public.declutter_order_refunds_recorded_cents(uuid) RETURNS integer LANGUAGE sql AS $$ SELECT 0 $$;
CREATE FUNCTION public.declutter_order_gift_net_cents(uuid) RETURNS integer LANGUAGE sql AS $$ SELECT 0 $$;
CREATE TABLE public.shop_orders (id uuid PRIMARY KEY);
CREATE TABLE public.payout_payee_waits (payout_kind text, payout_id uuid);
CREATE TABLE public.admin_audit_log (admin_id uuid, action text, target_type text, target_id text, details jsonb);
CREATE TABLE public.payout_settlements (stripe_ref text, off_stripe_note text, row_kind text, row_id uuid, amount_cents integer);
CREATE TABLE public.declutter_payouts (${cols2});
CREATE TABLE public.declutter_manager_payouts (${cols2}, order_id uuid, seller_id uuid, manager_id uuid, amount_cents integer,
  seller_payout_id uuid);
CREATE TABLE public.declutter_orders (id uuid PRIMARY KEY, buyer_id uuid, stripe_payment_intent_id text);
CREATE TABLE public.profiles (user_id uuid PRIMARY KEY, stripe_account_id text, ban_status text, auto_suspended_until timestamptz);
CREATE TABLE public.payout_holds (helper_id uuid);
CREATE TABLE public.declutter_problems (order_id uuid, status text);
CREATE TABLE public.declutter_refunds (order_id uuid, stripe_payment_intent_id text, reason text, status text);
CREATE TABLE public.user_blocks (blocker_id uuid, blocked_id uuid);
INSERT INTO public.profiles (user_id, stripe_account_id) VALUES ('${id(800)}', 'acct_mgr');
`);
// Four orders, each with a seller payout and a manager share that is due now (the manager just finished payout setup).
// 1: seller gives up at 12, staff settle by hand off Stripe.  2: same, settled with a tr_ id.
// 3: seller gives up on "charge is not whole" and is still held.  4: seller row ordinary 'pending' (unchanged).
// 5 (part 3): seller row held for another reason ('banned'), then settled by hand: the manager's share still waits.
// 6 (part 3): seller gives up, staff settle by hand, but a refund on the order is held for review: still waits.
for (const n of [1, 2, 3, 4, 5, 6]) {
  await db2.query(`INSERT INTO public.declutter_orders (id, buyer_id, stripe_payment_intent_id) VALUES ($1, $2, $3)`, [id(100 + n), id(700), `pi_${n}`]);
  await db2.query(`INSERT INTO public.declutter_payouts (id, status, attempts) VALUES ($1, $2, $3)`, [id(200 + n), n === 4 ? "pending" : "failed", n === 4 ? 0 : 11]);
  await db2.query(`INSERT INTO public.declutter_manager_payouts (id, status, attempts, next_attempt_at, order_id, seller_id, manager_id, amount_cents, seller_payout_id)
                   VALUES ($1, 'pending', 0, now() - interval '1 minute', $2, $3, $4, 500, $5)`, [id(300 + n), id(100 + n), id(600), id(800), id(200 + n)]);
}
await db2.exec(readFileSync(MIG + NEW_FILE, "utf8"));
await db2.exec(newestBodyBefore("admin_payout_settle_by_hand", NEW_FILE));
if (MODE === "gate_any") await db2.exec(readFileSync(MIG + MGR_FILE, "utf8"));
else if (MODE) await db2.exec(newestBodyBefore("declutter_manager_payouts_due", MGR_FILE));
else for (let i = 0; i < 3; i++) { await db2.exec(readFileSync(MIG + MGR_FILE, "utf8")); await db2.exec(readFileSync(MIG + GATE_FILE, "utf8")); }

const due = async () => new Set((await db2.query(`SELECT payout_id FROM public.declutter_manager_payouts_due(50)`)).rows.map((r) => r.payout_id));
const sellerGivesUp = (n, err) => db2.query(`SELECT public.declutter_payout_executed($1, NULL, false, $2)`, [id(200 + n), err]);
await sellerGivesUp(1, "insufficient balance");
await sellerGivesUp(2, "account restricted");
await sellerGivesUp(3, "charge is not whole (refunded)");
await sellerGivesUp(6, "insufficient balance");
await db2.query(`UPDATE public.declutter_payouts SET status = 'held_for_review', review_held_at = now(), review_reason = 'banned: seller account banned' WHERE id = $1`, [id(205)]);
await db2.query(`INSERT INTO public.declutter_refunds (order_id, stripe_payment_intent_id, reason, status) VALUES ($1, 'pi_6', 'refund_request', 'held_for_review')`, [id(106)]);
let d = await due();
check("while the seller's gave-up payout is held, the manager's share waits", !d.has(id(301)) && !d.has(id(302)) && !d.has(id(303)));
check("an ordinary pending seller row does not block the manager's share", d.has(id(304)));
await db2.exec(`SET test.uid = '${id(900)}'`);
await db2.query(`SELECT public.admin_payout_settle_by_hand('declutter', $1, 'other: paid by bank transfer', 4500, 'paid her by bank')`, [id(201)]);
await db2.query(`SELECT public.admin_payout_settle_by_hand('declutter', $1, 'tr_handpaid2', 4500, 'sent from the dashboard')`, [id(202)]);
await db2.query(`SELECT public.admin_payout_settle_by_hand('declutter', $1, 'other: paid by check', 4500, 'paid after the ban review')`, [id(205)]);
await db2.query(`SELECT public.admin_payout_settle_by_hand('declutter', $1, 'other: paid by bank transfer 6', 4500, 'paid her by bank')`, [id(206)]);
await db2.exec(`RESET test.uid`);
const s1 = await db2.query(`SELECT status, review_held_at FROM public.declutter_payouts WHERE id = $1`, [id(201)]);
check("staff settled the seller row by hand (review_held_at stays set)", s1.rows[0].status === "settled_by_hand" && s1.rows[0].review_held_at !== null, s1.rows[0].status);
d = await due();
check("after the seller is settled by hand, the manager's share is offered again", d.has(id(301)));
check("after the seller is settled with a tr_ id ('succeeded'), the manager's share is offered again", d.has(id(302)));
check("a seller row still held on 'charge is not whole' keeps the manager's share waiting", !d.has(id(303)));
check("part 3: a seller row held for another reason ('banned') and settled by hand keeps the manager's share waiting", !d.has(id(305)));
check("part 3: a gave-up seller row settled by hand still waits while a refund on the order is held", !d.has(id(306)));
if (!MODE) {
  const acl = (await db2.query(`SELECT proacl::text AS a FROM pg_proc WHERE proname = 'declutter_manager_payouts_due'`)).rows[0].a;
  check("declutter_manager_payouts_due: only service_role may run it", /service_role=X/.test(acl) && !/authenticated=X/.test(acl) && !/anon=X/.test(acl) && !/[{,]=X/.test(acl), acl);
}
console.log(failures ? `${failures} FAIL` : "ALL PASS");
process.exit(failures ? 1 : 0);
