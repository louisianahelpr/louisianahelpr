#!/usr/bin/env node
/**
 * SHO-307 / Q2105 (PGlite proof for 20261221210907_shops_refund_gift_share): a refund of an order paid partly with a
 * gift card gives the gift share back to the buyer's gift balance and asks Stripe only for what the card paid.
 *   (1) a full refund of a mixed order: gift back whole, the card part never more than the charge;
 *   (2) the buyer's own cancel: the card fee is figured on the card charge and kept out of the card part;
 *   (3) the delivery refunded first: the gift is given back once across both refunds;
 *   (4) a refund the gift covers is done at once and never sent to Stripe;
 *   (5) the payout reads the gift net of what went back; the recorded card refunds leave the gift out;
 *   (6) a gift card that cannot be found refuses the refund; a writer cannot choose the split;
 *   (7) card-only orders: every number exactly as before; replays 3x; helpers are not callable by members.
 *
 *   node src/test/pglite/shopsGiftRefunds.pglite.mjs                       # ALL PASS
 *   NEW_MIGRATION=skip node src/test/pglite/shopsGiftRefunds.pglite.mjs    # RED: the whole refund goes to the card
 *   MIGRATION_PATH=<planted copy> node src/test/pglite/shopsGiftRefunds.pglite.mjs
 *
 * Real: the two refund tables, shop_write_refund, the amount functions, the send lists (newest definitions) and this
 * file. Stubbed, said so: shop_orders, gift_cards and profiles reduced to the columns read; the two-charge helpers
 * answer "one charge" (a gift on a two-charge order is refused at checkout).
 */
import os from "node:os";
import { readFileSync, readdirSync } from "node:fs";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG_DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const FILE = "20261221210907_shops_refund_gift_share.sql";
const THIS = process.env.MIGRATION_PATH ?? MIG_DIR + FILE;
const skip = process.env.NEW_MIGRATION === "skip";
let failures = 0;
const check = (ok, name, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${!ok && detail ? `  (${detail})` : ""}`); if (!ok) failures++; };
const U = (n) => `3c073c07-0000-0000-0000-${String(n).padStart(12, "0")}`;
const BUYER = U(1), SELLER = U(2), DONOR = U(3);

const files = readdirSync(MIG_DIR).filter((f) => f.endsWith(".sql") && f < FILE).sort();
/** The newest definition of a function before this file. */
function oldFn(name) {
  for (const f of [...files].reverse()) {
    const t = readFileSync(MIG_DIR + f, "utf8");
    const s = t.lastIndexOf(`CREATE OR REPLACE FUNCTION public.${name}(`);
    if (s < 0) continue;
    const tag = t.slice(s).match(/\nAS (\$[a-z_]*\$)/)[1];
    const open = t.indexOf(`\nAS ${tag}`, s) + 4 + tag.length;
    return t.slice(s, t.indexOf(`\n${tag}`, open) + 1 + tag.length) + ";";
  }
  throw new Error(`no definition of ${name}`);
}
function table(file, name) {
  const t = readFileSync(MIG_DIR + file, "utf8");
  const s = t.indexOf(`CREATE TABLE IF NOT EXISTS public.${name} (`);
  return t.slice(s, t.indexOf("\n);", s) + 3);
}
const db = new PGlite();
await db.exec(`
SET check_function_bodies = off;
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO anon, authenticated, service_role;
CREATE TABLE public.shop_orders (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), shop_id uuid, buyer_id uuid, seller_id uuid, status text,
  fulfillment text NOT NULL DEFAULT 'pickup', captured_at timestamptz DEFAULT now(), stripe_payment_intent_id text,
  stripe_checkout_session_id text, payment_livemode boolean DEFAULT true, total_cents integer, tax_cents integer DEFAULT 0,
  card_fee_cents integer, balance_cents integer DEFAULT 0, deposit_cents integer DEFAULT 0, balance_card_fee_cents integer,
  delivery_cents integer DEFAULT 0, setup_fee_cents integer NOT NULL DEFAULT 0, setup_fee_state text,
  gift_cents integer NOT NULL DEFAULT 0, gift_card_id uuid);
CREATE TABLE public.profiles (user_id uuid PRIMARY KEY, onboarding_fee_paid boolean, onboarding_fee_charged_at timestamptz);
CREATE TABLE public.gift_cards (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), donor_id uuid, recipient_id uuid, recipient_email text,
  amount numeric NOT NULL, status text NOT NULL, payment_status text, category text, message text, occasion text, design_id text,
  parent_credit_id uuid, shop_order_id uuid, expires_at timestamptz, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE public.declutter_seller_fee_debts (seller_id uuid, shop_refund_id uuid UNIQUE, amount_cents integer, remaining_cents integer);
CREATE TABLE public.shop_cottage_sales (source_ref uuid);
CREATE FUNCTION public.shop_order_balance_open(o public.shop_orders) RETURNS boolean LANGUAGE sql AS 'SELECT false';
CREATE FUNCTION public.shop_order_two_charges(o public.shop_orders) RETURNS boolean LANGUAGE sql AS 'SELECT false';
CREATE FUNCTION public.shop_delivery_reserved_cents(p uuid) RETURNS integer LANGUAGE plpgsql AS
  'BEGIN RETURN COALESCE((SELECT sum(refund_cents) FROM public.shop_delivery_refunds WHERE order_id = p), 0); END';
CREATE FUNCTION public.shop_order_unaccounted_hand_refund(uuid) RETURNS boolean LANGUAGE sql AS 'SELECT false';
${["shop_refund_fee_policy", "shop_refund_tax_kept", "shop_refund_tax_kept_on_base", "declutter_card_fee_estimate", "declutter_card_fee_left"].map(oldFn).join("\n")}
${table("20261019071055_shops_refunds_cancels_strikes.sql", "shop_refunds")}
${table("20261106194913_shops_helpr_delivery.sql", "shop_delivery_refunds")}
ALTER TABLE public.shop_refunds ADD COLUMN IF NOT EXISTS setup_fee_refund_cents integer NOT NULL DEFAULT 0;
ALTER TABLE public.shop_refunds ADD COLUMN IF NOT EXISTS taxed_base_cents integer;
ALTER TABLE public.shop_refunds ADD COLUMN IF NOT EXISTS settled_by_hand_cents integer;
ALTER TABLE public.shop_refunds ADD COLUMN IF NOT EXISTS reversals integer NOT NULL DEFAULT 0;
ALTER TABLE public.shop_delivery_refunds ADD COLUMN IF NOT EXISTS reversals integer NOT NULL DEFAULT 0;
${["shop_refund_amounts", "shop_write_refund", "shop_delivery_refund", "shop_refund_to_send", "shop_refunds_due", "shop_delivery_refunds_due", "shop_order_refunds_recorded_cents"].map(oldFn).join("\n")}
INSERT INTO public.profiles VALUES ('${BUYER}', true, now());
`);
// The S035 migration widened the amount CHECK for the setup fee; the tables' own first form knows no such column.
await db.exec(`ALTER TABLE public.shop_refunds DROP CONSTRAINT IF EXISTS shop_refunds_amount;
ALTER TABLE public.shop_refunds ADD CONSTRAINT shop_refunds_amount
  CHECK (refund_cents = paid_cents - kept_cents - tax_kept_cents + setup_fee_refund_cents AND refund_cents > 0);`);
const q = async (s) => (await db.query(s)).rows;
const one = async (s) => (await q(s))[0];
let n = 0;
async function order({ gift = 0, total = 5000, fee = "NULL", setup = 0, delivery = 0, credit = true, tax = 0 } = {}) {
  const id = (await one(`INSERT INTO public.shop_orders (buyer_id, seller_id, status, stripe_payment_intent_id, total_cents, tax_cents, card_fee_cents,
      setup_fee_cents, setup_fee_state, delivery_cents, fulfillment, gift_cents)
    VALUES ('${BUYER}', '${SELLER}', 'accepted', 'pi_${++n}', ${total}, ${tax}, ${fee}, ${setup}, ${setup ? "'claimed'" : "NULL"},
      ${delivery}, ${delivery ? "'helpr_delivers'" : "'pickup'"}, ${gift}) RETURNING id`)).id;
  if (gift && credit) {
    await db.exec(`WITH g AS (INSERT INTO public.gift_cards (donor_id, recipient_id, amount, status, payment_status, category, shop_order_id, expires_at)
        VALUES ('${DONOR}', '${BUYER}', ${gift} / 100.0, 'redeemed', 'paid', 'any', '${id}', now() + interval '1 day') RETURNING id)
      UPDATE public.shop_orders SET gift_card_id = g.id FROM g WHERE shop_orders.id = '${id}'`);
  }
  return id;
}
const write = async (id, reason) => { try { return await one(`SELECT * FROM public.shop_write_refund('${id}', '${reason}', NULL)`); } catch (e) { return { error: e.message }; } };
const send = (id) => one(`SELECT refund_cents FROM public.shop_refund_to_send('${id}')`);
const back = async (id) => skip ? [] : (await q(`SELECT amount::float8 AS amount, status, payment_status, recipient_id, expires_at, parent_credit_id FROM public.gift_cards WHERE restored_from_shop_order_id = '${id}' ORDER BY amount`));
const recorded = async (id) => (await one(`SELECT public.shop_order_refunds_recorded_cents('${id}') AS c`)).c;

// (7) card-only orders, read before this file and after it.
const plain = [];
for (const o of [{}, { fee: 175 }, { tax: 400 }, { setup: 200, fee: 175 }, { total: 63, fee: 30 }, { delivery: 900 }]) {
  const id = await order(o);
  for (const why of ["buyer_cancelled", "shop_cancelled", "problem_our_mistake"]) plain.push([id, why]);
}
const readPlain = async () => JSON.stringify(await Promise.all(plain.map(([id, why]) => one(`SELECT * FROM public.shop_refund_amounts('${id}', '${why}')`))));
const before = await readPlain();
if (!skip) {
  const mig = readFileSync(THIS, "utf8");
  for (let k = 1; k <= 3; k++) {
    try { await db.exec(mig); check(true, `replays (${k} of 3)`); } catch (e) { check(false, `replays (${k} of 3)`, e.message); }
  }
}
try {
  check((await readPlain()) === before && before.includes('"refund_cents":5200'), "card-only orders: every amount is exactly what it was");
  const c = await order({ fee: 175 });
  const rc = await write(c, "shop_cancelled");
  check((await send(rc.id)).refund_cents === 5000 && (rc.gift_refund_cents ?? 0) === 0 && rc.status === "pending",
    "card-only: the whole refund goes to the card, nothing to a gift balance", JSON.stringify(rc));

  // (1) $50 order, $20 gift, $30 on the card, plus a $2 setup fee on the card.
  const a = await order({ gift: 2000, setup: 200 });
  const ra = await write(a, "shop_cancelled");
  const sa = await send(ra.id);
  check(ra.refund_cents === 5200 && sa?.refund_cents === 3200, "full refund of a mixed order: Stripe is asked for the $32 the card paid, never the $52", JSON.stringify([ra, sa]));
  const ga = await back(a);
  check(ga.length === 1 && ga[0].amount === 20 && ga[0].status === "sent" && ga[0].payment_status === "paid" && ga[0].recipient_id === BUYER && ga[0].expires_at === null && ga[0].parent_credit_id !== null,
    "the $20 gift is back on the buyer's gift balance, with no expiry", JSON.stringify(ga));
  // The sweep waits two minutes for the tap to send its own refund.
  await q(`UPDATE public.shop_refunds SET created_at = now() - interval '5 minutes' WHERE id = '${ra.id}'`);
  const due = await q(`SELECT refund_id, refund_cents FROM public.shop_refunds_due(50)`);
  check(due.find((d) => d.refund_id === ra.id)?.refund_cents === 3200, "the money step's list says the same card part", JSON.stringify(due));
  // Stripe answered: only the card part is on the charge.
  await q(`UPDATE public.shop_refunds SET status = 'succeeded', stripe_refund_id = 're_mixed', executed_at = now() WHERE id = '${ra.id}'`);
  check((await recorded(a)) === 3200, "the refunds recorded on the charge leave the gift out", String(await recorded(a)));

  // (2) the buyer's own cancel: the fee is on the $30 the card paid.
  const b = await order({ gift: 2000 });
  const rb = await write(b, "buyer_cancelled");
  const est = (await one(`SELECT public.declutter_card_fee_estimate(3000) AS f`)).f;
  const sb = await send(rb.id);
  check(rb.kept_cents === est && sb?.refund_cents === 3000 - est && (await back(b))[0]?.amount === 20,
    "the buyer's cancel keeps the card fee of the $30 card charge, out of the card part; the gift goes back whole", JSON.stringify([rb.kept_cents, est, sb]));

  // (3) the $9 delivery first, then the order: $20 gift given back once.
  const d = await order({ gift: 2000, delivery: 900 });
  const did = (await one(`SELECT public.shop_delivery_refund('${d}', 'no_helpr') AS id`)).id;
  const dr = await one(`SELECT * FROM public.shop_delivery_refunds WHERE id = '${did}'`);
  const ddue = await q(`SELECT * FROM public.shop_delivery_refunds_due(50)`);
  // (4) all of it from the gift: done, never sent.
  check(dr.status === "succeeded" && dr.executed_at !== null && dr.gift_refund_cents === 900 && !ddue.some((x) => x.refund_id === did),
    "a refund the gift covers is done at once and never sent to Stripe", JSON.stringify(dr));
  const rd = await write(d, "shop_cancelled");
  const sd = await send(rd.id);
  const gd = await back(d);
  check(rd.refund_cents === 4100 && sd?.refund_cents === 3000 && gd.map((g) => g.amount).join() === "9,11",
    "delivery then order: the gift comes back once ($9 + $11) and the card gets its $30", JSON.stringify([rd.refund_cents, sd, gd]));

  // (6)
  const m = await order({ gift: 2000, credit: false });
  const rm = await write(m, "shop_cancelled");
  check(/gift_credit_missing/.test(rm.error ?? ""), "no gift card to give it back to: the refund is refused, not half done", JSON.stringify(rm));
  if (!skip) {
    const net = async (id) => (await one(`SELECT greatest(gift_cents - public.shop_order_gift_refunded_cents(id), 0) AS c FROM public.shop_orders WHERE id = '${id}'`)).c;
    // (5)
    const p = await order({ gift: 2000 });
    check((await net(p)) === 2000 && (await net(a)) === 0, "the payout's gift is what the refunds have not given back");
    check(/shop_order_gift_refunded_cents\(o\.id\)/.test((await one(`SELECT prosrc FROM pg_proc WHERE proname = 'shop_payouts_due'`)).prosrc), "shop_payouts_due reads that net");
    const w = await order({ fee: 175 });
    await db.exec(`INSERT INTO public.shop_refunds (order_id, stripe_payment_intent_id, reason, fee_policy, paid_cents, tax_cents, card_fee_cents, kept_cents, tax_kept_cents, refund_cents, gift_refund_cents)
      VALUES ('${w}', 'pi_w', 'shop_cancelled', 'full_shop_pays_fee', 5000, 0, 175, 0, 0, 5000, 5000)`);
    check((await one(`SELECT gift_refund_cents AS c FROM public.shop_refunds WHERE order_id = '${w}'`)).c === 0, "a writer cannot name a gift share: the trigger figures it");
    let bad = null;
    try { await db.exec(`UPDATE public.shop_refunds SET status = 'succeeded' WHERE order_id = '${w}'`); } catch (e) { bad = e.message; }
    check(/shop_refunds_succeeded/.test(bad ?? ""), "a card refund still cannot be 'succeeded' without its Stripe refund", bad ?? "allowed");
    let twice = null;
    try { await db.exec(`INSERT INTO public.gift_cards (amount, status, restored_shop_refund_key) VALUES (20, 'sent', 'shop_refund:${ra.id}')`); } catch (e) { twice = e.message; }
    check(/gift_cards_restored_shop_refund_once/.test(twice ?? ""), "one gift card per refund, ever", twice ?? "allowed");
    const open = await q(`SELECT p.proname, r.rolname FROM pg_proc p, pg_roles r WHERE p.proname IN ('shop_refund_split_gift','shop_refund_restore_gift','shop_order_gift_refunded_cents')
      AND r.rolname IN ('anon','authenticated') AND has_function_privilege(r.rolname, p.oid, 'EXECUTE')`);
    check(open.length === 0, "no member can call the three helpers", JSON.stringify(open));
  }
} catch (e) { check(false, `threw: ${e.message}`); }
console.log(failures ? `\n${failures} FAIL` : "\nALL PASS");
process.exit(failures ? 1 : 0);
