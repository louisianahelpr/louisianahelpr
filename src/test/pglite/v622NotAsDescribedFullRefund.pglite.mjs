#!/usr/bin/env node
/**
 * V-622 (owner, 2026-12-22): "a Declutter buyer whose item is not as described gets everything back and the seller
 * covers it". The money, end to end, when the SELLER agrees and taps "I got it back":
 *   (1) not as described: the buyer gets every cent they paid; the seller owes the card cost, once, and is told.
 *   (2) the amount shown on the way (declutter_full_refund_cents) is what is sent, before and after.
 *   (3) a second tap changes nothing: one refund, one debt.
 *   (4) damaged is unchanged: the card cost stays out of the refund, no debt.
 *   (5) our team's reason still wins over the buyer's: admin_no_fault keeps the card cost, not_as_described does not.
 *   (6) a Helpr-delivery order: the delivery a Helpr made stays paid, everything else goes back.
 *   (7) the card fee not known yet: the debt is booked from the estimate and says so.
 *   (8) only the seller can confirm the item is back.
 *   (9) a request settled under the old rule still reads as refunded in full.
 *   (10) one our team settled at once as nobody's fault (the reason is only on the refund) still reads as refunded in full.
 *
 *   node src/test/pglite/v622NotAsDescribedFullRefund.pglite.mjs                     # all PASS
 *   NEW_MIGRATION=skip node src/test/pglite/v622NotAsDescribedFullRefund.pglite.mjs  # RED: the previous definitions
 *
 * Real, newest definitions: declutter_refund_item_returned, declutter_full_refund_cents, declutter_refund_after_handover,
 * declutter_record_refund, declutter_card_fee_left, declutter_card_fee_estimate (this migration applied 3x).
 * Stubbed, said so: tables reduced to the columns read; gift, rebook, strike and photo helpers return fixed values;
 * the delivery kept is a column on the order; notices recorded. pglite from ~/.lh-pglite.
 */
import os from "node:os";
import { readFileSync, readdirSync } from "node:fs";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG_DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const THIS = "20261222200400_v622_not_as_described_full_refund.sql";
const skip = process.env.NEW_MIGRATION === "skip";

function definitionBefore(name, before) {
  let last = null;
  for (const f of readdirSync(MIG_DIR).filter((x) => x.endsWith(".sql") && x < before).sort()) {
    const sql = readFileSync(MIG_DIR + f, "utf8");
    const head = new RegExp(`CREATE\\s+(?:OR\\s+REPLACE\\s+)?FUNCTION\\s+public\\.${name}\\s*\\(`, "gi");
    for (const m of sql.matchAll(head)) {
      const rest = sql.slice(m.index);
      const tag = /\bAS\s+(\$\w*\$)/i.exec(rest);
      const end = rest.indexOf(tag[1], tag.index + tag[0].length);
      last = rest.slice(0, end + tag[1].length) + ";";
    }
  }
  if (!last) throw new Error(`no definition of ${name} before ${before}`);
  return last;
}
let failures = 0;
const check = (ok, name, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${!ok && detail ? `  (${detail})` : ""}`); if (!ok) failures++; };
const U = (n) => `00062200-0000-0000-0000-${String(n).padStart(12, "0")}`;
const ADMIN = U(900);

const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT NULLIF(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
CREATE TABLE public.declutter_orders (id uuid PRIMARY KEY, status text, buyer_id uuid, seller_id uuid, stripe_payment_intent_id text,
  gift_cents integer DEFAULT 0, total_cents integer, items_cents integer, tax_cents integer DEFAULT 0, card_fee_cents integer DEFAULT 0,
  handover text DEFAULT 'pickup_home', delivery_cents integer DEFAULT 0, setup_fee_cents integer DEFAULT 0, paid_with text DEFAULT 'card',
  is_seed boolean DEFAULT false, handed_over_at timestamptz, setup_fee_state text, premium_cents integer DEFAULT 0, shipping_cents integer DEFAULT 0, kept integer DEFAULT 0);
CREATE TABLE public.declutter_items (id uuid PRIMARY KEY, title text, status text, updated_at timestamptz);
CREATE TABLE public.declutter_cart_items (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), item_id uuid, order_id uuid, status text);
CREATE TABLE public.declutter_refunds (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid, stripe_payment_intent_id text UNIQUE,
  reason text, fee_policy text, paid_cents integer, card_fee_cents integer, kept_cents integer, refund_cents integer, gift_refund_cents integer DEFAULT 0,
  status text DEFAULT 'succeeded');
CREATE TABLE public.declutter_seller_fee_debts (seller_id uuid, refund_id uuid UNIQUE, amount_cents integer, remaining_cents integer, fee_estimated boolean);
CREATE TABLE public.declutter_payouts (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid, seller_id uuid, amount_cents integer,
  status text NOT NULL DEFAULT 'pending', stripe_transfer_id text, attempts integer NOT NULL DEFAULT 0,
  next_attempt_at timestamptz NOT NULL DEFAULT now() - interval '1 hour', review_held_at timestamptz);
CREATE TABLE public.payout_send_marks (payout_kind text, payout_id uuid);
CREATE TABLE public.declutter_manager_payouts (id uuid, order_id uuid, status text, stripe_transfer_id text, attempts integer);
CREATE TABLE public.declutter_handovers (order_id uuid, confirmed_by text);
CREATE TABLE public.declutter_delivery_refunds (order_id uuid, stripe_payment_intent_id text, refund_cents integer, gift_refund_cents integer, status text);
CREATE TABLE public.profiles (user_id uuid, stripe_account_id text);
CREATE FUNCTION public.declutter_order_gift_net_cents(p uuid) RETURNS integer LANGUAGE sql AS $$ SELECT 0 $$;
CREATE TABLE public.declutter_problems (id uuid PRIMARY KEY, order_id uuid, reason text, status text DEFAULT 'open', reporter_side text,
  reporter_id uuid, decision text, fault text, strike_given boolean, admin_note text, decided_by uuid, decided_at timestamptz);
CREATE TABLE public.declutter_refund_requests (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid NOT NULL UNIQUE,
  reason text NOT NULL, note text NOT NULL, status text NOT NULL DEFAULT 'open', answer_by timestamptz NOT NULL, offer_cents integer,
  offered_at timestamptz, offer_answer_by timestamptz, declined_at timestamptz, return_agreed_at timestamptz, return_by timestamptz,
  returned_at timestamptz, settled_at timestamptz, refund_id uuid, problem_id uuid, is_seed boolean NOT NULL DEFAULT false,
  return_way text, return_day date, return_at timestamptz, return_photo_path text, return_dropped_off_at timestamptz,
  returned_photo_path text, admin_refund_reason text, return_spot_unchecked boolean NOT NULL DEFAULT false, created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT r CHECK ((status = 'returning') <= (return_agreed_at IS NOT NULL AND return_by IS NOT NULL)),
  CONSTRAINT a CHECK ((status = 'agreed') <= (refund_id IS NOT NULL AND settled_at IS NOT NULL)));
CREATE TABLE public.declutter_order_deliveries (order_id uuid, task_id uuid);
CREATE TABLE public.helpr_tasks (id uuid, status text, helpr_id uuid, released_helpr_id uuid, stuck_at timestamptz, title text);
CREATE TABLE public.admin_audit_log (admin_id uuid, action text, target_type text, target_id text, details jsonb);
CREATE TABLE public.notices (user_id uuid, title text, message text);
CREATE TABLE public.to_admin_calls (request_id uuid, why text);
CREATE FUNCTION public.has_role(u uuid, r text) RETURNS boolean LANGUAGE sql AS $$ SELECT u = '${ADMIN}'::uuid $$;
CREATE FUNCTION public.is_caller_banned() RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
CREATE FUNCTION public.require_feature(f text) RETURNS void LANGUAGE sql AS $$ SELECT $$;
CREATE FUNCTION public.declutter_lock_order(p uuid) RETURNS public.declutter_orders LANGUAGE sql AS $$ SELECT * FROM public.declutter_orders WHERE id = p FOR UPDATE $$;
CREATE FUNCTION public.declutter_order_side(b uuid, s uuid, u uuid) RETURNS text LANGUAGE sql AS $$ SELECT CASE WHEN u = b THEN 'buyer' WHEN u = s THEN 'seller' END $$;
CREATE FUNCTION public.declutter_delivery_reserved_cents(p uuid) RETURNS integer LANGUAGE sql AS $$ SELECT kept FROM public.declutter_orders WHERE id = p $$;
CREATE FUNCTION public.declutter_shipping_reserved_cents(p uuid) RETURNS integer LANGUAGE sql AS $$ SELECT 0 $$;
CREATE FUNCTION public.declutter_seller_out(p uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
CREATE FUNCTION public.declutter_refund_gift_split(p uuid, c integer) RETURNS integer LANGUAGE sql AS $$ SELECT 0 $$;
CREATE FUNCTION public.declutter_rebook_payout(p uuid, c integer) RETURNS void LANGUAGE sql AS $$ SELECT $$;
CREATE FUNCTION public.declutter_refund_notice_names_gift(r uuid, t text) RETURNS text LANGUAGE sql AS $$ SELECT t $$;
CREATE FUNCTION public.declutter_notify(p_user uuid, p_kind text, p_title text, p_message text, p_link text, p_other uuid DEFAULT NULL)
  RETURNS void LANGUAGE sql AS $$ INSERT INTO public.notices VALUES (p_user, p_title, p_message) $$;
CREATE FUNCTION public.declutter_refund_answer(p uuid) RETURNS jsonb LANGUAGE sql AS $$
  SELECT jsonb_build_object('result', 'refunded', 'refund_id', r.id, 'reason', r.reason, 'refund_cents', r.refund_cents) FROM public.declutter_refunds r WHERE r.id = p $$;
CREATE FUNCTION public.declutter_order_items_named(p uuid) RETURNS text LANGUAGE sql AS $$ SELECT '"Oak chair"' $$;
CREATE FUNCTION public.declutter_give_strike(a uuid, b text, c text, d uuid, e text, f uuid) RETURNS void LANGUAGE sql AS $$ SELECT $$;
CREATE FUNCTION public.declutter_return_photo_ok(a uuid, b uuid, c text) RETURNS boolean LANGUAGE sql AS $$ SELECT true $$;
CREATE FUNCTION public.handover_photo_is_fresh(a text, b text) RETURNS boolean LANGUAGE sql AS $$ SELECT true $$;
CREATE FUNCTION public.declutter_return_backstop_at(r public.declutter_refund_requests) RETURNS timestamptz LANGUAGE sql AS $$ SELECT r.return_by $$;
CREATE FUNCTION public.declutter_refund_request_to_admin(p uuid, why text) RETURNS void LANGUAGE sql AS $$
  INSERT INTO public.to_admin_calls VALUES (p, why); UPDATE public.declutter_refund_requests SET status = 'to_admin' WHERE id = p $$;
CREATE FUNCTION public.log_cron_defect(a text, b text, c text) RETURNS void LANGUAGE plpgsql AS $$ BEGIN RAISE NOTICE 'defect % %', b, c; END $$;
`);
for (const fn of ["declutter_payout_unsent", "declutter_card_fee_estimate", "declutter_card_fee_left", "declutter_record_refund",
  "declutter_refund_after_handover", "declutter_full_refund_cents", "declutter_refund_item_returned"]) {
  await db.exec(definitionBefore(fn, THIS));
}
if (!skip) for (let k = 1; k <= 3; k++) await db.exec(readFileSync(MIG_DIR + THIS, "utf8").replace(/^(REVOKE|GRANT)[^\n]*\n/gm, ""));

const q = async (s, p = []) => (await db.query(s, p)).rows;
const as = async (uid, fn) => { await db.exec(`SET request.jwt.claim.sub = '${uid}'`); try { return await fn(); } catch (e) { return { error: e.message }; } finally { await db.exec(`RESET request.jwt.claim.sub`); } };
let n = 0;
/** A $25 card sale handed over 2 days ago, the seller agreed, the item is on its way back. Card fee 103 cents. */
async function returning(reason, { admin = null, fee = 103, kept = 0 } = {}) {
  n += 1;
  const o = U(n), b = U(100 + n), s = U(200 + n), item = U(300 + n), r = U(500 + n);
  await q(`INSERT INTO public.declutter_orders (id, status, buyer_id, seller_id, stripe_payment_intent_id, total_cents, items_cents, card_fee_cents, kept, handed_over_at)
    VALUES ($1, 'handed_over', $2, $3, 'pi_' || $4, 2500, 2400, $5, $6, now() - interval '2 days')`, [o, b, s, String(n), fee, kept]);
  await q(`INSERT INTO public.declutter_payouts (order_id, seller_id, amount_cents) VALUES ($1, $2, 2400)`, [o, s]);
  await q(`INSERT INTO public.declutter_items VALUES ($1, 'Oak chair', 'completed', now())`, [item]);
  await q(`INSERT INTO public.declutter_cart_items (item_id, order_id, status) VALUES ($1, $2, 'paid')`, [item, o]);
  await q(`INSERT INTO public.declutter_refund_requests (id, order_id, reason, note, status, answer_by, return_agreed_at, return_by, admin_refund_reason)
    VALUES ($1, $2, $3, 'x', 'returning', now(), now(), now() + interval '2 days', $4)`, [r, o, reason, admin]);
  return { o, b, s, r };
}
const gotItBack = (x, who = x.s) => as(who, async () => (await q(`SELECT public.declutter_refund_item_returned($1, NULL) AS r`, [x.r]))[0].r);
const shown = async (x) => (await q(`SELECT public.declutter_full_refund_cents($1) AS c`, [x.o]))[0].c;
const refunds = (x) => q(`SELECT reason, fee_policy, paid_cents, refund_cents FROM public.declutter_refunds WHERE order_id = $1`, [x.o]);
const debts = (x) => q(`SELECT d.amount_cents, d.remaining_cents, d.fee_estimated FROM public.declutter_seller_fee_debts d WHERE d.seller_id = $1`, [x.s]);
const told = async (u) => (await q(`SELECT title || ': ' || message AS m FROM public.notices WHERE user_id = $1`, [u])).map((r) => r.m).join(" | ");

const a = await returning("not_as_described");
const before = await shown(a);
const ra = await gotItBack(a);
const rfa = await refunds(a), da = await debts(a);
check(!ra?.error && rfa.length === 1 && rfa[0].refund_cents === 2500 && rfa[0].paid_cents === 2500,
  "(1) not as described: the buyer gets all $25.00 back", JSON.stringify({ ra, rfa }));
check(da.length === 1 && da[0].amount_cents === 103 && da[0].remaining_cents === 103, "(1) the seller owes the card cost, once", JSON.stringify(da));
check(/You owe from a refund: .*\$1\.03/.test(await told(a.s)), "(1) the seller is told what they owe", await told(a.s));
check(before === 2500 && (await shown(a)) === rfa[0]?.refund_cents, "(2) the amount shown is the amount sent", String(before));
const again = await gotItBack(a);
check(!!again?.error && (await refunds(a)).length === 1 && (await debts(a)).length === 1, "(3) a second tap changes nothing", JSON.stringify(again));

const d = await returning("damaged");
const shownD = await shown(d);
await gotItBack(d);
const rfd = await refunds(d);
check(rfd[0]?.refund_cents === 2397 && shownD === 2397 && (await debts(d)).length === 0, "(4) damaged is unchanged: less the card cost, no debt", JSON.stringify({ rfd, shownD }));

const nf = await returning("not_as_described", { admin: "admin_no_fault" });
const shownNf = await shown(nf);
await gotItBack(nf);
check((await refunds(nf))[0]?.refund_cents === 2397 && shownNf === 2397 && (await debts(nf)).length === 0, "(5) our team's no-fault reason wins", String(shownNf));
const adm = await returning("damaged", { admin: "not_as_described" });
const shownAdm = await shown(adm);
await gotItBack(adm);
check((await refunds(adm))[0]?.refund_cents === 2500 && shownAdm === 2500 && (await debts(adm)).length === 1, "(5) our team's not-as-described gives everything back, and is shown so", String(shownAdm));

const h = await returning("not_as_described", { kept: 500 });
const shownH = await shown(h);
await gotItBack(h);
check((await refunds(h))[0]?.refund_cents === 2000 && shownH === 2000, "(6) the delivery a Helpr made stays paid, the rest goes back", JSON.stringify({ shownH, r: await refunds(h) }));

const e = await returning("not_as_described", { fee: null });
await gotItBack(e);
const de = await debts(e);
check((await refunds(e))[0]?.refund_cents === 2500 && de[0]?.fee_estimated === true && de[0]?.amount_cents === 103, "(7) fee not known yet: booked from the estimate, marked so", JSON.stringify(de));

// One settled before this rule (refund_request_full, less the card cost) still reads as refunded in full.
const old = await returning("not_as_described");
await q(`INSERT INTO public.declutter_refunds (id, order_id, stripe_payment_intent_id, reason, fee_policy, paid_cents, refund_cents) VALUES ($1, $2, 'pi_old', 'refund_request_full', 'keep_card_fee', 2500, 2397)`, [U(600), old.o]);
await q(`UPDATE public.declutter_refund_requests SET status = 'agreed', refund_id = $1, settled_at = now() WHERE id = $2`, [U(600), old.r]);
check((await shown(old)) === 2397, "(9) one settled under the old rule still reads as refunded in full", String(await shown(old)));

// Our team decides after the item is already back: the refund carries admin_no_fault, the request does not.
const team = await returning("not_as_described");
await q(`UPDATE public.declutter_refund_requests SET status = 'to_admin' WHERE id = $1`, [team.r]);
const teamOut = (await q(`SELECT public.declutter_refund_after_handover($1, 'admin_no_fault', NULL) AS r`, [team.o]))[0].r;
await q(`UPDATE public.declutter_refund_requests SET status = 'agreed', refund_id = $1, settled_at = now() WHERE id = $2`, [teamOut.refund_id, team.r]);
const teamSent = (await refunds(team))[0]?.refund_cents;
check(teamSent === 2397 && teamSent >= (await shown(team)), "(10) our team's no-fault refund still reads as refunded in full", JSON.stringify({ teamSent, shown: await shown(team) }));

const w = await returning("not_as_described");
const byBuyer = await gotItBack(w, w.b);
check(!!byBuyer?.error && (await refunds(w)).length === 0, "(8) the buyer cannot confirm it for the seller", JSON.stringify(byBuyer));

console.log(failures ? `\n${failures} FAILED` : "\nall PASS");
process.exit(failures ? 1 : 0);
