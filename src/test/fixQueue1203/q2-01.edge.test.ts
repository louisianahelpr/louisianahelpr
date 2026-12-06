/**
 * Fix queue 12-03, packet Q2-01 (edge part): DEC-284 (same problem: SHO-259, which also holds merged finding 14#14:
 * shop-checkout's held-refund settle page on a TEST-mode order).
 *
 * Owner rule: test data never reaches the owner. A test (seed) payee's payout that gives up after 12 tries, or keeps
 * failing a step, must go to the digest (postSlackOpsAlert's `seed`), and a Shops order paid in Stripe TEST mode must
 * be muted (`stripeTestMode`). A real payee on a live order still pages exactly as before (the floor).
 *
 * Runs the REAL declutter-money source through the edge harness; postSlackOpsAlert is the shared mock, so each test
 * reads the flags the function passed.
 *
 * @mutate supabase/functions/declutter-money/index.ts |       await pageIfLastTry(p, msg, await payeeSeed(p.seller_id)); |       await pageIfLastTry(p, msg, false);
 * @mutate supabase/functions/declutter-money/index.ts |             seed: await payeeSeed(p.seller_id), stripeTestMode: testOrder, |             seed: false, stripeTestMode: false,
 * @mutate supabase/functions/declutter-money/index.ts |          kind: "payout_failed", severity: "critical", seed: await payeeSeed(p.manager_id), |          kind: "payout_failed", severity: "critical",
 * @mutate supabase/functions/declutter-money/index.ts |      seed: await payeeSeed(about?.payee ?? null), stripeTestMode: about?.testMode === true, |      seed: false, stripeTestMode: false,
 * @mutate supabase/functions/shop-checkout/index.ts |       stripeTestMode: mode === "test",\n |
 */
import { describe, it, expect, beforeEach } from "vitest";
import { loadEdgeFunction } from "../edge/harness";
import { setEnv, resetEnv } from "../edge/mocks/deno-runtime";
import { scenario, resetSupabaseMock } from "../edge/mocks/supabase";
import { resetSharedMocks, slackAlerts } from "../edge/mocks/shared";
import { resetStripeMock, stripeMock } from "../edge/mocks/stripe";
import { resetEmailMocks } from "../edge/mocks/email";

const BUYER = "0000000d-0000-4000-8000-000000000001";
const SELLER = "0000000d-0000-4000-8000-000000000002";
const MANAGER = "0000000d-0000-4000-8000-000000000003";
const ORDER = "0000000d-0000-4000-8000-0000000000aa";
const PAYOUT = "0000000d-0000-4000-8000-0000000000cc";
const MPAYOUT = "0000000d-0000-4000-8000-0000000000dd";

type Alert = { title?: string; seed?: boolean; stripeTestMode?: boolean; oncePerDayKey?: string };
const alerts = () => slackAlerts as Alert[];
const gaveUp = (title: string) => alerts().find((a) => a.title === title);

const declutterRow = (over: Record<string, unknown> = {}) => ({
  payout_id: PAYOUT, order_id: ORDER, buyer_id: BUYER, seller_id: SELLER, amount_cents: 3850,
  stripe_account_id: "acct_seller1", payment_intent_id: "pi_order1", attempts: 11, ...over,
});
const managerRow = (over: Record<string, unknown> = {}) => ({
  payout_id: MPAYOUT, order_id: ORDER, buyer_id: BUYER, seller_id: SELLER, manager_id: MANAGER, amount_cents: 800,
  stripe_account_id: "acct_manager1", payment_intent_id: "pi_order1", attempts: 11, refunds_recorded_cents: 0, ...over,
});
const shopRow = (over: Record<string, unknown> = {}) => ({
  payout_id: PAYOUT, order_id: ORDER, buyer_id: BUYER, seller_id: SELLER, amount_cents: 1800,
  stripe_account_id: "acct_seller1", payment_intent_id: "pi_order1", livemode: false, checkout_session_id: "cs_test_shop1",
  attempts: 11, ...over,
});

async function run(opts: { payouts?: unknown[]; managerPayouts?: unknown[]; shopPayouts?: unknown[] }) {
  setEnv({
    SUPABASE_URL: "https://x.supabase.co",
    SUPABASE_ANON_KEY: "anon-key",
    SUPABASE_SERVICE_ROLE_KEY: "service-key",
    STRIPE_SECRET_KEY: "sk_live_q201",
    STRIPE_TEST_SECRET_KEY: "sk_test_q201",
  });
  const answer = (a: { p_succeeded?: boolean }) => (a?.p_succeeded ? "succeeded" : "failed");
  scenario.rpc.declutter_payouts_due = opts.payouts ?? [];
  scenario.rpc.declutter_manager_payouts_due = opts.managerPayouts ?? [];
  scenario.rpc.shop_payouts_due = opts.shopPayouts ?? [];
  scenario.rpc.declutter_refunds_due = [];
  scenario.rpc.helpr_task_payouts_due = [];
  scenario.rpc.declutter_delivery_refunds_due = [];
  scenario.rpc.shop_holds_to_release = [];
  scenario.rpc.shop_captures_due = [];
  scenario.rpc.shop_order_sweep = { no_answer: 0, page_unpaid: 0 };
  scenario.rpc.shop_handover_sweep = { auto_handed_over: 0 };
  scenario.rpc.declutter_payout_executed = answer;
  scenario.rpc.declutter_manager_payout_executed = answer;
  scenario.rpc.shop_payout_executed = answer;
  const fn = await loadEdgeFunction("declutter-money");
  const res = await fn.fetch(fn.request({ url: "https://edge.test/declutter-money", headers: { Authorization: "Bearer service-key" }, body: {} }));
  return res.status;
}

/** Test accounts on both sides (paid on the TEST key), each profile marked is_seed. */
function seedParties() {
  scenario.reads.test_accounts = { rows: [{ user_id: BUYER }, { user_id: SELLER }, { user_id: MANAGER }] };
  scenario.reads.profiles = { rows: [{ user_id: SELLER, is_seed: true }, { user_id: BUYER, is_seed: true }, { user_id: MANAGER, is_seed: true }] };
}
/** Real people, paid on the live key. */
function realParties() {
  scenario.reads.test_accounts = { rows: [] };
  scenario.reads.profiles = { rows: [{ user_id: SELLER, is_seed: false, email: "seller@example.test" }] };
}

beforeEach(() => {
  resetEnv();
  resetStripeMock();
  resetSupabaseMock();
  resetSharedMocks();
  resetEmailMocks();
  scenario.reads.ban_settlement_queue = { rows: [] };
  scenario.reads.payout_holds = { rows: [] };
  stripeMock.paymentIntents.retrieve.mockResolvedValue({
    id: "pi_order1", status: "succeeded", latest_charge: { id: "ch_order1", amount_refunded: 0, disputed: false },
  });
  stripeMock.accounts.retrieve.mockResolvedValue({ id: "acct_seller1", capabilities: { transfers: "active" }, payouts_enabled: true });
  // Every send fails for good: the 12th try (attempts 11) gives up.
  stripeMock.transfers.create.mockRejectedValue(new Error("account closed"));
});

describe("DEC-284: a test (seed) payee's give-up goes to the digest, never the owner's channel", () => {
  it("DEC-284: a seed seller's 12th Declutter payout failure is marked seed", async () => {
    seedParties();
    await run({ payouts: [declutterRow()] });
    const page = gaveUp("Declutter seller payout gave up");
    expect(page, JSON.stringify(alerts())).toBeTruthy();
    expect(page?.seed).toBe(true);
  });

  it("DEC-284: a real seller's 12th failure still pages the owner (seed false)", async () => {
    realParties();
    await run({ payouts: [declutterRow()] });
    const page = gaveUp("Declutter seller payout gave up");
    expect(page, JSON.stringify(alerts())).toBeTruthy();
    expect(page?.seed === true).toBe(false);
  });

  it("DEC-284: a seed manager's give-up is marked seed", async () => {
    seedParties();
    await run({ managerPayouts: [managerRow()] });
    const page = gaveUp("Declutter manager payout gave up");
    expect(page, JSON.stringify(alerts())).toBeTruthy();
    expect(page?.seed).toBe(true);
  });

  it("DEC-284: a seed payee's 'Payout steps keep failing' once-a-day line is marked seed", async () => {
    seedParties();
    // A Stripe 503 before anything is sent: deferred with no try used, and one ops line a day.
    stripeMock.paymentIntents.retrieve.mockRejectedValue(Object.assign(new Error("api_error"), { statusCode: 503, type: "StripeAPIError" }));
    await run({ payouts: [declutterRow({ attempts: 0 })] });
    const line = gaveUp("Payout steps keep failing");
    expect(line, JSON.stringify(alerts())).toBeTruthy();
    expect(line?.seed).toBe(true);
  });
});

describe("SHO-259: a Shops payout on a Stripe TEST-mode order never pages the owner", () => {
  it("SHO-259: the test-mode Shops give-up is muted (stripeTestMode) and marked seed", async () => {
    seedParties();
    await run({ shopPayouts: [shopRow()] });
    const page = gaveUp("Shops payout gave up");
    expect(page, JSON.stringify(alerts())).toBeTruthy();
    expect(page?.stripeTestMode).toBe(true);
    expect(page?.seed).toBe(true);
  });

  it("SHO-259: a live Shops order's give-up for a real shop still pages (the floor)", async () => {
    realParties();
    await run({ shopPayouts: [shopRow({ livemode: true, checkout_session_id: "cs_live_shop1" })] });
    const page = gaveUp("Shops payout gave up");
    expect(page, JSON.stringify(alerts())).toBeTruthy();
    expect(page?.stripeTestMode === true).toBe(false);
    expect(page?.seed === true).toBe(false);
  });
});

// SHO-259 (merged 14#14): an admin settling a held Shops refund with a LARGER Stripe refund pages ops, but a Stripe
// TEST-mode order's page is muted (stripeTestMode), the same rule as every other Shops money page.
describe("SHO-259 (14#14): a held refund settled on a Stripe TEST-mode order never pages the owner", () => {
  const ADMIN = "0000000d-0000-4000-8000-000000000009";
  const ROW = "0000000d-0000-4000-8000-0000000000ee";
  const order = (live: boolean) => ({
    id: ORDER, buyer_id: BUYER, seller_id: SELLER, status: "refunded", items_cents: 1800, premium_cents: 160,
    stripe_checkout_session_id: live ? "cs_live_q201" : "cs_test_q201", stripe_payment_intent_id: "pi_q201",
    payment_livemode: live, captured_at: "2026-10-18T10:00:00Z", capture_attempts: 0,
  });
  async function settleLarger(live: boolean) {
    setEnv({
      SUPABASE_URL: "https://x.supabase.co",
      SUPABASE_ANON_KEY: "anon-key",
      SUPABASE_SERVICE_ROLE_KEY: "service-key",
      STRIPE_SECRET_KEY: "sk_live_q201",
      STRIPE_TEST_SECRET_KEY: "sk_test_q201",
    });
    scenario.authUser = { id: ADMIN, email: "admin@test.dev", email_confirmed_at: "2026-10-01T00:00:00Z" };
    scenario.reads.test_accounts = { rows: [] };
    scenario.reads.user_roles = { rows: [{ role: "admin" }] };
    scenario.reads.shop_refunds = { rows: [{ id: ROW, order_id: ORDER, stripe_payment_intent_id: "pi_q201", refund_cents: 1906, status: "held_for_review" }] };
    scenario.reads.shop_orders = { rows: [order(live)] };
    scenario.rpc.shops_admin_settle_held_refund = { result: "settled", refund_id: ROW, adopted_hand_refund: true, owed_cents: 1906, over_refunded_cents: 150 };
    stripeMock.refunds.retrieve.mockResolvedValue({ id: "re_q201", amount: 2056, status: "succeeded", payment_intent: "pi_q201" });
    const fn = await loadEdgeFunction("shop-checkout");
    const res = await fn.fetch(fn.request({ headers: { Authorization: "Bearer member-jwt" }, body: {
      action: "admin_settle_held_refund", refund_row_id: ROW, refund_id: "re_q201", note: "Refunded by phone",
    } }));
    expect(res.status).toBe(200);
    return alerts().find((a) => /LARGER Stripe refund/.test(String(a.title)));
  }

  it("SHO-259: on a TEST-mode order the LARGER-refund page is marked stripeTestMode (muted)", async () => {
    const page = await settleLarger(false);
    expect(page).toBeTruthy();
    expect(page?.stripeTestMode).toBe(true);
  });

  it("SHO-259: on a live order it still pages, not muted (the floor)", async () => {
    const page = await settleLarger(true);
    expect(page).toBeTruthy();
    expect(page?.stripeTestMode === true).toBe(false);
  });
});
