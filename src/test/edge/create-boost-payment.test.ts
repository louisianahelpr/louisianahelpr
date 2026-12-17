/**
 * Unit tests for the `create-boost-payment` Supabase edge function.
 *
 * The two FREE boost paths are the ones under test here, because they are the
 * two that move a paid entitlement without Stripe ever being involved — so
 * nothing downstream reconciles them and a silent no-op is invisible.
 *
 * The monthly path (Pro 1, Plus 2 — MONTHLY_FREE_BOOSTS) is a spend-then-apply
 * sequence and that ORDER is deliberate: the claim is the conditional UPDATE
 * inside `claim_monthly_free_boost` (20260915043201), which is the only thing
 * stopping two same-moment boosts from both riding the last free credit. It
 * therefore has to happen FIRST. The other half of that bargain — if the boost
 * itself then fails, the credit has to come back through
 * `refund_monthly_free_boost`, or the member loses one of their free boosts
 * with nothing to show for it and no way to say so.
 *
 * The allowance the function passes is asserted per tier, because that
 * argument IS the perk: the SQL holds no tier knowledge, so a Plus member is
 * granted two boosts only if this function says 2.
 *
 * Both paths also lacked the `.select("id")` + zero-row branch CLAUDE.md
 * requires: an UPDATE matching zero rows returns `{ data: [], error: null }`,
 * so the function answered `free: true` and the client showed "Job boosted"
 * over a job that was never boosted.
 *
 * Runs the REAL function source through the edge harness; only Supabase, the
 * shared helpers and the Deno runtime are doubled. Stripe is never reached on
 * these paths (that is the point of them).
 */
//
// Registered mutations - each turns this guard RED on its own:
//   (1) dropping the already-boosted re-check on the flip lets a same-job double
//   request spend two free credits; (2) dropping the Checkout idempotency key
//   lets a double-tap mint two sessions, i.e. two real charges.
// @mutate supabase/functions/create-boost-payment/index.ts |         .or(`boost_expires_at.is.null,boost_expires_at.lte.${flipAt}`) | 
// @mutate supabase/functions/create-boost-payment/index.ts | create(sessionParams, {\n      idempotencyKey: `boost:${user.id}:${job_id}:${paramsDigest}`,\n    }); | create(sessionParams);
//   (3) ME-017 #8: a key that ignores the params makes a retry after a plan
//   change hit Stripe's idempotency-mismatch error.
// @mutate supabase/functions/create-boost-payment/index.ts | idempotencyKey: `boost:${user.id}:${job_id}:${paramsDigest}`, | idempotencyKey: `boost:${user.id}:${job_id}`,
// Q2139 one wallet + Q2084 card only:
// @mutate supabase/functions/create-boost-payment/index.ts | withWalletCustomer(supabaseAdmin, stripe, user, stripeMode, async (customerId) => | ((_a: unknown, _b: unknown, _c: unknown, _d: unknown, f: (c: string, r: boolean) => unknown) => stripe.customers.list({ email: user.email, limit: 1 }).then((l: { data: Array<{ id: string }> }) => f(l.data[0]?.id ?? "cus_byemail", false)))(supabaseAdmin, stripe, user, stripeMode, async (customerId) =>
// @mutate supabase/functions/create-boost-payment/index.ts |     if (error instanceof StripeCustomerUnavailable) { |     if (false) {
// @mutate supabase/functions/create-boost-payment/index.ts |       adaptive_pricing: { enabled: false }, |
// JOB-106: no boost for a job the feed cannot show, or one whose listing closes before the boost ends.
// @mutate supabase/functions/create-boost-payment/index.ts |     if (notBoostable) return fail(409, notBoostable); |
// @mutate supabase/functions/_shared/boostEligibility.ts |   if (closes !== null && Number.isFinite(closes) && closes - nowMs < BOOST_DURATION_HOURS * 3_600_000) { |   if (false) {
import { describe, it, expect, beforeEach } from "vitest";
import { loadEdgeFunction, type EdgeHarness } from "./harness";
import { setEnv, resetEnv } from "./mocks/deno-runtime";
import { scenario, resetSupabaseMock } from "./mocks/supabase";
import { resetSharedMocks } from "./mocks/shared";
import { resetStripeMock, stripeMock } from "./mocks/stripe";
import { BOOST_FEE_CENTS } from "../../../supabase/functions/_shared/productPrices";
import { TIER_PERK_MATRIX } from "../../../supabase/functions/_shared/tierPerks";

const USER_ID = "user-boost-1";
const JOB_ID = "job-boost-1";

async function load(): Promise<EdgeHarness> {
  setEnv({
    SUPABASE_URL: "https://x.supabase.co",
    SUPABASE_ANON_KEY: "anon-key",
    SUPABASE_SERVICE_ROLE_KEY: "service-key",
    STRIPE_SECRET_KEY: "sk_test_boost",
  });
  return loadEdgeFunction("create-boost-payment");
}

function call(fn: EdgeHarness) {
  return fn.request({
    headers: { Authorization: "Bearer user-jwt" },
    body: { job_id: JOB_ID },
  });
}

async function json(res: Response): Promise<Record<string, any>> {
  return JSON.parse(await res.text());
}

/** An open job owned by the caller, and a profile on the given tier. */
function seed(tier: string) {
  scenario.authUser = { id: USER_ID, email: "boost@test.dev" };
  scenario.reads.jobs = {
    rows: [
      {
        id: JOB_ID,
        customer_id: USER_ID,
        status: "open",
        title: "Mow the lawn",
        boost_expires_at: null,
        // JOB-106: a listed job with no date (its listing never closes on its own).
        payment_status: "escrow",
        date_needed: null,
        date_window_end: null,
        start_time: null,
        // JOB-222: a boost is sold only for a listed job that has not started (boostRefusal).
        payment_status: "escrow",
        date_needed: null,
        start_time: null,
        expires_at: null,
      },
    ],
  };
  // The tier perks below exist only while the memberships switch is on for
  // the caller (roadmap F4a); the F4a describe turns it off.
  scenario.rpc.feature_enabled_for_user = true;
  // A year out, so `subActive` is true for every tier under test.
  scenario.reads.profiles = {
    rows: [
      {
        subscription_tier: tier,
        subscription_expires_at: new Date(Date.now() + 365 * 86_400_000).toISOString(),
      },
    ],
  };
}

/** Every write this run made against `jobs`. */
function jobWrites() {
  return scenario.writes.filter((w) => w.table === "jobs");
}

/** Every write this run made against `profiles`. */
function profileWrites() {
  return scenario.writes.filter((w) => w.table === "profiles");
}

describe("create-boost-payment — Elite free boost", () => {
  beforeEach(() => {
    resetSupabaseMock();
    resetSharedMocks();
    resetStripeMock();
    resetEnv();
  });

  it("applies the boost and reports free:true when the flip matches a row", async () => {
    seed("elite");
    const fn = await load();
    const body = await json(await fn.fetch(call(fn)));

    expect(body.free).toBe(true);
    expect(body.boost_expires_at).toEqual(expect.any(String));
    const flips = jobWrites();
    expect(flips).toHaveLength(1);
    expect(flips[0].payload).toMatchObject({
      boost_expires_at: expect.any(String),
      boosted_at: expect.any(String),
    });
  });

  it("projects a real column on the flip so the row count is knowable", async () => {
    // The mock hands back seeded rows REGARDLESS of projection, so a behavioural
    // assertion alone passes on a `.select()` that was never added. Assert the
    // projection itself — `jobs.id` is a real column.
    seed("elite");
    const fn = await load();
    await fn.fetch(call(fn));

    expect(jobWrites()[0].selectCols).toBe("id");
  });

  it("does NOT report free:true when the boost flip matches zero rows", async () => {
    // The negative control for the `.select("id")` guard. A zero-row UPDATE is
    // `{ data: [], error: null }` — without the guard this answered 200
    // `free: true` and the client showed "Job boosted".
    seed("elite");
    scenario.writeSelectRows["jobs"] = [];
    const fn = await load();
    const res = await fn.fetch(call(fn));
    const body = await json(res);

    expect(res.status).toBe(500);
    expect(body.free).toBeUndefined();
    expect(body.error).toMatch(/couldn't apply/i);
  });
});

const THIS_MONTH = () => new Date().toISOString().slice(0, 7);

/** Answer claim_monthly_free_boost the way PostgREST does (RETURNS TABLE → array). */
function claimAnswers(claimed: boolean, used: number | null = claimed ? 1 : null) {
  scenario.rpc.claim_monthly_free_boost = () => {
    // Record how many jobs writes existed at claim time — the ORDER assertion.
    claimSeenJobWrites.push(jobWrites().length);
    return [{ claimed, credit_month: THIS_MONTH(), credits_used: used }];
  };
}
let claimSeenJobWrites: number[] = [];

function rpcCallsNamed(name: string) {
  return (scenario.rpcCalls ?? []).filter((c) => c.name === name);
}

describe("create-boost-payment — monthly free boost allowance", () => {
  beforeEach(() => {
    resetSupabaseMock();
    resetSharedMocks();
    resetStripeMock();
    resetEnv();
    claimSeenJobWrites = [];
  });

  it("spends the credit BEFORE applying the boost (the race guard)", async () => {
    seed("pro");
    claimAnswers(true);
    const fn = await load();
    const body = await json(await fn.fetch(call(fn)));

    expect(body.free).toBe(true);
    expect(rpcCallsNamed("claim_monthly_free_boost")).toHaveLength(1);
    // Zero jobs writes existed when the claim ran; one exists after.
    expect(claimSeenJobWrites).toEqual([0]);
    expect(jobWrites()).toHaveLength(1);
  });

  it.each([
    ["pro", 1],
    ["plus", 2],
  ])("passes %s's allowance (%i) — the number the storefront sells", async (tier, allowance) => {
    seed(tier);
    claimAnswers(true);
    const fn = await load();
    await fn.fetch(call(fn));

    expect(rpcCallsNamed("claim_monthly_free_boost")[0].args).toEqual({
      p_user_id: USER_ID,
      p_allowance: allowance,
    });
  });

  it("gives Plus MORE free boosts than Pro (owner, VN-44)", async () => {
    seed("pro");
    claimAnswers(true);
    let fn = await load();
    await fn.fetch(call(fn));
    const pro = (rpcCallsNamed("claim_monthly_free_boost")[0].args as { p_allowance: number }).p_allowance;

    resetSupabaseMock();
    seed("plus");
    claimAnswers(true);
    fn = await load();
    await fn.fetch(call(fn));
    const plus = (rpcCallsNamed("claim_monthly_free_boost")[0].args as { p_allowance: number }).p_allowance;

    expect(plus).toBeGreaterThan(pro);
  });

  it("names the count on a multi-boost tier", async () => {
    seed("plus");
    claimAnswers(true, 2);
    const fn = await load();
    const body = await json(await fn.fetch(call(fn)));
    expect(body.message).toMatch(/2 of 2 this month/);
  });

  it("does not claim for a lapsed member or a tier without the perk", async () => {
    for (const tier of ["basic", "free"]) {
      resetSupabaseMock();
      seed(tier);
      claimAnswers(true);
      const fn = await load();
      await fn.fetch(call(fn));
      expect(rpcCallsNamed("claim_monthly_free_boost"), tier).toHaveLength(0);
    }
    resetSupabaseMock();
    seed("plus");
    (scenario.reads.profiles.rows![0] as Record<string, unknown>).subscription_expires_at =
      new Date(Date.now() - 86_400_000).toISOString();
    claimAnswers(true);
    const fn = await load();
    await fn.fetch(call(fn));
    expect(rpcCallsNamed("claim_monthly_free_boost")).toHaveLength(0);
  });

  it("an exhausted allowance applies no free boost", async () => {
    seed("plus");
    claimAnswers(false);
    const fn = await load();
    const body = await json(await fn.fetch(call(fn)));

    expect(body.free).toBeUndefined();
    expect(jobWrites()).toHaveLength(0);
    expect(rpcCallsNamed("refund_monthly_free_boost")).toHaveLength(0);
  });

  it("an unreadable claim answer is not a grant", async () => {
    seed("plus");
    scenario.rpc.claim_monthly_free_boost = [{}];
    const fn = await load();
    const body = await json(await fn.fetch(call(fn)));

    expect(body.free).toBeUndefined();
    expect(jobWrites()).toHaveLength(0);
  });

  it("RETURNS the credit when the boost flip matches zero rows", async () => {
    // The credit is already spent by the time the flip runs, so a failed flip
    // that does not roll back destroys one of the member's free boosts.
    seed("plus");
    claimAnswers(true, 2);
    scenario.rpc.refund_monthly_free_boost = true;
    scenario.writeSelectRows["jobs"] = [];
    const fn = await load();
    const res = await fn.fetch(call(fn));

    expect(res.status).toBe(500);
    const refunds = rpcCallsNamed("refund_monthly_free_boost");
    expect(refunds).toHaveLength(1);
    // Conditional on the month the claim was made in.
    expect(refunds[0].args).toEqual({ p_user_id: USER_ID, p_month: THIS_MONTH() });
  });

  it("the flip re-checks open + not-already-boosted, so a same-job double request cannot spend two credits", async () => {
    seed("plus");
    claimAnswers(true);
    const fn = await load();
    await fn.fetch(call(fn));

    const flip = jobWrites()[0];
    expect(flip.filters).toEqual(
      expect.arrayContaining([
        { op: "eq", column: "id", value: JOB_ID },
        { op: "eq", column: "status", value: "open" },
      ]),
    );
    const or = flip.filters.find((f: { op: string }) => f.op === "or") as { value?: string } | undefined;
    expect(or?.value ?? JSON.stringify(or)).toMatch(/boost_expires_at\.is\.null,boost_expires_at\.lte\./);
  });

  it("does not refund the credit on a successful boost", async () => {
    seed("pro");
    claimAnswers(true);
    const fn = await load();
    const body = await json(await fn.fetch(call(fn)));

    expect(body.free).toBe(true);
    expect(rpcCallsNamed("refund_monthly_free_boost")).toHaveLength(0);
    // The meter is never written through PostgREST while the RPC exists.
    expect(profileWrites()).toHaveLength(0);
  });

  describe("PGRST202 fallback — this function deployed before its migration", () => {
    it("falls back to the one-credit month stamp, conditional as before", async () => {
      seed("pro");
      scenario.rpcErrors = {
        claim_monthly_free_boost: { message: "function not found", code: "PGRST202" },
      };
      const fn = await load();
      const body = await json(await fn.fetch(call(fn)));

      expect(body.free).toBe(true);
      const claim = profileWrites()[0];
      expect(claim.op).toBe("update");
      expect(claim.payload).toEqual({ boost_credit_used_month: THIS_MONTH() });
      expect(claim.selectCols).toBe("user_id");
      expect(scenario.writes.indexOf(claim)).toBeLessThan(scenario.writes.indexOf(jobWrites()[0]));
    });

    it("rolls the legacy stamp back when the flip fails", async () => {
      seed("pro");
      scenario.rpcErrors = {
        claim_monthly_free_boost: { message: "function not found", code: "PGRST202" },
        refund_monthly_free_boost: { message: "function not found", code: "PGRST202" },
      };
      scenario.writeSelectRows["jobs"] = [];
      const fn = await load();
      const res = await fn.fetch(call(fn));

      expect(res.status).toBe(500);
      const writes = profileWrites();
      expect(writes).toHaveLength(2);
      expect(writes[1].payload).toEqual({ boost_credit_used_month: null });
      expect(writes[1].filters).toEqual(
        expect.arrayContaining([
          { op: "eq", column: "user_id", value: USER_ID },
          { op: "eq", column: "boost_credit_used_month", value: THIS_MONTH() },
        ]),
      );
    });

    it("a claim error that is NOT a missing function fails toward the paid path", async () => {
      seed("plus");
      scenario.rpcErrors = { claim_monthly_free_boost: { message: "boom", code: "XX000" } };
      const fn = await load();
      const body = await json(await fn.fetch(call(fn)));

      expect(body.free).toBeUndefined();
      expect(jobWrites()).toHaveLength(0);
      expect(profileWrites()).toHaveLength(0);
    });
  });
});

/**
 * The PAID path — untested until 2026-09-21, and the probe that found the gap
 * deleted the Stripe `idempotencyKey` outright and left this file 17/17 GREEN.
 * That option is the ONLY thing standing between a double-tap on "Boost" and
 * two Checkout Sessions, i.e. two real charges; nothing downstream de-dupes a
 * boost payment, because the webhook happily applies whichever session pays.
 */
describe("create-boost-payment — the PAID Stripe Checkout path", () => {
  beforeEach(() => {
    resetSupabaseMock();
    resetSharedMocks();
    resetStripeMock();
    resetEnv();
  });

  it("keys the Checkout Session on boost:<user>:<job>, and stamps the metadata the webhook boosts from", async () => {
    seed("free");
    stripeMock.customers.list.mockResolvedValue({ data: [{ id: "cus_boost" }] });
    stripeMock.checkout.sessions.create.mockResolvedValue({
      url: "https://checkout.stripe.com/c/pay/cs_test_boost",
    });

    const fn = await load();
    const res = await fn.fetch(call(fn));
    expect(res.status).toBe(200);
    expect((await json(res)).url).toBe("https://checkout.stripe.com/c/pay/cs_test_boost");

    expect(stripeMock.checkout.sessions.create).toHaveBeenCalledTimes(1);
    const [params, opts] = stripeMock.checkout.sessions.create.mock.calls[0] as [
      Record<string, any>,
      { idempotencyKey?: string } | undefined,
    ];
    // Same user + same job = same key, so Stripe replays the first session
    // rather than minting a second one a second tap could also pay.
    expect(opts?.idempotencyKey).toMatch(new RegExp(`^boost:${USER_ID}:${JOB_ID}:[0-9a-f]{16}$`));
    // A session that pays but does not say WHICH job it boosts charges the
    // poster and boosts nothing — stripe-webhook routes on exactly these keys.
    expect(params.metadata).toMatchObject({
      kind: "job_boost",
      job_id: JOB_ID,
      customer_id: USER_ID,
    });
    expect(params.payment_intent_data?.metadata).toMatchObject({
      kind: "job_boost",
      job_id: JOB_ID,
    });
  });

  // ME-043: automatic_tax needs a tax location. An existing addressless
  // customer made Stripe refuse the session until the collected address was
  // saved. One wallet (Q2139): the customer is ALWAYS the member's wallet
  // customer (stored, or made and claimed now), never one found by email, so
  // customer_update always rides with it.
  it("pays on the member's wallet customer (stored or new), never one found by email, and saves the address", async () => {
    stripeMock.checkout.sessions.create.mockResolvedValue({ url: "https://checkout.stripe.com/c/pay/cs_addr" });
    // A by-email customer exists, so a by-email lookup would pick it: the wallet must not.
    stripeMock.customers.list.mockResolvedValue({ data: [{ id: "cus_byemail" }] });
    seed("free");
    scenario.reads.stripe_customers = { rows: [{ stripe_customer_id: "cus_wallet1" }] };
    let fn = await load();
    await fn.fetch(call(fn));
    let params = stripeMock.checkout.sessions.create.mock.calls[0][0] as Record<string, any>;
    expect(params.customer).toBe("cus_wallet1");
    expect(params.customer_email).toBeUndefined();
    expect(params.automatic_tax).toEqual({ enabled: true });
    expect(params.customer_update).toEqual({ address: "auto" });
    expect(params.line_items[0].price_data.tax_behavior).toBe("exclusive");
    // Q2084: card only, dollars only.
    expect(params.payment_method_types).toEqual(["card"]);
    expect(params.adaptive_pricing).toEqual({ enabled: false });
    const walletRead = scenario.readQueries.find((q) => q.table === "stripe_customers");
    expect(walletRead?.filters).toEqual(expect.arrayContaining([
      expect.objectContaining({ op: "eq", column: "user_id", value: USER_ID }),
      expect.objectContaining({ op: "eq", column: "wallet_mode", value: "live" }),
    ]));

    resetSupabaseMock();
    seed("free");
    scenario.reads.stripe_customers = { rows: [] };
    scenario.rpc.claim_stripe_customer = "cus_walletnew";
    fn = await load();
    await fn.fetch(call(fn));
    params = stripeMock.checkout.sessions.create.mock.calls[1][0] as Record<string, any>;
    expect(params.customer).toBe("cus_walletnew");
    expect(params.customer_update).toEqual({ address: "auto" });
    expect(stripeMock.customers.list).not.toHaveBeenCalled();
  });

  it("a wallet that cannot be read answers 503 and opens no Checkout (never a second customer)", async () => {
    seed("free");
    scenario.reads.stripe_customers = { error: { message: "boom" } };
    const fn = await load();
    const res = await fn.fetch(call(fn));
    expect(res.status).toBe(503);
    expect(stripeMock.customers.create).not.toHaveBeenCalled();
    expect(stripeMock.checkout.sessions.create).not.toHaveBeenCalled();
  });

  it("same request = same key; a changed plan gets a new key instead of Stripe's mismatch error (ME-017 #8)", async () => {
    stripeMock.customers.list.mockResolvedValue({ data: [{ id: "cus_boost" }] });
    stripeMock.checkout.sessions.create.mockResolvedValue({ url: "https://checkout.stripe.com/c/pay/cs_x" });
    const keyFor = async (tier: string) => {
      resetSupabaseMock();
      seed(tier);
      const fn = await load();
      await fn.fetch(call(fn));
      const calls = stripeMock.checkout.sessions.create.mock.calls;
      return (calls[calls.length - 1][1] as { idempotencyKey: string }).idempotencyKey;
    };
    const free1 = await keyFor("free");
    const free2 = await keyFor("free");
    const paid = await keyFor("basic");
    expect(free1).toBe(free2);
    expect(paid).not.toBe(free1);
  });
});

// Roadmap F5 (owner 2026-10-14): boosts are not sold inside the iPhone app for
// now; they sell on the website. The app sends the platform it runs on, and the
// server refuses a boost from the iOS app before any read or Stripe call. A
// build that predates the platform field (1.0.4/7119, under App Store review)
// sends none and is left exactly as it was (REVIEW FREEZE).
// @mutate supabase/functions/create-boost-payment/index.ts |     if ((rawBody as { platform?: unknown })?.platform === "ios") { |     if (false) {
describe("create-boost-payment — no purchase inside the iPhone app (F5)", () => {
  beforeEach(() => {
    resetSupabaseMock();
    resetSharedMocks();
    resetStripeMock();
    resetEnv();
  });

  it("refuses a boost from the iOS app with 403, reading and charging nothing", async () => {
    seed("free");
    const fn = await load();
    const res = await fn.fetch(fn.request({
      headers: { Authorization: "Bearer user-jwt" },
      body: { job_id: JOB_ID, native: true, platform: "ios" },
    }));
    expect(res.status).toBe(403);
    expect((await json(res)).error).toMatch(/website/i);
    expect(stripeMock.checkout.sessions.create).not.toHaveBeenCalled();
    expect(jobWrites()).toHaveLength(0);
    expect(scenario.readQueries.filter((q) => q.table === "jobs")).toHaveLength(0);
  });

  it("a request with no platform (the web, or an older build) is not refused by this rule", async () => {
    seed("elite");
    const fn = await load();
    const res = await fn.fetch(call(fn));
    expect(res.status).not.toBe(403);
  });
});

describe("create-boost-payment — no member boost perks while memberships are off (F4a)", () => {
  // Owner 2026-10-15: the formerly paid perks are off for EVERYONE while the
  // memberships switch is off, plan holders included: everyone pays the full
  // boost price, no free boost, no monthly credit, no discount.
  // @mutate supabase/functions/create-boost-payment/index.ts | const subActive = membershipsOn && (subExp ? subExp > new Date() : true); | const subActive = (subExp ? subExp > new Date() : true);
  beforeEach(() => {
    resetSupabaseMock();
    resetSharedMocks();
    resetStripeMock();
    resetEnv();
  });

  // Every tier, derived from the perk matrix (literalRegistryGuard): a tier
  // added later is graded here without anyone remembering this list.
  for (const tier of Object.keys(TIER_PERK_MATRIX)) {
    it(`${tier}: full price at Checkout, no free boost, no monthly credit claimed`, async () => {
      seed(tier);
      scenario.rpc.feature_enabled_for_user = false;
      stripeMock.customers.list.mockResolvedValue({ data: [{ id: "cus_boost" }] });
      stripeMock.checkout.sessions.create.mockResolvedValue({ url: "https://checkout.stripe.com/c/pay/cs_f4a" });
      const fn = await load();
      const res = await fn.fetch(call(fn));
      const body = await json(res);
      expect(res.status).toBe(200);
      expect(body.free).not.toBe(true);
      expect(rpcCallsNamed("claim_monthly_free_boost")).toHaveLength(0);
      // The switch was asked, for the verified caller.
      expect(rpcCallsNamed("feature_enabled_for_user")[0]?.args).toEqual({ p_key: "memberships", p_user_id: USER_ID });
      expect(stripeMock.checkout.sessions.create).toHaveBeenCalledTimes(1);
      const [params] = stripeMock.checkout.sessions.create.mock.calls[0] as [Record<string, any>];
      expect(params.line_items[0].price_data.unit_amount).toBe(BOOST_FEE_CENTS);
      expect(jobWrites()).toHaveLength(0);
    });
  }

  it("an unreadable switch fails closed to the full price", async () => {
    seed("elite");
    scenario.rpcErrors = { feature_enabled_for_user: { message: "boom" } };
    stripeMock.customers.list.mockResolvedValue({ data: [{ id: "cus_boost" }] });
    stripeMock.checkout.sessions.create.mockResolvedValue({ url: "https://checkout.stripe.com/c/pay/cs_f4a" });
    const fn = await load();
    const body = await json(await fn.fetch(call(fn)));
    expect(body.free).not.toBe(true);
    const [params] = stripeMock.checkout.sessions.create.mock.calls[0] as [Record<string, any>];
    expect(params.line_items[0].price_data.unit_amount).toBe(BOOST_FEE_CENTS);
  });
});

describe("create-boost-payment — only a listed job whose listing outlasts the boost (JOB-106)", () => {
  beforeEach(() => {
    resetSupabaseMock();
    resetSharedMocks();
    resetStripeMock();
    resetEnv();
  });

  const withJob = (fields: Record<string, unknown>) => {
    seed("free");
    Object.assign((scenario.reads.jobs as { rows: Record<string, unknown>[] }).rows[0], fields);
  };
  const isoDay = (ms: number) => new Date(ms).toLocaleDateString("en-CA", { timeZone: "America/Chicago" });

  it("an unfunded or bank-pending job is refused 409 before any Stripe call or write", async () => {
    for (const payment_status of ["unpaid", "pending", null]) {
      resetStripeMock();
      withJob({ payment_status });
      const fn = await load();
      const res = await fn.fetch(call(fn));
      expect(res.status).toBe(409);
      expect((await json(res)).error).toBe("Only a posted job that's still taking applicants can be boosted.");
      expect(stripeMock.checkout.sessions.create).not.toHaveBeenCalled();
      expect(jobWrites()).toHaveLength(0);
    }
  });

  it("a job whose listing closes within the boost's 24 hours is refused 409", async () => {
    withJob({ date_needed: isoDay(Date.now()), start_time: null });
    const fn = await load();
    const res = await fn.fetch(call(fn));
    expect(res.status).toBe(409);
    expect((await json(res)).error).toBe("This job's listing closes in under 24 hours, so a boost wouldn't run its full time.");
    expect(stripeMock.checkout.sessions.create).not.toHaveBeenCalled();
  });

  it("a window that ends later is read: the boost goes ahead (and a held card counts as listed)", async () => {
    withJob({ payment_status: "held", date_needed: isoDay(Date.now()), date_window_end: isoDay(Date.now() + 5 * 86_400_000) });
    stripeMock.checkout.sessions.create.mockResolvedValue({ url: "https://checkout.stripe.com/c/pay/cs_ok" });
    const fn = await load();
    const res = await fn.fetch(call(fn));
    expect(res.status).toBe(200);
    expect(stripeMock.checkout.sessions.create).toHaveBeenCalledTimes(1);
  });
});
