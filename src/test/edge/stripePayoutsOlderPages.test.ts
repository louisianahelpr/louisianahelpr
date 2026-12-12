/**
 * FTUD-273 (Declutter first-time-user audit 12-11): payout history stopped at Stripe's last 20. stripe-payouts now says
 * whether Stripe has more (`payouts_has_more`) and answers `{ payouts_after: "po_..." }` with the next page of the
 * CALLER'S OWN payouts (starting_after, on the account from their own profile row, never one named in the body).
 *
 * Runs the REAL function source through the edge harness; Stripe and Supabase are doubled (Stripe is LIVE on prod:
 * nothing here reaches it).
 *
 * @mutate supabase/functions/stripe-payouts/index.ts |       payouts_has_more: !!payoutsList.has_more, |       payouts_has_more: false,
 * @mutate supabase/functions/stripe-payouts/index.ts | stripe.payouts.list({ limit: PAYOUT_PAGE, starting_after: payoutsAfter }, { stripeAccount: accountId }) | stripe.payouts.list({ limit: PAYOUT_PAGE }, { stripeAccount: accountId })
 * @mutate supabase/functions/stripe-payouts/index.ts |     if (wantsOlder && !isPayoutId(payoutsAfter)) { |     if (false) {
 */
import { describe, it, expect, beforeEach } from "vitest";
import { loadEdgeFunction } from "./harness";
import { setEnv } from "./mocks/deno-runtime";
import { stripeMock, resetStripeMock } from "./mocks/stripe";
import { scenario, resetSupabaseMock } from "./mocks/supabase";
import { resetSharedMocks } from "./mocks/shared";

const AUTH = { Authorization: "Bearer test-jwt" };
const ME = "44444444-4444-4444-8444-444444444444";
const po = (n: number) => ({ id: `po_${String(n).padStart(8, "0")}`, amount: 1000 + n, currency: "usd", status: "paid", arrival_date: 1_760_000_000 - n * 86_400, method: "standard", created: 1_760_000_000 - n * 86_400, description: null });

async function call(body: Record<string, unknown>) {
  const fn = await loadEdgeFunction("stripe-payouts");
  const res = await fn.fetch(fn.request({ headers: AUTH, body }));
  return { status: res.status, json: JSON.parse(await res.text()) as Record<string, unknown> };
}

describe("FTUD-273: stripe-payouts pages through the caller's own payouts", () => {
  beforeEach(() => {
    resetStripeMock();
    resetSupabaseMock();
    resetSharedMocks();
    setEnv({ SUPABASE_URL: "https://x.supabase.co", SUPABASE_ANON_KEY: "anon-key", SUPABASE_SERVICE_ROLE_KEY: "service-key", STRIPE_SECRET_KEY: "sk_live_x", STRIPE_TEST_SECRET_KEY: "sk_test_x" });
    scenario.authUser = { id: ME, email: "me@example.com" };
    scenario.reads.profiles = { rows: [{ stripe_account_id: "acct_mine" }] };
    stripeMock.accounts.retrieve.mockResolvedValue({ id: "acct_mine", payouts_enabled: true });
    stripeMock.balance.retrieve.mockResolvedValue({ available: [], pending: [] });
  });

  it("the first read says Stripe has older payouts", async () => {
    stripeMock.payouts.list.mockResolvedValue({ data: Array.from({ length: 20 }, (_, i) => po(i)), has_more: true });
    const { status, json } = await call({});
    expect(status).toBe(200);
    expect((json.payouts as unknown[]).length).toBe(20);
    expect(json.payouts_has_more).toBe(true);
  });

  it("payouts_after reads the next page after that payout, on the caller's own account", async () => {
    stripeMock.payouts.list.mockResolvedValue({ data: [po(20), po(21)], has_more: false });
    const { status, json } = await call({ payouts_after: po(19).id });
    expect(status).toBe(200);
    expect(stripeMock.payouts.list).toHaveBeenCalledTimes(1);
    expect(stripeMock.payouts.list).toHaveBeenCalledWith({ limit: 20, starting_after: po(19).id }, { stripeAccount: "acct_mine" });
    expect(json).toEqual({ payouts: [po(20), po(21)], has_more: false });
    // The page alone: no balance or account read for it.
    expect(stripeMock.balance.retrieve).not.toHaveBeenCalled();
  });

  it("a payouts_after that is not a payout id is refused before Stripe is asked", async () => {
    const { status } = await call({ payouts_after: "acct_someone_else" });
    expect(status).toBe(400);
    expect(stripeMock.payouts.list).not.toHaveBeenCalled();
  });
});
