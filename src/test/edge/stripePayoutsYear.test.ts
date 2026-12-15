/**
 * FTU-1339 (first-time-user audit 12-03, High): the payouts CSV and the 1099-K year-to-date total were built from the
 * last 20 payouts. stripe-payouts now answers `{ payouts_year }` with EVERY payout of the caller's own account arriving
 * in that year, paging through Stripe, and says whether it read to the end (`complete`).
 *
 * Runs the REAL function source through the edge harness; Stripe and Supabase are doubled (Stripe is LIVE on prod:
 * nothing here reaches it).
 *
 * @mutate supabase/functions/stripe-payouts/index.ts |           if (!page.has_more \|\| page.data.length === 0) { |           if (true) {
 * @mutate supabase/functions/stripe-payouts/index.ts | { limit: YEAR_PAGE, arrival_date: { gte, lt }, ...(after ? { starting_after: after } : {}) }, | { limit: YEAR_PAGE, ...(after ? { starting_after: after } : {}) },
 */
import { describe, it, expect, beforeEach } from "vitest";
import { loadEdgeFunction } from "./harness";
import { setEnv } from "./mocks/deno-runtime";
import { stripeMock, resetStripeMock } from "./mocks/stripe";
import { scenario, resetSupabaseMock } from "./mocks/supabase";
import { resetSharedMocks } from "./mocks/shared";

const AUTH = { Authorization: "Bearer test-jwt" };
const ME = "44444444-4444-4444-8444-444444444444";
const JAN1 = Date.UTC(2026, 0, 1) / 1000;
const po = (n: number) => ({ id: `po_${String(n).padStart(8, "0")}`, amount: 1000, currency: "usd", status: "paid", arrival_date: JAN1 + n * 86_400, method: "standard", created: JAN1 + n * 86_400, description: null });

async function call(body: Record<string, unknown>) {
  const fn = await loadEdgeFunction("stripe-payouts");
  const res = await fn.fetch(fn.request({ headers: AUTH, body }));
  return { status: res.status, json: JSON.parse(await res.text()) as Record<string, unknown> };
}

describe("FTU-1339: stripe-payouts reads a whole year of the caller's own payouts", () => {
  beforeEach(() => {
    resetStripeMock();
    resetSupabaseMock();
    resetSharedMocks();
    setEnv({ SUPABASE_URL: "https://x.supabase.co", SUPABASE_ANON_KEY: "anon-key", SUPABASE_SERVICE_ROLE_KEY: "service-key", STRIPE_SECRET_KEY: "sk_live_x", STRIPE_TEST_SECRET_KEY: "sk_test_x" });
    scenario.authUser = { id: ME, email: "me@example.com" };
    scenario.reads.profiles = { rows: [{ stripe_account_id: "acct_mine" }] };
  });

  it("pages through Stripe (100 at a time, inside the year) until it says there is no more", async () => {
    const first = Array.from({ length: 100 }, (_, i) => po(i));
    const second = Array.from({ length: 100 }, (_, i) => po(100 + i));
    const third = [po(200), po(201)];
    stripeMock.payouts.list
      .mockResolvedValueOnce({ data: first, has_more: true })
      .mockResolvedValueOnce({ data: second, has_more: true })
      .mockResolvedValueOnce({ data: third, has_more: false });
    const { status, json } = await call({ payouts_year: 2026 });
    expect(status).toBe(200);
    expect(json.complete).toBe(true);
    expect((json.payouts as unknown[]).length).toBe(202);
    expect(stripeMock.payouts.list).toHaveBeenCalledTimes(3);
    const gte = JAN1 - 86_400;
    const lt = Date.UTC(2027, 0, 1) / 1000 + 86_400;
    expect(stripeMock.payouts.list).toHaveBeenNthCalledWith(1, { limit: 100, arrival_date: { gte, lt } }, { stripeAccount: "acct_mine" });
    expect(stripeMock.payouts.list).toHaveBeenNthCalledWith(2, { limit: 100, arrival_date: { gte, lt }, starting_after: po(99).id }, { stripeAccount: "acct_mine" });
    expect(stripeMock.balance.retrieve).not.toHaveBeenCalled();
  });

  it("a year past the page cap is answered as not complete, never as a whole-year list", async () => {
    stripeMock.payouts.list.mockResolvedValue({ data: [po(1)], has_more: true });
    const { status, json } = await call({ payouts_year: 2026 });
    expect(status).toBe(200);
    expect(json.complete).toBe(false);
    expect(stripeMock.payouts.list).toHaveBeenCalledTimes(20);
  });

  it("a year that is not a number in range is refused before Stripe is asked", async () => {
    for (const y of ["2026; drop", 1999, 2026.5]) {
      const { status } = await call({ payouts_year: y });
      expect(status, String(y)).toBe(400);
    }
    expect(stripeMock.payouts.list).not.toHaveBeenCalled();
  });

  it("no payout account: an empty, complete year", async () => {
    scenario.reads.profiles = { rows: [{ stripe_account_id: null }] };
    const { status, json } = await call({ payouts_year: 2026 });
    expect(status).toBe(200);
    expect(json).toEqual({ year: 2026, payouts: [], complete: true });
  });
});
