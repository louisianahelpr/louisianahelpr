/**
 * Fix queue 1203, packet Q1-21 (edge half): stripe-connect for Payouts and earnings.
 * Runs the REAL function source through the edge harness (Stripe and Supabase are doubled; nothing reaches Stripe).
 *
 * JOB-323: "Manage payouts on Stripe" sent accounts.update({ email, individual: { email } }) before the Express login
 * link. Stripe refuses `individual` on an Express account once an Account Link exists, so the button failed for every
 * Helpr whose payouts were on. Now only `email`, best effort, and the login link always comes back.
 * @mutate supabase/functions/stripe-connect/index.ts |         await stripe.accounts.update(profile.stripe_account_id, { email: user.email }); |         await stripe.accounts.update(profile.stripe_account_id, { email: user.email, individual: { email: user.email } });
 * @mutate supabase/functions/stripe-connect/index.ts |       } catch (syncErr) { |       } catch (syncErr) { throw syncErr;
 *
 * JOB-324 / JOB-328: `status` returns Stripe's disabled_reason, past_due and current_deadline.
 * @mutate supabase/functions/stripe-connect/index.ts |         disabled_reason: account.requirements?.disabled_reason ?? null, |
 * @mutate supabase/functions/stripe-connect/index.ts |         current_deadline: account.requirements?.current_deadline ?? null, |
 *
 * JOB-325: a cleared payout account told a Helpr nothing when their job pay was the money waiting (only sale payouts
 * counted). Job pay still to be sent (escrow, held, payout_pending) now sends the same notice.
 * @mutate supabase/functions/_shared/connectRecord.ts | export const HELPR_PAY_WAITING = ["escrow", "held", "payout_pending"]; | export const HELPR_PAY_WAITING: string[] = [];
 * @mutate supabase/functions/stripe-connect/index.ts |         memberHasJobPayWaiting(supabaseAdmin, userId), |         Promise.resolve(false),
 */
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { loadEdgeFunction } from "../edge/harness";
import { setEnv, resetEnv } from "../edge/mocks/deno-runtime";
import { scenario, resetSupabaseMock } from "../edge/mocks/supabase";
import { resetSharedMocks } from "../edge/mocks/shared";
import { stripeMock, resetStripeMock } from "../edge/mocks/stripe";

const HELPR = { id: "77777777-7777-4777-8777-777777771121", email: "helpr1121@example.test" };
const ACCT = "acct_q121";

async function call(body: Record<string, unknown>) {
  const fn = await loadEdgeFunction("stripe-connect");
  return fn.fetch(fn.request({ headers: { Authorization: "Bearer good" }, body }));
}

function base() {
  resetSupabaseMock();
  resetSharedMocks();
  resetStripeMock();
  setEnv({ SUPABASE_URL: "https://x.supabase.co", SUPABASE_ANON_KEY: "anon-key", SUPABASE_SERVICE_ROLE_KEY: "service-key", STRIPE_SECRET_KEY: "sk_live_x" });
  scenario.authUser = HELPR;
  scenario.reads.test_accounts = { rows: [] };
  scenario.reads.error_logs = { rows: [], count: 0 };
}

describe("JOB-323: Manage payouts on Stripe opens for a Helpr whose payouts are on", () => {
  beforeEach(() => {
    base();
    scenario.reads.profiles = { rows: [{ stripe_account_id: ACCT }] };
    stripeMock.accounts.retrieve.mockResolvedValue({ id: ACCT, type: "express", details_submitted: true, payouts_enabled: true });
    // Stripe's answer for an Express account that already has an Account Link: `individual` is refused.
    stripeMock.accounts.update.mockImplementation(async (_id: string, params: Record<string, unknown>) => {
      if ("individual" in params) {
        throw Object.assign(new Error("You cannot update `individual` on this account."), { type: "StripeInvalidRequestError", statusCode: 400 });
      }
      return { id: ACCT };
    });
    stripeMock.accounts.createLoginLink.mockResolvedValue({ url: "https://connect.stripe.test/express/login" });
  });
  afterEach(() => resetEnv());

  it("JOB-323: dashboard sends Stripe no `individual` and answers with the Express login link", async () => {
    const res = await call({ action: "dashboard", return_url: "https://www.louisianahelpr.com/profile?tab=earnings" });
    expect(res.status).toBe(200);
    expect((await res.json()).url).toBe("https://connect.stripe.test/express/login");
    const updates = stripeMock.accounts.update.mock.calls.map((c) => c[1] as Record<string, unknown>);
    expect(updates.length, "the email sync still runs").toBeGreaterThan(0);
    for (const u of updates) expect(u).not.toHaveProperty("individual");
    expect(stripeMock.accounts.createLoginLink).toHaveBeenCalledWith(ACCT);
  });

  it("JOB-323: an email sync Stripe refuses for any reason still opens the dashboard", async () => {
    stripeMock.accounts.update.mockRejectedValue(Object.assign(new Error("rate limited"), { statusCode: 429 }));
    const res = await call({ action: "dashboard", return_url: "https://www.louisianahelpr.com/profile?tab=earnings" });
    expect(res.status).toBe(200);
    expect((await res.json()).url).toBe("https://connect.stripe.test/express/login");
  });
});

describe("JOB-324 / JOB-328: status says why Stripe has payouts off and when it will pause them", () => {
  beforeEach(() => {
    base();
    scenario.reads.profiles = {
      rows: [{ stripe_account_id: ACCT, stripe_identity_verified: false, stripe_charges_enabled: false, stripe_payouts_enabled: false }],
    };
  });
  afterEach(() => resetEnv());

  it("JOB-324: a rejected account's status carries disabled_reason rejected.*", async () => {
    stripeMock.accounts.retrieve.mockResolvedValue({
      id: ACCT, type: "express", details_submitted: true, payouts_enabled: false, charges_enabled: false,
      requirements: { currently_due: [], eventually_due: [], past_due: [], errors: [], disabled_reason: "rejected.fraud", current_deadline: null },
    });
    const res = await call({ action: "status" });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.disabled_reason).toBe("rejected.fraud");
    expect(body.requirements).toEqual([]);
  });

  it("JOB-328: payouts on with something due carries past_due and current_deadline", async () => {
    stripeMock.accounts.retrieve.mockResolvedValue({
      id: ACCT, type: "express", details_submitted: true, payouts_enabled: true, charges_enabled: true,
      requirements: { currently_due: ["individual.verification.document"], eventually_due: [], past_due: [], errors: [], disabled_reason: null, current_deadline: 1767225600 },
    });
    const body = await (await call({ action: "status" })).json();
    expect(body.payouts_enabled).toBe(true);
    expect(body.requirements).toEqual(["individual.verification.document"]);
    expect(body.current_deadline).toBe(1767225600);
    expect(body.past_due).toEqual([]);
    expect(body.disabled_reason).toBeNull();
  });
});

describe("JOB-325: a cleared payout account with job pay waiting tells the Helpr why", () => {
  const GONE = "acct_gone_1121";
  const accountGone = (id: string) =>
    Object.assign(new Error(`No such account: '${id}'`), { statusCode: 404, code: "resource_missing", type: "StripeInvalidRequestError" });
  const notices = () => scenario.writes.filter((w) => w.table === "notifications" && w.op === "insert").map((w) => w.payload as Record<string, unknown>);
  beforeEach(() => {
    base();
    scenario.reads.profiles = { rows: [{ stripe_account_id: GONE }] };
    scenario.writeSelectRows.profiles = [{ id: "p1", is_seed: false }];
    stripeMock.accounts.deleteExternalAccount.mockRejectedValue(accountGone(GONE));
    stripeMock.accounts.retrieve.mockRejectedValue(accountGone(GONE));
  });
  afterEach(() => resetEnv());
  const removeMethod = () => call({ action: "delete_payout_method", method_id: "ba_any" });

  it("JOB-325: job pay held in escrow, no sale payouts: one notice linking to Money", async () => {
    scenario.reads.jobs = { rows: [{ id: "j1", helper_id: HELPR.id, payment_status: "escrow" }] };
    const res = await removeMethod();
    expect(res.status).toBe(409);
    expect(notices()).toEqual([expect.objectContaining({
      user_id: HELPR.id,
      title: "Set up payouts again",
      message: "Set up payouts again to get paid. Your earlier payout account can no longer be used.",
      link: "/profile?tab=earnings",
    })]);
    const q = (scenario.readQueries ?? []).filter((r) => r.table === "jobs" && r.cols.includes("payment_status"));
    expect(q.some((r) => r.filters.some((f) => f.op === "in" && f.column === "payment_status" && JSON.stringify(f.value) === JSON.stringify(["escrow", "held", "payout_pending"])))).toBe(true);
  });

  it("JOB-325: job pay already released is not money waiting: no notice", async () => {
    scenario.reads.jobs = { rows: [{ id: "j1", helper_id: HELPR.id, payment_status: "released" }] };
    await removeMethod();
    expect(notices()).toEqual([]);
  });

  it("JOB-325: a seed (test) Helpr is never told, even with job pay waiting", async () => {
    scenario.writeSelectRows.profiles = [{ id: "p1", is_seed: true }];
    scenario.reads.jobs = { rows: [{ id: "j1", helper_id: HELPR.id, payment_status: "payout_pending" }] };
    await removeMethod();
    expect(notices()).toEqual([]);
  });
});
