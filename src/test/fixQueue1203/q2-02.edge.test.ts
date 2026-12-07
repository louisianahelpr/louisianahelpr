/**
 * Fix queue 1203, packet Q2-02 (edge half): stripe-webhook's Shops refund paths.
 *
 * SHO-294: a Shops refund Stripe failed after taking it was reopened forever (a fresh run of tries each time) and the
 * buyer never heard. The webhook now calls shop_refund_reopen_or_hold (20261206184543; PGlite proof
 * src/test/pglite/shopsNoShowAfterHandoverRefundCap.pglite.mjs) with Stripe's reason, and a held answer pages as
 * critical (no more tries, refund it another way).
 *
 * SHO-297 / Q2111 layer (2): the Stripe Tax reversal of a keep-card-fee Shops refund of a delivered order counted the
 * untaxed delivery, so it reversed the whole transaction. The worked example from Q2111: items 2000 + buyer fee 170 =
 * taxed base 2170, tax 195, delivery 500 (charge 2865, transaction 2365); kept 100, tax kept 9, refund 2756. The
 * reversal is now exactly (2170 - 100) + (195 - 9) = 2256 of 2365, not 2365.
 *
 * A refund made in the Stripe Dashboard on such a charge takes the delivery out pro rata (amount x transaction / charge,
 * rounded down): 1000 of a 2865 charge reverses 825.
 *
 * Red before (this file against origin/train/ftux-1203 6862723941): SHO-294 both cases (the webhook called
 * shop_refund_reversed, no reason, warning only); SHO-297 the worked example reversed -2365, the hand refund -1000.
 *
 * @mutate supabase/functions/stripe-webhook/handlers/chargeRefundUpdated.ts |       kind: "stripe_webhook_error", severity: held ? "critical" : "warning", | kind: "stripe_webhook_error", severity: "warning",
 * @mutate supabase/functions/stripe-webhook/handlers/_visitTaxReversal.ts |     : sized; |     : refunds;
 * @mutate supabase/functions/stripe-webhook/handlers/_visitTaxReversal.ts |   const shopUntaxed = piMeta.kind === "shop_order" && chargeCents > txTotalCents; |   const shopUntaxed = false;
 */
import { beforeEach, describe, expect, it } from "vitest";
import { loadEdgeFunction } from "../edge/harness";
import { resetEnv, setEnv } from "../edge/mocks/deno-runtime";
import { resetStripeMock, stripeMock } from "../edge/mocks/stripe";
import { resetSupabaseMock, scenario } from "../edge/mocks/supabase";
import { resetSharedMocks, slackAlerts } from "../edge/mocks/shared";
import { resetEmailMocks } from "../edge/mocks/email";

const BUYER = "0000000b-0000-4000-8000-000000000001";
const MAKER = "0000000b-0000-4000-8000-000000000002";
const ORDER = "0000000b-0000-4000-8000-0000000000aa";
const REFUND_ROW = "0000000b-0000-4000-8000-0000000000dd";
const TAXED = { kind: "shop_order", order_id: ORDER, buyer_id: BUYER, payer_id: BUYER, seller_id: MAKER, tax_calculation_id: "taxcalc_shop", job_tax_cents: "195" };

const rpcs = (name: string) => (scenario.rpcCalls ?? []).filter((c) => c.name === name);

async function deliver(event: Record<string, unknown>) {
  setEnv({
    SUPABASE_URL: "https://x.supabase.co",
    SUPABASE_ANON_KEY: "anon-key",
    SUPABASE_SERVICE_ROLE_KEY: "service-key",
    STRIPE_SECRET_KEY: "sk_live_shops",
    STRIPE_TEST_SECRET_KEY: "sk_test_shops",
    STRIPE_WEBHOOK_SECRET: "whsec_live",
    CRON_SECRET: "cron-secret",
  });
  const fn = await loadEdgeFunction("stripe-webhook");
  stripeMock.webhooks.constructEventAsync.mockResolvedValue({ livemode: true, created: 1_760_000_000, ...event });
  return fn.fetch(fn.request({ rawBody: "{}", headers: { "stripe-signature": "t=1,v1=x" } }));
}

beforeEach(() => {
  resetEnv();
  resetStripeMock();
  resetSupabaseMock();
  resetSharedMocks();
  resetEmailMocks();
  scenario.reads.test_accounts = { rows: [] };
});

const failedRefund = (failure_reason: string) => ({
  id: "re_twice", object: "refund", status: "failed", failure_reason, amount: 2756, payment_intent: "pi_shop",
  metadata: { kind: "shop_refund", shop_refund_id: REFUND_ROW, order_id: ORDER },
});

describe("SHO-294: a Shops refund Stripe fails after taking it", () => {
  it("SHO-294 a second failure is held for a person and pages as critical, with Stripe's reason sent to the row", async () => {
    stripeMock.paymentIntents.retrieve.mockResolvedValue({ id: "pi_shop", metadata: { ...TAXED } });
    scenario.rpc.shop_refund_reopen_or_hold = "held";
    const res = await deliver({ id: "evt_shop_refund_held", type: "charge.refund.updated", data: { object: failedRefund("expired_or_canceled_card") } });
    expect(res.status).toBe(200);
    expect(rpcs("shop_refund_reopen_or_hold").map((c) => c.args)).toEqual([
      { p_refund_id: REFUND_ROW, p_stripe_refund_id: "re_twice", p_why: "failed: expired_or_canceled_card" },
    ]);
    expect(rpcs("shop_refund_reversed")).toHaveLength(0);
    const alert = (slackAlerts as Array<{ title: string; severity: string; message: string }>).find((a) => /Shops refund/.test(a.title));
    expect(alert?.severity).toBe("critical");
    expect(alert?.title).toMatch(/HELD/);
    expect(alert?.message).toMatch(/NOT been repaid/);
  });

  it("SHO-294 a first failure reopens the row and stays a warning", async () => {
    stripeMock.paymentIntents.retrieve.mockResolvedValue({ id: "pi_shop", metadata: { ...TAXED } });
    scenario.rpc.shop_refund_reopen_or_hold = "reopened";
    const res = await deliver({ id: "evt_shop_refund_once", type: "charge.refund.updated", data: { object: failedRefund("insufficient_funds") } });
    expect(res.status).toBe(200);
    const alert = (slackAlerts as Array<{ title: string; severity: string; message: string }>).find((a) => /Shops refund/.test(a.title));
    expect(alert?.severity).toBe("warning");
    expect(alert?.message).toMatch(/reopened/);
  });
});

describe("SHO-297 (Q2111 layer 2): a Shops refund reverses only the taxed part it returned", () => {
  it("SHO-297 a keep-card-fee refund of a delivered order reverses exactly the items' and fee slice's share: 2256 of 2365", async () => {
    stripeMock.refunds.list.mockResolvedValue({ data: [
      { id: "re_keep", amount: 2756, created: 60, status: "succeeded", charge: "ch_shop", metadata: { kind: "shop_refund", shop_refund_id: REFUND_ROW, order_id: ORDER } },
    ], has_more: false });
    stripeMock.paymentIntents.retrieve.mockResolvedValue({ id: "pi_shop", metadata: { ...TAXED, tax_transaction_id: "tax_txn_shop" } });
    stripeMock.tax.transactions.listLineItems.mockResolvedValue({ data: [{ amount: 2170, amount_tax: 195, tax_behavior: "exclusive" }], has_more: false });
    stripeMock.tax.transactions.createReversal.mockResolvedValue({ id: "taxrev_keep" });
    scenario.reads.shop_refunds = { rows: [{ id: REFUND_ROW, taxed_base_cents: 2170, kept_cents: 100, tax_cents: 195, tax_kept_cents: 9 }] };
    const res = await deliver({ id: "evt_ref_keep", type: "charge.refunded",
      data: { object: { id: "ch_shop", payment_intent: "pi_shop", amount: 2865, amount_captured: 2865, amount_refunded: 2756, metadata: { kind: "shop_order", order_id: ORDER } } } });
    expect(res.status).toBe(200);
    expect(stripeMock.tax.transactions.createReversal.mock.calls).toEqual([[
      { mode: "partial", flat_amount: -2256, original_transaction: "tax_txn_shop", reference: "refund:re_keep", metadata: { refund_id: "re_keep", charge_id: "ch_shop" } },
      { idempotencyKey: "visit-tax-reversal:re_keep" },
    ]]);
  });

  it("SHO-297 a refund made in the Stripe Dashboard on a delivered order takes the untaxed delivery out pro rata: 825 of a 1000 refund", async () => {
    stripeMock.refunds.list.mockResolvedValue({ data: [
      { id: "re_hand", amount: 1000, created: 60, status: "succeeded", charge: "ch_shop", metadata: {} },
    ], has_more: false });
    stripeMock.paymentIntents.retrieve.mockResolvedValue({ id: "pi_shop", metadata: { ...TAXED, tax_transaction_id: "tax_txn_shop" } });
    stripeMock.tax.transactions.listLineItems.mockResolvedValue({ data: [{ amount: 2170, amount_tax: 195, tax_behavior: "exclusive" }], has_more: false });
    stripeMock.tax.transactions.createReversal.mockResolvedValue({ id: "taxrev_hand" });
    scenario.rpc.shop_record_hand_refund = "recorded_short";
    scenario.reads.shop_orders = { rows: [{ is_seed: false, buyer_id: BUYER, seller_id: MAKER }] };
    const res = await deliver({ id: "evt_ref_hand_part", type: "charge.refunded",
      data: { object: { id: "ch_shop", payment_intent: "pi_shop", amount: 2865, amount_captured: 2865, amount_refunded: 1000, metadata: { kind: "shop_order", order_id: ORDER } } } });
    expect(res.status).toBe(200);
    // floor(1000 x 2365 / 2865) = 825: the refund's share of the taxed part, never its delivery slice.
    expect(stripeMock.tax.transactions.createReversal.mock.calls[0][0]).toMatchObject({ mode: "partial", flat_amount: -825, reference: "refund:re_hand" });
  });

  it("SHO-297 an older refund row with no taxed base keeps the amount-sized share", async () => {
    stripeMock.refunds.list.mockResolvedValue({ data: [
      { id: "re_old", amount: 3000, created: 60, status: "succeeded", charge: "ch_shop", metadata: { kind: "shop_refund", shop_refund_id: REFUND_ROW, order_id: ORDER } },
    ], has_more: false });
    stripeMock.paymentIntents.retrieve.mockResolvedValue({ id: "pi_shop", metadata: { ...TAXED, tax_transaction_id: "tax_txn_shop" } });
    stripeMock.tax.transactions.listLineItems.mockResolvedValue({ data: [{ amount: 6475, amount_tax: 150, tax_behavior: "exclusive" }], has_more: false });
    stripeMock.tax.transactions.createReversal.mockResolvedValue({ id: "taxrev_old" });
    scenario.reads.shop_refunds = { rows: [{ id: REFUND_ROW, taxed_base_cents: null, kept_cents: 0, tax_cents: 150, tax_kept_cents: 0 }] };
    const res = await deliver({ id: "evt_ref_old", type: "charge.refunded",
      data: { object: { id: "ch_shop", payment_intent: "pi_shop", amount: 6625, amount_captured: 6625, amount_refunded: 3000, metadata: { kind: "shop_order", order_id: ORDER } } } });
    expect(res.status).toBe(200);
    expect(stripeMock.tax.transactions.createReversal.mock.calls[0][0]).toMatchObject({ flat_amount: -3000 });
  });
});
