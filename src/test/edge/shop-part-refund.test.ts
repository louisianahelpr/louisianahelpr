/**
 * SHO-301 (owner 2026-12-22): an admin gives part of a finished Shops order's price back. The sizes, the shop's share and
 * the rules are SQL (20261222200304, 20261223110909), proven by src/test/pglite/shopsMoneyRules.pglite.mjs (ONLY=SHO-301). This file
 * proves the edge side: the decision runs as the admin, then one Stripe refund under the part's own key; a repeat press
 * sends nothing; declutter-money sends what was left; a refund the bank turns away reopens the row.
 *
 * @mutate supabase/functions/shop-checkout/index.ts |   if (row.status !== "succeeded") { |   if (true) {
 * @mutate supabase/functions/shop-checkout/index.ts | !Number.isInteger(cents) \|\| cents <= 0) return json({ error: "invalid_refund" }, 400); | false) return json({ error: "invalid_refund" }, 400);
 * @mutate supabase/functions/shop-checkout/index.ts |   const { data, error } = await asAdmin.rpc("shops_admin_refund_part", { |   const { data, error } = await admin.rpc("shops_admin_refund_part", {
 * @mutate supabase/functions/shop-checkout/index.ts |     ...(onTop ? { p_on_top_of: onTop } : {}), |
 * @mutate supabase/functions/shop-checkout/index.ts | ...(row.repeat ? { already: true } : {}) | ...({})
 * @mutate supabase/functions/_shared/shopRefunds.ts | key: "shop-refund-part" }, | key: "shop-refund" },
 * @mutate supabase/functions/declutter-money/index.ts |         const done = await sendShopRefund(stripe, admin, r, "part"); |         const done = "sent" as string;
 * @mutate supabase/functions/stripe-webhook/handlers/chargeRefundUpdated.ts |   if (meta.kind === "shop_refund" && meta.shop_refund_part_id) { |   if (false) {
 * @mutate supabase/functions/stripe-webhook/handlers/_visitTaxReversal.ts |     if (md.kind === "shop_refund" && md.shop_refund_part_id) exact.set( |     if (false) exact.set(
 */
import { beforeEach, describe, expect, it } from "vitest";
import { loadEdgeFunction } from "./harness";
import { setEnv, resetEnv } from "./mocks/deno-runtime";
import { scenario, resetSupabaseMock } from "./mocks/supabase";
import { resetSharedMocks, slackAlerts } from "./mocks/shared";
import { resetStripeMock, stripeMock } from "./mocks/stripe";
import { resetEmailMocks } from "./mocks/email";

const BUYER = "0000000c-0000-4000-8000-000000000001";
const MAKER = "0000000c-0000-4000-8000-000000000002";
const ADMIN = "0000000c-0000-4000-8000-000000000003";
const ORDER = "0000000c-0000-4000-8000-0000000000aa";
const PART = "0000000c-0000-4000-8000-0000000000fa";
const REQUEST = "0000000c-0000-4000-8000-0000000000fb";

const rpcs = (name: string) => (scenario.rpcCalls ?? []).filter((c) => c.name === name);
const part = (over: Record<string, unknown> = {}) => ({
  refund_id: PART, order_id: ORDER, buyer_id: BUYER, seller_id: MAKER, payment_intent_id: "pi_shop", refund_cents: 560,
  livemode: true, checkout_session_id: "cs_live_shop", attempts: 0, status: "pending", items_cents: 500, shop_share_from: "payout", ...over,
});

beforeEach(() => {
  resetEnv();
  resetStripeMock();
  resetSupabaseMock();
  resetSharedMocks();
  resetEmailMocks();
  setEnv({
    SUPABASE_URL: "https://x.supabase.co", SUPABASE_ANON_KEY: "anon-key", SUPABASE_SERVICE_ROLE_KEY: "service-key",
    STRIPE_SECRET_KEY: "sk_live_shops", STRIPE_TEST_SECRET_KEY: "sk_test_shops", STRIPE_WEBHOOK_SECRET: "whsec_live", CRON_SECRET: "cron-secret",
  });
  scenario.reads.test_accounts = { rows: [] };
  scenario.reads.shop_orders = { rows: [{
    id: ORDER, buyer_id: BUYER, seller_id: MAKER, status: "handed_over", stripe_checkout_session_id: "cs_live_shop",
    stripe_payment_intent_id: "pi_shop", payment_livemode: true, captured_at: "2026-10-18T10:00:00Z",
  }] };
  scenario.authUser = { id: ADMIN, email: "a@test.dev", email_confirmed_at: "2026-10-01T00:00:00Z" };
  scenario.rpc.shop_refund_part_executed = "succeeded";
  stripeMock.refunds.create.mockResolvedValue({ id: "re_part", status: "succeeded" });
});

async function press(over: Record<string, unknown> = {}) {
  const fn = await loadEdgeFunction("shop-checkout");
  const res = await fn.fetch(fn.request({ headers: { Authorization: "Bearer member-jwt" }, body: {
    action: "admin_partial_refund", order_id: ORDER, items_cents: 500, reason: "damaged", note: "one jar broke", request_id: REQUEST, ...over,
  } }));
  return { http: res.status, body: JSON.parse(await res.text()) as Record<string, unknown> };
}

describe("shop-checkout admin_partial_refund", () => {
  it("decides as the caller, then sends one refund under the part's own key", async () => {
    scenario.rpc.shops_admin_refund_part = part();
    const r = await press();
    expect(r).toEqual({ http: 200, body: { refunded: true, refund_cents: 560, items_cents: 500, shop_share_from: "payout", refund: "sent" } });
    const call = rpcs("shops_admin_refund_part")[0];
    expect(scenario.clients?.[call.client ?? -1]?.key).toBe("anon-key");
    expect(call.args).toEqual({ p_order_id: ORDER, p_items_cents: 500, p_reason: "damaged", p_note: "one jar broke", p_request_id: REQUEST });
    expect(stripeMock.refunds.create).toHaveBeenCalledTimes(1);
    const [params, opts] = stripeMock.refunds.create.mock.calls[0];
    expect(params).toMatchObject({ payment_intent: "pi_shop", amount: 560, metadata: { kind: "shop_refund", shop_refund_part_id: PART, order_id: ORDER } });
    expect(opts).toEqual({ idempotencyKey: `shop-refund-part-${PART}` });
    expect(rpcs("shop_refund_part_executed")).toHaveLength(1);
  });

  it("a second press of the same request sends nothing more", async () => {
    scenario.rpc.shops_admin_refund_part = part({ status: "succeeded" });
    expect((await press()).body.refund).toBe("sent");
    expect(stripeMock.refunds.create).not.toHaveBeenCalled();
  });

  it("a form opened again gets the first refund back: nothing is sent, and it says so", async () => {
    scenario.rpc.shops_admin_refund_part = { ...part({ status: "succeeded" }), repeat: true };
    expect((await press({ request_id: "0000000c-0000-4000-8000-0000000000fc" })).body).toMatchObject({ already: true, refund_cents: 560, refund: "sent" });
    expect(stripeMock.refunds.create).not.toHaveBeenCalled();
  });

  it("a first refund that never reached the bank goes out under its own key when the form is opened again", async () => {
    scenario.rpc.shops_admin_refund_part = { ...part(), repeat: true };
    expect((await press({ request_id: "0000000c-0000-4000-8000-0000000000fc" })).body.already).toBe(true);
    expect(stripeMock.refunds.create.mock.calls.map((c) => c[1])).toEqual([{ idempotencyKey: `shop-refund-part-${PART}` }]);
  });

  it("one more refund of the same amount tells the SQL how many the admin saw", async () => {
    scenario.rpc.shops_admin_refund_part = part();
    await press({ on_top_of: 1 });
    expect(rpcs("shops_admin_refund_part")[0].args).toMatchObject({ p_on_top_of: 1 });
  });

  it("a refund Stripe refuses stays due and says so", async () => {
    scenario.rpc.shops_admin_refund_part = part();
    scenario.rpc.shop_refund_part_executed = "failed";
    stripeMock.refunds.create.mockRejectedValue(new Error("card_declined"));
    expect((await press()).body.refund).toBe("pending");
  });

  it.each([0, -5, 12.5, "500", undefined])("refuses %s as an amount before any decision", async (items_cents) => {
    scenario.rpc.shops_admin_refund_part = part();
    expect(await press({ items_cents })).toEqual({ http: 400, body: { error: "invalid_refund" } });
    expect(rpcs("shops_admin_refund_part")).toHaveLength(0);
  });
});

describe("after the decision", () => {
  it("declutter-money sends a part that was not sent when it was decided", async () => {
    const fn = await loadEdgeFunction("declutter-money");
    scenario.rpc.shop_refund_sweep = { no_ready_photo_refunded: 0 };
    scenario.rpc.shop_refund_parts_due = [part({ attempts: 2 })];
    const res = await fn.fetch(fn.request({ headers: { Authorization: "Bearer cron-secret" } }));
    expect(res.status).toBe(200);
    expect(stripeMock.refunds.create.mock.calls.map((c) => [c[0].amount, c[1]])).toEqual([[560, { idempotencyKey: `shop-refund-part-${PART}-r2` }]]);
  });

  async function deliver(event: Record<string, unknown>) {
    const fn = await loadEdgeFunction("stripe-webhook");
    stripeMock.webhooks.constructEventAsync.mockResolvedValue({ livemode: true, created: 1_760_000_000, ...event });
    return fn.fetch(fn.request({ headers: { "stripe-signature": "t=1,v1=x" }, rawBody: "{}" } as Parameters<typeof fn.request>[0]));
  }
  const REFUND = { id: "re_part", amount: 560, created: 50, status: "succeeded", charge: "ch_shop",
    metadata: { kind: "shop_refund", shop_refund_part_id: PART, order_id: ORDER } };

  it("a part the bank turns away reopens its row and pages ops", async () => {
    scenario.rpc.shop_refund_part_reversed = "reopened";
    const res = await deliver({ id: "evt_part_fail", type: "charge.refund.updated", data: { object: { ...REFUND, status: "failed", payment_intent: "pi_shop" } } });
    expect(res.status).toBe(200);
    expect(rpcs("shop_refund_part_reversed").map((c) => c.args)).toMatchObject([{ p_id: PART, p_stripe_refund_id: "re_part" }]);
    expect(rpcs("shop_refund_reopen_or_hold")).toHaveLength(0);
    expect((slackAlerts as Array<{ title: string }>).some((a) => /part refund failed/i.test(a.title))).toBe(true);
  });

  it("the tax record takes back exactly the part, even on an order with an untaxed delivery line", async () => {
    stripeMock.refunds.list.mockResolvedValue({ data: [REFUND], has_more: false });
    stripeMock.paymentIntents.retrieve.mockResolvedValue({ id: "pi_shop", metadata: { kind: "shop_order", order_id: ORDER, tax_calculation: "taxcalc_1", tax_transaction_id: "tax_txn_shop" } });
    stripeMock.tax.transactions.listLineItems.mockResolvedValue({ data: [{ amount: 5275, amount_tax: 150, tax_behavior: "exclusive" }], has_more: false });
    stripeMock.tax.transactions.createReversal.mockResolvedValue({ id: "taxrev_part" });
    const res = await deliver({ id: "evt_part_ok", type: "charge.refunded",
      data: { object: { id: "ch_shop", payment_intent: "pi_shop", amount: 6625, amount_captured: 6625, amount_refunded: 560, metadata: { kind: "shop_order", order_id: ORDER } } } });
    expect(res.status).toBe(200);
    expect(stripeMock.tax.transactions.createReversal.mock.calls[0]?.[0]).toMatchObject({ mode: "partial", flat_amount: -560, reference: "refund:re_part" });
  });
});
