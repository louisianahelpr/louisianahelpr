/**
 * Fix queue 1203, packet Q4-32 (the payout run and the dispute webhook). Runs the REAL function sources through the
 * edge harness; Stripe and Supabase are doubled (Stripe is LIVE on prod: nothing here reaches it).
 *
 * DEC-281: a gift-paid order's seller or manager payout has no source_transaction, so it draws on the platform's
 * available balance. When that was short, Stripe answered balance_insufficient and every run used up a try (12 tries,
 * then "didn't go through"). Now the balance is read first and a short one is a wait with no try used, a
 * balance_insufficient answer from Stripe is a day's wait with no try used, and ops gets one critical page a day.
 * @mutate supabase/functions/declutter-money/index.ts |    if (available >= amountCents) return false; |    return false;
 * @mutate supabase/functions/declutter-money/index.ts |          if (await giftBalanceShort(stripe, "declutter", p.payout_id, p.seller_id, p.amount_cents)) continue; |
 * @mutate supabase/functions/declutter-money/index.ts |          if (await giftBalanceShort(stripe, "declutter_manager", p.payout_id, p.manager_id, p.amount_cents)) continue; |
 * @mutate supabase/functions/declutter-money/index.ts |  return err?.code === "balance_insufficient" \|\| err?.raw?.code === "balance_insufficient"; |  return false;
 * @mutate supabase/functions/declutter-money/index.ts |  if (giftBalanceShortCents > 0) { |  if (false) {
 *
 * DEC-282: a card dispute on a Declutter charge threw "not whole", which the run counted as a failed try every time
 * while the sale card said "we'll try again". Now the row is held for review at once (no try), and the dispute
 * webhook holds the order's unpaid seller and manager payouts and pages ops.
 * @mutate supabase/functions/declutter-money/index.ts |  if (pi.status === "succeeded" && ch && ch.amount_refunded <= known && ch.disputed) { |  if (false) {
 * @mutate supabase/functions/declutter-money/index.ts |      if (e instanceof ChargeDisputed) {\n        // DEC-282 |      if (false) {\n        // DEC-282
 * @mutate supabase/functions/stripe-webhook/handlers/chargeDisputeCreated.ts |  if (mode === "created") await declutterDisputeOpened( |  if (false) await declutterDisputeOpened(
 * @mutate supabase/functions/stripe-webhook/handlers/_declutterDispute.ts |    if (r.status === "pending" \|\| r.status === "failed") { |    if (false) {
 * A row the run already tried or marked as sending may have a transfer in flight: needs_reconcile, not data_defect.
 * @mutate supabase/functions/stripe-webhook/handlers/_declutterDispute.ts | p_category: maybeSent ? "needs_reconcile" : "data_defect", | p_category: "data_defect",
 * @mutate supabase/functions/stripe-webhook/handlers/_declutterDispute.ts | const maybeSent = Number(r.attempts ?? 0) > 0 \|\| marked.has(`${r.kind}:${r.id}`); | const maybeSent = marked.has(`${r.kind}:${r.id}`);
 * @mutate supabase/functions/stripe-webhook/handlers/_declutterDispute.ts |     return ids.map((id) => `${kind}:${id}`); |     return [];
 */
import { describe, it, expect, beforeEach } from "vitest";
import { loadEdgeFunction } from "../edge/harness";
import { setEnv, resetEnv } from "../edge/mocks/deno-runtime";
import { scenario, resetSupabaseMock } from "../edge/mocks/supabase";
import { resetSharedMocks, slackAlerts } from "../edge/mocks/shared";
import { resetStripeMock, stripeMock } from "../edge/mocks/stripe";
import { resetEmailMocks } from "../edge/mocks/email";

const BUYER = "0000000e-0000-4000-8000-000000000001";
const SELLER = "0000000e-0000-4000-8000-000000000002";
const MANAGER = "0000000e-0000-4000-8000-000000000003";
const ORDER = "0000000e-0000-4000-8000-0000000000aa";
const PAYOUT = "0000000e-0000-4000-8000-0000000000cc";
const MPAYOUT = "0000000e-0000-4000-8000-0000000000dd";

const sellerRow = (o: Record<string, unknown> = {}) => ({
  payout_id: PAYOUT, order_id: ORDER, buyer_id: BUYER, seller_id: SELLER, amount_cents: 2800,
  stripe_account_id: "acct_seller", payment_intent_id: null, attempts: 0, refunds_recorded_cents: 0, gift_cents: 4000, ...o,
});
const managerRow = (o: Record<string, unknown> = {}) => ({
  payout_id: MPAYOUT, order_id: ORDER, buyer_id: BUYER, seller_id: SELLER, manager_id: MANAGER, amount_cents: 400,
  stripe_account_id: "acct_manager", payment_intent_id: null, attempts: 0, refunds_recorded_cents: 0, gift_cents: 4000, ...o,
});
const rpcs = (name: string) => (scenario.rpcCalls ?? []).filter((c) => c.name === name);
const args = (name: string) => rpcs(name).map((c) => c.args as Record<string, unknown>);
const alerts = () => slackAlerts as Array<{ severity?: string; title?: string; message?: string; oncePerDayKey?: string }>;

async function runMoney(opts: { payouts?: unknown[]; managerPayouts?: unknown[] }) {
  setEnv({
    SUPABASE_URL: "https://x.supabase.co", SUPABASE_ANON_KEY: "anon-key", SUPABASE_SERVICE_ROLE_KEY: "service-key",
    STRIPE_SECRET_KEY: "sk_live_declutter", STRIPE_TEST_SECRET_KEY: "sk_test_declutter",
  });
  scenario.rpc.declutter_payouts_due = opts.payouts ?? [];
  scenario.rpc.declutter_manager_payouts_due = opts.managerPayouts ?? [];
  scenario.rpc.helpr_task_payouts_due = [];
  scenario.rpc.declutter_refunds_due = [];
  scenario.rpc.declutter_delivery_refunds_due = [];
  scenario.rpc.declutter_payout_executed = (a: { p_succeeded?: boolean }) => (a?.p_succeeded ? "succeeded" : "failed");
  scenario.rpc.declutter_manager_payout_executed = (a: { p_succeeded?: boolean }) => (a?.p_succeeded ? "succeeded" : "failed");
  scenario.rpc.payout_payee_wait_seen = { page_due: true, waiting_since: "2026-12-05T00:00:00Z", payee_seed: false };
  const fn = await loadEdgeFunction("declutter-money");
  const res = await fn.fetch(fn.request({ url: "https://edge.test/declutter-money", headers: { Authorization: "Bearer service-key" }, body: {} }));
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
  scenario.reads.declutter_refunds = { rows: [] };
  scenario.reads.profiles = { rows: [{ user_id: BUYER, email: "buyer@example.test" }] };
  stripeMock.accounts.retrieve.mockImplementation(async (id: string) => ({ id, capabilities: { transfers: "active" }, payouts_enabled: true }));
  stripeMock.transfers.list.mockResolvedValue({ data: [], has_more: false });
  let n = 0;
  stripeMock.transfers.create.mockImplementation(async (p: Record<string, unknown>) => ({ id: `tr_${++n}`, ...p }));
  stripeMock.paymentIntents.retrieve.mockResolvedValue({
    id: "pi_order1", status: "succeeded", latest_charge: { id: "ch_order1", amount: 4000, amount_refunded: 0, disputed: false },
  });
});

describe("DEC-281: gift-paid payouts wait on a short platform balance, with no try used", () => {
  it("DEC-281: a balance below the payout: nothing is sent or marked, the row waits, no failed try, one critical page with the total", async () => {
    stripeMock.balance.retrieve.mockResolvedValue({ available: [{ currency: "usd", amount: 1000 }] });
    await runMoney({ payouts: [sellerRow()], managerPayouts: [managerRow({ amount_cents: 1500 })] });
    expect(stripeMock.transfers.create).not.toHaveBeenCalled();
    expect(rpcs("payout_mark_sending")).toHaveLength(0);
    expect(rpcs("declutter_payout_executed")).toHaveLength(0);
    expect(rpcs("declutter_manager_payout_executed")).toHaveLength(0);
    expect(args("payout_defer").map((a) => [a.p_kind, a.p_minutes])).toEqual([["declutter", 60], ["declutter_manager", 60]]);
    expect(args("payout_payee_wait_seen").map((a) => a.p_category)).toEqual(["transient", "transient"]);
    expect(rpcs("payout_hold_for_review")).toHaveLength(0);
    const page = alerts().filter((a) => a.title === "Platform balance too low for gift-paid payouts");
    expect(page).toHaveLength(1);
    expect(page[0].severity).toBe("critical");
    expect(page[0].message).toContain("$43.00 waiting");
  });

  it("DEC-281: a balance that covers it: the payout is sent as before, and no page", async () => {
    stripeMock.balance.retrieve.mockResolvedValue({ available: [{ currency: "usd", amount: 1_000_000 }] });
    await runMoney({ payouts: [sellerRow()] });
    expect(stripeMock.transfers.create).toHaveBeenCalledTimes(1);
    expect(alerts().some((a) => a.title === "Platform balance too low for gift-paid payouts")).toBe(false);
  });

  it("DEC-281: an unreadable balance waits too (fails closed), with no try used", async () => {
    stripeMock.balance.retrieve.mockRejectedValue(new Error("boom"));
    await runMoney({ payouts: [sellerRow()] });
    expect(stripeMock.transfers.create).not.toHaveBeenCalled();
    expect(rpcs("declutter_payout_executed")).toHaveLength(0);
    expect(args("payout_defer")[0]).toMatchObject({ p_kind: "declutter", p_minutes: 15 });
  });

  it("DEC-281: Stripe answers balance_insufficient at the send: a day's wait, never a failed try, seller and manager alike", async () => {
    stripeMock.balance.retrieve.mockResolvedValue({ available: [{ currency: "usd", amount: 1_000_000 }] });
    stripeMock.transfers.create.mockRejectedValue(Object.assign(new Error("Insufficient funds in Stripe account."), {
      type: "StripeInvalidRequestError", statusCode: 400, code: "balance_insufficient",
    }));
    await runMoney({ payouts: [sellerRow()], managerPayouts: [managerRow()] });
    expect(stripeMock.transfers.create).toHaveBeenCalledTimes(2);
    expect(rpcs("declutter_payout_executed")).toHaveLength(0);
    expect(rpcs("declutter_manager_payout_executed")).toHaveLength(0);
    expect(args("payout_defer").map((a) => [a.p_kind, a.p_minutes])).toEqual([["declutter", 1440], ["declutter_manager", 1440]]);
    expect(alerts().filter((a) => a.title === "Platform balance too low for gift-paid payouts")[0]?.message).toContain("$32.00 waiting");
  });
});

describe("DEC-282: a card dispute on a Declutter charge holds the payout for review", () => {
  const disputed = () => stripeMock.paymentIntents.retrieve.mockResolvedValue({
    id: "pi_order1", status: "succeeded", latest_charge: { id: "ch_order1", amount: 4000, amount_refunded: 0, disputed: true },
  });

  it("DEC-282: the payout run holds a disputed order's seller and manager payouts at once, uses no try, sends nothing", async () => {
    disputed();
    await runMoney({
      payouts: [sellerRow({ gift_cents: 0, payment_intent_id: "pi_order1" })],
      managerPayouts: [managerRow({ gift_cents: 0, payment_intent_id: "pi_order1" })],
    });
    expect(stripeMock.transfers.create).not.toHaveBeenCalled();
    expect(rpcs("declutter_payout_executed")).toHaveLength(0);
    expect(rpcs("declutter_manager_payout_executed")).toHaveLength(0);
    expect(args("payout_hold_for_review")).toEqual([
      { p_kind: "declutter", p_id: PAYOUT, p_category: "data_defect", p_reason: "card dispute open on this order" },
      { p_kind: "declutter_manager", p_id: MPAYOUT, p_category: "data_defect", p_reason: "card dispute open on this order" },
    ]);
  });

  it("DEC-282: a gift-paid order whose card part is disputed is held the same way", async () => {
    disputed();
    stripeMock.balance.retrieve.mockResolvedValue({ available: [{ currency: "usd", amount: 1_000_000 }] });
    await runMoney({ payouts: [sellerRow({ gift_cents: 1000, payment_intent_id: "pi_order1" })] });
    expect(stripeMock.transfers.create).not.toHaveBeenCalled();
    expect(rpcs("declutter_payout_executed")).toHaveLength(0);
    expect(args("payout_hold_for_review").map((a) => a.p_reason)).toEqual(["card dispute open on this order"]);
  });

  it("DEC-282: a charge refunded beyond what was recorded is unchanged (still a failed try)", async () => {
    stripeMock.paymentIntents.retrieve.mockResolvedValue({
      id: "pi_order1", status: "succeeded", latest_charge: { id: "ch_order1", amount: 4000, amount_refunded: 9000, disputed: true },
    });
    await runMoney({ payouts: [sellerRow({ gift_cents: 0, payment_intent_id: "pi_order1" })] });
    expect(args("declutter_payout_executed")[0]).toMatchObject({ p_succeeded: false });
    expect(rpcs("payout_hold_for_review")).toHaveLength(0);
  });

  async function disputeWebhook(status = "needs_response", type = "charge.dispute.created") {
    setEnv({
      SUPABASE_URL: "https://x.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "service-key",
      STRIPE_SECRET_KEY: "sk_test_abc", STRIPE_WEBHOOK_SECRET: "whsec_test_secret",
    });
    const fn = await loadEdgeFunction("stripe-webhook");
    stripeMock.webhooks.constructEventAsync.mockResolvedValue({
      id: `evt_dec282_${status}_${type}`, type,
      data: { object: { id: "dp_dec282", status, amount: 4000, reason: "fraudulent", payment_intent: "pi_decl", charge: "ch_decl" } },
    });
    scenario.rpc.shop_digital_dispute_event = "not_digital";
    scenario.rpc.payout_hold_for_review = true;
    const res = await fn.fetch(fn.request({ rawBody: "{}", headers: { "stripe-signature": "t=1,v1=abc", "content-type": "application/json" } }));
    return res.status;
  }

  it("DEC-282: the dispute webhook holds the order's unpaid payouts and tells ops a transfer already went out", async () => {
    scenario.reads.jobs = { rows: [] };
    scenario.reads.declutter_orders = { rows: [{ id: ORDER }] };
    scenario.reads.declutter_payouts = { rows: [{ id: PAYOUT, order_id: ORDER, status: "succeeded", amount_cents: 2800, stripe_transfer_id: "tr_paid" }] };
    scenario.reads.declutter_manager_payouts = { rows: [{ id: MPAYOUT, order_id: ORDER, status: "pending", amount_cents: 400, stripe_transfer_id: null }] };
    expect(await disputeWebhook()).toBe(200);
    expect(args("payout_hold_for_review")).toEqual([
      { p_kind: "declutter_manager", p_id: MPAYOUT, p_category: "data_defect", p_reason: "card dispute dp_dec282 open on this order" },
    ]);
    const page = alerts().find((a) => a.title === "Card dispute on a Declutter order");
    expect(page?.severity).toBe("critical");
    expect(page?.message).toContain(`order ${ORDER}`);
    expect(page?.message).toContain("A transfer already went out");
    expect(page?.message).toContain("tr_paid");
    const q = (scenario.readQueries ?? []).find((r) => r.table === "declutter_orders");
    expect(q?.filters.some((f) => f.column === "stripe_payment_intent_id" && f.value === "pi_decl")).toBe(true);
  });

  it("DEC-282: a row the payout run already tried or marked as sending is held as needs_reconcile; an untouched one stays data_defect", async () => {
    const TRIED = "0000000e-0000-4000-8000-0000000000c1";
    const FRESH = "0000000e-0000-4000-8000-0000000000c2";
    scenario.reads.jobs = { rows: [] };
    scenario.reads.declutter_orders = { rows: [{ id: ORDER }] };
    scenario.reads.declutter_payouts = { rows: [
      { id: TRIED, order_id: ORDER, status: "failed", amount_cents: 2800, stripe_transfer_id: null, attempts: 2 },
      { id: FRESH, order_id: ORDER, status: "pending", amount_cents: 1500, stripe_transfer_id: null, attempts: 0 },
    ] };
    scenario.reads.declutter_manager_payouts = { rows: [{ id: MPAYOUT, order_id: ORDER, status: "pending", amount_cents: 400, stripe_transfer_id: null, attempts: 0 }] };
    scenario.rpc.payout_send_marks_for = (a: { p_kind?: string }) => (a?.p_kind === "declutter_manager" ? [MPAYOUT] : []);
    expect(await disputeWebhook()).toBe(200);
    const cat = Object.fromEntries(args("payout_hold_for_review").map((a) => [a.p_id as string, a.p_category]));
    expect(cat).toEqual({ [TRIED]: "needs_reconcile", [FRESH]: "data_defect", [MPAYOUT]: "needs_reconcile" });
    expect(args("payout_send_marks_for")).toEqual([
      { p_kind: "declutter", p_ids: [TRIED, FRESH] },
      { p_kind: "declutter_manager", p_ids: [MPAYOUT] },
    ]);
  });

  it("DEC-282: send marks that cannot be read hold every unpaid row as needs_reconcile (search Stripe first)", async () => {
    scenario.reads.jobs = { rows: [] };
    scenario.reads.declutter_orders = { rows: [{ id: ORDER }] };
    scenario.reads.declutter_payouts = { rows: [{ id: PAYOUT, order_id: ORDER, status: "pending", amount_cents: 2800, stripe_transfer_id: null, attempts: 0 }] };
    scenario.reads.declutter_manager_payouts = { rows: [] };
    scenario.rpcErrors = { payout_send_marks_for: { message: "boom" } };
    expect(await disputeWebhook()).toBe(200);
    expect(args("payout_hold_for_review").map((a) => a.p_category)).toEqual(["needs_reconcile"]);
  });

  it("DEC-282: a payment that is not a Declutter order changes nothing and pages nothing about Declutter", async () => {
    scenario.reads.jobs = { rows: [] };
    scenario.reads.declutter_orders = { rows: [] };
    await disputeWebhook();
    expect(rpcs("payout_hold_for_review")).toHaveLength(0);
    expect(alerts().some((a) => a.title === "Card dispute on a Declutter order")).toBe(false);
  });
});
