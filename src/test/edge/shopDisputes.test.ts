/**
 * SHO-293 (Shops deep audit 12-03): a card dispute on an ordinary Shops order was never recorded. The dispute
 * handlers look up `jobs` (and Declutter orders, and downloads only), so the shop payout kept its place in the queue,
 * failed on the disputed charge 12 times and gave up; and because Stripe leaves `charge.disputed` true after a dispute
 * closes, a WON dispute left the shop unpaid for good. Now (DEC-282's rule, for Shops):
 *  - the payout run holds a disputed order's shop payout for review at once (no try used, nothing sent);
 *  - a charge whose disputes are ALL won or warning_closed is whole again, so a released payout pays;
 *  - the dispute webhook holds the order's unpaid shop payout and pages ops with the shop and the order;
 *  - the closed webhook pages ops with the outcome and what to do (release a won one; decide a paid lost one's transfer).
 * Runs the REAL function sources through the edge harness; Stripe and Supabase are doubled (Stripe is LIVE on prod:
 * nothing here reaches it).
 *
 * @mutate supabase/functions/declutter-money/index.ts |        if (e instanceof ChargeDisputed) {\n          // SHO-293 |        if (false) {\n          // SHO-293
 * @mutate supabase/functions/declutter-money/index.ts |  return listed.data.every((d) => d.status === "won" \|\| d.status === "warning_closed"); |  return false;
 * @mutate supabase/functions/declutter-money/index.ts |  if (listed.has_more \|\| listed.data.length === 0) return false; |  if (listed.has_more) return false;
 * @mutate supabase/functions/stripe-webhook/handlers/chargeDisputeCreated.ts |  if (mode === "created") await shopDisputeOpened( |  if (false) await shopDisputeOpened(
 * @mutate supabase/functions/stripe-webhook/handlers/_shopDispute.ts |    if (r.status === "pending" \|\| r.status === "failed") { |    if (false) {
 * @mutate supabase/functions/stripe-webhook/handlers/_shopDispute.ts |    supabase.from("shop_orders").select(cols).eq("balance_payment_intent_id", piId), |    supabase.from("shop_orders").select(cols).eq("id", "none"),
 * @mutate supabase/functions/stripe-webhook/handlers/chargeDisputeClosed.ts |  await shopDisputeClosed(supabase, closedPiId, closedDispute.id, outcome, logStep); |
 * @mutate supabase/functions/stripe-webhook/handlers/_shopDispute.ts |      const maybeSent = Number(r.attempts ?? 0) > 0 \|\| marked.has(r.id); |      const maybeSent = false;
 */
import { describe, it, expect, beforeEach } from "vitest";
import { loadEdgeFunction } from "./harness";
import { setEnv, resetEnv } from "./mocks/deno-runtime";
import { scenario, resetSupabaseMock } from "./mocks/supabase";
import { resetSharedMocks, slackAlerts } from "./mocks/shared";
import { resetStripeMock, stripeMock } from "./mocks/stripe";
import { resetEmailMocks } from "./mocks/email";

const BUYER = "0000000f-0000-4000-8000-000000000001";
const SELLER = "0000000f-0000-4000-8000-000000000002";
const SHOP = "0000000f-0000-4000-8000-0000000000bb";
const ORDER = "0000000f-0000-4000-8000-0000000000aa";
const PAYOUT = "0000000f-0000-4000-8000-0000000000cc";

const rpcs = (name: string) => (scenario.rpcCalls ?? []).filter((c) => c.name === name);
const args = (name: string) => rpcs(name).map((c) => c.args as Record<string, unknown>);
const alerts = () => slackAlerts as Array<{ severity?: string; title?: string; message?: string; fields?: Record<string, string> }>;
const shopPayoutRow = (o: Record<string, unknown> = {}) => ({
  payout_id: PAYOUT, order_id: ORDER, buyer_id: BUYER, seller_id: SELLER, amount_cents: 1800,
  stripe_account_id: "acct_shop1", payment_intent_id: "pi_shop1", livemode: true, checkout_session_id: "cs_live_shop1",
  attempts: 0, refunds_recorded_cents: 0, ...o,
});

async function runMoney(shopPayouts: unknown[]) {
  setEnv({
    SUPABASE_URL: "https://x.supabase.co", SUPABASE_ANON_KEY: "anon-key", SUPABASE_SERVICE_ROLE_KEY: "service-key",
    STRIPE_SECRET_KEY: "sk_live_shops", STRIPE_TEST_SECRET_KEY: "sk_test_shops",
  });
  scenario.rpc.declutter_payouts_due = [];
  scenario.rpc.declutter_manager_payouts_due = [];
  scenario.rpc.declutter_refunds_due = [];
  scenario.rpc.helpr_task_payouts_due = [];
  scenario.rpc.declutter_delivery_refunds_due = [];
  scenario.rpc.shop_holds_to_release = [];
  scenario.rpc.shop_captures_due = [];
  scenario.rpc.shop_order_sweep = { no_answer: 0, page_unpaid: 0 };
  scenario.rpc.shop_handover_sweep = { auto_handed_over: 0 };
  scenario.rpc.shop_payouts_due = shopPayouts;
  scenario.rpc.shop_payout_executed = (a: { p_succeeded?: boolean }) => (a?.p_succeeded ? "succeeded" : "failed");
  scenario.rpc.payout_payee_wait_seen = { page_due: true, waiting_since: "2026-12-15T00:00:00Z", payee_seed: false };
  const fn = await loadEdgeFunction("declutter-money");
  const res = await fn.fetch(fn.request({ url: "https://edge.test/declutter-money", headers: { Authorization: "Bearer service-key" }, body: {} }));
  return res.status;
}

async function disputeWebhook(type: string, status: string) {
  setEnv({
    SUPABASE_URL: "https://x.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "service-key",
    STRIPE_SECRET_KEY: "sk_test_abc", STRIPE_WEBHOOK_SECRET: "whsec_test_secret",
  });
  const fn = await loadEdgeFunction("stripe-webhook");
  stripeMock.webhooks.constructEventAsync.mockResolvedValue({
    id: `evt_sho293_${status}_${type}`, type,
    data: { object: { id: "dp_sho293", status, amount: 1980, reason: "fraudulent", payment_intent: "pi_shop1", charge: "ch_shop1" } },
  });
  scenario.rpc.shop_digital_dispute_event = "not_digital";
  scenario.rpc.payout_hold_for_review = true;
  scenario.reads.jobs = { rows: [] };
  scenario.reads.declutter_orders = { rows: [] };
  const res = await fn.fetch(fn.request({ rawBody: "{}", headers: { "stripe-signature": "t=1,v1=abc", "content-type": "application/json" } }));
  return res.status;
}

beforeEach(() => {
  resetEnv();
  resetStripeMock();
  resetSupabaseMock();
  resetSharedMocks();
  resetEmailMocks();
  scenario.reads.test_accounts = { rows: [] };
  scenario.reads.ban_settlement_queue = { rows: [] };
  scenario.reads.payout_holds = { rows: [] };
  scenario.reads.profiles = { rows: [{ user_id: BUYER, is_seed: false }, { user_id: SELLER, is_seed: false }] };
  stripeMock.accounts.retrieve.mockResolvedValue({ id: "acct_shop1", capabilities: { transfers: "active" }, payouts_enabled: true });
  stripeMock.transfers.list.mockResolvedValue({ data: [], has_more: false });
  stripeMock.transfers.create.mockResolvedValue({ id: "tr_shop1", destination: "acct_shop1" });
});

const chargeDisputed = () => stripeMock.paymentIntents.retrieve.mockResolvedValue({
  id: "pi_shop1", status: "succeeded", latest_charge: { id: "ch_shop1", amount: 1980, amount_refunded: 0, disputed: true },
});

describe("SHO-293: the payout run and a disputed Shops charge", () => {
  it("an open dispute holds the shop payout for review at once: nothing sent, no try used", async () => {
    chargeDisputed();
    stripeMock.disputes.list.mockResolvedValue({ data: [{ id: "dp_1", status: "needs_response" }], has_more: false });
    // The run records the hold as a defect (DEC-282's rule), so it answers 500 for ops; the row itself is held below.
    await runMoney([shopPayoutRow()]);
    expect(stripeMock.transfers.create).not.toHaveBeenCalled();
    expect(rpcs("shop_payout_executed")).toHaveLength(0);
    expect(args("payout_hold_for_review")).toEqual([
      { p_kind: "shop", p_id: PAYOUT, p_category: "data_defect", p_reason: "card dispute open on this order" },
    ]);
  });

  it("a WON dispute (charge.disputed still true) pays the shop from the order's charge", async () => {
    chargeDisputed();
    stripeMock.disputes.list.mockResolvedValue({ data: [{ id: "dp_1", status: "won" }], has_more: false });
    expect(await runMoney([shopPayoutRow()])).toBe(200);
    expect(stripeMock.disputes.list).toHaveBeenCalledWith(expect.objectContaining({ charge: "ch_shop1" }));
    expect(stripeMock.transfers.create).toHaveBeenCalledTimes(1);
    expect(stripeMock.transfers.create.mock.calls[0][0]).toMatchObject({ amount: 1800, source_transaction: "ch_shop1" });
    expect(rpcs("payout_hold_for_review")).toHaveLength(0);
  });

  it("an inquiry that closed (warning_closed) pays too; one lost dispute among won ones does not", async () => {
    chargeDisputed();
    stripeMock.disputes.list.mockResolvedValue({ data: [{ id: "dp_1", status: "warning_closed" }], has_more: false });
    await runMoney([shopPayoutRow()]);
    expect(stripeMock.transfers.create).toHaveBeenCalledTimes(1);

    resetStripeMock();
    resetSupabaseMock();
    scenario.reads.test_accounts = { rows: [] };
    scenario.reads.ban_settlement_queue = { rows: [] };
    scenario.reads.payout_holds = { rows: [] };
    stripeMock.accounts.retrieve.mockResolvedValue({ id: "acct_shop1", capabilities: { transfers: "active" }, payouts_enabled: true });
    stripeMock.transfers.list.mockResolvedValue({ data: [], has_more: false });
    chargeDisputed();
    stripeMock.disputes.list.mockResolvedValue({ data: [{ id: "dp_1", status: "won" }, { id: "dp_2", status: "lost" }], has_more: false });
    await runMoney([shopPayoutRow()]);
    expect(stripeMock.transfers.create).not.toHaveBeenCalled();
    expect(args("payout_hold_for_review").map((a) => a.p_kind)).toEqual(["shop"]);
  });

  it("no dispute listed for a disputed charge fails closed (held, not paid)", async () => {
    chargeDisputed();
    stripeMock.disputes.list.mockResolvedValue({ data: [], has_more: false });
    await runMoney([shopPayoutRow()]);
    expect(stripeMock.transfers.create).not.toHaveBeenCalled();
    expect(args("payout_hold_for_review").map((a) => a.p_kind)).toEqual(["shop"]);
  });
});

describe("SHO-293: the dispute webhooks on a Shops order", () => {
  it("opened: holds the unpaid shop payout and pages ops with the shop and the order", async () => {
    scenario.reads.shop_orders = { rows: [{ id: ORDER, shop_id: SHOP }] };
    scenario.reads.shop_payouts = { rows: [{ id: PAYOUT, order_id: ORDER, status: "pending", amount_cents: 1800, stripe_transfer_id: null, attempts: 0 }] };
    expect(await disputeWebhook("charge.dispute.created", "needs_response")).toBe(200);
    expect(args("payout_hold_for_review")).toEqual([
      { p_kind: "shop", p_id: PAYOUT, p_category: "data_defect", p_reason: "card dispute dp_sho293 open on this order" },
    ]);
    const page = alerts().find((a) => a.title === "Card dispute on a Shops order");
    expect(page?.severity).toBe("critical");
    expect(page?.message).toContain(`Shops order ${ORDER}`);
    expect(page?.message).toContain("No transfer to the shop has gone out yet.");
    expect(page?.fields).toMatchObject({ Shop: SHOP, Order: ORDER, "Payment intent": "pi_shop1" });
    const reads = (scenario.readQueries ?? []).filter((r) => r.table === "shop_orders");
    expect(reads.some((r) => r.filters.some((f) => f.column === "stripe_payment_intent_id" && f.value === "pi_shop1"))).toBe(true);
    expect(reads.some((r) => r.filters.some((f) => f.column === "balance_payment_intent_id" && f.value === "pi_shop1"))).toBe(true);
  });

  it("opened after the shop was paid: nothing to hold, and ops is told which transfer went out", async () => {
    scenario.reads.shop_orders = { rows: [{ id: ORDER, shop_id: SHOP }] };
    scenario.reads.shop_payouts = { rows: [{ id: PAYOUT, order_id: ORDER, status: "succeeded", amount_cents: 1800, stripe_transfer_id: "tr_paid", attempts: 1 }] };
    expect(await disputeWebhook("charge.dispute.created", "needs_response")).toBe(200);
    expect(rpcs("payout_hold_for_review")).toHaveLength(0);
    expect(alerts().find((a) => a.title === "Card dispute on a Shops order")?.message).toContain("The shop was already paid");
  });

  it("opened on a payout the run already tried: held as needs_reconcile (search Stripe first)", async () => {
    scenario.reads.shop_orders = { rows: [{ id: ORDER, shop_id: SHOP }] };
    scenario.reads.shop_payouts = { rows: [{ id: PAYOUT, order_id: ORDER, status: "failed", amount_cents: 1800, stripe_transfer_id: null, attempts: 2 }] };
    await disputeWebhook("charge.dispute.created", "needs_response");
    expect(args("payout_hold_for_review").map((a) => a.p_category)).toEqual(["needs_reconcile"]);
  });

  it("the rest charge of a two-charge order finds the order too", async () => {
    scenario.reads.shop_orders = { rows: [], eqOverrides: [{ column: "balance_payment_intent_id", value: "pi_shop1", result: { rows: [{ id: ORDER, shop_id: SHOP }] } }] };
    scenario.reads.shop_payouts = { rows: [{ id: PAYOUT, order_id: ORDER, status: "pending", amount_cents: 1800, stripe_transfer_id: null, attempts: 0 }] };
    await disputeWebhook("charge.dispute.created", "needs_response");
    expect(args("payout_hold_for_review").map((a) => a.p_id)).toEqual([PAYOUT]);
  });

  it("closed WON: ops is told to release the held payout", async () => {
    scenario.reads.shop_orders = { rows: [{ id: ORDER, shop_id: SHOP }] };
    scenario.reads.shop_payouts = { rows: [{ id: PAYOUT, order_id: ORDER, status: "held_for_review", amount_cents: 1800, stripe_transfer_id: null, attempts: 0 }] };
    expect(await disputeWebhook("charge.dispute.closed", "won")).toBe(200);
    const page = alerts().find((a) => a.title === "Card dispute won on a Shops order");
    expect(page?.message).toContain(`Release shop payout ${PAYOUT}`);
    expect(page?.fields).toMatchObject({ Shop: SHOP, Order: ORDER });
  });

  it("closed LOST after the shop was paid: a critical page names the transfer to decide on", async () => {
    scenario.reads.shop_orders = { rows: [{ id: ORDER, shop_id: SHOP }] };
    scenario.reads.shop_payouts = { rows: [{ id: PAYOUT, order_id: ORDER, status: "succeeded", amount_cents: 1800, stripe_transfer_id: "tr_paid", attempts: 1 }] };
    expect(await disputeWebhook("charge.dispute.closed", "lost")).toBe(200);
    const page = alerts().find((a) => a.title === "Card dispute closed on a Shops order");
    expect(page?.severity).toBe("critical");
    expect(page?.message).toContain("tr_paid");
    expect(page?.message).toContain("Decide in Stripe whether to reverse that transfer");
  });

  it("a payment that is not a Shops order pages nothing about Shops", async () => {
    scenario.reads.shop_orders = { rows: [] };
    await disputeWebhook("charge.dispute.created", "needs_response");
    await disputeWebhook("charge.dispute.closed", "won");
    expect(rpcs("payout_hold_for_review")).toHaveLength(0);
    expect(alerts().some((a) => /Shops order/.test(a.title ?? ""))).toBe(false);
  });
});
