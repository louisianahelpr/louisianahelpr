/**
 * JOB-330: update_onboarding with no account on file (a cached "connected" screen after the server cleared a dead
 * account) threw "No account connected" into the generic 500 and wrote a connect-500 row. It now takes the onboard
 * path and hands back a fresh setup link. The 409 copy names a button that exists ("Add your bank", FTU-0339 on the ftu train).
 * @mutate supabase/functions/stripe-connect/index.ts | if (!onFile?.stripe_account_id) noAccountYet = true; |
 */
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import { loadEdgeFunction } from "./harness";
import { setEnv, resetEnv } from "./mocks/deno-runtime";
import { scenario, resetSupabaseMock } from "./mocks/supabase";
import { resetSharedMocks } from "./mocks/shared";
import { stripeMock, resetStripeMock } from "./mocks/stripe";
import { HELPR_WORK_SOURCES } from "../../../supabase/functions/_shared/connectCollection";

const REAL = { id: "55555555-5555-4555-8555-555555555555", email: "helpr@example.test" };

async function call(body: Record<string, unknown>) {
  const fn = await loadEdgeFunction("stripe-connect");
  return fn.fetch(fn.request({ headers: { Authorization: "Bearer good" }, body }));
}

describe("JOB-330: update_onboarding with no account on file", () => {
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
    scenario.reads.profiles = { rows: [{ stripe_account_id: null, full_name: "Sam Helpr", phone: "5045550101" }] };
    for (const s of HELPR_WORK_SOURCES) scenario.reads[s.table] = { rows: [] };
    scenario.reads.declutter_items = { rows: [] };
    scenario.reads.shops = { rows: [] };
    stripeMock.accounts.create.mockResolvedValue({ id: "acct_fresh" });
    stripeMock.accounts.retrieve.mockResolvedValue({ id: "acct_fresh" });
    stripeMock.accountLinks.create.mockResolvedValue({ url: "https://connect.stripe.test/onboard" });
  });
  afterEach(() => resetEnv());

  it("answers 200 with a fresh setup link instead of a 500", async () => {
    expect(HELPR_WORK_SOURCES.length).toBeGreaterThan(4);
    const res = await call({ action: "update_onboarding", return_url: "https://louisianahelpr.com/profile" });
    const body = await res.json();
    expect(res.status, JSON.stringify(body)).toBe(200);
    expect(body.url).toBe("https://connect.stripe.test/onboard");
    expect(stripeMock.accountLinks.create).toHaveBeenCalledTimes(1);
  });

  it("the cleared-account 409 names the real button", () => {
    const src = readFileSync("supabase/functions/stripe-connect/index.ts", "utf8");
    expect(src).not.toMatch(/Tap Connect again/);
    expect(src).toContain("Tap Add your bank on You › Money to start a fresh one.");
  });
});
