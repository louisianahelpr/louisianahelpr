/**
 * Fix queue 1203, packet Q4-71 (edge half): stripe-connect, through the edge harness (Stripe and Supabase doubled;
 * nothing reaches Stripe).
 *
 * JOB-338: stripe-connect had no rate limit. Each reset deletes the live Express account and makes a new one; after
 * about 3 a day the create's idempotency chain gives out, so a 4th reset deleted and unlinked the account and only
 * then failed. Now every action is rate limited per verified member, and reset has a 3-a-day cap read BEFORE anything
 * is deleted.
 *
 * @mutate supabase/functions/stripe-connect/index.ts |       if (!resetCap.allowed) { |       if (false) {
 * @mutate supabase/functions/stripe-connect/index.ts |     if (!rl.allowed) return rateLimitResponse(rl.retryAfter ?? 60, corsHeaders); |
 * @mutate supabase/functions/stripe-connect/index.ts | windowMs: 24 * 60 * 60_000, maxRequests: 3, keyPrefix: "stripe-connect-reset", subject: user.id | windowMs: 60_000, maxRequests: 3, keyPrefix: "stripe-connect-reset", subject: user.id
 */
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { loadEdgeFunction } from "../edge/harness";
import { setEnv, resetEnv } from "../edge/mocks/deno-runtime";
import { scenario, resetSupabaseMock } from "../edge/mocks/supabase";
import { resetSharedMocks, rateLimitCalls, rateLimitRefusedBuckets } from "../edge/mocks/shared";
import { stripeMock, resetStripeMock } from "../edge/mocks/stripe";

const HELPR = { id: "77777777-7777-4777-8777-777777774071", email: "helpr471@example.test" };
const ACCT = "acct_q471_live";
const RETURN_URL = "https://www.louisianahelpr.com/profile?tab=earnings";

async function call(body: Record<string, unknown>) {
  const fn = await loadEdgeFunction("stripe-connect");
  return fn.fetch(fn.request({ headers: { Authorization: "Bearer good" }, body }));
}

describe("JOB-338: stripe-connect is rate limited, and reset is capped before it deletes anything", () => {
  beforeEach(() => {
    resetSupabaseMock();
    resetSharedMocks();
    resetStripeMock();
    setEnv({ SUPABASE_URL: "https://x.supabase.co", SUPABASE_ANON_KEY: "anon-key", SUPABASE_SERVICE_ROLE_KEY: "service-key", STRIPE_SECRET_KEY: "sk_live_x" });
    scenario.authUser = HELPR;
    scenario.reads.test_accounts = { rows: [] };
    scenario.reads.error_logs = { rows: [], count: 0 };
    scenario.rpc.feature_enabled_for_user = (a?: unknown) => (a as { p_key?: string } | undefined)?.p_key === "payout_setup";
    scenario.rpc.payout_setup_hire_allowed = true;
    scenario.reads.profiles = { rows: [{ stripe_account_id: ACCT, full_name: "Pat Helpr" }] };
    stripeMock.accounts.retrieve.mockImplementation(async (id: string) => ({ id, type: "express", requirements: { disabled_reason: null } }));
    stripeMock.accounts.del.mockResolvedValue({ id: ACCT, deleted: true });
    stripeMock.accounts.create.mockResolvedValue({ id: "acct_fresh" });
    stripeMock.accountLinks.create.mockResolvedValue({ url: "https://connect.stripe.test/onboard" });
  });
  afterEach(() => resetEnv());

  it("JOB-338: a reset past the daily cap answers 429 and deletes, unlinks and creates nothing", async () => {
    rateLimitRefusedBuckets.add("stripe-connect-reset");
    const res = await call({ action: "reset", return_url: RETURN_URL });
    expect(res.status).toBe(429);
    const body = await res.json();
    expect(body.code).toBe("reset_limit");
    expect(body.error).toMatch(/Nothing was changed/);
    expect(stripeMock.accounts.del).not.toHaveBeenCalled();
    expect(stripeMock.accounts.create).not.toHaveBeenCalled();
    expect(scenario.writes.filter((w) => w.table === "profiles")).toEqual([]);
    const cap = rateLimitCalls.find((c) => c.keyPrefix === "stripe-connect-reset");
    expect(cap).toEqual({ windowMs: 24 * 60 * 60_000, maxRequests: 3, keyPrefix: "stripe-connect-reset", subject: HELPR.id });
  });

  it("JOB-338: under the cap the reset still runs (the cap is not a wall)", async () => {
    const res = await call({ action: "reset", return_url: RETURN_URL });
    expect(res.status).toBe(200);
    expect(stripeMock.accounts.del).toHaveBeenCalledWith(ACCT);
  });

  it("JOB-338: every action counts against the per-member limit, keyed on the verified caller, and a refusal calls Stripe for nothing", async () => {
    const ok = await call({ action: "onboard", return_url: RETURN_URL, user_id: "66666666-6666-4666-8666-666666666666" });
    expect(ok.status).toBe(200);
    expect(rateLimitCalls.filter((c) => c.keyPrefix === "stripe-connect")).toEqual([{ windowMs: 60_000, maxRequests: 30, keyPrefix: "stripe-connect", subject: HELPR.id }]);
    expect(rateLimitCalls.some((c) => c.keyPrefix === "stripe-connect-reset"), "onboard is not a reset").toBe(false);
    resetStripeMock();
    rateLimitRefusedBuckets.add("stripe-connect");
    for (const action of ["onboard", "reset", "status"]) {
      const res = await call({ action, return_url: RETURN_URL });
      expect(res.status, action).toBe(429);
    }
    expect(stripeMock.accounts.del).not.toHaveBeenCalled();
    expect(stripeMock.accountLinks.create).not.toHaveBeenCalled();
  });
});
