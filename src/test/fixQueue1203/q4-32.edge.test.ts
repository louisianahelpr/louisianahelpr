/**
 * Fix queue 1203, packet Q4-32 (edge half). FTU-0670 / DEC-291 (same problem: FTU-1346, FTU-1447): stripe-connect sent
 * Stripe the bare page as both return_url and refresh_url, so nothing ever carried ?connect=success|refresh and the
 * Money tab's "back from Stripe" line (ConnectReturnBanner) never showed. Every Account Link now tags the validated URL.
 *
 * Runs the REAL function source through the edge harness (Stripe and Supabase are doubled; nothing reaches Stripe).
 *
 * @mutate supabase/functions/stripe-connect/index.ts |       return { refresh_url: tagged("refresh"), return_url: tagged("success") }; |       return { refresh_url: safeReturnUrl(returnUrl), return_url: safeReturnUrl(returnUrl) };
 * @mutate supabase/functions/stripe-connect/index.ts |         url.searchParams.set("connect", value); |
 *
 * JOB-338: stripe-connect had no rate limit, so a reset loop kept deleting one live Connect account and creating another,
 * and the 4th reset in a day deleted the account before the create failed. The setup actions now carry a limit, and
 * reset a daily cap checked before anything is deleted.
 * @mutate supabase/functions/stripe-connect/index.ts |       if (!day.allowed) { |       if (false) {
 * @mutate supabase/functions/stripe-connect/index.ts |       if (!rl.allowed) return rateLimitResponse(rl.retryAfter ?? 600, corsHeaders); |
 *
 * DEC-285: a cleared payout account told the member nothing. A clear with sale money waiting (pending or failed
 * declutter_payouts) now sends one bell notice; a clear with no money waiting stays quiet (Q2794).
 * @mutate supabase/functions/stripe-connect/index.ts |       } else if ((waiting?.length ?? 0) > 0) { |       } else if (false) {
 */
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { loadEdgeFunction } from "../edge/harness";
import { setEnv, resetEnv } from "../edge/mocks/deno-runtime";
import { scenario, resetSupabaseMock } from "../edge/mocks/supabase";
import { resetSharedMocks, rateLimitCalls, rateLimitRefusedBuckets } from "../edge/mocks/shared";
import { stripeMock, resetStripeMock } from "../edge/mocks/stripe";

const REAL = { id: "44444444-4444-4444-8444-444444444432", email: "seller@example.test" };
const ACCT = "acct_q432";

async function call(body: Record<string, unknown>) {
  const fn = await loadEdgeFunction("stripe-connect");
  return fn.fetch(fn.request({ headers: { Authorization: "Bearer good" }, body }));
}
const linkParams = () => stripeMock.accountLinks.create.mock.calls.map((c) => c[0] as { return_url: string; refresh_url: string });

describe("FTU-0670 / DEC-291 / FTU-1346 / FTU-1447: Stripe sends the member back with ?connect=success or ?connect=refresh", () => {
  beforeEach(() => {
    resetSupabaseMock();
    resetSharedMocks();
    resetStripeMock();
    setEnv({
      SUPABASE_URL: "https://x.supabase.co",
      SUPABASE_ANON_KEY: "anon-key",
      SUPABASE_SERVICE_ROLE_KEY: "service-key",
      STRIPE_SECRET_KEY: "sk_live_real_money",
      STRIPE_TEST_SECRET_KEY: "sk_test_sandbox",
    });
    scenario.authUser = REAL;
    scenario.reads.test_accounts = { rows: [] };
    scenario.reads.error_logs = { rows: [], count: 0 };
    stripeMock.accounts.create.mockResolvedValue({ id: ACCT });
    stripeMock.accounts.retrieve.mockResolvedValue({ id: ACCT });
    stripeMock.accountLinks.create.mockResolvedValue({ url: "https://connect.stripe.test/onboard" });
  });
  afterEach(() => resetEnv());

  it("FTU-0670 DEC-291: onboard tags return_url with connect=success and refresh_url with connect=refresh, keeping the page and its query", async () => {
    scenario.reads.profiles = { rows: [{ stripe_account_id: null, full_name: "Dana Seller", phone: "5045550100" }] };
    const res = await call({ action: "onboard", return_url: "https://www.louisianahelpr.com/profile?tab=earnings" });
    expect(res.status).toBe(200);
    const [p] = linkParams();
    expect(p).toBeDefined();
    const back = new URL(p.return_url);
    const again = new URL(p.refresh_url);
    expect(back.pathname).toBe("/profile");
    expect(back.searchParams.get("tab")).toBe("earnings");
    expect(back.searchParams.get("connect")).toBe("success");
    expect(again.searchParams.get("tab")).toBe("earnings");
    expect(again.searchParams.get("connect")).toBe("refresh");
  });

  it("DEC-291: update_onboarding tags both URLs too, and a foreign URL still falls back to our own page (tagged)", async () => {
    scenario.reads.profiles = { rows: [{ stripe_account_id: ACCT }] };
    const res = await call({ action: "update_onboarding", return_url: "https://evil.example/profile" });
    expect(res.status).toBe(200);
    const [p] = linkParams();
    expect(new URL(p.return_url).origin).toBe("https://www.louisianahelpr.com");
    expect(new URL(p.return_url).searchParams.get("connect")).toBe("success");
    expect(new URL(p.refresh_url).searchParams.get("connect")).toBe("refresh");
  });
});

describe("JOB-338: stripe-connect limits the actions that create accounts", () => {
  beforeEach(() => {
    resetSupabaseMock();
    resetSharedMocks();
    resetStripeMock();
    rateLimitCalls.length = 0;
    rateLimitRefusedBuckets.clear();
    setEnv({
      SUPABASE_URL: "https://x.supabase.co",
      SUPABASE_ANON_KEY: "anon-key",
      SUPABASE_SERVICE_ROLE_KEY: "service-key",
      STRIPE_SECRET_KEY: "sk_live_real_money",
      STRIPE_TEST_SECRET_KEY: "sk_test_sandbox",
    });
    scenario.authUser = REAL;
    scenario.reads.test_accounts = { rows: [] };
    scenario.reads.error_logs = { rows: [], count: 0 };
    scenario.reads.profiles = { rows: [{ stripe_account_id: ACCT, full_name: "Dana Seller", phone: "5045550100" }] };
    stripeMock.accounts.create.mockResolvedValue({ id: "acct_new" });
    stripeMock.accounts.retrieve.mockResolvedValue({ id: ACCT });
    stripeMock.accounts.del.mockResolvedValue({ id: ACCT, deleted: true });
    stripeMock.accountLinks.create.mockResolvedValue({ url: "https://connect.stripe.test/onboard" });
  });
  afterEach(() => {
    rateLimitRefusedBuckets.clear();
    resetEnv();
  });

  it("JOB-338: reset past the daily cap answers 429 and deletes nothing, creates nothing", async () => {
    rateLimitRefusedBuckets.add("stripe-connect-reset");
    const res = await call({ action: "reset", return_url: "https://www.louisianahelpr.com/profile" });
    expect(res.status).toBe(429);
    expect((await res.json()).error).toMatch(/reset your payout account 3 times today\. Nothing was changed/);
    expect(stripeMock.accounts.del).not.toHaveBeenCalled();
    expect(stripeMock.accounts.create).not.toHaveBeenCalled();
    expect(rateLimitCalls).toContainEqual(expect.objectContaining({ keyPrefix: "stripe-connect-reset", maxRequests: 3, windowMs: 86_400_000, subject: REAL.id }));
  });

  it("JOB-338: onboard over the setup limit answers 429 before any Stripe call; status is not limited", async () => {
    rateLimitRefusedBuckets.add("stripe-connect-setup");
    const res = await call({ action: "onboard", return_url: "https://www.louisianahelpr.com/profile" });
    expect(res.status).toBe(429);
    expect(stripeMock.accountLinks.create).not.toHaveBeenCalled();
    expect(stripeMock.accounts.create).not.toHaveBeenCalled();
    rateLimitCalls.length = 0;
    await call({ action: "status" });
    expect(rateLimitCalls.filter((c) => c.keyPrefix?.startsWith("stripe-connect"))).toEqual([]);
  });
});

describe("DEC-285: a cleared payout account with sale money waiting tells the member why", () => {
  const MEMBER = { id: "77777777-7777-4777-8777-777777770285", email: "member285@example.test" };
  const GONE = "acct_gone_285";
  const accountGone = (id: string) =>
    Object.assign(new Error(`No such account: '${id}'`), { statusCode: 404, code: "resource_missing", type: "StripeInvalidRequestError" });
  const notices = () => scenario.writes.filter((w) => w.table === "notifications" && w.op === "insert").map((w) => w.payload as Record<string, unknown>);
  beforeEach(() => {
    resetSupabaseMock();
    resetSharedMocks();
    resetStripeMock();
    setEnv({ SUPABASE_URL: "https://x.supabase.co", SUPABASE_ANON_KEY: "anon-key", SUPABASE_SERVICE_ROLE_KEY: "service-key", STRIPE_SECRET_KEY: "sk_live_x" });
    scenario.authUser = MEMBER;
    scenario.reads.profiles = { rows: [{ stripe_account_id: GONE }] };
    scenario.reads.error_logs = { rows: [], count: 0 };
    scenario.writeSelectRows.profiles = [{ id: "p1", is_seed: false }];
    stripeMock.accounts.deleteExternalAccount.mockRejectedValue(accountGone(GONE));
    stripeMock.accounts.retrieve.mockRejectedValue(accountGone(GONE));
  });
  afterEach(() => resetEnv());
  const removeMethod = async () => {
    const fn = await loadEdgeFunction("stripe-connect");
    return fn.fetch(fn.request({ headers: { Authorization: "Bearer good" }, body: { action: "delete_payout_method", method_id: "ba_any" } }));
  };

  it("DEC-285: a pending sale payout: one notice linking to Money that says to set up payouts again", async () => {
    scenario.reads.declutter_payouts = { rows: [{ seller_id: MEMBER.id, order_id: "o1", status: "pending" }] };
    const res = await removeMethod();
    expect(res.status).toBe(409);
    expect(notices()).toEqual([expect.objectContaining({
      user_id: MEMBER.id,
      message: "Set up payouts again to get paid. Your earlier payout account can no longer be used.",
      link: "/profile?tab=earnings",
    })]);
    const q = (scenario.readQueries ?? []).filter((r) => r.table === "declutter_payouts");
    expect(q.some((r) => r.filters.some((f) => f.column === "status" && JSON.stringify(f.value) === JSON.stringify(["pending", "failed"])))).toBe(true);
  });

  it("DEC-285: money history but no sale money waiting: no notice (the owner chose not to notify those, Q2794)", async () => {
    scenario.reads.jobs = { rows: [{ helper_id: MEMBER.id }] };
    await removeMethod();
    expect(notices()).toEqual([]);
  });
});
