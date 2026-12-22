/**
 * money-reconciliation, the Shops section (SHO-518): shop orders, payouts and refunds against Stripe.
 *
 * THE GAP. The nightly reconciler read jobs, payout_transfers and gift cards, and never a shop table: a shop order
 * recorded as paid with no charge behind it, a payout whose transfer never happened, or a handed-over order nobody
 * was going to pay, was seen by nothing.
 *
 * Runs the REAL function source through the edge harness, Stripe mocked. RED with each line below:
 * @mutate supabase/functions/money-reconciliation/index.ts | for (const h of shops.chargeMismatch) checks.shopChargeMismatch.add(h); | void 0;
 * @mutate supabase/functions/money-reconciliation/index.ts | return (hit as { is_seed?: unknown }).is_seed === true; | return false;
 * @mutate supabase/functions/money-reconciliation/index.ts | notes.push(...shops.notes); | void 0;
 * @mutate supabase/functions/_shared/shopReconcile.ts | && expected.includes(Number(pi.amount_received))) return; | ) return;
 * @mutate supabase/functions/_shared/shopReconcile.ts | if (o.balance_captured_at) checkCharge( | if (false) checkCharge(
 * @mutate supabase/functions/_shared/shopReconcile.ts | if (o.setup_fee_state === "claimed") return [card + fee]; | void 0;
 * @mutate supabase/functions/_shared/shopReconcile.ts | const card = Number(o.total_cents) - Number(o.gift_cents ?? 0); | const card = Number(o.total_cents);
 * @mutate supabase/functions/_shared/shopReconcile.ts | !missing.length && sent === Number(p.amount_cents) | !missing.length
 * @mutate supabase/functions/_shared/shopReconcile.ts | [p.stripe_transfer_id, p.rest_transfer_id] | [p.stripe_transfer_id]
 * @mutate supabase/functions/_shared/shopReconcile.ts | if (onCard === 0) continue; |
 * @mutate supabase/functions/_shared/shopReconcile.ts | - Number(r.gift_refund_cents ?? 0) | - 0
 * @mutate supabase/functions/_shared/shopReconcile.ts | if (moving && Number(re?.amount) === onCard) return; | if (moving) return;
 * @mutate supabase/functions/_shared/shopReconcile.ts | o.status === "handed_over" && at < due && !paidOut.has(o.id) | false
 * @mutate supabase/functions/_shared/shopReconcile.ts | at < due && | true &&
 * @mutate supabase/functions/_shared/shopReconcile.ts | o.payment_livemode !== false && | true &&
 */
import { describe, it, expect, beforeEach } from "vitest";
import { loadEdgeFunction, type EdgeHarness } from "./harness";
import { setEnv, resetEnv } from "./mocks/deno-runtime";
import { scenario, resetSupabaseMock } from "./mocks/supabase";
import { resetSharedMocks, slackAlerts } from "./mocks/shared";
import { stripeMock, resetStripeMock } from "./mocks/stripe";

const CRON_SECRET = "cron-secret";
const HOUR = 3_600_000;
const ago = (h: number) => new Date(Date.now() - h * HOUR).toISOString();

// deno-lint-ignore no-explicit-any
type Body = Record<string, any>;

async function run(query = "", key: string | null = "sk_test_x") {
  setEnv({
    SUPABASE_URL: "https://x.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "service-key", CRON_SECRET,
    ...(key ? { STRIPE_SECRET_KEY: key } : {}),
  });
  const fn: EdgeHarness = await loadEdgeFunction("money-reconciliation");
  const res = await fn.fetch(fn.request({ url: `https://edge.test/fn${query}`, headers: { Authorization: `Bearer ${CRON_SECRET}` } }));
  return { res, b: JSON.parse(await res.text()) as Body };
}

/** A $20 shop order: $21.90 on the card, handed over an hour ago. */
const order = (over: Record<string, unknown> = {}) => ({
  id: "ord-1", is_seed: false, payment_livemode: true, payment_plan: "full_hold",
  stripe_payment_intent_id: "pi_shop", balance_payment_intent_id: null,
  total_cents: 2190, gift_cents: 0, setup_fee_cents: 0, setup_fee_state: null, deposit_cents: null, balance_cents: null,
  captured_at: ago(24), balance_captured_at: null, status: "handed_over", handed_over_at: ago(1), ...over,
});
const payout = (over: Record<string, unknown> = {}) => ({
  id: "pay-1", order_id: "ord-1", is_seed: false, status: "succeeded", amount_cents: 2000,
  stripe_transfer_id: "tr_1", rest_transfer_id: null, ...over,
});
const refund = (over: Record<string, unknown> = {}) => ({
  id: "ref-1", order_id: "ord-1", is_seed: false, status: "succeeded", refund_cents: 2097, stripe_refund_id: "re_1", ...over,
});

function seed(t: { orders?: unknown[]; payouts?: unknown[]; refunds?: unknown[]; deliveryRefunds?: unknown[] }) {
  for (const table of ["jobs", "payout_transfers", "disputes", "profiles", "gift_cards", "payment_refunds"]) {
    scenario.reads[table] = { rows: [] };
  }
  scenario.reads.shop_orders = { rows: (t.orders ?? [order()]) as never[] };
  scenario.reads.shop_payouts = { rows: (t.payouts ?? []) as never[] };
  scenario.reads.shop_refunds = { rows: (t.refunds ?? []) as never[] };
  scenario.reads.shop_delivery_refunds = { rows: (t.deliveryRefunds ?? []) as never[] };
}
const charges = (byId: Record<string, { status: string; amount_received: number }>) =>
  stripeMock.paymentIntents.retrieve.mockImplementation(async (id: string) => {
    if (!byId[id]) throw Object.assign(new Error("No such payment_intent"), { statusCode: 404, code: "resource_missing" });
    return { id, ...byId[id] };
  });
const shopFindings = (b: Body, key = "findings") =>
  (b[key] as Array<{ check: string; severity: string; sample: Body[] }>).filter((f) => f.check.startsWith("shop_"));

describe("money-reconciliation: Shops against Stripe (SHO-518)", () => {
  beforeEach(() => {
    resetEnv();
    resetSupabaseMock();
    resetSharedMocks();
    resetStripeMock();
    charges({ pi_shop: { status: "succeeded", amount_received: 2190 } });
  });

  it("stays quiet when the charge, the payout and the refunds all agree, and says what it looked at", async () => {
    seed({ payouts: [payout()], refunds: [refund()], deliveryRefunds: [refund({ id: "dref-1", refund_cents: 500, stripe_refund_id: "re_2" })] });
    stripeMock.transfers.retrieve.mockResolvedValue({ id: "tr_1", amount: 2000 });
    stripeMock.refunds.retrieve.mockImplementation(async (id: string) => ({ id, status: id === "re_1" ? "succeeded" : "pending", amount: id === "re_1" ? 2097 : 500 }));
    const { res, b } = await run();
    expect(shopFindings(b)).toEqual([]);
    expect(b.scanned.shops).toEqual({ orders: 1, payouts: 1, refunds: 2, stripe_reads: 4 });
    expect(b.checks_run).toEqual(expect.arrayContaining([
      "shop_order_charge_disagrees_with_stripe", "shop_payout_disagrees_with_stripe",
      "shop_refund_disagrees_with_stripe", "shop_handed_over_without_payout",
    ]));
    expect(res.status).toBe(200);
  });

  it.each([
    ["the charge took a different amount", { pi_shop: { status: "succeeded", amount_received: 1900 } }],
    ["the charge never succeeded", { pi_shop: { status: "canceled", amount_received: 0 } }],
    ["Stripe has no such charge", {}],
  ])("reports a paid order when %s, as a warning that does not fail the run", async (_name, stripeHas) => {
    seed({});
    charges(stripeHas as never);
    const { res, b } = await run();
    const [f] = shopFindings(b);
    expect(f).toMatchObject({ check: "shop_order_charge_disagrees_with_stripe", severity: "warning" });
    expect(f.sample[0]).toMatchObject({ row_id: "ord-1", expected_cents: [2190] });
    expect(res.status).toBe(200);
    expect(slackAlerts.some((a) => JSON.stringify(a).includes("ord-1"))).toBe(true);
  });

  it("expects the gift card part off the card and the setup fee on it", async () => {
    seed({ orders: [
      order({ id: "gift", stripe_payment_intent_id: "pi_g", gift_cents: 1000 }),
      order({ id: "fee", stripe_payment_intent_id: "pi_f", setup_fee_cents: 500, setup_fee_state: "claimed" }),
      order({ id: "back", stripe_payment_intent_id: "pi_b", setup_fee_cents: 500, setup_fee_state: "put_back" }),
      order({ id: "all-gift", stripe_payment_intent_id: null, gift_cents: 2190 }),
    ] });
    charges({
      pi_g: { status: "succeeded", amount_received: 1190 },
      pi_f: { status: "succeeded", amount_received: 2690 },
      pi_b: { status: "succeeded", amount_received: 2690 },
    });
    expect(shopFindings((await run()).b)).toEqual([]);
    // The same fee order with only the goods charged is short.
    charges({ pi_g: { status: "succeeded", amount_received: 1190 }, pi_f: { status: "succeeded", amount_received: 2190 }, pi_b: { status: "succeeded", amount_received: 2190 } });
    expect(shopFindings((await run()).b).flatMap((f) => f.sample.map((s) => s.row_id))).toEqual(["fee"]);
  });

  it("SHO-307: a refund with a gift share is compared on its card part, and an all-gift refund needs no Stripe refund", async () => {
    seed({
      payouts: [payout()],
      refunds: [refund({ refund_cents: 2097, gift_refund_cents: 1000 })],
      deliveryRefunds: [refund({ id: "dref-g", refund_cents: 500, gift_refund_cents: 500, stripe_refund_id: null })],
    });
    stripeMock.transfers.retrieve.mockResolvedValue({ id: "tr_1", amount: 2000 });
    stripeMock.refunds.retrieve.mockResolvedValue({ id: "re_1", status: "succeeded", amount: 1097 });
    expect(shopFindings((await run()).b)).toEqual([]);
    stripeMock.refunds.retrieve.mockResolvedValue({ id: "re_1", status: "succeeded", amount: 2097 });
    expect(shopFindings((await run()).b).flatMap((f) => f.sample.map((x) => x.row_id))).toEqual(["ref-1"]);
  });

  it("checks both charges of a half-now order", async () => {
    seed({ orders: [order({ payment_plan: "deposit_50", deposit_cents: 1095, balance_cents: 1095, balance_payment_intent_id: "pi_rest", balance_captured_at: ago(2) })] });
    charges({ pi_shop: { status: "succeeded", amount_received: 1095 }, pi_rest: { status: "succeeded", amount_received: 900 } });
    const [f] = shopFindings((await run()).b);
    expect(f.sample).toEqual([expect.objectContaining({ part: "rest of the price", payment_intent: "pi_rest", expected_cents: [1095] })]);
  });

  it("reports a sent payout whose transfers do not add up, and accepts two that do", async () => {
    seed({ payouts: [payout({ rest_transfer_id: "tr_2" })] });
    stripeMock.transfers.retrieve.mockResolvedValue({ amount: 1000 });
    expect(shopFindings((await run()).b)).toEqual([]);
    stripeMock.transfers.retrieve.mockResolvedValue({ amount: 900 });
    const [f] = shopFindings((await run()).b);
    expect(f.check).toBe("shop_payout_disagrees_with_stripe");
    expect(f.sample[0]).toMatchObject({ row_id: "pay-1", recorded_cents: 2000, stripe_sent_cents: 1800 });
  });

  it("reports a sent refund that failed, or that is for another amount", async () => {
    seed({ payouts: [payout({ status: "nothing_due" })], refunds: [refund()], deliveryRefunds: [refund({ id: "dref-1", stripe_refund_id: "re_2" })] });
    stripeMock.refunds.retrieve.mockImplementation(async (id: string) =>
      id === "re_1" ? { id, status: "failed", amount: 2097 } : { id, status: "succeeded", amount: 1 });
    const [f] = shopFindings((await run()).b);
    expect(f.check).toBe("shop_refund_disagrees_with_stripe");
    expect(f.sample.map((s) => s.row_id).sort()).toEqual(["dref-1", "ref-1"]);
  });

  it("reports an order handed over more than 48 hours ago with no payout row, not a newer one or one with a row", async () => {
    seed({
      orders: [order({ id: "old", handed_over_at: ago(50) }), order({ id: "new", handed_over_at: ago(40) }), order({ id: "rowed", handed_over_at: ago(50) }), order({ id: "closed", status: "refunded", handed_over_at: ago(50) })],
      payouts: [payout({ order_id: "rowed", status: "pending", stripe_transfer_id: null })],
    });
    const [f] = shopFindings((await run()).b);
    expect(f.check).toBe("shop_handed_over_without_payout");
    expect(f.sample.map((s) => s.row_id)).toEqual(["old"]);
  });

  it("never judges a Stripe test-mode order, and leaves seed orders out unless asked", async () => {
    seed({ orders: [order({ id: "testmode", payment_livemode: false }), order({ id: "seeded", is_seed: true })] });
    charges({});
    const quiet = await run();
    expect(quiet.b.scanned.shops.orders).toBe(0);
    expect(shopFindings(quiet.b)).toEqual([]);
    const asked = await run("?include_seed=1");
    expect(shopFindings(asked.b)).toEqual([]);
    expect(shopFindings(asked.b, "seed_findings").flatMap((f) => f.sample.map((s) => s.row_id))).toEqual(["seeded"]);
  });

  it("says so when Stripe could not be asked, instead of reading as clean", async () => {
    seed({});
    stripeMock.paymentIntents.retrieve.mockRejectedValue(new Error("stripe is down"));
    const { res, b } = await run();
    expect(b.notes.join(" ")).toContain("shops stripe check incomplete: 1 read(s) failed");
    expect(res.status).toBe(500);
  });

  it("only ever reads from Stripe", async () => {
    seed({ payouts: [payout({ status: "failed" })] });
    await run();
    expect(stripeMock.transfers.create).not.toHaveBeenCalled();
    expect(stripeMock.transfers.createReversal).not.toHaveBeenCalled();
    expect(stripeMock.refunds.create).not.toHaveBeenCalled();
    expect(scenario.writes.filter((w: { table?: string }) => w.table?.startsWith("shop_"))).toEqual([]);
  });
});
