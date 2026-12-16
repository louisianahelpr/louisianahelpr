#!/usr/bin/env node
/**
 * DEC-238 (owner Q16 pick A, 2026-12-15): an admin refund after the handover never tells a buyer who never got the
 * item to give it back, and an item the buyer still has comes back through the return steps.
 *   (1) "not as described", item with the buyer, a request sent to the team: deciding "refund the buyer" refunds
 *       nothing yet; the request is 'returning' with the decision's reason; both sides are told the steps.
 *   (2) the seller's "I got it back": the refund goes out under the decision's reason (not_as_described), and the
 *       buyer's notice says the seller has the item back, never "give it back".
 *   (3) a problem reported with no request: a request is made in 'returning'; at the deadline the sweep refunds it
 *       (never back to the team), with no give-back sentence.
 *   (4) "never got it" (request reason not_received, declined, then to the team): refunded at once, no give-back line.
 *   (5) the buyer already dropped it off with a photo: refunded at once; the notice says the seller has it back.
 *   (6) the seller's own returns at the deadline still go to the team.
 *   (7) review MUST-FIX: while the team's return is pending the seller is NOT paid (declutter_sale_final reads the
 *       'returning' request before the decided problem, so declutter_payouts_due leaves the payout out and the payout
 *       run sends nothing); the refund then goes out on "I got it back" (2) or at the 72-hour sweep (3), never
 *       payout_already_sent. Once the refund is agreed the hold ends.
 *
 *   node src/test/pglite/declutterAdminRefundReturn.pglite.mjs                     # all PASS
 *   NEW_MIGRATION=skip node src/test/pglite/declutterAdminRefundReturn.pglite.mjs  # RED: the previous definitions
 *
 * Real: declutter_admin_decide_problem, declutter_refund_after_handover, declutter_refund_item_returned and
 * declutter_refund_request_sweep, newest definitions (this file applied 3x; skip = the definitions before it). The
 * payout checks are real too, newest definitions: declutter_payout_unsent, declutter_sale_decided, declutter_sale_final,
 * declutter_payouts_due, declutter_order_refunds_recorded_cents.
 * Stubbed, said so: tables reduced to the columns read; the money helpers (declutter_record_refund records a row with
 * the reason; fee, gift, rebook and delivery helpers return fixed values; declutter_order_gift_net_cents 0, a column
 * only); notices recorded; the payout run (declutter-money) is stood in for by payoutRun(): every row
 * declutter_payouts_due returns is marked sent the way a transfer leaves it. pglite from ~/.lh-pglite.
 */
import os from "node:os";
import { readFileSync, readdirSync } from "node:fs";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG_DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const THIS = "20261215195408_declutter_admin_refund_uses_return_steps.sql";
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
const U = (n) => `dec23800-0000-0000-0000-${String(n).padStart(12, "0")}`;
const ADMIN = U(900);

const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT NULLIF(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
CREATE TABLE public.declutter_orders (id uuid PRIMARY KEY, status text, buyer_id uuid, seller_id uuid, stripe_payment_intent_id text,
  gift_cents integer DEFAULT 0, total_cents integer, items_cents integer, tax_cents integer DEFAULT 0, card_fee_cents integer DEFAULT 0,
  handover text DEFAULT 'pickup_home', delivery_cents integer DEFAULT 0, setup_fee_cents integer DEFAULT 0, paid_with text DEFAULT 'card',
  is_seed boolean DEFAULT false, handed_over_at timestamptz, setup_fee_state text);
CREATE TABLE public.declutter_items (id uuid PRIMARY KEY, title text, status text, updated_at timestamptz);
CREATE TABLE public.declutter_cart_items (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), item_id uuid, order_id uuid, status text);
CREATE TABLE public.declutter_refunds (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid, stripe_payment_intent_id text,
  reason text, fee_policy text, paid_cents integer, card_fee_cents integer, kept_cents integer, refund_cents integer, gift_refund_cents integer DEFAULT 0,
  status text DEFAULT 'succeeded');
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
  returned_photo_path text, return_spot_unchecked boolean NOT NULL DEFAULT false, created_at timestamptz NOT NULL DEFAULT now(),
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
CREATE FUNCTION public.declutter_delivery_reserved_cents(p uuid) RETURNS integer LANGUAGE sql AS $$ SELECT 0 $$;
CREATE FUNCTION public.declutter_shipping_reserved_cents(p uuid) RETURNS integer LANGUAGE sql AS $$ SELECT 0 $$;
CREATE FUNCTION public.declutter_seller_out(p uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
CREATE FUNCTION public.declutter_refund_gift_split(p uuid, c integer) RETURNS integer LANGUAGE sql AS $$ SELECT 0 $$;
CREATE FUNCTION public.declutter_card_fee_left(a integer, b integer, c integer) RETURNS integer LANGUAGE sql AS $$ SELECT 0 $$;
CREATE FUNCTION public.declutter_record_refund(p_order uuid, p_pi text, p_reason text, p_paid integer, p_fee integer) RETURNS uuid
  LANGUAGE sql AS $$ INSERT INTO public.declutter_refunds (order_id, stripe_payment_intent_id, reason, fee_policy, paid_cents, refund_cents)
    VALUES (p_order, p_pi, p_reason, 'full', p_paid, p_paid) RETURNING id $$;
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
for (const fn of ["declutter_payout_unsent", "declutter_sale_decided", "declutter_sale_final", "declutter_order_refunds_recorded_cents",
  "declutter_payouts_due",
  "declutter_admin_decide_problem", "declutter_refund_after_handover", "declutter_refund_item_returned", "declutter_refund_request_sweep"]) {
  await db.exec(definitionBefore(fn, THIS));
}
if (!skip) {
  // The table stub has no admin_refund_reason; the migration's ALTER adds it. Applied 3x for replay-safety.
  for (let k = 1; k <= 3; k++) await db.exec(readFileSync(MIG_DIR + THIS, "utf8").replace(/^(REVOKE|GRANT)[^\n]*\n/gm, ""));
}

const q = async (s, p = []) => (await db.query(s, p)).rows;
const as = async (uid, fn) => { await db.exec(`SET request.jwt.claim.sub = '${uid}'`); try { return await fn(); } catch (e) { return { error: e.message }; } finally { await db.exec(`RESET request.jwt.claim.sub`); } };
let n = 0;
async function sale({ problemReason, request }) {
  n += 1;
  const o = U(n), b = U(100 + n), s = U(200 + n), item = U(300 + n), prob = U(400 + n);
  // Handed over 2 days ago: the buyer's 24 hours are long past, so only the problem and the request hold the payout.
  await q(`INSERT INTO public.declutter_orders (id, status, buyer_id, seller_id, stripe_payment_intent_id, total_cents, items_cents, handed_over_at)
    VALUES ($1, 'handed_over', $2, $3, 'pi_' || $4, 2500, 2500, now() - interval '2 days')`, [o, b, s, String(n)]);
  await q(`INSERT INTO public.declutter_payouts (order_id, seller_id, amount_cents) VALUES ($1, $2, 2300)`, [o, s]);
  await q(`INSERT INTO public.declutter_items VALUES ($1, 'Oak chair', 'completed', now())`, [item]);
  await q(`INSERT INTO public.declutter_cart_items (item_id, order_id, status) VALUES ($1, $2, 'paid')`, [item, o]);
  await q(`INSERT INTO public.declutter_problems (id, order_id, reason, reporter_side, reporter_id) VALUES ($1, $2, $3, 'buyer', $4)`, [prob, o, problemReason, b]);
  if (request) {
    await q(`INSERT INTO public.declutter_refund_requests (order_id, reason, note, status, answer_by, problem_id, return_way, return_day, return_photo_path, return_dropped_off_at,
      return_agreed_at, return_by)
      VALUES ($1, $2, 'x', $3, now(), $4, $5, $6, $7, $8, $9, $10)`,
      [o, request.reason, request.status ?? "to_admin", prob, request.way ?? null, request.day ?? null, request.photo ?? null, request.dropped ?? null,
       request.agreed ?? null, request.by ?? null]);
  }
  return { o, b, s, prob };
}
const decide = (x, fault = "seller") => as(ADMIN, async () => (await q(`SELECT public.declutter_admin_decide_problem($1, 'refund_buyer', $2, false, 'n', false, NULL) AS r`, [x.prob, fault]))[0].r);
const refunds = (o) => q(`SELECT reason FROM public.declutter_refunds WHERE order_id = $1`, [o]);
const req = async (o) => (await q(`SELECT * FROM public.declutter_refund_requests WHERE order_id = $1`, [o]))[0];
const told = async (u) => (await q(`SELECT message FROM public.notices WHERE user_id = $1`, [u])).map((r) => r.message).join(" | ");
const GIVE_BACK = /give the item back|gives the item back/i;
const isFinal = async (o) => (await q(`SELECT public.declutter_sale_final($1) AS v`, [o]))[0].v;
const isDue = async (o) => (await q(`SELECT 1 FROM public.declutter_payouts_due(100) d WHERE d.order_id = $1`, [o])).length > 0;
/** Stands in for declutter-money's payout run: every payout the queue offers is sent (a transfer id, one attempt). */
async function payoutRun() {
  for (const d of await q(`SELECT payout_id FROM public.declutter_payouts_due(100)`)) {
    await q(`UPDATE public.declutter_payouts SET status = 'succeeded', stripe_transfer_id = 'tr_' || left(id::text, 8), attempts = attempts + 1 WHERE id = $1`, [d.payout_id]);
  }
}
const paid = async (o) => (await q(`SELECT stripe_transfer_id FROM public.declutter_payouts WHERE order_id = $1`, [o]))[0]?.stripe_transfer_id != null;

// (1) + (2)
const a = await sale({ problemReason: "not_as_described", request: { reason: "not_as_described" } });
const ra = await decide(a);
const rqa = await req(a.o);
check(!ra?.error && (await refunds(a.o)).length === 0 && rqa?.status === "returning" && rqa?.admin_refund_reason === "not_as_described" && rqa?.return_by != null,
  "(1) an item the buyer still has: nothing refunded yet, the request waits for the item", JSON.stringify({ ra, rqa: rqa && { s: rqa.status, r: rqa.admin_refund_reason }, refunds: await refunds(a.o) }));
check(/Give the item back to the seller/.test(await told(a.b)) && /I got it back/.test(await told(a.s)), "(1) both sides are told the return steps");
const finalA = await isFinal(a.o), dueA = await isDue(a.o);
await payoutRun();
check(finalA === false && dueA === false && !(await paid(a.o)),
  "(7) while the team's return is pending the sale is not final and the seller is not paid", JSON.stringify({ finalA, dueA, paid: await paid(a.o) }));
const back = await as(a.s, async () => (await q(`SELECT public.declutter_refund_item_returned($1, NULL) AS r`, [rqa?.id]))[0].r);
const rfa = await refunds(a.o);
check(!back?.error && rfa.length === 1 && rfa[0].reason === "not_as_described" && (await req(a.o))?.status === "agreed",
  "(2) I got it back refunds under the team's reason", JSON.stringify({ back, rfa }));
const buyerA = (await q(`SELECT message FROM public.notices WHERE user_id = $1 AND message LIKE '$%'`, [a.b]))[0]?.message ?? "";
check(/The seller has the item back\./.test(buyerA) && !GIVE_BACK.test(buyerA), "(2) the refund notice says the seller has it back", buyerA);
check(await isFinal(a.o) === true, "(7) once the refund is agreed the hold ends (the sale reads final again)");

// (3) no request: one is made; the deadline refunds it.
const c = await sale({ problemReason: "damaged", request: null });
const rc = await decide(c, "none");
const rqc = await req(c.o);
check(!rc?.error && rqc?.status === "returning" && rqc?.admin_refund_reason === "admin_no_fault" && rqc?.problem_id === c.prob && (await refunds(c.o)).length === 0,
  "(3) a problem with no request: a returning request is made", JSON.stringify({ rc, rqc }));
const finalC = await isFinal(c.o);
await payoutRun();
check(finalC === false && !(await paid(c.o)), "(7) the made request holds the payout too", JSON.stringify({ finalC, paid: await paid(c.o) }));
await q(`UPDATE public.declutter_refund_requests SET return_by = now() - interval '1 minute' WHERE order_id = $1`, [c.o]);
const sw = (await q(`SELECT public.declutter_refund_request_sweep() AS r`).catch((e) => [{ r: { error: e.message } }]))[0].r;
const rfc = await refunds(c.o);
check(rfc.length === 1 && rfc[0].reason === "admin_no_fault" && (await req(c.o))?.status === "agreed" && (await q(`SELECT 1 FROM public.to_admin_calls t JOIN public.declutter_refund_requests r ON r.id = t.request_id WHERE r.order_id = $1`, [c.o])).length === 0,
  "(3) at the deadline the team's return is refunded, never sent back to the team", JSON.stringify({ sw, rfc }));
const buyerC = (await q(`SELECT message FROM public.notices WHERE user_id = $1 AND message LIKE '$%'`, [c.b]))[0]?.message ?? "";
check(buyerC !== "" && !GIVE_BACK.test(buyerC), "(3) the deadline refund never asks for the item back", buyerC);

// (4) never got it.
const d = await sale({ problemReason: "not_received", request: { reason: "not_received" } });
const rd = await decide(d);
const allD = await told(d.b) + " | " + await told(d.s);
check(!rd?.error && (await refunds(d.o)).length === 1 && !GIVE_BACK.test(allD), "(4) never got it: refunded at once, nobody is told to give it back", allD);

// (5) already dropped off with a photo (problem reason not_as_described).
const e = await sale({ problemReason: "not_as_described", request: { reason: "not_as_described", way: "drop_off", day: "2026-12-10", photo: "p.jpg", dropped: "2026-12-11" } });
const re = await decide(e);
const buyerE = (await q(`SELECT message FROM public.notices WHERE user_id = $1 AND message LIKE '$%'`, [e.b]))[0]?.message ?? "";
check(!re?.error && (await refunds(e.o)).length === 1 && /The seller has the item back\./.test(buyerE) && !GIVE_BACK.test(buyerE),
  "(5) already brought back: refunded at once, and told the seller has it", JSON.stringify({ re, buyerE }));

// (6) the seller's own return at its deadline still goes to the team.
const f = await sale({ problemReason: "other", request: { reason: "damaged", status: "returning", agreed: "2026-12-01", by: "2026-12-02" } });
await q(`SELECT public.declutter_refund_request_sweep()`).catch(() => null);
check((await req(f.o))?.status === "to_admin" && (await refunds(f.o)).length === 0, "(6) the seller's own return at its deadline still goes to the team");

console.log(failures ? `\n${failures} FAILED` : "\nall PASS");
process.exit(failures ? 1 : 0);
