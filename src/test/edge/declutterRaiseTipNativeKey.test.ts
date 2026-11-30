/**
 * Q2861: the Declutter price-raise and delivery-tip pages build their return pages from isNativeRequest (the app's
 * return pages differ from the website's). Stripe refuses a reused idempotency key whose params differ
 * (idempotency_error), so a key that left the native flag out answered a 500 when the same raise/tip row was asked for
 * from the website and then the app. Run through the REAL declutter-checkout against a Stripe double that refuses a
 * reused key with other params, the way Stripe does (same shape as giftCardDetailsChangeKey, Q2860).
 *
 * The tip keys on the flag only, never a digest of the whole request: an attach-failed retry must replay THAT page,
 * never open a second payable page beside it (the row keeps one), which the last case pins.
 *
 * @mutate supabase/functions/declutter-checkout/index.ts | `declutter-raise-${raise.raise_id}${surfaceKeySuffix(surface)}${isNativeRequest(body) ? ":app" : ""} | `declutter-raise-${raise.raise_id}${surfaceKeySuffix(surface)}
 * @mutate supabase/functions/declutter-checkout/index.ts | `delivery-tip-${tip.tip_id}-c${q.chargeCents}${surfaceKeySuffix(surface)}${isNativeRequest(body) ? ":app" : ""} | `delivery-tip-${tip.tip_id}-c${q.chargeCents}${surfaceKeySuffix(surface)}
 */
import { describe, it, expect, beforeEach } from "vitest";
import { loadEdgeFunction } from "./harness";
import { setEnv, resetEnv } from "./mocks/deno-runtime";
import { scenario, resetSupabaseMock } from "./mocks/supabase";
import { resetSharedMocks } from "./mocks/shared";
import { resetStripeMock, stripeMock } from "./mocks/stripe";
import { resetEmailMocks } from "./mocks/email";

const BUYER = "0000000e-0000-4000-8000-000000000001";
const SELLER = "0000000e-0000-4000-8000-000000000002";
const HELPR = "0000000e-0000-4000-8000-000000000003";
const ORDER = "0000000e-0000-4000-8000-0000000000aa";
const TASK = "0000000e-0000-4000-8000-0000000000bb";
const RAISE = "0000000e-0000-4000-8000-0000000000dd";
const TIP = "0000000e-0000-4000-8000-0000000000ee";
const ATTEMPT = "0000000e-0000-4000-8000-0000000000ff";

/** Stripe's idempotency rule: a reused key with the same params replays the first page; other params are refused. */
function stripeKeyDouble(page: (n: number) => Record<string, unknown>) {
  const seen = new Map<string, { params: string; page: Record<string, unknown> }>();
  let n = 0;
  stripeMock.checkout.sessions.create.mockImplementation(async (params: unknown, opts?: { idempotencyKey?: string }) => {
    const key = opts?.idempotencyKey ?? "";
    // expires_at moves every second; the double ignores it so only real param changes count (the raise page sets it).
    const p = JSON.stringify(params, (k, v) => (k === "expires_at" ? undefined : v));
    const before = seen.get(key);
    if (before) {
      if (before.params !== p) throw Object.assign(new Error("Keys for idempotent requests can only be used with the same parameters they were first used with."), { type: "StripeIdempotencyError" });
      return before.page;
    }
    const made = page(++n);
    seen.set(key, { params: p, page: made });
    return made;
  });
}

function env() {
  setEnv({
    SUPABASE_URL: "https://x.supabase.co",
    SUPABASE_ANON_KEY: "anon-key",
    SUPABASE_SERVICE_ROLE_KEY: "service-key",
    STRIPE_SECRET_KEY: "sk_live_declutter",
    STRIPE_TEST_SECRET_KEY: "sk_test_declutter",
  });
  scenario.authUser = { id: BUYER, email: "buyer@test.dev" };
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
  // Hosted pages on both sides (the website is hosted for everyone but testers), so only the native flag differs.
  scenario.rpc.feature_enabled_for_user = (a: { p_key: string }) => a.p_key === "declutter";
});

async function post(body: Record<string, unknown>) {
  env();
  const fn = await loadEdgeFunction("declutter-checkout");
  return fn.fetch(fn.request({ headers: { Authorization: "Bearer buyer-jwt" }, body }));
}

describe("Q2861: the same raise row from the website and then the app", () => {
  beforeEach(() => {
    scenario.reads.declutter_orders = { rows: [{ buyer_id: BUYER, seller_id: SELLER }] };
    scenario.reads.declutter_delivery_raises = { rows: [] };
    scenario.rpc.declutter_delivery_raise_start = [{ raise_id: RAISE, raise_cents: 1000, card_fee_cents: 61, total_cents: 1061, superseded_session_id: null }];
    scenario.rpc.declutter_delivery_raise_attach = null;
    stripeKeyDouble((n) => ({ id: `cs_live_raise${n}`, url: `https://checkout.stripe.test/raise${n}`, amount_total: 1061 }));
  });

  it("opens a page each time, never a 500, and the app's page returns to the app", async () => {
    const web = await post({ action: "raise_pay", order_id: ORDER, raise_cents: 1000 });
    expect(web.status).toBe(200);
    const app = await post({ action: "raise_pay", order_id: ORDER, raise_cents: 1000, native: true });
    expect(app.status).toBe(200);
    const calls = stripeMock.checkout.sessions.create.mock.calls as Array<[Record<string, unknown>, { idempotencyKey: string }]>;
    expect(calls).toHaveLength(2);
    expect(calls[0][1].idempotencyKey).not.toBe(calls[1][1].idempotencyKey);
    expect(String(calls[1][0].success_url)).not.toBe(String(calls[0][0].success_url));
  });

  it("an identical retry from the same side still replays ONE page", async () => {
    await post({ action: "raise_pay", order_id: ORDER, raise_cents: 1000, native: true });
    await post({ action: "raise_pay", order_id: ORDER, raise_cents: 1000, native: true });
    const keys = (stripeMock.checkout.sessions.create.mock.calls as Array<[unknown, { idempotencyKey: string }]>).map((c) => c[1].idempotencyKey);
    expect(new Set(keys).size).toBe(1);
  });
});

describe("Q2861: the same tip row from the website and then the app", () => {
  beforeEach(() => {
    scenario.rpc.helpr_task_tip_start = { tip_id: TIP, helpr_id: HELPR, tip_cents: 1000, title: "Oak dresser", payment_status: "pending", stripe_session_id: null };
    scenario.reads.profiles = { rows: [{ user_id: HELPR, stripe_account_id: "acct_helpr1" }] };
    stripeKeyDouble((n) => ({ id: `cs_live_tip${n}`, url: `https://checkout.stripe.test/tip${n}` }));
  });
  const tip = (extra: Record<string, unknown> = {}) =>
    post({ action: "delivery_tip", task_id: TASK, tip_cents: 1000, tip_attempt_id: ATTEMPT, ...extra });

  it("opens a page each time (the first was never recorded), never a 500", async () => {
    // The first page is not recorded on the row (attach failed), so the row still has no page when the app asks.
    scenario.rpcErrors = { helpr_task_tip_attach: { message: "transient", code: "08006" } };
    const web = await tip();
    expect(web.status).toBe(500);
    scenario.rpcErrors = {};
    scenario.rpc.helpr_task_tip_attach = true;
    const app = await tip({ native: true });
    expect(app.status).toBe(200);
    const keys = (stripeMock.checkout.sessions.create.mock.calls as Array<[unknown, { idempotencyKey: string }]>).map((c) => c[1].idempotencyKey);
    expect(keys[1]).toMatch(/:app$/);
    expect(keys[0]).not.toBe(keys[1]);
  });

  it("an attach-failed retry from the same side replays the SAME page (no second payable page)", async () => {
    scenario.rpcErrors = { helpr_task_tip_attach: { message: "transient", code: "08006" } };
    await tip({ native: true });
    scenario.rpcErrors = {};
    scenario.rpc.helpr_task_tip_attach = true;
    const again = await tip({ native: true });
    expect(again.status).toBe(200);
    expect(JSON.parse(await again.text()).url).toBe("https://checkout.stripe.test/tip1");
  });
});
