#!/usr/bin/env node
/**
 * PGlite proof for the Declutter first-time-user audit 12-11, FTUD-7 / FTUD-9 / FTUD-11:
 * 20261211233922_ftud_h2_full_refund_ship_returns_trade_reports_mark_reminders.sql, applied 3x for replay-safety.
 *   FTUD-7   a seller-agreed full refund ('refund_request_full') sends everything paid (less a delivery kept), is
 *            full_seller_pays_fee, books the card fee as the seller's debt, and declutter_full_refund_cents (what the
 *            screens say) equals what is sent. An earlier keep_card_fee refund still reads as "in full".
 *   FTUD-9   declutter_ask_refund refuses a shipped order (ship_refund_by_report); a door pickup still asks.
 *   FTUD-11  declutter_mark_handover_reminders tells a door-pickup / meetup seller once, 3 hours after the time, when
 *            nobody has said anything; never before 3 hours, never twice, never after a tap, a problem, or a free claim.
 *
 *   node src/test/pglite/ftudH2RefundShipReminders.pglite.mjs                     # ALL PASS
 *   NEW_MIGRATION=skip node src/test/pglite/ftudH2RefundShipReminders.pglite.mjs  # RED: each function's previous newest CREATE
 *
 * Real: the four functions and the declutter_refunds_policy row CHECK, declutter_card_fee_left, declutter_card_fee_estimate, declutter_order_gift_net_cents.
 * Stubbed, and said so: tables cut to the columns read; auth.uid from request.uid; require_feature always on;
 * declutter_delivery_reserved_cents reads a one-column table; declutter_lock_order / declutter_order_side /
 * declutter_payout_unsent / declutter_sale_decided / is_caller_banned / declutter_order_items_named are one-liners;
 * declutter_notify and declutter_pickup_remind record. pglite from ~/.lh-pglite (PGLITE_DIR).
 */
import os from "node:os";
import { readFileSync } from "node:fs";
import { newestFunction } from "./lib/fixedClock.mjs";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const FIX = "20261211233922_ftud_h2_full_refund_ship_returns_trade_reports_mark_reminders.sql";
const OLD = {
  declutter_record_refund: "20261105042758_declutter_gift_refund_rows.sql",
  declutter_full_refund_cents: "20261209171446_q4_46_declutter_refund_reads_and_notices.sql",
  declutter_ask_refund: "20261109224952_notices_card_fee_and_our_team.sql",
};
const skip = process.env.NEW_MIGRATION === "skip";
if (skip) console.log("NEW_MIGRATION=skip: each function's previous newest CREATE (expect FAILs)");

let failures = 0;
const check = (ok, name, got) => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok || got === undefined ? "" : ` -> ${JSON.stringify(got)}`}`);
  if (!ok) failures++;
};
function fnFrom(file, name) {
  const t = readFileSync(DIR + file, "utf8");
  const s = t.lastIndexOf(`CREATE OR REPLACE FUNCTION public.${name}(`);
  if (s < 0) throw new Error(`${name} not in ${file}`);
  const tag = t.slice(s).match(/\n\s*AS (\$[a-z_]*\$)/)[1];
  const open = t.indexOf(`AS ${tag}`, s);
  return t.slice(s, t.indexOf(`${tag}`, open + tag.length + 3) + tag.length) + ";";
}
const U = (n) => `f7d20000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const SELLER = U(1), BUYER = U(2);

const db = new PGlite();
await db.exec(`
  CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
  CREATE SCHEMA auth;
  CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $f$ SELECT nullif(current_setting('request.uid', true), '')::uuid $f$;
  CREATE SCHEMA storage; CREATE TABLE storage.objects (bucket_id text, name text);
  CREATE FUNCTION public.require_feature(p text) RETURNS void LANGUAGE sql AS $f$ SELECT $f$;
  CREATE FUNCTION public.is_caller_banned() RETURNS boolean LANGUAGE sql AS $f$ SELECT false $f$;
  CREATE TABLE public.declutter_orders (id uuid PRIMARY KEY, buyer_id uuid, seller_id uuid, status text, handover text DEFAULT 'pickup_home',
    items_cents integer NOT NULL DEFAULT 0, premium_cents integer, tax_cents integer DEFAULT 0, shipping_cents integer DEFAULT 0,
    total_cents integer NOT NULL DEFAULT 0, delivery_cents integer NOT NULL DEFAULT 0, card_fee_cents integer,
    gift_cents integer NOT NULL DEFAULT 0, setup_fee_cents integer NOT NULL DEFAULT 0, setup_fee_state text,
    stripe_payment_intent_id text, handed_over_at timestamptz, paid_with text, is_seed boolean DEFAULT false);
  CREATE TABLE public.reserved (order_id uuid PRIMARY KEY, cents integer);
  CREATE FUNCTION public.declutter_delivery_reserved_cents(p uuid) RETURNS integer LANGUAGE sql STABLE
    AS $f$ SELECT COALESCE((SELECT cents FROM public.reserved WHERE order_id = p), 0) $f$;
  CREATE TABLE public.gift_cards (amount numeric, restored_from_declutter_order_id uuid);
  CREATE TABLE public.declutter_refunds (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid, stripe_payment_intent_id text UNIQUE,
    reason text, fee_policy text, paid_cents integer, card_fee_cents integer, kept_cents integer DEFAULT 0, refund_cents integer,
    gift_refund_cents integer NOT NULL DEFAULT 0, status text NOT NULL DEFAULT 'pending', stripe_refund_ref text);
  CREATE UNIQUE INDEX ON public.declutter_refunds (order_id) WHERE stripe_payment_intent_id IS NULL;
  -- The row CHECK as 20261103203204 left it (= prod before this migration): the migration must restate it to match.
  ALTER TABLE public.declutter_refunds ADD CONSTRAINT declutter_refunds_policy CHECK (
    fee_policy = CASE WHEN reason IN ('seller_backed_out', 'seller_out', 'seller_no_show', 'not_as_described', 'helpr_fault', 'ship_lost') THEN 'full_seller_pays_fee'
                      WHEN reason IN ('buyer_cancelled', 'buyer_restarted_checkout', 'admin_no_fault', 'refund_request_full') THEN 'keep_card_fee'
                      WHEN reason IN ('buyer_no_show', 'admin_buyer_fault') THEN 'keep_buyer_fee'
                      WHEN reason = 'refund_request_part' THEN 'agreed_part'
                      ELSE 'full_platform_absorbs' END);
  CREATE TABLE public.declutter_seller_fee_debts (seller_id uuid, refund_id uuid UNIQUE, amount_cents integer, remaining_cents integer, fee_estimated boolean);
  CREATE TABLE public.helpr_tasks (helpr_id uuid, source_kind text, source_id uuid);
  CREATE TABLE public.declutter_refund_requests (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid UNIQUE, reason text, note text,
    answer_by timestamptz, photo_paths text[]);
  CREATE TABLE public.declutter_problems (order_id uuid, status text);
  CREATE TABLE public.declutter_payouts (order_id uuid PRIMARY KEY);
  CREATE FUNCTION public.declutter_lock_order(p uuid) RETURNS public.declutter_orders LANGUAGE sql
    AS $f$ SELECT * FROM public.declutter_orders WHERE id = p $f$;
  CREATE FUNCTION public.declutter_order_side(b uuid, s uuid, u uuid) RETURNS text LANGUAGE sql
    AS $f$ SELECT CASE WHEN u = b THEN 'buyer' WHEN u = s THEN 'seller' END $f$;
  CREATE FUNCTION public.declutter_payout_unsent(p uuid) RETURNS boolean LANGUAGE sql AS $f$ SELECT true $f$;
  CREATE FUNCTION public.declutter_sale_decided(p uuid) RETURNS boolean LANGUAGE sql AS $f$ SELECT false $f$;
  CREATE FUNCTION public.declutter_order_items_named(p uuid) RETURNS text LANGUAGE sql AS $f$ SELECT '"Oak chair"' $f$;
  CREATE TABLE public.told (user_id uuid, title text, message text, link text);
  CREATE FUNCTION public.declutter_notify(u uuid, ty text, ti text, m text, l text, o uuid DEFAULT NULL) RETURNS void
    LANGUAGE sql AS $f$ INSERT INTO public.told VALUES (u, ti, m, l) $f$;
  CREATE FUNCTION public.declutter_pickup_remind(u uuid, ti text, m text, l text, o uuid) RETURNS void
    LANGUAGE sql AS $f$ INSERT INTO public.told VALUES (u, ti, m, l) $f$;
  CREATE TABLE public.defects (ref text);
  CREATE FUNCTION public.log_cron_defect(a text, b text, c text) RETURNS void LANGUAGE sql AS $f$ INSERT INTO public.defects VALUES (b) $f$;
  CREATE TABLE public.declutter_bookings (order_id uuid PRIMARY KEY, buyer_id uuid, seller_id uuid, slot_start timestamptz, is_seed boolean DEFAULT false);
  CREATE TABLE public.declutter_handovers (order_id uuid PRIMARY KEY, confirmed_at timestamptz, seller_confirmed_at timestamptz,
    picked_up_at timestamptz, no_show_reported_at timestamptz);
  CREATE TABLE public.test_accounts (user_id uuid);
  CREATE TABLE public.profiles (user_id uuid, is_seed boolean);
  CREATE TABLE public.notification_preferences (user_id uuid, declutter_pickups boolean);
`);
for (const name of ["declutter_card_fee_left", "declutter_card_fee_estimate", "declutter_order_gift_net_cents"]) await db.exec(newestFunction(name).stmt);
if (skip) for (const [name, file] of Object.entries(OLD)) await db.exec(fnFrom(file, name));
else for (let i = 0; i < 3; i++) await db.exec(readFileSync(DIR + FIX, "utf8"));
check(true, skip ? "old functions loaded" : "the migration applies 3x");

const q = async (sql, p = []) => (await db.query(sql, p)).rows;
const as = async (uid, sql, p = []) => { await db.exec(`SET request.uid = '${uid}'`); try { return await q(sql, p); } finally { await db.exec("RESET request.uid"); } };
const err = async (fn) => { try { await fn(); return null; } catch (e) { return String(e.message); } };

// ---------- FTUD-7: a seller-agreed full refund gives back everything ----------
const cases = [
  { n: 11, label: "plain card order", total: 4270, fee: 154, reserved: 0, gift: 0 },
  { n: 12, label: "Helpr delivery ($60, $16 kept)", total: 6000, fee: 204, reserved: 1600, gift: 0 },
  { n: 13, label: "mixed gift + card", total: 5000, fee: 60, reserved: 0, gift: 3000 },
  { n: 14, label: "charge carried the setup fee", total: 4000, fee: 155, reserved: 0, gift: 0, setup: 200, state: "claimed" },
];
for (const c of cases) {
  await q(`INSERT INTO public.declutter_orders (id, buyer_id, seller_id, status, total_cents, card_fee_cents, gift_cents,
           setup_fee_cents, setup_fee_state, stripe_payment_intent_id, items_cents)
           VALUES ($1, $2, $3, 'handed_over', $4, $5, $6, $7, $8, $9, $4)`,
    [U(c.n), BUYER, SELLER, c.total, c.fee, c.gift, c.setup ?? 0, c.state ?? null, `pi_${c.n}`]);
  if (c.reserved) await q(`INSERT INTO public.reserved VALUES ($1, $2)`, [U(c.n), c.reserved]);
  const shown = (await q(`SELECT public.declutter_full_refund_cents($1) AS c`, [U(c.n)]))[0].c;
  // Exactly declutter_refund_after_handover's 'refund_request_full' call (20261118002340, unchanged).
  await q(`SELECT public.declutter_record_refund(o.id, o.stripe_payment_intent_id, 'refund_request_full',
             o.total_cents - public.declutter_delivery_reserved_cents(o.id),
             public.declutter_card_fee_left(o.card_fee_cents, o.total_cents, public.declutter_delivery_reserved_cents(o.id)))
           FROM public.declutter_orders o WHERE o.id = $1`, [U(c.n)]);
  const row = (await q(`SELECT id, refund_cents, fee_policy, card_fee_cents FROM public.declutter_refunds WHERE order_id = $1`, [U(c.n)]))[0];
  const debt = (await q(`SELECT seller_id, amount_cents FROM public.declutter_seller_fee_debts WHERE refund_id = $1`, [row.id]))[0];
  const paid = c.total - c.reserved;
  check(row.refund_cents === paid && row.fee_policy === "full_seller_pays_fee", `FTUD-7 ${c.label}: the buyer gets everything paid back (${paid})`, row);
  check(!!debt && debt.seller_id === SELLER && debt.amount_cents === row.card_fee_cents && debt.amount_cents > 0,
    `FTUD-7 ${c.label}: the card fee is the seller's, out of their next payout`, debt);
  check(shown === row.refund_cents, `FTUD-7 ${c.label}: the amount the screens say equals the refund sent`, { shown, sent: row.refund_cents });
  const after = (await q(`SELECT public.declutter_full_refund_cents($1) AS c`, [U(c.n)]))[0].c;
  check(row.refund_cents >= after, `FTUD-7 ${c.label}: afterwards it still reads as refunded in full`, { after });
}
const owed = await q(`SELECT title FROM public.told WHERE user_id = $1 AND title = 'You owe from a refund'`, [SELLER]);
check(owed.length === cases.length, "FTUD-7 the seller is told once per refund what they owe", owed.length);
// An earlier whole refund that kept the card fee (our team's nobody's-fault call) still reads as "in full".
await q(`INSERT INTO public.declutter_orders (id, buyer_id, seller_id, status, total_cents, card_fee_cents, stripe_payment_intent_id, items_cents)
         VALUES ($1, $2, $3, 'handed_over', 3000, 117, 'pi_21', 3000)`, [U(21), BUYER, SELLER]);
await q(`SELECT public.declutter_record_refund($1, 'pi_21', 'admin_no_fault', 3000, 117)`, [U(21)]);
const kept = (await q(`SELECT refund_cents, fee_policy FROM public.declutter_refunds WHERE order_id = $1`, [U(21)]))[0];
const keptShown = (await q(`SELECT public.declutter_full_refund_cents($1) AS c`, [U(21)]))[0].c;
check(kept.fee_policy === "keep_card_fee" && kept.refund_cents === 2883 && keptShown === 2883,
  "FTUD-7 control: a nobody's-fault refund keeps the card fee and still reads as in full", { kept, keptShown });

// ---------- FTUD-9: a shipped order is sent to Report a problem ----------
const now = new Date().toISOString();
await q(`INSERT INTO public.declutter_orders (id, buyer_id, seller_id, status, handover, total_cents, items_cents, handed_over_at, stripe_payment_intent_id)
         VALUES ($1, $3, $4, 'handed_over', 'ship', 2500, 2000, $5, 'pi_31'), ($2, $3, $4, 'handed_over', 'pickup_home', 2500, 2000, $5, 'pi_32')`,
  [U(31), U(32), BUYER, SELLER, now]);
const shipErr = await err(() => as(BUYER, `SELECT public.declutter_ask_refund($1, 'damaged', 'The lamp shade is cracked')`, [U(31)]));
check(shipErr === "ship_refund_by_report", "FTUD-9 a shipped order's refund request is refused: report a problem for a return label", shipErr);
const doorErr = await err(() => as(BUYER, `SELECT public.declutter_ask_refund($1, 'damaged', 'The lamp shade is cracked')`, [U(32)]));
check(doorErr === null, "FTUD-9 control: a door pickup still asks the seller", doorErr);

// ---------- FTUD-11: the seller is reminded to mark the handover ----------
const H = 3_600_000;
const ago = (h) => new Date(Date.now() - h * H).toISOString();
const orders = [
  // n, handover, hours since the slot, extra
  { n: 41, handover: "pickup_home", h: 3.5, want: "Did they pick it up?" },
  { n: 42, handover: "meetup", h: 4, want: "Did you hand it over?" },
  { n: 43, handover: "pickup_home", h: 1, want: null, why: "only 1 hour after the time" },
  { n: 44, handover: "pickup_home", h: 4, want: null, why: "the seller already tapped", tapped: true },
  { n: 45, handover: "pickup_home", h: 4, want: null, why: "a problem is open", problem: true },
  { n: 46, handover: "pickup_home", h: 4, want: null, why: "a free claim", free: true },
  { n: 47, handover: "porch", h: 4, want: null, why: "a porch pickup (it has its own photo rules)" },
  { n: 48, handover: "pickup_home", h: 30, want: null, why: "long past (the 24-hour nudge has it)" },
];
for (const o of orders) {
  const seller = U(100 + o.n);
  await q(`INSERT INTO public.declutter_orders (id, buyer_id, seller_id, status, handover, paid_with) VALUES ($1, $2, $3, 'paid', $4, $5)`,
    [U(o.n), BUYER, seller, o.handover, o.free ? "free" : "card"]);
  await q(`INSERT INTO public.declutter_bookings (order_id, buyer_id, seller_id, slot_start) VALUES ($1, $2, $3, $4)`, [U(o.n), BUYER, seller, ago(o.h)]);
  if (o.tapped) await q(`INSERT INTO public.declutter_handovers (order_id, seller_confirmed_at) VALUES ($1, now())`, [U(o.n)]);
  if (o.problem) await q(`INSERT INTO public.declutter_problems VALUES ($1, 'open')`, [U(o.n)]);
}
await db.exec(`DELETE FROM public.told`);
const sweep = async () => (await q(`SELECT public.declutter_mark_handover_reminders() AS n`))[0].n;
const n1 = await err(sweep) ?? "ran";
const told = await q(`SELECT user_id, title, message, link FROM public.told`);
for (const o of orders) {
  const mine = told.filter((t) => t.user_id === U(100 + o.n));
  if (o.want) check(mine.length === 1 && mine[0].title === o.want && mine[0].link === `/declutter?tab=selling&order=${U(o.n)}`
    && mine[0].message.includes(o.handover === "meetup" ? '"Mark handed over"' : '"Mark picked up"') && mine[0].message.includes("so you get paid"),
    `FTUD-11 ${o.handover} 3+ hours after the time: the seller is told to mark it`, { n1, mine });
  else check(mine.length === 0, `FTUD-11 not told: ${o.why}`, mine);
}
await db.exec(`DELETE FROM public.told`);
await err(sweep);
check((await q(`SELECT count(*)::int AS c FROM public.told`))[0].c === 0, "FTUD-11 the next run tells nobody again");
await q(`UPDATE public.declutter_bookings SET slot_start = $2 WHERE order_id = $1`, [U(41), ago(3.2)]);
await err(sweep);
check((await q(`SELECT count(*)::int AS c FROM public.told WHERE user_id = $1`, [U(141)]))[0].c === 1, "FTUD-11 a moved time gets its own reminder");

console.log(failures ? `\n${failures} FAILED` : "\nALL PASS");
process.exit(failures ? 1 : 0);
