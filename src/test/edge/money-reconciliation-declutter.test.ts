/**
 * money-reconciliation, the Declutter section (BDQ-07): sales, Bumps, payouts and refunds against Stripe.
 *
 * THE GAP. The nightly reconciler read Jobs and Shops and never a Declutter table, although Declutter is the section
 * that is open to everyone. A sale recorded as paid with no charge behind it, a payout whose transfer never happened,
 * or a refund that failed at Stripe was seen by nothing.
 *
 * Runs the REAL function source through the edge harness, Stripe mocked. RED with each line below:
 * @mutate supabase/functions/money-reconciliation/index.ts | for (const h of declutter.chargeMismatch) checks.declutterChargeMismatch.add(h); | void 0;
 * @mutate supabase/functions/money-reconciliation/index.ts | notes.push(...declutter.notes); | void 0;
 * @mutate supabase/functions/_shared/declutterReconcile.ts | && expected.includes(Number(pi.amount_received))) return; | ) return;
 * @mutate supabase/functions/_shared/declutterReconcile.ts | o.setup_fee_state === "not_charged" ? 0 : | false ? 0 :
 * @mutate supabase/functions/_shared/declutterReconcile.ts | - Number(o.gift_cents ?? 0) | - 0
 * @mutate supabase/functions/_shared/declutterReconcile.ts | !missing.length && sent === Number(p.amount_cents) | !missing.length
 * @mutate supabase/functions/_shared/declutterReconcile.ts | if (onCard === 0) return; |
 * @mutate supabase/functions/_shared/declutterReconcile.ts | if (moving && (Number(re?.amount) === onCard \|\| (onItsPayment && Number(re?.amount) > onCard))) return; | if (moving) return;
 * @mutate supabase/functions/_shared/declutterReconcile.ts | !!byHand.settledOnPayment && refunded === byHand.settledOnPayment; | !!byHand.settledOnPayment;
 * @mutate supabase/functions/_shared/declutterReconcile.ts | !!byHand.settledOnPayment && refunded === byHand.settledOnPayment; | (refunded ?? null) === (byHand.settledOnPayment ?? null);
 * @mutate supabase/functions/_shared/declutterReconcile.ts | if (!paidOut.has(o.id)) | if (false)
 * @mutate supabase/functions/_shared/declutterReconcile.ts | return scan.rows.filter(judged); | return scan.rows;
 * @mutate supabase/functions/_shared/declutterReconcile.ts | if (given === undefined \|\| given >= onCard) return; | if (given === undefined) return;
 * @mutate supabase/functions/_shared/declutterReconcile.ts | .filter((h) => h.failed_at === null); | ;
 * @mutate supabase/functions/_shared/declutterReconcile.ts |   else last = (before?.body?.scanned?.declutter?.resume as Resume \| undefined) ?? {}; |
 * @mutate supabase/functions/_shared/declutterReconcile.ts | [...refundBatch, ...from(restReads, last.rest)] | [...from(restReads, last.rest), ...refundBatch]
 * @mutate supabase/functions/_shared/declutterReconcile.ts | for (const h of hands.rows) if (!other.has(h.stripe_refund_id)) | for (const h of hands.rows)
 * @mutate supabase/functions/_shared/declutterReconcile.ts | ["declutter_delivery_refunds", "stripe_refund_ref"], ["declutter_orders", "setup_fee_refund_id"] | ["declutter_delivery_refunds", "stripe_refund_ref"]
 * @mutate supabase/functions/_shared/declutterReconcile.ts | (onItsPayment && Number(re?.amount) > onCard) | false
 * @mutate supabase/functions/_shared/declutterReconcile.ts | (onItsPayment && Number(re?.amount) > onCard) | Number(re?.amount) > onCard
 * @mutate supabase/functions/_shared/declutterReconcile.ts | raisesByHand.has(`${r.id}:${r.stripe_refund_ref}`) ? | false ?
 * @mutate supabase/functions/_shared/declutterReconcile.ts | raisesByHand.has(`${r.id}:${r.stripe_refund_ref}`) ? | true ?
 * @mutate supabase/functions/_shared/declutterReconcile.ts | .not("body->scanned->declutter", "is", null) |
 * @mutate supabase/functions/_shared/declutterReconcile.ts |     if (last.refunds \|\| last.rest) out.scanned.resume = last; |
 * @mutate supabase/functions/_shared/declutterReconcile.ts |     if (days > MAX_ROUND_DAYS) { |     if (false) {
 */
import { describe, it, expect, beforeEach } from "vitest";
import { loadEdgeFunction, type EdgeHarness } from "./harness";
import { setEnv, resetEnv } from "./mocks/deno-runtime";
import { scenario, resetSupabaseMock } from "./mocks/supabase";
import { resetSharedMocks, slackAlerts } from "./mocks/shared";
import { stripeMock, resetStripeMock } from "./mocks/stripe";

const CRON_SECRET = "cron-secret";
const ago = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString();

type Body = Record<string, any>;  

async function run(query = "", env: Record<string, string> = {}) {
  setEnv({ SUPABASE_URL: "https://x.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "service-key", CRON_SECRET, STRIPE_SECRET_KEY: "sk_test_x", ...env });
  const fn: EdgeHarness = await loadEdgeFunction("money-reconciliation");
  const res = await fn.fetch(fn.request({ url: `https://edge.test/fn${query}`, headers: { Authorization: `Bearer ${CRON_SECRET}` } }));
  return { res, b: JSON.parse(await res.text()) as Body };
}

/** A $20 sale: $20 + $1.70 on the card, handed over an hour ago. */
const order = (over: Record<string, unknown> = {}) => ({
  id: "ord-1", is_seed: false, status: "handed_over", handover: "porch", paid_with: "card", ship_capture: null,
  stripe_payment_intent_id: "pi_1", stripe_checkout_session_id: "cs_live_1", total_cents: 2170, gift_cents: 0,
  setup_fee_cents: 0, setup_fee_state: null, setup_fee_refund_id: null, paid_at: ago(24), handed_over_at: ago(1), ...over,
});
const payout = (over: Record<string, unknown> = {}) => ({
  id: "pay-1", order_id: "ord-1", task_id: "task-1", is_seed: false, status: "succeeded", amount_cents: 2000, stripe_transfer_id: "tr_1", ...over,
});
const refund = (over: Record<string, unknown> = {}) => ({
  id: "ref-1", order_id: "ord-1", is_seed: false, status: "succeeded", refund_cents: 2100, gift_refund_cents: 0,
  stripe_refund_ref: "re_1", payment_livemode: true, ...over,
});

function seed(t: Partial<Record<"orders" | "payouts" | "managers" | "helprs" | "refunds" | "deliveryRefunds" | "raises" | "bumps" | "profiles" | "hands", unknown[]>>) {
  for (const table of ["jobs", "payout_transfers", "disputes", "gift_cards", "payment_refunds", "shop_orders"]) scenario.reads[table] = { rows: [] };
  const put = (table: string, rows: unknown[] | undefined) => { scenario.reads[table] = { rows: (rows ?? []) as never[] }; };
  put("declutter_orders", t.orders); put("declutter_payouts", t.payouts); put("declutter_manager_payouts", t.managers);
  put("helpr_task_payouts", t.helprs); put("declutter_refunds", t.refunds); put("declutter_delivery_refunds", t.deliveryRefunds);
  put("declutter_delivery_raises", t.raises); put("declutter_bumps", t.bumps); put("profiles", t.profiles); put("declutter_hand_refunds", t.hands); put("cron_run_log", []);
}
const missing = (what: string) => Object.assign(new Error(`No such ${what}`), { statusCode: 404, code: "resource_missing" });
const charges = (byId: Record<string, { status: string; amount_received: number }>) =>
  stripeMock.paymentIntents.retrieve.mockImplementation(async (id: string) => {
    if (!byId[id]) throw missing("payment_intent");
    return { id, ...byId[id] };
  });
const transfers = (byId: Record<string, number>) =>
  stripeMock.transfers.retrieve.mockImplementation(async (id: string) => {
    if (!(id in byId)) throw missing("transfer");
    return { id, amount: byId[id] };
  });
const found = (b: Body, key = "findings") =>
  (b[key] as Array<{ check: string; severity: string; sample: Body[] }>).filter((f) => f.check.startsWith("declutter_"));
const ids = (b: Body, key = "findings") => found(b, key).flatMap((f) => f.sample.map((s) => `${f.check}:${s.row_id}`));

describe("money-reconciliation: Declutter against Stripe (BDQ-07)", () => {
  beforeEach(() => {
    resetEnv(); resetSupabaseMock(); resetSharedMocks(); resetStripeMock();
    charges({ pi_1: { status: "succeeded", amount_received: 2170 } });
    transfers({ tr_1: 2000 });
  });

  it("stays quiet when everything agrees, and says what it looked at", async () => {
    seed({
      orders: [order()], payouts: [payout()], managers: [payout({ id: "mgr-1", amount_cents: 300, stripe_transfer_id: "tr_m" })],
      refunds: [refund()], deliveryRefunds: [refund({ id: "dref-1", refund_cents: 500, stripe_refund_ref: "re_2" })],
      bumps: [{ id: "bump-1", seller_id: "s1", status: "paid", amount_cents: 500, stripe_session_id: "cs_live_b" }],
    });
    transfers({ tr_1: 2000, tr_m: 300 });
    stripeMock.refunds.retrieve.mockImplementation(async (id: string) => ({ id, status: id === "re_1" ? "succeeded" : "pending", amount: id === "re_1" ? 2100 : 500 }));
    stripeMock.checkout.sessions.retrieve.mockResolvedValue({ id: "cs_live_b", payment_status: "paid", amount_total: 500 });
    const { res, b } = await run();
    expect(found(b)).toEqual([]);
    expect(b.scanned.declutter).toEqual({ orders: 1, bumps: 1, payouts: 2, refunds: 2, stripe_reads: 6 });
    expect(b.checks_run).toEqual(expect.arrayContaining([
      "declutter_charge_disagrees_with_stripe", "declutter_payout_disagrees_with_stripe",
      "declutter_refund_disagrees_with_stripe", "declutter_handed_over_without_payout",
    ]));
    expect(res.status).toBe(200);
  });

  it.each([
    ["the charge took a different amount", { pi_1: { status: "succeeded", amount_received: 1900 } }],
    ["the charge never succeeded", { pi_1: { status: "canceled", amount_received: 0 } }],
    ["Stripe has no such charge", {}],
  ])("reports a paid sale when %s, once, as a warning that does not fail the run", async (_name, stripeHas) => {
    seed({ orders: [order()] });
    charges(stripeHas as never);
    const { res, b } = await run();
    expect(ids(b)).toEqual(["declutter_charge_disagrees_with_stripe:ord-1"]);
    expect(found(b)[0].severity).toBe("warning");
    expect(res.status).toBe(200);
    expect(slackAlerts.filter((a) => JSON.stringify(a).includes("ord-1"))).toHaveLength(1);
  });

  it("expects the gift card part off the card and the setup fee on it, unless the page never charged the fee", async () => {
    seed({ orders: [
      order({ id: "gift", stripe_payment_intent_id: "pi_g", gift_cents: 1000 }),
      order({ id: "fee", stripe_payment_intent_id: "pi_f", setup_fee_cents: 500, setup_fee_state: "claimed" }),
      order({ id: "nofee", stripe_payment_intent_id: "pi_n", setup_fee_cents: 500, setup_fee_state: "not_charged" }),
      order({ id: "allgift", stripe_payment_intent_id: null, gift_cents: 2170 }),
      order({ id: "free", paid_with: "free", stripe_payment_intent_id: null, total_cents: 0 }),
      order({ id: "held", handover: "ship", ship_capture: "held", stripe_payment_intent_id: "pi_h" }),
    ] });
    charges({ pi_g: { status: "succeeded", amount_received: 1170 }, pi_f: { status: "succeeded", amount_received: 2670 }, pi_n: { status: "succeeded", amount_received: 2170 } });
    expect(ids((await run()).b)).toEqual([]);
    charges({ pi_g: { status: "succeeded", amount_received: 1170 }, pi_f: { status: "succeeded", amount_received: 2170 }, pi_n: { status: "succeeded", amount_received: 2170 } });
    expect(ids((await run()).b)).toEqual(["declutter_charge_disagrees_with_stripe:fee"]);
  });

  it("reports a sent payout with no transfer of that amount: seller, manager, and a delivery paid in parts", async () => {
    const raises = [{ id: "raise-1", is_seed: false, task_id: "task-1", status: "applied", livemode: true, paid_cents: null, stripe_payment_intent_id: null, payout_transfer_id: "tr_r" }];
    seed({ helprs: [payout({ id: "task-pay", amount_cents: 1500, stripe_transfer_id: "tr_1" })], raises });
    transfers({ tr_1: 1000, tr_r: 500 });
    expect(ids((await run()).b)).toEqual([]);
    seed({ payouts: [payout()], managers: [payout({ id: "mgr-1", stripe_transfer_id: "tr_gone" })], helprs: [payout({ id: "task-pay", amount_cents: 1500 })], raises });
    transfers({ tr_1: 900, tr_r: 500 });
    expect(ids((await run()).b).sort()).toEqual([
      "declutter_payout_disagrees_with_stripe:mgr-1", "declutter_payout_disagrees_with_stripe:pay-1", "declutter_payout_disagrees_with_stripe:task-pay",
    ]);
  });

  it("compares a refund on its card part, and an all-gift refund needs no Stripe refund", async () => {
    seed({ refunds: [refund({ gift_refund_cents: 1000 }), refund({ id: "allgift", refund_cents: 700, gift_refund_cents: 700, stripe_refund_ref: null })] });
    stripeMock.refunds.retrieve.mockResolvedValue({ id: "re_1", status: "succeeded", amount: 1100 });
    expect(ids((await run()).b)).toEqual([]);
    stripeMock.refunds.retrieve.mockResolvedValue({ id: "re_1", status: "succeeded", amount: 2100 });
    expect(ids((await run()).b)).toEqual(["declutter_refund_disagrees_with_stripe:ref-1"]);
    stripeMock.refunds.retrieve.mockResolvedValue({ id: "re_1", status: "failed", amount: 1100 });
    expect(ids((await run()).b)).toEqual(["declutter_refund_disagrees_with_stripe:ref-1"]);
  });

  it("accepts a refund made by hand in Stripe, for more than the row or in two parts, and still reports one that failed", async () => {
    const hand = (id: string, amount_cents: number, failed_at: string | null = null) => ({ stripe_refund_id: id, stripe_payment_intent_id: "pi_1", amount_cents, failed_at });
    const given = (byId: Record<string, [string, number]>) =>
      stripeMock.refunds.retrieve.mockImplementation(async (id: string) => ({ id, status: byId[id][0], amount: byId[id][1] }));
    const row = refund({ stripe_payment_intent_id: "pi_1", stripe_refund_ref: "re_b" });
    seed({ refunds: [row], hands: [hand("re_b", 2500)] });
    given({ re_b: ["succeeded", 2500] });
    expect(ids((await run()).b)).toEqual([]);
    seed({ refunds: [row], hands: [hand("re_a", 1000), hand("re_b", 1100)] });
    given({ re_a: ["succeeded", 1000], re_b: ["pending", 1100] });
    expect(ids((await run()).b)).toEqual([]);
    given({ re_a: ["failed", 1000], re_b: ["pending", 1100] });
    expect(ids((await run()).b)).toEqual(["declutter_refund_disagrees_with_stripe:ref-1"]);
    // One we already know failed counts for nothing, whatever Stripe answers for it.
    seed({ refunds: [row], hands: [hand("re_a", 1000, ago(1)), hand("re_b", 1100)] });
    given({ re_a: ["succeeded", 1000], re_b: ["succeeded", 1100] });
    expect(ids((await run()).b)).toEqual(["declutter_refund_disagrees_with_stripe:ref-1"]);
  });

  it("a hand refund of the delivery part or the setup fee gives nothing toward the sale on the same payment", async () => {
    const hand = (id: string, amount_cents: number) => ({ stripe_refund_id: id, stripe_payment_intent_id: "pi_1", amount_cents, failed_at: null });
    stripeMock.refunds.retrieve.mockImplementation(async (id: string) => ({ id, status: "succeeded", amount: id === "re_sale" ? 1100 : 1000 }));
    const sale = refund({ stripe_payment_intent_id: "pi_1", stripe_refund_ref: "re_sale" }); // owes 2100, got 1100
    seed({ refunds: [sale], hands: [hand("re_sale", 1100), hand("re_d", 1000)],
      deliveryRefunds: [refund({ id: "dref-1", refund_cents: 1000, stripe_refund_ref: "re_d", settled_by_hand_ref: "re_d" })] });
    expect(ids((await run()).b)).toEqual(["declutter_refund_disagrees_with_stripe:ref-1"]);
    seed({ refunds: [sale], hands: [hand("re_sale", 1100), hand("re_f", 1000)],
      orders: [order({ setup_fee_cents: 1000, setup_fee_state: "refunded", setup_fee_refund_id: "re_f" })] });
    charges({ pi_1: { status: "succeeded", amount_received: 3170 } });
    expect(ids((await run()).b)).toEqual(["declutter_refund_disagrees_with_stripe:ref-1"]);
  });

  it("a delivery refund settled by hand may be for more than it owes, never for less; one of ours must match", async () => {
    const delivery = (over: Record<string, unknown>) => refund({ id: "dref-1", refund_cents: 800, stripe_refund_ref: "re_d", stripe_payment_intent_id: "pi_d", ...over });
    const gave = (amount: number, from: unknown = "pi_d") => stripeMock.refunds.retrieve.mockResolvedValue({ id: "re_d", status: "succeeded", amount, payment_intent: from });
    seed({ deliveryRefunds: [delivery({ settled_by_hand_ref: "re_d" })] });
    gave(1000);
    expect(ids((await run()).b)).toEqual([]);
    gave(700);
    expect(ids((await run()).b)).toEqual(["declutter_refund_disagrees_with_stripe:dref-1"]);
    // Another buyer's bigger refund, typed in by mistake: this buyer got nothing back.
    for (const other of ["pi_other", null, undefined]) {
      stripeMock.refunds.retrieve.mockResolvedValue({ id: "re_d", status: "succeeded", amount: 1000, payment_intent: other });
      expect(ids((await run()).b)).toEqual(["declutter_refund_disagrees_with_stripe:dref-1"]);
    }
    gave(1000, { id: "pi_d" }); // Stripe may send the whole payment
    expect(ids((await run()).b)).toEqual([]);
    seed({ deliveryRefunds: [delivery({ settled_by_hand_ref: "re_d", stripe_payment_intent_id: null })] });
    stripeMock.refunds.retrieve.mockResolvedValue({ id: "re_d", status: "succeeded", amount: 1000, payment_intent: null });
    expect(ids((await run()).b), "no payment on either side proves nothing").toEqual(["declutter_refund_disagrees_with_stripe:dref-1"]);
    seed({ deliveryRefunds: [delivery({ settled_by_hand_ref: null })] });
    gave(1000);
    expect(ids((await run()).b)).toEqual(["declutter_refund_disagrees_with_stripe:dref-1"]);
  });

  // 2026-12-29: a raise carries no settled_by_hand mark of its own, so one refunded by hand for more was reported for 35 days.
  it("a delivery pay raise settled by hand follows the same rule, read from the settle ledger", async () => {
    const raise = { id: "raise-1", is_seed: false, order_id: "ord-1", task_id: "task-1", status: "refunded", livemode: true, paid_cents: 500, stripe_payment_intent_id: "pi_r", payout_transfer_id: null, refund_cents: 500, stripe_refund_ref: "re_r" };
    charges({ pi_r: { status: "succeeded", amount_received: 500 } });
    const gave = (amount: number, from: string | null = "pi_r") => stripeMock.refunds.retrieve.mockResolvedValue({ id: "re_r", status: "succeeded", amount, payment_intent: from });
    const settled = (rows: Record<string, unknown>[]) => { scenario.reads.payout_settlements = { rows: rows as never[] }; };
    seed({ raises: [raise] });
    settled([{ id: "s1", row_kind: "raise_refund", row_id: "raise-1", stripe_ref: "re_r" }]);
    gave(800);
    expect(ids((await run()).b)).toEqual([]);
    gave(400);
    expect(ids((await run()).b)).toEqual(["declutter_refund_disagrees_with_stripe:raise-1"]);
    gave(800, "pi_other"); // another buyer's bigger refund
    expect(ids((await run()).b)).toEqual(["declutter_refund_disagrees_with_stripe:raise-1"]);
    gave(800);
    for (const rows of [[], [{ id: "s1", row_kind: "raise_refund", row_id: "raise-1", stripe_ref: "re_other" }]]) {
      settled(rows);
      expect(ids((await run()).b)).toEqual(["declutter_refund_disagrees_with_stripe:raise-1"]);
    }
  });

  describe("more than one run can compare", () => {
    const n = (i: number) => String(i).padStart(4, "0");
    const many = (count: number) => Array.from({ length: count }, (_, i) => order({ id: `o-${n(i)}`, stripe_payment_intent_id: `pi_${n(i)}` }));
    const nextDay = (b: Body) => { scenario.reads.cron_run_log = { rows: [{ body: b }] as never[] }; };

    it("looks at the refunds first, and the next day carries on where it stopped until every row was seen", async () => {
      seed({ orders: many(450), refunds: [refund({ stripe_refund_ref: "re_bad" })] });
      stripeMock.refunds.retrieve.mockResolvedValue({ id: "re_bad", status: "failed", amount: 2100 });
      stripeMock.paymentIntents.retrieve.mockResolvedValue({ status: "succeeded", amount_received: 2170 });
      const seen = new Set<string>();
      const first: string[] = [];
      for (let day = 0; day < 3; day++) {
        stripeMock.paymentIntents.retrieve.mockClear();
        const { res, b } = await run();
        expect(res.status).toBe(200);
        expect(b.scan_caps).toEqual([]);
        expect(ids(b)).toEqual(["declutter_refund_disagrees_with_stripe:ref-1"]);
        expect(b.scanned.declutter.to_compare).toBe(451);
        const asked = stripeMock.paymentIntents.retrieve.mock.calls.map((c: unknown[]) => String(c[0]));
        first.push(asked[0]);
        for (const id of asked) seen.add(id);
        nextDay(b);
      }
      expect(first).toEqual(["pi_0000", "pi_0199", "pi_0398"]);
      expect(seen.size).toBe(450);
    });

    it("asks for the newest run that reached this list, so one that crashed is passed over", async () => {
      seed({ orders: [order()] });
      await run();
      const read = (scenario.readQueries ?? []).find((q) => q.table === "cron_run_log")!;
      expect(read.filters).toEqual(expect.arrayContaining([{ op: "not", column: "body->scanned->declutter", operator: "is", value: null }]));
      expect(read.order).toEqual([{ column: "occurred_at", ascending: false }]);
    });

    it("a run without the Stripe key keeps the place", async () => {
      seed({ orders: [order()] });
      nextDay({ scanned: { declutter: { resume: { rest: "declutter_orders:o-0199" } } } });
      expect((await run("", { STRIPE_SECRET_KEY: "" })).b.scanned.declutter.resume).toEqual({ rest: "declutter_orders:o-0199" });
    });

    it("says so when a whole round would take longer than 28 days", async () => {
      seed({ orders: many(5700) });
      stripeMock.paymentIntents.retrieve.mockResolvedValue({ status: "succeeded", amount_received: 2170 });
      const { res, b } = await run();
      expect(b.scan_caps.join(" ")).toContain("200 of 5700 compared in one run");
      expect(res.status).toBe(500);
    });

    it("starts at the top, and says why, when the last run cannot be read", async () => {
      seed({ orders: [order()] });
      scenario.reads.cron_run_log = { error: { message: "no answer" } } as never;
      expect((await run()).b.notes.join(" ")).toContain("began at the top");
    });
  });

  it("a refund for a payment that found no order is checked too", async () => {
    seed({ refunds: [refund({ order_id: null, stripe_refund_ref: null })] });
    expect(ids((await run()).b)).toEqual(["declutter_refund_disagrees_with_stripe:ref-1"]);
  });

  it("reports a sale handed over more than 48 hours ago with no payout row, not a newer one or one with a row", async () => {
    seed({
      orders: [order({ id: "old", handed_over_at: ago(50) }), order({ id: "new", handed_over_at: ago(40) }), order({ id: "rowed", handed_over_at: ago(50) })],
      payouts: [payout({ order_id: "rowed", status: "pending", stripe_transfer_id: null })],
    });
    expect(ids((await run()).b)).toEqual(["declutter_handed_over_without_payout:old"]);
  });

  it("reports a Bump whose page was never paid", async () => {
    seed({ bumps: [{ id: "bump-1", seller_id: "s1", status: "paid", amount_cents: 500, stripe_session_id: "cs_live_b" }] });
    stripeMock.checkout.sessions.retrieve.mockResolvedValue({ id: "cs_live_b", payment_status: "unpaid", amount_total: 500 });
    expect(ids((await run()).b)).toEqual(["declutter_charge_disagrees_with_stripe:bump-1"]);
  });

  it("test data stays out: seed rows, a test seller's Bump and test-mode pages are only seen when asked for", async () => {
    seed({
      orders: [order({ id: "seeded", is_seed: true }), order({ id: "testmode", stripe_checkout_session_id: "cs_test_1" })],
      bumps: [{ id: "bump-t", seller_id: "s-test", status: "paid", amount_cents: 500, stripe_session_id: null }],
      profiles: [{ user_id: "s-test", is_seed: true }],
    });
    charges({});
    const quiet = await run();
    expect(ids(quiet.b)).toEqual([]);
    expect(quiet.b.scanned.declutter).toMatchObject({ orders: 0, bumps: 0, stripe_reads: 0 });
    const asked = await run("?include_seed=1");
    expect(ids(asked.b)).toEqual([]);
    expect(ids(asked.b, "seed_findings").sort()).toEqual(["declutter_charge_disagrees_with_stripe:bump-t", "declutter_charge_disagrees_with_stripe:seeded"]);
  });

  it("says so when Stripe could not be asked, instead of reading as clean", async () => {
    seed({ orders: [order()] });
    stripeMock.paymentIntents.retrieve.mockRejectedValue(new Error("stripe is down"));
    const { res, b } = await run();
    expect(b.notes.join(" ")).toContain("declutter stripe check incomplete: 1 read(s) failed");
    expect(res.status).toBe(500);
  });

  it("only ever reads", async () => {
    seed({ orders: [order()], payouts: [payout()], refunds: [refund()] });
    await run();
    expect(stripeMock.transfers.create).not.toHaveBeenCalled();
    expect(stripeMock.refunds.create).not.toHaveBeenCalled();
    expect(scenario.writes.filter((w: { table?: string }) => /declutter|helpr_task/.test(w.table ?? ""))).toEqual([]);
  });
});
