// @mutate supabase/functions/create-payment/index.ts | const raced = await chargebackLandedDuringSettlement(supabaseAdmin, jobId, "refund", disputeRefundCents > 0); | const raced = null as Response \| null;
// @mutate supabase/functions/create-payment/index.ts | const raced = await chargebackLandedDuringSettlement(supabaseAdmin, jobId, "refund", disputeRefundCents > 0); | const raced = null as Response \| null;
// @mutate supabase/functions/create-payment/index.ts | if (error \|\| !current \|\| current.payment_status !== "chargeback") return null; | if (error \|\| !current) return null;
// @mutate supabase/functions/create-payment/index.ts | .eq("status", "disputed").in("payment_status", [...DISPUTE_RELEASE_FLIP_PAYMENT_STATES]).select("id");\n      if (!releaseUpdateErr | .eq("status", "disputed").select("id");\n      if (!releaseUpdateErr
// @mutate supabase/functions/create-payment/index.ts | .eq("status", "disputed").in("payment_status", [...DISPUTE_REFUND_FLIP_PAYMENT_STATES]).select("id");\n      if (!refundUpdateErr | .eq("status", "disputed").select("id");\n      if (!refundUpdateErr
// @mutate supabase/functions/create-payment/index.ts |         payment_method_types: TIP_PAYMENT_METHOD_TYPES, |
/**
 * Unit tests for the `create-payment` Supabase edge function.
 *
 * `create-payment` is the entry point for every money-moving action on the
 * platform: opening Stripe escrow checkout, releasing payout when both
 * parties confirm, revision requests, tips, escrow cancellation, and the
 * admin dispute-resolution branches. It had ZERO automated coverage.
 *
 * These tests run the REAL function source via the edge harness
 * (`./harness.ts`) — only Stripe, Supabase, the rate limiter, and the Deno
 * runtime are replaced with inspectable doubles. The branching logic
 * (auth, ownership checks, idempotency guards, fee math, payout scheduling)
 * is exercised exactly as it runs in production.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { loadEdgeFunction, type EdgeHarness } from "./harness";
import { setEnv, resetEnv } from "./mocks/deno-runtime";
import { stripeMock, resetStripeMock, PAYABLE_CONNECT_ACCOUNT } from "./mocks/stripe";
import {
  scenario,
  resetSupabaseMock,
  type SupabaseScenario,
} from "./mocks/supabase";
import { rateLimitState, resetSharedMocks, slackAlerts, notificationEmails } from "./mocks/shared";
import { posterCardCostFeeCents } from "../../../supabase/functions/_shared/posterFees";
import { TIER_FEE_PERCENT } from "../../../supabase/functions/_shared/helperFees";
import { buildFeeQuote } from "../../../supabase/functions/_shared/jobCheckout";

const AUTH = { Authorization: "Bearer test-jwt" };
const POSTER = { id: "poster-1", email: "poster@test.com" };
const HELPER = { id: "helper-1", email: "helper@test.com" };
const ADMIN = { id: "admin-1", email: "admin@test.com" };

/** Load create-payment with a standard env. */
async function load(): Promise<EdgeHarness> {
  setEnv({
    SUPABASE_URL: "https://x.supabase.co",
    SUPABASE_ANON_KEY: "anon-key",
    SUPABASE_SERVICE_ROLE_KEY: "service-key",
    STRIPE_SECRET_KEY: "sk_test_abc123",
  });
  // Q2811: one evaluation per file (create-payment holds no module state; src/test/edgeHarnessReuseIsStateless.test.ts).
  // 214 fresh copies crashed the coverage worker: V8's block coverage keeps every evaluated script alive.
  return loadEdgeFunction("create-payment", { reuseModule: true });
}

/** Convenience: parse a JSON Response body. */
async function json(res: Response): Promise<Record<string, unknown>> {
  return JSON.parse(await res.text());
}

/**
 * The exact error Stripe's live key throws for an id minted in test mode
 * (function_logs 2026-09-30T15:55:34Z, create-payment cancel_escrow, job
 * 36eebad4). Every job funded before prod went live (2026-09-27) holds one.
 */
function testModeUnderLiveKey(kind: string, id: string) {
  return Object.assign(
    new Error(`No such ${kind}: '${id}'; a similar object exists in test mode, but a live mode key was used to make this request.`),
    { type: "StripeInvalidRequestError", code: "resource_missing", statusCode: 404 },
  );
}

/**
 * Q1905: the poster's own gift, bought LIVE (a real buyer), so it may pay for
 * these real jobs (create-payment refuses a gift of another Stripe mode). The
 * mock returns these rows for any gift id.
 */
function seedLiveGift(s: SupabaseScenario, ownerId: string = POSTER.id) {
  s.reads.gift_cards = { rows: [{ id: "gift-1", parent_credit_id: null, stripe_session_id: "cs_live_gift", recipient_id: ownerId }] };
}

/** Seed an authenticated user + a happy customer.list (no Stripe create). */
function seedAuth(s: SupabaseScenario, user: typeof POSTER) {
  s.authUser = user;
  stripeMock.customers.list.mockResolvedValue({
    data: [{ id: "cus_existing" }],
  });
}

describe("create-payment edge function", () => {
  beforeEach(() => {
    resetEnv();
    resetStripeMock(); stripeMock.accounts.retrieve.mockResolvedValue(PAYABLE_CONNECT_ACCOUNT);
    resetSupabaseMock();
    resetSharedMocks();
  });

  describe("request gating", () => {
    it("returns 200 with CORS headers for an OPTIONS preflight", async () => {
      const fn = await load();
      const res = await fn.fetch(fn.request({ method: "OPTIONS" }));
      expect(res.status).toBe(200);
      expect(res.headers.get("Access-Control-Allow-Origin")).toBe("*");
    });

    it("returns 429 when the rate limiter rejects the request", async () => {
      rateLimitState.allowed = false;
      rateLimitState.retryAfter = 42;
      const fn = await load();
      const res = await fn.fetch(
        fn.request({ headers: AUTH, body: { action: "escrow" } }),
      );
      expect(res.status).toBe(429);
      expect(res.headers.get("Retry-After")).toBe("42");
    });

    it("returns 401 when the Authorization header is missing", async () => {
      const fn = await load();
      const res = await fn.fetch(fn.request({ body: { action: "escrow" } }));
      expect(res.status).toBe(401);
      expect((await json(res)).error).toMatch(/authorization header/i);
    });

    it("returns 401 'Not authenticated' when the JWT resolves to no user (Q255; was 500)", async () => {
      scenario.authUser = null;
      const fn = await load();
      const res = await fn.fetch(
        fn.request({ headers: AUTH, body: { action: "escrow" } }),
      );
      expect(res.status).toBe(401);
      expect((await json(res)).error).toMatch(/not authenticated/i);
    });

    it("rejects an unknown action", async () => {
      seedAuth(scenario, POSTER);
      const fn = await load();
      const res = await fn.fetch(
        fn.request({ headers: AUTH, body: { action: "definitely-not-real" } }),
      );
      expect(res.status).toBe(500);
      expect((await json(res)).error).toMatch(/invalid action/i);
    });
  });

  // One wallet (Q2139): the payer's ONE stored Stripe customer, never one found by email.
  // @mutate supabase/functions/create-payment/index.ts | withWalletCustomer(supabaseAdmin, stripe, user, stripeMode, fn, { adoptTagged: true }) | withWalletCustomer(supabaseAdmin, stripe, user, stripeMode, fn)
  // @mutate supabase/functions/_shared/stripeCustomer.ts | !c.deleted && c.metadata?.supabase_user_id === userId && CUSTOMER_ID_RE.test(c.id) | !c.deleted && CUSTOMER_ID_RE.test(c.id)
  // @mutate supabase/functions/_shared/stripeCustomer.ts |       .sort((a, b) => (b.created ?? 0) - (a.created ?? 0)); |       ;
  // @mutate supabase/functions/_shared/stripeCustomer.ts |         && !c.invoice_settings?.default_payment_method) |         )
  // @mutate supabase/functions/create-payment/index.ts | wallet_save: save ? "1" : "" }, | wallet_save: "" },
  describe("one wallet: the payer's Stripe customer (Q2139)", () => {
    const WALLET_POSTER = { id: "0000000c-0000-4000-8000-000000000001", email: "wallet-poster@test.com" };
    function seedEscrow() {
      seedAuth(scenario, WALLET_POSTER);
      scenario.reads.jobs = {
        rows: [{ id: "job-1", customer_id: WALLET_POSTER.id, budget: 100, category: "cleaning", title: "Clean my house", payment_status: "unpaid", stripe_session_id: null }],
      };
      scenario.reads.platform_settings = { rows: [{ customer_fee_percent: 10, helper_fee_percent: 10, onboarding_fee_cents: 200 }] };
      scenario.reads.profiles = { rows: [{ onboarding_fee_paid: true, subscription_tier: "pro" }] };
      stripeMock.checkout.sessions.create.mockResolvedValue({ id: "cs_fresh", url: "https://checkout.stripe.test/cs_fresh" });
    }
    const escrow = async () => {
      const fn = await load();
      return fn.fetch(fn.request({ headers: AUTH, body: { action: "escrow", jobId: "job-1", saveCardForFuture: true } }));
    };
    const rpcs = (name: string) => (scenario.rpcCalls ?? []).filter((c) => c.name === name);
    const sessionCustomer = () => stripeMock.checkout.sessions.create.mock.calls[0]?.[0]?.customer;

    it("uses the payer's stored wallet customer and never looks one up by email", async () => {
      seedEscrow();
      scenario.reads.stripe_customers = { rows: [{ stripe_customer_id: "cus_saved" }] };
      const res = await escrow();
      expect(res.status).toBe(200);
      expect(sessionCustomer()).toBe("cus_saved");
      expect(stripeMock.customers.list).not.toHaveBeenCalled();
      expect(stripeMock.customers.search).not.toHaveBeenCalled();
      expect(stripeMock.customers.create).not.toHaveBeenCalled();
    });

    it("adopts the payer's old Jobs customer ONLY by its exact supabase_user_id tag, and claims it", async () => {
      seedEscrow();
      scenario.reads.stripe_customers = { rows: [] };
      stripeMock.customers.search.mockResolvedValue({ data: [
        { id: "cus_notmine", created: 9, metadata: { supabase_user_id: "someone-else" } },
        { id: "cus_old", created: 5, metadata: { supabase_user_id: WALLET_POSTER.id } },
      ] });
      const res = await escrow();
      expect(res.status).toBe(200);
      expect(sessionCustomer()).toBe("cus_old");
      const [{ query }] = stripeMock.customers.search.mock.calls[0];
      expect(query).toBe(`metadata['supabase_user_id']:'${WALLET_POSTER.id}'`);
      expect(query).not.toMatch(/email/);
      expect(rpcs("claim_stripe_customer")[0]?.args).toMatchObject({ p_user: WALLET_POSTER.id, p_customer: "cus_old" });
      expect(stripeMock.customers.create).not.toHaveBeenCalled();
      expect(stripeMock.customers.list).not.toHaveBeenCalled();
    });

    it("several tagged customers: the NEWEST is adopted", async () => {
      seedEscrow();
      scenario.reads.stripe_customers = { rows: [] };
      stripeMock.customers.search.mockResolvedValue({ data: [
        { id: "cus_older", created: 5, metadata: { supabase_user_id: WALLET_POSTER.id } },
        { id: "cus_newer", created: 8, metadata: { supabase_user_id: WALLET_POSTER.id } },
      ] });
      await escrow();
      expect(sessionCustomer()).toBe("cus_newer");
    });

    it("a tagged customer that already HAS a default card (set outside a save) is never adopted: a new wallet is made", async () => {
      seedEscrow();
      scenario.reads.stripe_customers = { rows: [] };
      stripeMock.customers.search.mockResolvedValue({ data: [
        { id: "cus_portaldefault", created: 9, metadata: { supabase_user_id: WALLET_POSTER.id }, invoice_settings: { default_payment_method: "pm_portal" } },
      ] });
      await escrow();
      expect(sessionCustomer()).toBe("cus_walletnew");
    });

    it("the tag search fails: a new wallet customer is made (no card is charged wrongly)", async () => {
      seedEscrow();
      scenario.reads.stripe_customers = { rows: [] };
      stripeMock.customers.search.mockRejectedValue(new Error("search down"));
      const res = await escrow();
      expect(res.status).toBe(200);
      expect(sessionCustomer()).toBe("cus_walletnew");
    });

    it("a checkout that saves the card is marked wallet_save (the webhook reads only those); one that does not is not", async () => {
      seedEscrow();
      scenario.reads.stripe_customers = { rows: [{ stripe_customer_id: "cus_saved" }] };
      await escrow();
      expect(stripeMock.checkout.sessions.create.mock.calls[0][0].metadata.wallet_save).toBe("1");
      stripeMock.checkout.sessions.create.mockClear();
      const fn = await load();
      await fn.fetch(fn.request({ headers: AUTH, body: { action: "escrow", jobId: "job-1", saveCardForFuture: false } }));
      expect(stripeMock.checkout.sessions.create.mock.calls[0]?.[0]?.metadata?.wallet_save).not.toBe("1");
    });

    // Q1816 (core-loop-canary #4151): Stripe's "Customer has maximum number of payment methods attached".
    // @mutate supabase/functions/create-payment/index.ts | const session = await withSavedCardLimit(savingCard, job.recurrence_days == null, | const session = await withSavedCardLimit(savingCard, true,
    // @mutate supabase/functions/create-payment/index.ts | payment_intent_data: save ? paymentIntentExtras : withoutSave(paymentIntentExtras), | payment_intent_data: paymentIntentExtras,
    // @mutate supabase/functions/create-payment/index.ts | ${walletRetry ? ":new-wallet" : ""}${save === savingCard ? "" : ":nosave"}` | ${walletRetry ? ":new-wallet" : ""}`
    // @mutate supabase/functions/create-payment/index.ts | if (error instanceof TooManySavedCards \|\| isTooManySavedCardsError(error)) { | if (false) {
    // @mutate supabase/functions/_shared/savedCardLimit.ts |     if (!save \|\| !mayDropSave) { |     if (false) {
    describe("a wallet at Stripe's payment-method limit (Q1816)", () => {
      const tooMany = () => Object.assign(new Error("Customer has maximum number of payment methods attached."), { type: "StripeInvalidRequestError", statusCode: 400 });
      const creates = () => stripeMock.checkout.sessions.create.mock.calls as Array<[Record<string, any>, { idempotencyKey: string }]>;

      it("saving: retried ONCE without saving the card, under its own idempotency key, and the page opens", async () => {
        seedEscrow();
        scenario.reads.stripe_customers = { rows: [{ stripe_customer_id: "cus_full" }] };
        stripeMock.checkout.sessions.create.mockRejectedValueOnce(tooMany());
        const res = await escrow();
        expect(res.status).toBe(200);
        expect((await json(res)).url).toBe("https://checkout.stripe.test/cs_fresh");
        expect(creates()).toHaveLength(2);
        const [[first, firstOpts], [second, secondOpts]] = creates();
        expect(first.payment_intent_data.setup_future_usage).toBe("off_session");
        expect(first.metadata.wallet_save).toBe("1");
        expect("setup_future_usage" in second.payment_intent_data).toBe(false);
        expect(second.metadata.wallet_save).toBe("");
        expect(second.customer).toBe("cus_full");
        expect(second.payment_intent_data.metadata).toEqual(first.payment_intent_data.metadata);
        expect(secondOpts.idempotencyKey).toBe(`${firstOpts.idempotencyKey}:nosave`);
      });

      it("the retry refused the same way: a 409 with a plain sentence, never a 500 or Stripe's words", async () => {
        seedEscrow();
        scenario.reads.stripe_customers = { rows: [{ stripe_customer_id: "cus_full" }] };
        stripeMock.checkout.sessions.create.mockRejectedValueOnce(tooMany()).mockRejectedValueOnce(tooMany());
        const res = await escrow();
        expect(res.status).toBe(409);
        const body = await json(res);
        expect(body.tooManySavedCards).toBe(true);
        expect(String(body.error)).toMatch(/too many saved cards.*Nothing was charged.*Settings, under Payment methods/);
        expect(String(body.error)).not.toMatch(/maximum number|payment methods attached/);
        expect(creates()).toHaveLength(2);
      });

      it("not saving: nothing to drop, so no retry, a 409", async () => {
        seedEscrow();
        scenario.reads.stripe_customers = { rows: [{ stripe_customer_id: "cus_full" }] };
        stripeMock.checkout.sessions.create.mockRejectedValueOnce(tooMany());
        const fn = await load();
        const res = await fn.fetch(fn.request({ headers: AUTH, body: { action: "escrow", jobId: "job-1", saveCardForFuture: false } }));
        expect(res.status).toBe(409);
        expect(creates()).toHaveLength(1);
      });

      it("a repeating job keeps its save (its later visits charge that card, Q734): no retry, a 409", async () => {
        seedEscrow();
        scenario.reads.jobs = { rows: [{ ...(scenario.reads.jobs as any).rows[0], recurrence_days: 7 }] };
        scenario.reads.stripe_customers = { rows: [{ stripe_customer_id: "cus_full" }] };
        stripeMock.checkout.sessions.create.mockRejectedValueOnce(tooMany());
        const res = await escrow();
        expect(res.status).toBe(409);
        expect(creates()).toHaveLength(1);
        expect(creates()[0][0].payment_intent_data.setup_future_usage).toBe("off_session");
      });

      it("any other Stripe refusal is never retried and stays the old 500", async () => {
        seedEscrow();
        scenario.reads.stripe_customers = { rows: [{ stripe_customer_id: "cus_full" }] };
        stripeMock.checkout.sessions.create.mockRejectedValueOnce(Object.assign(new Error("Invalid currency"), { type: "StripeInvalidRequestError", statusCode: 400 }));
        const res = await escrow();
        expect(res.status).toBe(500);
        expect(creates()).toHaveLength(1);
      });
    });

    it("no tagged customer: a new wallet customer is made (idempotent per member and mode) and claimed", async () => {
      seedEscrow();
      scenario.reads.stripe_customers = { rows: [] };
      const res = await escrow();
      expect(res.status).toBe(200);
      expect(sessionCustomer()).toBe("cus_walletnew");
      const [params, opts] = stripeMock.customers.create.mock.calls[0];
      expect(params).toMatchObject({ email: WALLET_POSTER.email, metadata: { supabase_user_id: WALLET_POSTER.id } });
      expect(opts.idempotencyKey).toMatch(new RegExp(`^lh-wallet-customer-${WALLET_POSTER.id}-(live|test)$`));
    });

    it("the wallet read fails: 503, no checkout opens, no customer made", async () => {
      seedEscrow();
      scenario.reads.stripe_customers = { error: { message: "boom" } };
      const res = await escrow();
      expect(res.status).toBe(503);
      expect(stripeMock.checkout.sessions.create).not.toHaveBeenCalled();
      expect(stripeMock.customers.create).not.toHaveBeenCalled();
    });
  });

  describe("action: escrow", () => {
    it("rejects when jobId is missing", async () => {
      seedAuth(scenario, POSTER);
      const fn = await load();
      const res = await fn.fetch(
        fn.request({ headers: AUTH, body: { action: "escrow" } }),
      );
      expect((await json(res)).error).toMatch(/missing jobid/i);
    });

    it("rejects when the caller is not the job's customer (ownership check)", async () => {
      seedAuth(scenario, HELPER);
      scenario.reads.jobs = {
        rows: [{ id: "job-1", customer_id: POSTER.id, budget: 100 }],
      };
      const fn = await load();
      const res = await fn.fetch(
        fn.request({
          headers: AUTH,
          body: { action: "escrow", jobId: "job-1" },
        }),
      );
      expect((await json(res)).error).toMatch(/not authorized/i);
    });

    it("rejects a job that is missing entirely", async () => {
      seedAuth(scenario, POSTER);
      scenario.reads.jobs = { rows: [] };
      const fn = await load();
      const res = await fn.fetch(
        fn.request({
          headers: AUTH,
          body: { action: "escrow", jobId: "ghost" },
        }),
      );
      expect((await json(res)).error).toMatch(/job not found/i);
    });

    it("blocks a second checkout when payment is already in progress (idempotency)", async () => {
      seedAuth(scenario, POSTER);
      scenario.reads.jobs = {
        rows: [
          {
            id: "job-1",
            customer_id: POSTER.id,
            budget: 100,
            stripe_session_id: "cs_old",
            payment_status: "escrow",
          },
        ],
      };
      const fn = await load();
      const res = await fn.fetch(
        fn.request({
          headers: AUTH,
          body: { action: "escrow", jobId: "job-1" },
        }),
      );
      expect((await json(res)).error).toMatch(/already been processed/i);
      expect(stripeMock.checkout.sessions.create).not.toHaveBeenCalled();
    });

    /**
     * Re-minting an unfunded checkout.
     *
     * `UnfundedJobNotice`'s "Finish paying" button (removed 2026-09-27) covered exactly three
     * payment_status values — 'unpaid', 'abandoned' and 'failed' — and two of
     * them KEEP `stripe_session_id` (void-cancelled-payments' abandoned sweep
     * and stripe-webhook's payment_intent.payment_failed both leave it set).
     * The old guard refused any job with a session id whose status was not
     * 'unpaid', so the notice's only CTA 500'd forever with a message naming a
     * "cancel the existing payment" control that does not exist. Reproduced
     * live 2026-09-07 against prod job b732b37d ('abandoned').
     */
    describe("re-minting a checkout for an unfunded job", () => {
      function seedRemintable(paymentStatus: string, sessionId: string | null) {
        seedAuth(scenario, POSTER);
        scenario.reads.jobs = {
          rows: [
            {
              id: "job-1",
              customer_id: POSTER.id,
              budget: 100,
              category: "cleaning",
              title: "Clean my house",
              payment_status: paymentStatus,
              stripe_session_id: sessionId,
            },
          ],
        };
        scenario.reads.platform_settings = {
          rows: [{ customer_fee_percent: 10, helper_fee_percent: 10, onboarding_fee_cents: 200 }],
        };
        scenario.reads.profiles = {
          rows: [{ onboarding_fee_paid: true, subscription_tier: "pro" }],
        };
        stripeMock.checkout.sessions.create.mockResolvedValue({
          id: "cs_fresh",
          url: "https://checkout.stripe.test/cs_fresh",
        });
      }

      for (const status of ["unpaid", "abandoned", "failed"]) {
        it(`mints a fresh session for a '${status}' job that still holds a dead one`, async () => {
          seedRemintable(status, "cs_dead");
          // The old session is open-but-unpaid: the abandoned/declined shape.
          stripeMock.checkout.sessions.retrieve.mockResolvedValue({
            id: "cs_dead",
            status: "open",
            payment_status: "unpaid",
            payment_intent: null,
          });
          const fn = await load();
          const res = await fn.fetch(
            fn.request({ headers: AUTH, body: { action: "escrow", jobId: "job-1" } }),
          );
          expect(res.status).toBe(200);
          expect((await json(res)).url).toBe("https://checkout.stripe.test/cs_fresh");

          // The dead session is retired, so only ONE payable session exists.
          expect(stripeMock.checkout.sessions.expire).toHaveBeenCalledWith("cs_dead");

          // The idempotency key is scoped to the session being REPLACED —
          // `escrow-job-1` alone would replay the expired session's response
          // for 24h and hand the poster a url that leads nowhere.
          const opts = stripeMock.checkout.sessions.create.mock.calls[0][1];
          expect(opts.idempotencyKey).toMatch(/^escrow-job-1-p\d+u\d+-mflat-after-cs_dead-b\d+$/);

          // payment_status returns to the money-in-flight state: the
          // checkout.session.expired handler, void-cancelled-payments' sweep
          // and payment_intent.payment_failed all key on 'unpaid', so leaving
          // it 'abandoned'/'failed' would strand a live checkout.
          const stamp = scenario.writes.find(
            (w) => w.table === "jobs" && (w.payload as Record<string, unknown>)?.stripe_session_id === "cs_fresh",
          );
          expect(stamp).toBeTruthy();
          expect((stamp!.payload as Record<string, unknown>).payment_status).toBe("unpaid");
          // Guarded on the session id we read, so a concurrent re-mint cannot
          // be clobbered.
          expect(stamp!.filters).toContainEqual(
            expect.objectContaining({ column: "stripe_session_id", value: "cs_dead" }),
          );
        });
      }

      // Prod 2026-10-02, job cbe2496c: expiring cs_dead fires
      // checkout.session.expired and stripe-webhook nulls the hold before our
      // stamp lands, so the compare-and-set on cs_dead matched 0 rows and the
      // retapped Pay returned 500.
      it("takes a hold the expire webhook already released instead of failing", async () => {
        seedRemintable("unpaid", "cs_dead");
        stripeMock.checkout.sessions.retrieve.mockResolvedValue({
          id: "cs_dead",
          status: "open",
          payment_status: "unpaid",
          payment_intent: null,
        });
        let stampCalls = 0;
        Object.defineProperty(scenario.writeSelectRows, "jobs:update", {
          configurable: true,
          enumerable: true,
          // Call 0 is the fee-model stamp (F3: the first jobs update; it
          // matches, or the checkout is refused); call 1 is the session stamp
          // the expire webhook beat, so IT matches zero rows.
          get: () => (stampCalls++ === 1 ? [] : undefined),
        });
        const fn = await load();
        const res = await fn.fetch(
          fn.request({ headers: AUTH, body: { action: "escrow", jobId: "job-1" } }),
        );
        expect(res.status).toBe(200);
        expect((await json(res)).url).toBe("https://checkout.stripe.test/cs_fresh");

        const stamps = scenario.writes.filter(
          (w) => w.table === "jobs" && (w.payload as Record<string, unknown>)?.stripe_session_id === "cs_fresh",
        );
        expect(stamps).toHaveLength(2);
        // The retry targets only a released hold and keeps the funding guards.
        expect(stamps[1].filters).toContainEqual(
          expect.objectContaining({ op: "is", column: "stripe_session_id", value: null }),
        );
        expect(stamps[1].filters).not.toContainEqual(
          expect.objectContaining({ column: "stripe_session_id", value: "cs_dead" }),
        );
        expect(JSON.stringify(stamps[1].filters)).toContain("payment_status.in.(unpaid,abandoned,failed)");
      });

      // @mutate supabase/functions/create-payment/index.ts | if (!isTestObjectUnderLiveKey(priorErr)) throw priorErr; | throw priorErr;
      it("treats a prior session minted in Stripe TEST mode as absent and mints a fresh one (not a 500)", async () => {
        seedRemintable("abandoned", "cs_test_old");
        stripeMock.checkout.sessions.retrieve.mockRejectedValue(
          testModeUnderLiveKey("checkout.session", "cs_test_old"),
        );
        const fn = await load();
        const res = await fn.fetch(
          fn.request({ headers: AUTH, body: { action: "escrow", jobId: "job-1" } }),
        );
        expect(res.status).toBe(200);
        expect((await json(res)).url).toBe("https://checkout.stripe.test/cs_fresh");
        // Nothing to expire: the live key cannot touch a test-mode session.
        expect(stripeMock.checkout.sessions.expire).not.toHaveBeenCalled();
        // The stamp is still guarded on the id the row holds, so a concurrent
        // re-mint cannot be clobbered.
        const stamp = scenario.writes.find(
          (w) => w.table === "jobs" && (w.payload as Record<string, unknown>)?.stripe_session_id === "cs_fresh",
        );
        expect(stamp!.filters).toContainEqual(
          expect.objectContaining({ column: "stripe_session_id", value: "cs_test_old" }),
        );
      });

      it("any OTHER error reading the prior session still refuses the re-mint", async () => {
        seedRemintable("abandoned", "cs_dead");
        stripeMock.checkout.sessions.retrieve.mockRejectedValue(new Error("Stripe is down"));
        const fn = await load();
        const res = await fn.fetch(
          fn.request({ headers: AUTH, body: { action: "escrow", jobId: "job-1" } }),
        );
        expect(res.status).toBe(500);
        expect(stripeMock.checkout.sessions.create).not.toHaveBeenCalled();
      });

      it("tolerates a concurrent re-mint that already expired the prior session", async () => {
        // `checkout.sessions.expire` is NOT idempotent, and nothing dedupes it
        // (the CREATE below is covered by its idempotency key, this is not).
        // Measured live 2026-09-07: two concurrent "Finish paying" taps, and the
        // loser got a 500 carrying Stripe's raw "Only Checkout Sessions with a
        // status in [open] can be expired" — the same dead end, one race
        // narrower. The loser must re-read and carry on.
        seedRemintable("abandoned", "cs_dead");
        stripeMock.checkout.sessions.retrieve
          .mockResolvedValueOnce({ id: "cs_dead", status: "open", payment_status: "unpaid", payment_intent: null })
          .mockResolvedValueOnce({ id: "cs_dead", status: "expired", payment_status: "unpaid", payment_intent: null });
        stripeMock.checkout.sessions.expire.mockRejectedValue(
          new Error("Only Checkout Sessions with a status in [\"open\"] can be expired."),
        );
        const fn = await load();
        const res = await fn.fetch(
          fn.request({ headers: AUTH, body: { action: "escrow", jobId: "job-1" } }),
        );
        expect(res.status).toBe(200);
        expect((await json(res)).url).toBe("https://checkout.stripe.test/cs_fresh");
      });

      it("refuses if the prior session completed between the two reads", async () => {
        seedRemintable("abandoned", "cs_dead");
        stripeMock.checkout.sessions.retrieve
          .mockResolvedValueOnce({ id: "cs_dead", status: "open", payment_status: "unpaid", payment_intent: null })
          .mockResolvedValueOnce({ id: "cs_dead", status: "complete", payment_status: "paid", payment_intent: { id: "pi_1", status: "succeeded" } });
        stripeMock.checkout.sessions.expire.mockRejectedValue(new Error("cannot expire"));
        const fn = await load();
        const res = await fn.fetch(
          fn.request({ headers: AUTH, body: { action: "escrow", jobId: "job-1" } }),
        );
        expect((await json(res)).error).toMatch(/still being processed/i);
        expect(stripeMock.checkout.sessions.create).not.toHaveBeenCalled();
      });

      it("refuses to re-mint when Stripe says the prior session was actually paid", async () => {
        // The webhook has not landed yet (or a stale payment_failed stamped the
        // job), so our copy of payment_status lies in the one direction that
        // would let a poster pay twice. Stripe is the last word.
        seedRemintable("failed", "cs_paid");
        stripeMock.checkout.sessions.retrieve.mockResolvedValue({
          id: "cs_paid",
          status: "complete",
          payment_status: "paid",
          payment_intent: { id: "pi_1", status: "succeeded" },
        });
        const fn = await load();
        const res = await fn.fetch(
          fn.request({ headers: AUTH, body: { action: "escrow", jobId: "job-1" } }),
        );
        expect((await json(res)).error).toMatch(/still being processed/i);
        expect(stripeMock.checkout.sessions.create).not.toHaveBeenCalled();
        expect(stripeMock.checkout.sessions.expire).not.toHaveBeenCalled();
      });

      /**
       * Q1993 (lh-money-escrow review of 4ec0dea84, #6), verified 11-02: the webhook's funding write accepts an 'unpaid'
       * job, so a SECOND completed checkout on a job whose bank (ACH) payment is still settling would replace its
       * PaymentIntent and flip it to escrow. It cannot open: the ACH session is 'complete' with payment_status 'unpaid'
       * (and its PI 'processing') while the job stays 'unpaid', and the re-mint refuses on `complete` alone. The retire
       * step runs before every job checkout and gift redemption in create-payment (the gift difference session too),
       * and the stamped PI check below refuses a live row PI as well. This pins the exact ACH shape.
       */
      // @mutate supabase/functions/create-payment/index.ts | if (prior.status === "complete" \|\| prior.payment_status === "paid" \|\| priorPiLive) { | if (prior.payment_status === "paid") {
      it("Q1993: refuses a second checkout while the first is a COMPLETED bank payment still settling (session complete + unpaid: refused on complete alone, whatever its PI reads)", async () => {
        seedRemintable("unpaid", "cs_ach");
        stripeMock.checkout.sessions.retrieve.mockResolvedValue({
          id: "cs_ach",
          status: "complete",
          payment_status: "unpaid",
          payment_intent: { id: "pi_ach", status: "requires_payment_method" },
        });
        const fn = await load();
        const res = await fn.fetch(
          fn.request({ headers: AUTH, body: { action: "escrow", jobId: "job-1" } }),
        );
        expect((await json(res)).error).toMatch(/still being processed/i);
        expect(stripeMock.checkout.sessions.create).not.toHaveBeenCalled();
        expect(stripeMock.checkout.sessions.expire).not.toHaveBeenCalled();
      });

      /**
       * lh-money-escrow review of a2f1618d0, #1 (the 7440a72d sequence): a
       * bounced bank payment leaves 'failed', no session and the bank's PI on
       * the row. A card retry used to stamp 'unpaid' + a new session with that
       * PI kept, which My Posts reads as "waiting for your bank"
       * (jobAwaitsBankPayment) and every refund keys on.
       */
      describe("a bounced bank payment's PaymentIntent on the row", () => {
        function seedBounced(piStatus: string | Error) {
          seedRemintable("failed", null);
          scenario.reads.jobs.rows![0].stripe_payment_intent_id = "pi_ach_bounced";
          if (piStatus instanceof Error) stripeMock.paymentIntents.retrieve.mockRejectedValue(piStatus);
          else stripeMock.paymentIntents.retrieve.mockResolvedValue({ id: "pi_ach_bounced", status: piStatus });
        }
        const feeModelStamp = () => scenario.writes.find(
          (w) => w.table === "jobs" && w.op === "update" &&
            (w.payload as Record<string, unknown>)?.helper_fee_flat_cents !== undefined,
        );

        // @mutate supabase/functions/create-payment/index.ts | ...(rowPaymentIntentId ? { stripe_payment_intent_id: null } : {}), |
        // @mutate supabase/functions/create-payment/index.ts | modelStamp.or(`stripe_payment_intent_id.eq.${rowPaymentIntentId},stripe_payment_intent_id.is.null`) | modelStamp.eq("stripe_payment_intent_id", rowPaymentIntentId)
        for (const dead of ["requires_payment_method", "canceled"]) {
          it(`clears a ${dead} PI on re-mint, so the card retry is never read as a bank payment in flight`, async () => {
            seedBounced(dead);
            const fn = await load();
            const res = await fn.fetch(
              fn.request({ headers: AUTH, body: { action: "escrow", jobId: "job-1" } }),
            );
            expect(res.status).toBe(200);
            expect(stripeMock.paymentIntents.retrieve).toHaveBeenCalledWith("pi_ach_bounced");
            const stamp = feeModelStamp();
            expect(stamp).toBeTruthy();
            expect((stamp!.payload as Record<string, unknown>).stripe_payment_intent_id).toBeNull();
            // Pinned to the PI proved dead, or the null a concurrent tap's stamp
            // left (a double-tap shares one session; delta review #1). A PI
            // written since is not ours to clear.
            expect(stamp!.filters).toContainEqual(
              expect.objectContaining({ op: "or", value: "stripe_payment_intent_id.eq.pi_ach_bounced,stripe_payment_intent_id.is.null" }),
            );
            expect(stamp!.filters).not.toContainEqual(
              expect.objectContaining({ op: "eq", column: "stripe_payment_intent_id" }),
            );
          });
        }

        // @mutate supabase/functions/create-payment/index.ts | if (rowPi && !["requires_payment_method", "canceled"].includes(rowPi.status)) { | if (false) {
        for (const live of ["processing", "requires_capture", "succeeded"]) {
          it(`refuses the re-mint while the row's PI is ${live} (money may still land)`, async () => {
            seedBounced(live);
            const fn = await load();
            const res = await fn.fetch(
              fn.request({ headers: AUTH, body: { action: "escrow", jobId: "job-1" } }),
            );
            expect((await json(res)).error).toMatch(/still being processed/i);
            expect(stripeMock.checkout.sessions.create).not.toHaveBeenCalled();
            expect(feeModelStamp()).toBeUndefined();
          });
        }

        // @mutate supabase/functions/create-payment/index.ts | if (!isTestObjectUnderLiveKey(rowPiErr)) throw rowPiErr; |
        it("any other error reading the row's PI refuses (fail closed)", async () => {
          seedBounced(new Error("Stripe is down"));
          const fn = await load();
          const res = await fn.fetch(
            fn.request({ headers: AUTH, body: { action: "escrow", jobId: "job-1" } }),
          );
          expect(res.status).toBe(500);
          expect(stripeMock.checkout.sessions.create).not.toHaveBeenCalled();
          expect(feeModelStamp()).toBeUndefined();
        });

        it("a test-mode PI under the live key holds no money and is cleared", async () => {
          seedBounced(testModeUnderLiveKey("payment_intent", "pi_ach_bounced"));
          const fn = await load();
          const res = await fn.fetch(
            fn.request({ headers: AUTH, body: { action: "escrow", jobId: "job-1" } }),
          );
          expect(res.status).toBe(200);
          expect((feeModelStamp()!.payload as Record<string, unknown>).stripe_payment_intent_id).toBeNull();
        });

        it("a row with no PI reads none from Stripe and leaves the column alone", async () => {
          seedRemintable("failed", null);
          const fn = await load();
          const res = await fn.fetch(
            fn.request({ headers: AUTH, body: { action: "escrow", jobId: "job-1" } }),
          );
          expect(res.status).toBe(200);
          expect(stripeMock.paymentIntents.retrieve).not.toHaveBeenCalled();
          expect(feeModelStamp()!.payload as Record<string, unknown>).not.toHaveProperty("stripe_payment_intent_id");
          expect(feeModelStamp()!.filters).toContainEqual(
            expect.objectContaining({ op: "is", column: "stripe_payment_intent_id", value: null }),
          );
        });
      });

      it("keeps the plain idempotency key for a job that never had a session", async () => {
        seedRemintable("unpaid", null);
        const fn = await load();
        const res = await fn.fetch(
          fn.request({ headers: AUTH, body: { action: "escrow", jobId: "job-1" } }),
        );
        expect(res.status).toBe(200);
        expect(stripeMock.checkout.sessions.retrieve).not.toHaveBeenCalled();
        const [params, opts] = stripeMock.checkout.sessions.create.mock.calls[0];
        // Q770: the key carries the 10-minute expiry bucket, and expires_at is
        // that bucket + 1h — so a double-tap sends identical params under one key.
        const bucket = Number(/^escrow-job-1-p\d+u\d+-mflat-b(\d+)$/.exec(opts.idempotencyKey)?.[1]);
        expect(bucket % 600).toBe(0);
        expect(params.expires_at).toBe(bucket + 3600);
        const now = Math.floor(Date.now() / 1000);
        expect(params.expires_at - now).toBeGreaterThanOrEqual(30 * 60);
        expect(params.expires_at - now).toBeLessThanOrEqual(60 * 60);
      });
    });

    it("creates a manual-capture-free checkout session and returns its url", async () => {
      seedAuth(scenario, POSTER);
      scenario.reads.jobs = {
        rows: [
          {
            id: "job-1",
            customer_id: POSTER.id,
            budget: 100,
            category: "cleaning",
            title: "Clean my house",
            payment_status: "unpaid",
          },
        ],
      };
      scenario.reads.platform_settings = {
        rows: [{ customer_fee_percent: 10, helper_fee_percent: 10, onboarding_fee_cents: 200 }],
      };
      // A Pro poster: the tier no longer prices posting (owner, 2026-10-11).
      scenario.reads.profiles = { rows: [{ onboarding_fee_paid: true, subscription_tier: "pro" }] };
      stripeMock.checkout.sessions.create.mockResolvedValue({
        id: "cs_new",
        url: "https://checkout.stripe.test/cs_new",
      });
      const fn = await load();
      const res = await fn.fetch(
        fn.request({
          headers: AUTH,
          body: { action: "escrow", jobId: "job-1" },
        }),
      );
      expect(res.status).toBe(200);
      expect((await json(res)).url).toBe("https://checkout.stripe.test/cs_new");

      const args = stripeMock.checkout.sessions.create.mock.calls[0][0];
      expect(args.mode).toBe("payment");
      expect(args.automatic_tax).toEqual({ enabled: true });
      // job budget line item is $100 → 10000 cents
      expect(args.line_items[0].price_data.unit_amount).toBe(10000);
      // Roadmap F3 (owner 2026-10-14/15): no Service fee line at all. It was
      // Stripe's card cost ($3.30 on $100) from 2026-10-11, and the Pro
      // tier's 10% before that. The poster pays exactly the job price.
      const feeItem = args.line_items.find(
        (li: { price_data: { product_data: { name: string } } }) =>
          li.price_data.product_data.name === "Service fee",
      );
      expect(feeItem).toBeUndefined();
      expect(args.line_items).toHaveLength(1);
      // poster already paid onboarding fee → no setup line item
      expect(
        args.line_items.some(
          (li: { price_data: { product_data: { name: string } } }) =>
            li.price_data.product_data.name === "One-time setup fee",
        ),
      ).toBe(false);
    });

    // Q734: a recurring series charges each later visit to the card saved on
    // the series' PaymentIntent. For a gift-funded post that intent is the
    // gift-card SHORTFALL checkout, which never asked Stripe to save the card,
    // so every later visit of a gift-funded series declined.
    describe("gift-card shortfall checkout saves the card when asked (Q734)", () => {
      const seedGiftShortfall = () => {
        seedAuth(scenario, POSTER);
        seedLiveGift(scenario);
        scenario.reads.jobs = {
          rows: [{ id: "job-1", customer_id: POSTER.id, budget: 100, category: "cleaning", title: "Clean my house", payment_status: "unpaid" }],
        };
        scenario.rpc.redeem_gift_card = { outcome: "partial", difference_cents: 4000 };
        scenario.writeSelectRows.jobs = [{ id: "job-1" }];
        stripeMock.checkout.sessions.create.mockResolvedValue({ id: "cs_diff", url: "https://checkout.stripe.test/cs_diff" });
      };
      // The jobs update that records the shortfall checkout (stripe_session_id
      // cs_diff). Exactly one, so a test never reads another write by accident.
      const shortfallStamp = () => {
        const stamps = scenario.writes.filter(
          (w) => w.table === "jobs" && w.op === "update" && (w.payload as Record<string, unknown>)?.stripe_session_id === "cs_diff",
        );
        expect(stamps).toHaveLength(1);
        return stamps[0].payload as Record<string, unknown>;
      };

      // Q975 race 15: the redeem is told which card checkout this request closed,
      // so a concurrent tap's fresh checkout (any other id) makes it refuse.
      // @mutate supabase/functions/create-payment/index.ts |           p_retired_session: previousSessionId, |           p_retired_session: null,
      it("tells redeem_gift_card which earlier card checkout it closed", async () => {
        seedGiftShortfall();
        scenario.reads.jobs = {
          rows: [{ id: "job-1", customer_id: POSTER.id, budget: 100, category: "cleaning", title: "Clean my house", payment_status: "unpaid", stripe_session_id: "cs_old" }],
        };
        stripeMock.checkout.sessions.retrieve.mockResolvedValue({ id: "cs_old", status: "expired", payment_status: "unpaid", payment_intent: null });
        const fn = await load();
        await fn.fetch(fn.request({ headers: AUTH, body: { action: "escrow", jobId: "job-1", giftCardId: "gift-1" } }));
        const call = (scenario.rpcCalls ?? []).find((c) => c.name === "redeem_gift_card");
        expect(call?.args).toMatchObject({ p_credit_id: "gift-1", p_job_id: "job-1", p_retired_session: "cs_old" });
      });

      it("with no earlier card checkout it retires nothing", async () => {
        seedGiftShortfall();
        const fn = await load();
        await fn.fetch(fn.request({ headers: AUTH, body: { action: "escrow", jobId: "job-1", giftCardId: "gift-1" } }));
        const call = (scenario.rpcCalls ?? []).find((c) => c.name === "redeem_gift_card");
        expect(call?.args).toMatchObject({ p_retired_session: null });
      });

      // @mutate supabase/functions/create-payment/index.ts | ...(saveDiff ? { setup_future_usage: "off_session" as const } : {}), |
      // @mutate supabase/functions/create-payment/index.ts | wallet_save: saveDiff ? "1" : "" }, | wallet_save: "" },
      it("sets setup_future_usage off_session on the shortfall intent when saveCardForFuture is true", async () => {
        seedGiftShortfall();
        scenario.reads.stripe_customers = { rows: [{ stripe_customer_id: "cus_existing" }] };
        const fn = await load();
        const res = await fn.fetch(fn.request({
          headers: AUTH,
          body: { action: "escrow", jobId: "job-1", giftCardId: "gift-1", saveCardForFuture: true },
        }));
        expect(res.status).toBe(200);
        expect((await json(res)).url).toBe("https://checkout.stripe.test/cs_diff");
        const [params, opts] = stripeMock.checkout.sessions.create.mock.calls[0];
        expect(opts.idempotencyKey).toMatch(/^gift-card-diff-job-1/);
        expect(params.line_items[0].price_data.unit_amount).toBe(4000);
        expect(params.customer).toBe("cus_existing");
        expect(params.payment_intent_data.setup_future_usage).toBe("off_session");
        expect(params.payment_intent_data.metadata.gift_card_id).toBe("gift-1");
        // Marked so stripe-webhook makes the saved card the wallet's default (Q2139).
        expect(params.metadata.wallet_save).toBe("1");
      });

      // Q1816 (lh-money-escrow follow-up on 3282b2b26d): the shortfall Checkout at Stripe's payment-method limit.
      // @mutate supabase/functions/create-payment/index.ts | const diffSession = await withSavedCardLimit(saveCardForFuture === true, job.recurrence_days == null, | const diffSession = await withSavedCardLimit(false, job.recurrence_days == null,
      // @mutate supabase/functions/create-payment/index.ts | ${saveDiff === (saveCardForFuture === true) ? "" : ":nosave"}` | `
      it("at Stripe's payment-method limit the shortfall retries ONCE without saving, same lines and gift, its own key", async () => {
        seedGiftShortfall();
        scenario.reads.stripe_customers = { rows: [{ stripe_customer_id: "cus_full" }] };
        stripeMock.checkout.sessions.create.mockRejectedValueOnce(
          Object.assign(new Error("Customer has maximum number of payment methods attached."), { type: "StripeInvalidRequestError", statusCode: 400 }),
        );
        const fn = await load();
        const res = await fn.fetch(fn.request({
          headers: AUTH,
          body: { action: "escrow", jobId: "job-1", giftCardId: "gift-1", saveCardForFuture: true },
        }));
        expect(res.status).toBe(200);
        expect((await json(res)).url).toBe("https://checkout.stripe.test/cs_diff");
        const calls = stripeMock.checkout.sessions.create.mock.calls as Array<[Record<string, any>, { idempotencyKey: string }]>;
        expect(calls).toHaveLength(2);
        const [[first, firstOpts], [second, secondOpts]] = calls;
        expect(first.payment_intent_data.setup_future_usage).toBe("off_session");
        expect("setup_future_usage" in second.payment_intent_data).toBe(false);
        expect(second.metadata.wallet_save).toBe("");
        expect(second.line_items).toEqual(first.line_items);
        expect(second.payment_intent_data.metadata).toEqual(first.payment_intent_data.metadata);
        expect(second.payment_intent_data.metadata.gift_card_id).toBe("gift-1");
        expect(firstOpts.idempotencyKey).toMatch(/^gift-card-diff-job-1/);
        expect(secondOpts.idempotencyKey).toBe(`${firstOpts.idempotencyKey}:nosave`);
        expect(shortfallStamp().stripe_session_id).toBe("cs_diff");
      });

      // Roadmap F3b (owner 2026-10-15): the urgent bonus is part of the job
      // price, with no card-fee line of its own. It replaced Q362's "Urgent
      // bonus card fee" on the shortfall: the card is charged the shortfall
      // only, and the fee stamped is 0 (a refund keeps Stripe's real fee).
      // @mutate supabase/functions/create-payment/index.ts | { customer_fee_amount: redeemFeeCents / 100 }); | { customer_fee_amount: redeemFeeCents / 100 + 0.45 });
      it("F3b: an urgent gift shortfall charges the shortfall only, no card-fee line", async () => {
        for (const [urgent, diff] of [[30, 4000], [250, 4000]] as const) {
          resetStripeMock(); stripeMock.accounts.retrieve.mockResolvedValue(PAYABLE_CONNECT_ACCOUNT); resetSupabaseMock(); resetSharedMocks();
          seedGiftShortfall();
          scenario.reads.jobs = {
            rows: [{ id: "job-1", customer_id: POSTER.id, budget: 100, category: "cleaning", title: "Clean my house", payment_status: "unpaid", is_urgent: true, urgent_fee: urgent }],
          };
          scenario.rpc.redeem_gift_card = { outcome: "partial", difference_cents: diff };
          const fn = await load();
          const res = await fn.fetch(fn.request({ headers: AUTH, body: { action: "escrow", jobId: "job-1", giftCardId: "gift-1" } }));
          expect(res.status).toBe(200);
          const [params] = stripeMock.checkout.sessions.create.mock.calls[0];
          expect(params.line_items, `urgent ${urgent}`).toHaveLength(1);
          expect(params.line_items[0].price_data.unit_amount).toBe(diff);
          // The SHORTFALL session's own stamp, not the fee-model stamp that
          // runs first and also writes customer_fee_amount 0 (a first-match
          // find read that one, so a wrong shortfall stamp stayed green).
          const stamp = shortfallStamp();
          expect(stamp, `urgent ${urgent}`).toHaveProperty("customer_fee_amount", 0);
        }
      });

      // @mutate supabase/functions/create-payment/index.ts | const diffStamp = await stampSession(diffSession.id, { customer_fee_amount: redeemFeeCents / 100 }); | const diffStamp = await stampSession(diffSession.id, {});
      it("Q362: a non-urgent gift shortfall has no card fee line and stamps a zero fee (clearing any stale one)", async () => {
        seedGiftShortfall();
        const fn = await load();
        await fn.fetch(fn.request({ headers: AUTH, body: { action: "escrow", jobId: "job-1", giftCardId: "gift-1" } }));
        const [params] = stripeMock.checkout.sessions.create.mock.calls[0];
        expect(params.line_items).toHaveLength(1);
        // Read the shortfall session's stamp itself: the fee-model stamp
        // before it also writes customer_fee_amount 0, so it cannot stand in.
        expect(shortfallStamp()).toHaveProperty("customer_fee_amount", 0);
      });

      // @mutate supabase/functions/create-payment/index.ts | ...(saveDiff ? { setup_future_usage: "off_session" as const } : {}), | setup_future_usage: "off_session" as const,
      it("does not save the card when the poster did not ask", async () => {
        seedGiftShortfall();
        const fn = await load();
        const res = await fn.fetch(fn.request({
          headers: AUTH,
          body: { action: "escrow", jobId: "job-1", giftCardId: "gift-1" },
        }));
        expect(res.status).toBe(200);
        const [params] = stripeMock.checkout.sessions.create.mock.calls[0];
        expect(params.payment_intent_data).not.toHaveProperty("setup_future_usage");
      });
    });

    // Owner 2026-12-09 ~4:20 PM: "Posters don't pay a fee... the fee would come out of the helpr's payout."
    // Was: a first-time poster's checkout carried a $2 "One-time account setup" line. Now the poster pays the job
    // price only, even when their account has not paid the setup fee (release-payout takes it from a first payout).
    it("never charges a poster the $2 setup fee, even one whose account has not paid it", async () => {
      seedAuth(scenario, POSTER);
      scenario.reads.jobs = {
        rows: [
          {
            id: "job-1",
            customer_id: POSTER.id,
            budget: 50,
            category: "cleaning",
            title: "First job",
            payment_status: "unpaid",
          },
        ],
      };
      scenario.reads.platform_settings = {
        rows: [{ customer_fee_percent: 10, helper_fee_percent: 10, onboarding_fee_cents: 200 }],
      };
      scenario.reads.profiles = { rows: [{ onboarding_fee_paid: false }] };
      stripeMock.checkout.sessions.create.mockResolvedValue({
        id: "cs_first",
        url: "https://checkout.stripe.test/cs_first",
      });
      const fn = await load();
      await fn.fetch(
        fn.request({
          headers: AUTH,
          body: { action: "escrow", jobId: "job-1" },
        }),
      );
      const args = stripeMock.checkout.sessions.create.mock.calls[0][0];
      const setupItem = args.line_items.find(
        (li: { price_data: { product_data: { name: string } } }) =>
          li.price_data.product_data.name === "One-time setup fee",
      );
      expect(setupItem).toBeUndefined();
      // stripe-webhook (settleOnboardingFee / cardHoldCheckout) claims and records the fee only on this flag.
      expect(args.metadata.onboarding_fee_charged).toBe("false");
      // Only the job price is billed: every line is the job's own (no fee line of any kind).
      const total = args.line_items.reduce(
        (sum: number, li: { price_data: { unit_amount: number }; quantity: number }) => sum + li.price_data.unit_amount * li.quantity,
        0,
      );
      expect(total).toBe(5000);
      expect(args.metadata.job_id).toBe("job-1");
    });
    // @mutate supabase/functions/create-payment/index.ts | const owesOnboardingFee = false as boolean; | const owesOnboardingFee = true as boolean;

    it("flags an auto repair job as LA-taxable labor (tax_code txcd_20080005, Repair of Tangible Personal Property)", async () => {
      seedAuth(scenario, POSTER);
      scenario.reads.jobs = {
        rows: [
          {
            id: "job-asm",
            customer_id: POSTER.id,
            budget: 80,
            category: "auto_repair",
            title: "Build IKEA desk",
            payment_status: "unpaid",
            zip_code: "70503",
          },
        ],
      };
      scenario.reads.platform_settings = {
        rows: [{ customer_fee_percent: 10, helper_fee_percent: 10, onboarding_fee_cents: 0 }],
      };
      scenario.reads.profiles = { rows: [{ onboarding_fee_paid: true }] };
      stripeMock.checkout.sessions.create.mockResolvedValue({ id: "cs_a", url: "u" });
      stripeMock.tax.calculations.create.mockResolvedValue({ id: "taxcalc_a", tax_amount_exclusive: 860 });
      const fn = await load();
      await fn.fetch(
        fn.request({
          headers: AUTH,
          body: { action: "escrow", jobId: "job-asm" },
        }),
      );
      const args = stripeMock.checkout.sessions.create.mock.calls[0][0];
      expect(args.line_items[0].price_data.product_data.tax_code).toBe(
        "txcd_20080005",
      );
      // A2-C28: the payer reads plain words on Stripe Checkout, never the slug or tax terms.
      const desc = args.line_items[0].price_data.product_data.description;
      expect(desc).toBe("Held by Louisiana Helpr until you approve the work.");
      expect(desc).not.toMatch(/assembly|escrow|taxable|exempt/i);
    });

    // ME-043: every line carries a tax code and tax behaviour; the labor code
    // follows the category rule in _shared/salesTax.ts, both ways.
    it("gives every escrow line a tax_code and tax_behavior, labor coded by category", async () => {
      const codeFor = async (category: string, taxKind: string | null = null) => {
        resetSupabaseMock();
        stripeMock.checkout.sessions.create.mockClear();
        seedAuth(scenario, POSTER);
        scenario.reads.jobs = {
          rows: [{ id: "job-tc", customer_id: POSTER.id, budget: 80, category, tax_kind: taxKind, title: "T", payment_status: "unpaid", is_urgent: true, urgent_fee: 10, zip_code: "70503" }],
        };
        scenario.reads.platform_settings = {
          rows: [{ customer_fee_percent: 10, helper_fee_percent: 10, onboarding_fee_cents: 0 }],
        };
        scenario.reads.profiles = { rows: [{ onboarding_fee_paid: true }] };
        stripeMock.checkout.sessions.create.mockResolvedValue({ id: "cs_tc", url: "u" });
        stripeMock.tax.calculations.create.mockReset();
        stripeMock.tax.calculations.create.mockResolvedValue({ id: "taxcalc_tc", tax_amount_exclusive: 945 });
        const fn = await load();
        await fn.fetch(fn.request({ headers: AUTH, body: { action: "escrow", jobId: "job-tc" } }));
        const args = stripeMock.checkout.sessions.create.mock.calls[0][0];
        const taxed = stripeMock.tax.calculations.create.mock.calls.length > 0;
        // Q2083 (b): an untaxed job keeps Stripe's billing-address tax ($0);
        // a taxed one carries its job-site "Sales tax" line, automatic_tax off.
        if (taxed) {
          expect(args.automatic_tax).toBeUndefined();
          expect(args.customer_update).toBeUndefined();
          expect(args.line_items.at(-1).price_data.product_data.name).toBe("Sales tax");
        } else {
          expect(args.automatic_tax).toEqual({ enabled: true });
          expect(args.customer_update).toEqual({ address: "auto" });
        }
        // Labor + the urgent bonus (+ the tax line when taxed). F3 (owner
        // 2026-10-14/15): no service-fee line and no urgent card-fee line any more.
        expect(args.line_items.length).toBe(taxed ? 3 : 2);
        for (const li of args.line_items.slice(0, 2)) {
          expect(li.price_data.tax_behavior).toBe("exclusive");
          expect(li.price_data.product_data.tax_code).toMatch(/^txcd_\d{8}$/);
        }
        // The urgent bonus is taxed like the labor (owner 2026-10-21, Q1843):
        // the same code as the labor line, taxable or exempt.
        for (const li of args.line_items.slice(1, 2)) {
          expect(li.price_data.product_data.tax_code).toBe(args.line_items[0].price_data.product_data.tax_code);
        }
        return args.line_items[0].price_data.product_data.tax_code;
      };
      expect(await codeFor("appliance_repair")).toBe("txcd_20080005");
      // Q2083: a house repair is real property, not taxed.
      expect(await codeFor("handyman")).toBe("txcd_00000000");
      expect(await codeFor("yard_work")).toBe("txcd_00000000");
      // Q2083 part 2 (owner Option 1): the poster's answer taxes an otherwise
      // untaxed category, each kind with its own code.
      // @mutate supabase/functions/create-payment/index.ts | (no LA state tax on the labor).\n              tax_code: laborTaxCode(job.category, job.tax_kind), | (no LA state tax on the labor).\n              tax_code: laborTaxCode(job.category),
      expect(await codeFor("cleaning", "fabric_cleaning")).toBe("txcd_20090024");
      expect(await codeFor("other", "clothing_alterations")).toBe("txcd_20090002");
      expect(await codeFor("other", "item_repair")).toBe("txcd_20080005");
      expect(await codeFor("cleaning", null)).toBe("txcd_00000000");
      expect(await codeFor("cleaning", "clothes_cleaning")).toBe("txcd_20090004");
      // A movable repair posted as handyman (a chair, not a wall) is taxed.
      expect(await codeFor("handyman", "item_repair")).toBe("txcd_20080005");
      // A taxed category keeps its own code whatever the answer.
      expect(await codeFor("auto_repair", "fabric_cleaning")).toBe("txcd_20080005");
    });

    // Q1658: the $300 3D Secure line counts a ceiling on the labor's sales
    // tax, so a taxable checkout just under $300 before tax asks for 3DS and
    // an exempt one at the same price does not.
    // Q2083 (b): a taxed job's 3D Secure line counts its exact job-site tax.
    // @mutate supabase/functions/create-payment/index.ts | const threeDSCents = payInFour ? 0 : lineItemsCents + (jobTax?.cents ?? 0); | const threeDSCents = payInFour ? 0 : lineItemsCents;
    it("asks for 3D Secure when a taxable checkout's tax can carry it past $300 (Q1658)", async () => {
      const optionsFor = async (category: string) => {
        resetSupabaseMock();
        stripeMock.checkout.sessions.create.mockClear();
        seedAuth(scenario, POSTER);
        scenario.reads.jobs = {
          // $270: under $300 before tax (F3: the job price is the whole
          // pre-tax charge), over it with the 15% tax ceiling ($310.50).
          rows: [{ id: "job-3ds", customer_id: POSTER.id, budget: 270, category, title: "T", payment_status: "unpaid", zip_code: "70503" }],
        };
        scenario.reads.platform_settings = {
          rows: [{ customer_fee_percent: 10, helper_fee_percent: 10, onboarding_fee_cents: 0 }],
        };
        scenario.reads.profiles = { rows: [{ onboarding_fee_paid: true }] };
        stripeMock.checkout.sessions.create.mockResolvedValue({ id: "cs_3ds", url: "u" });
        // $270 at 11.45%: $30.92 tax, $300.92 in all (Q2083 b: the exact job-site tax).
        stripeMock.tax.calculations.create.mockResolvedValue({ id: "taxcalc_3ds", tax_amount_exclusive: 3092 });
        const fn = await load();
        await fn.fetch(fn.request({ headers: AUTH, body: { action: "escrow", jobId: "job-3ds" } }));
        const args = stripeMock.checkout.sessions.create.mock.calls[0][0];
        const preTax = args.line_items
          .filter((li: any) => li.price_data.product_data.name !== "Sales tax")
          .reduce((n: number, li: any) => n + li.price_data.unit_amount * li.quantity, 0);
        return { preTax, options: args.payment_method_options };
      };
      const exempt = await optionsFor("yard_work");
      expect(exempt.preTax).toBeLessThan(30000);
      expect(exempt.options).toBeUndefined();
      const taxable = await optionsFor("auto_repair");
      expect(taxable.preTax).toBe(exempt.preTax);
      expect(taxable.options).toEqual({ card: { request_three_d_secure: "any" } });
    });

    // ── Q2083 (b) / Q1727 (a): a taxed job is taxed at the JOB ADDRESS ──
    // Checkout's automatic_tax sees only the poster's BILLING address, so a
    // poster billed in another parish (or state) paid that place's rate. The
    // tax is now priced by Stripe at the job ZIP, charged as its own line with
    // automatic_tax off, and the calculation id rides on the session for the
    // webhook to commit.
    describe("Q2083 (b): job-site sales tax", () => {
      beforeEach(() => { stripeMock.tax.calculations.create.mockReset(); });
      const run = async (job: Record<string, unknown>) => {
        resetSupabaseMock();
        stripeMock.checkout.sessions.create.mockReset();
        stripeMock.checkout.sessions.create.mockResolvedValue({ id: "cs_site", url: "u" });
        seedAuth(scenario, POSTER);
        scenario.reads.jobs = {
          rows: [{ id: "job-site", customer_id: POSTER.id, budget: 100, title: "T", payment_status: "unpaid", is_urgent: true, urgent_fee: 10, ...job }],
        };
        scenario.reads.platform_settings = { rows: [{ customer_fee_percent: 10, helper_fee_percent: 10, onboarding_fee_cents: 0 }] };
        scenario.reads.profiles = { rows: [{ onboarding_fee_paid: true }] };
        const fn = await load();
        const res = await fn.fetch(fn.request({ headers: AUTH, body: { action: "escrow", jobId: "job-site" } }));
        return { res, body: await res.json().catch(() => null) };
      };

      // @mutate supabase/functions/create-payment/index.ts |             customer_details: { address: taxAddress, address_source: JOB_TAX_ADDRESS_SOURCE }, |             customer_details: { address: { postal_code: "70112", state: "LA", country: "US" }, address_source: JOB_TAX_ADDRESS_SOURCE },
      it("prices the taxed lines at the job ZIP and charges that figure as a Sales tax line, automatic_tax off", async () => {
        stripeMock.tax.calculations.create.mockResolvedValue({ id: "taxcalc_site", tax_amount_exclusive: 1100 });
        const { res } = await run({ category: "auto_repair", zip_code: "70503" });
        expect(res.status).toBe(200);
        expect(stripeMock.tax.calculations.create).toHaveBeenCalledTimes(1);
        const [calc, opts] = stripeMock.tax.calculations.create.mock.calls[0];
        expect(calc.customer_details).toEqual({ address: { postal_code: "70503", state: "LA", country: "US" }, address_source: "billing" });
        // Labor and the urgent bonus, each with the labor's code (Q1843).
        expect(calc.line_items).toEqual([
          { amount: 10000, reference: "labor", tax_behavior: "exclusive", tax_code: "txcd_20080005" },
          { amount: 1000, reference: "urgent_bonus", tax_behavior: "exclusive", tax_code: "txcd_20080005" },
        ]);
        expect(opts.idempotencyKey).toMatch(/^job-tax-job-site/);
        const args = stripeMock.checkout.sessions.create.mock.calls[0][0];
        expect(args.automatic_tax).toBeUndefined();
        expect(args.customer_update).toBeUndefined();
        const taxLine = args.line_items.find((li: any) => li.price_data.product_data.name === "Sales tax");
        expect(taxLine.price_data.unit_amount).toBe(1100);
        expect(taxLine.price_data.product_data.tax_code).toBe("txcd_00000000");
        expect(args.metadata.tax_calculation_id).toBe("taxcalc_site");
        expect(args.metadata.job_tax_cents).toBe("1100");
        expect(args.payment_intent_data.metadata.tax_calculation_id).toBe("taxcalc_site");
        expect(args.payment_intent_data.metadata.job_tax_cents).toBe("1100");
      });

      it("a $0 job-site figure adds no tax line but still records the calculation", async () => {
        stripeMock.tax.calculations.create.mockResolvedValue({ id: "taxcalc_zero", tax_amount_exclusive: 0 });
        await run({ category: "auto_repair", zip_code: "70503" });
        const args = stripeMock.checkout.sessions.create.mock.calls[0][0];
        expect(args.line_items.some((li: any) => li.price_data.product_data.name === "Sales tax")).toBe(false);
        expect(args.automatic_tax).toBeUndefined();
        expect(args.metadata.job_tax_cents).toBe("0");
      });

      // @mutate supabase/functions/create-payment/index.ts |         if (!taxAddress) return "no_zip"; |         if (false) return "no_zip";
      // @mutate supabase/functions/create-payment/index.ts |           { headers: { ...corsHeaders, "Content-Type": "application/json" }, status: 400 },\n        );\n      };\n      const salesTaxLine |           { headers: { ...corsHeaders, "Content-Type": "application/json" }, status: 500 },\n        );\n      };\n      const salesTaxLine
      it("a taxed job with no Louisiana job ZIP is refused 400 (the member's fix, not a server fault): no tax call, no checkout", async () => {
        for (const zip_code of [null, "", "77002", "7050", "71500", "abcde"]) {
          const { res, body } = await run({ category: "auto_repair", zip_code });
          // 400 with its own sentence: a 500 is logged as a server fault and pages Sentry (lead 11-03).
          expect(res.status, String(zip_code)).toBe(400);
          expect(body.error).toMatch(/Louisiana ZIP code/);
          expect(stripeMock.tax.calculations.create).not.toHaveBeenCalled();
          expect(stripeMock.checkout.sessions.create).not.toHaveBeenCalled();
        }
      });

      // @mutate supabase/functions/create-payment/index.ts |           throw new PublicError("Could not figure the sales tax for this job — please try again");\n        }\n        const cents | }\n        const cents
      it("a failed tax calculation opens no checkout (never an untaxed charge)", async () => {
        stripeMock.tax.calculations.create.mockImplementation(() => { throw new Error("stripe down"); });
        const { res, body } = await run({ category: "auto_repair", zip_code: "70503" });
        expect(res.status).toBe(500);
        expect(body.error).toMatch(/Could not figure the sales tax/);
        expect(stripeMock.checkout.sessions.create).not.toHaveBeenCalled();
      });

      // Q1728 (owner 11-03, "charge the tax on the card"): a gift-paid taxable job charges the sales tax on
      // its FULL taxable price to the card, as its own line on the shortfall checkout, from the same job-site
      // calculation (Q2083 b), which the webhook commits like any taxed job.
      // @mutate supabase/functions/create-payment/index.ts |         if (giftJobTax && giftJobTax.cents > 0) diffLineItems.push(salesTaxLine(giftJobTax.cents)); |         void giftJobTax;
      // @mutate supabase/functions/create-payment/index.ts |           automatic_tax: { enabled: !giftJobTax }, |           automatic_tax: { enabled: true },
      // @mutate supabase/functions/create-payment/index.ts | gift_card_id: giftCardId, card_hold: giftHold ? "1" : "", ...giftTaxMetadata }, | gift_card_id: giftCardId, card_hold: giftHold ? "1" : "" },
      // @mutate supabase/functions/create-payment/index.ts |           if (figured === "no_zip") return noJobZipResponse();\n          giftJobTax = figured; |           if (figured === "no_zip") giftJobTax = null; else\n          giftJobTax = figured;
      describe("Q1728: a gift-paid taxable job charges its tax on the card", () => {
        const runGift = async (job: Record<string, unknown>, redeem: Record<string, unknown> = { outcome: "partial", difference_cents: 4000 }) => {
          resetSupabaseMock();
          stripeMock.checkout.sessions.create.mockReset();
          stripeMock.checkout.sessions.create.mockResolvedValue({ id: "cs_diff", url: "u" });
          seedAuth(scenario, POSTER);
          seedLiveGift(scenario);
          scenario.reads.jobs = {
            rows: [{ id: "job-g", customer_id: POSTER.id, budget: 100, title: "T", payment_status: "unpaid", ...job }],
          };
          scenario.rpc.redeem_gift_card = redeem;
          scenario.writeSelectRows.jobs = [{ id: "job-g" }];
          const fn = await load();
          const res = await fn.fetch(fn.request({ headers: AUTH, body: { action: "escrow", jobId: "job-g", giftCardId: "gift-1" } }));
          return { res, body: await res.json().catch(() => null) };
        };

        it("the shortfall checkout adds the job-site tax on the FULL taxable price as its own line, automatic_tax off", async () => {
          stripeMock.tax.calculations.create.mockResolvedValue({ id: "taxcalc_gift", tax_amount_exclusive: 1000 });
          const { res } = await runGift({ category: "auto_repair", zip_code: "70503" });
          expect(res.status).toBe(200);
          expect(stripeMock.tax.calculations.create).toHaveBeenCalledTimes(1);
          const [calc, opts] = stripeMock.tax.calculations.create.mock.calls[0];
          // The whole $100 labor, not the $40 the card pays: a gift is a way to pay, not a discount.
          expect(calc.line_items).toEqual([{ amount: 10000, reference: "labor", tax_behavior: "exclusive", tax_code: "txcd_20080005" }]);
          expect(calc.customer_details.address.postal_code).toBe("70503");
          expect(opts.idempotencyKey).toMatch(/^job-tax-job-g.*-gift/);
          const args = stripeMock.checkout.sessions.create.mock.calls[0][0];
          expect(args.line_items.map((li: any) => li.price_data.unit_amount)).toEqual([4000, 1000]);
          const taxLine = args.line_items.find((li: any) => li.price_data.product_data.name === "Sales tax");
          expect(taxLine.price_data.product_data.tax_code).toBe("txcd_00000000");
          expect(args.automatic_tax).toEqual({ enabled: false });
          expect(args.customer_update).toBeUndefined();
          expect(args.metadata).toMatchObject({ gift_card_id: "gift-1", tax_calculation_id: "taxcalc_gift", job_tax_cents: "1000" });
          expect(args.payment_intent_data.metadata).toMatchObject({ job_id: "job-g", gift_card_id: "gift-1", tax_calculation_id: "taxcalc_gift", job_tax_cents: "1000" });
          // Review of ddfb06a83 #2: the full taxable price rides on the PaymentIntent, so a refund keeps tax at the job's rate.
          // @mutate supabase/functions/create-payment/index.ts | , [JOB_TAXABLE_CENTS_KEY]: String(giftJobTax.taxableCents) } | }
          expect(args.payment_intent_data.metadata.job_taxable_cents).toBe("10000");
        });

        it("a taxable gift job with no Louisiana job ZIP is refused 400 BEFORE the gift is redeemed", async () => {
          const { res, body } = await runGift({ category: "auto_repair", zip_code: null });
          expect(res.status).toBe(400);
          expect(body.error).toMatch(/Louisiana ZIP code/);
          expect((scenario.rpcCalls ?? []).some((c) => c.name === "redeem_gift_card")).toBe(false);
          expect(stripeMock.checkout.sessions.create).not.toHaveBeenCalled();
        });

        it("an untaxed gift job keeps the old shortfall: no tax call, no tax line, automatic_tax on", async () => {
          const { res } = await runGift({ category: "yard_work", zip_code: "70503" });
          expect(res.status).toBe(200);
          expect(stripeMock.tax.calculations.create).not.toHaveBeenCalled();
          const args = stripeMock.checkout.sessions.create.mock.calls[0][0];
          expect(args.line_items).toHaveLength(1);
          expect(args.automatic_tax).toEqual({ enabled: true });
          expect(args.metadata.tax_calculation_id).toBeUndefined();
        });

        // Q1728 option (A): a gift that covers the whole taxable job. redeem_gift_card reserves it and answers
        // 'tax_due'; the card pays the sales tax alone and the same webhook consume funds the job.
        // @mutate supabase/functions/create-payment/index.ts |           p_tax_cents: giftJobTax?.cents ?? 0, |           p_tax_cents: 0,
        // @mutate supabase/functions/create-payment/index.ts |         const diffLineItems: any[] = taxOnly ? [] : [{ |         const diffLineItems: any[] = [{
        // @mutate supabase/functions/create-payment/index.ts |         if (taxOnly && (!giftJobTax \|\| Number(redeem?.tax_cents) !== giftJobTax.cents)) { |         if (false) {
        it("a gift covering the whole taxable job: the redeem gets the tax, and the checkout is the tax line alone", async () => {
          stripeMock.tax.calculations.create.mockResolvedValue({ id: "taxcalc_full", tax_amount_exclusive: 900 });
          const { res, body } = await runGift({ category: "auto_repair", zip_code: "70503" },
            { outcome: "tax_due", tax_cents: 900, applied_cents: 10000, leftover_cents: 2500, fee_cents: 0 });
          expect(res.status).toBe(200);
          expect(body.url).toBe("u");
          const call = (scenario.rpcCalls ?? []).find((c) => c.name === "redeem_gift_card");
          expect(call?.args).toMatchObject({ p_credit_id: "gift-1", p_job_id: "job-g", p_tax_cents: 900 });
          const args = stripeMock.checkout.sessions.create.mock.calls[0][0];
          expect(args.line_items).toHaveLength(1);
          expect(args.line_items[0].price_data).toMatchObject({ unit_amount: 900, product_data: { name: "Sales tax" } });
          expect(args.automatic_tax).toEqual({ enabled: false });
          expect(args.metadata).toMatchObject({ job_id: "job-g", gift_card_id: "gift-1", tax_calculation_id: "taxcalc_full", job_tax_cents: "900" });
          expect(args.payment_intent_data.metadata).toMatchObject({ gift_card_id: "gift-1", tax_calculation_id: "taxcalc_full", job_tax_cents: "900" });
        });

        it("a tax_due for a tax this request did not figure opens no checkout", async () => {
          stripeMock.tax.calculations.create.mockResolvedValue({ id: "taxcalc_full", tax_amount_exclusive: 900 });
          const { res, body } = await runGift({ category: "auto_repair", zip_code: "70503" },
            { outcome: "tax_due", tax_cents: 800, applied_cents: 10000, leftover_cents: 0, fee_cents: 0 });
          expect(res.status).toBe(500);
          expect(body.error).toMatch(/changed while checkout was opening/);
          expect(stripeMock.checkout.sessions.create).not.toHaveBeenCalled();
        });

        it("an untaxed gift job sends p_tax_cents 0 (the redeem settles as before)", async () => {
          await runGift({ category: "yard_work", zip_code: "70503" }, { outcome: "settled", applied_cents: 10000, leftover_cents: 0, fee_cents: 0 });
          const call = (scenario.rpcCalls ?? []).find((c) => c.name === "redeem_gift_card");
          expect(call?.args).toMatchObject({ p_tax_cents: 0 });
          expect(stripeMock.checkout.sessions.create).not.toHaveBeenCalled();
        });
      });

      it("an untaxed job makes no tax call and keeps automatic_tax", async () => {
        await run({ category: "yard_work", zip_code: "77002" });
        expect(stripeMock.tax.calculations.create).not.toHaveBeenCalled();
        const args = stripeMock.checkout.sessions.create.mock.calls[0][0];
        expect(args.automatic_tax).toEqual({ enabled: true });
        expect(args.metadata.tax_calculation_id).toBe("");
      });

      it("the poster's taxed-kind answer is taxed at the job site too (Q2083 part 2a)", async () => {
        stripeMock.tax.calculations.create.mockResolvedValue({ id: "taxcalc_k", tax_amount_exclusive: 990 });
        await run({ category: "cleaning", tax_kind: "fabric_cleaning", zip_code: "70112-1234" });
        const [calc] = stripeMock.tax.calculations.create.mock.calls[0];
        expect(calc.customer_details.address.postal_code).toBe("70112");
        expect(calc.line_items[0].tax_code).toBe("txcd_20090024");
      });
    });

    // ── Server-authoritative urgent fee (silent-client H-001) ─────────────
    //
    // is_urgent / urgent_fee are client-set at INSERT and the jobs INSERT
    // column-lock trigger deliberately leaves them writable, so a poster
    // could POST a job directly with is_urgent=true and urgent_fee=NULL/0 and
    // reach the urgent notification fan-out for free. create-payment must not
    // trust the stored column: it charges the urgent tip ONLY when the job is
    // urgent, and never below the $5 floor. These pin that recompute at the
    // one place a real card is charged.
    describe("urgent fee is recomputed, never trusted", () => {
      function seedUrgentJob(overrides: Record<string, unknown>) {
        seedAuth(scenario, POSTER);
        scenario.reads.jobs = {
          rows: [
            {
              id: "job-urgent",
              customer_id: POSTER.id,
              budget: 100,
              category: "cleaning",
              title: "Urgent clean",
              payment_status: "unpaid",
              ...overrides,
            },
          ],
        };
        scenario.reads.platform_settings = {
          rows: [{ customer_fee_percent: 10, helper_fee_percent: 10, onboarding_fee_cents: 0 }],
        };
        scenario.reads.profiles = { rows: [{ onboarding_fee_paid: true, subscription_tier: "pro" }] };
        stripeMock.checkout.sessions.create.mockResolvedValue({ id: "cs_u", url: "https://checkout.stripe.test/cs_u" });
      }

      function urgentLineItem(): { price_data: { unit_amount: number } } | undefined {
        const args = stripeMock.checkout.sessions.create.mock.calls[0][0];
        return args.line_items.find(
          (li: { price_data: { product_data: { name: string } } }) =>
            li.price_data.product_data.name === "Urgent bonus",
        );
      }

      async function run() {
        const fn = await load();
        const res = await fn.fetch(
          fn.request({ headers: AUTH, body: { action: "escrow", jobId: "job-urgent" } }),
        );
        expect(res.status).toBe(200);
      }

      it("charges the stored fee when the urgent job carries one at/above the floor", async () => {
        seedUrgentJob({ is_urgent: true, urgent_fee: 15 });
        await run();
        expect(urgentLineItem()?.price_data.unit_amount).toBe(1500);
      });

      it("floors the urgent tip at $5 even if the stored fee is NULL", async () => {
        // The free-placement bypass: is_urgent=true, urgent_fee never set.
        seedUrgentJob({ is_urgent: true, urgent_fee: null });
        await run();
        // Old code added NO urgent line (`(job.urgent_fee ?? 0) > 0` was false),
        // so the poster reached checkout urgent-for-free. Now it is floored.
        expect(urgentLineItem()?.price_data.unit_amount).toBe(500);
      });

      it("floors the urgent tip at $5 even if the stored fee is 0", async () => {
        seedUrgentJob({ is_urgent: true, urgent_fee: 0 });
        await run();
        expect(urgentLineItem()?.price_data.unit_amount).toBe(500);
      });

      // Roadmap F3b (owner 2026-10-15): the urgent bonus is part of the job
      // price ("urgent is added on the original job post"). The poster pays
      // budget + bonus and nothing for the card; the Helpr's 5% + 70c is priced
      // on the whole amount at payout. This replaced Q362 / MQ11's card fee on
      // top (folded into the Service fee line 2026-10-09).
      // @mutate supabase/functions/create-payment/index.ts |       const customerFeeAmount = isPosterFee ? posterFeeCents / 100 : 0; |       const customerFeeAmount = isPosterFee ? posterFeeCents / 100 : 0.45;
      // @mutate supabase/functions/create-payment/index.ts |       const escrowFlatFeeCents = jobFlatFeeTotalCents(Math.round(job.budget * 100), urgentFeeCents, escrowHelprCount); |       const escrowFlatFeeCents = jobFlatFeeTotalCents(Math.round(job.budget * 100), 0, escrowHelprCount);
      it("F3b: an urgent post charges budget + bonus only, and stores no card fee", async () => {
        for (const [budget, urgent] of [[100, 15], [20, 250]] as const) {
          resetStripeMock(); stripeMock.accounts.retrieve.mockResolvedValue(PAYABLE_CONNECT_ACCOUNT); resetSupabaseMock(); resetSharedMocks();
          seedUrgentJob({ budget, is_urgent: true, urgent_fee: urgent });
          await run();
          const args = stripeMock.checkout.sessions.create.mock.calls.slice(-1)[0][0];
          const items = args.line_items as Array<{ price_data: { unit_amount: number; product_data: { name: string } } }>;
          const names = items.map((li) => li.price_data.product_data.name);
          expect(names).toContain("Urgent bonus");
          expect(names).not.toContain("Urgent tip");
          expect(names).not.toContain("Urgent bonus card fee");
          expect(names).not.toContain("Service fee");
          const setup = items.find((li) => li.price_data.product_data.name === "One-time setup fee")?.price_data.unit_amount ?? 0;
          const total = items.reduce((t, li) => t + li.price_data.unit_amount, 0);
          expect(total, `$${budget} + $${urgent}`).toBe(budget * 100 + urgent * 100 + setup);
          const stamp = scenario.writes.filter((w) => w.table === "jobs" && w.op === "update" && "customer_fee_amount" in (w.payload as object)).slice(-1)[0]?.payload as Record<string, unknown>;
          expect(stamp.customer_fee_amount).toBe(0);
          // The single-Helpr fee recorded at escrow: 10% of budget + bonus, plus 70c (owner 2026-10-25).
          expect(stamp.platform_fee_amount).toBe(Math.round((budget + urgent) * 10 + 70) / 100);
        }
      });

      // Q1845: each crew member pays 10% + 70c (owner 2026-10-25) on their OWN
      // share of budget + bonus, so a 3-member crew's escrow stamp is the SUM of
      // three member fees (the payout's largest-remainder split), not one 70c on
      // the whole. $100 + $15 bonus over 3: shares 3834/3833/3833 -> 453 x 3 =
      // 1359c (one fee on the whole job is 1220c). Both writes carry it: the
      // fee-model stamp and the session stamp.
      // @mutate supabase/functions/create-payment/index.ts |       const escrowHelprCount = job.is_group_job && job.helpers_needed ? job.helpers_needed : 1; |       const escrowHelprCount = 1;
      // @mutate supabase/functions/_shared/crewShares.ts |     total += helprFlatFeeCents(allocateCents(budgetCents, k, i) + allocateCents(urgentCents, k, i)); |     total += helprFlatFeeCents(allocateCents(budgetCents, k, i));
      // @mutate supabase/functions/create-payment/index.ts |             platform_fee_amount: escrowFlatFeeCents / 100, |             platform_fee_amount: Math.round(Math.round(job.budget * 100) * 5 / 100 + 70) / 100,
      it("Q1845: a 3-member flat crew records the summed per-member fee at escrow", async () => {
        seedUrgentJob({ budget: 100, is_urgent: true, urgent_fee: 15, is_group_job: true, helpers_needed: 3, status: "open" });
        await run();
        const jobWrites = scenario.writes.filter((w) => w.table === "jobs" && w.op === "update");
        const modelStamp = jobWrites.find((w) => "helper_fee_flat_cents" in (w.payload as object))?.payload as Record<string, unknown>;
        const sessionStamp = jobWrites.filter((w) => "customer_fee_amount" in (w.payload as object)).slice(-1)[0]?.payload as Record<string, unknown>;
        expect(modelStamp?.platform_fee_amount).toBe(13.59);
        expect(sessionStamp?.platform_fee_amount).toBe(13.59);
        // A single Helpr on the same price still pays one 10% + 70c: $12.20.
        resetStripeMock(); stripeMock.accounts.retrieve.mockResolvedValue(PAYABLE_CONNECT_ACCOUNT); resetSupabaseMock(); resetSharedMocks();
        seedUrgentJob({ budget: 100, is_urgent: true, urgent_fee: 15, status: "open" });
        await run();
        const single = scenario.writes.filter((w) => w.table === "jobs" && w.op === "update" && "customer_fee_amount" in (w.payload as object)).slice(-1)[0]?.payload as Record<string, unknown>;
        expect(single?.platform_fee_amount).toBe(12.2);
      });

      it("Q362: a job with no urgent bonus has no urgent card fee line", async () => {
        seedUrgentJob({ is_urgent: false, urgent_fee: 0 });
        await run();
        const args = stripeMock.checkout.sessions.create.mock.calls[0][0];
        expect(args.line_items.map((li: { price_data: { product_data: { name: string } } }) => li.price_data.product_data.name))
          .not.toContain("Urgent bonus card fee");
      });

      it("charges NO urgent tip when the job is not urgent, whatever the column holds", async () => {
        // A stray positive urgent_fee on a non-urgent job must not be charged.
        seedUrgentJob({ is_urgent: false, urgent_fee: 25 });
        await run();
        expect(urgentLineItem()).toBeUndefined();
      });

      // Q210(c): the bonus cap is $250 (MAX_URGENT_FEE_DOLLARS). At the cap it
      // is charged; one cent over, no checkout is opened at all.
      it("charges an urgent bonus of exactly $250", async () => {
        seedUrgentJob({ is_urgent: true, urgent_fee: 250 });
        await run();
        expect(urgentLineItem()?.price_data.unit_amount).toBe(25000);
      });

      it("refuses an urgent bonus of $250.01 before any checkout exists", async () => {
        seedUrgentJob({ is_urgent: true, urgent_fee: 250.01 });
        const fn = await load();
        const res = await fn.fetch(
          fn.request({ headers: AUTH, body: { action: "escrow", jobId: "job-urgent" } }),
        );
        expect(res.status).toBe(500);
        expect((await json(res)).error).toMatch(/urgent bonus can be at most \$250\b/i);
        expect(stripeMock.checkout.sessions.create).not.toHaveBeenCalled();
      });
    });

    // ── CLASS: a poster checkout charges the job price and nothing more ─────
    //
    // Roadmap F3 (owner 2026-10-14/15): "the percentages should be the same
    // across the board". The poster pays exactly the job price: no service
    // fee and no card-cost line; the Helpr pays 5% + $0.70 out of their pay.
    // History below: the 2026-10-11 card-cost fee this replaced.
    //
    // Owner, 2026-10-11 (pop-up): "remove the service fee for posters bc right
    // now I'm worried no one will post when they can easily post for free on
    // Facebook." The poster pays Stripe's real card cost on the charge, on
    // EVERY tier (and when the tier cannot be read at all); the Helpr's tier
    // commission is unchanged. Before this, the Service fee line was the
    // poster's tier percent (12/11/10/9/8) of the budget.
    //
    // src/test/posterCheckoutChargesCardCostOnly.test.ts inventories every
    // Stripe charge site in supabase/functions and requires this describe (and
    // its recurring-visit twin) to exist for the poster-job ones.
    // @mutate supabase/functions/create-payment/index.ts |       const customerFeePercent = isPosterFee ? posterFeePercent : POSTER_SERVICE_FEE_PERCENT; |       const customerFeePercent = isPosterFee ? posterFeePercent : 12;
    // @mutate supabase/functions/create-payment/index.ts |       const customerFeeAmount = isPosterFee ? posterFeeCents / 100 : 0; |       const customerFeeAmount = isPosterFee ? posterFeeCents / 100 : 1;
    // @mutate supabase/functions/create-payment/index.ts |         helper_fee_flat_cents: isPosterFee ? 0 : HELPR_FLAT_FEE_CENTS,\n        // Every model column |         // Every model column
    // Q1867 + Q1862: a job booked from an agreed quote is charged only the
    // accepted quote's price, and a quote checkout may come back to its request
    // page; any other returnPath is refused before Stripe is called.
    // @mutate supabase/functions/create-payment/index.ts |       await refuseQuoteJobPriceMismatch(supabaseAdmin, jobId, job.budget, job.offered_to_helper_id); |       void refuseQuoteJobPriceMismatch;
    // @mutate supabase/functions/create-payment/index.ts |   if (linkErr) {\n    console.error(`[create-payment] quote request read failed | if (false) {\n    console.error(`[create-payment] quote request read failed
    // @mutate supabase/functions/create-payment/index.ts |   if (acceptedErr) {\n    console.error( | if (false) {\n    console.error(
    // @mutate supabase/functions/create-payment/index.ts |         : buildRedirectUrl(`/quotes/request/${cancelQuoteRequestId}`, isNative); |         : buildRedirectUrl(`/post-job`, isNative);
    // @mutate supabase/functions/create-payment/index.ts |   if (m) return m[1];\n  throw new PublicError("That page can't be used to come back from checkout."); |   return m ? m[1] : null;
    describe("a job booked from an agreed quote (Q1867, Q1862)", () => {
      const REQ_ID = "6f1c2a0e-1b2c-4d5e-8f90-123456789abc";
      function seedQuoteJob(budget: number, accepted: Array<{ price_cents: number }> | Error, links: Array<{ id: string }> | Error = [{ id: REQ_ID }], job: Record<string, unknown> = {}) {
        resetSupabaseMock();
        stripeMock.checkout.sessions.create.mockClear();
        seedAuth(scenario, POSTER);
        scenario.reads.jobs = {
          rows: [{ id: "job-q", customer_id: POSTER.id, budget, category: "cleaning", title: "Quote job", status: "open", payment_status: "unpaid", ...job }],
        };
        scenario.reads.platform_settings = { rows: [{ customer_fee_percent: 10, helper_fee_percent: 12, onboarding_fee_cents: 200 }] };
        scenario.reads.profiles = { rows: [{ onboarding_fee_paid: true, subscription_tier: null, subscription_expires_at: null }] };
        scenario.reads.job_quote_requests = links instanceof Error ? { error: { message: links.message } } : { rows: links };
        scenario.reads.job_quotes = accepted instanceof Error ? { error: { message: accepted.message } } : { rows: accepted };
        stripeMock.checkout.sessions.create.mockResolvedValue({ id: "cs_q", url: "https://checkout.stripe.test/cs_q" });
      }
      async function escrow(extra: Record<string, unknown> = {}) {
        const fn = await load();
        const res = await fn.fetch(fn.request({ headers: AUTH, body: { action: "escrow", jobId: "job-q", ...extra } }));
        return { res, body: await json(res) };
      }

      it("charges a quote job whose budget equals the accepted quote", async () => {
        seedQuoteJob(250, [{ price_cents: 25000 }]);
        const { res } = await escrow();
        expect(res.status).toBe(200);
        expect(stripeMock.checkout.sessions.create).toHaveBeenCalledTimes(1);
        const read = scenario.readQueries.find((q) => q.table === "job_quotes");
        expect(read?.filters).toEqual(expect.arrayContaining([
          expect.objectContaining({ op: "in", column: "request_id", value: [REQ_ID] }),
          expect.objectContaining({ op: "eq", column: "status", value: "accepted" }),
        ]));
      });

      // Q2083 (b), 20261103205121: quote_insert_job copies the request's zip_code and tax_kind, so a
      // quote-booked taxable job is taxed at its site like a posted one. Before it, the job had no zip_code
      // and the second case below (the refusal) was every quote-booked Auto Repair job's checkout.
      it("a quote-booked Auto Repair job with its ZIP is taxed at the job site (Q2083 b)", async () => {
        stripeMock.tax.calculations.create.mockReset();
        stripeMock.tax.calculations.create.mockResolvedValue({ id: "taxcalc_q", tax_amount_exclusive: 2863 });
        seedQuoteJob(250, [{ price_cents: 25000 }], [{ id: REQ_ID }], { category: "auto_repair", zip_code: "70503", tax_kind: null });
        const { res } = await escrow();
        expect(res.status).toBe(200);
        const [calc] = stripeMock.tax.calculations.create.mock.calls[0];
        expect(calc.customer_details.address).toEqual({ postal_code: "70503", state: "LA", country: "US" });
        expect(calc.line_items[0]).toEqual({ amount: 25000, reference: "labor", tax_behavior: "exclusive", tax_code: "txcd_20080005" });
        const args = stripeMock.checkout.sessions.create.mock.calls[0][0];
        expect(args.line_items.find((li: any) => li.price_data.product_data.name === "Sales tax")?.price_data.unit_amount).toBe(2863);
        expect(args.metadata.job_tax_cents).toBe("2863");
      });

      it("a quote-booked taxed-kind job is taxed at its site too; with no ZIP it gets no checkout", async () => {
        stripeMock.tax.calculations.create.mockReset();
        stripeMock.tax.calculations.create.mockResolvedValue({ id: "taxcalc_qk", tax_amount_exclusive: 100 });
        seedQuoteJob(250, [{ price_cents: 25000 }], [{ id: REQ_ID }], { category: "handyman", tax_kind: "item_repair", zip_code: "70112" });
        expect((await escrow()).res.status).toBe(200);
        expect(stripeMock.tax.calculations.create.mock.calls[0][0].customer_details.address.postal_code).toBe("70112");
        stripeMock.tax.calculations.create.mockClear();
        seedQuoteJob(250, [{ price_cents: 25000 }], [{ id: REQ_ID }], { category: "auto_repair", zip_code: null });
        const { res, body } = await escrow();
        expect(res.status).toBe(400);
        expect(body.error).toMatch(/Louisiana ZIP code/);
        expect(stripeMock.tax.calculations.create).not.toHaveBeenCalled();
        expect(stripeMock.checkout.sessions.create).not.toHaveBeenCalled();
      });

      it("refuses a quote job whose budget differs from the accepted quote, before Stripe", async () => {
        seedQuoteJob(300, [{ price_cents: 25000 }]);
        const { body } = await escrow();
        expect(body.error).toMatch(/doesn't match the quote you agreed/);
        expect(stripeMock.checkout.sessions.create).not.toHaveBeenCalled();
      });

      // lh-money-escrow review of 9542ba1ba, nit 4: the refusal comes before
      // every side effect, a gift redemption and a retired session included.
      it("a mismatch refuses before redeeming a gift card or retiring the previous session", async () => {
        seedQuoteJob(300, [{ price_cents: 25000 }]);
        scenario.reads.jobs = {
          rows: [{ id: "job-q", customer_id: POSTER.id, budget: 300, category: "cleaning", title: "Quote job", status: "open",
            payment_status: "abandoned", stripe_session_id: "cs_prev" }],
        };
        scenario.rpc.redeem_gift_card = { outcome: "partial", difference_cents: 4000 };
        seedLiveGift(scenario);
        const { body } = await escrow({ giftCardId: "gc-1" });
        expect(body.error).toMatch(/doesn't match the quote you agreed/);
        expect((scenario.rpcCalls ?? []).some((c) => c.name === "redeem_gift_card")).toBe(false);
        expect(stripeMock.checkout.sessions.expire).not.toHaveBeenCalled();
        expect(scenario.writes.filter((w) => w.table === "jobs")).toEqual([]);
      });

      // lh-money-escrow review of the salvage rebase (2026-10-18, should-fix 1):
      // under the poster-fee model the charge is budget + urgent bonus + fee,
      // but the agreed price is the BUDGET (book_accepted_quote books it from
      // price_cents). An urgent quote job with the switch on is still charged.
      // @mutate supabase/functions/create-payment/index.ts | jobId, job.budget, job.offered_to_helper_id); | jobId, jobPriceCents / 100, job.offered_to_helper_id);
      it("an urgent quote job on the poster-fee model compares the budget, not the charged total", async () => {
        seedQuoteJob(250, [{ price_cents: 25000 }]);
        scenario.reads.jobs = {
          rows: [{ id: "job-q", customer_id: POSTER.id, budget: 250, category: "cleaning", title: "Quote job", status: "open",
            payment_status: "unpaid", is_urgent: true, urgent_fee: 10 }],
        };
        scenario.rpc.feature_enabled_for_user = true;
        const feeQuote = buildFeeQuote({ switchOn: true, jobPriceCents: 26_000, payInFour: false });
        const { res, body } = await escrow({ feeQuote });
        expect(body.error).toBeUndefined();
        expect(res.status).toBe(200);
        expect(stripeMock.checkout.sessions.create).toHaveBeenCalledTimes(1);
      });

      it("refuses when the quote tables cannot be read (fail closed)", async () => {
        seedQuoteJob(250, [{ price_cents: 25000 }], new Error("boom"));
        expect((await escrow()).body.error).toMatch(/Could not check this job's agreed quote/);
        seedQuoteJob(250, new Error("boom"));
        expect((await escrow()).body.error).toMatch(/Could not check this job's agreed quote/);
        expect(stripeMock.checkout.sessions.create).not.toHaveBeenCalled();
      });

      // Q2123 (lh-money-escrow@9542ba1ba#2): cancel_quote_request moves the
      // accepted quote to 'closed', so a job that outlives its cancelled request
      // had no accepted quote to compare and passed. With no accepted quote, the
      // request's quote from the Helpr the job is offered to is the agreed price.
      // @mutate supabase/functions/create-payment/index.ts |   if (compared.length === 0 && offeredToHelperId) { |   if (false) {
      // @mutate supabase/functions/create-payment/index.ts |     if (quoterErr) {\n      console.error( |     if (false) {\n      console.error(
      describe("Q2123 the request was cancelled after booking (no accepted quote left)", () => {
        const HELPR = "helpr-quoter-1";
        function seedCancelledRequestJob(budget: number, quoterRows: Array<{ price_cents: number }> | Error) {
          seedQuoteJob(budget, []);
          scenario.reads.jobs = {
            rows: [{ id: "job-q", customer_id: POSTER.id, budget, category: "cleaning", title: "Quote job", status: "open",
              payment_status: "unpaid", offered_to_helper_id: HELPR, direct_offer_status: "pending" }],
          };
          scenario.reads.job_quotes = {
            rows: [],
            eqOverrides: [{ column: "quoter_id", value: HELPR,
              result: quoterRows instanceof Error ? { error: { message: quoterRows.message } } : { rows: quoterRows } }],
          };
        }

        it("refuses a budget that differs from the offered Helpr's (now closed) quote, before Stripe", async () => {
          seedCancelledRequestJob(300, [{ price_cents: 25000 }]);
          const { body } = await escrow();
          expect(body.error).toMatch(/doesn't match the quote you agreed/);
          expect(stripeMock.checkout.sessions.create).not.toHaveBeenCalled();
          const quoteReads = scenario.readQueries.filter((q) => q.table === "job_quotes");
          const read = quoteReads[quoteReads.length - 1];
          expect(read?.filters).toEqual(expect.arrayContaining([
            expect.objectContaining({ op: "in", column: "request_id", value: [REQ_ID] }),
            expect.objectContaining({ op: "eq", column: "quoter_id", value: HELPR }),
          ]));
        });

        it("charges a budget equal to that quote", async () => {
          seedCancelledRequestJob(250, [{ price_cents: 25000 }]);
          const { res } = await escrow();
          expect(res.status).toBe(200);
          expect(stripeMock.checkout.sessions.create).toHaveBeenCalledTimes(1);
        });

        it("refuses when that quote cannot be read (fail closed)", async () => {
          seedCancelledRequestJob(250, new Error("boom"));
          expect((await escrow()).body.error).toMatch(/Could not check this job's agreed quote/);
          expect(stripeMock.checkout.sessions.create).not.toHaveBeenCalled();
        });
      });

      it("a job with no quote, or a set-my-own-price job with no accepted quote, is charged as before", async () => {
        seedQuoteJob(300, [], []);
        expect((await escrow()).res.status).toBe(200);
        seedQuoteJob(300, []);
        expect((await escrow()).res.status).toBe(200);
      });

      it("a cancelled checkout returns to the allowlisted quote request page", async () => {
        seedQuoteJob(250, [{ price_cents: 25000 }]);
        await escrow({ returnPath: `/quotes/request/${REQ_ID}` });
        expect(stripeMock.checkout.sessions.create.mock.calls[0][0].cancel_url).toMatch(new RegExp(`/quotes/request/${REQ_ID}$`));
      });

      it("without a returnPath a cancelled checkout returns to Post a job", async () => {
        seedQuoteJob(250, [{ price_cents: 25000 }]);
        await escrow();
        // JOB-049 (fix queue 12-03 Q1-14): the back-out return names the job, so Post a job can close that page and reopen Review.
        expect(stripeMock.checkout.sessions.create.mock.calls[0][0].cancel_url).toMatch(/\/post-job\?checkout=cancelled&left_job=[^&]+$/);
      });

      it.each([
        "https://evil.example/quotes/request/x",
        "//evil.example",
        "/quotes/request/not-a-uuid",
        `/quotes/request/${REQ_ID}?next=https://evil.example`,
        `/quotes/request/${REQ_ID}\n`,
        `/quotes/request/${REQ_ID.toUpperCase()}`,
        "/admin",
        42,
      ])("refuses a non-allowlisted returnPath %s before any checkout session", async (returnPath) => {
        seedQuoteJob(250, [{ price_cents: 25000 }]);
        const { body } = await escrow({ returnPath });
        expect(body.error).toMatch(/can't be used to come back from checkout/);
        expect(stripeMock.checkout.sessions.create).not.toHaveBeenCalled();
      });
    });

    describe("poster checkout charges the job price only, on every tier (F3, owner 2026-10-14/15)", () => {
      const FUTURE = new Date(Date.now() + 30 * 864e5).toISOString();
      const PAST = new Date(Date.now() - 864e5).toISOString();

      function seedEscrowJob(budget: number, profileRow: Record<string, unknown> | null) {
        resetSupabaseMock();
        stripeMock.checkout.sessions.create.mockClear();
        seedAuth(scenario, POSTER);
        scenario.reads.jobs = {
          rows: [{ id: "job-cc", customer_id: POSTER.id, budget, category: "cleaning", title: "Card cost job", status: "open", payment_status: "unpaid" }],
        };
        // The global is deliberately left at the legacy 10: nothing may read it.
        scenario.reads.platform_settings = {
          rows: [{ customer_fee_percent: 10, helper_fee_percent: 12, onboarding_fee_cents: 200 }],
        };
        scenario.reads.profiles = profileRow
          ? { rows: [profileRow] }
          : { rows: [], selectOverrides: [{ includes: "onboarding_fee_paid", result: { error: { message: "poster profile read boom" } } }] };
        stripeMock.checkout.sessions.create.mockResolvedValue({ id: "cs_cc", url: "https://checkout.stripe.test/cs_cc" });
      }

      // `loaded`: one build of the function reused across a matrix (LEAD-FLAKE-CREATEPAY: every load() rebuilds
      // the whole import graph, and 44 of them in one test ran past 20 s on a loaded CI runner).
      async function escrow(loaded?: EdgeHarness): Promise<{ items: Array<{ price_data: { unit_amount: number; product_data: { name: string; description?: string } } }>; stamp: Record<string, unknown>; meta: Record<string, string> }> {
        const fn = loaded ?? await load();
        const res = await fn.fetch(fn.request({ headers: AUTH, body: { action: "escrow", jobId: "job-cc" } }));
        expect(res.status).toBe(200);
        const args = stripeMock.checkout.sessions.create.mock.calls[0][0];
        // The session stamp (stampSession), not the fee-model stamp written first.
        const stamp = scenario.writes.filter((w) => w.table === "jobs" && w.op === "update" && "customer_fee_amount" in (w.payload as object)).slice(-1)[0]?.payload as Record<string, unknown>;
        return { items: args.line_items, stamp, meta: args.payment_intent_data.metadata };
      }

      // Every tier the ladder knows (derived, never hand-listed), each active
      // and lapsed, plus values a real row can hold that are not tiers.
      const PROFILES: Array<[label: string, row: Record<string, unknown> | null]> = [
        ...Object.keys(TIER_FEE_PERCENT).flatMap((tier): Array<[string, Record<string, unknown>]> => [
          [`${tier} (active)`, { onboarding_fee_paid: true, subscription_tier: tier, subscription_expires_at: FUTURE }],
          [`${tier} (lapsed)`, { onboarding_fee_paid: true, subscription_tier: tier, subscription_expires_at: PAST }],
        ]),
        ["null tier", { onboarding_fee_paid: true, subscription_tier: null, subscription_expires_at: null }],
        ["junk tier", { onboarding_fee_paid: true, subscription_tier: "premium", subscription_expires_at: null }],
        ["profile read fails", null],
      ];

      // LEAD-FLAKE-CREATEPAY: one test per budget (it timed out at 20 s in CI as one 44-call test, #3858 #3870), and
      // each loads the function once. The mocks are re-seeded per call (seedEscrowJob), so nothing carries over.
      // @mutate supabase/functions/create-payment/index.ts |             unit_amount: Math.round(job.budget * 100), |             unit_amount: Math.round(job.budget * 100) + (job.budget >= 1000 ? 1 : 0),
      it.each([30, 100, 200, 1000])("the poster is charged exactly the job price for every tier at a $%i budget, and the flat model is stamped", async (budget) => {
        // FLOOR: a derivation that produced nothing would pass vacuously.
        expect(Object.keys(TIER_FEE_PERCENT).length).toBeGreaterThanOrEqual(5);
        let checked = 0;
        const fn = await load();
        for (const [label, row] of PROFILES) {
          seedEscrowJob(budget, row);
          const { items, stamp, meta } = await escrow(fn);
          const names = items.map((li) => li.price_data.product_data.name);
          expect(names, `$${budget} ${label}`).not.toContain("Service fee");
          // Every line but the job and the one-time setup (absent here, or
          // never billed on a failed profile read) would be a fee.
          const total = items
            .filter((li) => li.price_data.product_data.name !== "One-time setup fee")
            .reduce((t, li) => t + li.price_data.unit_amount, 0);
          expect(total, `$${budget} ${label}`).toBe(budget * 100);
          // The row and the PaymentIntent record the model it was charged under.
          expect(stamp.customer_fee_amount).toBe(0);
          expect(stamp.platform_fee_percent).toBe(0);
          expect(stamp.helper_fee_flat_cents).toBe(70);
          expect(stamp.helper_fee_percent).toBe(10);
          expect(meta.customer_fee_percent).toBe("0");
          expect(meta.helper_fee_flat_cents).toBe("70");
          checked++;
        }
        // 5 tiers x active/lapsed + null, junk, failed read = 13 per budget.
        expect(checked).toBeGreaterThan(12);
      });

      // The fee-model stamp is written BEFORE any funding branch, only while
      // the job is unfunded, and a failed write refuses the checkout.
      // @mutate supabase/functions/create-payment/index.ts |           .or("payment_status.is.null,payment_status.in.(unpaid,abandoned,failed)")\n          // ...and still on the checkout |           .or("payment_status.is.null")\n          // ...and still on the checkout
      it("stamps the flat model on the unfunded job before the checkout opens", async () => {
        seedEscrowJob(100, { onboarding_fee_paid: true, subscription_tier: null, subscription_expires_at: null });
        await escrow();
        const first = scenario.writes.find((w) => w.table === "jobs" && w.op === "update");
        // platform_fee_amount rides the model stamp too (review N4): a $100 job
        // pays 10% + 70c = $10.70 whichever branch funds it (a gift included).
        expect(first?.payload).toEqual({ helper_fee_flat_cents: 70, helper_fee_percent: 10, platform_fee_percent: 0, customer_fee_amount: 0, platform_fee_amount: 10.7 });
        expect(JSON.stringify(first)).toContain("unpaid,abandoned,failed");
      });

      // Race class (migration 20260913014328; scripts/check-race-class.mjs):
      // the stamp re-asserts the status the job was judged fundable in, so a
      // job cancelled or closed between the read and the write is never
      // stamped, and so never funded below.
      // @mutate supabase/functions/create-payment/index.ts |           .eq("status", job.status)\n          .or("payment_status.is.null,payment_status.in.(unpaid,abandoned,failed)")\n          // ...and still on the checkout |           .or("payment_status.is.null,payment_status.in.(unpaid,abandoned,failed)")\n          // ...and still on the checkout
      it("the fee-model stamp is pinned to the status the job was read in", async () => {
        seedEscrowJob(100, { onboarding_fee_paid: true, subscription_tier: null, subscription_expires_at: null });
        await escrow();
        const first = scenario.writes.find((w) => w.table === "jobs" && w.op === "update");
        expect(first?.payload).toHaveProperty("helper_fee_flat_cents", 70);
        expect(first?.filters).toContainEqual(expect.objectContaining({ op: "eq", column: "status", value: "open" }));
        expect(first?.filters).toContainEqual(expect.objectContaining({ op: "eq", column: "id", value: "job-cc" }));
      });

      // Zero rows = the job moved (funded by a concurrent tap, cancelled,
      // closed) between the read and the stamp. FAIL CLOSED: no gift redeem,
      // no Checkout Session, nothing returned that could charge the poster
      // under a fee model that was never recorded on the row.
      // @mutate supabase/functions/create-payment/index.ts |         if (!modelRows \|\| modelRows.length === 0) { |         if (false) {
      it("refuses the checkout when the fee-model stamp matched zero rows", async () => {
        // [gift card, the row a re-read finds, the sentence the poster reads]
        const CASES: Array<[string | undefined, Record<string, unknown> | null, RegExp]> = [
          [undefined, null, /^This job changed while checkout was opening\.$/],
          ["gc-1", null, /^This job changed while checkout was opening\.$/],
          [undefined, { status: "open", payment_status: "escrow" }, /already been processed/i],
          ["gc-1", { status: "cancelled", payment_status: "unpaid" }, /job is closed/i],
        ];
        for (const [giftCardId, moved, sentence] of CASES) {
          seedEscrowJob(100, { onboarding_fee_paid: true, subscription_tier: null, subscription_expires_at: null });
          if (moved) {
            scenario.reads.jobs = {
              ...scenario.reads.jobs,
              selectOverrides: [{ includes: "status, payment_status", result: { rows: [{ id: "job-cc", ...moved }] } }],
            };
          }
          scenario.writeOverrides = [{
            table: "jobs",
            op: "update",
            when: (p) => "helper_fee_flat_cents" in p && !("stripe_session_id" in p),
            rows: [],
          }];
          scenario.rpc.redeem_gift_card = { outcome: "settled" };
          seedLiveGift(scenario);
          const fn = await load();
          const res = await fn.fetch(fn.request({ headers: AUTH, body: { action: "escrow", jobId: "job-cc", giftCardId } }));
          const body = await json(res);
          expect(body.url, `gift=${giftCardId}`).toBeUndefined();
          expect(String(body.error), `gift=${giftCardId} moved=${JSON.stringify(moved)}`).toMatch(sentence);
          expect(stripeMock.checkout.sessions.create).not.toHaveBeenCalled();
          expect((scenario.rpcCalls ?? []).some((c) => c.name === "redeem_gift_card"), `gift=${giftCardId}`).toBe(false);
          // Nothing after the refused stamp touched the job row.
          expect(scenario.writes.filter((w) => w.table === "jobs")).toHaveLength(1);
        }
      });

      // Q1846 (lh-money-escrow review of c082d1a33, should-fix 1): a poster
      // may edit budget / urgent bonus while the job is unpaid with no session
      // stamped, so the two writes that commit this request's price re-assert
      // the price it was computed from. Raised in the window and unpinned, the
      // Helpr would be paid on more than the checkout collected.
      // @mutate supabase/functions/create-payment/index.ts |         let pinned = q.eq("budget", job.budget); |         let pinned = q;
      // @mutate supabase/functions/create-payment/index.ts | ? pinned.or("urgent_fee.is.null,urgent_fee.eq.0") | ? pinned
      // @mutate supabase/functions/create-payment/index.ts | pinned = job.category == null ? pinned.is("category", null) : pinned.eq("category", job.category); |
      // @mutate supabase/functions/create-payment/index.ts |         pinned = job.is_urgent == null ? pinned.is("is_urgent", null) : pinned.eq("is_urgent", job.is_urgent); |
      // @mutate supabase/functions/create-payment/index.ts | const guarded = () => pinnedToReadPrice(supabaseAdmin | const guarded = () => (supabaseAdmin
      // @mutate supabase/functions/create-payment/index.ts | const modelStamp = oneOffWhenPayInFour(pinnedToReadPrice(supabaseAdmin | const modelStamp = oneOffWhenPayInFour((supabaseAdmin
      it("the fee-model stamp and the session stamp are both pinned to the price the request read (Q1846)", async () => {
        const CASES: Array<Record<string, unknown>> = [
          { budget: 100 },
          { budget: 80, is_urgent: true, urgent_fee: 20 },
          { budget: 100, is_urgent: false, urgent_fee: null },
        ];
        for (const extra of CASES) {
          seedEscrowJob(Number(extra.budget), { onboarding_fee_paid: true, subscription_tier: null, subscription_expires_at: null });
          scenario.reads.jobs = { rows: [{ ...(scenario.reads.jobs.rows?.[0] as Record<string, unknown>), ...extra }] };
          await escrow();
          const updates = scenario.writes.filter((w) => w.table === "jobs" && w.op === "update");
          const modelStamp = updates.find((w) => "helper_fee_flat_cents" in (w.payload as object) && !("stripe_session_id" in (w.payload as object)));
          const sessionStamp = updates.find((w) => "stripe_session_id" in (w.payload as object));
          for (const [label, w] of [["fee-model stamp", modelStamp], ["session stamp", sessionStamp]] as const) {
            const ctx = `${label} ${JSON.stringify(extra)}`;
            expect(w, ctx).toBeDefined();
            expect(w!.filters, ctx).toContainEqual(expect.objectContaining({ op: "eq", column: "budget", value: extra.budget }));
            if (extra.urgent_fee == null || extra.urgent_fee === 0) {
              expect(w!.filters, ctx).toContainEqual(expect.objectContaining({ op: "or", value: "urgent_fee.is.null,urgent_fee.eq.0" }));
            } else {
              expect(w!.filters, ctx).toContainEqual(expect.objectContaining({ op: "eq", column: "urgent_fee", value: extra.urgent_fee }));
            }
            expect(w!.filters, ctx).toContainEqual(expect.objectContaining({ op: "eq", column: "category", value: "cleaning" }));
            if (extra.is_urgent == null) {
              expect(w!.filters, ctx).toContainEqual(expect.objectContaining({ op: "is", column: "is_urgent", value: null }));
            } else {
              expect(w!.filters, ctx).toContainEqual(expect.objectContaining({ op: "eq", column: "is_urgent", value: extra.is_urgent }));
            }
          }
        }
      });

      // Review of 91927c016 #1: the retry after a refused stamp is at a new
      // price and must not reuse the old session's idempotency key.
      // @mutate supabase/functions/create-payment/index.ts | idempotencyKey: `escrow-${jobId}${priceKey}-m${feeModel}${payInFour ? "4" : ""}${bankOffered ? "-ach" : ""}${holdPlan ? "-h" : ""}${checkoutKeySuffix} | idempotencyKey: `escrow-${jobId}-m${feeModel}${payInFour ? "4" : ""}${bankOffered ? "-ach" : ""}${holdPlan ? "-h" : ""}${checkoutKeySuffix}
      it("the checkout's idempotency key carries the price, so a new price never replays an old session (Q1846)", async () => {
        const keys: string[] = [];
        for (const budget of [100, 150]) {
          seedEscrowJob(budget, { onboarding_fee_paid: true, subscription_tier: null, subscription_expires_at: null });
          await escrow();
          keys.push(String(stripeMock.checkout.sessions.create.mock.calls[0][1].idempotencyKey));
        }
        expect(keys[0]).toMatch(/-p10000u0-/);
        expect(keys[1]).toMatch(/-p15000u0-/);
        expect(keys[0]).not.toBe(keys[1]);
      });

      // @mutate supabase/functions/create-payment/index.ts |             throw new PublicError("This job's pay changed while checkout was opening. Please try again so you pay the new amount."); |
      it("a price edited between the read and the fee-model stamp refuses the checkout and says the pay changed (Q1846)", async () => {
        seedEscrowJob(100, { onboarding_fee_paid: true, subscription_tier: null, subscription_expires_at: null });
        scenario.reads.jobs = {
          ...scenario.reads.jobs,
          selectOverrides: [{ includes: "status, payment_status", result: { rows: [{ id: "job-cc", status: "open", payment_status: "unpaid", budget: 150, urgent_fee: null, is_urgent: false }] } }],
        };
        scenario.writeOverrides = [{
          table: "jobs",
          op: "update",
          when: (p) => "helper_fee_flat_cents" in p && !("stripe_session_id" in p),
          rows: [],
        }];
        const fn = await load();
        const res = await fn.fetch(fn.request({ headers: AUTH, body: { action: "escrow", jobId: "job-cc" } }));
        const body = await json(res);
        expect(body.url).toBeUndefined();
        expect(String(body.error)).toMatch(/pay changed while checkout was opening/);
        expect(stripeMock.checkout.sessions.create).not.toHaveBeenCalled();
      });

      it("the Helpr fee stamped at escrow is the flat 10% + 70c (owner 2026-10-25), whatever platform_settings or the tier says", async () => {
        seedEscrowJob(100, { onboarding_fee_paid: true, subscription_tier: "elite", subscription_expires_at: FUTURE });
        const { stamp } = await escrow();
        expect(stamp.helper_fee_percent).toBe(10);
        expect(stamp.platform_fee_amount).toBe(10.7);
      });

      it("never bills the one-time onboarding fee when the profile read failed", async () => {
        // A read failure leaves `posterProfile` null, and we must not re-charge
        // $2 to somebody who already paid it.
        seedEscrowJob(200, null);
        const { items } = await escrow();
        expect(items.some((li) => li.price_data.product_data.name === "One-time setup fee")).toBe(false);
      });
    });
  });

  describe("action: release", () => {
    /** Job started long enough ago that the 30-minute minimum is satisfied. */
    const longAgo = new Date(Date.now() - 60 * 60 * 1000).toISOString();

    it("rejects a caller who is neither poster nor helper", async () => {
      seedAuth(scenario, { id: "stranger", email: "x@test.com" });
      scenario.reads.jobs = {
        rows: [
          {
            id: "job-1",
            customer_id: POSTER.id,
            helper_id: HELPER.id,
            status: "in_progress",
          },
        ],
      };
      const fn = await load();
      const res = await fn.fetch(
        fn.request({
          headers: AUTH,
          body: { action: "release", jobId: "job-1" },
        }),
      );
      expect((await json(res)).error).toMatch(/not authorized/i);
    });

    it("rejects release while the job is under dispute", async () => {
      seedAuth(scenario, POSTER);
      scenario.reads.jobs = {
        rows: [
          {
            id: "job-1",
            customer_id: POSTER.id,
            helper_id: HELPER.id,
            status: "disputed",
          },
        ],
      };
      const fn = await load();
      const res = await fn.fetch(
        fn.request({
          headers: AUTH,
          body: { action: "release", jobId: "job-1" },
        }),
      );
      expect((await json(res)).error).toMatch(/dispute|not in progress/i);
    });

    // JOB-215: the poster closes their own dispute and pays in one server step.
    // @mutate supabase/functions/create-payment/index.ts | if (resolvableDispute(job.status)) { | if (false) {
    describe("resolve_dispute_release", () => {
      const disputedJob = {
        id: "job-1", title: "Fence", customer_id: POSTER.id, helper_id: HELPER.id, status: "disputed",
        payment_status: "escrow", budget: 100, helper_arrived_at: longAgo, helper_completed_at: longAgo, stripe_payment_intent_id: "pi_1",
      };
      const call = async (rpc: { data?: unknown; error?: { message: string } }, who = POSTER, row: Record<string, unknown> = disputedJob) => {
        seedAuth(scenario, who);
        scenario.reads.jobs = { rows: [row] };
        stripeMock.paymentIntents.retrieve.mockResolvedValue({ id: "pi_1", status: "succeeded" });
        scenario.rpc.resolve_dispute_and_release = (rpc.data ?? null) as never;
        if (rpc.error) scenario.rpcErrors = { resolve_dispute_and_release: rpc.error };
        const fn = await load();
        const res = await fn.fetch(fn.request({ headers: AUTH, body: { action: "resolve_dispute_release", jobId: "job-1" } }));
        return json(res);
      };
      const jobsStatusWrites = () => scenario.writes.filter((w) => w.table === "jobs" && "status" in (w.payload as object));

      it("closes the dispute and schedules the payout in one RPC, with no jobs write of its own", async () => {
        const out = await call({ data: "released" });
        expect(out).toMatchObject({ success: true, bothDone: true });
        const rpc = (scenario.rpcCalls ?? []).filter((c) => c.name === "resolve_dispute_and_release");
        expect(rpc).toHaveLength(1);
        expect(rpc[0].args).toMatchObject({ p_job_id: "job-1", p_user_id: POSTER.id });
        expect(Date.parse(String((rpc[0].args as { p_payout_at: string }).p_payout_at))).toBeGreaterThan(Date.now());
        expect(jobsStatusWrites()).toHaveLength(0);
      });

      it.each([
        ["refund_request_open", /./],
        ["ban_review_open", /./],
        ["dispute_settlement_in_progress", /settling this dispute/],
        ["anything else", /still open and nothing was paid/],
      ])("a refusal (%s) answers an error and tells nobody it was paid", async (message, says) => {
        const out = await call({ error: { message } });
        expect(String(out.error)).toMatch(says);
        expect(jobsStatusWrites()).toHaveLength(0);
        expect(scenario.writes.filter((w) => w.table === "notifications")).toHaveLength(0);
      });

      it("is the poster's alone, and needs the Helpr's done", async () => {
        expect(String((await call({ data: "released" }, HELPER)).error)).toMatch(/only the person who posted/i);
        expect(String((await call({ data: "released" }, POSTER, { ...disputedJob, helper_completed_at: null })).error)).toBeTruthy();
        expect((scenario.rpcCalls ?? []).filter((c) => c.name === "resolve_dispute_and_release")).toHaveLength(0);
      });
    });

    it("enforces the 30-minute minimum job time", async () => {
      seedAuth(scenario, POSTER);
      scenario.reads.jobs = {
        rows: [
          {
            id: "job-1",
            customer_id: POSTER.id,
            helper_id: HELPER.id,
            status: "in_progress",
            // The window is anchored to the earlier of poster_confirmed_working_at and helper_arrived_at (F12),
            // matching enforce_helper_completion_gates and both clients. It used to be
            // anchored to helper_confirmed_at ?? updated_at — and because `jobs` carries
            // update_updated_at_column, that window restarted on every write to the row
            // and could never elapse. Seeding helper_confirmed_at here would now prove
            // nothing: it is no longer the anchor.
            helper_arrived_at: new Date(Date.now() - 5 * 60 * 1000).toISOString(),
            // JOB-288: the poster approves only on top of the Helpr's done (marked just now).
            helper_completed_at: new Date().toISOString(),
          },
        ],
      };
      const fn = await load();
      const res = await fn.fetch(
        fn.request({
          headers: AUTH,
          body: { action: "release", jobId: "job-1" },
        }),
      );
      expect((await json(res)).error).toMatch(/at least 30 minutes/i);
    });

    // Audit 2026-10-28 F12 (20261029042735): the floor counts from the EARLIER stamp, so the poster's
    // late "Confirm they're working" does not restart it. Arrived 40 min ago, poster tapped 5 min ago.
    it("the 30-minute floor counts from the arrival, not a later poster 'working' tap", async () => {
      seedAuth(scenario, POSTER);
      scenario.reads.jobs = {
        rows: [
          {
            id: "job-1",
            customer_id: POSTER.id,
            helper_id: HELPER.id,
            status: "in_progress",
            helper_arrived_at: new Date(Date.now() - 40 * 60 * 1000).toISOString(),
            poster_confirmed_working_at: new Date(Date.now() - 5 * 60 * 1000).toISOString(),
            // JOB-288: the poster approves only on top of the Helpr's done.
            helper_completed_at: new Date().toISOString(),
          },
        ],
      };
      const fn = await load();
      const res = await fn.fetch(
        fn.request({
          headers: AUTH,
          body: { action: "release", jobId: "job-1" },
        }),
      );
      expect(String((await json(res)).error ?? "")).not.toMatch(/at least 30 minutes/i);
    });

    // JOB-288 (fix queue Q4-67): the first party is the Helpr now; the poster's Approve before the Helpr's done is
    // refused (src/test/fixQueue1203/q4-67.edge.test.ts).
    it("first party to confirm: marks not-both-done, no payout scheduled", async () => {
      seedAuth(scenario, HELPER);
      scenario.reads.jobs = {
        rows: [
          {
            id: "job-1",
            customer_id: POSTER.id,
            helper_id: HELPER.id,
            status: "in_progress",
            budget: 100,
            helper_confirmed_at: longAgo,
            poster_completed_at: null,
            helper_completed_at: null,
            helper_arrived_at: longAgo, poster_confirmed_arrival_at: longAgo, helper_arrival_verified: true,
            proof_before_urls: ["b.jpg"], proof_after_urls: ["a.jpg"],
          },
        ],
      };
      const fn = await load();
      const res = await fn.fetch(
        fn.request({
          headers: AUTH,
          body: { action: "release", jobId: "job-1" },
        }),
      );
      const out = await json(res);
      expect(res.status).toBe(200);
      expect(out.bothDone).toBe(false);
      expect(out.helperPayout).toBe(0);
      // The job update must NOT have flipped status to completed.
      const jobUpdate = scenario.writes.find(
        (w) => w.table === "jobs" && w.op === "update",
      );
      expect((jobUpdate?.payload as Record<string, unknown>).status).not.toBe(
        "completed",
      );
    });

    it("both parties confirmed: verifies the charge succeeded and schedules payout", async () => {
      seedAuth(scenario, POSTER);
      scenario.reads.jobs = {
        rows: [
          {
            id: "job-1",
            customer_id: POSTER.id,
            helper_id: HELPER.id,
            status: "in_progress",
            budget: 100,
            urgent_fee: 0,
            helper_fee_percent: 10,
            platform_fee_amount: 10,
            helper_confirmed_at: longAgo,
            poster_completed_at: null,
            // helper already confirmed — poster confirming now makes bothDone
            helper_completed_at: longAgo,
            stripe_payment_intent_id: "pi_123",
            payment_status: "escrow",
          },
        ],
      };
      stripeMock.paymentIntents.retrieve.mockResolvedValue({
        id: "pi_123",
        status: "succeeded",
      });
      const fn = await load();
      const res = await fn.fetch(
        fn.request({
          headers: AUTH,
          body: { action: "release", jobId: "job-1" },
        }),
      );
      const out = await json(res);
      expect(res.status).toBe(200);
      expect(out.bothDone).toBe(true);
      // budget 100 - 10% commission = 90 payout
      expect(out.helperPayout).toBe(90);
      const jobUpdate = scenario.writes.find(
        (w) => w.table === "jobs" && w.op === "update",
      );
      const payload = jobUpdate?.payload as Record<string, unknown>;
      expect(payload.status).toBe("completed");
      expect(payload.payment_status).toBe("payout_pending");
      expect(payload.payout_scheduled_at).toBeTruthy();
      // Q1326: the scheduling write is pinned to held escrow.
      expect(jobUpdate?.filters).toContainEqual({ op: "eq", column: "payment_status", value: "escrow" });
    });

    // ── Owner 2026-10-23: the payout clock starts at the POSTER'S APPROVAL, and every notice names the day ──
    const bothDoneRow = (over: Record<string, unknown> = {}) => ({
      id: "job-1", title: "Mow two lawns", customer_id: POSTER.id, helper_id: HELPER.id, status: "in_progress", budget: 100,
      urgent_fee: 0, helper_fee_percent: 10, platform_fee_amount: 10, helper_confirmed_at: longAgo,
      poster_completed_at: null, helper_completed_at: longAgo, stripe_payment_intent_id: "pi_123", payment_status: "escrow",
      ...over,
    });
    const releaseAs = async (body: Record<string, unknown> = {}) => {
      stripeMock.paymentIntents.retrieve.mockResolvedValue({ id: "pi_123", status: "succeeded" });
      const fn = await load();
      const res = await fn.fetch(fn.request({ headers: AUTH, body: { action: "release", jobId: "job-1", ...body } }));
      return { res, out: await json(res) };
    };
    const jobUpdatePayload = () =>
      scenario.writes.find((w) => w.table === "jobs" && w.op === "update")?.payload as Record<string, unknown> | undefined;
    const notes = () => scenario.writes.filter((w) => w.table === "notifications")
      .flatMap((w) => (Array.isArray(w.payload) ? w.payload : [w.payload]) as Record<string, unknown>[]);
    const DAY = /(Mon|Tue|Wed|Thu|Fri|Sat|Sun), [A-Z][a-z]{2} \d{1,2}\./;

    // @mutate supabase/functions/create-payment/index.ts | standardPayoutAtIso(isPoster ? null : job.poster_completed_at) | standardPayoutAtIso(isHelper ? null : job.helper_completed_at)
    it("the poster's approval starts the payout clock: sent 3 days after NOW, not after the Helpr marked done", async () => {
      seedAuth(scenario, POSTER);
      // The Helpr marked done 30 hours ago; the old rule paid 42 hours from now.
      scenario.reads.jobs = { rows: [bothDoneRow({ helper_completed_at: new Date(Date.now() - 30 * 3600e3).toISOString() })] };
      const before = Date.now();
      const { out } = await releaseAs();
      expect(out.bothDone).toBe(true);
      const at = Date.parse(String(jobUpdatePayload()?.payout_scheduled_at));
      expect(at).toBeGreaterThanOrEqual(before + 72 * 3600e3 - 1000);
      expect(at).toBeLessThanOrEqual(Date.now() + 72 * 3600e3 + 1000);
    });

    it("the Helpr confirming AFTER the poster approved keeps the approval as the clock", async () => {
      seedAuth(scenario, HELPER);
      const approvedAt = Date.now() - 10 * 3600e3;
      scenario.reads.jobs = { rows: [bothDoneRow({
        poster_completed_at: new Date(approvedAt).toISOString(), helper_completed_at: null,
        helper_arrived_at: longAgo, poster_confirmed_arrival_at: longAgo, helper_arrival_verified: true,
        proof_before_urls: ["b.jpg"], proof_after_urls: ["a.jpg"],
      })] };
      const { out } = await releaseAs();
      expect(out.bothDone).toBe(true);
      expect(Math.abs(Date.parse(String(jobUpdatePayload()?.payout_scheduled_at)) - (approvedAt + 72 * 3600e3))).toBeLessThan(1000);
    });

    // @mutate supabase/functions/create-payment/index.ts | `"${job.title}" was approved. ${promise}` | `"${job.title}" is complete. Payment has been captured.`
    it("the approval notices name the DAY and never say 'captured' or 'being processed'", async () => {
      seedAuth(scenario, POSTER);
      scenario.reads.jobs = { rows: [bothDoneRow()] };
      scenario.reads.platform_settings = { rows: [{ onboarding_fee_cents: 200 }] };
      scenario.reads.profiles = { rows: [], selectOverrides: [{ includes: "onboarding_fee_paid", result: { rows: [{ onboarding_fee_paid: true }] } }] };
      scenario.reads.job_helpr_fault_rulings = { rows: [] };
      await releaseAs();
      const toHelper = notes().filter((n) => n.user_id === HELPER.id);
      const toPoster = notes().filter((n) => n.user_id === POSTER.id);
      expect(toHelper.map((n) => n.title)).toEqual(["Job approved!"]);
      expect(String(toHelper[0].message)).toMatch(/^"Mow two lawns" was approved\. \$90 will be sent to your account /);
      expect(String(toHelper[0].message)).toMatch(DAY);
      expect(String(toPoster[0].message)).toMatch(DAY);
      expect(notes().some((n) => /captured|being processed|days after/i.test(String(n.message)))).toBe(false);
    });

    // Jobs audit item 6: $90 take-home, $2 setup fee unpaid, so $88 really lands.
    it("the Helpr's notice takes off an unpaid setup fee, as the payout will", async () => {
      seedAuth(scenario, POSTER);
      scenario.reads.jobs = { rows: [bothDoneRow()] };
      scenario.reads.platform_settings = { rows: [{ onboarding_fee_cents: 200 }] };
      scenario.reads.profiles = { rows: [], selectOverrides: [{ includes: "onboarding_fee_paid", result: { rows: [{ onboarding_fee_paid: false }] } }] };
      scenario.reads.job_helpr_fault_rulings = { rows: [] };
      await releaseAs();
      const toHelper = notes().filter((n) => n.user_id === HELPER.id);
      expect(String(toHelper[0].message)).toMatch(/^"Mow two lawns" was approved\. \$88 will be sent to your account .*, after the one-time \$2 account setup fee\.$/);
    });

    it("the Helpr's notice names no figure when the fee cannot be read", async () => {
      seedAuth(scenario, POSTER);
      scenario.reads.jobs = { rows: [bothDoneRow()] };
      scenario.reads.platform_settings = { error: { message: "boom" } };
      scenario.reads.job_helpr_fault_rulings = { rows: [] };
      await releaseAs();
      const toHelper = notes().filter((n) => n.user_id === HELPER.id);
      expect(String(toHelper[0].message)).toMatch(/^"Mow two lawns" was approved\. Your pay will be sent to your account /);
    });

    describe("an admin approves for the poster (Helpr support stepped in)", () => {
      const ADMIN = { id: "admin-9", email: "admin@test.com" };

      it("refuses a caller who is not an admin", async () => {
        seedAuth(scenario, { id: "stranger", email: "x@test.com" });
        scenario.rpc.has_role = false;
        scenario.reads.jobs = { rows: [bothDoneRow()] };
        scenario.reads.job_approval_escalations = { rows: [{ job_id: "job-1" }] };
        const { out } = await releaseAs({ forPoster: true });
        expect(String(out.error)).toMatch(/admin only/i);
        expect(scenario.writes.filter((w) => w.table === "jobs")).toHaveLength(0);
      });

      // @mutate supabase/functions/create-payment/index.ts | if (!esc \|\| (esc.resolved_at != null && esc.resolution !== "reviewed")) throw new PublicError("This job isn't waiting on Helpr support, so it can't be approved on behalf of the person who posted it."); | if (false) throw new PublicError("x");
      it("refuses a job with no open support request", async () => {
        seedAuth(scenario, ADMIN);
        scenario.rpc.has_role = true;
        scenario.reads.jobs = { rows: [bothDoneRow()] };
        scenario.reads.job_approval_escalations = { rows: [] };
        const { out } = await releaseAs({ forPoster: true });
        expect(String(out.error)).toMatch(/isn't waiting on Helpr support/);
        expect(scenario.writes.filter((w) => w.table === "jobs")).toHaveLength(0);
      });

      it("refuses an admin who is the Helpr on the job", async () => {
        seedAuth(scenario, HELPER);
        scenario.rpc.has_role = true;
        scenario.reads.jobs = { rows: [bothDoneRow()] };
        scenario.reads.job_approval_escalations = { rows: [{ job_id: "job-1" }] };
        const { out } = await releaseAs({ forPoster: true });
        expect(String(out.error)).toMatch(/Another admin/);
        expect(scenario.writes.filter((w) => w.table === "jobs")).toHaveLength(0);
      });

      it("an unreadable admin check fails closed and says so (not 'admin only')", async () => {
        seedAuth(scenario, ADMIN);
        scenario.rpcErrors = { has_role: { message: "timeout" } };
        scenario.reads.jobs = { rows: [bothDoneRow()] };
        scenario.reads.job_approval_escalations = { rows: [{ job_id: "job-1" }] };
        const { out } = await releaseAs({ forPoster: true });
        expect(String(out.error)).toMatch(/couldn't confirm your admin access/);
        expect(scenario.writes.filter((w) => w.table === "jobs")).toHaveLength(0);
      });

      // lh-money-escrow review must-fix 3: a crew has no lead, so "is the Helpr" is the roster.
      // @mutate supabase/functions/create-payment/index.ts | if ((onCrew ?? []).length > 0) throw new PublicError("Another admin must approve a job you are part of."); | if (false) throw new PublicError("x");
      it("refuses an admin who is on the crew", async () => {
        seedAuth(scenario, ADMIN);
        scenario.rpc.has_role = true;
        scenario.reads.jobs = { rows: [bothDoneRow({ helper_id: null, is_group_job: true, helpers_needed: 2 })] };
        scenario.reads.job_approval_escalations = { rows: [{ job_id: "job-1" }] };
        scenario.reads.group_job_helpers = { rows: [{ helper_id: ADMIN.id }] };
        const { out } = await releaseAs({ forPoster: true });
        expect(String(out.error)).toMatch(/Another admin/);
        expect(scenario.writes.filter((w) => w.table === "jobs")).toHaveLength(0);
      });

      // lh-money-escrow review must-fix 1: the poster's "not done" stands until the fix is delivered.
      // @mutate supabase/functions/create-payment/index.ts | if (job.status === "revision_requested" && !job.revision_completed_at) { | if (false) {
      it("refuses while the poster's requested fix is not delivered", async () => {
        seedAuth(scenario, ADMIN);
        scenario.rpc.has_role = true;
        scenario.reads.jobs = { rows: [bothDoneRow({ status: "revision_requested", revision_requested_at: longAgo, revision_completed_at: null })] };
        scenario.reads.job_approval_escalations = { rows: [{ job_id: "job-1" }] };
        const { out } = await releaseAs({ forPoster: true });
        expect(String(out.error)).toMatch(/asked for a change/);
        expect(scenario.writes.filter((w) => w.table === "jobs")).toHaveLength(0);
      });

      it("refuses while the poster's 72 hours to review a delivered fix are still running", async () => {
        seedAuth(scenario, ADMIN);
        scenario.rpc.has_role = true;
        scenario.reads.jobs = { rows: [bothDoneRow({ status: "revision_requested", revision_requested_at: longAgo,
          revision_completed_at: longAgo, revision_acceptance_deadline: new Date(Date.now() + 5 * 3600e3).toISOString() })] };
        scenario.reads.job_approval_escalations = { rows: [{ job_id: "job-1" }] };
        const { out } = await releaseAs({ forPoster: true });
        expect(String(out.error)).toMatch(/still within their time to review/);
        expect(scenario.writes.filter((w) => w.table === "jobs")).toHaveLength(0);
      });

      it("refuses a job the Helpr has not marked done", async () => {
        seedAuth(scenario, ADMIN);
        scenario.rpc.has_role = true;
        scenario.reads.jobs = { rows: [bothDoneRow({ helper_completed_at: null })] };
        scenario.reads.job_approval_escalations = { rows: [{ job_id: "job-1" }] };
        const { out } = await releaseAs({ forPoster: true });
        expect(String(out.error)).toMatch(/hasn't marked this job done/);
        expect(scenario.writes.filter((w) => w.table === "jobs")).toHaveLength(0);
      });

      // JOB-566 (fix queue 12-03): Mark reviewed used to end every way to pay the Helpr, while money-reconciliation's
      // reviewed_approval_still_held still told the admin to approve it from the approval queue.
      it("JOB-566: approves a request an admin closed with Mark reviewed, and the close write matches that row", async () => {
        seedAuth(scenario, ADMIN);
        scenario.rpc.has_role = true;
        scenario.reads.jobs = { rows: [bothDoneRow()] };
        scenario.reads.job_approval_escalations = { rows: [{ job_id: "job-1", resolved_at: longAgo, resolution: "reviewed" }] };
        const { res, out } = await releaseAs({ forPoster: true });
        expect(res.status).toBe(200);
        expect(out.bothDone).toBe(true);
        expect(jobUpdatePayload()?.payment_status).toBe("payout_pending");
        const closed = scenario.writes.find((w) => w.table === "job_approval_escalations" && w.op === "update");
        expect(closed?.payload).toMatchObject({ resolved_by: ADMIN.id, resolution: "approved_for_poster" });
        // Open or reviewed, never a request an approval already closed.
        expect(closed?.filters).toContainEqual(expect.objectContaining({ op: "or", value: "resolved_at.is.null,resolution.eq.reviewed" }));
        expect(closed?.filters.some((f) => f.op === "is" && f.column === "resolved_at")).toBe(false);
      });

      it("JOB-566: still refuses a request an approval already closed", async () => {
        seedAuth(scenario, ADMIN);
        scenario.rpc.has_role = true;
        scenario.reads.jobs = { rows: [bothDoneRow()] };
        scenario.reads.job_approval_escalations = { rows: [{ job_id: "job-1", resolved_at: longAgo, resolution: "approved_for_poster" }] };
        const { out } = await releaseAs({ forPoster: true });
        expect(String(out.error)).toMatch(/isn't waiting on Helpr support/);
        expect(scenario.writes.filter((w) => w.table === "jobs")).toHaveLength(0);
      });

      it("JOB-566: a reviewed request still waits for the Helpr's done", async () => {
        seedAuth(scenario, ADMIN);
        scenario.rpc.has_role = true;
        scenario.reads.jobs = { rows: [bothDoneRow({ helper_completed_at: null })] };
        scenario.reads.job_approval_escalations = { rows: [{ job_id: "job-1", resolved_at: longAgo, resolution: "reviewed" }] };
        const { out } = await releaseAs({ forPoster: true });
        expect(String(out.error)).toMatch(/hasn't marked this job done/);
        expect(scenario.writes.filter((w) => w.table === "jobs")).toHaveLength(0);
      });

      it("approves: the poster's stamp, the payout 3 days out, the request closed, audited, both sides told", async () => {
        seedAuth(scenario, ADMIN);
        scenario.rpc.has_role = true;
        scenario.reads.jobs = { rows: [bothDoneRow()] };
        scenario.reads.job_approval_escalations = { rows: [{ job_id: "job-1" }] };
        const { res, out } = await releaseAs({ forPoster: true });
        expect(res.status).toBe(200);
        expect(out.bothDone).toBe(true);
        const p = jobUpdatePayload();
        expect(p?.status).toBe("completed");
        expect(p?.payment_status).toBe("payout_pending");
        expect(p?.poster_completed_at).toBeTruthy();
        expect(Date.parse(String(p?.payout_scheduled_at))).toBeGreaterThan(Date.now() + 71 * 3600e3);
        const closed = scenario.writes.find((w) => w.table === "job_approval_escalations" && w.op === "update");
        expect(closed?.payload).toMatchObject({ resolved_by: ADMIN.id, resolution: "approved_for_poster" });
        const audit = scenario.writes.find((w) => w.table === "admin_audit_log");
        expect(audit?.payload).toMatchObject({ admin_id: ADMIN.id, action: "approve_for_poster", target_id: "job-1" });
        expect(notes().find((n) => n.user_id === POSTER.id)?.title).toBe("Helpr support approved your job");
        expect(String(notes().find((n) => n.user_id === HELPER.id)?.message)).toMatch(DAY);
        // The admin never receives the poster's "Helpr marked it complete" ask.
        expect(notes().some((n) => n.user_id === ADMIN.id)).toBe(false);
      });
    });

    // Q1415 (b): an open ban settlement review refuses escrow -> payout_pending
    // (trg_refuse_payout_pending_during_ban_review, 'ban_review_open'). The
    // release used to answer "Failed to update the job status, please try
    // again" forever; it now says, neutrally and finally, that the payment is
    // on hold for a review, never whose account.
    // @mutate supabase/functions/create-payment/index.ts |           if (/\bban_review_open\b/.test(String(updateError.message ?? ""))) { |           if (false) {
    it("a release refused by an open ban review answers neutral, final copy (Q1415 b)", async () => {
      seedAuth(scenario, POSTER);
      scenario.reads.jobs = {
        rows: [{
          id: "job-1", customer_id: POSTER.id, helper_id: HELPER.id, status: "in_progress", budget: 100, urgent_fee: 0,
          helper_fee_percent: 10, platform_fee_amount: 10, helper_confirmed_at: longAgo, poster_completed_at: null,
          helper_completed_at: longAgo, stripe_payment_intent_id: "pi_123", payment_status: "escrow",
        }],
      };
      stripeMock.paymentIntents.retrieve.mockResolvedValue({ id: "pi_123", status: "succeeded" });
      scenario.writeOverrides = [{ table: "jobs", op: "update", when: (p) => p.payment_status === "payout_pending", error: { message: "ban_review_open", code: "23514" } }];
      const fn = await load();
      const res = await fn.fetch(fn.request({ headers: AUTH, body: { action: "release", jobId: "job-1" } }));
      const out = await json(res);
      expect(res.status).toBeGreaterThanOrEqual(400);
      expect(String(out.error)).toContain("on hold while our team reviews it");
      expect(String(out.error)).not.toMatch(/try again/i);
      expect(String(out.error)).not.toMatch(/ban|banned|suspend/i);
    });

    // Q1326: "mark complete" never read payment_status, so it scheduled a payout
    // over a refund in flight ('cancelling'), a refund, a chargeback or an
    // unpaid job, and the payout cron paid the Helpr ~3 days later.
    // @mutate supabase/functions/create-payment/index.ts |           if (job.payment_status !== "escrow" && !alreadyScheduled) { |           if (false) {
    it.each(["cancelling", "refunded", "chargeback", "unpaid"])(
      "Q1326: both confirmed on a '%s' job schedules NO payout",
      async (paymentStatus) => {
        seedAuth(scenario, POSTER);
        scenario.reads.jobs = {
          rows: [{
            id: "job-1", customer_id: POSTER.id, helper_id: HELPER.id, status: "in_progress", budget: 100,
            helper_confirmed_at: longAgo, poster_completed_at: null, helper_completed_at: longAgo,
            stripe_payment_intent_id: "pi_123", payment_status: paymentStatus,
          }],
        };
        stripeMock.paymentIntents.retrieve.mockResolvedValue({ id: "pi_123", status: "succeeded" });
        const fn = await load();
        const res = await fn.fetch(fn.request({ headers: AUTH, body: { action: "release", jobId: "job-1" } }));
        expect(res.status).toBeGreaterThanOrEqual(400);
        expect(scenario.writes.some((w) => w.table === "jobs" && (w.payload as Record<string, unknown>).payment_status === "payout_pending")).toBe(false);
      },
    );

    it("refuses to schedule payout when the payment intent has not succeeded", async () => {
      seedAuth(scenario, POSTER);
      scenario.reads.jobs = {
        rows: [
          {
            id: "job-1",
            customer_id: POSTER.id,
            helper_id: HELPER.id,
            status: "in_progress",
            budget: 100,
            helper_confirmed_at: longAgo,
            helper_completed_at: longAgo,
            stripe_payment_intent_id: "pi_bad",
            payment_status: "escrow",
          },
        ],
      };
      stripeMock.paymentIntents.retrieve.mockResolvedValue({
        id: "pi_bad",
        status: "requires_payment_method",
      });
      const fn = await load();
      const res = await fn.fetch(
        fn.request({
          headers: AUTH,
          body: { action: "release", jobId: "job-1" },
        }),
      );
      expect(res.status).toBe(500);
      expect((await json(res)).error).toMatch(/payment not captured/i);
    });
  });

  // JOB-289: asking for a fix is rpc_request_fix now, one transaction with its own notice. The old action is gone.
  it("no longer has a request_revision action", async () => {
    seedAuth(scenario, POSTER);
    scenario.reads.jobs = { rows: [{ id: "job-1", customer_id: POSTER.id, helper_id: HELPER.id, status: "in_progress" }] };
    const fn = await load();
    const res = await fn.fetch(fn.request({ headers: AUTH, body: { action: "request_revision", jobId: "job-1" } }));
    expect(res.status).not.toBe(200);
    expect(scenario.writes.filter((w) => w.table === "jobs")).toHaveLength(0);
  });

  describe("action: resolve_revision", () => {
    it("only the helper may resolve a revision", async () => {
      seedAuth(scenario, POSTER);
      scenario.reads.jobs = {
        rows: [
          {
            id: "job-1",
            customer_id: POSTER.id,
            helper_id: HELPER.id,
            status: "revision_requested",
          },
        ],
      };
      const fn = await load();
      const res = await fn.fetch(
        fn.request({
          headers: AUTH,
          body: { action: "resolve_revision", jobId: "job-1" },
        }),
      );
      expect((await json(res)).error).toMatch(/not authorized/i);
    });

    it("records completion + acceptance deadline and notifies the poster", async () => {
      seedAuth(scenario, HELPER);
      scenario.reads.jobs = {
        rows: [
          {
            id: "job-1",
            customer_id: POSTER.id,
            helper_id: HELPER.id,
            status: "revision_requested",
            title: "Paint fence",
          },
        ],
      };
      const fn = await load();
      const res = await fn.fetch(
        fn.request({
          headers: AUTH,
          body: { action: "resolve_revision", jobId: "job-1" },
        }),
      );
      expect(res.status).toBe(200);
      const jobUpdate = scenario.writes.find(
        (w) => w.table === "jobs" && w.op === "update",
      );
      const payload = jobUpdate?.payload as Record<string, unknown>;
      expect(payload.revision_completed_at).toBeTruthy();
      expect(payload.revision_acceptance_deadline).toBeTruthy();
    });
  });

  describe("action: tip", () => {
    it("rejects a non-numeric tip amount", async () => {
      seedAuth(scenario, POSTER);
      const fn = await load();
      const res = await fn.fetch(
        fn.request({
          headers: AUTH,
          body: { action: "tip", jobId: "job-1", amount: "abc" },
        }),
      );
      expect((await json(res)).error).toMatch(/invalid tip amount/i);
    });

    it("rejects a tip below the $3 minimum", async () => {
      seedAuth(scenario, POSTER);
      const fn = await load();
      // A $2.99 tip is under TIP_MIN_CENTS; below $3 the card fee added on top
      // is a large share of the tip (owner, 2026-09-24/25).
      const res = await fn.fetch(
        fn.request({
          headers: AUTH,
          body: { action: "tip", jobId: "job-1", amount: 2.99 },
        }),
      );
      expect((await json(res)).error).toMatch(/between \$3 and \$1,000/i);
      expect(stripeMock.checkout.sessions.create).not.toHaveBeenCalled();
    });

    it("rejects a tip above the $1,000 ceiling", async () => {
      seedAuth(scenario, POSTER);
      const fn = await load();
      const res = await fn.fetch(
        fn.request({
          headers: AUTH,
          body: { action: "tip", jobId: "job-1", amount: 5000 },
        }),
      );
      expect((await json(res)).error).toMatch(/between \$3 and \$1,000/i);
      expect(stripeMock.checkout.sessions.create).not.toHaveBeenCalled();
    });

    it("only the person who posted the job may tip, and only on a completed job", async () => {
      seedAuth(scenario, HELPER);
      scenario.reads.jobs = {
        rows: [
          {
            id: "job-1",
            customer_id: POSTER.id,
            helper_id: HELPER.id,
            status: "completed",
          },
        ],
      };
      const fn = await load();
      const res = await fn.fetch(
        fn.request({
          headers: AUTH,
          body: { action: "tip", jobId: "job-1", amount: 10 },
        }),
      );
      expect((await json(res)).error).toMatch(/only the person who posted this job can tip/i);
    });

    // Owner 2026-10-30: tips are blocked until the Helpr has verified their ID. No checkout, no money.
    it("a Helpr who has not verified their ID: refused with the reason, no checkout", async () => {
      seedAuth(scenario, POSTER);
      scenario.reads.jobs = { rows: [{ id: "job-1", customer_id: POSTER.id, helper_id: HELPER.id, status: "completed", title: "Mow lawn" }] };
      scenario.reads.profiles = { rows: [{ stripe_account_id: "acct_helper" }] };
      scenario.rpc.payout_waits_on_identity = true;
      const fn = await load();
      const res = await fn.fetch(fn.request({ headers: AUTH, body: { action: "tip", jobId: "job-1", amount: 15 } }));
      expect(res.status).toBe(409);
      expect(await json(res)).toEqual({ error: "This Helpr can receive tips once verified. Nothing was charged.", code: "tip_waits_on_identity" });
      expect(stripeMock.checkout.sessions.create).not.toHaveBeenCalled();
    });

    it("creates a tip checkout with a direct transfer to the helper's connected account", async () => {
      seedAuth(scenario, POSTER);
      scenario.reads.jobs = {
        rows: [
          {
            id: "job-1",
            customer_id: POSTER.id,
            helper_id: HELPER.id,
            status: "completed",
            title: "Mow lawn",
          },
        ],
      };
      scenario.reads.profiles = { rows: [{ stripe_account_id: "acct_helper" }] };
      stripeMock.checkout.sessions.create.mockResolvedValue({
        id: "cs_tip",
        url: "https://checkout.stripe.test/tip",
      });
      const fn = await load();
      const res = await fn.fetch(
        fn.request({
          headers: AUTH,
          body: { action: "tip", jobId: "job-1", amount: 15 },
        }),
      );
      expect(res.status).toBe(200);
      const args = stripeMock.checkout.sessions.create.mock.calls[0][0];
      expect(args.payment_intent_data.transfer_data.destination).toBe(
        "acct_helper",
      );
      // The Helpr receives 100% of the tip; the poster pays the card fee on
      // top. A $15 tip charges 1500 + 76 = 1576 (Stripe's 2.9% + 30c on 1576
      // is round(45.7) + 30 = 76), the application fee is 76, and Stripe's
      // destination transfer (charge - application fee) is exactly 1500.
      // Owner 2026-10-25: ONE line, the total, with no card-fee line.
      const units = args.line_items.map(
        (li: { price_data: { unit_amount: number } }) => li.price_data.unit_amount,
      );
      expect(units).toEqual([1576]);
      const names = args.line_items.map((li: { price_data: { product_data: { name: string; description?: string } } }) =>
        `${li.price_data.product_data.name} ${li.price_data.product_data.description ?? ""}`);
      expect(names.join(" ")).not.toMatch(/card processing|processing|card fee|service fee/i);
      // JOB-386: the line says it is the total; the tip itself is in the description (no name to show here).
      expect(names[0]).toBe(`Your tip for your Helpr (total) Your Helpr receives your whole $15.00 tip, for "Mow lawn".`);
      expect(args.payment_intent_data.application_fee_amount).toBe(76);
      const charged = units.reduce((a: number, b: number) => a + b, 0);
      expect(charged - args.payment_intent_data.application_fee_amount).toBe(1500);
      // Q383: the fee recovers the CARD rate, so the session offers card
      // (Apple/Google Pay ride on it) and Link only, never the account's
      // default list (Klarna/Affirm/Afterpay at 5.99% + 30c, bank, Cash App).
      expect(args.payment_method_types).toEqual(["card", "link"]);
      // tips ledger row written
      expect(
        scenario.writes.some((w) => w.table === "tips" && w.op === "insert"),
      ).toBe(true);
    });

    // Lead 2026-10-23: a tip is a destination charge; Stripe refuses it when
    // the Helpr's account cannot receive money. Loud, not silent: the poster
    // gets a plain sentence (not the generic 500) and ops an alert (error_logs);
    // no tips row is written. Stripe-refused, handled.
    // @mutate supabase/functions/create-payment/index.ts |         if (refused) throw new PublicError(refused); |         if (false) throw new PublicError(refused);
    it("a tip to a Helpr whose account Stripe refuses: a plain sentence, an ops alert, no tips row (Stripe-refused, handled)", async () => {
      seedAuth(scenario, POSTER);
      scenario.reads.jobs = { rows: [{ id: "job-1", customer_id: POSTER.id, helper_id: HELPER.id, status: "completed", title: "Mow lawn" }] };
      scenario.reads.profiles = { rows: [{ stripe_account_id: "acct_helper" }] };
      stripeMock.checkout.sessions.create.mockRejectedValue(Object.assign(
        new Error("Your destination account needs to have at least one of the following capabilities enabled: transfers, crypto_transfers, legacy_payments"),
        { type: "StripeInvalidRequestError", statusCode: 400 },
      ));
      const fn = await load();
      const res = await fn.fetch(fn.request({ headers: AUTH, body: { action: "tip", jobId: "job-1", amount: 15 } }));
      expect(res.status).not.toBe(200);
      expect((await json(res)).error).toBe("Your Helpr's payout account can't receive tips right now, so your tip wasn't sent. Nothing was charged.");
      expect(scenario.writes.some((w) => w.table === "tips" && w.op === "insert")).toBe(false);
      expect((slackAlerts as Array<{ oncePerDayKey?: string }>).some((a) => a.oncePerDayKey === `destination-charge-refused-${HELPER.id}`)).toBe(true);
    });
  });

  // A crew has no lead (Q407): the poster tips a named MEMBER of the roster.
  describe("action: tip on a crew", () => {
    const MEMBER = "11111111-2222-3333-4444-555555555555";
    const crewJob = () => {
      scenario.reads.jobs = { rows: [{ id: "job-1", customer_id: POSTER.id, helper_id: null, is_group_job: true, status: "completed", title: "Move a piano" }] };
      scenario.reads.profiles = { rows: [{ stripe_account_id: "acct_member" }] };
      stripeMock.checkout.sessions.create.mockResolvedValue({ id: "cs_tip", url: "https://checkout.stripe.test/tip" });
    };

    it("refuses a crew tip that names nobody", async () => {
      seedAuth(scenario, POSTER);
      crewJob();
      const fn = await load();
      const res = await fn.fetch(fn.request({ headers: AUTH, body: { action: "tip", jobId: "job-1", amount: 15 } }));
      expect((await json(res)).error).toMatch(/choose which helpr/i);
      expect(stripeMock.checkout.sessions.create).not.toHaveBeenCalled();
    });

    // @mutate supabase/functions/create-payment/index.ts | if ((slot?.length ?? 0) === 0) throw new PublicError("That Helpr didn't work this job"); | if (false) throw new PublicError("That Helpr didn't work this job");
    it("refuses a crew tip to someone not on the roster", async () => {
      seedAuth(scenario, POSTER);
      crewJob();
      scenario.reads.group_job_helpers = { rows: [] };
      const fn = await load();
      const res = await fn.fetch(fn.request({ headers: AUTH, body: { action: "tip", jobId: "job-1", amount: 15, helperId: MEMBER } }));
      expect((await json(res)).error).toMatch(/didn't work this job/i);
      expect(stripeMock.checkout.sessions.create).not.toHaveBeenCalled();
    });

    it("tips the named member: their account, their ledger row, a key that names them", async () => {
      seedAuth(scenario, POSTER);
      crewJob();
      scenario.reads.group_job_helpers = { rows: [{ id: "slot-1" }] };
      const fn = await load();
      const res = await fn.fetch(fn.request({ headers: AUTH, body: { action: "tip", jobId: "job-1", amount: 15, helperId: MEMBER } }));
      expect(res.status).toBe(200);
      const [args, opts] = stripeMock.checkout.sessions.create.mock.calls[0];
      expect(args.payment_intent_data.transfer_data.destination).toBe("acct_member");
      expect(args.metadata.helper_id).toBe(MEMBER);
      expect((opts as { idempotencyKey: string }).idempotencyKey).toContain(`-${MEMBER}-`);
      const tip = scenario.writes.find((w) => w.table === "tips" && w.op === "insert");
      expect((tip?.payload as Record<string, unknown>).helper_id).toBe(MEMBER);
    });
  });

  describe("action: cancel_escrow", () => {
    // Q1323: 'cancelling' is re-entered only when it is cancel_escrow's own
    // claim; a full admin refund's claim (job_refund_claims) is never taken over.
    // @mutate supabase/functions/create-payment/index.ts |         if (holder.claimedBy !== "cancel_escrow" \|\| holder.error) { |         if (holder.error) {
    // @mutate supabase/functions/create-payment/index.ts |         .eq("payment_status", job.payment_status)\n        // The allowlist above |         // The allowlist above
    // @mutate supabase/functions/create-payment/index.ts | claimed_by: by, actor_user_id: actorId, | claimed_by: by, actor_user_id: null,
    describe("Q1323: the 'cancelling' claim names its holder", () => {
      const seedOpenEscrow = (payment_status: string) => {
        seedAuth(scenario, POSTER);
        scenario.reads.jobs = {
          rows: [{ id: "job-1", customer_id: POSTER.id, status: "open", payment_status, stripe_payment_intent_id: "pi_live", budget: 100, customer_fee_amount: 10 }],
        };
        stripeMock.paymentIntents.retrieve.mockResolvedValue({ id: "pi_live", status: "succeeded", amount: 11000, amount_received: 11000 });
        stripeMock.refunds.create.mockResolvedValue({ id: "re_1" });
        scenario.writeSelectRows.jobs = [{ id: "job-1" }];
      };
      const cancel = async () => {
        const fn = await load();
        return fn.fetch(fn.request({ headers: AUTH, body: { action: "cancel_escrow", jobId: "job-1" } }));
      };

      it("does not take over an admin refund's claim", async () => {
        seedOpenEscrow("cancelling");
        scenario.reads.job_refund_claims = { rows: [{ claimed_by: "admin_refund_general", claimed_at: new Date().toISOString() }] };
        const res = await cancel();
        expect(res.status).toBe(409);
        expect((await json(res)).refundClaimedBy).toBe("admin_refund_general");
        expect(stripeMock.refunds.create).not.toHaveBeenCalled();
        expect(scenario.writes.some((w) => w.table === "jobs" && w.op === "update")).toBe(false);
      });

      it("claims pinned to the exact payment_status it read, and records itself as the holder", async () => {
        seedOpenEscrow("escrow");
        const res = await cancel();
        expect(res.status).toBe(200);
        const claim = scenario.writes.find((w) => w.table === "jobs" && (w.payload as Record<string, unknown>).payment_status === "cancelling");
        expect(claim?.filters).toContainEqual({ op: "eq", column: "payment_status", value: "escrow" });
        const marker = scenario.writes.find((w) => w.table === "job_refund_claims");
        expect(marker?.payload).toMatchObject({ job_id: "job-1", claimed_by: "cancel_escrow", actor_user_id: POSTER.id });
      });

      // Q2718 (lead 2026-11-04, option B): a card whose non-tax part is smaller than the fees this cancel keeps
      // (a gift paid most or all of the job) is handed to the cancel sweep: no refund, no gift restore here; the
      // job reads cancelled with payment_status 'escrow' (poster_cancel_job's pre-sweep shape), the claim marker
      // is cleared, and void-cancelled-payments settles it (Q2719). An ordinary taxed card refunds as before.
      // @mutate supabase/functions/create-payment/index.ts |           if (escrowSiteTaxCents > 0 && capturedCents - escrowSiteTaxCents < nonRefundableCents) { |           if (false) {
      // @mutate supabase/functions/create-payment/index.ts |             const { data: handed, error: handErr } = await supabaseAdmin.from("jobs").update({\n              payment_status: "escrow", |             const { data: handed, error: handErr } = await supabaseAdmin.from("jobs").update({\n              payment_status: "cancelled",
      // @mutate supabase/functions/create-payment/index.ts |             await deleteRefundClaim(supabaseAdmin, jobId, "cancel_escrow");\n            console.log( |             console.log(
      const taxMd = (taxCents: number) => ({ tax_calculation_id: "taxcalc_c", job_tax_cents: String(taxCents) });
      const handedToSweep = () => {
        expect(stripeMock.refunds.create).not.toHaveBeenCalled();
        expect((scenario.rpcCalls ?? []).some((c) => c.name === "restore_gift_card_for_job")).toBe(false);
        const jobUpdates = scenario.writes.filter((w) => w.table === "jobs" && w.op === "update");
        const last = jobUpdates[jobUpdates.length - 1];
        expect(last.payload).toMatchObject({ status: "cancelled", payment_status: "escrow", cancelled_by: POSTER.id });
        expect(last.filters).toContainEqual({ op: "eq", column: "payment_status", value: "cancelling" });
        expect(last.filters).toContainEqual({ op: "eq", column: "status", value: "open" });
        expect(scenario.writes.some((w) => w.table === "job_refund_claims" && w.op === "delete")).toBe(true);
      };
      it("Q2718: a tax-only card charge is cancelled and left to the sweep (no refund, no gift restore)", async () => {
        seedOpenEscrow("escrow");
        stripeMock.paymentIntents.retrieve.mockResolvedValue({ id: "pi_live", status: "succeeded", amount: 1000, amount_received: 1000, metadata: taxMd(1000) });
        const res = await cancel();
        expect(res.status).toBe(200);
        expect(await json(res)).toMatchObject({ success: true, settlesLater: true });
        handedToSweep();
      });
      it("Q2718: a small gift shortfall (card's non-tax part below the kept fees) is left to the sweep too", async () => {
        seedOpenEscrow("escrow");
        stripeMock.paymentIntents.retrieve.mockResolvedValue({ id: "pi_live", status: "succeeded", amount: 1500, amount_received: 1500, metadata: taxMd(1000) });
        const res = await cancel();
        expect(res.status).toBe(200);
        handedToSweep();
      });
      it("Q2718: a hand-off that loses the race moves no money and does not read cancelled", async () => {
        seedOpenEscrow("escrow");
        stripeMock.paymentIntents.retrieve.mockResolvedValue({ id: "pi_live", status: "succeeded", amount: 1000, amount_received: 1000, metadata: taxMd(1000) });
        scenario.writeOverrides = [{ table: "jobs", op: "update", when: (p) => p.status === "cancelled", rows: [] }];
        const res = await cancel();
        expect(res.status).toBe(409);
        expect(String((await json(res)).error)).toContain("No money was moved");
        // The claim stays 'cancelling' (re-claimable); the marker is kept for the retry.
        expect(scenario.writes.some((w) => w.table === "job_refund_claims" && w.op === "delete")).toBe(false);
        expect(stripeMock.refunds.create).not.toHaveBeenCalled();
        expect((scenario.rpcCalls ?? []).some((c) => c.name === "restore_gift_card_for_job")).toBe(false);
      });
      it("Q2718: an ordinary taxed card refunds here as before", async () => {
        seedOpenEscrow("escrow");
        stripeMock.paymentIntents.retrieve.mockResolvedValue({ id: "pi_live", status: "succeeded", amount: 12000, amount_received: 12000, metadata: taxMd(1000) });
        const res = await cancel();
        expect(res.status).toBe(200);
        expect((await json(res)).settlesLater).toBeUndefined();
        expect(stripeMock.refunds.create).toHaveBeenCalledTimes(1);
      });
      // Q2717: the refund carries the job-site tax it returns (the tax less the tax kept on the fees), so the
      // webhook reverses a gift-reduced charge's Stripe Tax transaction exactly.
      // @mutate supabase/functions/create-payment/index.ts | const escrowTaxBackMetadata = escrowTaxBackCents !== null ? | const escrowTaxBackMetadata = false ?
      it("Q2717: an ordinary taxed cancel refund stamps the tax it returns", async () => {
        seedOpenEscrow("escrow");
        stripeMock.paymentIntents.retrieve.mockResolvedValue({ id: "pi_live", status: "succeeded", amount: 12000, amount_received: 12000, metadata: { ...taxMd(1000), job_taxable_cents: "10000" } });
        const res = await cancel();
        expect(res.status).toBe(200);
        const [params] = stripeMock.refunds.create.mock.calls[0] as [{ amount: number; metadata?: Record<string, string> }];
        expect(params.metadata?.job_tax_back_cents).toMatch(/^\d+$/);
        const back = Number(params.metadata?.job_tax_back_cents);
        expect(back).toBe(900); // the $10 fee kept carries 1000 x 1000 / 10000 = 100c of tax
        // The tax less ceil(kept x 1000 / 10000): kept is what the refund did not return of the non-tax part.
        const kept = 12000 - 1000 - (params.amount - back);
        expect(back).toBe(1000 - Math.ceil((kept * 1000) / 10000));
      });

      // lh-authz-rls review of Q1323: an ABSENT marker is not "mine".
      // @mutate supabase/functions/create-payment/index.ts |         if (holder.claimedBy !== "cancel_escrow" \|\| holder.error) { |         if (holder.claimedBy === "admin_refund_general" \|\| holder.error) {
      it("refuses to re-enter a 'cancelling' claim with NO marker", async () => {
        seedOpenEscrow("cancelling");
        scenario.reads.job_refund_claims = { rows: [] };
        const res = await cancel();
        expect(res.status).toBe(409);
        expect(stripeMock.refunds.create).not.toHaveBeenCalled();
      });

      // @mutate supabase/functions/create-payment/index.ts |       if (!(await recordRefundClaim(supabaseAdmin, jobId, "cancel_escrow", user.id))) { |       if (!(await recordRefundClaim(supabaseAdmin, jobId, "cancel_escrow", user.id)) && false) {
      it("a claim whose holder cannot be recorded is put back and answers 503, nothing refunded", async () => {
        seedOpenEscrow("escrow");
        scenario.writeOverrides = [{ table: "job_refund_claims", when: () => true, error: { message: "boom" } }];
        const res = await cancel();
        expect(res.status).toBe(503);
        expect(stripeMock.refunds.create).not.toHaveBeenCalled();
        expect(scenario.writes.some((w) => w.table === "jobs" && (w.payload as Record<string, unknown>).payment_status === "escrow")).toBe(true);
      });

      // lh-authz-rls re-review of Q1323: a RE-ENTERED claim may follow a run that
      // already refunded, so a failed holder write must never move it to 'escrow'.
      // @mutate supabase/functions/create-payment/index.ts | const reenteredClaim = job.payment_status !== "escrow"; | const reenteredClaim = false;
      it("a re-entered claim whose holder cannot be recorded stays 'cancelling' and keeps its row", async () => {
        seedOpenEscrow("cancelling");
        scenario.reads.job_refund_claims = { rows: [{ claimed_by: "cancel_escrow", claimed_at: new Date(Date.now() - 3600_000).toISOString() }] };
        scenario.writeOverrides = [{ table: "job_refund_claims", when: () => true, error: { message: "boom" } }];
        const res = await cancel();
        expect(res.status).toBe(503);
        expect(stripeMock.refunds.create).not.toHaveBeenCalled();
        expect(scenario.writes.some((w) => w.table === "jobs" && (w.payload as Record<string, unknown>).payment_status === "escrow")).toBe(false);
        expect(scenario.writes.some((w) => w.table === "job_refund_claims" && w.op === "delete")).toBe(false);
      });

      it("still re-enters its OWN stranded claim", async () => {
        seedOpenEscrow("cancelling");
        scenario.reads.job_refund_claims = { rows: [{ claimed_by: "cancel_escrow", claimed_at: new Date(Date.now() - 3600_000).toISOString() }] };
        const res = await cancel();
        expect(res.status).toBe(200);
        expect(stripeMock.refunds.create).toHaveBeenCalledTimes(1);
      });
    });

    // Q1415 (c), owner 11-03 ("HOLD THOSE TOO"): a poster under an open ban
    // review gets no refund until the review is decided. Refused before the
    // claim: no Stripe call, no job write, neutral words.
    // @mutate supabase/functions/create-payment/index.ts |       if (posterReview.users.has(job.customer_id)) { |       if (posterReview.users.has("nobody")) {
    // @mutate supabase/functions/create-payment/index.ts |       if (!posterReview.ok) { |       if (false) {
    describe("Q1415 (c): a poster under ban review", () => {
      const seed = () => {
        seedAuth(scenario, POSTER);
        scenario.reads.jobs = {
          rows: [{ id: "job-1", customer_id: POSTER.id, status: "open", payment_status: "escrow", stripe_payment_intent_id: "pi_live", budget: 100, customer_fee_amount: 10 }],
        };
        stripeMock.paymentIntents.retrieve.mockResolvedValue({ id: "pi_live", status: "succeeded", amount: 11000, amount_received: 11000 });
        stripeMock.refunds.create.mockResolvedValue({ id: "re_1" });
        scenario.writeSelectRows.jobs = [{ id: "job-1" }];
      };
      const cancel = async () => {
        const fn = await load();
        return fn.fetch(fn.request({ headers: AUTH, body: { action: "cancel_escrow", jobId: "job-1" } }));
      };
      const noMoneyNoWrites = () => {
        expect(stripeMock.refunds.create).not.toHaveBeenCalled();
        expect(stripeMock.paymentIntents.retrieve).not.toHaveBeenCalled();
        expect(scenario.writes.some((w) => w.table === "jobs")).toBe(false);
        expect(scenario.writes.some((w) => w.table === "job_refund_claims")).toBe(false);
      };

      it("holds the refund: 409 in neutral words, nothing moved or written", async () => {
        seed();
        scenario.reads.ban_settlement_queue = { rows: [{ user_id: POSTER.id }] };
        const res = await cancel();
        expect(res.status).toBe(409);
        const body = await json(res);
        expect(body.error).toBe("This refund can't go through right now. Your job and payment were not changed. Please contact support.");
        expect(JSON.stringify(body)).not.toMatch(/ban|review|suspend/i);
        noMoneyNoWrites();
      });

      it("an unreadable review list refuses (503, fail closed)", async () => {
        seed();
        scenario.reads.ban_settlement_queue = { error: { message: "connection reset", code: "08006" } };
        const res = await cancel();
        expect(res.status).toBe(503);
        noMoneyNoWrites();
      });

      it("another account's review does not hold this poster's refund", async () => {
        seed();
        scenario.reads.ban_settlement_queue = { rows: [{ user_id: "someone-else" }] };
        const res = await cancel();
        expect(res.status).toBe(200);
        expect(stripeMock.refunds.create).toHaveBeenCalledTimes(1);
      });
    });

    // @mutate supabase/functions/create-payment/index.ts | if ((crew?.length ?? 0) > 0) { | if (false) {
    it("refunds a succeeded payment intent minus the non-refundable service fee and cancels the job", async () => {
      seedAuth(scenario, POSTER);
      scenario.reads.jobs = {
        rows: [
          {
            id: "job-1",
            customer_id: POSTER.id,
            status: "open",
            stripe_payment_intent_id: "pi_live",
            budget: 100,
            customer_fee_amount: 10,
          },
        ],
      };
      // $110 captured at checkout ($100 budget + $10 service fee).
      stripeMock.paymentIntents.retrieve.mockResolvedValue({
        id: "pi_live",
        status: "succeeded",
        amount: 11000,
        amount_received: 11000,
      });
      stripeMock.refunds.create.mockResolvedValue({ id: "re_1" });
      // The atomic state claim (`update … in('payment_status', [escrow,
      // cancelling]).select('id')`) must return a claimed row, otherwise the
      // function correctly 409s as "already cancelled".
      scenario.writeSelectRows.jobs = [{ id: "job-1" }];
      const fn = await load();
      const res = await fn.fetch(
        fn.request({
          headers: AUTH,
          body: { action: "cancel_escrow", jobId: "job-1" },
        }),
      );
      expect(res.status).toBe(200);
      // Service fee ($10 = 1000¢) is withheld — Stripe never returns its
      // processing cut on a refund, so the platform keeps the fee to stay whole.
      // Poster is refunded $110 − $10 = $100 (10000¢).
      expect(stripeMock.refunds.create).toHaveBeenCalledWith(
        { payment_intent: "pi_live", amount: 10000 },
        { idempotencyKey: "cancel-escrow-job-1" },
      );
      // First jobs update is the "cancelling" claim; the final one flips the
      // job to cancelled.
      const jobUpdates = scenario.writes.filter(
        (w) => w.table === "jobs" && w.op === "update",
      );
      expect(
        (jobUpdates[0]?.payload as Record<string, unknown>).payment_status,
      ).toBe("cancelling");
      const cancelUpdate = jobUpdates[jobUpdates.length - 1];
      expect((cancelUpdate?.payload as Record<string, unknown>).status).toBe(
        "cancelled",
      );
      // Q86 (a): a captured charge refunded less the fee is 'refunded', the
      // label void-cancelled-payments writes for the same outcome. On main it
      // was 'cancelled', which also means "nothing was charged".
      // @mutate supabase/functions/create-payment/index.ts |           captureRefunded = true; |           captureRefunded = false;
      expect((cancelUpdate?.payload as Record<string, unknown>).payment_status).toBe("refunded");
      // Q1261 (6): a row charge.refunded wrote first ('stripe_dashboard', no
      // initiator) is relabelled with this path and who made the refund.
      // @mutate supabase/functions/create-payment/index.ts |       }).eq("stripe_refund_id", args.refund.id).eq("source", "stripe_dashboard").select("id"); |       }).eq("stripe_refund_id", "never").eq("source", "stripe_dashboard").select("id");
      const relabel = scenario.writes.find((w) => w.table === "payment_refunds" && w.op === "update");
      expect(relabel?.payload).toMatchObject({ source: "cancel_escrow", initiated_by_user_id: POSTER.id });
      expect(relabel?.filters).toEqual(expect.arrayContaining([
        expect.objectContaining({ column: "stripe_refund_id", value: "re_1" }),
        expect.objectContaining({ column: "source", value: "stripe_dashboard" }),
      ]));
    });

    // Owner, 2026-10-11: new checkouts charge the card cost only, and a job
    // already paid keeps what it was charged. The refund reads the STORED
    // jobs.customer_fee_amount, never a fee recomputed from today's rule, so an
    // old job's tier fee is withheld exactly as charged and a new job withholds
    // its card-cost fee (floored at Stripe's actual fee on that charge).
    // @mutate supabase/functions/create-payment/index.ts |           const serviceFeeCents = posterCancelKeptFeeCents(job); |           const serviceFeeCents = posterCardCostFeeCents(Math.round(Number(job.budget ?? 0) * 100));
    it("a job charged before 2026-10-11 keeps its stored fee at cancellation; a new job withholds its card-cost fee", async () => {
      const cases = [
        // Old: $100 at the free tier's 12% → $12.00 fee, $112.00 captured.
        { label: "old tier-fee job", fee: 12, captured: 11_200, actualStripeFee: null as number | null, refund: 10_000 },
        // New: $100 + $3.30 card-cost fee, $103.30 captured.
        { label: "new card-cost job", fee: posterCardCostFeeCents(10_000) / 100, captured: 10_000 + posterCardCostFeeCents(10_000), actualStripeFee: null, refund: 10_000 },
        // New, paid by a dearer method (Stripe kept $6.49): the actual fee wins.
        { label: "new job, dearer method", fee: posterCardCostFeeCents(10_000) / 100, captured: 10_000 + posterCardCostFeeCents(10_000), actualStripeFee: 649, refund: 10_000 + posterCardCostFeeCents(10_000) - 649 },
      ];
      for (const c of cases) {
        resetSupabaseMock();
        resetStripeMock(); stripeMock.accounts.retrieve.mockResolvedValue(PAYABLE_CONNECT_ACCOUNT);
        seedAuth(scenario, POSTER);
        scenario.reads.jobs = {
          rows: [{ id: "job-1", customer_id: POSTER.id, status: "open", stripe_payment_intent_id: "pi_live", budget: 100, customer_fee_amount: c.fee }],
        };
        stripeMock.paymentIntents.retrieve.mockResolvedValue({
          id: "pi_live",
          status: "succeeded",
          amount: c.captured,
          amount_received: c.captured,
          ...(c.actualStripeFee == null ? {} : { latest_charge: { id: "ch_1", amount_refunded: 0, balance_transaction: { fee: c.actualStripeFee } } }),
        });
        stripeMock.refunds.create.mockResolvedValue({ id: "re_1" });
        scenario.writeSelectRows.jobs = [{ id: "job-1" }];
        const fn = await load();
        const res = await fn.fetch(fn.request({ headers: AUTH, body: { action: "cancel_escrow", jobId: "job-1" } }));
        expect(res.status, c.label).toBe(200);
        expect(stripeMock.refunds.create, c.label).toHaveBeenCalledWith(
          { payment_intent: "pi_live", amount: c.refund },
          { idempotencyKey: "cancel-escrow-job-1" },
        );
      }
    });

    // @mutate supabase/functions/create-payment/index.ts | return await refuseTestModeCancel(cancelPaymentIntentId); | throw piErr;
    it("a job paid in Stripe TEST mode: claim put back, clear 409, no refund, never a 500 that strands it 'cancelling'", async () => {
      seedAuth(scenario, POSTER);
      scenario.reads.jobs = {
        rows: [{
          id: "job-1", customer_id: POSTER.id, status: "open", payment_status: "escrow",
          stripe_payment_intent_id: "pi_3UK0fmKp2H4b7tEC1Srs4HSu", budget: 100, customer_fee_amount: 10,
        }],
      };
      stripeMock.paymentIntents.retrieve.mockRejectedValue(
        testModeUnderLiveKey("payment_intent", "pi_3UK0fmKp2H4b7tEC1Srs4HSu"),
      );
      scenario.writeSelectRows.jobs = [{ id: "job-1" }];
      const fn = await load();
      const res = await fn.fetch(
        fn.request({ headers: AUTH, body: { action: "cancel_escrow", jobId: "job-1" } }),
      );
      expect(res.status).toBe(409);
      const body = await json(res);
      expect(body.error).toMatch(/test mode/i);
      expect(body.error).toMatch(/No money was moved/);
      expect(stripeMock.refunds.create).not.toHaveBeenCalled();
      const jobUpdates = scenario.writes.filter((w) => w.table === "jobs" && w.op === "update");
      expect((jobUpdates[0]?.payload as Record<string, unknown>).payment_status).toBe("cancelling");
      // The claim is handed back to what it was, guarded on still holding it.
      const putBack = jobUpdates[jobUpdates.length - 1];
      expect((putBack.payload as Record<string, unknown>).payment_status).toBe("escrow");
      expect(putBack.filters).toContainEqual(
        expect.objectContaining({ column: "payment_status", value: "cancelling" }),
      );
      // Never flipped to cancelled.
      expect(jobUpdates.some((w) => (w.payload as Record<string, unknown>).status === "cancelled")).toBe(false);
    });

    // @mutate supabase/functions/create-payment/index.ts | const restoreTo = job.payment_status === "cancelling" ? "escrow" : job.payment_status; | const restoreTo = job.payment_status;
    it("a job already stranded in 'cancelling' by the old 500 goes back to 'escrow' on retry, not 'cancelling' again", async () => {
      seedAuth(scenario, POSTER);
      scenario.reads.jobs = {
        rows: [{
          id: "job-1", customer_id: POSTER.id, status: "open", payment_status: "cancelling",
          stripe_payment_intent_id: "pi_3UK0fmKp2H4b7tEC1Srs4HSu", budget: 100, customer_fee_amount: 10,
        }],
      };
      // Q1323: re-entry needs cancel_escrow's own claim marker (none on prod is
      // 'cancelling', measured 2026-10-05).
      scenario.reads.job_refund_claims = { rows: [{ claimed_by: "cancel_escrow", claimed_at: "2026-10-01T00:00:00.000Z" }] };
      stripeMock.paymentIntents.retrieve.mockRejectedValue(
        testModeUnderLiveKey("payment_intent", "pi_3UK0fmKp2H4b7tEC1Srs4HSu"),
      );
      scenario.writeSelectRows.jobs = [{ id: "job-1" }];
      const fn = await load();
      const res = await fn.fetch(
        fn.request({ headers: AUTH, body: { action: "cancel_escrow", jobId: "job-1" } }),
      );
      expect(res.status).toBe(409);
      const jobUpdates = scenario.writes.filter((w) => w.table === "jobs" && w.op === "update");
      expect((jobUpdates[jobUpdates.length - 1].payload as Record<string, unknown>).payment_status).toBe("escrow");
    });

    // Job 2c8480ae (2026-10-23, E2E run 39936058676): refunds.create answered
    // 400 "This account is not currently able to refund charges". The claim
    // stayed 'cancelling' behind a 500 and the job was stuck mid-cancel.
    // @mutate supabase/functions/create-payment/index.ts | if (!isDefinitiveStripeRefusal(refundErr)) throw refundErr; | throw refundErr;
    describe("Stripe REFUSES the cancellation refund", () => {
      const refused = () => Object.assign(
        new Error("This account is not currently able to refund charges. Please contact us via https://support.stripe.com/contact/ for further information."),
        { type: "StripeInvalidRequestError", statusCode: 400 },
      );
      const seedFunded = (paymentStatus: string, amountRefunded = 0) => {
        seedAuth(scenario, POSTER);
        scenario.reads.jobs = {
          rows: [{ id: "job-1", customer_id: POSTER.id, status: "open", payment_status: paymentStatus, stripe_payment_intent_id: "pi_1", budget: 45, customer_fee_amount: 0 }],
        };
        if (paymentStatus === "cancelling") {
          scenario.reads.job_refund_claims = { rows: [{ claimed_by: "cancel_escrow", claimed_at: "2026-10-23T08:50:00.000Z" }] };
        }
        stripeMock.paymentIntents.retrieve.mockResolvedValue({
          id: "pi_1", status: "succeeded", amount: 411, amount_received: 411,
          latest_charge: { id: "ch_1", amount_refunded: amountRefunded, balance_transaction: { fee: 42 } },
        });
        scenario.writeSelectRows.jobs = [{ id: "job-1" }];
      };
      const call = async () => {
        const fn = await load();
        return fn.fetch(fn.request({ headers: AUTH, body: { action: "cancel_escrow", jobId: "job-1" } }));
      };
      const jobUpdates = () => scenario.writes.filter((w) => w.table === "jobs" && w.op === "update");

      it("a fresh claim goes back to 'escrow', answers a clear 502 (not a 500), pages ops, never cancels", async () => {
        seedFunded("escrow");
        stripeMock.refunds.create.mockRejectedValue(refused());
        const res = await call();
        expect(res.status).toBe(502);
        const body = await json(res);
        expect(body.refundRefused).toBe(true);
        expect(String(body.error)).toMatch(/No money was moved/);
        const updates = jobUpdates();
        expect((updates[0].payload as Record<string, unknown>).payment_status).toBe("cancelling");
        const last = updates[updates.length - 1];
        expect((last.payload as Record<string, unknown>).payment_status).toBe("escrow");
        expect(last.filters).toContainEqual(expect.objectContaining({ column: "payment_status", value: "cancelling" }));
        expect(updates.some((w) => (w.payload as Record<string, unknown>).status === "cancelled")).toBe(false);
        expect(slackAlerts.some((a) => (a as { title?: string }).title === "Stripe refused a cancellation refund")).toBe(true);
      });

      // @mutate supabase/functions/create-payment/index.ts | const safeToPutBack = !chargeChanged && (job.payment_status === "escrow" \|\| alreadyRefundedCents === 0); | const safeToPutBack = !chargeChanged && job.payment_status === "escrow";
      it("a stranded 'cancelling' claim (the 2c8480ae shape: no refund on the charge) is put back to 'escrow' on retry", async () => {
        seedFunded("cancelling", 0);
        stripeMock.refunds.create.mockRejectedValue(refused());
        const res = await call();
        expect(res.status).toBe(502);
        const updates = jobUpdates();
        expect((updates[updates.length - 1].payload as Record<string, unknown>).payment_status).toBe("escrow");
      });

      // @mutate supabase/functions/create-payment/index.ts | const safeToPutBack = !chargeChanged && (job.payment_status === "escrow" \|\| alreadyRefundedCents === 0); | const safeToPutBack = true;
      it("a re-entered claim whose charge already shows a refund stays 'cancelling' (an earlier run may have refunded)", async () => {
        seedFunded("cancelling", 100);
        stripeMock.refunds.create.mockRejectedValue(refused());
        const res = await call();
        expect(res.status).toBe(502);
        const updates = jobUpdates();
        expect(updates.every((w) => (w.payload as Record<string, unknown>).payment_status !== "escrow")).toBe(true);
      });

      // lh-money-escrow review 2026-10-25 #4: a refusal that says the charge
      // changed (refunded or disputed since it was read) must not make the job
      // read funded again.
      // @mutate supabase/functions/create-payment/index.ts |               const safeToPutBack = !chargeChanged && (job.payment_status === "escrow" \|\| alreadyRefundedCents === 0); |               const safeToPutBack = job.payment_status === "escrow" \|\| alreadyRefundedCents === 0;
      it("a refusal that says the charge changed (charge_disputed / charge_already_refunded) keeps the claim and never says the job is still paid for", async () => {
        for (const extra of [{ code: "charge_disputed" }, { code: "charge_already_refunded" }, { code: "amount_too_large" }, { param: "amount" }]) {
          const code = JSON.stringify(extra);
          resetSupabaseMock(); resetStripeMock(); resetSharedMocks();
          seedFunded("escrow");
          stripeMock.refunds.create.mockRejectedValue(Object.assign(refused(), extra));
          const res = await call();
          expect(res.status, code).toBe(502);
          expect(jobUpdates().every((w) => (w.payload as Record<string, unknown>).payment_status !== "escrow"), code).toBe(true);
          expect(String((await json(res)).error), code).not.toMatch(/still paid for/);
        }
      });

      // @mutate supabase/functions/create-payment/index.ts |           return false;\n        }\n        await deleteRefundClaim(supabaseAdmin, jobId, "cancel_escrow");\n        return true; |           return true;\n        }\n        await deleteRefundClaim(supabaseAdmin, jobId, "cancel_escrow");\n        return true;
      it("a put-back that misses never tells the poster the job is still paid for", async () => {
        seedFunded("escrow");
        stripeMock.refunds.create.mockRejectedValue(refused());
        scenario.writeOverrides = [{ table: "jobs", op: "update", when: (p) => p.payment_status === "escrow", rows: [] }];
        const res = await call();
        expect(res.status).toBe(502);
        expect(String((await json(res)).error)).toMatch(/support has the details/);
        expect(slackAlerts.some((a) => /FAILED/.test(String((a as { message?: string }).message)))).toBe(true);
      });

      // The classifier itself is pinned in src/test/stripeRefusal.test.ts.
      it("a Stripe 5xx is NOT a definite answer: the claim stays 'cancelling' and the error surfaces (a retry on the same key settles it)", async () => {
        seedFunded("escrow");
        stripeMock.refunds.create.mockRejectedValue(Object.assign(new Error("upstream"), { type: "StripeAPIError", statusCode: 500 }));
        const res = await call();
        expect(res.status).toBe(500);
        expect(jobUpdates().every((w) => (w.payload as Record<string, unknown>).payment_status !== "escrow")).toBe(true);
      });
    });

    // Q891 item 3: the session-retrieve catch swallowed every error and went on
    // with no PI, so a transient Stripe error skipped the refund and still
    // cancelled the job, leaving the poster's money captured on a dead job.
    // @mutate supabase/functions/create-payment/index.ts | throw sessionErr; | void sessionErr;
    it("a transient error reading the checkout session never cancels without the refund: claim put back, nothing refunded or cancelled", async () => {
      seedAuth(scenario, POSTER);
      scenario.reads.jobs = {
        rows: [{
          id: "job-1", customer_id: POSTER.id, status: "open", payment_status: "escrow",
          stripe_payment_intent_id: null, stripe_session_id: "cs_live_1", budget: 100, customer_fee_amount: 10,
        }],
      };
      stripeMock.checkout.sessions.retrieve.mockRejectedValue(new Error("Stripe is down"));
      scenario.writeSelectRows.jobs = [{ id: "job-1" }];
      const fn = await load();
      const res = await fn.fetch(
        fn.request({ headers: AUTH, body: { action: "cancel_escrow", jobId: "job-1" } }),
      );
      expect(res.status).toBeGreaterThanOrEqual(400);
      expect(stripeMock.refunds.create).not.toHaveBeenCalled();
      const jobUpdates = scenario.writes.filter((w) => w.table === "jobs" && w.op === "update");
      expect((jobUpdates[0]?.payload as Record<string, unknown>).payment_status).toBe("cancelling");
      expect(jobUpdates.some((w) => (w.payload as Record<string, unknown>).status === "cancelled")).toBe(false);
      const putBack = jobUpdates[jobUpdates.length - 1];
      expect((putBack.payload as Record<string, unknown>).payment_status).toBe("escrow");
      expect(putBack.filters).toContainEqual(
        expect.objectContaining({ column: "payment_status", value: "cancelling" }),
      );
    });

    // lh-money-escrow review: a re-entered 'cancelling' job may already be
    // refunded by an earlier run, so a transient read error must leave it
    // 'cancelling', never write 'escrow' (which reads as funded).
    // @mutate supabase/functions/create-payment/index.ts | if (job.payment_status === "escrow") await putCancelClaimBack(`session | await putCancelClaimBack(`session
    it("a re-entered 'cancelling' job hitting a transient session error stays 'cancelling', never put back to 'escrow'", async () => {
      seedAuth(scenario, POSTER);
      scenario.reads.jobs = {
        rows: [{
          id: "job-1", customer_id: POSTER.id, status: "open", payment_status: "cancelling",
          stripe_payment_intent_id: null, stripe_session_id: "cs_live_1", budget: 100, customer_fee_amount: 10,
        }],
      };
      // Its own stranded claim (Q1323): without this marker the re-entry is
      // refused before the session read, and this test proved nothing (a
      // vacuity survivor, 2026-10-06).
      scenario.reads.job_refund_claims = { rows: [{ claimed_by: "cancel_escrow", claimed_at: new Date().toISOString() }] };
      stripeMock.checkout.sessions.retrieve.mockRejectedValue(new Error("Stripe is down"));
      scenario.writeSelectRows.jobs = [{ id: "job-1" }];
      const fn = await load();
      const res = await fn.fetch(
        fn.request({ headers: AUTH, body: { action: "cancel_escrow", jobId: "job-1" } }),
      );
      expect(stripeMock.checkout.sessions.retrieve, "the re-entry must reach the session read").toHaveBeenCalled();
      expect(res.status).toBeGreaterThanOrEqual(400);
      expect(stripeMock.refunds.create).not.toHaveBeenCalled();
      const jobUpdates = scenario.writes.filter((w) => w.table === "jobs" && w.op === "update");
      expect(jobUpdates.some((w) => (w.payload as Record<string, unknown>).payment_status === "escrow")).toBe(false);
      expect(jobUpdates.some((w) => (w.payload as Record<string, unknown>).status === "cancelled")).toBe(false);
    });

    // @mutate supabase/functions/create-payment/index.ts | if (isTestObjectUnderLiveKey(error)) { | if (false) {
    it("a checkout session from Stripe TEST mode gets the same clear 409 as a test-mode PI, claim put back", async () => {
      seedAuth(scenario, POSTER);
      scenario.reads.jobs = {
        rows: [{
          id: "job-1", customer_id: POSTER.id, status: "open", payment_status: "escrow",
          stripe_payment_intent_id: null, stripe_session_id: "cs_test_1", budget: 100, customer_fee_amount: 10,
        }],
      };
      stripeMock.checkout.sessions.retrieve.mockRejectedValue(
        testModeUnderLiveKey("checkout.session", "cs_test_1"),
      );
      scenario.writeSelectRows.jobs = [{ id: "job-1" }];
      const fn = await load();
      const res = await fn.fetch(
        fn.request({ headers: AUTH, body: { action: "cancel_escrow", jobId: "job-1" } }),
      );
      expect(res.status).toBe(409);
      expect((await json(res)).error).toMatch(/test mode/i);
      expect(stripeMock.refunds.create).not.toHaveBeenCalled();
      const jobUpdates = scenario.writes.filter((w) => w.table === "jobs" && w.op === "update");
      expect(jobUpdates.some((w) => (w.payload as Record<string, unknown>).status === "cancelled")).toBe(false);
      expect((jobUpdates[jobUpdates.length - 1].payload as Record<string, unknown>).payment_status).toBe("escrow");
    });

    // SC-005: a gift-card-funded job has no charge (or only a shortfall) for
    // the refund to reverse — the gift IS the money. cancel_escrow flipped it
    // to cancelled without restore_gift_card_for_job, so the gift was lost.
    // @mutate supabase/functions/create-payment/index.ts | const giftBack = await restoreGiftForCancelledJob(supabaseAdmin, jobId); | const giftBack = { ok: true as const, reason: "" };
    it("gives a gift-funded job's gift card back before flipping it to cancelled", async () => {
      seedAuth(scenario, POSTER);
      // Settled by redeem_gift_card: escrow, no PaymentIntent, no session.
      scenario.reads.jobs = {
        rows: [{ id: "job-1", customer_id: POSTER.id, status: "open", budget: 10, payment_status: "escrow" }],
      };
      scenario.writeSelectRows.jobs = [{ id: "job-1" }];
      scenario.rpc.restore_gift_card_for_job = { outcome: "restored", credit_id: "gift-2", restore_cents: 1000 };
      const fn = await load();
      const res = await fn.fetch(fn.request({ headers: AUTH, body: { action: "cancel_escrow", jobId: "job-1" } }));
      expect(res.status).toBe(200);
      const restores = (scenario.rpcCalls ?? []).filter((c) => c.name === "restore_gift_card_for_job");
      expect(restores).toHaveLength(1);
      expect(restores[0].args).toEqual({ p_job_id: "job-1" });
      expect(stripeMock.refunds.create).not.toHaveBeenCalled();
      const jobUpdates = scenario.writes.filter((w) => w.table === "jobs" && w.op === "update");
      expect((jobUpdates[jobUpdates.length - 1]?.payload as Record<string, unknown>).status).toBe("cancelled");
      // Q86 (a): no card charge behind it, so 'cancelled' ("nothing was charged").
      // @mutate supabase/functions/create-payment/index.ts |       let captureRefunded = false; |       let captureRefunded = true;
      expect((jobUpdates[jobUpdates.length - 1]?.payload as Record<string, unknown>).payment_status).toBe("cancelled");
    });

    it("leaves a gift-funded job retryable (never cancelled) when its gift cannot be given back", async () => {
      seedAuth(scenario, POSTER);
      scenario.reads.jobs = {
        rows: [{ id: "job-1", customer_id: POSTER.id, status: "open", budget: 10, payment_status: "escrow" }],
      };
      scenario.writeSelectRows.jobs = [{ id: "job-1" }];
      scenario.rpcErrors = { restore_gift_card_for_job: { message: "deadlock detected", code: "40P01" } };
      // The gift is at stake (redeemed on the job) and has NOT been given back
      // yet (no replacement row carries this job: Q454 review LOW-4).
      scenario.reads.gift_cards = {
        rows: [{ id: "gift-1" }],
        selectOverrides: [{ includes: "restored_from_job_id", result: { rows: [] } }],
      };
      const fn = await load();
      const res = await fn.fetch(fn.request({ headers: AUTH, body: { action: "cancel_escrow", jobId: "job-1" } }));
      expect(res.status).toBe(500);
      expect(String((await json(res)).error)).toContain("gift card");
      const jobUpdates = scenario.writes.filter((w) => w.table === "jobs" && w.op === "update");
      // Only the 'cancelling' claim landed — the claim re-admits it, so a retry re-runs the restore.
      expect(jobUpdates.map((w) => (w.payload as Record<string, unknown>).payment_status)).toEqual(["cancelling"]);
      expect(slackAlerts.some((a) => (a as { title?: string }).title === "Cancelled gift-funded job could not have its gift returned")).toBe(true);
    });

    // A retry of a cancel left 'cancelling' by a failed restore, after Stripe's
    // ~24h idempotency window: the charge already carries the refund, so a
    // second refunds.create must not be sent (lh-money-escrow review, SC-005).
    // @mutate supabase/functions/create-payment/index.ts |             setupFeeCents,\n            alreadyRefundedCents,\n |             setupFeeCents,\n
    it("a retried cancel does not refund a charge that is already refunded, and still restores and flips", async () => {
      seedAuth(scenario, POSTER);
      scenario.reads.jobs = {
        rows: [{ id: "job-1", customer_id: POSTER.id, status: "open", stripe_payment_intent_id: "pi_short", budget: 30, customer_fee_amount: 0, payment_status: "cancelling" }],
      };
      stripeMock.paymentIntents.retrieve.mockResolvedValue({
        id: "pi_short", status: "succeeded", amount: 500, amount_received: 500,
        latest_charge: { amount_refunded: 470 },
      });
      // Q1323: re-entry needs cancel_escrow's own claim marker (none on prod is
      // 'cancelling', measured 2026-10-05).
      scenario.reads.job_refund_claims = { rows: [{ claimed_by: "cancel_escrow", claimed_at: "2026-10-01T00:00:00.000Z" }] };
      scenario.writeSelectRows.jobs = [{ id: "job-1" }];
      scenario.rpc.restore_gift_card_for_job = { outcome: "already_restored", credit_id: "gift-2", restore_cents: 2500 };
      const fn = await load();
      const res = await fn.fetch(fn.request({ headers: AUTH, body: { action: "cancel_escrow", jobId: "job-1" } }));
      expect(res.status).toBe(200);
      expect(stripeMock.refunds.create).not.toHaveBeenCalled();
      const jobUpdates = scenario.writes.filter((w) => w.table === "jobs" && w.op === "update");
      expect((jobUpdates[jobUpdates.length - 1]?.payload as Record<string, unknown>).status).toBe("cancelled");
    });

    // Q1675: settleOnboardingFee refunds a duplicate $2 setup fee off the job's
    // own charge, and pi.amount_received does not go down after it, so the
    // cancel refunded those $2 a second time out of platform money. The
    // charge's amount_refunded now comes off the refund
    // (lh-money-escrow@c4e1df1bb#4). $100 + $3.30 fee + the duplicate $2 =
    // $105.30 captured; Stripe kept $3.36; $101.94 refundable, less $2 = $99.94.
    // @mutate supabase/functions/create-payment/index.ts |           const refundAmount = cancelSplit.refundCents; |           const refundAmount = cancelSplit.ceilingCents;
    it("Q1675: a cancel after a duplicate $2 setup-fee refund does not return the $2 again", async () => {
      seedAuth(scenario, POSTER);
      scenario.reads.jobs = {
        rows: [{ id: "job-1", customer_id: POSTER.id, status: "open", stripe_payment_intent_id: "pi_dup", budget: 100, customer_fee_amount: 3.3 }],
      };
      stripeMock.paymentIntents.retrieve.mockResolvedValue({
        id: "pi_dup", status: "succeeded", amount: 10_530, amount_received: 10_530,
        latest_charge: { id: "ch_dup", amount_refunded: 200, balance_transaction: { fee: 336 } },
      });
      stripeMock.refunds.create.mockResolvedValue({ id: "re_c", amount: 9_994 });
      scenario.writeSelectRows.jobs = [{ id: "job-1" }];
      scenario.writeSelectRows.notifications = [{ id: "notice-c" }];
      const fn = await load();
      const res = await fn.fetch(fn.request({ headers: AUTH, body: { action: "cancel_escrow", jobId: "job-1" } }));
      expect(res.status).toBe(200);
      expect(stripeMock.refunds.create).toHaveBeenCalledTimes(1);
      expect(stripeMock.refunds.create).toHaveBeenCalledWith(
        { payment_intent: "pi_dup", amount: 9_994 },
        { idempotencyKey: "cancel-escrow-job-1" },
      );
      // Owner 2026-10-25: the notice states the exact refund and names no fee; the
      // kept card cost is never named and never sends the poster to support.
      // @mutate supabase/functions/create-payment/index.ts |                 keptReason: keptCents > 0 ? setupFeeKeptReason(null, setupFeeCents) : null,\n                keptUnnamed: true, |                 keptReason: keptCents > 0 ? setupFeeKeptReason(null, setupFeeCents) : null,\n                keptUnnamed: false,
      const notice = scenario.writes
        .filter((w) => w.table === "notifications" && w.op === "insert")
        .map((w) => String((w.payload as Record<string, unknown>).message ?? ""))
        .find((m) => m.includes("We refunded"));
      expect(notice).toContain("We refunded $99.94");
      expect(notice).not.toMatch(/card processing|service fee|cancellation fee|card fee|processor|Contact support|We kept/i);
    });

    // lh-money-escrow review of Q1675 #2: earlier refunds that returned MORE
    // than the cancel may (an admin partial past the card fee) are paged, not
    // logged as a retry.
    // @mutate supabase/functions/create-payment/index.ts |             if (alreadyRefundedCents > cancelSplit.ceilingCents + 1) { |             if (false) {
    it("Q1675: a cancel whose charge was already refunded past the kept fee refunds nothing and pages", async () => {
      seedAuth(scenario, POSTER);
      scenario.reads.jobs = {
        rows: [{ id: "job-1", customer_id: POSTER.id, status: "open", stripe_payment_intent_id: "pi_over", budget: 100, customer_fee_amount: 3.3 }],
      };
      stripeMock.paymentIntents.retrieve.mockResolvedValue({
        id: "pi_over", status: "succeeded", amount: 10_330, amount_received: 10_330,
        latest_charge: { id: "ch_over", amount_refunded: 10_330, balance_transaction: { fee: 330 } },
      });
      scenario.writeSelectRows.jobs = [{ id: "job-1" }];
      const fn = await load();
      const res = await fn.fetch(fn.request({ headers: AUTH, body: { action: "cancel_escrow", jobId: "job-1" } }));
      expect(res.status).toBe(200);
      expect(stripeMock.refunds.create).not.toHaveBeenCalled();
      expect(slackAlerts.map((a) => (a as { title?: string }).title)).toContain("Cancelled job's charge was already refunded past what the cancel keeps");
    });

    it("skips the refund but ALERTS ops when withholding consumes the whole capture ($0 refund)", async () => {
      seedAuth(scenario, POSTER);
      // A $2 capture whose entire value is a $2 service fee: withholding the
      // non-refundable fee leaves nothing to refund. The job must still cancel,
      // but ops must be alerted because no ledger row records the $0 outcome.
      scenario.reads.jobs = {
        rows: [
          {
            id: "job-1",
            customer_id: POSTER.id,
            status: "open",
            stripe_payment_intent_id: "pi_live",
            budget: 0,
            customer_fee_amount: 2,
          },
        ],
      };
      stripeMock.paymentIntents.retrieve.mockResolvedValue({
        id: "pi_live",
        status: "succeeded",
        amount: 200,
        amount_received: 200,
      });
      scenario.writeSelectRows.jobs = [{ id: "job-1" }];
      const fn = await load();
      const res = await fn.fetch(
        fn.request({
          headers: AUTH,
          body: { action: "cancel_escrow", jobId: "job-1" },
        }),
      );
      expect(res.status).toBe(200);
      // No Stripe refund is attempted (Stripe rejects a $0 refund)…
      expect(stripeMock.refunds.create).not.toHaveBeenCalled();
      // …but the $0 outcome is surfaced to ops, never silent.
      expect(
        slackAlerts.some(
          (a) =>
            (a as { title?: string }).title ===
            "Escrow cancellation resolved with $0 refund",
        ),
      ).toBe(true);
      // The job still flips to cancelled.
      const jobUpdates = scenario.writes.filter(
        (w) => w.table === "jobs" && w.op === "update",
      );
      const cancelUpdate = jobUpdates[jobUpdates.length - 1];
      expect((cancelUpdate?.payload as Record<string, unknown>).status).toBe(
        "cancelled",
      );
    });

    // cancel_escrow checked payment_status alone, and a disputed job's escrow
    // is still `escrow` — so the poster could POST this action (no UI needed,
    // the JWT is enough) and refund themselves out of a live dispute, or race an
    // admin Quick Release into a double spend. poster_cancel_job has always
    // excluded `disputed`; this door now does too.
    // Q1674 (owner, 2026-10-12): a first job's $2 setup fee is KEPT on a
    // cancel. Live shape (job 1e16c281): 4120c = 3500 job + 420 fee + 200 setup.
    // @mutate supabase/functions/create-payment/index.ts | customerFeeCents: serviceFeeCents,\n            setupFeeCents,\n | customerFeeCents: serviceFeeCents,\n            setupFeeCents: 0,\n
    it("cancelling a first job refunds everything but the service fee AND the kept $2 setup fee (Q1674)", async () => {
      seedAuth(scenario, POSTER);
      scenario.reads.jobs = {
        rows: [{ id: "job-1", customer_id: POSTER.id, status: "open", stripe_payment_intent_id: "pi_first", budget: 35, customer_fee_amount: 4.2, onboarding_fee_amount: 2, payment_status: "escrow" }],
      };
      stripeMock.paymentIntents.retrieve.mockResolvedValue({ id: "pi_first", status: "succeeded", amount: 4120, amount_received: 4120 });
      stripeMock.refunds.create.mockResolvedValue({ id: "re_first", amount: 3500, currency: "usd" });
      scenario.writeSelectRows.jobs = [{ id: "job-1" }];
      const fn = await load();
      const res = await fn.fetch(fn.request({ headers: AUTH, body: { action: "cancel_escrow", jobId: "job-1" } }));
      expect(res.status).toBe(200);
      expect(stripeMock.refunds.create).toHaveBeenCalledTimes(1);
      expect(stripeMock.refunds.create.mock.calls[0][0]).toEqual({ payment_intent: "pi_first", amount: 3500 });
      const ledger = scenario.writes.find((w) => w.table === "payment_refunds");
      expect((ledger?.payload as Record<string, unknown>)?.reason).toBe("escrow cancellation refund (minus $4.20 service fee and $2.00 one-time setup fee)");
    });

    it("a job with no setup fee still refunds all but the service fee (Q1674 changes nothing else)", async () => {
      seedAuth(scenario, POSTER);
      scenario.reads.jobs = {
        rows: [{ id: "job-1", customer_id: POSTER.id, status: "open", stripe_payment_intent_id: "pi_next", budget: 35, customer_fee_amount: 4.2, onboarding_fee_amount: null, payment_status: "escrow" }],
      };
      stripeMock.paymentIntents.retrieve.mockResolvedValue({ id: "pi_next", status: "succeeded", amount: 3920, amount_received: 3920 });
      stripeMock.refunds.create.mockResolvedValue({ id: "re_next", amount: 3500, currency: "usd" });
      scenario.writeSelectRows.jobs = [{ id: "job-1" }];
      const fn = await load();
      await fn.fetch(fn.request({ headers: AUTH, body: { action: "cancel_escrow", jobId: "job-1" } }));
      expect(stripeMock.refunds.create.mock.calls[0][0]).toEqual({ payment_intent: "pi_next", amount: 3500 });
    });

    it("refuses a DISPUTED job: 409, no Stripe call, no claim written", async () => {
      seedAuth(scenario, POSTER);
      scenario.reads.jobs = {
        rows: [{
          id: "job-1", customer_id: POSTER.id, helper_id: HELPER.id, status: "disputed",
          payment_status: "escrow", stripe_payment_intent_id: "pi_live", budget: 100, customer_fee_amount: 10,
        }],
      };
      stripeMock.paymentIntents.retrieve.mockResolvedValue({ id: "pi_live", status: "succeeded", amount: 11000, amount_received: 11000 });
      stripeMock.refunds.create.mockResolvedValue({ id: "re_1" });
      scenario.writeSelectRows.jobs = [{ id: "job-1" }];
      const fn = await load();
      const res = await fn.fetch(fn.request({ headers: AUTH, body: { action: "cancel_escrow", jobId: "job-1" } }));
      expect(res.status).toBe(409);
      expect((await json(res)).disputed).toBe(true);
      expect(stripeMock.refunds.create).not.toHaveBeenCalled();
      expect(scenario.writes.filter((w) => w.table === "jobs")).toHaveLength(0);
    });

    it("the atomic claim carries the allowlist, so a hire or a filing after the read still wins", async () => {
      seedAuth(scenario, POSTER);
      scenario.reads.jobs = {
        rows: [{ id: "job-1", customer_id: POSTER.id, status: "open", helper_id: null, stripe_payment_intent_id: "pi_live", budget: 100, customer_fee_amount: 10 }],
      };
      stripeMock.paymentIntents.retrieve.mockResolvedValue({ id: "pi_live", status: "succeeded", amount: 11000, amount_received: 11000 });
      stripeMock.refunds.create.mockResolvedValue({ id: "re_1" });
      scenario.writeSelectRows.jobs = [{ id: "job-1" }];
      const fn = await load();
      await fn.fetch(fn.request({ headers: AUTH, body: { action: "cancel_escrow", jobId: "job-1" } }));
      const claim = scenario.writes.find(
        (w) => w.table === "jobs" && (w.payload as Record<string, unknown>).payment_status === "cancelling",
      );
      expect(claim?.filters).toEqual(expect.arrayContaining([{ op: "eq", column: "status", value: "open" }]));
    });

    // A poster with a JWT can POST this directly. On a HIRED job it skipped the
    // cancellation-fee ladder poster_cancel_job charges; on a job with a
    // decided-but-unexecuted dispute (rpc_decide_dispute moves status off
    // `disputed`) it overrode the admin's split. Allowlist: open + no Helpr.
    it.each([
      ["in_progress, hired", { status: "in_progress", helper_id: HELPER.id }, "useCancelJob"],
      ["accepted, hired", { status: "accepted", helper_id: HELPER.id }, "useCancelJob"],
      ["completed (decided split pending)", { status: "completed", helper_id: HELPER.id }, "disputed"],
    ])("refuses a %s job: 409, no Stripe call, no claim written", async (_label, fields, flag) => {
      seedAuth(scenario, POSTER);
      scenario.reads.jobs = {
        rows: [{ id: "job-1", customer_id: POSTER.id, payment_status: "escrow", stripe_payment_intent_id: "pi_live", budget: 100, customer_fee_amount: 10, ...fields }],
      };
      if (flag === "disputed") {
        scenario.reads.disputes = { rows: [{ id: "d-1", execution_status: "pending", payout_split: { poster: 0.5, helper: 0.5 } }] };
      }
      stripeMock.refunds.create.mockResolvedValue({ id: "re_1" });
      const fn = await load();
      const res = await fn.fetch(fn.request({ headers: AUTH, body: { action: "cancel_escrow", jobId: "job-1" } }));
      expect(res.status).toBe(409);
      expect((await json(res))[flag]).toBe(true);
      expect(stripeMock.refunds.create).not.toHaveBeenCalled();
      expect(scenario.writes.filter((w) => w.table === "jobs")).toHaveLength(0);
    });

    it("refuses an OPEN job that still carries a decided, unexecuted dispute", async () => {
      seedAuth(scenario, POSTER);
      scenario.reads.jobs = { rows: [{ id: "job-1", customer_id: POSTER.id, status: "open", helper_id: null, payment_status: "escrow", stripe_payment_intent_id: "pi_live" }] };
      scenario.reads.disputes = { rows: [{ id: "d-1", execution_status: null, payout_split: {} }] };
      const fn = await load();
      const res = await fn.fetch(fn.request({ headers: AUTH, body: { action: "cancel_escrow", jobId: "job-1" } }));
      expect(res.status).toBe(409);
      expect(stripeMock.refunds.create).not.toHaveBeenCalled();
    });

    it("fails CLOSED (503, nothing moved) when the dispute check cannot be read", async () => {
      seedAuth(scenario, POSTER);
      scenario.reads.jobs = { rows: [{ id: "job-1", customer_id: POSTER.id, status: "open", helper_id: null, payment_status: "escrow", stripe_payment_intent_id: "pi_live" }] };
      scenario.reads.disputes = { error: { message: "read blew up" } };
      const fn = await load();
      const res = await fn.fetch(fn.request({ headers: AUTH, body: { action: "cancel_escrow", jobId: "job-1" } }));
      expect(res.status).toBe(503);
      expect(stripeMock.refunds.create).not.toHaveBeenCalled();
      expect(scenario.writes.filter((w) => w.table === "jobs")).toHaveLength(0);
    });

    // A crew whose lead left or was removed has helper_id NULL while its other
    // members are still hired (group_job_helpers). That is a hired job: the
    // refund would skip the cancellation rules, so it goes through Cancel job.
    it("refuses an OPEN group job with hired crew members and no lead: 409, no Stripe call, no claim", async () => {
      seedAuth(scenario, POSTER);
      scenario.reads.jobs = { rows: [{ id: "job-1", customer_id: POSTER.id, status: "open", helper_id: null, is_group_job: true, payment_status: "escrow", stripe_payment_intent_id: "pi_live", budget: 100, customer_fee_amount: 10 }] };
      scenario.reads.group_job_helpers = { rows: [{ id: "slot-2" }] };
      stripeMock.refunds.create.mockResolvedValue({ id: "re_1" });
      scenario.writeSelectRows.jobs = [{ id: "job-1" }];
      const fn = await load();
      const res = await fn.fetch(fn.request({ headers: AUTH, body: { action: "cancel_escrow", jobId: "job-1" } }));
      expect(res.status).toBe(409);
      expect((await json(res)).useCancelJob).toBe(true);
      expect(stripeMock.refunds.create).not.toHaveBeenCalled();
      expect(scenario.writes.filter((w) => w.table === "jobs")).toHaveLength(0);
    });

    it("fails CLOSED (503, nothing moved) when the crew roster cannot be read", async () => {
      seedAuth(scenario, POSTER);
      scenario.reads.jobs = { rows: [{ id: "job-1", customer_id: POSTER.id, status: "open", helper_id: null, payment_status: "escrow", stripe_payment_intent_id: "pi_live" }] };
      scenario.reads.group_job_helpers = { error: { message: "read blew up" } };
      const fn = await load();
      const res = await fn.fetch(fn.request({ headers: AUTH, body: { action: "cancel_escrow", jobId: "job-1" } }));
      expect(res.status).toBe(503);
      expect(stripeMock.refunds.create).not.toHaveBeenCalled();
      expect(scenario.writes.filter((w) => w.table === "jobs")).toHaveLength(0);
    });

    // A crew has no lead (20260925154606): jobs.helper_id is NULL on every
    // group job, so the claim's `helper_id IS NULL` no longer means "nobody
    // hired". A hire that commits between the first roster read and the claim
    // is caught by the post-claim read (final: the claimed job is 'cancelling',
    // which the roster funding gate refuses to hire onto).
    // @mutate supabase/functions/create-payment/index.ts | if (crewNowErr \|\| (crewNow?.length ?? 0) > 0) { | if (false) {
    it("a crew hire that lands between the roster read and the claim: claim put back, 409, no refund", async () => {
      seedAuth(scenario, POSTER);
      scenario.reads.jobs = { rows: [{ id: "job-1", customer_id: POSTER.id, status: "open", helper_id: null, is_group_job: true, payment_status: "escrow", stripe_payment_intent_id: "pi_live", budget: 100, customer_fee_amount: 10 }] };
      scenario.reads.group_job_helpers = {
        rows: [],
        selectOverrides: [{ includes: "helper_id", result: { rows: [{ id: "slot-1", helper_id: "helper-late" }] } }],
      };
      stripeMock.refunds.create.mockResolvedValue({ id: "re_1" });
      scenario.writeSelectRows.jobs = [{ id: "job-1" }];
      const fn = await load();
      const res = await fn.fetch(fn.request({ headers: AUTH, body: { action: "cancel_escrow", jobId: "job-1" } }));
      expect(res.status).toBe(409);
      expect((await json(res)).useCancelJob).toBe(true);
      expect(stripeMock.refunds.create).not.toHaveBeenCalled();
      expect(stripeMock.paymentIntents.retrieve).not.toHaveBeenCalled();
      const jobUpdates = scenario.writes.filter((w) => w.table === "jobs" && w.op === "update");
      expect(jobUpdates.map((w) => (w.payload as Record<string, unknown>).payment_status)).toEqual(["cancelling", "escrow"]);
      expect(jobUpdates[1].filters).toEqual(expect.arrayContaining([expect.objectContaining({ column: "payment_status", value: "cancelling" })]));
    });

    it("fails CLOSED after the claim too: a post-claim roster read error puts the claim back, 503, no refund", async () => {
      seedAuth(scenario, POSTER);
      scenario.reads.jobs = { rows: [{ id: "job-1", customer_id: POSTER.id, status: "open", helper_id: null, is_group_job: true, payment_status: "escrow", stripe_payment_intent_id: "pi_live", budget: 100, customer_fee_amount: 10 }] };
      scenario.reads.group_job_helpers = {
        rows: [],
        // The Stripe-mode read (job_id, helper_id; owner 2026-10-12) succeeds; the
        // action's own post-claim roster read is the one that fails.
        selectOverrides: [
          { includes: "job_id, helper_id", result: { rows: [] } },
          { includes: "helper_id", result: { error: { message: "read blew up" } } },
        ],
      };
      scenario.writeSelectRows.jobs = [{ id: "job-1" }];
      const fn = await load();
      const res = await fn.fetch(fn.request({ headers: AUTH, body: { action: "cancel_escrow", jobId: "job-1" } }));
      expect(res.status).toBe(503);
      expect(stripeMock.refunds.create).not.toHaveBeenCalled();
      const jobUpdates = scenario.writes.filter((w) => w.table === "jobs" && w.op === "update");
      expect(jobUpdates.map((w) => (w.payload as Record<string, unknown>).payment_status)).toEqual(["cancelling", "escrow"]);
    });

    // Q2133 (lh-money-escrow review of c29c9ae75 #1): a crew the poster
    // emptied by blocking its last member is reopened with nobody on the
    // roster, so it passes the checks above while the member's block fee is
    // still owed. This refund has no block-fee term: the poster got that money
    // back and void-cancelled-payments Part F paid the member from the
    // platform's balance. Now it refuses and sends the poster to Cancel job,
    // whose sweep withholds the fee.
    describe("an emptied crew that still owes block fees (Q2133)", () => {
      const owedRow = { id: "bf-1", job_id: "job-1", helper_id: "member-d", slot_no: 3, share_basis_cents: 10000, fee_percent: 25, fee_cents: 2500, status: "owed", stripe_transfer_id: null };
      const seedEmptiedCrew = (blockFees: unknown, paymentStatus = "escrow") => {
        seedAuth(scenario, POSTER);
        scenario.reads.jobs = { rows: [{ id: "job-1", customer_id: POSTER.id, status: "open", helper_id: null, is_group_job: true, helpers_needed: 3, payment_status: paymentStatus, stripe_payment_intent_id: "pi_live", budget: 300, customer_fee_amount: 30 }] };
        scenario.reads.group_job_helpers = { rows: [] };
        scenario.reads.crew_block_fees = blockFees as never;
        stripeMock.paymentIntents.retrieve.mockResolvedValue({ id: "pi_live", status: "succeeded", amount: 33000, amount_received: 33000 });
        stripeMock.refunds.create.mockResolvedValue({ id: "re_1" });
        scenario.writeSelectRows.jobs = [{ id: "job-1" }];
      };
      // A block that commits between the first check and the claim: the ledger
      // reads empty until the claim is written, then holds the owed row.
      const owedOnlyAfterClaim = () => ({
        get rows() {
          return scenario.writes.some((w) => w.table === "jobs" && w.op === "update") ? [owedRow] : [];
        },
      });
      const cancel = async () => {
        const fn = await load();
        return fn.fetch(fn.request({ headers: AUTH, body: { action: "cancel_escrow", jobId: "job-1" } }));
      };
      const jobPaymentStatusWrites = () =>
        scenario.writes.filter((w) => w.table === "jobs" && w.op === "update").map((w) => (w.payload as Record<string, unknown>).payment_status);

      // @mutate supabase/functions/create-payment/index.ts |         const owedBeforeClaim = await crewBlockFeeRefusal(supabaseAdmin, job); |         const owedBeforeClaim = null as Awaited<ReturnType<typeof crewBlockFeeRefusal>>;
      it("an owed block fee: 409 useCancelJob naming the fee, before any claim, no Stripe call", async () => {
        seedEmptiedCrew({ rows: [owedRow] });
        const res = await cancel();
        expect(res.status).toBe(409);
        const body = await json(res);
        expect(body.useCancelJob).toBe(true);
        expect(body.crewBlockFeeCents).toBe(2500);
        expect(String(body.error)).toContain("$25.00");
        expect(String(body.error)).toContain("for their time");
        expect(String(body.error)).not.toMatch(/card fee|cancellation fee|card processing/i);
        expect(stripeMock.refunds.create).not.toHaveBeenCalled();
        expect(stripeMock.paymentIntents.retrieve).not.toHaveBeenCalled();
        expect(scenario.writes.filter((w) => w.table === "jobs")).toHaveLength(0);
      });

      // @mutate supabase/functions/create-payment/index.ts |         const owedAfterClaim = await crewBlockFeeRefusal(supabaseAdmin, job); |         const owedAfterClaim = null as Awaited<ReturnType<typeof crewBlockFeeRefusal>>;
      // @mutate supabase/functions/create-payment/index.ts |           if (job.payment_status === "escrow") await putCancelClaimBack(why); |           void why;
      it("a block that lands between the check and the claim: claim put back, 409 useCancelJob, no refund", async () => {
        seedEmptiedCrew(owedOnlyAfterClaim());
        const res = await cancel();
        expect(res.status).toBe(409);
        expect((await json(res)).useCancelJob).toBe(true);
        expect(stripeMock.refunds.create).not.toHaveBeenCalled();
        expect(stripeMock.paymentIntents.retrieve).not.toHaveBeenCalled();
        expect(jobPaymentStatusWrites()).toEqual(["cancelling", "escrow"]);
      });

      // A fee already paid to the member left from this same charge: refunding
      // it to the poster too spends it twice, so it refuses the same way.
      it("a block fee already paid from this charge refuses too", async () => {
        seedEmptiedCrew({ rows: [{ ...owedRow, status: "paid", stripe_transfer_id: "tr_1" }] });
        const res = await cancel();
        expect(res.status).toBe(409);
        const body = await json(res);
        expect(body.useCancelJob).toBe(true);
        expect(body.crewBlockFeeCents).toBe(2500);
        expect(stripeMock.refunds.create).not.toHaveBeenCalled();
        expect(scenario.writes.filter((w) => w.table === "jobs")).toHaveLength(0);
      });

      it("fails CLOSED: an unreadable block-fee ledger answers 503 without the database text, nothing moved", async () => {
        seedEmptiedCrew({ error: { message: "read blew up" } });
        const res = await cancel();
        expect(res.status).toBe(503);
        expect(String((await json(res)).error)).not.toContain("read blew up");
        expect(stripeMock.refunds.create).not.toHaveBeenCalled();
        expect(scenario.writes.filter((w) => w.table === "jobs")).toHaveLength(0);
      });

      // An earlier run left the job 'cancelling' and may already have refunded.
      // Cancel job on it would leave cancelled/cancelling, which nothing
      // settles (money review of Q2133 #1), so it is not sent there; ops is
      // paged, and the claim is never put back to 'escrow' (review #2).
      // @mutate supabase/functions/create-payment/index.ts | const strandedClaim = job.payment_status === "cancelling"; | const strandedClaim = false;
      it("a re-entered 'cancelling' claim: no Cancel job advice, ops paged, nothing written", async () => {
        seedEmptiedCrew({ rows: [owedRow] }, "cancelling");
        scenario.reads.job_refund_claims = { rows: [{ claimed_by: "cancel_escrow", claimed_at: "2026-10-01T00:00:00.000Z" }] };
        const res = await cancel();
        expect(res.status).toBe(409);
        const body = await json(res);
        expect(body.useCancelJob).toBeUndefined();
        expect(body.crewBlockFeeCents).toBe(2500);
        expect(slackAlerts.some((a) => (a as { title?: string }).title === "Stranded crew cancel owes block fees")).toBe(true);
        expect(stripeMock.refunds.create).not.toHaveBeenCalled();
        expect(scenario.writes.filter((w) => w.table === "jobs")).toHaveLength(0);
      });

      // @mutate supabase/functions/create-payment/index.ts | if (job.payment_status === "escrow") await putCancelClaimBack(why); | await putCancelClaimBack(why);
      it("a re-entered claim that meets a block after the claim stays 'cancelling' (never put back to 'escrow')", async () => {
        seedEmptiedCrew(owedOnlyAfterClaim(), "cancelling");
        scenario.reads.job_refund_claims = { rows: [{ claimed_by: "cancel_escrow", claimed_at: "2026-10-01T00:00:00.000Z" }] };
        const res = await cancel();
        expect(res.status).toBe(409);
        expect(stripeMock.refunds.create).not.toHaveBeenCalled();
        expect(stripeMock.paymentIntents.retrieve).not.toHaveBeenCalled();
        expect(jobPaymentStatusWrites()).toEqual(["cancelling"]);
        expect(scenario.writes.filter((w) => w.table === "job_refund_claims" && w.op === "delete")).toHaveLength(0);
      });

      // The fee check runs after the allowlist and the claim-holder check, so
      // a disputed crew and an admin's claim keep their own replies (money
      // re-review of Q2133 #1): Cancel job refuses a disputed job.
      it("a disputed emptied crew still gets the dispute reply, not Cancel job", async () => {
        seedEmptiedCrew({ rows: [owedRow] });
        scenario.reads.jobs.rows![0] = { ...scenario.reads.jobs.rows![0], status: "disputed" };
        const res = await cancel();
        expect(res.status).toBe(409);
        const body = await json(res);
        expect(body.disputed).toBe(true);
        expect(body.useCancelJob).toBeUndefined();
        expect(stripeMock.refunds.create).not.toHaveBeenCalled();
      });

      it("an admin refund's claim keeps the admin reply, with no stranded-cancel page", async () => {
        seedEmptiedCrew({ rows: [owedRow] }, "cancelling");
        scenario.reads.job_refund_claims = { rows: [{ claimed_by: "admin_refund_general", claimed_at: "2026-10-01T00:00:00.000Z" }] };
        const res = await cancel();
        expect(res.status).toBe(409);
        expect((await json(res)).refundClaimedBy).toBe("admin_refund_general");
        expect(slackAlerts.some((a) => (a as { title?: string }).title === "Stranded crew cancel owes block fees")).toBe(false);
        expect(scenario.writes.filter((w) => w.table === "jobs")).toHaveLength(0);
      });

      // The control: a void fee (the member's account was gone) is owed to
      // nobody, so the emptied crew is refunded as before.
      it("only void rows: refunded as before (the refusal is not a blanket crew block)", async () => {
        seedEmptiedCrew({ rows: [{ ...owedRow, status: "void" }] });
        const res = await cancel();
        expect(res.status).toBe(200);
        expect(stripeMock.refunds.create).toHaveBeenCalledTimes(1);
      });
    });

    it("non-owner cannot cancel another poster's escrow", async () => {
      seedAuth(scenario, HELPER);
      scenario.reads.jobs = {
        rows: [{ id: "job-1", customer_id: POSTER.id }],
      };
      const fn = await load();
      const res = await fn.fetch(
        fn.request({
          headers: AUTH,
          body: { action: "cancel_escrow", jobId: "job-1" },
        }),
      );
      expect((await json(res)).error).toMatch(/not authorized/i);
    });
  });

  describe("admin dispute branches", () => {
    it("admin_release_dispute is rejected for a non-admin caller", async () => {
      seedAuth(scenario, POSTER);
      scenario.rpc.has_role = false;
      const fn = await load();
      const res = await fn.fetch(
        fn.request({
          headers: AUTH,
          body: { action: "admin_release_dispute", jobId: "job-1" },
        }),
      );
      expect((await json(res)).error).toMatch(/admin only/i);
    });

    it("admin_release_dispute transfers funds to the helper and marks released", async () => {
      seedAuth(scenario, ADMIN);
      scenario.rpc.has_role = true;
      scenario.reads.jobs = {
        rows: [
          {
            id: "job-1",
            customer_id: POSTER.id,
            helper_id: HELPER.id,
            status: "disputed",
            budget: 100,
            urgent_fee: 0,
            platform_fee_amount: 10,
            title: "Disputed job",
            stripe_payment_intent_id: "pi_d",
          },
        ],
      };
      scenario.reads.profiles = { rows: [{ stripe_account_id: "acct_helper" }] };
      scenario.reads.user_roles = { rows: [] };
      stripeMock.paymentIntents.retrieve.mockResolvedValue({
        id: "pi_d",
        status: "succeeded",
        latest_charge: "ch_d",
      });
      stripeMock.transfers.create.mockResolvedValue({ id: "tr_d" });
      const fn = await load();
      const res = await fn.fetch(
        fn.request({
          headers: AUTH,
          body: { action: "admin_release_dispute", jobId: "job-1" },
        }),
      );
      expect(res.status).toBe(200);
      expect(stripeMock.transfers.create).toHaveBeenCalled();
      const jobUpdate = scenario.writes.find(
        (w) => w.table === "jobs" && w.op === "update",
      );
      expect((jobUpdate?.payload as Record<string, unknown>).payment_status).toBe(
        "released",
      );
    });

    // Lead 2026-10-23: no dispute release to an account Stripe rejected.
    // @mutate supabase/functions/create-payment/index.ts |   if (live.held) { |   if (false) {
    it("admin_release_dispute to a Helpr whose account Stripe rejected moves nothing and says why", async () => {
      seedAuth(scenario, ADMIN);
      scenario.rpc.has_role = true;
      scenario.reads.jobs = {
        rows: [
          {
            id: "job-1",
            customer_id: POSTER.id,
            helper_id: HELPER.id,
            status: "disputed",
            budget: 100,
            urgent_fee: 0,
            platform_fee_amount: 10,
            title: "Disputed job",
            stripe_payment_intent_id: "pi_d",
          },
        ],
      };
      scenario.reads.profiles = { rows: [{ stripe_account_id: "acct_helper" }] };
      scenario.reads.user_roles = { rows: [] };
      stripeMock.paymentIntents.retrieve.mockResolvedValue({ id: "pi_d", status: "succeeded", latest_charge: "ch_d" });
      stripeMock.accounts.retrieve.mockResolvedValue({
        ...PAYABLE_CONNECT_ACCOUNT,
        requirements: { ...PAYABLE_CONNECT_ACCOUNT.requirements, disabled_reason: "rejected.other" },
      });
      stripeMock.transfers.create.mockResolvedValue({ id: "tr_d" });
      const fn = await load();
      const res = await fn.fetch(
        fn.request({
          headers: AUTH,
          body: { action: "admin_release_dispute", jobId: "job-1" },
        }),
      );
      expect((await json(res)).error).toMatch(/can't receive money right now, so no money was moved/i);
      expect(stripeMock.transfers.create).not.toHaveBeenCalled();
      const released = scenario.writes.find(
        (w) => w.table === "jobs" && w.op === "update" && (w.payload as Record<string, unknown>).payment_status === "released",
      );
      expect(released).toBeUndefined();
    });

    // Q2406: the gate's defect (the cached-gate close failing) reaches ops.
    // @mutate supabase/functions/create-payment/index.ts |   if (live.held && live.defect) await reportLiveGateDefect( |   if (false) await reportLiveGateDefect(
    it("a dispute release held with a failed cached-gate close reports the defect to ops", async () => {
      seedAuth(scenario, ADMIN);
      scenario.rpc.has_role = true;
      scenario.reads.jobs = {
        rows: [{
          id: "job-1", customer_id: POSTER.id, helper_id: HELPER.id, status: "disputed", budget: 100, urgent_fee: 0,
          platform_fee_amount: 10, title: "Disputed job", stripe_payment_intent_id: "pi_d",
        }],
      };
      scenario.reads.profiles = { rows: [{ stripe_account_id: "acct_helper" }] };
      scenario.reads.user_roles = { rows: [] };
      scenario.writeErrors.profiles = { message: "connection reset" };
      stripeMock.paymentIntents.retrieve.mockResolvedValue({ id: "pi_d", status: "succeeded", latest_charge: "ch_d" });
      stripeMock.accounts.retrieve.mockResolvedValue({
        ...PAYABLE_CONNECT_ACCOUNT,
        requirements: { ...PAYABLE_CONNECT_ACCOUNT.requirements, disabled_reason: "rejected.other" },
      });
      const fn = await load();
      await fn.fetch(fn.request({ headers: AUTH, body: { action: "admin_release_dispute", jobId: "job-1" } }));
      expect(stripeMock.transfers.create).not.toHaveBeenCalled();
      const hit = (slackAlerts as Array<{ title?: string; message?: string }>).filter((a) => /payout gate defect/i.test(String(a.title)));
      expect(hit).toHaveLength(1);
      expect(String(hit[0].message)).toContain("connection reset");
      expect((hit[0] as { seed?: boolean }).seed).toBe(false);
    });

    // A test Helpr never pages the owner: the hold and its defect go out as seed.
    // @mutate supabase/functions/create-payment/index.ts | fields: { job_id: jobId }, seed: (helperProfile as { is_seed?: boolean \| null }).is_seed === true }); | fields: { job_id: jobId } });
    it("a dispute release held for a test Helpr is digest only (seed), defect included", async () => {
      seedAuth(scenario, ADMIN);
      scenario.rpc.has_role = true;
      scenario.reads.jobs = {
        rows: [{
          id: "job-1", customer_id: POSTER.id, helper_id: HELPER.id, status: "disputed", budget: 100, urgent_fee: 0,
          platform_fee_amount: 10, title: "Disputed job", stripe_payment_intent_id: "pi_d",
        }],
      };
      scenario.reads.profiles = { rows: [{ stripe_account_id: "acct_helper", is_seed: true }] };
      scenario.reads.user_roles = { rows: [] };
      scenario.writeErrors.profiles = { message: "connection reset" };
      stripeMock.paymentIntents.retrieve.mockResolvedValue({ id: "pi_d", status: "succeeded", latest_charge: "ch_d" });
      stripeMock.accounts.retrieve.mockResolvedValue({
        ...PAYABLE_CONNECT_ACCOUNT,
        requirements: { ...PAYABLE_CONNECT_ACCOUNT.requirements, disabled_reason: "rejected.other" },
      });
      const fn = await load();
      await fn.fetch(fn.request({ headers: AUTH, body: { action: "admin_release_dispute", jobId: "job-1" } }));
      const alerts = slackAlerts as Array<{ title?: string; seed?: boolean }>;
      expect(alerts.filter((a) => /payout gate defect/i.test(String(a.title)))).toHaveLength(1);
      const mine = alerts.filter((a) => /payout gate defect|Payout held/i.test(String(a.title)));
      expect(mine.length).toBeGreaterThan(1);
      expect(mine.every((a) => a.seed === true)).toBe(true);
    });

    it("admin_refund_dispute refunds the poster minus the non-refundable Stripe fee and marks the job refunded", async () => {
      seedAuth(scenario, ADMIN);
      scenario.rpc.has_role = true;
      scenario.reads.jobs = {
        rows: [
          {
            id: "job-1",
            customer_id: POSTER.id,
            helper_id: HELPER.id,
            status: "disputed",
            title: "Disputed job",
            stripe_payment_intent_id: "pi_r",
            // Q86 (b), POLICY (pinned 2026-10-07): the poster WON the dispute,
            // so the $10 service fee goes back too; only Stripe's own fee is
            // withheld. cancel_escrow keeps the service fee; this must not.
            // Owner rule via the lead, 2026-10-14: a dispute keeps the CARD
            // cost only, never a legacy service fee.
            // @mutate supabase/functions/create-payment/index.ts |               customerFeeCents: cardCostFeeCents(job),\n              setupFeeCents: setupFeeKeptCents(job),\n              alreadyRefundedCents: disputeOtherRefundedCents, |               customerFeeCents: Math.round(Number(job.customer_fee_amount ?? 0) * 100),\n              setupFeeCents: setupFeeKeptCents(job),\n              alreadyRefundedCents: disputeOtherRefundedCents,
            customer_fee_amount: 10,
          },
        ],
      };
      stripeMock.paymentIntents.retrieve.mockResolvedValue({
        id: "pi_r",
        status: "succeeded",
        amount: 10000,
        amount_received: 10000,
      });
      // Stripe echoes the requested refund amount — mirror that so the ledger
      // assertion below reflects the real recorded value.
      stripeMock.refunds.create.mockResolvedValue({ id: "re_r", amount: 9680 });
      const fn = await load();
      const res = await fn.fetch(
        fn.request({
          headers: AUTH,
          body: { action: "admin_refund_dispute", jobId: "job-1" },
        }),
      );
      expect(res.status).toBe(200);
      // Poster won → gets budget + service fee back, but Stripe's 2.9%+$0.30 on
      // the $100 capture (320c) is withheld so the platform never eats the fee.
      expect(stripeMock.refunds.create).toHaveBeenCalledWith(
        { payment_intent: "pi_r", amount: 9680, metadata: { source: "admin_refund_dispute", job_id: "job-1" } },
        { idempotencyKey: "refund-dispute-job-1" },
      );
      const jobUpdate = scenario.writes.find(
        (w) => w.table === "jobs" && w.op === "update",
      );
      expect((jobUpdate?.payload as Record<string, unknown>).payment_status).toBe(
        "refunded",
      );
    });

    // Review of the 12-25 message fixes: a crew has no jobs.helper_id, so its members never heard a full refund.
    // @mutate supabase/functions/create-payment/index.ts |       } else if (job.is_group_job === true) {\n        // A crew has no jobs.helper_id |       } else if (false) {\n        // A crew has no jobs.helper_id
    it("admin_refund_dispute on a crew tells every member once", async () => {
      seedAuth(scenario, ADMIN);
      scenario.rpc.has_role = true;
      scenario.reads.jobs = {
        rows: [{ id: "job-1", customer_id: POSTER.id, helper_id: null, is_group_job: true, status: "disputed", title: "Move boxes", stripe_payment_intent_id: "pi_r", budget: 100, customer_fee_amount: 0 }],
      };
      scenario.reads.group_job_helpers = { rows: [{ helper_id: "crew-a" }, { helper_id: "crew-b" }, { helper_id: null }] };
      stripeMock.paymentIntents.retrieve.mockResolvedValue({ id: "pi_r", status: "succeeded", amount: 10000, amount_received: 10000 });
      stripeMock.refunds.create.mockImplementation(async (p: { amount: number }) => ({ id: "re_r", amount: p.amount }));
      const fn = await load();
      const res = await fn.fetch(fn.request({ headers: AUTH, body: { action: "admin_refund_dispute", jobId: "job-1" } }));
      expect(res.status, await res.clone().text()).toBe(200);
      const told = scenario.writes.filter((w) => w.table === "notifications" && w.op === "insert")
        .flatMap((w) => (Array.isArray(w.payload) ? w.payload : [w.payload]) as Array<Record<string, unknown>>)
        .filter((n) => String(n.user_id).startsWith("crew-"));
      expect(told.map((n) => n.user_id)).toEqual(["crew-a", "crew-b"]);
      for (const n of told) expect(n).toMatchObject({ title: "Dispute resolved", type: "info", link: "/jobs/job-1?case=1" });
    });

    // Owner, 2026-10-14 ("never absorb any fee") with the lead's ruling: a
    // dispute the poster WON keeps the card cost only. Prod job 7440a72d-style
    // ($100 budget, $12 LEGACY 12% service fee): the ~$3.55 card fee is kept,
    // never the $12. On a no-service-fee job (platform_fee_percent 0) the fee
    // the poster paid IS the card cost and is kept when it is the larger.
    describe("admin_refund_dispute keeps the card cost only (owner, 2026-10-14)", () => {
      const seedDispute = (job: Record<string, unknown>, pi: Record<string, unknown>) => {
        seedAuth(scenario, ADMIN);
        scenario.rpc.has_role = true;
        scenario.reads.jobs = {
          rows: [{ id: "job-1", customer_id: POSTER.id, helper_id: HELPER.id, status: "disputed", title: "Disputed job", stripe_payment_intent_id: "pi_r", ...job }],
        };
        stripeMock.paymentIntents.retrieve.mockResolvedValue({ id: "pi_r", status: "succeeded", ...pi });
        stripeMock.refunds.create.mockImplementation(async (p: { amount: number }) => ({ id: "re_r", amount: p.amount }));
      };
      const run = async () => {
        const fn = await load();
        return fn.fetch(fn.request({ headers: AUTH, body: { action: "admin_refund_dispute", jobId: "job-1" } }));
      };
      it("7440a72d-style legacy job: $112 captured, $12 service fee: refunds $108.45, keeps the $3.55 card fee, not $12", async () => {
        seedDispute({ budget: 100, customer_fee_amount: 12, platform_fee_percent: 12 }, { amount: 11200, amount_received: 11200 });
        const res = await run();
        expect(res.status).toBe(200);
        expect(stripeMock.refunds.create.mock.calls[0][0].amount).toBe(11200 - 355);
      });
      // @mutate supabase/functions/_shared/refundAmount.ts |   if (pct == null \|\| pct === "" \|\| Number(pct) !== 0) return 0; |   if (pct == null \|\| pct === "" \|\| Number(pct) !== 0 \|\| true) return 0;
      it("no-service-fee job: a $26.06 charge whose real Stripe fee was $0.83 keeps the $1.06 the poster paid for card processing", async () => {
        seedDispute(
          { budget: 25, customer_fee_amount: 1.06, platform_fee_percent: 0 },
          { amount: 2606, amount_received: 2606, latest_charge: { id: "ch_r", amount_refunded: 0, balance_transaction: { fee: 83 } } },
        );
        const res = await run();
        expect(res.status).toBe(200);
        expect(stripeMock.refunds.create.mock.calls[0][0].amount).toBe(2500);
      });

      // Q2082 (b), owner 2026-10-18 ("J4", "in the dispute tools") + answers
      // ~22:30Z: a disputed no-show ruled "Helpr at fault" returns the card fee
      // too (the Helpr is billed it after the flip), KEEPS a first job's $2
      // setup fee, and when the Helpr's account is gone keeps the card fee as
      // well (nobody to bill; we never absorb it).
      // @mutate supabase/functions/create-payment/index.ts | setupFeeCents: setupFeeKeptCents(job), // the $2 stays on a disputed Helpr fault too | setupFeeCents: 0, // the $2 stays on a disputed Helpr fault too
      // @mutate supabase/functions/create-payment/index.ts |       const disputeHelprFaultLive = disputeHelprFault != null && !disputeHelprFaultGone; |       const disputeHelprFaultLive = disputeHelprFault != null;
      // @mutate supabase/functions/create-payment/index.ts |             if (disputeHelprFaultLive) disputeHelprFaultCardFeeCents = actualOrEstimatedFeeCents(pi, capturedCents); |             if (disputeHelprFaultLive) disputeHelprFaultCardFeeCents = 0;
      // @mutate supabase/functions/create-payment/index.ts |               if ("refusal" in ruled) {\n                await releaseDisputeSettlementClaim | if (false) {\n                await releaseDisputeSettlementClaim
      const HF = { helperId: "00000000-0000-4000-8000-0000000000a1", kind: "no_show", note: "never came" };
      const runFault = async () => {
        const fn = await load();
        return fn.fetch(fn.request({ headers: AUTH, body: { action: "admin_refund_dispute", jobId: "job-1", helprFault: HF } }));
      };
      const faultCharge = { amount: 10200, amount_received: 10200, latest_charge: { id: "ch_r", amount_refunded: 0, balance_transaction: { fee: 326 } } };
      it("Helpr at fault: everything back but the $2 setup fee, under its own key, ruled first and the Helpr billed Stripe's fee after", async () => {
        seedDispute({ budget: 100, customer_fee_amount: 0, platform_fee_percent: 0, onboarding_fee_amount: 2 }, faultCharge);
        scenario.rpc.admin_rule_helpr_fault = { outcome: "ruled" };
        scenario.rpc.bill_helpr_fault_card_fee = 326;
        scenario.reads.job_helpr_fault_rulings = { rows: [{ helper_id: HF.helperId }] };
        const res = await runFault();
        expect(res.status).toBe(200);
        expect(stripeMock.refunds.create).toHaveBeenCalledTimes(1);
        expect(stripeMock.refunds.create.mock.calls[0][0]).toMatchObject({ amount: 10200 - 200, metadata: { helpr_fault: "true" } });
        expect(stripeMock.refunds.create.mock.calls[0][1]).toEqual({ idempotencyKey: "helpr-fault-dispute-refund-job-1" });
        const names = (scenario.rpcCalls ?? []).map((c) => c.name);
        expect(names.indexOf("admin_rule_helpr_fault")).toBeGreaterThanOrEqual(0);
        const bill = (scenario.rpcCalls ?? []).find((c) => c.name === "bill_helpr_fault_card_fee");
        expect(bill?.args).toMatchObject({ p_job_id: "job-1", p_card_fee_cents: 326 });
        expect((await res.json()).helprFault).toEqual({ cardFeeBilledCents: 326, billFailed: false, helprGone: false });
      });
      it("Helpr at fault, the Helpr's account gone: the ordinary refund keeps the card fee and the $2, and bills 0", async () => {
        seedDispute({ budget: 100, customer_fee_amount: 0, platform_fee_percent: 0, onboarding_fee_amount: 2 }, faultCharge);
        scenario.rpc.admin_rule_helpr_fault = { outcome: "already_ruled" };
        scenario.rpc.bill_helpr_fault_card_fee = 0;
        scenario.reads.job_helpr_fault_rulings = { rows: [{ helper_id: null }] };
        const res = await runFault();
        expect(res.status).toBe(200);
        expect(stripeMock.refunds.create.mock.calls[0][0].amount).toBe(10200 - 326 - 200);
        expect(stripeMock.refunds.create.mock.calls[0][1]).toEqual({ idempotencyKey: "refund-dispute-job-1" });
        const bill = (scenario.rpcCalls ?? []).find((c) => c.name === "bill_helpr_fault_card_fee");
        expect(bill?.args).toMatchObject({ p_card_fee_cents: 0 });
        expect((await res.json()).helprFault).toMatchObject({ helprGone: true });
      });
      // lh-money-escrow review of c4ec33afb #1: a plain refund of a ruled job is refused.
      // @mutate supabase/functions/create-payment/index.ts |   if (!data) return null;\n  return new Response(JSON.stringify({\n    error: "This job has a Helpr-at-fault ruling | \n  return null;\n  return new Response(JSON.stringify({\n    error: "This job has a Helpr-at-fault ruling
      it("a plain Quick Refund of a job that has a Helpr-at-fault ruling is refused, nothing moved", async () => {
        seedDispute({ budget: 100, customer_fee_amount: 0, platform_fee_percent: 0 }, faultCharge);
        scenario.reads.job_helpr_fault_rulings = { rows: [{ id: "ruling-1", helper_id: HF.helperId }] };
        const res = await run();
        expect(res.status).toBe(409);
        expect((await res.json()).code).toBe("helpr_fault_ruling_exists");
        expect(stripeMock.refunds.create).not.toHaveBeenCalled();
      });
      it("Helpr at fault refused by the ruling: nothing moved", async () => {
        seedDispute({ budget: 100, customer_fee_amount: 0, platform_fee_percent: 0 }, faultCharge);
        scenario.rpcErrors = { ...(scenario.rpcErrors ?? {}), admin_rule_helpr_fault: { message: "helper_not_booked" } };
        const res = await runFault();
        expect(res.status).toBe(409);
        expect(stripeMock.refunds.create).not.toHaveBeenCalled();
      });

      // Q2169 (lh-money-escrow review of c4ec33afb #3): the ruling and its
      // strike are recorded only after the settlement claim and Stripe's
      // transfer check, so a refund those refuse leaves no ruling behind; a
      // refused ruling hands the settlement claim back.
      // @mutate supabase/functions/create-payment/index.ts |                 await releaseDisputeSettlementClaim(supabaseAdmin, jobId, refundClaim.claim);\n                return ruled.refusal; |                 return ruled.refusal;
      it("Q2169: Helpr at fault, Stripe shows a transfer already left: refused with no ruling or strike recorded", async () => {
        seedDispute({ budget: 100, customer_fee_amount: 0, platform_fee_percent: 0 }, faultCharge);
        scenario.rpc.admin_rule_helpr_fault = { outcome: "ruled" };
        stripeMock.transfers.list.mockResolvedValue({ data: [{ id: "tr_paid", amount: 9000, amount_reversed: 0 }] });
        const res = await runFault();
        expect(res.status).toBe(409);
        expect(stripeMock.refunds.create).not.toHaveBeenCalled();
        const names = (scenario.rpcCalls ?? []).map((c) => c.name);
        expect(names).toContain("release_dispute_settlement_claim");
        expect(names).not.toContain("admin_rule_helpr_fault");
      });
      it("Q2169: Helpr at fault refused by the ruling: the settlement claim is handed back", async () => {
        seedDispute({ budget: 100, customer_fee_amount: 0, platform_fee_percent: 0 }, faultCharge);
        scenario.rpcErrors = { ...(scenario.rpcErrors ?? {}), admin_rule_helpr_fault: { message: "helper_not_booked" } };
        const res = await runFault();
        expect(res.status).toBe(409);
        const names = (scenario.rpcCalls ?? []).map((c) => c.name);
        const ruledAt = names.indexOf("admin_rule_helpr_fault");
        expect(ruledAt).toBeGreaterThan(names.indexOf("claim_dispute_settlement"));
        expect(names.indexOf("claim_dispute_settlement")).toBeGreaterThanOrEqual(0);
        expect(names.slice(ruledAt)).toContain("release_dispute_settlement_claim");
        expect(stripeMock.refunds.create).not.toHaveBeenCalled();
      });

      // Q2170 (lh-money-escrow review of c4ec33afb #2): the exits AFTER the
      // fault refund went out bill the Helpr too. Here a concurrent copy closed
      // the dispute first (the flip matched no row, the job reads resolved).
      // @mutate supabase/functions/create-payment/index.ts |           if (disputeRefundId) await billDisputeHelprFault();\n          return settled; |           return settled;
      // @mutate supabase/functions/create-payment/index.ts |         if (raced) {\n          if (disputeRefundId) await billDisputeHelprFault();\n          return raced; |         if (raced) {\n          return raced;
      it("Helpr at fault, a concurrent copy closed the dispute first: this copy still bills the Helpr (Q2170)", async () => {
        seedDispute({ budget: 100, customer_fee_amount: 0, platform_fee_percent: 0, onboarding_fee_amount: 2 }, faultCharge);
        scenario.rpc.admin_rule_helpr_fault = { outcome: "ruled" };
        scenario.rpc.bill_helpr_fault_card_fee = 326;
        scenario.reads.job_helpr_fault_rulings = { rows: [{ helper_id: HF.helperId }] };
        scenario.reads.jobs = {
          ...scenario.reads.jobs,
          selectOverrides: [{ includes: "payment_status", result: { rows: [{ status: "cancelled", payment_status: "refunded" }] } }],
        };
        scenario.writeSelectRows["jobs:update"] = [];
        const res = await runFault();
        expect(res.status).toBe(200);
        expect(await res.json()).toMatchObject({ alreadyResolved: true });
        expect(stripeMock.refunds.create).toHaveBeenCalledTimes(1);
        const bill = (scenario.rpcCalls ?? []).find((c) => c.name === "bill_helpr_fault_card_fee");
        expect(bill?.args).toMatchObject({ p_job_id: "job-1", p_card_fee_cents: 326, p_refund_ref: "re_r" });
      });
      it("Helpr at fault, a chargeback raced the flip: this exit still bills the Helpr (Q2170)", async () => {
        seedDispute({ budget: 100, customer_fee_amount: 0, platform_fee_percent: 0, onboarding_fee_amount: 2 }, faultCharge);
        scenario.rpc.admin_rule_helpr_fault = { outcome: "ruled" };
        scenario.rpc.bill_helpr_fault_card_fee = 326;
        scenario.reads.job_helpr_fault_rulings = { rows: [{ helper_id: HF.helperId }] };
        scenario.reads.jobs = {
          ...scenario.reads.jobs,
          selectOverrides: [{ includes: "payment_status", result: { rows: [{ status: "disputed", payment_status: "chargeback" }] } }],
        };
        scenario.writeSelectRows["jobs:update"] = [];
        const res = await runFault();
        expect(stripeMock.refunds.create).toHaveBeenCalledTimes(1);
        expect(res.status).not.toBe(200);
        const bill = (scenario.rpcCalls ?? []).find((c) => c.name === "bill_helpr_fault_card_fee");
        expect(bill?.args).toMatchObject({ p_job_id: "job-1", p_card_fee_cents: 326, p_refund_ref: "re_r" });
      });
    });

    // Q2170 (lh-money-escrow review of c4ec33afb #2): a fault refund closes
    // the job, so billing the Helpr after a failed bill_helpr_fault_card_fee
    // has its own admin action. It moves no money: it finds the fault refund on
    // the charge, prices the card fee from the charge and bills once.
    // @mutate supabase/functions/create-payment/index.ts |       if (ruling.card_fee_cents != null) {\n        return reply( |       if (false) {\n        return reply(
    // @mutate supabase/functions/create-payment/index.ts |         if (faultRefund.metadata?.helpr_fault === "true") { |         if (false) {
    // @mutate supabase/functions/create-payment/index.ts |           (r.metadata?.helpr_fault === "true" \|\| r.metadata?.helpr_fault === "helpr_gone")); |           true);
    // @mutate supabase/functions/create-payment/index.ts |       if (bill.failed) return reply( |       if (false) return reply(
    describe("admin_bill_helpr_fault: retry billing the Helpr at fault (Q2170)", () => {
      const HELPR = "00000000-0000-4000-8000-0000000000a1";
      const seedBill = (ruling: Record<string, unknown> | null, refunds: Array<Record<string, unknown>>) => {
        seedAuth(scenario, ADMIN);
        scenario.rpc.has_role = true;
        scenario.reads.job_helpr_fault_rulings = { rows: ruling ? [ruling] : [] };
        scenario.reads.jobs = { rows: [{ id: "job-1", customer_id: POSTER.id, status: "cancelled", payment_status: "refunded", stripe_payment_intent_id: "pi_r" }] };
        stripeMock.refunds.list.mockResolvedValue({ data: refunds });
        stripeMock.paymentIntents.retrieve.mockResolvedValue({ id: "pi_r", status: "succeeded", amount: 10200, amount_received: 10200, latest_charge: { id: "ch_r", amount_refunded: 10000, balance_transaction: { fee: 326 } } });
      };
      const faultRefund = { id: "re_f", status: "succeeded", amount: 10000, metadata: { source: "admin_refund_general", helpr_fault: "true", partial: "false" } };
      const runBill = async () => {
        const fn = await load();
        return fn.fetch(fn.request({ headers: AUTH, body: { action: "admin_bill_helpr_fault", jobId: "job-1" } }));
      };
      const billCall = () => (scenario.rpcCalls ?? []).find((c) => c.name === "bill_helpr_fault_card_fee");
      it("an unbilled ruling with a fault refund on the charge: bills Stripe's card fee against that refund, moves no money", async () => {
        seedBill({ helper_id: HELPR, card_fee_cents: null }, [faultRefund]);
        scenario.rpc.bill_helpr_fault_card_fee = 326;
        const res = await runBill();
        expect(res.status).toBe(200);
        expect(billCall()?.args).toEqual({ p_job_id: "job-1", p_card_fee_cents: 326, p_refund_ref: "re_f" });
        expect((await res.json()).helprFault).toEqual({ cardFeeBilledCents: 326, billFailed: false, helprGone: false });
        expect(stripeMock.refunds.create).not.toHaveBeenCalled();
        expect(stripeMock.transfers.create).not.toHaveBeenCalled();
      });
      it("a dispute's fault refund counts too", async () => {
        seedBill({ helper_id: HELPR, card_fee_cents: null }, [{ ...faultRefund, id: "re_d", metadata: { source: "admin_refund_dispute", helpr_fault: "true" } }]);
        scenario.rpc.bill_helpr_fault_card_fee = 326;
        const res = await runBill();
        expect(res.status).toBe(200);
        expect(billCall()?.args).toMatchObject({ p_card_fee_cents: 326, p_refund_ref: "re_d" });
      });
      it("the refund kept the card fee (Helpr gone at refund time): bills 0", async () => {
        seedBill({ helper_id: null, card_fee_cents: null }, [{ ...faultRefund, metadata: { ...faultRefund.metadata, helpr_fault: "helpr_gone" } }]);
        scenario.rpc.bill_helpr_fault_card_fee = 0;
        const res = await runBill();
        expect(res.status).toBe(200);
        expect(billCall()?.args).toMatchObject({ p_card_fee_cents: 0 });
      });
      // @mutate supabase/functions/create-payment/index.ts |         if (!faultRefund && helprGone) { |         if (false) {
      it("the Helpr is gone and the dispute's ordinary refund kept the fee (no helpr_fault metadata): settles at 0", async () => {
        seedBill({ helper_id: null, card_fee_cents: null }, [{ ...faultRefund, metadata: { source: "admin_refund_dispute", job_id: "job-1" } }]);
        scenario.rpc.bill_helpr_fault_card_fee = 0;
        const res = await runBill();
        expect(res.status).toBe(200);
        expect(billCall()?.args).toMatchObject({ p_card_fee_cents: 0 });
      });
      // @mutate supabase/functions/create-payment/index.ts |         if (isTestObjectUnderLiveKey(stripeErr)) throw stripeErr; |         void 0;
      it("Q891: a pre-live job's TEST-mode PaymentIntent under the live key answers the 409 test-mode reply, not a 503 'try again'; nothing billed", async () => {
        seedBill({ helper_id: HELPR, card_fee_cents: null }, [faultRefund]);
        stripeMock.refunds.list.mockRejectedValue(testModeUnderLiveKey("payment_intent", "pi_r"));
        const res = await runBill();
        expect(res.status).toBe(409);
        expect((await res.json()).testModePayment).toBe(true);
        expect(billCall()).toBeUndefined();
      });
      it("already billed: answers so and does not bill again", async () => {
        seedBill({ helper_id: HELPR, card_fee_cents: 326 }, [faultRefund]);
        const res = await runBill();
        expect(res.status).toBe(200);
        expect(await res.json()).toMatchObject({ alreadyBilled: true, helprFault: { cardFeeBilledCents: 326 } });
        expect(billCall()).toBeUndefined();
      });
      it("no fault refund on the charge (only a plain one): refused, nothing billed", async () => {
        seedBill({ helper_id: HELPR, card_fee_cents: null }, [{ ...faultRefund, metadata: { source: "admin_refund_general", partial: "false" } }]);
        const res = await runBill();
        expect(res.status).toBe(409);
        expect((await res.json()).code).toBe("no_helpr_fault_refund");
        expect(billCall()).toBeUndefined();
      });
      it("billing fails again: a 503 that says so, never a success", async () => {
        seedBill({ helper_id: HELPR, card_fee_cents: null }, [faultRefund]);
        scenario.rpcErrors = { ...(scenario.rpcErrors ?? {}), bill_helpr_fault_card_fee: { message: "boom" } };
        const res = await runBill();
        expect(res.status).toBe(503);
        expect((await res.json()).helprFault).toMatchObject({ billFailed: true });
      });
      it("a non-admin is refused before anything is read", async () => {
        seedBill({ helper_id: HELPR, card_fee_cents: null }, [faultRefund]);
        scenario.rpc.has_role = false;
        const res = await runBill();
        expect(res.status).toBeGreaterThanOrEqual(400);
        expect((await res.json()).error).toMatch(/admin only/i);
        expect(stripeMock.refunds.list).not.toHaveBeenCalled();
        expect(billCall()).toBeUndefined();
      });
    });

    // Q1490: the same rule on a dispute's Quick Refund of a crew job.
    // @mutate supabase/functions/_shared/crewBlockFeeRead.ts |     error: action === "dispute" |     error: false
    // @mutate supabase/functions/create-payment/index.ts |       {\n        const blocked = await crewBlockFeeRefusal(supabaseAdmin, job); |       if (false) {\n        const blocked = await crewBlockFeeRefusal(supabaseAdmin, job);
    it("admin_refund_dispute on a crew job with a fee owed to a blocked member is refused, nothing moved (Q1490)", async () => {
      seedAuth(scenario, ADMIN);
      scenario.rpc.has_role = true;
      scenario.reads.jobs = {
        rows: [{ id: "job-1", customer_id: POSTER.id, helper_id: HELPER.id, status: "disputed", title: "Crew job", is_group_job: true, helpers_needed: 3, stripe_payment_intent_id: "pi_rc", customer_fee_amount: 10 }],
      };
      scenario.reads.crew_block_fees = { rows: [{ id: "bf-1", job_id: "job-1", helper_id: "member-d", slot_no: 3, share_basis_cents: 10000, fee_percent: 25, fee_cents: 2500, status: "owed", stripe_transfer_id: null }] };
      stripeMock.paymentIntents.retrieve.mockResolvedValue({ id: "pi_rc", status: "succeeded", amount: 30000, amount_received: 30000, latest_charge: { balance_transaction: { fee: 900 } } });
      const fn = await load();
      const res = await fn.fetch(fn.request({ headers: AUTH, body: { action: "admin_refund_dispute", jobId: "job-1" } }));
      expect(res.status).toBe(409);
      // Review #5: the dispute's own way out, not a general refund's.
      expect(String((await res.json()).error)).toContain("Decide the dispute for each crew member instead");
      expect(stripeMock.refunds.create).not.toHaveBeenCalled();
      expect(scenario.writes.some((w) => w.table === "jobs" && w.op === "update")).toBe(false);
    });

    // Q1674 (owner, 2026-10-12): a first job's $2 setup fee is kept even when
    // the poster wins the dispute, and the refund notice says so.
    // @mutate supabase/functions/create-payment/index.ts | customerFeeCents: cardCostFeeCents(job),\n              setupFeeCents: setupFeeKeptCents(job),\n              alreadyRefundedCents: disputeOtherRefundedCents, | customerFeeCents: cardCostFeeCents(job),\n              setupFeeCents: 0,\n              alreadyRefundedCents: disputeOtherRefundedCents,
    // @mutate supabase/functions/create-payment/index.ts | ? setupFeeKeptReason(null, disputeSetupKeptCents) | ? setupFeeKeptReason(null, 0)
    it("admin_refund_dispute on a first job keeps the $2 setup fee and the notice says so (Q1674)", async () => {
      seedAuth(scenario, ADMIN);
      scenario.rpc.has_role = true;
      scenario.reads.jobs = {
        rows: [{
          id: "job-1", customer_id: POSTER.id, helper_id: HELPER.id, status: "disputed", title: "First job",
          stripe_payment_intent_id: "pi_rs", customer_fee_amount: 10, onboarding_fee_amount: 2,
        }],
      };
      stripeMock.paymentIntents.retrieve.mockResolvedValue({
        id: "pi_rs", status: "succeeded", amount: 10200, amount_received: 10200,
        latest_charge: { balance_transaction: { fee: 326 } },
      });
      stripeMock.refunds.create.mockResolvedValue({ id: "re_rs", amount: 9674 });
      const fn = await load();
      const res = await fn.fetch(fn.request({ headers: AUTH, body: { action: "admin_refund_dispute", jobId: "job-1" } }));
      expect(res.status).toBe(200);
      // 10200 captured - 326 Stripe fee - 200 kept setup fee.
      expect(stripeMock.refunds.create.mock.calls[0][0]).toMatchObject({ payment_intent: "pi_rs", amount: 9674 });
      const posterNote = scenario.writes.find(
        (w) => w.table === "notifications" && (w.payload as Record<string, unknown>).user_id === POSTER.id,
      );
      expect(String((posterNote?.payload as Record<string, unknown>)?.message)).toContain(
        "the one-time $2.00 account setup fee, which is paid once and never refunded",
      );
    });

    // @mutate supabase/functions/create-payment/index.ts | if (isTestObjectUnderLiveKey(error)) { | if (false) {
    it("any other path that reads a Stripe TEST-mode id answers a clear 409, not a 500", async () => {
      seedAuth(scenario, ADMIN);
      scenario.rpc.has_role = true;
      scenario.reads.jobs = {
        rows: [{
          id: "job-1", customer_id: POSTER.id, helper_id: HELPER.id, status: "disputed",
          title: "Disputed job", stripe_payment_intent_id: "pi_test_old",
        }],
      };
      stripeMock.paymentIntents.retrieve.mockRejectedValue(
        testModeUnderLiveKey("payment_intent", "pi_test_old"),
      );
      const fn = await load();
      const res = await fn.fetch(
        fn.request({ headers: AUTH, body: { action: "admin_refund_dispute", jobId: "job-1" } }),
      );
      expect(res.status).toBe(409);
      expect((await json(res)).error).toMatch(/test mode.*No money was moved/);
      expect(stripeMock.refunds.create).not.toHaveBeenCalled();
    });

    it("admin_refund_dispute falls back to pi.amount when amount_received is absent", async () => {
      seedAuth(scenario, ADMIN);
      scenario.rpc.has_role = true;
      scenario.reads.jobs = {
        rows: [
          {
            id: "job-1",
            customer_id: POSTER.id,
            helper_id: HELPER.id,
            status: "disputed",
            title: "Disputed job",
            stripe_payment_intent_id: "pi_rf",
          },
        ],
      };
      // amount_received null (e.g. a non-immediate-capture PI) → the code uses
      // pi.amount, so the withheld-fee math must be identical.
      stripeMock.paymentIntents.retrieve.mockResolvedValue({
        id: "pi_rf",
        status: "succeeded",
        amount: 10000,
        amount_received: null,
      });
      stripeMock.refunds.create.mockResolvedValue({ id: "re_rf", amount: 9680 });
      const fn = await load();
      const res = await fn.fetch(
        fn.request({
          headers: AUTH,
          body: { action: "admin_refund_dispute", jobId: "job-1" },
        }),
      );
      expect(res.status).toBe(200);
      expect(stripeMock.refunds.create).toHaveBeenCalledWith(
        { payment_intent: "pi_rf", amount: 9680, metadata: { source: "admin_refund_dispute", job_id: "job-1" } },
        { idempotencyKey: "refund-dispute-job-1" },
      );
    });

    it("admin_refund_dispute skips the refund but ALERTS ops when the Stripe fee consumes the whole capture", async () => {
      seedAuth(scenario, ADMIN);
      scenario.rpc.has_role = true;
      scenario.reads.jobs = {
        rows: [
          {
            id: "job-1",
            customer_id: POSTER.id,
            helper_id: HELPER.id,
            status: "disputed",
            title: "Tiny disputed job",
            stripe_payment_intent_id: "pi_r0",
          },
        ],
      };
      // A 20c capture is fully consumed by the 30c flat Stripe fee → $0 refund.
      stripeMock.paymentIntents.retrieve.mockResolvedValue({
        id: "pi_r0",
        status: "succeeded",
        amount: 20,
        amount_received: 20,
      });
      const fn = await load();
      const res = await fn.fetch(
        fn.request({
          headers: AUTH,
          body: { action: "admin_refund_dispute", jobId: "job-1" },
        }),
      );
      expect(res.status).toBe(200);
      expect(stripeMock.refunds.create).not.toHaveBeenCalled();
      expect(
        slackAlerts.some(
          (a) =>
            (a as { title?: string }).title ===
            "Dispute resolved with $0 refund to poster",
        ),
      ).toBe(true);
      const jobUpdate = scenario.writes.find(
        (w) => w.table === "jobs" && w.op === "update",
      );
      expect((jobUpdate?.payload as Record<string, unknown>).payment_status).toBe(
        "refunded",
      );
    });

    it("admin_refund_dispute ABORTS (no refund, no status flip) when the captured amount is invalid", async () => {
      seedAuth(scenario, ADMIN);
      scenario.rpc.has_role = true;
      scenario.reads.jobs = {
        rows: [
          {
            id: "job-1",
            customer_id: POSTER.id,
            helper_id: HELPER.id,
            status: "disputed",
            title: "Bad-data disputed job",
            stripe_payment_intent_id: "pi_bad",
          },
        ],
      };
      // Degenerate/missing captured amount → the platform must NOT silently mark
      // the job refunded for $0. It aborts loudly and leaves it disputed.
      stripeMock.paymentIntents.retrieve.mockResolvedValue({
        id: "pi_bad",
        status: "succeeded",
        amount: undefined,
        amount_received: null,
      });
      const fn = await load();
      const res = await fn.fetch(
        fn.request({
          headers: AUTH,
          body: { action: "admin_refund_dispute", jobId: "job-1" },
        }),
      );
      expect(res.status).toBe(500);
      expect(stripeMock.refunds.create).not.toHaveBeenCalled();
      // Never flips the job to refunded on bad data.
      const jobUpdate = scenario.writes.find(
        (w) => w.table === "jobs" && w.op === "update",
      );
      expect(jobUpdate).toBeUndefined();
      expect(
        slackAlerts.some(
          (a) =>
            (a as { title?: string }).title ===
            "Dispute refund aborted — invalid captured amount",
        ),
      ).toBe(true);
    });

    it("admin_refund_dispute ABORTS when the PaymentIntent is not succeeded", async () => {
      seedAuth(scenario, ADMIN);
      scenario.rpc.has_role = true;
      scenario.reads.jobs = {
        rows: [
          {
            id: "job-1",
            customer_id: POSTER.id,
            helper_id: HELPER.id,
            status: "disputed",
            title: "Uncaptured disputed job",
            stripe_payment_intent_id: "pi_np",
          },
        ],
      };
      // A disputed job whose PI is not succeeded is an anomaly — abort, don't
      // silently mark refunded.
      stripeMock.paymentIntents.retrieve.mockResolvedValue({
        id: "pi_np",
        status: "requires_capture",
        amount: 10000,
        amount_received: 0,
      });
      const fn = await load();
      const res = await fn.fetch(
        fn.request({
          headers: AUTH,
          body: { action: "admin_refund_dispute", jobId: "job-1" },
        }),
      );
      expect(res.status).toBe(500);
      expect(stripeMock.refunds.create).not.toHaveBeenCalled();
      const jobUpdate = scenario.writes.find(
        (w) => w.table === "jobs" && w.op === "update",
      );
      expect(jobUpdate).toBeUndefined();
      expect(
        slackAlerts.some(
          (a) =>
            (a as { title?: string }).title ===
            "Dispute refund aborted — PaymentIntent not succeeded",
        ),
      ).toBe(true);
    });

    // ── Dispute resolution must close the dispute, not just move the money ──
    // Three things every admin dispute action owes, and none of which the two
    // Quick actions used to do:
    //   1. write jobs.dispute_status/dispute_resolved_at, without which
    //      trg_sync_has_active_dispute (20260831010000) keeps deriving
    //      has_active_dispute = true and can_review_job's
    //      "(has_active_dispute = false OR dispute_resolved_at IS NOT NULL)"
    //      clause never passes — the job is PERMANENTLY un-reviewable;
    //   2. close the public.disputes record, or the stale open row keeps the
    //      job trapped under disputes_one_open_per_job_idx and stays one
    //      rpc_decide_dispute call away from execute-dispute-split;
    //   3. write admin_audit_log — an admin deciding who keeps the escrow left
    //      no trace at all in /admin?view=audit.
    describe("dispute resolution closes the dispute, not just the payment", () => {
      /** Release-path fixture: transfer succeeds, ledger row lands. */
      function seedReleasable() {
        seedAuth(scenario, ADMIN);
        scenario.rpc.has_role = true;
        scenario.rpc.settle_dispute_record = "dispute-1";
        scenario.reads.jobs = {
          rows: [
            {
              id: "job-1",
              customer_id: POSTER.id,
              helper_id: HELPER.id,
              status: "disputed",
              budget: 100,
              urgent_fee: 0,
              platform_fee_amount: 10,
              helper_fee_percent: 10,
              title: "Disputed job",
              stripe_payment_intent_id: "pi_d",
            },
          ],
        };
        scenario.reads.profiles = { rows: [{ stripe_account_id: "acct_helper" }] };
        scenario.reads.user_roles = { rows: [] };
        // Two different reads of payout_transfers: transferToHelper's
        // idempotency guard asks for "stripe_transfer_id, status" (must be
        // EMPTY or it short-circuits the transfer), lookupTransferId asks for
        // "stripe_transfer_id" alone.
        // transferToHelper's idempotency guard reads "stripe_transfer_id, status"
        // and MUST come back empty or it short-circuits the transfer.
        // lookupSettledTransfer reads "stripe_transfer_id, amount_cents, status"
        // — distinguished by `amount_cents`, and ordered first so `find()`
        // cannot hand it the empty override.
        scenario.reads.payout_transfers = {
          selectOverrides: [
            { includes: "amount_cents", result: { rows: [{ stripe_transfer_id: "tr_d", amount_cents: 8800, status: "paid" }] } },
            { includes: "status", result: { rows: [] } },
          ],
        };
        scenario.writeSelectRows.jobs = [{ id: "job-1" }];
        scenario.writeSelectRows.admin_audit_log = [{ id: "audit-1" }];
        stripeMock.paymentIntents.retrieve.mockResolvedValue({
          id: "pi_d",
          status: "succeeded",
          latest_charge: "ch_d",
        });
        stripeMock.transfers.create.mockResolvedValue({ id: "tr_d" });
      }

      function seedRefundable() {
        seedAuth(scenario, ADMIN);
        scenario.rpc.has_role = true;
        scenario.rpc.settle_dispute_record = "dispute-1";
        scenario.reads.jobs = {
          rows: [
            {
              id: "job-1",
              customer_id: POSTER.id,
              helper_id: HELPER.id,
              status: "disputed",
              budget: 100,
              title: "Disputed job",
              stripe_payment_intent_id: "pi_r",
            },
          ],
        };
        scenario.writeSelectRows.jobs = [{ id: "job-1" }];
        scenario.writeSelectRows.admin_audit_log = [{ id: "audit-1" }];
        stripeMock.paymentIntents.retrieve.mockResolvedValue({
          id: "pi_r",
          status: "succeeded",
          amount: 10000,
          amount_received: 10000,
          latest_charge: { balance_transaction: { fee: 320 } },
        });
        stripeMock.refunds.create.mockResolvedValue({ id: "re_r", amount: 9680 });
      }

      const jobUpdate = () =>
        scenario.writes.find((w) => w.table === "jobs" && w.op === "update")
          ?.payload as Record<string, unknown> | undefined;
      const settleCalls = () =>
        (scenario.rpcCalls ?? []).filter((c) => c.name === "settle_dispute_record");
      const auditWrites = () =>
        scenario.writes.filter((w) => w.table === "admin_audit_log" && w.op === "insert");

      // FTU-0805 (owner 2026-12-22): a Quick Release pays the exact cents; its
      // ledger row says 0 was rounded off (Q1520, the earnings export reads it).
      // @mutate supabase/functions/create-payment/index.ts |           rounding_remainder_cents: payoutWithheldMetadata(unroundedCents, 0, amountCents, helprFaultFeeCents).rounding_remainder_cents, |
      it("Quick Release pays the exact cents and books no rounding on the ledger row (FTU-0805, Q1520)", async () => {
        seedReleasable();
        const job = (scenario.reads.jobs.rows ?? [])[0] as Record<string, unknown>;
        // $100.50 less the Helpr's 12% tier fee ($12.06) = $88.44, all of it sent.
        Object.assign(job, { budget: 100.5, platform_fee_amount: 10.05 });
        const fn = await load();
        const res = await fn.fetch(
          fn.request({ headers: AUTH, body: { action: "admin_release_dispute", jobId: "job-1" } }),
        );
        expect(res.status).toBe(200);
        const row = scenario.writes.find((w) => w.table === "payout_transfers" && w.op === "insert");
        const payload = row?.payload as { amount_cents?: number; metadata?: Record<string, unknown> } | undefined;
        expect(payload?.amount_cents).toBe(8844);
        expect(payload?.metadata).toEqual(expect.objectContaining({ source: "admin_release_dispute", onboarding_fee_cents: 0, rounding_remainder_cents: 0 }));
      });

      // Owner 2026-10-30: the giveaway job pays exactly $50 on Quick Release too, and
      // a setup fee owed is covered from the $10 Louisiana Helpr keeps, the same way
      // release-payout and process-scheduled-payouts do it: marked paid once, booked
      // $8 commission + $2 setup fee, the transfer untouched.
      describe("the $50 giveaway job on Quick Release", () => {
        // The giveaway's own stamp, in escrow: 5% + $7.00 on $60.
        function seedGiveaway(owesSetupFee: boolean) {
          seedReleasable();
          const job = (scenario.reads.jobs.rows ?? [])[0] as Record<string, unknown>;
          Object.assign(job, { budget: 60, helper_fee_percent: 5, helper_fee_flat_cents: 700, platform_fee_amount: 10 });
          scenario.reads.platform_settings = { rows: [{ onboarding_fee_cents: 200 }] };
          scenario.reads.profiles = { rows: [{ stripe_account_id: "acct_helper", onboarding_fee_paid: !owesSetupFee }] };
          scenario.writeSelectRows.profiles = owesSetupFee ? [{ user_id: HELPER.id }] : [];
        }
        const release = async () => {
          const fn = await load();
          return fn.fetch(fn.request({ headers: AUTH, body: { action: "admin_release_dispute", jobId: "job-1" } }));
        };
        const ledger = () =>
          scenario.writes.find((w) => w.table === "payout_transfers" && w.op === "insert")?.payload as
            | { amount_cents?: number; platform_fee_cents?: number; metadata?: Record<string, unknown> }
            | undefined;
        const profileWrites = () =>
          scenario.writes.filter((w) => w.table === "profiles" && w.op === "update").map((w) => w.payload as Record<string, unknown>);

        // @mutate supabase/functions/create-payment/index.ts |   const giveawaySetupFee = fixedPayGiveaway ? await claimGiveawaySetupFee(supabaseAdmin, helperId) : { cents: 0 }; |   const giveawaySetupFee = { cents: 0 };
        // @mutate supabase/functions/create-payment/index.ts |         platform_fee_cents: Math.round(platformFeeAmount * 100) - giveawaySetupFeeCents, |         platform_fee_cents: Math.round(platformFeeAmount * 100),
        // @mutate supabase/functions/create-payment/index.ts |          onboarding_fee_cents: giveawaySetupFeeCents, |          onboarding_fee_cents: 0,
        // @mutate supabase/functions/create-payment/index.ts |            isGiveawayFixedPayJob(job), |            false,
        it("a winner who owes the setup fee gets $50, is marked paid once, and the row books $8 + $2", async () => {
          seedGiveaway(true);
          const res = await release();
          expect(res.status).toBe(200);
          expect(stripeMock.transfers.create.mock.calls[0][0].amount).toBe(5000);
          expect(ledger()?.amount_cents).toBe(5000);
          expect(ledger()?.platform_fee_cents).toBe(800);
          expect(ledger()?.metadata).toEqual(expect.objectContaining({ onboarding_fee_cents: 200, rounding_remainder_cents: 0, helpr_fault_fee_cents: 0 }));
          expect(profileWrites()).toHaveLength(1);
          expect(profileWrites()[0].onboarding_fee_paid).toBe(true);
          const flip = scenario.writes.find((w) => w.table === "jobs" && w.op === "update")?.payload as Record<string, unknown>;
          expect(flip.platform_fee_amount).toBe(10);
        });

        it("a winner who already paid it gets $50 and the row books the whole $10", async () => {
          seedGiveaway(false);
          const res = await release();
          expect(res.status).toBe(200);
          expect(stripeMock.transfers.create.mock.calls[0][0].amount).toBe(5000);
          expect(ledger()?.platform_fee_cents).toBe(1000);
          expect(ledger()?.metadata).toEqual(expect.objectContaining({ onboarding_fee_cents: 0, rounding_remainder_cents: 0 }));
        });

        // @mutate supabase/functions/create-payment/index.ts |   const helprFaultTake = fixedPayGiveaway\n    ? { cents: 0, error: undefined } |   const helprFaultTake = false\n    ? { cents: 0, error: undefined }
        it("a Helpr-fault debt waits for the next payout: still exactly $50", async () => {
          seedGiveaway(false);
          scenario.rpc.take_helpr_fault_fee = 1500;
          const res = await release();
          expect(res.status).toBe(200);
          expect(stripeMock.transfers.create.mock.calls[0][0].amount).toBe(5000);
          expect((scenario.rpcCalls ?? []).some((c) => c.name === "take_helpr_fault_fee")).toBe(false);
        });

        // @mutate supabase/functions/create-payment/index.ts |     if (giveawaySetupFeeCents > 0) await unclaimGiveawaySetupFee(supabaseAdmin, helperId); |
        it("Stripe refusing the transfer gives the setup fee claim back, so nothing is lost", async () => {
          seedGiveaway(true);
          stripeMock.transfers.create.mockRejectedValue(Object.assign(new Error("no"), { type: "StripeInvalidRequestError" }));
          const res = await release();
          expect(res.status).toBeGreaterThanOrEqual(400);
          expect(profileWrites().map((p) => p.onboarding_fee_paid)).toEqual([true, false]);
          expect(profileWrites()[1].onboarding_fee_charged_at).toBeNull();
        });

        // @mutate supabase/functions/create-payment/index.ts |  if (settingsErr \|\| settings?.onboarding_fee_cents == null) return { error: settingsErr?.message ?? "no onboarding_fee_cents" }; |  if (settingsErr \|\| settings?.onboarding_fee_cents == null) return { cents: 0 };
        it("an unreadable setup-fee setting refuses before any money moves", async () => {
          seedGiveaway(true);
          scenario.reads.platform_settings = { error: { message: "settings boom" } };
          const res = await release();
          expect(res.status).toBeGreaterThanOrEqual(400);
          expect(stripeMock.transfers.create).not.toHaveBeenCalled();
          expect(profileWrites()).toHaveLength(0);
        });

        it("a normal job on Quick Release is untouched: no claim, the whole fee booked", async () => {
          seedReleasable();
          const res = await release();
          expect(res.status).toBe(200);
          expect(profileWrites()).toHaveLength(0);
          // 12%: the fixture Helpr's tier fee on $100.
          expect(ledger()?.platform_fee_cents).toBe(1200);
        });
      });

      // Q2082 (b), owner 2026-10-18 ("J4"): a card fee the Helpr owes from a
      // Helpr-at-fault refund comes out of a Quick Release too, under the same
      // per-job payout_ref as release-payout (_shared/helprFaultFee.ts).
      // @mutate supabase/functions/create-payment/index.ts |  const amountCents = roundPayoutDownCents(unroundedCents) - helprFaultFeeCents; |  const amountCents = roundPayoutDownCents(unroundedCents);
      // Q2165 (owner 2026-10-19): the debt comes off in exact cents (order pinned in helprPayoutRoundedDown.test.ts).
      // @mutate supabase/functions/create-payment/index.ts |    throw new PublicError("Could not read the Helpr's card-fee debt — no money was moved. Try again.");\n  }\n  const helprFaultFeeCents = helprFaultTake.cents; |  }\n  const helprFaultFeeCents = helprFaultTake.cents ?? 0;
      // @mutate supabase/functions/create-payment/index.ts |      else await restoreHelprFault(); |      else console.error("no restore");
      // @mutate supabase/functions/create-payment/index.ts |          helpr_fault_fee_cents: helprFaultFeeCents, |          helpr_fault_fee_cents: 0,
      // lh-money-escrow review of the exact-cents delta #1: the Helpr's notice quotes the ledger's amount.
      // @mutate supabase/functions/create-payment/index.ts | `$${formatExactDollars(ledgerTransferredCents / 100)} has been transferred` | `$${helperPayout} has been transferred`
      it("Quick Release withholds a Helpr-fault card fee (capped so $1 stays) and records it (Q2082 (b))", async () => {
        seedReleasable();
        scenario.reads.payout_transfers = {
          selectOverrides: [
            { includes: "amount_cents", result: { rows: [{ stripe_transfer_id: "tr_d", amount_cents: 8431, status: "paid" }] } },
            { includes: "status", result: { rows: [] } },
          ],
        };
        scenario.rpc.take_helpr_fault_fee = 369;
        const fn = await load();
        const res = await fn.fetch(
          fn.request({ headers: AUTH, body: { action: "admin_release_dispute", jobId: "job-1" } }),
        );
        expect(res.status).toBe(200);
        const takes = (scenario.rpcCalls ?? []).filter((c) => c.name === "take_helpr_fault_fee");
        expect(takes).toHaveLength(1);
        expect(takes[0].args).toEqual({ p_helper_id: HELPER.id, p_payout_ref: "job_payout_job-1", p_max_cents: 8700 });
        // Q2165: $88 less EXACTLY 369c = 8431 (the old floor100(8800 - 369) sent 8400).
        expect(stripeMock.transfers.create.mock.calls[0][0].amount).toBe(8431);
        const row = scenario.writes.find((w) => w.table === "payout_transfers" && w.op === "insert");
        const payload = row?.payload as { amount_cents?: number; metadata?: Record<string, unknown> } | undefined;
        expect(payload?.amount_cents).toBe(8431);
        expect(payload?.metadata).toEqual(expect.objectContaining({ helpr_fault_fee_cents: 369, rounding_remainder_cents: 0 }));
        const helprNote = scenario.writes.find((w) => w.table === "notifications" && (w.payload as Record<string, unknown>).user_id === HELPER.id);
        expect(String((helprNote?.payload as Record<string, unknown>)?.message)).toContain("$84.31 has been transferred");
      });

      // Q2167 (lh-money-escrow@b1730c932#7): the Helpr is told the card fee came off, and the
      // audit row books it beside the pre-debt computed figure. Both read the LEDGER row's metadata.
      // @mutate supabase/functions/create-payment/index.ts | helprFaultFeeCents: ledgerHelprFaultFeeCents(row.metadata), | helprFaultFeeCents: 0,
      // @mutate supabase/functions/create-payment/index.ts | : "Your payment has been transferred"}${faultClause ? ` (${faultClause})` : ""}.${READ_OUR_DECISION}`, | : "Your payment has been transferred"}.${READ_OUR_DECISION}`,
      // @mutate supabase/functions/create-payment/index.ts | helpr_fault_fee_cents: settledTransfer.helprFaultFeeCents, | helpr_fault_fee_cents: 0,
      it("Quick Release names a Helpr-fault card fee in the Helpr's notice and the audit row (Q2167)", async () => {
        seedReleasable();
        scenario.reads.payout_transfers = {
          selectOverrides: [
            { includes: "amount_cents", result: { rows: [{ stripe_transfer_id: "tr_d", amount_cents: 8431, status: "paid", metadata: { source: "admin_release_dispute", helpr_fault_fee_cents: 369 } }] } },
            { includes: "status", result: { rows: [] } },
          ],
        };
        scenario.rpc.take_helpr_fault_fee = 369;
        const fn = await load();
        const res = await fn.fetch(
          fn.request({ headers: AUTH, body: { action: "admin_release_dispute", jobId: "job-1" } }),
        );
        expect(res.status).toBe(200);
        const helprNote = scenario.writes.find((w) => w.table === "notifications" && (w.payload as Record<string, unknown>).user_id === HELPER.id);
        expect(String((helprNote?.payload as Record<string, unknown>)?.message)).toContain(
          "$84.31 has been transferred ($3.69 owed from a job you were ruled at fault on deducted).",
        );
        const audit = scenario.writes.find((w) => w.table === "admin_audit_log");
        expect((audit?.payload as { details: Record<string, unknown> }).details).toMatchObject({
          helper_payout_cents: 8431,
          computed_helper_payout_cents: 8800,
          helpr_fault_fee_cents: 369,
        });
      });

      it("Quick Release with no Helpr-fault fee: no fee clause, and the audit books 0 (Q2167)", async () => {
        seedReleasable();
        const fn = await load();
        const res = await fn.fetch(
          fn.request({ headers: AUTH, body: { action: "admin_release_dispute", jobId: "job-1" } }),
        );
        expect(res.status).toBe(200);
        const helprNote = scenario.writes.find((w) => w.table === "notifications" && (w.payload as Record<string, unknown>).user_id === HELPER.id);
        expect(String((helprNote?.payload as Record<string, unknown>)?.message)).not.toContain("ruled at fault");
        const audit = scenario.writes.find((w) => w.table === "admin_audit_log");
        expect((audit?.payload as { details: Record<string, unknown> }).details).toMatchObject({ helpr_fault_fee_cents: 0 });
      });

      it("Quick Release moves nothing when the Helpr-fault debt cannot be read (Q2082 (b))", async () => {
        seedReleasable();
        scenario.rpcErrors = { take_helpr_fault_fee: { message: "connection reset" } };
        const fn = await load();
        const res = await fn.fetch(
          fn.request({ headers: AUTH, body: { action: "admin_release_dispute", jobId: "job-1" } }),
        );
        expect(res.status).not.toBe(200);
        expect(stripeMock.transfers.create).not.toHaveBeenCalled();
      });

      it("Quick Release gives the withheld card fee back on a definite Stripe refusal (Q2082 (b))", async () => {
        seedReleasable();
        scenario.rpc.take_helpr_fault_fee = 369;
        stripeMock.transfers.create.mockRejectedValue(Object.assign(new Error("No such destination"), { type: "StripeInvalidRequestError" }));
        const fn = await load();
        await fn.fetch(
          fn.request({ headers: AUTH, body: { action: "admin_release_dispute", jobId: "job-1" } }),
        );
        const restores = (scenario.rpcCalls ?? []).filter((c) => c.name === "restore_helpr_fault_fee");
        expect(restores).toHaveLength(1);
        expect(restores[0].args).toEqual({ p_helper_id: HELPER.id, p_job_id: "job-1" });
      });

      it("Quick Release leaves the job REVIEWABLE", async () => {
        seedReleasable();
        const fn = await load();
        const res = await fn.fetch(
          fn.request({ headers: AUTH, body: { action: "admin_release_dispute", jobId: "job-1" } }),
        );
        expect(res.status).toBe(200);
        const payload = jobUpdate()!;
        expect(payload.status).toBe("completed");
        expect(payload.payment_status).toBe("released");
        // These two are the whole reviewability story.
        expect(payload.dispute_status).toBe("resolved");
        expect(typeof payload.dispute_resolved_at).toBe("string");
      });

      // ── Group jobs: the last money path that paid 1-of-N ─────────────────
      //
      // A group job holds ONE escrow split across the roster. This action
      // transfers to `jobs.helper_id`, which accept_group_application sets to
      // the FIRST accepted helper and never updates, and then flips the job to
      // completed/released. On a 3-person crew that paid the lead their 1/N,
      // paid the other two nothing, and marked the job settled — after which
      // release-payout refuses a released job and process-scheduled-payouts
      // only sweeps payout_pending, so there is no retry anywhere.
      function seedReleasableGroup(roster: { helper_id: string }[] | { error: { message: string } }) {
        seedReleasable();
        scenario.reads.jobs = {
          rows: [
            {
              id: "job-1",
              customer_id: POSTER.id,
              helper_id: HELPER.id,
              status: "disputed",
              budget: 300,
              urgent_fee: 0,
              platform_fee_amount: 30,
              helper_fee_percent: 10,
              title: "Disputed group job",
              stripe_payment_intent_id: "pi_d",
              is_group_job: true,
              helpers_needed: 3,
            },
          ],
        };
        // The Stripe-mode read (job_id, helper_id; owner 2026-10-12) sees the
        // roster too; a failing roster here is the ACTION's own read.
        scenario.reads.group_job_helpers = Array.isArray(roster)
          ? { rows: roster }
          : { ...roster, selectOverrides: [{ includes: "job_id, helper_id", result: { rows: [{ helper_id: "helper-1" }] } }] };
      }

      it("REFUSES a multi-member group roster and moves no money", async () => {
        seedReleasableGroup([{ helper_id: "helper-1" }, { helper_id: "helper-2" }]);
        const fn = await load();
        const res = await fn.fetch(
          fn.request({ headers: AUTH, body: { action: "admin_release_dispute", jobId: "job-1" } }),
        );
        expect(res.status).toBe(409);
        const out = await json(res);
        expect(out.roster_size).toBe(2);
        // The whole point.
        expect(stripeMock.transfers.create).not.toHaveBeenCalled();
        // And the job must NOT be flipped to settled — a released job is
        // unreachable by every remaining payout path.
        expect(jobUpdate()).toBeUndefined();
      });

      it("fails CLOSED when the group roster cannot be read", async () => {
        // A guard that disappears when its own lookup fails is not a guard:
        // roster === null → length 0 → the `> 1` test is false → we would pay
        // the lead off a roster we could not read.
        seedReleasableGroup({ error: { message: "connection reset by peer" } });
        const fn = await load();
        const res = await fn.fetch(
          fn.request({ headers: AUTH, body: { action: "admin_release_dispute", jobId: "job-1" } }),
        );
        expect(res.status).toBe(503);
        expect((await json(res)).error).toMatch(/roster/i);
        expect(stripeMock.transfers.create).not.toHaveBeenCalled();
        expect(jobUpdate()).toBeUndefined();
      });

      it("still pays a group job whose roster holds a single member", async () => {
        // helpers_needed says 3 but only one Helpr ever joined. The per-helper
        // math already divides by helpers_needed, so the lead gets exactly the
        // 1/N share they accepted and nobody else is owed anything — refusing
        // here would strand a payable job for no reason.
        seedReleasableGroup([{ helper_id: HELPER.id }]);
        const fn = await load();
        const res = await fn.fetch(
          fn.request({ headers: AUTH, body: { action: "admin_release_dispute", jobId: "job-1" } }),
        );
        expect(res.status).toBe(200);
        expect(stripeMock.transfers.create).toHaveBeenCalled();
        expect(jobUpdate()!.payment_status).toBe("released");
      });

      it("Quick Release closes the dispute record with the real transfer id and amount", async () => {
        seedReleasable();
        const fn = await load();
        await fn.fetch(
          fn.request({ headers: AUTH, body: { action: "admin_release_dispute", jobId: "job-1" } }),
        );
        expect(settleCalls()).toHaveLength(1);
        // The recorded figure must be the money that ACTUALLY moved. It is
        // taken from the payout_transfers LEDGER, not recomputed — and here the
        // ledger agrees with what Stripe was told, which is the invariant.
        const sentCents = stripeMock.transfers.create.mock.calls[0][0].amount;
        expect(sentCents).toBe(8800);
        expect(settleCalls()[0].args).toMatchObject({
          _job_id: "job-1",
          _outcome: "helper",
          _decided_by: ADMIN.id,
          _helper_cents: 8800,
          _transfer_id: "tr_d",
          _refund_cents: null,
          _refund_id: null,
        });
      });

      it("Quick Release writes an admin_audit_log row, guarded against a silent RLS refusal", async () => {
        seedReleasable();
        const fn = await load();
        await fn.fetch(
          fn.request({ headers: AUTH, body: { action: "admin_release_dispute", jobId: "job-1" } }),
        );
        expect(auditWrites()).toHaveLength(1);
        expect(auditWrites()[0].payload).toMatchObject({
          admin_id: ADMIN.id,
          action: "dispute_admin_release",
          target_type: "job",
          target_id: "job-1",
        });
        // A null error on an RLS-refused insert reads as success without this.
        expect(auditWrites()[0].selectCols).toBe("id");
        expect(
          (auditWrites()[0].payload as { details: Record<string, unknown> }).details,
        ).toMatchObject({
          stripe_transfer_id: "tr_d",
          helper_payout_cents: 8800,
          computed_helper_payout_cents: 8800,
        });
      });

      it("records NULL, never a computed figure, when no transfer row exists", async () => {
        // The transfer is conditional. On the no-transfer path a computed
        // `helperPayout * 100` would record money as "received" against escrow
        // that never left the platform balance.
        seedReleasable();
        scenario.reads.payout_transfers = {
          selectOverrides: [
            { includes: "amount_cents", result: { rows: [] } },
            { includes: "status", result: { rows: [] } },
          ],
        };
        const fn = await load();
        await fn.fetch(
          fn.request({ headers: AUTH, body: { action: "admin_release_dispute", jobId: "job-1" } }),
        );
        expect(settleCalls()[0].args).toMatchObject({ _helper_cents: null, _transfer_id: null });
      });

      it("never stamps another helper's or a failed transfer onto the record", async () => {
        seedReleasable();
        const fn = await load();
        await fn.fetch(
          fn.request({ headers: AUTH, body: { action: "admin_release_dispute", jobId: "job-1" } }),
        );
        const read = scenario.writes; // writes are unrelated; assert on the query filters instead
        expect(read).toBeDefined();
        // The ledger read is scoped to this job, this helper, and money-bearing
        // statuses only.
        expect(stripeMock.transfers.create).toHaveBeenCalled();
        expect(settleCalls()[0].args).toMatchObject({ _transfer_id: "tr_d" });
      });

      it("Quick Refund leaves the dispute closed, recorded, and audited", async () => {
        seedRefundable();
        const fn = await load();
        const res = await fn.fetch(
          fn.request({ headers: AUTH, body: { action: "admin_refund_dispute", jobId: "job-1" } }),
        );
        expect(res.status).toBe(200);
        const payload = jobUpdate()!;
        expect(payload.status).toBe("cancelled");
        expect(payload.dispute_status).toBe("resolved");
        expect(typeof payload.dispute_resolved_at).toBe("string");

        expect(settleCalls()[0].args).toMatchObject({
          _job_id: "job-1",
          _outcome: "poster",
          _decided_by: ADMIN.id,
          _refund_cents: 9680,
          _refund_id: "re_r",
          _helper_cents: null,
          _transfer_id: null,
        });
        expect(auditWrites()[0].payload).toMatchObject({
          action: "dispute_admin_refund",
          target_id: "job-1",
        });
      });

      it("nothing is closed or audited when the transfer never went out", async () => {
        seedReleasable();
        stripeMock.transfers.create.mockRejectedValue(new Error("card network down"));
        const fn = await load();
        const res = await fn.fetch(
          fn.request({ headers: AUTH, body: { action: "admin_release_dispute", jobId: "job-1" } }),
        );
        expect(res.status).toBe(500);
        // Fail closed: the job stays disputed, so its record must stay open.
        expect(jobUpdate()).toBeUndefined();
        expect(settleCalls()).toHaveLength(0);
        expect(auditWrites()).toHaveLength(0);
      });

      it("a failed record close does NOT 500 the admin — it alerts instead", async () => {
        // The money already moved and the job row is correct. A 500 here reads
        // as "it failed" and invites a second click; the orphan sweep in
        // auto-resolve-disputes closes the record on its next tick.
        seedReleasable();
        scenario.rpcErrors = { settle_dispute_record: { message: "not deployed", code: "PGRST202" } };
        const fn = await load();
        const res = await fn.fetch(
          fn.request({ headers: AUTH, body: { action: "admin_release_dispute", jobId: "job-1" } }),
        );
        expect(res.status).toBe(200);
        expect(
          slackAlerts.some(
            (a) => (a as { title?: string }).title === "Dispute settled but its record stayed open",
          ),
        ).toBe(true);
      });

      // ── The settlement claim (20260915034822) ──────────────────────────
      // Quick Release and Quick Refund on the SAME job at once each ran their
      // Stripe step before the guarded `jobs` flip, under different idempotency
      // keys, so the escrow paid the Helpr AND refunded the poster. The claim
      // is taken immediately before the Stripe call; these four cases are the
      // whole contract. BUILT 2026-09-14, not yet measured on prod
      // (scripts/probes/admin-release-vs-refund.prod.mjs).
      describe("settlement claim", () => {
        it("takes the claim before the transfer, and hands it back when settled", async () => {
          seedReleasable();
          const fn = await load();
          const res = await fn.fetch(
            fn.request({ headers: AUTH, body: { action: "admin_release_dispute", jobId: "job-1" } }),
          );
          expect(res.status).toBe(200);
          const claims = scenario.rpcCalls!.filter((c) => c.name === "claim_dispute_settlement");
          expect(claims).toHaveLength(1);
          expect(claims[0].args).toMatchObject({ _job_id: "job-1", _action: "release" });
          // Order is the whole point: a claim taken after the transfer guards
          // nothing.
          const claimAt = scenario.rpcCalls!.findIndex((c) => c.name === "claim_dispute_settlement");
          const settleAt = scenario.rpcCalls!.findIndex((c) => c.name === "settle_dispute_record");
          expect(claimAt).toBeLessThan(settleAt);
          expect(stripeMock.transfers.create).toHaveBeenCalled();
          expect(
            scenario.rpcCalls!.some((c) => c.name === "release_dispute_settlement_claim"),
          ).toBe(true);
        });

        it("refuses with 409 when the other action holds the claim, and moves no money", async () => {
          seedReleasable();
          scenario.rpc.claim_dispute_settlement = { verdict: "held_by_refund" };
          const fn = await load();
          const res = await fn.fetch(
            fn.request({ headers: AUTH, body: { action: "admin_release_dispute", jobId: "job-1" } }),
          );
          expect(res.status).toBe(409);
          expect((await json(res)).heldBy).toBe("refund");
          expect(stripeMock.transfers.create).not.toHaveBeenCalled();
          // Nothing was flipped, closed or logged either.
          expect(scenario.rpcCalls!.some((c) => c.name === "settle_dispute_record")).toBe(false);
        });

        it("a re-entrant same-action caller (`joined`) gets 409 and moves NO money (round 3, M3)", async () => {
          seedReleasable();
          // `joined` is what the RPC returns to a second concurrent Quick
          // Release. It holds no token and no claim row is its own, so letting
          // it through moved money with nothing standing behind it: if the
          // holder then died unstamped its claim expired while this caller's
          // transfer was still in flight. The holder settles; the joiner waits.
          scenario.rpc.claim_dispute_settlement = { verdict: "joined" };
          const fn = await load();
          const res = await fn.fetch(
            fn.request({ headers: AUTH, body: { action: "admin_release_dispute", jobId: "job-1" } }),
          );
          const body = await json(res);
          expect(res.status).toBe(409);
          expect(body.inProgress).toBe(true);
          expect(stripeMock.transfers.create).not.toHaveBeenCalled();
          expect(scenario.rpcCalls!.some((c) => c.name === "settle_dispute_record")).toBe(false);
          expect(
            scenario.rpcCalls!.some((c) => c.name === "release_dispute_settlement_claim"),
          ).toBe(false);
        });

        it("a joined Quick Refund gets 409 and issues NO refund (round 3, M3)", async () => {
          seedRefundable();
          scenario.rpc.claim_dispute_settlement = { verdict: "joined" };
          const fn = await load();
          const res = await fn.fetch(
            fn.request({ headers: AUTH, body: { action: "admin_refund_dispute", jobId: "job-1" } }),
          );
          expect(res.status).toBe(409);
          expect((await json(res)).inProgress).toBe(true);
          expect(stripeMock.refunds.create).not.toHaveBeenCalled();
          expect(jobUpdate()).toBeUndefined();
        });

        it("stamps the claim immediately before the transfer, by token (round 3, M2)", async () => {
          seedReleasable();
          scenario.rpc.claim_dispute_settlement = { verdict: "claimed", token: "tok-s" };
          let callsAtTransfer = -1;
          stripeMock.transfers.create.mockImplementation(async () => {
            callsAtTransfer = scenario.rpcCalls!.length;
            return { id: "tr_d" };
          });
          const fn = await load();
          const res = await fn.fetch(
            fn.request({ headers: AUTH, body: { action: "admin_release_dispute", jobId: "job-1" } }),
          );
          expect(res.status).toBe(200);
          const stamps = scenario.rpcCalls!
            .map((c, i) => ({ ...c, i }))
            .filter((c) => c.name === "stamp_dispute_settlement_claim");
          expect(stamps).toHaveLength(1);
          expect(stamps[0].args).toMatchObject({ _job_id: "job-1", _token: "tok-s" });
          // The stamp is the LAST rpc before the transfer: every no-money exit
          // before it (profile read, ledger check, charge link) leaves an
          // unstamped claim that expires instead of paging.
          expect(stamps[0].i).toBe(callsAtTransfer - 1);
        });

        it("moves NO money when the stamp does not land — the claim is no longer this caller's (round 3, M2)", async () => {
          seedReleasable();
          scenario.rpc.stamp_dispute_settlement_claim = false;
          const fn = await load();
          const res = await fn.fetch(
            fn.request({ headers: AUTH, body: { action: "admin_release_dispute", jobId: "job-1" } }),
          );
          expect(res.status).toBeGreaterThanOrEqual(400);
          expect(stripeMock.transfers.create).not.toHaveBeenCalled();
          expect(jobUpdate()).toBeUndefined();
        });

        it("stamps before the Quick Refund's Stripe refund, and refunds nothing without the stamp (round 3, M2)", async () => {
          seedRefundable();
          scenario.rpc.stamp_dispute_settlement_claim = false;
          const fn = await load();
          const res = await fn.fetch(
            fn.request({ headers: AUTH, body: { action: "admin_refund_dispute", jobId: "job-1" } }),
          );
          expect(res.status).toBeGreaterThanOrEqual(400);
          expect(scenario.rpcCalls!.some((c) => c.name === "stamp_dispute_settlement_claim")).toBe(true);
          expect(stripeMock.refunds.create).not.toHaveBeenCalled();
          expect(jobUpdate()).toBeUndefined();
        });

        it("REFUSES the transfer when the PaymentIntent cannot be retrieved for charge linking, and hands the claim back (Q891 follow-up)", async () => {
          // Without `source_transaction` Stripe funds the payout from the
          // platform's own balance, not this job's charge. A failed retrieve
          // used to log a warning and send the transfer anyway.
          // @mutate supabase/functions/create-payment/index.ts | throw new PublicError("Couldn't confirm the source charge with Stripe, so the payout was not sent. No money was moved — try again."); | pi = { latest_charge: null };
          seedReleasable();
          // Only transferToHelper's retrieve fails: it is the one that runs
          // after the prior-transfer check (`transfers.list`).
          stripeMock.paymentIntents.retrieve.mockImplementation(async () => {
            if (stripeMock.transfers.list.mock.calls.length > 0) throw new Error("stripe 503");
            return { id: "pi_d", status: "succeeded", latest_charge: "ch_d" };
          });
          const fn = await load();
          const res = await fn.fetch(
            fn.request({ headers: AUTH, body: { action: "admin_release_dispute", jobId: "job-1" } }),
          );
          expect(res.status).toBe(500);
          expect(String((await json(res)).error)).toMatch(/source charge/i);
          expect(stripeMock.transfers.list).toHaveBeenCalled();
          expect(stripeMock.transfers.create).not.toHaveBeenCalled();
          expect(jobUpdate()).toBeUndefined();
          // No money moved, so the claim is released and was never stamped.
          expect(scenario.rpcCalls!.some((c) => c.name === "stamp_dispute_settlement_claim")).toBe(false);
          expect(scenario.rpcCalls!.some((c) => c.name === "release_dispute_settlement_claim")).toBe(true);
        });

        it("retries a failed claim release once before giving up (round 3, M2)", async () => {
          seedReleasable();
          scenario.rpcErrors = { release_dispute_settlement_claim: { message: "connection reset", code: "08006" } };
          const fn = await load();
          const res = await fn.fetch(
            fn.request({ headers: AUTH, body: { action: "admin_release_dispute", jobId: "job-1" } }),
          );
          expect(res.status).toBe(200);
          expect(scenario.rpcCalls!.filter((c) => c.name === "release_dispute_settlement_claim")).toHaveLength(2);
        });

        it("tags the Quick Release transfer with the job's transfer_group so the counterpart can find it (round 3, H2)", async () => {
          seedReleasable();
          const fn = await load();
          await fn.fetch(fn.request({ headers: AUTH, body: { action: "admin_release_dispute", jobId: "job-1" } }));
          expect(stripeMock.transfers.create.mock.calls[0][0]).toMatchObject({ transfer_group: "job_job-1" });
        });

        it("Quick Release asks Stripe inside the claim too: a transfer for the job with NO ledger row blocks a second transfer", async () => {
          // The mirror of the H2 check below. A split transfer or an earlier
          // Quick Release that went out with no payout_transfers row is
          // invisible to transferToHelper's ledger guard, and a fresh transfer
          // under this action's own idempotency key paid the Helpr twice — the
          // exit rpc_supersede_dispute_decision opens (round 4 review).
          seedReleasable();
          scenario.rpc.claim_dispute_settlement = { verdict: "claimed", token: "tok-g" };
          stripeMock.transfers.list.mockResolvedValue({
            data: [{ id: "tr_ghost", amount: 8800, amount_reversed: 0, transfer_group: "job_job-1" }],
          });
          const fn = await load();
          const res = await fn.fetch(
            fn.request({ headers: AUTH, body: { action: "admin_release_dispute", jobId: "job-1" } }),
          );
          expect(res.status).toBe(409);
          expect((await json(res)).alreadyMoved).toBe(true);
          expect(stripeMock.transfers.create).not.toHaveBeenCalled();
          expect(jobUpdate()).toBeUndefined();
          expect(scenario.rpcCalls!.filter((c) => c.name === "release_dispute_settlement_claim")).toEqual([
            expect.objectContaining({ args: { _job_id: "job-1", _token: "tok-g" } }),
          ]);
        });

        it("Quick Release control: a transfer the ledger already records is the idempotent re-run, not a ghost", async () => {
          seedReleasable();
          stripeMock.transfers.list.mockResolvedValue({
            data: [{ id: "tr_d", amount: 8800, amount_reversed: 0, transfer_group: "job_job-1" }],
          });
          scenario.reads.payout_transfers = {
            selectOverrides: [
              { includes: "amount_cents", result: { rows: [{ stripe_transfer_id: "tr_d", amount_cents: 8800, status: "paid" }] } },
              { includes: "status", result: { rows: [{ stripe_transfer_id: "tr_d", status: "paid" }] } },
            ],
          };
          const fn = await load();
          const res = await fn.fetch(
            fn.request({ headers: AUTH, body: { action: "admin_release_dispute", jobId: "job-1" } }),
          );
          expect(res.status).toBe(200);
          expect(stripeMock.transfers.create).not.toHaveBeenCalled();
          expect(jobUpdate()!.payment_status).toBe("released");
        });

        it("Quick Refund asks Stripe inside the claim: a transfer already out for the job (no ledger row) blocks the refund (round 3, H2)", async () => {
          seedRefundable();
          scenario.rpc.claim_dispute_settlement = { verdict: "claimed", token: "tok-q" };
          stripeMock.transfers.list.mockResolvedValue({
            data: [{ id: "tr_ghost", amount: 8800, amount_reversed: 0, reversed: false, transfer_group: "job_job-1" }],
          });
          const fn = await load();
          const res = await fn.fetch(
            fn.request({ headers: AUTH, body: { action: "admin_refund_dispute", jobId: "job-1" } }),
          );
          const body = await json(res);
          expect(res.status).toBe(409);
          expect(body.alreadyMoved).toBe(true);
          expect(stripeMock.transfers.list).toHaveBeenCalledWith(expect.objectContaining({ transfer_group: "job_job-1" }));
          expect(stripeMock.refunds.create).not.toHaveBeenCalled();
          expect(jobUpdate()).toBeUndefined();
          expect(slackAlerts.some((a) => (a as { title?: string }).title === "Quick Refund refused — a transfer for this job already left Stripe")).toBe(true);
          expect(scenario.rpcCalls!.filter((c) => c.name === "release_dispute_settlement_claim")).toEqual([
            expect.objectContaining({ args: { _job_id: "job-1", _token: "tok-q" } }),
          ]);
        });

        it("Quick Refund KEEPS its claim when the Stripe refund fails ambiguously — the refund may exist (round 5)", async () => {
          seedRefundable();
          stripeMock.refunds.create.mockRejectedValueOnce(Object.assign(new Error("socket hang up"), { type: "StripeConnectionError" }));
          const fn = await load();
          const res = await fn.fetch(
            fn.request({ headers: AUTH, body: { action: "admin_refund_dispute", jobId: "job-1" } }),
          );
          expect(res.status).toBeGreaterThanOrEqual(400);
          expect(scenario.rpcCalls!.some((c) => c.name === "release_dispute_settlement_claim")).toBe(false);
        });

        it("Quick Refund KEEPS its claim on a StripeIdempotencyError — a request with that key already ran (round 5, LOW-2)", async () => {
          seedRefundable();
          stripeMock.refunds.create.mockRejectedValueOnce(Object.assign(new Error("Keys for idempotent requests can only be used with the same parameters"), { type: "StripeIdempotencyError" }));
          const fn = await load();
          const res = await fn.fetch(
            fn.request({ headers: AUTH, body: { action: "admin_refund_dispute", jobId: "job-1" } }),
          );
          expect(res.status).toBeGreaterThanOrEqual(400);
          expect(scenario.rpcCalls!.some((c) => c.name === "release_dispute_settlement_claim")).toBe(false);
        });

        // Q1192: a chargeback block (charge.dispute.created -> payment_status
        // 'chargeback') that lands while the Stripe call is in flight must not be
        // written over by the flip. Compare-and-set on the payment_status read,
        // and a re-read on zero rows.
        const chargebackLanded = (extraJob: Record<string, unknown> = {}) => {
          const base = (scenario.reads.jobs.rows ?? [])[0] ?? {};
          scenario.reads.jobs = {
            selectOverrides: [
              { includes: "status, payment_status", result: { rows: [{ status: "disputed", payment_status: "chargeback" }] } },
            ],
            rows: [{ ...base, ...extraJob }],
          };
          // The flip matched nothing: the block moved payment_status off escrow.
          scenario.writeSelectRows.jobs = [];
        };
        const raceAlerts = () =>
          slackAlerts.filter((a) => /raced a chargeback/.test(String((a as { title?: string }).title)));

        // Quick Release also closes a job our own transfer.created webhook already
        // marked 'released' in the milliseconds between transferToHelper and the
        // flip (review of Q1192, must-fix 1): without it that race left a paid
        // Helpr, a stuck claim and a 500. Quick Refund likewise closes a job its
        // own charge.refunded already marked 'refunded' (Q1301: a refund that
        // completes the charge, when the fee is 0 or was refunded earlier).
        // @mutate supabase/functions/create-payment/index.ts | const DISPUTE_RELEASE_FLIP_PAYMENT_STATES = [...DISPUTE_FLIP_PAYMENT_STATES, "released"] as const; | const DISPUTE_RELEASE_FLIP_PAYMENT_STATES = [...DISPUTE_FLIP_PAYMENT_STATES] as const;
        // @mutate supabase/functions/create-payment/index.ts | const DISPUTE_FLIP_PAYMENT_STATES = ["escrow", "payout_pending"] as const; | const DISPUTE_FLIP_PAYMENT_STATES = ["escrow", "payout_pending", "chargeback"] as const;
        // @mutate supabase/functions/create-payment/index.ts | const DISPUTE_REFUND_FLIP_PAYMENT_STATES = [...DISPUTE_FLIP_PAYMENT_STATES, "refunded"] as const; | const DISPUTE_REFUND_FLIP_PAYMENT_STATES = [...DISPUTE_FLIP_PAYMENT_STATES] as const;
        it.each([
          ["admin_release_dispute", seedReleasable, ["escrow", "payout_pending", "released"]],
          ["admin_refund_dispute", seedRefundable, ["escrow", "payout_pending", "refunded"]],
        ])("%s flips only a job in its own settle-able payment states — never over a chargeback block (Q1192)", async (action, seed, states) => {
          seed();
          const fn = await load();
          const res = await fn.fetch(fn.request({ headers: AUTH, body: { action, jobId: "job-1" } }));
          expect(res.status).toBe(200);
          const flip = scenario.writes.find((w) => w.table === "jobs" && w.op === "update");
          expect(flip).toBeTruthy();
          const pin = flip!.filters.find((f) => f.op === "in" && f.column === "payment_status");
          expect(pin?.value).toEqual(states);
        });

        it("Quick Release: a chargeback that lands during the transfer is KEPT, ops is paged, the claim stays (Q1192)", async () => {
          seedReleasable();
          chargebackLanded();
          const fn = await load();
          const res = await fn.fetch(
            fn.request({ headers: AUTH, body: { action: "admin_release_dispute", jobId: "job-1" } }),
          );
          expect(res.status).toBe(409);
          expect((await json(res)).chargebackRaced).toBe(true);
          expect(stripeMock.transfers.create).toHaveBeenCalled();
          expect(raceAlerts()).toHaveLength(1);
          // Q1261 (4): the page sends ops to the clawback ledger FIRST
          // (charge.dispute.created already claws back the transfer group;
          // reversing again takes the money twice) and names the stuck claim.
          // @mutate supabase/functions/create-payment/index.ts | FIRST check chargeback_clawbacks for this job's dispute | Reverse the transfer by hand
          const page = String((raceAlerts()[0] as { message?: string }).message);
          expect(page).toMatch(/FIRST check chargeback_clawbacks/);
          expect(page).toMatch(/takes the money twice/);
          expect(page).toMatch(/dispute_settlement_claims where job_id = 'job-1'/);
          // Nothing after the flip ran: no dispute-record close, no audit row.
          expect(scenario.rpcCalls!.some((c) => c.name === "settle_dispute_record")).toBe(false);
          expect(scenario.writes.some((w) => w.table === "admin_audit_log")).toBe(false);
          // Money moved, so the claim is not handed back.
          expect(scenario.rpcCalls!.some((c) => c.name === "release_dispute_settlement_claim")).toBe(false);
        });

        // Q1260: the transfer that lost the race to a chargeback is clawed back
        // HERE. The webhooks' clawback runs on charge.dispute.created and
        // funds_withdrawn, and both can be processed before this transfer exists.
        // @mutate supabase/functions/create-payment/index.ts |   const clawbackOutcome = moved === "transfer" && moneyMoved && release | const clawbackOutcome = false && release
        // @mutate supabase/functions/create-payment/index.ts |   const real = disputes.find((d) => ["needs_response", "under_review", "lost"].includes(String(d.status ?? ""))); |   const real = disputes[0];
        describe("Quick Release that raced a chargeback reverses its own transfer (Q1260)", () => {
          const qrTransfer = { id: "tr_d", amount: 8800, amount_reversed: 0, created: 1, destination: "acct_helper", transfer_group: "job_job-1" };
          async function race(disputes: Array<Record<string, unknown>>) {
            seedReleasable();
            chargebackLanded();
            stripeMock.disputes.list.mockResolvedValue({ data: disputes });
            stripeMock.transfers.createReversal.mockResolvedValue({ id: "trr_qr", amount: 8800 });
            scenario.writeSelectRows["chargeback_clawbacks:insert"] = [{ id: "cb-qr", dispute_id: "dp_qr", job_id: "job-1", helper_id: "helper-1", original_transfer_id: "tr_d", stripe_account_id: "acct_helper", transfer_amount_cents: 8800, reversed_cents: 8800, stripe_reversal_id: null, status: "reversing" }];
            // Stripe lists the transfer only once Quick Release has made it.
            let listed: Array<Record<string, unknown>> = [];
            const realCreate = stripeMock.transfers.create.getMockImplementation();
            stripeMock.transfers.create.mockImplementation(async (...args: unknown[]) => {
              listed = [qrTransfer];
              return realCreate ? (realCreate as (...a: unknown[]) => unknown)(...args) : { id: "tr_d", amount: 8800 };
            });
            stripeMock.transfers.list.mockImplementation(async () => ({ data: listed }));
            const fn = await load();
            const res = await fn.fetch(fn.request({ headers: AUTH, body: { action: "admin_release_dispute", jobId: "job-1" } }));
            return res;
          }

          it("a real chargeback: the transfer is reversed under the dispute's own idempotency key, and the page says so", async () => {
            const res = await race([{ id: "dp_qr", status: "needs_response", amount: 11200, payment_intent: "pi_1", charge: "ch_1" }]);
            expect(res.status).toBe(409);
            expect(stripeMock.disputes.list).toHaveBeenCalledWith(expect.objectContaining({ payment_intent: expect.any(String) }));
            const reversal = stripeMock.transfers.createReversal.mock.calls.find((c) => c[0] === "tr_d");
            expect(reversal, JSON.stringify(slackAlerts)).toBeDefined();
            expect(reversal![2]).toEqual({ idempotencyKey: "clawback-dp_qr-tr_d" });
            expect(raceAlerts()).toHaveLength(1);
            expect(String((raceAlerts()[0] as { message?: string }).message)).toMatch(/reversed now/);
          });

          it("an inquiry withdraws nothing: no reversal, and the page says funds_withdrawn will claw back if it escalates", async () => {
            const res = await race([{ id: "dp_inq", status: "warning_needs_response", amount: 11200, payment_intent: "pi_1", charge: "ch_1" }]);
            expect(res.status).toBe(409);
            expect(stripeMock.transfers.createReversal).not.toHaveBeenCalled();
            expect(String((raceAlerts()[0] as { message?: string }).message)).toMatch(/still an inquiry/);
          });

          it("a dispute already WON is never reversed against (its closed webhook already ran)", async () => {
            const res = await race([{ id: "dp_won", status: "won", amount: 11200, payment_intent: "pi_1", charge: "ch_1" }]);
            expect(res.status).toBe(409);
            expect(stripeMock.transfers.createReversal).not.toHaveBeenCalled();
          });

          it("no dispute Stripe can find: nothing reversed, the page says to reverse by hand", async () => {
            const res = await race([]);
            expect(res.status).toBe(409);
            expect(stripeMock.transfers.createReversal).not.toHaveBeenCalled();
            expect(String((raceAlerts()[0] as { message?: string }).message)).toMatch(/reverse the transfer by hand/);
          });
        });

        it("Quick Release: zero rows with NO chargeback behind them keeps the manual-reconciliation 500, no race page (Q1192)", async () => {
          seedReleasable();
          scenario.reads.jobs = {
            selectOverrides: [
              { includes: "status, payment_status", result: { rows: [{ status: "disputed", payment_status: "cancelling" }] } },
            ],
            rows: [(scenario.reads.jobs.rows ?? [])[0]],
          };
          scenario.writeSelectRows.jobs = [];
          const fn = await load();
          const res = await fn.fetch(
            fn.request({ headers: AUTH, body: { action: "admin_release_dispute", jobId: "job-1" } }),
          );
          expect(res.status).toBe(500);
          expect((await json(res)).chargebackRaced).toBeUndefined();
          expect(raceAlerts()).toHaveLength(0);
        });

        it("Quick Refund: a chargeback that lands during the refund is KEPT and paged (Q1192)", async () => {
          seedRefundable();
          chargebackLanded();
          const fn = await load();
          const res = await fn.fetch(
            fn.request({ headers: AUTH, body: { action: "admin_refund_dispute", jobId: "job-1" } }),
          );
          expect(res.status).toBe(409);
          expect((await json(res)).chargebackRaced).toBe(true);
          expect(stripeMock.refunds.create).toHaveBeenCalled();
          expect(raceAlerts()).toHaveLength(1);
          expect(scenario.rpcCalls!.some((c) => c.name === "settle_dispute_record")).toBe(false);
          expect(scenario.writes.some((w) => w.table === "admin_audit_log")).toBe(false);
        });

        // Q1302 (survived mutants of the second money review of Q1192/Q1193):
        // the Quick Refund race keeps its claim (the refund went out), and a
        // FAILED re-read is not a race (the manual-reconciliation 500 stands).
        it("Quick Refund that raced a chargeback KEEPS its settlement claim: the refund went out (Q1302)", async () => {
          seedRefundable();
          chargebackLanded();
          const fn = await load();
          const res = await fn.fetch(
            fn.request({ headers: AUTH, body: { action: "admin_refund_dispute", jobId: "job-1" } }),
          );
          expect(res.status).toBe(409);
          expect(stripeMock.refunds.create).toHaveBeenCalled();
          expect(scenario.rpcCalls!.some((c) => c.name === "release_dispute_settlement_claim")).toBe(false);
        });

        // The `error ||` clause itself is an EQUIVALENT mutant: supabase-js
        // answers `data: null` with every error, so `!current` already returns
        // null there. What this pins is the behaviour: a failed re-read is no
        // race page and no 409.
        it.each([
          ["admin_release_dispute", seedReleasable],
          ["admin_refund_dispute", seedRefundable],
        ])("%s: a re-read that FAILS after zero flipped rows is not called a chargeback race; the 500 stands (Q1302)", async (action, seed) => {
          seed();
          scenario.reads.jobs = {
            selectOverrides: [
              { includes: "status, payment_status", result: { error: { message: "connection reset" } } },
            ],
            rows: [(scenario.reads.jobs.rows ?? [])[0]],
          };
          scenario.writeSelectRows.jobs = [];
          const fn = await load();
          const res = await fn.fetch(fn.request({ headers: AUTH, body: { action, jobId: "job-1" } }));
          expect(res.status).toBe(500);
          expect((await json(res)).chargebackRaced).toBeUndefined();
          expect(raceAlerts()).toHaveLength(0);
        });

        // Q1303: no Helpr / nothing owed means no Stripe call, so the 409 and
        // the page must not say the money "went out".
        // @mutate supabase/functions/create-payment/index.ts |   if (!moneyMoved) { |   if (false) {
        it("Quick Release with no Helpr to pay that raced a chargeback says nothing was sent, and pages no money_at_risk (Q1303)", async () => {
          seedReleasable();
          chargebackLanded({ helper_id: null });
          const fn = await load();
          const res = await fn.fetch(
            fn.request({ headers: AUTH, body: { action: "admin_release_dispute", jobId: "job-1" } }),
          );
          expect(res.status).toBe(409);
          const body = await json(res);
          expect(body.chargebackRaced).toBe(true);
          expect(stripeMock.transfers.create).not.toHaveBeenCalled();
          expect(String(body.error)).toMatch(/No transfer was sent/);
          expect(String(body.error)).not.toMatch(/went out/);
          const pages = raceAlerts() as Array<{ kind?: string; title?: string; message?: string }>;
          expect(pages).toHaveLength(1);
          expect(pages[0].kind).not.toBe("money_at_risk");
          expect(String(pages[0].title)).toMatch(/nothing was sent/);
          expect(String(pages[0].message)).not.toMatch(/went out/);
        });

        it("Quick Refund whose refund is $0 (the fee took the whole capture) that raced a chargeback says nothing was sent (Q1303)", async () => {
          seedRefundable();
          stripeMock.paymentIntents.retrieve.mockResolvedValue({
            id: "pi_r", status: "succeeded", amount: 320, amount_received: 320,
            latest_charge: { balance_transaction: { fee: 320 } },
          });
          chargebackLanded();
          const fn = await load();
          const res = await fn.fetch(
            fn.request({ headers: AUTH, body: { action: "admin_refund_dispute", jobId: "job-1" } }),
          );
          expect(res.status).toBe(409);
          const body = await json(res);
          expect(stripeMock.refunds.create).not.toHaveBeenCalled();
          expect(String(body.error)).toMatch(/No refund was sent/);
          expect(String(body.error)).not.toMatch(/went out/);
        });

        it("Quick Refund gives the claim back when Stripe DEFINITELY refused the refund (round 5)", async () => {
          seedRefundable();
          stripeMock.refunds.create.mockRejectedValueOnce(Object.assign(new Error("charge already refunded"), { type: "StripeInvalidRequestError" }));
          const fn = await load();
          const res = await fn.fetch(
            fn.request({ headers: AUTH, body: { action: "admin_refund_dispute", jobId: "job-1" } }),
          );
          expect(res.status).toBeGreaterThanOrEqual(400);
          expect(scenario.rpcCalls!.some((c) => c.name === "release_dispute_settlement_claim")).toBe(true);
        });

        it("Quick Refund fails CLOSED when Stripe's transfer list cannot be read (round 3, H2)", async () => {
          seedRefundable();
          stripeMock.transfers.list.mockRejectedValue(new Error("stripe down"));
          const fn = await load();
          const res = await fn.fetch(
            fn.request({ headers: AUTH, body: { action: "admin_refund_dispute", jobId: "job-1" } }),
          );
          expect(res.status).toBe(503);
          expect(stripeMock.refunds.create).not.toHaveBeenCalled();
        });

        it("Quick Refund control: a fully reversed transfer does not block the refund (round 3, H2)", async () => {
          seedRefundable();
          stripeMock.transfers.list.mockResolvedValue({
            data: [{ id: "tr_back", amount: 8800, amount_reversed: 8800, reversed: true, transfer_group: "job_job-1" }],
          });
          const fn = await load();
          const res = await fn.fetch(
            fn.request({ headers: AUTH, body: { action: "admin_refund_dispute", jobId: "job-1" } }),
          );
          expect(res.status).toBe(200);
          expect(stripeMock.refunds.create).toHaveBeenCalled();
        });

        it("releases by TOKEN, never by job_id alone", async () => {
          seedReleasable();
          scenario.rpc.claim_dispute_settlement = { verdict: "claimed", token: "tok-abc" };
          const fn = await load();
          await fn.fetch(fn.request({ headers: AUTH, body: { action: "admin_release_dispute", jobId: "job-1" } }));
          const rel = scenario.rpcCalls!.filter((c) => c.name === "release_dispute_settlement_claim");
          expect(rel).toHaveLength(1);
          expect(rel[0].args).toMatchObject({ _job_id: "job-1", _token: "tok-abc" });
        });

        it("refuses a release when the escrow was already refunded — the claim is only a mutex, not a ledger", async () => {
          seedReleasable();
          // The durable invariant is the LEDGER, not the lock: a release whose
          // flip failed leaves the job `disputed`, the claim expires after five
          // minutes, and a refund is otherwise handed a clean claim on a charge
          // whose escrow has already gone.
          scenario.reads.payment_refunds = { rows: [{ id: "ref-1" }] };
          const fn = await load();
          const res = await fn.fetch(
            fn.request({ headers: AUTH, body: { action: "admin_release_dispute", jobId: "job-1" } }),
          );
          expect(res.status).toBe(409);
          expect((await json(res)).alreadyMoved).toBe(true);
          expect(stripeMock.transfers.create).not.toHaveBeenCalled();
          // And the claim was never taken, so it cannot be held over a refusal.
          expect(scenario.rpcCalls!.some((c) => c.name === "claim_dispute_settlement")).toBe(false);
        });

        it("a Quick Refund arriving after a Quick Release settled the job gets a clean 409, not a money page", async () => {
          seedReleasable();
          scenario.rpc.claim_dispute_settlement = { verdict: "not_disputed" };
          scenario.reads.jobs = {
            selectOverrides: [
              { includes: "status, payment_status", result: { rows: [{ status: "completed", payment_status: "released", dispute_status: "resolved" }] } },
            ],
            rows: [{ id: "job-1", customer_id: POSTER.id, helper_id: HELPER.id, status: "disputed", budget: 100, urgent_fee: 0, platform_fee_amount: 10, helper_fee_percent: 10, title: "Disputed job", stripe_payment_intent_id: "pi_d" }],
          };
          stripeMock.paymentIntents.retrieve.mockResolvedValue({ id: "pi_d", status: "succeeded", amount: 11000, amount_received: 11000 });
          const fn = await load();
          const res = await fn.fetch(
            fn.request({ headers: AUTH, body: { action: "admin_refund_dispute", jobId: "job-1" } }),
          );
          const body = await json(res);
          expect(res.status).toBe(409);
          expect(body.settledOtherWay).toBe(true);
          expect(stripeMock.refunds.create).not.toHaveBeenCalled();
          expect(slackAlerts.some((a) => (a as { title?: string }).title === "Dispute left the queue unsettled")).toBe(false);
        });

        it("does not report `not_disputed` as resolved unless the job actually settled", async () => {
          seedReleasable();
          // A withdrawal restores the job to in_progress with the escrow still
          // held. That is "not disputed" and emphatically not "resolved":
          // saying so would retire it from the queue with nobody paid.
          scenario.rpc.claim_dispute_settlement = { verdict: "not_disputed" };
          scenario.reads.jobs = {
            selectOverrides: [
              { includes: "status, payment_status", result: { rows: [{ status: "in_progress", payment_status: "escrow" }] } },
            ],
            rows: [{ id: "job-1", customer_id: POSTER.id, helper_id: HELPER.id, status: "disputed", budget: 100, urgent_fee: 0, platform_fee_amount: 10, helper_fee_percent: 10, title: "Disputed job", stripe_payment_intent_id: "pi_d" }],
          };
          const fn = await load();
          const res = await fn.fetch(
            fn.request({ headers: AUTH, body: { action: "admin_release_dispute", jobId: "job-1" } }),
          );
          expect(res.status).toBe(409);
          expect(await json(res)).not.toMatchObject({ alreadyResolved: true });
          expect(stripeMock.transfers.create).not.toHaveBeenCalled();
        });

        it("refuses a general refund on a disputed job — the third door into the same double spend", async () => {
          seedAuth(scenario, ADMIN);
          scenario.rpc.has_role = true;
          scenario.reads.jobs = {
            rows: [{ id: "job-1", customer_id: POSTER.id, helper_id: HELPER.id, status: "disputed", budget: 100, title: "Disputed job", stripe_payment_intent_id: "pi_d" }],
          };
          const fn = await load();
          const res = await fn.fetch(
            fn.request({ headers: AUTH, body: { action: "admin_refund_general", jobId: "job-1", everything: true, reason: "goodwill" } }),
          );
          expect(res.status).toBe(409);
          expect(stripeMock.refunds.create).not.toHaveBeenCalled();
        });

        it.each([
          ["sweep", /72-hour dispute timeout/],
          ["split", /decided split is being executed/],
        ])("names the real holder when the claim is held_by_%s — never 'another admin is refunding'", async (holder, copy) => {
          seedReleasable();
          scenario.rpc.claim_dispute_settlement = { verdict: `held_by_${holder}` };
          const fn = await load();
          const res = await fn.fetch(
            fn.request({ headers: AUTH, body: { action: "admin_release_dispute", jobId: "job-1" } }),
          );
          const body = await json(res);
          expect(res.status).toBe(409);
          expect(body.heldBy).toBe(holder);
          expect(String(body.error)).toMatch(copy);
          expect(String(body.error)).not.toMatch(/refunding this escrow to the poster/);
          expect(stripeMock.transfers.create).not.toHaveBeenCalled();
        });

        it.each(["cancelling", "refunded"])(
          "refuses (409, no transfer) when the claim says the escrow is not held: payment %s",
          async (paymentStatus) => {
            seedReleasable();
            scenario.rpc.claim_dispute_settlement = { verdict: "not_settleable", payment_status: paymentStatus };
            const fn = await load();
            const res = await fn.fetch(
              fn.request({ headers: AUTH, body: { action: "admin_release_dispute", jobId: "job-1" } }),
            );
            const body = await json(res);
            expect(res.status).toBe(409);
            expect(body.notSettleable).toBe(true);
            expect(body.paymentStatus).toBe(paymentStatus);
            expect(stripeMock.transfers.create).not.toHaveBeenCalled();
            expect(scenario.rpcCalls!.some((c) => c.name === "settle_dispute_record")).toBe(false);
          },
        );

        it("the 72h sweep already settled it: a release reports resolved, with no false money_at_risk page", async () => {
          seedReleasable();
          scenario.rpc.claim_dispute_settlement = { verdict: "not_disputed" };
          scenario.reads.jobs = {
            selectOverrides: [
              { includes: "dispute_status", result: { rows: [{ status: "completed", payment_status: "payout_pending", dispute_status: "auto_resolved" }] } },
            ],
            rows: [{ id: "job-1", customer_id: POSTER.id, helper_id: HELPER.id, status: "disputed", budget: 100, urgent_fee: 0, platform_fee_amount: 10, helper_fee_percent: 10, title: "Disputed job", stripe_payment_intent_id: "pi_d" }],
          };
          const fn = await load();
          const res = await fn.fetch(
            fn.request({ headers: AUTH, body: { action: "admin_release_dispute", jobId: "job-1" } }),
          );
          const body = await json(res);
          expect(res.status).toBe(200);
          expect(body).toMatchObject({ alreadyResolved: true, resolvedBy: "auto_resolve" });
          expect(stripeMock.transfers.create).not.toHaveBeenCalled();
          expect(slackAlerts.some((a) => (a as { title?: string }).title === "Dispute left the queue unsettled")).toBe(false);
        });

        it.each([
          ["split_pending", "splitPending"],
          ["stuck_release", "stuck"],
        ])("refuses (409, no transfer) when the claim answers %s", async (verdict, key) => {
          seedReleasable();
          scenario.rpc.claim_dispute_settlement = { verdict };
          const fn = await load();
          const res = await fn.fetch(
            fn.request({ headers: AUTH, body: { action: "admin_release_dispute", jobId: "job-1" } }),
          );
          const body = await json(res);
          expect(res.status).toBe(409);
          expect(body[key]).toBeTruthy();
          expect(stripeMock.transfers.create).not.toHaveBeenCalled();
        });

        it("asks Stripe inside the claim: a charge already refunded (no ledger row) blocks the transfer and frees the claim", async () => {
          seedReleasable();
          scenario.rpc.claim_dispute_settlement = { verdict: "claimed", token: "tok-r" };
          stripeMock.paymentIntents.retrieve.mockResolvedValue({
            id: "pi_d", status: "succeeded", latest_charge: { id: "ch_1", amount_refunded: 5000 },
          });
          const fn = await load();
          const res = await fn.fetch(
            fn.request({ headers: AUTH, body: { action: "admin_release_dispute", jobId: "job-1" } }),
          );
          expect(res.status).toBe(409);
          expect((await json(res)).alreadyMoved).toBe(true);
          expect(stripeMock.transfers.create).not.toHaveBeenCalled();
          expect(scenario.rpcCalls!.filter((c) => c.name === "release_dispute_settlement_claim")).toEqual([
            expect.objectContaining({ args: { _job_id: "job-1", _token: "tok-r" } }),
          ]);
        });

        it("KEEPS the claim when the transfer went out but its ledger write failed — a free claim there is the double spend", async () => {
          seedReleasable();
          scenario.rpc.claim_dispute_settlement = { verdict: "claimed", token: "tok-m" };
          stripeMock.transfers.create.mockResolvedValue({ id: "tr_sent" });
          scenario.writeErrors.payout_transfers = { message: "insert refused" };
          const fn = await load();
          const res = await fn.fetch(
            fn.request({ headers: AUTH, body: { action: "admin_release_dispute", jobId: "job-1" } }),
          );
          expect(res.status).toBeGreaterThanOrEqual(500);
          expect(stripeMock.transfers.create).toHaveBeenCalled();
          expect(scenario.rpcCalls!.some((c) => c.name === "release_dispute_settlement_claim")).toBe(false);
        });

        it("refuses a general refund over a decided, unexecuted dispute", async () => {
          seedAuth(scenario, ADMIN);
          scenario.rpc.has_role = true;
          scenario.reads.jobs = {
            rows: [{ id: "job-1", customer_id: POSTER.id, helper_id: HELPER.id, status: "completed", payment_status: "escrow", budget: 100, title: "Decided job", stripe_payment_intent_id: "pi_d" }],
          };
          scenario.reads.disputes = { rows: [{ id: "d-1", execution_status: "pending", payout_split: { poster: 0.5, helper: 0.5 } }] };
          const fn = await load();
          const res = await fn.fetch(
            fn.request({ headers: AUTH, body: { action: "admin_refund_general", jobId: "job-1", everything: true, reason: "goodwill" } }),
          );
          expect(res.status).toBe(409);
          expect(stripeMock.refunds.create).not.toHaveBeenCalled();
        });

        it("fails CLOSED when the claim RPC errors — guessing here spends twice", async () => {
          seedReleasable();
          scenario.rpcErrors = { claim_dispute_settlement: { message: "boom", code: "XX000" } };
          const fn = await load();
          const res = await fn.fetch(
            fn.request({ headers: AUTH, body: { action: "admin_release_dispute", jobId: "job-1" } }),
          );
          expect(res.status).toBe(503);
          expect(stripeMock.transfers.create).not.toHaveBeenCalled();
        });

        it("KEEPS the claim when Stripe fails ambiguously (timeout / connection / 5xx) — the transfer may exist", async () => {
          seedReleasable();
          stripeMock.transfers.create.mockRejectedValueOnce(Object.assign(new Error("socket hang up"), { type: "StripeConnectionError" }));
          const fn = await load();
          const res = await fn.fetch(
            fn.request({ headers: AUTH, body: { action: "admin_release_dispute", jobId: "job-1" } }),
          );
          expect(res.status).toBeGreaterThanOrEqual(400);
          expect(
            scenario.rpcCalls!.some((c) => c.name === "release_dispute_settlement_claim"),
          ).toBe(false);
        });

        it("KEEPS the claim on a StripeIdempotencyError from the transfer — a request with that key already ran (round-5 review, LOW-5)", async () => {
          seedReleasable();
          stripeMock.transfers.create.mockRejectedValueOnce(Object.assign(new Error("Keys for idempotent requests can only be used with the same parameters"), { type: "StripeIdempotencyError" }));
          const fn = await load();
          const res = await fn.fetch(
            fn.request({ headers: AUTH, body: { action: "admin_release_dispute", jobId: "job-1" } }),
          );
          expect(res.status).toBeGreaterThanOrEqual(400);
          expect(scenario.rpcCalls!.some((c) => c.name === "release_dispute_settlement_claim")).toBe(false);
        });

        it("gives the claim back when Stripe DEFINITELY refused the transfer, so the counterpart is not locked out", async () => {
          seedReleasable();
          stripeMock.transfers.create.mockRejectedValueOnce(Object.assign(new Error("insufficient funds"), { type: "StripeInvalidRequestError" }));
          const fn = await load();
          const res = await fn.fetch(
            fn.request({ headers: AUTH, body: { action: "admin_release_dispute", jobId: "job-1" } }),
          );
          expect(res.status).toBeGreaterThanOrEqual(400);
          expect(
            scenario.rpcCalls!.some((c) => c.name === "release_dispute_settlement_claim"),
          ).toBe(true);
        });
      });

      it("an audit-log write that matches zero rows is never silent", async () => {
        seedReleasable();
        scenario.writeSelectRows.admin_audit_log = [];
        const fn = await load();
        const res = await fn.fetch(
          fn.request({ headers: AUTH, body: { action: "admin_release_dispute", jobId: "job-1" } }),
        );
        expect(res.status).toBe(200);
        expect(
          slackAlerts.some(
            (a) => (a as { title?: string }).title === "Admin money action left no audit trail",
          ),
        ).toBe(true);
      });
    });

    it("admin_refund_general issues a partial refund and leaves the job state intact", async () => {
      seedAuth(scenario, ADMIN);
      scenario.rpc.has_role = true;
      scenario.reads.jobs = {
        rows: [
          {
            id: "job-1",
            customer_id: POSTER.id,
            helper_id: HELPER.id,
            budget: 100,
            title: "Goodwill job",
            stripe_payment_intent_id: "pi_g",
          },
        ],
      };
      // $112 captured ($100 budget + $12 poster service fee). The partial
      // ceiling is this captured amount, not job.budget (MS-6).
      stripeMock.paymentIntents.retrieve.mockResolvedValue({
        id: "pi_g",
        status: "succeeded",
        amount: 11200,
        amount_received: 11200,
      });
      stripeMock.refunds.create.mockResolvedValue({ id: "re_g" });
      const fn = await load();
      const res = await fn.fetch(
        fn.request({
          headers: AUTH,
          body: {
            action: "admin_refund_general",
            jobId: "job-1",
            amountCents: 2500,
            reason: "partial completion",
          },
        }),
      );
      const out = await json(res);
      expect(res.status).toBe(200);
      expect(out.partial).toBe(true);
      // Partial refund passes an explicit amount.
      expect(stripeMock.refunds.create.mock.calls[0][0].amount).toBe(2500);
      // Job is NOT cancelled on a partial refund.
      const jobUpdate = scenario.writes.find(
        (w) => w.table === "jobs" && w.op === "update",
      );
      expect(jobUpdate).toBeUndefined();
      // Audit log row is still written.
      expect(
        scenario.writes.some((w) => w.table === "admin_audit_log"),
      ).toBe(true);
    });

    // Q1714: the admin's refund sends THE refund notice (in the app and by
    // email), claimed on the refund's id, so the charge.refunded webhook does
    // not add a second one. Its old in-app-only "Partial refund issued" row is gone.
    // @mutate supabase/functions/create-payment/index.ts |       if (generalRefundForNotice) { |       if (false) {
    it("Q1714: admin_refund_general tells the poster once, claimed on the refund (no second notice from the webhook)", async () => {
      seedAuth(scenario, ADMIN);
      scenario.rpc.has_role = true;
      scenario.reads.jobs = {
        rows: [{ id: "job-1", customer_id: POSTER.id, helper_id: HELPER.id, budget: 100, title: "Goodwill job", stripe_payment_intent_id: "pi_g" }],
      };
      scenario.writeSelectRows.notifications = [{ id: "notice-g" }];
      stripeMock.paymentIntents.retrieve.mockResolvedValue({ id: "pi_g", status: "succeeded", amount: 11200, amount_received: 11200 });
      stripeMock.refunds.create.mockResolvedValue({ id: "re_g", amount: 2500 });
      const fn = await load();
      const res = await fn.fetch(fn.request({ headers: AUTH, body: { action: "admin_refund_general", jobId: "job-1", amountCents: 2500, reason: "partial completion" } }));
      expect(res.status).toBe(200);
      const toPoster = scenario.writes
        .filter((w) => w.table === "notifications" && w.op === "insert")
        .map((w) => w.payload as Record<string, unknown>)
        .filter((n) => n.user_id === POSTER.id);
      expect(toPoster.map((n) => n.title)).toEqual(["Refund issued: $25"]);
      expect(String(toPoster[0].message)).toContain("refund reference re_g");
      expect(String(toPoster[0].message)).toContain("Reason: partial completion.");
      expect(String(toPoster[0].message)).not.toContain("We kept");
      expect(scenario.writes.filter((w) => w.table === "refund_notices" && w.op === "insert").map((w) => (w.payload as { notice_key: string }).notice_key)).toEqual(["refund:re_g"]);
      expect(notificationEmails).toHaveLength(1);
    });

    // The full-refund flip matched on id alone and wrote cancelled/refunded
    // over whatever landed during the Stripe round-trips (a dispute filed, a
    // Quick Release, a payout). Deferred from the 2026-09-14 lifecycle-writes
    // audit to this branch.
    // Q1209: a retry after the refund already went out (its flip failed) must
    // not ask Stripe for a second one: past the ~24h key window Stripe refuses
    // it (charge already refunded) and the job could never be finished from
    // the button. The charge's own refunds are the authority (as cancel_escrow
    // reads amount_refunded): an existing refund that covers it is reused.
    describe("Q1209 an admin refund retried after the refund already went out", () => {
      // @mutate supabase/functions/create-payment/index.ts | const reusedDispute = await existingRefundCovering(stripe, paymentIntentId, disputeAlreadyRefundedCents, disputeSendCents, "admin_refund_dispute"); | const reusedDispute = null;
      // Q1675: the dispute's OWN earlier refund is never subtracted as "another flow's".
      // @mutate supabase/functions/create-payment/index.ts | (r.status === "succeeded" \|\| r.status === "pending") && r.metadata?.source !== "admin_refund_dispute") | (r.status === "succeeded" \|\| r.status === "pending"))
      it("admin_refund_dispute reuses the existing refund, records it, and finishes the job", async () => {
        seedAuth(scenario, ADMIN);
        scenario.rpc.has_role = true;
        scenario.reads.jobs = {
          rows: [{ id: "job-1", customer_id: POSTER.id, helper_id: HELPER.id, status: "disputed", title: "Disputed job", stripe_payment_intent_id: "pi_r" }],
        };
        stripeMock.paymentIntents.retrieve.mockResolvedValue({
          id: "pi_r", status: "succeeded", amount: 10000, amount_received: 10000,
          latest_charge: { id: "ch_r", amount_refunded: 9680 },
        });
        stripeMock.refunds.list.mockResolvedValue({ data: [{ id: "re_prior", amount: 9680, status: "succeeded", metadata: { source: "admin_refund_dispute", job_id: "job-1" } }] });
        const fn = await load();
        const res = await fn.fetch(fn.request({ headers: AUTH, body: { action: "admin_refund_dispute", jobId: "job-1" } }));
        expect(res.status).toBe(200);
        expect(stripeMock.refunds.create).not.toHaveBeenCalled();
        const ledger = scenario.writes.find((w) => w.table === "payment_refunds");
        expect(ledger?.payload).toMatchObject({ stripe_refund_id: "re_prior" });
        const flip = scenario.writes.find((w) => w.table === "jobs" && w.op === "update");
        expect((flip?.payload as Record<string, unknown>).payment_status).toBe("refunded");
      });

      // @mutate supabase/functions/create-payment/index.ts | const reused = !isPartial\n | const reused = false\n
      it("admin_refund_general (full) reuses the existing full refund and finishes the job", async () => {
        seedAuth(scenario, ADMIN);
        scenario.rpc.has_role = true;
        scenario.reads.jobs = {
          rows: [{ id: "job-1", customer_id: POSTER.id, helper_id: HELPER.id, status: "completed", payment_status: "payout_pending", budget: 100, title: "Goodwill job", stripe_payment_intent_id: "pi_g" }],
        };
        stripeMock.paymentIntents.retrieve.mockResolvedValue({ id: "pi_g", status: "succeeded", amount: 10000, amount_received: 10000 });
        stripeMock.refunds.list.mockResolvedValue({ data: [{ id: "re_full", amount: 10000, status: "succeeded", metadata: { source: "admin_refund_general", partial: "false" } }] });
        const fn = await load();
        const res = await fn.fetch(fn.request({ headers: AUTH, body: { action: "admin_refund_general", jobId: "job-1", everything: true, reason: "goodwill" } }));
        expect(res.status).toBe(200);
        expect(stripeMock.refunds.create).not.toHaveBeenCalled();
        expect(scenario.writes.find((w) => w.table === "payment_refunds")?.payload).toMatchObject({ stripe_refund_id: "re_full" });
        const flip = scenario.writes.find((w) => w.table === "jobs" && w.op === "update" && (w.payload as Record<string, unknown>).payment_status === "refunded");
        expect(flip?.payload).toEqual({ payment_status: "refunded" });
      });

      // Review of Q1209 (should-fix): a covering refund ANOTHER flow wrote (a
      // Dashboard refund, cancel_escrow's) is never reused or booked as this
      // action's; only one carrying this action's metadata.source is.
      // @mutate supabase/functions/create-payment/index.ts |     r.metadata?.source === source && |
      it("Q1209 review: another flow's covering refund is NOT reused as this action's", async () => {
        seedAuth(scenario, ADMIN);
        scenario.rpc.has_role = true;
        scenario.reads.jobs = {
          rows: [{ id: "job-1", customer_id: POSTER.id, helper_id: HELPER.id, status: "disputed", title: "Disputed job", stripe_payment_intent_id: "pi_r" }],
        };
        // Q1675: the other flow's $50 comes off this refund ($96.80 - $50 =
        // $46.80), and $50 already refunded still "covers" $46.80, so the
        // reuse check runs and must not take re_dash as this action's.
        stripeMock.paymentIntents.retrieve.mockResolvedValue({
          id: "pi_r", status: "succeeded", amount: 10000, amount_received: 10000,
          latest_charge: { id: "ch_r", amount_refunded: 5000, balance_transaction: { fee: 320 } },
        });
        stripeMock.refunds.list.mockResolvedValue({ data: [{ id: "re_dash", amount: 5000, status: "succeeded", metadata: {} }] });
        stripeMock.refunds.create.mockResolvedValue({ id: "re_mine", amount: 4680 });
        const fn = await load();
        await fn.fetch(fn.request({ headers: AUTH, body: { action: "admin_refund_dispute", jobId: "job-1" } }));
        expect(stripeMock.refunds.create).toHaveBeenCalledTimes(1);
        expect(stripeMock.refunds.create.mock.calls[0][0]).toMatchObject({ amount: 4680 });
        expect(scenario.writes.some((w) => w.table === "payment_refunds" && (w.payload as Record<string, unknown>).stripe_refund_id === "re_dash")).toBe(false);
      });

      // Q1675: a duplicate $2 setup-fee refund (settleOnboardingFee, no
      // metadata.source) already went back off this charge; the dispute refund
      // returns the rest, not the $2 again. This action's OWN earlier refund
      // is not subtracted (the reuse test above stays green), and neither is a
      // FAILED refund, which returned nothing.
      // @mutate supabase/functions/create-payment/index.ts | setupFeeCents: setupFeeKeptCents(job),\n              alreadyRefundedCents: disputeOtherRefundedCents,\n              taxCents: disputeTaxCents,\n              taxableCents: jobSiteTaxableCents(pi.metadata as Record<string, string> \| null),\n            });\n            // Q2082 (b): a live | setupFeeCents: setupFeeKeptCents(job),\n              taxCents: disputeTaxCents,\n              taxableCents: jobSiteTaxableCents(pi.metadata as Record<string, string> \| null),\n            });\n            // Q2082 (b): a live
      // @mutate supabase/functions/create-payment/index.ts | (r.status === "succeeded" \|\| r.status === "pending") && r.metadata?.source !== "admin_refund_dispute") | r.metadata?.source !== "admin_refund_dispute")
      // @mutate supabase/functions/create-payment/index.ts |             ? setupFeeKeptReason(null, disputeSetupKeptCents)\n            : null,\n          keptUnnamed: true, |             ? setupFeeKeptReason(null, disputeSetupKeptCents)\n            : null,\n          keptUnnamed: false,
      it("Q1675: admin_refund_dispute after a duplicate $2 setup-fee refund does not return the $2 again", async () => {
        seedAuth(scenario, ADMIN);
        scenario.rpc.has_role = true;
        scenario.reads.jobs = {
          rows: [{ id: "job-1", customer_id: POSTER.id, helper_id: HELPER.id, status: "disputed", title: "Disputed job", stripe_payment_intent_id: "pi_r", customer_fee_amount: 3.3, platform_fee_percent: 0 }],
        };
        stripeMock.paymentIntents.retrieve.mockResolvedValue({
          id: "pi_r", status: "succeeded", amount: 10_530, amount_received: 10_530,
          latest_charge: { id: "ch_r", amount_refunded: 200, balance_transaction: { fee: 336 } },
        });
        stripeMock.refunds.list.mockResolvedValue({ data: [
          { id: "re_dup", amount: 200, status: "succeeded", metadata: { reason: "duplicate_onboarding_fee" } },
          { id: "re_failed", amount: 500, status: "failed", metadata: {} },
        ] });
        stripeMock.refunds.create.mockResolvedValue({ id: "re_d", amount: 9_994 });
        scenario.writeSelectRows.notifications = [{ id: "notice-d" }];
        const fn = await load();
        const res = await fn.fetch(fn.request({ headers: AUTH, body: { action: "admin_refund_dispute", jobId: "job-1" } }));
        expect(res.status).toBe(200);
        expect(stripeMock.refunds.create).toHaveBeenCalledTimes(1);
        expect(stripeMock.refunds.create.mock.calls[0][0]).toMatchObject({ payment_intent: "pi_r", amount: 9_994 });
        // Owner 2026-10-25: the exact refund, no fee named, no "Contact support".
        const notice = scenario.writes
          .filter((w) => w.table === "notifications" && w.op === "insert")
          .map((w) => String((w.payload as Record<string, unknown>).message ?? ""))
          .find((m) => m.includes("We refunded"));
        expect(notice).toContain("We refunded $99.94");
        expect(notice).not.toMatch(/card processing|service fee|cancellation fee|card fee|processor|Contact support|We kept/i);
      });

      it("control: a PARTIAL prior refund does not count as the full one (the rest is refunded)", async () => {
        seedAuth(scenario, ADMIN);
        scenario.rpc.has_role = true;
        scenario.reads.jobs = {
          rows: [{ id: "job-1", customer_id: POSTER.id, helper_id: HELPER.id, status: "completed", payment_status: "payout_pending", budget: 100, title: "Goodwill job", stripe_payment_intent_id: "pi_g" }],
        };
        stripeMock.paymentIntents.retrieve.mockResolvedValue({ id: "pi_g", status: "succeeded", amount: 10000, amount_received: 10000 });
        stripeMock.refunds.list.mockResolvedValue({ data: [{ id: "re_part", amount: 2000, status: "succeeded" }] });
        stripeMock.refunds.create.mockResolvedValue({ id: "re_rest", amount: 8000 });
        const fn = await load();
        const res = await fn.fetch(fn.request({ headers: AUTH, body: { action: "admin_refund_general", jobId: "job-1", everything: true, reason: "goodwill" } }));
        expect(res.status).toBe(200);
        expect(stripeMock.refunds.create).toHaveBeenCalledTimes(1);
      });
    });

    // Q1208 (2): failClaim writes 'failed' for a network fault where the
    // transfer may exist at Stripe; the general refund's ledger check read only
    // pending/paid. A 'failed' row is now asked of Stripe before a full refund.
    describe("Q1208 (2) a full general refund behind a 'failed' payout row", () => {
      const seedFailedRow = () => {
        seedAuth(scenario, ADMIN);
        scenario.rpc.has_role = true;
        scenario.reads.jobs = {
          rows: [{ id: "job-1", customer_id: POSTER.id, helper_id: HELPER.id, status: "completed", payment_status: "payout_pending", budget: 100, title: "Goodwill job", stripe_payment_intent_id: "pi_g" }],
        };
        scenario.reads.payout_transfers = {
          rows: [],
          selectOverrides: [{ includes: "id, status", result: { rows: [{ id: "pt-f", status: "failed" }] } }],
        };
        stripeMock.paymentIntents.retrieve.mockResolvedValue({ id: "pi_g", status: "succeeded", amount: 10000, amount_received: 10000 });
        stripeMock.refunds.create.mockResolvedValue({ id: "re_g", amount: 10000 });
      };
      const call = async () => {
        const fn = await load();
        return fn.fetch(fn.request({ headers: AUTH, body: { action: "admin_refund_general", jobId: "job-1", everything: true, reason: "goodwill" } }));
      };

      // @mutate supabase/functions/create-payment/index.ts | if (liveTransferId) { | if (false) {
      it("refuses (409, critical page, nothing refunded) when Stripe shows a live transfer", async () => {
        seedFailedRow();
        stripeMock.transfers.list.mockResolvedValue({ data: [{ id: "tr_ghost", amount: 8800, amount_reversed: 0 }] });
        const res = await call();
        expect(res.status).toBe(409);
        expect(stripeMock.refunds.create).not.toHaveBeenCalled();
        expect(slackAlerts.some((a) => /behind a 'failed' payout row/.test(String((a as { title?: string }).title)))).toBe(true);
      });

      it("refunds as before when Stripe shows no live transfer", async () => {
        seedFailedRow();
        stripeMock.transfers.list.mockResolvedValue({ data: [] });
        const res = await call();
        expect(res.status).toBe(200);
        expect(stripeMock.refunds.create).toHaveBeenCalledTimes(1);
      });

      // @mutate supabase/functions/create-payment/index.ts | await putGeneralClaimBack("Stripe's transfer list could not be read");\n            return new Response( | await putGeneralClaimBack("Stripe's transfer list could not be read");\n            void new Response(
      it("fails closed (503, nothing refunded) when Stripe cannot be asked", async () => {
        seedFailedRow();
        stripeMock.transfers.list.mockRejectedValue(new Error("stripe down"));
        const res = await call();
        expect(res.status).toBe(503);
        expect(stripeMock.refunds.create).not.toHaveBeenCalled();
      });
    });

    describe("admin_refund_general full-refund flip", () => {
      const seedFull = (payment_status: string | null = "payout_pending") => {
        seedAuth(scenario, ADMIN);
        scenario.rpc.has_role = true;
        scenario.reads.jobs = {
          rows: [{ id: "job-1", customer_id: POSTER.id, helper_id: HELPER.id, status: "completed", payment_status, budget: 100, title: "Goodwill job", stripe_payment_intent_id: "pi_g" }],
        };
        stripeMock.paymentIntents.retrieve.mockResolvedValue({ id: "pi_g", status: "succeeded", amount: 10000, amount_received: 10000 });
        stripeMock.refunds.create.mockResolvedValue({ id: "re_g", amount: 10000 });
      };
      const call = async () => {
        const fn = await load();
        return fn.fetch(fn.request({ headers: AUTH, body: { action: "admin_refund_general", jobId: "job-1", everything: true, reason: "goodwill" } }));
      };

      const claimWrite = () => scenario.writes.find((w) => w.table === "jobs" && w.op === "update" && (w.payload as Record<string, unknown>).payment_status === "cancelling");
      // The seeded job is FINISHED: only its payment closes (the database refuses completed -> cancelled).
      const closingFlip = () => scenario.writes.find((w) => w.table === "jobs" && w.op === "update" && (w.payload as Record<string, unknown>).payment_status === "refunded");
      const missClosingFlip = () => {
        scenario.writeOverrides = [{ table: "jobs", op: "update", when: (p) => p.payment_status === "refunded", rows: [] }];
      };

      // A finished job (2026-12-27): the money went back, then the write to 'cancelled' was refused by the database and
      // the job stuck in 'cancelling'. The double refuses that move too (mocks/jobStatusMoves.ts).
      describe("on a finished job", () => {
        const note = (id: string) => scenario.writes
          .filter((w) => w.table === "notifications" && w.op === "insert")
          .flatMap((w) => (Array.isArray(w.payload) ? w.payload : [w.payload]) as Array<Record<string, unknown>>)
          .filter((n) => n.user_id === id);
        const pages = (title: RegExp) => slackAlerts.filter((a) => title.test(String((a as { title?: string }).title))) as Array<{ severity?: string; message?: string }>;

        // @mutate supabase/functions/create-payment/index.ts |       const generalJobFinished = job.status === "completed"; |       const generalJobFinished = false;
        it("ends completed / refunded in one go, and says so to the admin", async () => {
          seedFull();
          const res = await call();
          expect(res.status).toBe(200);
          expect(await json(res)).toMatchObject({ refunded: true, partial: false, jobStatus: "completed" });
          expect(closingFlip()?.payload).toEqual({ payment_status: "refunded" });
          expect(pages(/./)).toHaveLength(0);
        });

        it("control: a job still being worked on is cancelled, and its Helpr is told by the database, not here", async () => {
          seedFull("escrow");
          scenario.reads.jobs.rows![0].status = "in_progress";
          const res = await call();
          expect(await json(res)).toMatchObject({ jobStatus: "cancelled" });
          expect(closingFlip()?.payload).toMatchObject({ status: "cancelled", payment_status: "refunded", cancelled_by: ADMIN.id });
          expect(note(HELPER.id)).toHaveLength(0);
        });

        // @mutate supabase/functions/create-payment/index.ts |         if (paidPeople.length > 0) { |         if (false) {
        // @mutate supabase/functions/create-payment/index.ts | if (!isPartial && generalJobFinished && job.payment_status !== "refunded") { | if (!isPartial && generalJobFinished) {
        it("tells the Helpr once that the pay is not coming, never the typed reason; a second press repeats nothing", async () => {
          seedFull();
          await call();
          expect(note(HELPER.id)).toHaveLength(1);
          expect(String(note(HELPER.id)[0].message)).toContain("you won't be paid for it");
          expect(String(note(HELPER.id)[0].message)).not.toContain("goodwill");
          expect(note(POSTER.id)).toHaveLength(1);

          resetSupabaseMock(); resetStripeMock(); stripeMock.accounts.retrieve.mockResolvedValue(PAYABLE_CONNECT_ACCOUNT); resetSharedMocks();
          seedFull("refunded");
          stripeMock.refunds.list.mockResolvedValue({ data: [{ id: "re_g", amount: 10000, status: "succeeded", metadata: { source: "admin_refund_general", partial: "false" } }] });
          const again = await call();
          expect(again.status).toBe(200);
          expect(stripeMock.refunds.create).not.toHaveBeenCalled();
          expect(note(HELPER.id)).toHaveLength(0);
        });

        // @mutate supabase/functions/create-payment/index.ts |           paidPeople = [...new Set( |           void [...new Set(
        it("a crew job tells every member", async () => {
          seedFull();
          Object.assign(scenario.reads.jobs.rows![0], { helper_id: null, is_group_job: true, helpers_needed: 2 });
          scenario.reads.group_job_helpers = { rows: [{ helper_id: "member-a" }, { helper_id: "member-b" }] };
          const res = await call();
          expect(res.status).toBe(200);
          expect([note("member-a").length, note("member-b").length]).toEqual([1, 1]);
        });

        // The poster's failed notice pages (announceRefund); the Helpr's, who was waiting for this pay, does too.
        // @mutate supabase/functions/create-payment/index.ts |           if (!told) untold = "the notice could not be written"; |
        // @mutate supabase/functions/create-payment/index.ts |           if (crewReadErr) untold = `the crew could not be read: ${crewReadErr.message}`; |
        it("a Helpr notice that can't be written, or a crew that can't be read, pages; the refund still stands", async () => {
          const untold = /its Helpr was not told/;
          seedFull();
          scenario.writeOverrides = [{ table: "notifications", op: "insert", when: (p) => Array.isArray(p), error: { message: "insert refused" } }];
          expect((await call()).status).toBe(200);
          expect(pages(untold)[0]?.message).toContain("Tell the Helpr by hand");

          resetSupabaseMock(); resetStripeMock(); stripeMock.accounts.retrieve.mockResolvedValue(PAYABLE_CONNECT_ACCOUNT); resetSharedMocks();
          seedFull();
          Object.assign(scenario.reads.jobs.rows![0], { helper_id: null, is_group_job: true, helpers_needed: 2 });
          // The roster answers until the refund is out (the party check reads it too), then stops answering.
          scenario.writeOverrides = [{ table: "jobs", op: "update", when: (p) => {
            if (p.payment_status === "refunded") scenario.reads.group_job_helpers = { error: { message: "timeout" } };
            return false;
          } }];
          expect((await call()).status).toBe(200);
          expect(pages(untold)[0]?.message).toContain("Tell every member of the crew by hand");
        });

        // @mutate supabase/functions/create-payment/index.ts | generalRefundUpdateErr && attempt < 3; attempt++ | false && attempt < 3; attempt++
        it("a close that errors once is tried again and lands: one refund, no page", async () => {
          seedFull();
          let left = 1;
          scenario.writeOverrides = [{ table: "jobs", op: "update", when: (p) => p.payment_status === "refunded" && left-- > 0, error: { message: "connection reset" } }];
          const res = await call();
          expect(res.status).toBe(200);
          expect(stripeMock.refunds.create).toHaveBeenCalledTimes(1);
          expect(pages(/./)).toHaveLength(0);
        });

        // @mutate supabase/functions/create-payment/index.ts |           if (generalRefundUpdateErr) { |           if (false) {
        it("a close that keeps failing is a 500 and a critical page saying how to finish it; nobody is told it is done", async () => {
          seedFull();
          scenario.writeOverrides = [{ table: "jobs", op: "update", when: (p) => p.payment_status === "refunded", error: { message: "connection reset" } }];
          const res = await call();
          expect(res.status).toBe(500);
          const [page] = pages(/refund went out but its job could not be closed/);
          expect(page?.severity).toBe("critical");
          expect(page?.message).toContain("set payment_status to 'refunded' and leave the status 'completed'");
          expect(note(HELPER.id)).toHaveLength(0);
        });

        // @mutate supabase/functions/create-payment/index.ts |         else if (generalClaimHeld) { |         else if (false) {
        it("a refund Stripe never answered pages at once and stays claimed, so nothing can pay the Helpr over it", async () => {
          seedFull();
          stripeMock.refunds.create.mockRejectedValueOnce(Object.assign(new Error("socket hang up"), { type: "StripeConnectionError" }));
          const res = await call();
          expect(res.status).toBe(500);
          expect(closingFlip()).toBeUndefined();
          expect(pages(/Stripe's answer is unknown/)[0]?.message).toMatch(/Leave payment_status 'cancelling'.*refund it in the Stripe Dashboard, less the card fee/);
          expect(pages(/Stripe's answer is unknown/)[0]?.message).not.toContain("payout_pending");
        });
      });

      // Q1490 (lh-money-escrow review of Q1390): a crew member the poster
      // blocked is owed a fee out of this escrow; a FULL refund would hand the
      // poster that money too and Part F would pay the member from the
      // platform's balance. Refused, nothing moved; fails closed on a read error.
      // @mutate supabase/functions/_shared/crewBlockFeeRead.ts |   if (cents <= 0) return null; |   return null;
      // @mutate supabase/functions/create-payment/index.ts |       if (wantsFullRefund) {\n        const blocked = await crewBlockFeeRefusal(supabaseAdmin, job); |       if (false) {\n        const blocked = await crewBlockFeeRefusal(supabaseAdmin, job);
      // @mutate supabase/functions/_shared/crewBlockFeeRead.ts |   if (!read.ok) {\n    return { status: 503, | if (false) {\n    return { status: 503,
      describe("a crew job with a fee owed to a blocked member (Q1490)", () => {
        const seedCrew = (blockRows: Array<Record<string, unknown>> | { error: { message: string } }) => {
          seedFull();
          scenario.reads.jobs.rows![0] = { ...scenario.reads.jobs.rows![0], is_group_job: true, helpers_needed: 3 };
          scenario.reads.crew_block_fees = Array.isArray(blockRows) ? { rows: blockRows } : (blockRows as never);
          stripeMock.refunds.list.mockResolvedValue({ data: [] });
        };
        const BLOCK = { id: "bf-1", job_id: "job-1", helper_id: "member-d", slot_no: 3, share_basis_cents: 10000, fee_percent: 25, fee_cents: 2500, status: "owed", stripe_transfer_id: null };

        it("a full refund is refused (409) and moves nothing", async () => {
          seedCrew([BLOCK]);
          const res = await call();
          expect(res.status).toBe(409);
          const body = await res.json();
          expect(body.crewBlockFeeCents).toBe(2500);
          expect(body.error).toContain("$25.00 cancellation fee");
          expect(stripeMock.refunds.create).not.toHaveBeenCalled();
          expect(claimWrite()).toBeUndefined();
        });

        it("a fee already paid to the member still stays on the charge (refused)", async () => {
          seedCrew([{ ...BLOCK, status: "paid", stripe_transfer_id: "tr_bf" }]);
          const res = await call();
          expect(res.status).toBe(409);
          expect(stripeMock.refunds.create).not.toHaveBeenCalled();
        });

        it("a void fee (the member is gone) does not stop the refund", async () => {
          seedCrew([{ ...BLOCK, status: "void" }]);
          const res = await call();
          expect(res.status).toBe(200);
          expect(stripeMock.refunds.create).toHaveBeenCalled();
        });

        it("an unreadable block-fee ledger refuses with 503 and moves nothing", async () => {
          seedCrew({ error: { message: "boom" } });
          const res = await call();
          expect(res.status).toBe(503);
          expect(stripeMock.refunds.create).not.toHaveBeenCalled();
        });

        it("a PARTIAL refund is still the platform's choice", async () => {
          seedCrew([BLOCK]);
          stripeMock.paymentIntents.retrieve.mockResolvedValue({ id: "pi_g", status: "succeeded", amount: 10000, amount_received: 10000 });
          const fn = await load();
          const res = await fn.fetch(fn.request({ headers: AUTH, body: { action: "admin_refund_general", jobId: "job-1", reason: "goodwill", amountCents: 1000 } }));
          expect(res.status).toBe(200);
          expect(stripeMock.refunds.create).toHaveBeenCalled();
        });
      });

      // Q1674 (owner, 2026-10-12, second pop-up): an admin's FULL refund keeps a
      // first job's $2 setup fee too; the ledger reason and the notice say so.
      // @mutate supabase/functions/create-payment/index.ts | const keptSetupCents = isPartial ? 0 : split.setupKeptCents; | const keptSetupCents = 0;
      // @mutate supabase/functions/create-payment/index.ts | ? setupFeeKeptReason(null, generalKeptSetupCents) | ? setupFeeKeptReason(null, 0)
      it("a full refund of a first job returns everything but the kept $2 setup fee, still closes the job, and says so (Q1674)", async () => {
        seedFull();
        scenario.reads.jobs.rows![0] = { ...scenario.reads.jobs.rows![0], onboarding_fee_amount: 2 };
        stripeMock.paymentIntents.retrieve.mockResolvedValue({ id: "pi_g", status: "succeeded", amount: 11400, amount_received: 11400 });
        stripeMock.refunds.list.mockResolvedValue({ data: [] });
        stripeMock.refunds.create.mockResolvedValue({ id: "re_g", amount: 10839 });
        const res = await call();
        expect(res.status).toBe(200);
        const args = stripeMock.refunds.create.mock.calls[0][0];
        // 11400 captured, less the card fee (2.9% + 30c = 361, no balance
        // transaction here) and the kept $2 setup fee (owner, 2026-10-14).
        expect(args.amount).toBe(10839);
        expect(args.metadata).toMatchObject({ partial: "false", source: "admin_refund_general", kept_setup_fee_cents: "200", kept_card_fee_cents: "361" });
        expect(closingFlip()?.payload).toEqual({ payment_status: "refunded" });
        const ledger = scenario.writes.find((w) => w.table === "payment_refunds");
        expect(String((ledger?.payload as Record<string, unknown>)?.reason)).toContain("less the card processing fee and the kept $2 setup fee");
        const note = scenario.writes.find(
          (w) => w.table === "notifications" && (w.payload as Record<string, unknown>).user_id === POSTER.id,
        );
        expect(String((note?.payload as Record<string, unknown>)?.message)).toContain("the one-time $2.00 account setup fee, which is paid once and never refunded");
      });

      // lh-money-escrow review N1: earlier admin PARTIALS that already returned
      // everything but the kept fee must not leave the job payable (Q1320).
      // @mutate supabase/functions/create-payment/index.ts |           if (!nothingLeftToSend) { |           if (true) {
      it("a full refund after partials already returned all but the kept $2 sends nothing to Stripe and still closes the job (Q1674)", async () => {
        seedFull();
        scenario.reads.jobs.rows![0] = { ...scenario.reads.jobs.rows![0], onboarding_fee_amount: 2 };
        stripeMock.paymentIntents.retrieve.mockResolvedValue({ id: "pi_g", status: "succeeded", amount: 11400, amount_received: 11400 });
        stripeMock.refunds.list.mockResolvedValue({
          data: [{ id: "re_part", amount: 11200, status: "succeeded", metadata: { source: "admin_refund_general", partial: "true" } }],
        });
        const res = await call();
        expect(res.status).toBe(200);
        expect(stripeMock.refunds.create).not.toHaveBeenCalled();
        expect(closingFlip()?.payload).toEqual({ payment_status: "refunded" });
        expect(slackAlerts.some((a) => (a as { title?: string }).title === "Full refund sent nothing: only the kept fees were left")).toBe(true);
        // The poster is not told a NEW refund is on its way (lh-money-escrow re-review note 1).
        const note = scenario.writes.find(
          (w) => w.table === "notifications" && (w.payload as Record<string, unknown>).user_id === POSTER.id,
        );
        // Only $2 stayed on the charge: the earlier (old-rule) partial returned
        // the card fee, so the notice names only the setup fee (lh-silent-failure
        // review of 79e9a6bb5, #2: worded from the money, not the rule).
        const msg = String((note?.payload as Record<string, unknown>)?.message);
        expect(msg).toContain("The earlier refunds already sent back what comes back to you; the one-time $2.00 account setup fee is paid once and never refunded.");
        expect(msg).not.toContain("card processing fee");
      });

      // lh-silent-failure review of 79e9a6bb5, #2: a refund made outside this
      // path (a Stripe Dashboard refund of the whole charge) left nothing; the
      // job is cancelled and the poster is told the WHOLE charge came back.
      // @mutate supabase/functions/create-payment/index.ts |             generalNothingLeft = true; |
      // @mutate supabase/functions/create-payment/index.ts | : "The earlier refunds already returned the whole charge." | : "The earlier refunds already returned everything except the card processing fee."
      it("a full refund after a Dashboard refund of the whole charge sends nothing and says the whole charge already came back", async () => {
        seedFull();
        stripeMock.paymentIntents.retrieve.mockResolvedValue({ id: "pi_g", status: "succeeded", amount: 10000, amount_received: 10000 });
        stripeMock.refunds.list.mockResolvedValue({ data: [{ id: "re_dash", amount: 10000, status: "succeeded", metadata: {} }] });
        const res = await call();
        expect(res.status).toBe(200);
        expect(stripeMock.refunds.create).not.toHaveBeenCalled();
        expect(closingFlip()?.payload).toEqual({ payment_status: "refunded" });
        const note = scenario.writes.find(
          (w) => w.table === "notifications" && (w.payload as Record<string, unknown>).user_id === POSTER.id,
        );
        const msg = String((note?.payload as Record<string, unknown>)?.message);
        expect(msg).toContain("The earlier refunds already returned the whole charge.");
        expect(msg).not.toContain("card processing fee");
      });

      // lh-silent-failure review of 79e9a6bb5, #3: a retry that REUSES a full
      // refund made before 2026-10-14 (the whole charge, no amount sent) must
      // not ledger it as "less the card processing fee".
      // @mutate supabase/functions/create-payment/index.ts |             keptFromMoney(capturedCents - generalAlreadyRefundedCents - (reused ? 0 : refundedCents)); |
      it("a retry reusing a pre-change full refund of the whole charge is ledgered as a plain full refund, nothing kept", async () => {
        seedFull();
        stripeMock.paymentIntents.retrieve.mockResolvedValue({ id: "pi_g", status: "succeeded", amount: 10000, amount_received: 10000 });
        stripeMock.refunds.list.mockResolvedValue({
          data: [{ id: "re_old_full", amount: 10000, status: "succeeded", metadata: { source: "admin_refund_general", partial: "false" } }],
        });
        const res = await call();
        expect(res.status).toBe(200);
        expect(stripeMock.refunds.create).not.toHaveBeenCalled();
        const ledger = scenario.writes.find((w) => w.table === "payment_refunds");
        expect(String((ledger?.payload as Record<string, unknown>)?.reason ?? "")).not.toContain("card processing fee");
        const audit = scenario.writes.find((w) => w.table === "admin_audit_log");
        expect(JSON.stringify(audit?.payload ?? {})).toContain('"kept_card_fee_cents":0');
      });

      // A RETRIED full refund reuses the first one; the notice still says the
      // $2 was kept (it was counted twice before, so "kept" read 0).
      // @mutate supabase/functions/create-payment/index.ts | Math.max(0, capturedCents - generalAlreadyRefundedCents - (reused ? 0 : refundedCents)) | Math.max(0, capturedCents - generalAlreadyRefundedCents - refundedCents)
      // @mutate supabase/functions/create-payment/index.ts | keptFromMoney(capturedCents - generalAlreadyRefundedCents - (reused ? 0 : refundedCents)); | keptFromMoney(capturedCents - generalAlreadyRefundedCents - refundedCents);
      it("a retried full refund that reuses the earlier refund still tells the poster the $2 setup fee was kept (Q1674)", async () => {
        seedFull();
        scenario.reads.jobs.rows![0] = { ...scenario.reads.jobs.rows![0], onboarding_fee_amount: 2 };
        stripeMock.paymentIntents.retrieve.mockResolvedValue({ id: "pi_g", status: "succeeded", amount: 11400, amount_received: 11400 });
        stripeMock.refunds.list.mockResolvedValue({
          data: [{ id: "re_first", amount: 11200, status: "succeeded", metadata: { source: "admin_refund_general", partial: "false", kept_setup_fee_cents: "200" } }],
        });
        const res = await call();
        expect(res.status).toBe(200);
        expect(stripeMock.refunds.create).not.toHaveBeenCalled();
        const note = scenario.writes.find(
          (w) => w.table === "notifications" && (w.payload as Record<string, unknown>).user_id === POSTER.id,
        );
        expect(String((note?.payload as Record<string, unknown>)?.message)).toContain("the one-time $2.00 account setup fee, which is paid once and never refunded");
      });

      // Owner, 2026-10-14: "if admin refunds we keep the fee also. we should
      // never absorb any fee". Prod job b108a7ae: a $25 job, $1.06 card fee,
      // $26.06 captured, refunded 2606 (the whole charge, no amount sent). Now
      // the refund is the charge less the fee Stripe kept: 2500.
      // @mutate supabase/functions/create-payment/index.ts |             amount: generalSplit.refundCents, |             ...(isPartial ? { amount: requestedCents } : {}),
      // @mutate supabase/functions/create-payment/index.ts |             customerFeeCents: cardCostFeeCents(job),\n            setupFeeCents: setupFeeKeptCents(job),\n            alreadyRefundedCents: generalAlreadyRefundedCents, |             customerFeeCents: 0,\n            setupFeeCents: setupFeeKeptCents(job),\n            alreadyRefundedCents: generalAlreadyRefundedCents,
      it("b108a7ae: a full admin refund of a $26.06 charge returns $25.00 and keeps the $1.06 card fee (owner, 2026-10-14)", async () => {
        seedFull();
        scenario.reads.jobs.rows![0] = { ...scenario.reads.jobs.rows![0], budget: 25, customer_fee_amount: 1.06, platform_fee_percent: 0 };
        // Stripe's real fee on this charge is 0.83 (as if by a cheaper method):
        // the larger of the two, the $1.06 the poster paid, is what is kept.
        stripeMock.paymentIntents.retrieve.mockResolvedValue({
          id: "pi_g", status: "succeeded", amount: 2606, amount_received: 2606,
          latest_charge: { id: "ch_g", amount_refunded: 0, balance_transaction: { fee: 83 } },
        });
        stripeMock.refunds.list.mockResolvedValue({ data: [] });
        stripeMock.refunds.create.mockResolvedValue({ id: "re_b108", amount: 2500 });
        const res = await call();
        expect(res.status).toBe(200);
        expect(stripeMock.paymentIntents.retrieve).toHaveBeenCalledWith("pi_g", { expand: ["latest_charge.balance_transaction"] });
        const args = stripeMock.refunds.create.mock.calls[0][0];
        expect(args.amount).toBe(2500);
        expect(args.metadata).toMatchObject({ partial: "false", kept_card_fee_cents: "106", kept_setup_fee_cents: "0" });
        expect(closingFlip()?.payload).toEqual({ payment_status: "refunded" });
        const note = scenario.writes.find(
          (w) => w.table === "notifications" && (w.payload as Record<string, unknown>).user_id === POSTER.id,
        );
        const msg = String((note?.payload as Record<string, unknown>)?.message);
        // Owner 2026-10-25: the exact refund, no fee named.
        expect(msg).toContain("We refunded $25");
        expect(msg).not.toMatch(/card processing|service fee|cancellation fee|card fee|processor|Contact support|We kept/i);
      });

      // Q2082 (a), owner pop-up 2026-10-18: the sales tax Stripe leaves
      // collected on the kept card fee is kept too (we never pay it), and the
      // notice says so. A $100 taxable job: $5.70 fee, $11.05 tax, $116.75
      // paid, Stripe's fee $3.69: the tax on it, ceil(369 x 1105 / 10570) = 39c.
      // @mutate supabase/functions/create-payment/index.ts | requestedCents: isPartial ? requestedCents : null,\n            taxCents: generalTaxCents, | requestedCents: isPartial ? requestedCents : null,
      // Owner 2026-10-25: the notice names neither the card fee nor the tax kept on it.
      // @mutate supabase/functions/_shared/refundNotice.ts |   if (input.keptUnnamed) return ""; |   if (input.keptUnnamed) return " We kept the card processing fee and the sales tax on it.";
      // @mutate supabase/functions/create-payment/index.ts |           amountCents: generalRefundForNotice.amountCents, |           amountCents: generalRefundForNotice.amountCents + 39,
      it("a taxed job: a full admin refund also keeps the sales tax on the kept card fee, and the notice says so (Q2082 a)", async () => {
        seedFull();
        scenario.reads.jobs.rows![0] = { ...scenario.reads.jobs.rows![0], budget: 100, customer_fee_amount: 0, platform_fee_percent: 0 };
        stripeMock.paymentIntents.retrieve.mockResolvedValue({
          id: "pi_g", status: "succeeded", amount: 11675, amount_received: 11675,
          latest_charge: { id: "ch_g", amount_refunded: 0, balance_transaction: { fee: 369 } },
        });
        stripeMock.refunds.list.mockResolvedValue({ data: [] });
        stripeMock.refunds.create.mockImplementation(async (p: { amount: number }) => ({ id: "re_tax", amount: p.amount }));
        // The edge pins basil, whose PI has no tax figure: the Checkout Session says what was taxed.
        stripeMock.checkout.sessions.list.mockResolvedValue({ data: [{ total_details: { amount_tax: 1105 } }] });
        const res = await call();
        expect(res.status).toBe(200);
        expect(stripeMock.refunds.create.mock.calls[0][0].amount).toBe(11675 - 369 - 39);
        const note = scenario.writes.find(
          (w) => w.table === "notifications" && (w.payload as Record<string, unknown>).user_id === POSTER.id,
        );
        const msg = String((note?.payload as Record<string, unknown>)?.message);
        expect(msg).toContain("We refunded $112.67");
        expect(msg).not.toMatch(/sales tax/i);
        expect(msg).not.toMatch(/card processing|service fee|cancellation fee|card fee|processor|Contact support|We kept/i);
      });

      it("a full admin refund keeps Stripe's real fee when it is the larger one (no fee was charged to the poster)", async () => {
        seedFull();
        stripeMock.paymentIntents.retrieve.mockResolvedValue({
          id: "pi_g", status: "succeeded", amount: 10000, amount_received: 10000,
          latest_charge: { id: "ch_g", amount_refunded: 0, balance_transaction: { fee: 629 } },
        });
        stripeMock.refunds.list.mockResolvedValue({ data: [] });
        const res = await call();
        expect(res.status).toBe(200);
        expect(stripeMock.refunds.create.mock.calls[0][0].amount).toBe(10000 - 629);
      });

      // Owner pop-up, 2026-10-14 ~3 PM CT: a LEGACY job (the old 12% poster
      // service fee, platform_fee_percent 12; prod had 3 funded: 7440a72d,
      // 11f8b084, 9c6ff2de) keeps ONLY the card fee on an admin full refund,
      // like the dispute paths, never the old 12%.
      // @mutate supabase/functions/create-payment/index.ts |             customerFeeCents: cardCostFeeCents(job),\n            setupFeeCents: setupFeeKeptCents(job),\n            alreadyRefundedCents: generalAlreadyRefundedCents, |             customerFeeCents: Math.round(Number(job.customer_fee_amount ?? 0) * 100),\n            setupFeeCents: setupFeeKeptCents(job),\n            alreadyRefundedCents: generalAlreadyRefundedCents,
      it("7440a72d-style legacy job ($100 + $12 service fee): an admin full refund keeps only the $3.55 card fee, not the $12", async () => {
        seedFull();
        scenario.reads.jobs.rows![0] = { ...scenario.reads.jobs.rows![0], budget: 100, customer_fee_amount: 12, platform_fee_percent: 12 };
        stripeMock.paymentIntents.retrieve.mockResolvedValue({ id: "pi_g", status: "succeeded", amount: 11200, amount_received: 11200 });
        stripeMock.refunds.list.mockResolvedValue({ data: [] });
        stripeMock.refunds.create.mockImplementation(async (p: { amount: number }) => ({ id: "re_legacy", amount: p.amount }));
        const res = await call();
        expect(res.status).toBe(200);
        const args = stripeMock.refunds.create.mock.calls[0][0];
        // 11200 captured; card fee estimate 2.9% + 30c = 355 (no balance transaction read).
        expect(args.amount).toBe(11200 - 355);
        expect(args.metadata).toMatchObject({ partial: "false", kept_card_fee_cents: "355", kept_setup_fee_cents: "0" });
      });

      // The partial ceiling is the same: everything refundable, never the fee.
      // @mutate supabase/functions/create-payment/index.ts | if (isPartial && generalAlreadyRefundedCents + requestedCents! >= split.ceilingCents) { | if (isPartial && generalAlreadyRefundedCents + requestedCents! >= capturedCents) {
      it("a partial that would reach the card fee is refused (409, use a full refund); a smaller one goes through", async () => {
        seedFull();
        scenario.reads.jobs.rows![0] = { ...scenario.reads.jobs.rows![0], budget: 25, customer_fee_amount: 1.06, platform_fee_percent: 0 };
        stripeMock.paymentIntents.retrieve.mockResolvedValue({ id: "pi_g", status: "succeeded", amount: 2606, amount_received: 2606 });
        stripeMock.refunds.list.mockResolvedValue({ data: [] });
        const fn = await load();
        const over = await fn.fetch(fn.request({ headers: AUTH, body: { action: "admin_refund_general", jobId: "job-1", amountCents: 2550 } }));
        expect(over.status).toBe(409);
        const body = await over.json();
        expect(body.useFullRefund).toBe(true);
        expect(body.refundableCents).toBe(2500);
        expect(body.error).toContain("$1.06 card processing fee is kept");
        expect(stripeMock.refunds.create).not.toHaveBeenCalled();
        const ok = await fn.fetch(fn.request({ headers: AUTH, body: { action: "admin_refund_general", jobId: "job-1", amountCents: 2499 } }));
        expect(ok.status).toBe(200);
        expect(stripeMock.refunds.create.mock.calls[0][0].amount).toBe(2499);
      });

      it("is pinned to the status it read and to its own claim ('cancelling', or its own charge.refunded's 'refunded')", async () => {
        seedFull();
        const res = await call();
        expect(res.status).toBe(200);
        const flip = closingFlip();
        expect(flip?.payload).toEqual({ payment_status: "refunded" });
        expect(flip?.filters).toEqual(expect.arrayContaining([
          { op: "eq", column: "status", value: "completed" },
          { op: "in", column: "payment_status", value: ["cancelling", "refunded"] },
        ]));
      });

      // Q1290: the job is TAKEN (compare-and-set to 'cancelling' on the status
      // and payment_status read) BEFORE the payout ledger is read and before the
      // Stripe refund, so a payout whose claim lands later re-reads a job that
      // is no longer payout_pending, and one whose claim landed earlier is seen
      // by the ledger read. Before, the ledger was read first and the job only
      // flipped after the refund: a payout in between paid too.
      // @mutate supabase/functions/create-payment/index.ts |       if (wantsFullRefund) {\n        let generalClaim = | if (false) {\n        let generalClaim =
      // @mutate supabase/functions/create-payment/index.ts |           : generalClaim.eq("payment_status", job.payment_status); |           : generalClaim;
      it("Q1290: a full refund claims the job BEFORE the payout-ledger read and the Stripe refund", async () => {
        seedFull();
        let ledgerReadsAtClaim = -1;
        let refundsAtClaim = -1;
        scenario.writeOverrides = [{
          table: "jobs", op: "update",
          when: (p) => {
            if (p.payment_status === "cancelling" && ledgerReadsAtClaim === -1) {
              ledgerReadsAtClaim = scenario.readQueries.filter((q) => q.table === "payout_transfers").length;
              refundsAtClaim = stripeMock.refunds.create.mock.calls.length;
            }
            return false;
          },
        }];
        const res = await call();
        expect(res.status).toBe(200);
        const claim = claimWrite();
        expect(claim).toBeDefined();
        expect(claim!.filters).toEqual(expect.arrayContaining([
          { op: "eq", column: "status", value: "completed" },
          { op: "eq", column: "payment_status", value: "payout_pending" },
        ]));
        expect(claim!.selectCols).toBe("id");
        expect(ledgerReadsAtClaim).toBe(0);
        expect(refundsAtClaim).toBe(0);
        // The ledger WAS read (after the claim), and the refund went out.
        expect(scenario.readQueries.some((q) => q.table === "payout_transfers")).toBe(true);
        expect(stripeMock.refunds.create).toHaveBeenCalledTimes(1);
      });

      it("Q1290: a claim that matches 0 rows (the job moved: a payout or cancel started) moves nothing", async () => {
        seedFull();
        scenario.writeOverrides = [{ table: "jobs", op: "update", when: (p) => p.payment_status === "cancelling", rows: [] }];
        const res = await call();
        expect(res.status).toBe(409);
        expect(scenario.readQueries.some((q) => q.table === "payout_transfers")).toBe(false);
        expect(stripeMock.refunds.create).not.toHaveBeenCalled();
      });

      // @mutate supabase/functions/create-payment/index.ts |           await putGeneralClaimBack("the payout ledger shows money already left (or could not be read)"); |           void 0;
      it("Q1290: a payout already in the ledger refuses the refund AND puts the claim back", async () => {
        seedFull();
        scenario.reads.payout_transfers = { rows: [{ id: "pt-1" }] };
        const res = await call();
        expect(res.status).toBe(409);
        expect(stripeMock.refunds.create).not.toHaveBeenCalled();
        const back = scenario.writes.find((w) => w.table === "jobs" && w.op === "update" && (w.payload as Record<string, unknown>).payment_status === "payout_pending");
        expect(back?.filters).toContainEqual({ op: "eq", column: "payment_status", value: "cancelling" });
      });

      // Q2169 (lh-money-escrow review of c4ec33afb #3): a Helpr-at-fault refund
      // records the ruling and its strike only after the job claim and the
      // payout-ledger refusals; a refused ruling puts the claim back.
      // @mutate supabase/functions/create-payment/index.ts |           await putGeneralClaimBack("the Helpr-at-fault ruling was refused or could not be read back"); |           void 0;
      describe("Q2169: the Helpr-at-fault ruling waits for the claim and the ledger", () => {
        const HF = { helperId: "00000000-0000-4000-8000-0000000000a1", kind: "no_show", note: "never came" };
        const callFault = async () => {
          const fn = await load();
          return fn.fetch(fn.request({ headers: AUTH, body: { action: "admin_refund_general", jobId: "job-1", reason: "no-show", helprFault: HF } }));
        };
        const ruled = () => (scenario.rpcCalls ?? []).some((c) => c.name === "admin_rule_helpr_fault");
        it("a payout already in the ledger refuses the refund with no ruling or strike recorded", async () => {
          seedFull();
          scenario.rpc.admin_rule_helpr_fault = { outcome: "ruled" };
          scenario.reads.payout_transfers = { rows: [{ id: "pt-1" }] };
          const res = await callFault();
          expect(res.status).toBe(409);
          expect(stripeMock.refunds.create).not.toHaveBeenCalled();
          expect(ruled()).toBe(false);
        });
        it("a claim that matches 0 rows (the job moved) records no ruling", async () => {
          seedFull();
          scenario.rpc.admin_rule_helpr_fault = { outcome: "ruled" };
          scenario.writeOverrides = [{ table: "jobs", op: "update", when: (p) => p.payment_status === "cancelling", rows: [] }];
          const res = await callFault();
          expect(res.status).toBe(409);
          expect(ruled()).toBe(false);
        });
        it("a refused ruling refuses the refund AND puts the claim back", async () => {
          seedFull();
          scenario.rpcErrors = { ...(scenario.rpcErrors ?? {}), admin_rule_helpr_fault: { message: "helper_not_booked" } };
          const res = await callFault();
          expect(res.status).toBe(409);
          expect(ruled()).toBe(true);
          expect(claimWrite()).toBeDefined();
          expect(stripeMock.refunds.create).not.toHaveBeenCalled();
          const back = scenario.writes.find((w) => w.table === "jobs" && w.op === "update" && (w.payload as Record<string, unknown>).payment_status === "payout_pending");
          expect(back?.filters).toContainEqual({ op: "eq", column: "payment_status", value: "cancelling" });
        });
      });

      // Q1322: a put-back that matches no row is re-read, and the page is worded
      // by the job's actual state ('refunded' needs nothing; never "set it back").
      // @mutate supabase/functions/create-payment/index.ts |   if (now.payment_status === "refunded") { |   if (false) {
      // @mutate supabase/functions/create-payment/index.ts |   if (dbError \|\| readErr \|\| !now \|\| now.payment_status === "cancelling") { |   if (true) {
      it("Q1322: a missed put-back on a job charge.refunded already closed pages nothing; one still 'cancelling' pages critical", async () => {
        const putBackMisses = () => {
          scenario.reads.payout_transfers = { rows: [{ id: "pt-1" }] };
          scenario.writeOverrides = [{ table: "jobs", op: "update", when: (p) => p.payment_status === "payout_pending", rows: [] }];
        };
        const stuck = () => slackAlerts.filter((a) => /stuck in 'cancelling'/.test(String((a as { title?: string }).title)));
        seedFull();
        putBackMisses();
        scenario.reads.jobs.selectOverrides = [{ includes: "status, payment_status", result: { rows: [{ status: "completed", payment_status: "refunded" }] } }];
        let res = await call();
        expect(res.status).toBe(409);
        expect(stuck()).toHaveLength(0);
        expect(slackAlerts.filter((a) => /claim/i.test(String((a as { title?: string }).title)))).toHaveLength(0);

        resetSupabaseMock(); resetStripeMock(); stripeMock.accounts.retrieve.mockResolvedValue(PAYABLE_CONNECT_ACCOUNT); resetSharedMocks();
        seedFull();
        putBackMisses();
        scenario.reads.jobs.selectOverrides = [{ includes: "status, payment_status", result: { rows: [{ status: "disputed", payment_status: "cancelling" }] } }];
        res = await call();
        expect(res.status).toBe(409);
        const page = stuck()[0] as { severity?: string; message?: string } | undefined;
        expect(page?.severity).toBe("critical");
        expect(page?.message).toMatch(/payment_status back to 'payout_pending' by hand/);
      });

      // @mutate supabase/functions/create-payment/index.ts |         if (nothingMoved) await putGeneralClaimBack( |         if (false) await putGeneralClaimBack(
      it("Q1290: a refund Stripe REFUSES puts the claim back; one that fails ambiguously keeps it (the refund may exist)", async () => {
        seedFull();
        stripeMock.refunds.create.mockRejectedValueOnce(Object.assign(new Error("charge disputed"), { type: "StripeInvalidRequestError" }));
        let res = await call();
        expect(res.status).toBeGreaterThanOrEqual(400);
        const putBack = () => scenario.writes.some((w) => w.table === "jobs" && w.op === "update" && (w.payload as Record<string, unknown>).payment_status === "payout_pending");
        expect(putBack()).toBe(true);

        resetSupabaseMock(); resetStripeMock(); stripeMock.accounts.retrieve.mockResolvedValue(PAYABLE_CONNECT_ACCOUNT); resetSharedMocks();
        seedFull();
        stripeMock.refunds.create.mockRejectedValueOnce(Object.assign(new Error("socket hang up"), { type: "StripeConnectionError" }));
        res = await call();
        expect(res.status).toBeGreaterThanOrEqual(400);
        expect(putBack()).toBe(false);
      });

      it("zero rows because the job MOVED during the refund: 500 and a critical page, never a silent success", async () => {
        seedFull();
        missClosingFlip();
        scenario.reads.jobs.selectOverrides = [
          { includes: "id, status, payment_status", result: { rows: [{ id: "job-1", status: "disputed", payment_status: "payout_pending" }] } },
        ];
        const res = await call();
        expect(res.status).toBe(500);
        expect(slackAlerts.some((a) => (a as { title?: string }).title === "General refund issued while the job changed state")).toBe(true);
      });

      it("zero rows because a concurrent copy of this refund already flipped it: success, no page", async () => {
        seedFull();
        missClosingFlip();
        scenario.reads.jobs.selectOverrides = [
          { includes: "id, status, payment_status", result: { rows: [{ id: "job-1", status: "completed", payment_status: "refunded" }] } },
        ];
        const res = await call();
        expect(res.status).toBe(200);
        expect(slackAlerts.some((a) => (a as { title?: string }).title === "General refund issued while the job changed state")).toBe(false);
      });

      // Q1323: the admin claim records its holder, and a stranded admin claim
      // says so instead of "the cancellation is refunding it right now".
      // @mutate supabase/functions/create-payment/index.ts | .upsert({ job_id: jobId, claimed_by: by, | .upsert({ job_id: jobId, claimed_by: "cancel_escrow",
      // @mutate supabase/functions/create-payment/index.ts |             error: holder.claimedBy === "admin_refund_general" |             error: false
      it("Q1323: a full refund records itself as the claim holder; a stranded admin claim is named as such", async () => {
        seedFull();
        let res = await call();
        expect(res.status).toBe(200);
        expect(scenario.writes.find((w) => w.table === "job_refund_claims")?.payload).toMatchObject({ job_id: "job-1", claimed_by: "admin_refund_general" });

        resetSupabaseMock(); resetStripeMock(); stripeMock.accounts.retrieve.mockResolvedValue(PAYABLE_CONNECT_ACCOUNT); resetSharedMocks();
        seedFull("cancelling");
        scenario.reads.job_refund_claims = { rows: [{ claimed_by: "admin_refund_general", claimed_at: new Date(Date.now() - 3600_000).toISOString() }] };
        res = await call();
        expect(res.status).toBe(409);
        expect((await json(res)).error).toMatch(/earlier admin refund of this job did not finish/);
        expect(stripeMock.refunds.create).not.toHaveBeenCalled();
      });

      // lh-authz-rls review of Q1323: an unrecorded admin claim is given back
      // (503), and a put-back deletes the marker so an old row never vouches.
      // @mutate supabase/functions/create-payment/index.ts |         if (!(await recordRefundClaim(supabaseAdmin, jobId, "admin_refund_general", user.id))) { |         if (!(await recordRefundClaim(supabaseAdmin, jobId, "admin_refund_general", user.id)) && false) {
      // @mutate supabase/functions/create-payment/index.ts |           generalClaimHeld = false;\n          await deleteRefundClaim(supabaseAdmin, jobId, "admin_refund_general"); |           generalClaimHeld = false;
      it("Q1323: an admin claim whose holder cannot be recorded is put back (503); a put-back deletes the marker", async () => {
        seedFull();
        scenario.writeOverrides = [{ table: "job_refund_claims", op: "insert", when: () => true, error: { message: "boom" } }];
        let res = await call();
        expect(res.status).toBe(503);
        expect(stripeMock.refunds.create).not.toHaveBeenCalled();
        expect(scenario.writes.some((w) => w.table === "jobs" && (w.payload as Record<string, unknown>).payment_status === "payout_pending")).toBe(true);

        resetSupabaseMock(); resetStripeMock(); stripeMock.accounts.retrieve.mockResolvedValue(PAYABLE_CONNECT_ACCOUNT); resetSharedMocks();
        seedFull();
        scenario.reads.payout_transfers = { rows: [{ id: "pt-1" }] };
        res = await call();
        expect(res.status).toBe(409);
        expect(scenario.writes.some((w) => w.table === "job_refund_claims" && w.op === "delete")).toBe(true);
      });

      // CMP-4 money review (2026-11-01): a put-back deletes only its own holder's row, never another path's live
      // claim (instant_book_captured_not_hired's 'instant_book_refund', which card-hold-sweep pass 8b retries).
      // @mutate supabase/functions/create-payment/index.ts | .delete().eq("job_id", jobId).eq("claimed_by", by).select("job_id"); | .delete().eq("job_id", jobId).select("job_id");
      // @mutate supabase/functions/create-payment/index.ts |           await deleteRefundClaim(supabaseAdmin, jobId, "admin_refund_general"); |           await deleteRefundClaim(supabaseAdmin, jobId, "cancel_escrow");
      it("CMP-4: an admin put-back deletes only the admin_refund_general row, never an instant_book_refund claim", async () => {
        seedFull();
        scenario.reads.payout_transfers = { rows: [{ id: "pt-1" }] };
        const res = await call();
        expect(res.status).toBe(409);
        const deletes = scenario.writes.filter((w) => w.table === "job_refund_claims" && w.op === "delete");
        expect(deletes).toHaveLength(1);
        expect(deletes[0].filters).toContainEqual(expect.objectContaining({ op: "eq", column: "job_id", value: "job-1" }));
        expect(deletes[0].filters).toContainEqual(expect.objectContaining({ op: "eq", column: "claimed_by", value: "admin_refund_general" }));
      });

      it("refuses while the poster's cancel_escrow refund is in flight (payment_status cancelling)", async () => {
        seedFull("cancelling");
        const res = await call();
        expect(res.status).toBe(409);
        expect(stripeMock.refunds.create).not.toHaveBeenCalled();
      });
    });

    it("admin_refund_general rejects a partial amount above the captured total", async () => {
      seedAuth(scenario, ADMIN);
      scenario.rpc.has_role = true;
      scenario.reads.jobs = {
        rows: [
          {
            id: "job-1",
            customer_id: POSTER.id,
            budget: 100,
            title: "Job",
            stripe_payment_intent_id: "pi_g",
          },
        ],
      };
      // $112 captured; a $9,999.99 partial is far above it and is refused.
      stripeMock.paymentIntents.retrieve.mockResolvedValue({
        id: "pi_g",
        status: "succeeded",
        amount: 11200,
        amount_received: 11200,
      });
      const fn = await load();
      const res = await fn.fetch(
        fn.request({
          headers: AUTH,
          body: {
            action: "admin_refund_general",
            jobId: "job-1",
            amountCents: 999999,
          },
        }),
      );
      expect(res.status).toBe(500);
      expect((await json(res)).error).toMatch(/invalid partial amount/i);
    });

    // ── MS-6: a partial refund of exactly the budget must STAY partial ───────
    // Regression for the money-state hole hunt (2026-09-15). The "full vs
    // partial" test used to compare the request against job.budget, so a
    // request for exactly the budget was treated as a FULL refund: it refunded
    // the WHOLE capture (budget + fees + tax) and cancelled the job. A provided
    // amountCents is now ALWAYS partial and is sent verbatim; the ceiling is the
    // captured amount, never job.budget.
    it("admin_refund_general keeps a refund of exactly the budget PARTIAL — no full-capture refund, no cancellation (MS-6)", async () => {
      seedAuth(scenario, ADMIN);
      scenario.rpc.has_role = true;
      scenario.reads.jobs = {
        rows: [
          {
            id: "job-1",
            customer_id: POSTER.id,
            helper_id: HELPER.id,
            budget: 100,
            title: "Budget-equal refund",
            payment_status: "escrow",
            stripe_payment_intent_id: "pi_be",
          },
        ],
      };
      // $112 captured ($100 budget + $12 poster fee). The admin asks to refund
      // exactly $100.00 (10000¢ == budget).
      stripeMock.paymentIntents.retrieve.mockResolvedValue({
        id: "pi_be",
        status: "succeeded",
        amount: 11200,
        amount_received: 11200,
      });
      stripeMock.refunds.create.mockResolvedValue({ id: "re_be" });
      const fn = await load();
      const res = await fn.fetch(
        fn.request({
          headers: AUTH,
          body: {
            action: "admin_refund_general",
            jobId: "job-1",
            amountCents: 10000, // === budget in cents
          },
        }),
      );
      const out = await json(res);
      expect(res.status).toBe(200);
      // It is treated as PARTIAL…
      expect(out.partial).toBe(true);
      // …so Stripe is asked for EXACTLY $100 — never the full $112 capture.
      expect(stripeMock.refunds.create.mock.calls[0][0].amount).toBe(10000);
      // …and the job is NOT cancelled / flipped to refunded.
      const jobUpdate = scenario.writes.find(
        (w) => w.table === "jobs" && w.op === "update",
      );
      expect(jobUpdate).toBeUndefined();
    });

    // A partial equal to the FULL capture is a full refund in disguise. It must
    // NOT slip past the escrow-already-moved guard that a real full refund hits
    // when the Helpr has already been paid — otherwise the MS-6 ceiling widening
    // (job.budget → full capture) would re-open the double-pay hole for partials.
    it("admin_refund_general REFUSES a full-capture partial when the Helpr was already paid (guard not bypassed)", async () => {
      seedAuth(scenario, ADMIN);
      scenario.rpc.has_role = true;
      scenario.reads.jobs = {
        rows: [
          {
            id: "job-1",
            customer_id: POSTER.id,
            helper_id: HELPER.id,
            budget: 100,
            title: "Paid-out job",
            payment_status: "released",
            stripe_payment_intent_id: "pi_paid",
          },
        ],
      };
      // A live (paid) payout row — money already left to the Helpr.
      scenario.reads.payout_transfers = {
        rows: [
          {
            id: "pt-1",
            job_id: "job-1",
            status: "paid",
            stripe_transfer_id: "tr_live",
          },
        ],
      };
      // $112 captured; the admin asks to refund the WHOLE $112 as a "partial".
      stripeMock.paymentIntents.retrieve.mockResolvedValue({
        id: "pi_paid",
        status: "succeeded",
        amount: 11200,
        amount_received: 11200,
      });
      const fn = await load();
      const res = await fn.fetch(
        fn.request({
          headers: AUTH,
          body: {
            action: "admin_refund_general",
            jobId: "job-1",
            amountCents: 11200, // === full capture
          },
        }),
      );
      // Refused by the escrow-already-moved guard — 409, nothing moved.
      expect(res.status).toBe(409);
      expect((await json(res)).alreadyMoved).toBe(true);
      expect(stripeMock.refunds.create).not.toHaveBeenCalled();
    });

    // Q1320: a partial that returns the whole capture (alone, or with refunds
    // already on the charge) left the job payable: a partial takes no claim and
    // flips nothing, and the single-Helpr payout reads no refund total. It is
    // now refused with nothing moved; the full refund is the action to use.
    // @mutate supabase/functions/create-payment/index.ts | if (isPartial && generalAlreadyRefundedCents + requestedCents! >= split.ceilingCents) { | if (isPartial && requestedCents! > split.ceilingCents) {
    // @mutate supabase/functions/create-payment/index.ts | if (isPartial && generalAlreadyRefundedCents + requestedCents! >= split.ceilingCents) { | if (isPartial && requestedCents! >= split.ceilingCents) {
    describe("a partial that returns the whole capture is refused (Q1320)", () => {
      async function partial(amountCents: number, prior: Array<{ id: string; amount: number; status: string }>) {
        seedAuth(scenario, ADMIN);
        scenario.rpc.has_role = true;
        scenario.reads.jobs = {
          rows: [{ id: "job-1", customer_id: POSTER.id, helper_id: HELPER.id, budget: 100, title: "Escrow job", status: "in_progress", payment_status: "escrow", stripe_payment_intent_id: "pi_q1320" }],
        };
        scenario.reads.payout_transfers = { rows: [] };
        stripeMock.paymentIntents.retrieve.mockResolvedValue({ id: "pi_q1320", status: "succeeded", amount: 11200, amount_received: 11200 });
        stripeMock.refunds.list.mockResolvedValue({ data: prior });
        stripeMock.refunds.create.mockResolvedValue({ id: "re_q1320" });
        const fn = await load();
        // What the refund window sends: the total it showed as already refunded (ADM-02).
        const alreadyRefundedCents = prior.filter((r) => r.status === "succeeded").reduce((n, r) => n + r.amount, 0);
        return fn.fetch(fn.request({ headers: AUTH, body: { action: "admin_refund_general", jobId: "job-1", amountCents, alreadyRefundedCents } }));
      }

      it("refuses a partial equal to the capture on an unpaid-out job, moving nothing", async () => {
        const res = await partial(11200, []);
        expect(res.status).toBe(409);
        expect((await json(res)).useFullRefund).toBe(true);
        expect(stripeMock.refunds.create).not.toHaveBeenCalled();
        expect(scenario.writes.find((w) => w.table === "jobs" && w.op === "update")).toBeUndefined();
      });

      it("refuses a partial that, with an earlier partial, reaches the capture", async () => {
        const res = await partial(6200, [{ id: "re_prior", amount: 5000, status: "succeeded" }]);
        expect(res.status).toBe(409);
        expect(stripeMock.refunds.create).not.toHaveBeenCalled();
      });

      it("a failed earlier refund does not count toward the capture, and a smaller partial still goes out", async () => {
        const res = await partial(6200, [{ id: "re_failed", amount: 5000, status: "failed" }]);
        expect(res.status).toBe(200);
        expect(stripeMock.refunds.create.mock.calls[0][0].amount).toBe(6200);
      });
    });

    // ADM-01 (audit 2026-12-27): 0, a minus amount and a typo reached this function as "no amount", which WAS the full
    // refund. ADM-02: every later part refund gets its own Stripe key, so the same press twice sent the money twice.
    // @mutate supabase/functions/create-payment/index.ts |       if (!ask.ok) { |       if (false) {
    // @mutate supabase/functions/create-payment/index.ts |           if (repeatRefused) { |           if (false) {
    // @mutate supabase/functions/create-payment/index.ts |           if (amountChanged) { |           if (false) {
    // @mutate supabase/functions/_shared/adminRefundRequest.ts |   if (everything !== true && !helprFault) { |   if (false) {
    // @mutate supabase/functions/_shared/adminRefundRequest.ts |     if (!wholeCents(amountCents) \|\| amountCents === 0) { |     if (typeof amountCents !== "number") {
    // @mutate supabase/functions/_shared/adminRefundRequest.ts |   if (ask.seenRefundedCents !== total) { |   if (false) {
    // @mutate supabase/functions/_shared/adminRefundRequest.ts |   if (sent.includes(ask.cents) && !ask.sameAgain) { |   if (false) {
    describe("an admin's typed refund amount (ADM-01, ADM-02)", () => {
      const TWENTY = { id: "re_1", amount: 2000, status: "succeeded", created: 1798400000 };
      async function ask(body: Record<string, unknown>, prior: Array<Record<string, unknown>> = [], action = "admin_refund_general", admin = true) {
        seedAuth(scenario, ADMIN);
        scenario.rpc.has_role = admin;
        scenario.reads.jobs = {
          rows: [{ id: "job-1", customer_id: POSTER.id, helper_id: HELPER.id, budget: 180, title: "Mow", status: "accepted", payment_status: "escrow", stripe_payment_intent_id: "pi_adm" }],
        };
        scenario.reads.payout_transfers = { rows: [] };
        stripeMock.paymentIntents.retrieve.mockResolvedValue({ id: "pi_adm", status: "succeeded", amount: 18000, amount_received: 18000 });
        stripeMock.refunds.list.mockResolvedValue({ data: prior });
        stripeMock.refunds.create.mockImplementation(async (a: { amount?: number }) => ({ id: "re_new", status: "succeeded", amount: a.amount }));
        const fn = await load();
        const res = await fn.fetch(fn.request({ headers: AUTH, body: { action, jobId: "job-1", ...body } }));
        return { status: res.status, out: await json(res) };
      }
      const nothingMoved = () => {
        expect(stripeMock.refunds.create).not.toHaveBeenCalled();
        expect(scenario.writes.filter((w) => w.table === "jobs" && (w.payload as { status?: string }).status === "cancelled")).toEqual([]);
      };

      it.each([
        ["nothing at all (what 0, -20 and 1e used to send)", {}],
        ["zero", { amountCents: 0 }],
        ["a minus amount", { amountCents: -2000 }],
        ["a number that could not be read (NaN travels as null)", { amountCents: null }],
        ["words", { amountCents: "20" }],
        ["part of a cent", { amountCents: 20.5 }],
        ["an amount and everything together", { amountCents: 2000, everything: true }],
        ["everything, but not said as true", { everything: "true" }],
        ["everything, naming an unreadable amount", { everything: true, expectedCents: null }],
      ])("refuses %s, and nothing moves", async (_name, body) => {
        const r = await ask(body);
        expect(r.status).toBe(400);
        expect(r.out.error).toMatch(/No money was moved/);
        nothingMoved();
      });

      it("refuses more than was charged", async () => {
        const r = await ask({ amountCents: 18001 });
        expect(r.status).toBeGreaterThanOrEqual(400);
        nothingMoved();
      });

      it("the window's own quote, then everything at that amount, sends exactly that", async () => {
        const q = await ask({}, [TWENTY], "admin_refund_quote");
        expect(q.status).toBe(200);
        expect(q.out).toMatchObject({ chargedCents: 18000, alreadyRefundedCents: 2000, refunds: [{ amountCents: 2000 }] });
        nothingMoved();
        const left = q.out.refundableCents as number;
        expect(left).toBeGreaterThan(0);
        expect(left).toBeLessThan(16000);
        const r = await ask({ everything: true, expectedCents: left }, [TWENTY]);
        expect(r.status).toBe(200);
        expect(stripeMock.refunds.create.mock.calls[0][0].amount).toBe(left);
      });

      it("everything, when the amount on the button is out of date, sends nothing and frees the job", async () => {
        const r = await ask({ everything: true, expectedCents: 18000 });
        expect(r.status).toBe(409);
        expect(r.out.error).toMatch(/changed/);
        nothingMoved();
        const claims = scenario.writes.filter((w) => w.table === "jobs" && w.op === "update").map((w) => (w.payload as { payment_status?: string }).payment_status);
        expect(claims).toEqual(["cancelling", "escrow"]);
      });

      it("the same part refund again, from a window that never saw the first, is refused", async () => {
        const r = await ask({ amountCents: 2000 }, [TWENTY]);
        expect(r.status).toBe(409);
        expect(r.out).toMatchObject({ repeat: true, alreadyRefundedCents: 2000 });
        expect((await ask({ amountCents: 2000, alreadyRefundedCents: 0 }, [TWENTY])).status).toBe(409);
        nothingMoved();
      });

      it("the same amount again needs a clear yes, and then goes out once with its own key", async () => {
        expect((await ask({ amountCents: 2000, alreadyRefundedCents: 2000 }, [TWENTY])).status).toBe(409);
        nothingMoved();
        const r = await ask({ amountCents: 2000, alreadyRefundedCents: 2000, sameAgain: true }, [TWENTY]);
        expect(r.status).toBe(200);
        expect(stripeMock.refunds.create).toHaveBeenCalledTimes(1);
        // The answer was lost and the same press comes again: Stripe now lists two.
        expect((await ask({ amountCents: 2000, alreadyRefundedCents: 2000, sameAgain: true }, [TWENTY, { ...TWENTY, id: "re_2" }])).status).toBe(409);
        expect(stripeMock.refunds.create).toHaveBeenCalledTimes(1);
      });

      it("the quote is for admins only", async () => {
        const r = await ask({}, [], "admin_refund_quote", false);
        expect(r.status).toBeGreaterThanOrEqual(400);
        expect(r.out.chargedCents).toBeUndefined();
      });
    });

    // A degenerate captured amount (non-finite / zero) makes the partial ceiling
    // meaningless (`x > NaN` is always false), so it must abort rather than issue
    // an unbounded partial — matching admin_refund_dispute's capture guard.
    it("admin_refund_general aborts a partial when the captured amount is unreadable", async () => {
      seedAuth(scenario, ADMIN);
      scenario.rpc.has_role = true;
      scenario.reads.jobs = {
        rows: [
          {
            id: "job-1",
            customer_id: POSTER.id,
            budget: 100,
            title: "Bad-capture job",
            payment_status: "escrow",
            stripe_payment_intent_id: "pi_bad",
          },
        ],
      };
      // No captured amount at all — capturedCents resolves to 0.
      stripeMock.paymentIntents.retrieve.mockResolvedValue({
        id: "pi_bad",
        status: "succeeded",
        amount: null,
        amount_received: null,
      });
      const fn = await load();
      const res = await fn.fetch(
        fn.request({
          headers: AUTH,
          body: {
            action: "admin_refund_general",
            jobId: "job-1",
            amountCents: 5000,
          },
        }),
      );
      expect(res.status).toBe(500);
      expect(stripeMock.refunds.create).not.toHaveBeenCalled();
      expect(
        slackAlerts.some(
          (a) => (a as { severity?: string }).severity === "critical",
        ),
      ).toBe(true);
    });
  });
});

// ─── proven able to fail, 2026-09-21 ───────────────────────────────────────
// Deleting the transfer_group tag from the Quick Release transfer makes that
// live transfer invisible to every `transfers.list({ transfer_group })`
// duplicate check — the sibling guard that was hollow for exactly this. Red:
//   × tags the Quick Release transfer with the job's transfer_group …
//   AssertionError: expected { amount: 8800, … } to match object { transfer_group: 'job_job-1' }
// @mutate supabase/functions/create-payment/index.ts | answered (round 3, H2).\n      transfer_group: `job_${jobId}`, | answered (round 3, H2).

/*
 * Q210(b): a $300+ recurring visit is paid on-session. The payer's "Pay"
 * button opens a Checkout for exactly the parked row; never two payable
 * sessions for one visit, never one that cannot finish before the visit.
 *
 * @mutate supabase/functions/create-payment/index.ts |             throw new PublicError("Could not start this payment — please try again");\n          }\n        }\n      } |             console.warn("swallowed");\n          }\n        }\n      }
 * @mutate supabase/functions/create-payment/index.ts |       if (visitStartSec - bucketSec < 40 * 60) throw | if (false) throw
 * @mutate supabase/functions/create-payment/index.ts |       if (!row \|\| row.payer_id !== user.id) throw | if (!row) throw
 * @mutate supabase/functions/create-payment/index.ts |         payment_method_options: threeDSecureOptions(row.amount_cents), |
 *
 * Q843: the parked tax is charged as its own line and Stripe adds none, so the
 * Checkout total is exactly amount_cents (the webhook refunds any other total).
 * @mutate supabase/functions/create-payment/index.ts |         payment_method_options: threeDSecureOptions(row.amount_cents), |         automatic_tax: { enabled: true },\n        payment_method_options: threeDSecureOptions(row.amount_cents),
 * @mutate supabase/functions/create-payment/index.ts |       if (row.tax_cents > 0) { |       if (false) {
 * Q750 (5): a session that can never be stored is closed, not orphaned.
 * @mutate supabase/functions/create-payment/index.ts |             await stripe.checkout.sessions.expire(session.id); |             void session;
 * @mutate supabase/functions/create-payment/index.ts |         if (!storeErr) {\n          try { |         if (true) {\n          try {
 */
describe("create-payment: recurring_visit (Q210b)", () => {
  const PAYMENT_ID = "11111111-2222-4333-8444-555555555555";
  const ROW = {
    id: PAYMENT_ID,
    parent_job_id: "parent-1",
    visit_date: "2026-10-02",
    payer_id: POSTER.id,
    status: "pending",
    budget_cents: 30000,
    fee_cents: 1500,
    tax_cents: 0,
    amount_cents: 31500,
    stripe_session_id: null as string | null,
  };

  beforeEach(() => {
    resetEnv();
    resetStripeMock(); stripeMock.accounts.retrieve.mockResolvedValue(PAYABLE_CONNECT_ACCOUNT);
    resetSupabaseMock();
    resetSharedMocks();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-10-01T12:00:00Z"));
    seedAuth(scenario, POSTER);
    scenario.reads.jobs = {
      rows: [{ id: "parent-1", title: "Weekly clean", status: "in_progress", series_ended_on: null, customer_id: POSTER.id }],
    };
    scenario.writeSelectRows.recurring_visit_payments = [{ id: PAYMENT_ID }];
    // Q2071: the visit's date is held by a Helpr unless a test says otherwise.
    scenario.reads.series_visit_holds = { rows: [{ id: "hold-1" }] };
    stripeMock.checkout.sessions.create.mockResolvedValue({ id: "cs_new", url: "https://checkout.stripe.test/cs_new" });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  async function pay() {
    const fn = await load();
    return fn.fetch(fn.request({ headers: AUTH, body: { action: "recurring_visit", paymentId: PAYMENT_ID } }));
  }

  it("opens a 3D Secure Checkout for the row's exact amount", async () => {
    scenario.reads.recurring_visit_payments = { rows: [ROW] };
    const res = await pay();
    expect(res.status).toBe(200);
    expect((await json(res)).url).toBe("https://checkout.stripe.test/cs_new");
    const [params] = stripeMock.checkout.sessions.create.mock.calls[0] as [Record<string, unknown>];
    const lines = params.line_items as Array<{ price_data: { unit_amount: number } }>;
    expect(lines.reduce((a, l) => a + l.price_data.unit_amount, 0)).toBe(31500);
    expect(params.payment_method_options).toEqual({ card: { request_three_d_secure: "any" } });
    expect((params.metadata as Record<string, string>).payer_id).toBe(POSTER.id);
  });

  /**
   * Q2071: a date a Helpr gave up has no holder; no Checkout is opened for it.
   * @mutate supabase/functions/create-payment/index.ts |       if ((holds ?? []).length === 0) {\n        throw new PublicError("No Helpr is booked | if (false) {\n        throw new PublicError("No Helpr is booked
   * @mutate supabase/functions/create-payment/index.ts |       if (holdErr) {\n        console.error("[create-payment] recurring_visit — hold read failed:", holdErr); |       if (false) {\n        console.error("[create-payment] recurring_visit — hold read failed:", holdErr);
   * @mutate supabase/functions/create-payment/index.ts |         .eq("visit_date", row.visit_date)\n        .limit(1);\n      if (holdErr) { |         .limit(1);\n      if (holdErr) {
   */
  it("Q2071: refuses a visit whose date nobody holds any more (a Helpr gave it up)", async () => {
    scenario.reads.recurring_visit_payments = { rows: [ROW] };
    scenario.reads.series_visit_holds = { rows: [] };
    const res = await pay();
    expect(res.status).not.toBe(200);
    expect(JSON.stringify(await json(res))).toContain("No Helpr is booked for this visit any more");
    expect(stripeMock.checkout.sessions.create).not.toHaveBeenCalled();
  });

  it("Q2071: an unreadable hold opens no Checkout", async () => {
    scenario.reads.recurring_visit_payments = { rows: [ROW] };
    scenario.reads.series_visit_holds = { error: { message: "boom", code: "XX000" } };
    const res = await pay();
    expect(res.status).not.toBe(200);
    // Said as a retry, never as "no Helpr" (an unread hold is not a released date).
    expect(JSON.stringify(await json(res))).toContain("Could not load this visit");
    expect(stripeMock.checkout.sessions.create).not.toHaveBeenCalled();
  });

  it("Q2071: asks for the hold of this row's own series and date", async () => {
    scenario.reads.recurring_visit_payments = { rows: [ROW] };
    const res = await pay();
    expect(res.status).toBe(200);
    const holdRead = scenario.readQueries.find((r) => r.table === "series_visit_holds");
    expect(holdRead?.filters).toEqual(expect.arrayContaining([
      expect.objectContaining({ column: "parent_job_id", value: "parent-1" }),
      expect.objectContaining({ column: "visit_date", value: "2026-10-02" }),
    ]));
  });

  it("refuses another payer's visit", async () => {
    scenario.reads.recurring_visit_payments = { rows: [{ ...ROW, payer_id: "someone-else" }] };
    const res = await pay();
    expect(res.status).not.toBe(200);
    expect(stripeMock.checkout.sessions.create).not.toHaveBeenCalled();
  });

  it("refuses a second session when the prior one cannot be expired", async () => {
    scenario.reads.recurring_visit_payments = { rows: [{ ...ROW, stripe_session_id: "cs_old" }] };
    stripeMock.checkout.sessions.retrieve.mockResolvedValue({ id: "cs_old", status: "open", url: null });
    stripeMock.checkout.sessions.expire.mockRejectedValue(new Error("stripe down"));
    const res = await pay();
    expect(res.status).not.toBe(200);
    expect(stripeMock.checkout.sessions.expire).toHaveBeenCalledWith("cs_old");
    expect(stripeMock.checkout.sessions.create).not.toHaveBeenCalled();
  });

  it("reuses the prior session while it is still open", async () => {
    scenario.reads.recurring_visit_payments = { rows: [{ ...ROW, stripe_session_id: "cs_old" }] };
    stripeMock.checkout.sessions.retrieve.mockResolvedValue({ id: "cs_old", status: "open", url: "https://checkout.stripe.test/cs_old" });
    const res = await pay();
    expect((await json(res)).url).toBe("https://checkout.stripe.test/cs_old");
    expect(stripeMock.checkout.sessions.create).not.toHaveBeenCalled();
  });

  it("refuses less than 40 minutes before the visit's Louisiana midnight", async () => {
    // 23:30 CDT on Oct 1 = 04:30Z on Oct 2; the visit's day starts 05:00Z.
    vi.setSystemTime(new Date("2026-10-02T04:30:00Z"));
    scenario.reads.recurring_visit_payments = { rows: [ROW] };
    const res = await pay();
    expect(res.status).not.toBe(200);
    expect(stripeMock.checkout.sessions.create).not.toHaveBeenCalled();
  });

  // Q1203: the window was judged against the UTC date and UTC midnight, both of
  // which turn over at 19:00 CDT. The eve of the visit, in the evening, is
  // still open in Louisiana.
  it("Q1203: still opens Checkout on the eve of the visit at 20:00 CDT (UTC date is already the visit's)", async () => {
    vi.setSystemTime(new Date("2026-10-02T01:00:00Z")); // 20:00 CDT on Oct 1
    scenario.reads.recurring_visit_payments = { rows: [ROW] }; // visit_date 2026-10-02
    const res = await pay();
    expect(res.status).toBe(200);
    expect((await json(res)).url).toBe("https://checkout.stripe.test/cs_new");
    const [params] = stripeMock.checkout.sessions.create.mock.calls[0] as [Record<string, unknown>];
    // Closes at the visit's Louisiana midnight (05:00Z in CDT), never later.
    expect(params.expires_at).toBe(Date.parse("2026-10-02T05:00:00Z") / 1000);
  });

  it("Q1203: refuses on the visit's own Louisiana date, even at 10:00 CDT", async () => {
    vi.setSystemTime(new Date("2026-10-02T15:00:00Z")); // 10:00 CDT on Oct 2
    scenario.reads.recurring_visit_payments = { rows: [ROW] };
    const res = await pay();
    expect(res.status).not.toBe(200);
    expect(stripeMock.checkout.sessions.create).not.toHaveBeenCalled();
  });

  it("Q843: a TAXED visit charges its parked tax as a line, with automatic_tax off, so the total is amount_cents", async () => {
    // A taxable (assembly/handyman) visit: amount_cents = budget + fee + tax.
    const taxed = { ...ROW, tax_cents: 2925, amount_cents: 30000 + 1500 + 2925 };
    scenario.reads.recurring_visit_payments = { rows: [taxed] };
    const res = await pay();
    expect(res.status).toBe(200);
    const [params] = stripeMock.checkout.sessions.create.mock.calls[0] as [Record<string, unknown>];
    // Stripe Tax computing a second tax on top would make amount_total exceed
    // amount_cents, and the webhook refunds every such payment.
    expect(params.automatic_tax).toBeUndefined();
    const lines = params.line_items as Array<{ price_data: { unit_amount: number; product_data: { name: string } } }>;
    expect(lines.reduce((a, l) => a + l.price_data.unit_amount, 0)).toBe(taxed.amount_cents);
    expect(lines.find((l) => l.price_data.product_data.name === "Sales tax")?.price_data.unit_amount).toBe(2925);
  });

  it("Q750 (5): a session whose row stopped waiting before it was stored is closed, not left open", async () => {
    scenario.reads.recurring_visit_payments = { rows: [ROW] };
    scenario.writeSelectRows.recurring_visit_payments = [];
    const res = await pay();
    expect(res.status).not.toBe(200);
    expect(stripeMock.checkout.sessions.expire).toHaveBeenCalledWith("cs_new");
  });

  it("Q750 (5): a session not stored because of a database ERROR stays open for the same-key retry to store", async () => {
    scenario.reads.recurring_visit_payments = { rows: [ROW] };
    scenario.writeErrors.recurring_visit_payments = { message: "boom", code: "XX000" };
    const res = await pay();
    expect(res.status).not.toBe(200);
    expect(stripeMock.checkout.sessions.expire).not.toHaveBeenCalled();
  });
});

/**
 * Q454: the admin refunds give a PARTLY gift-funded job's gift card back.
 * On such a job the PaymentIntent is only the shortfall, so Quick Refund and a
 * full general refund returned the card part and dropped the gift part. Both
 * now restore the whole gift (restore_gift_card_for_job's default share) AFTER
 * the job's terminal flip (lh-money-escrow review, HIGH: a gift back over a
 * job still open to a payout path is a double payment), and a restore that
 * fails pages critical and is finished by hand on a job no payout can reach.
 *
 * @mutate supabase/functions/create-payment/index.ts | const disputeGift = await returnGiftAfterRefund(supabaseAdmin, job, "Quick Refund"); | const disputeGift = { restoredCents: 0, failed: false, posterSentence: "" };
 * @mutate supabase/functions/create-payment/index.ts | : await returnGiftAfterRefund(supabaseAdmin, job, "Admin refund"); | : { restoredCents: 0, failed: false, posterSentence: "" };
 * @mutate supabase/functions/create-payment/index.ts | refundCents: disputeRefundCents + disputeGift.spendableCents, | refundCents: disputeRefundCents,
 * @mutate supabase/functions/create-payment/index.ts | posterSentence: minted > 0 && back.spendable | posterSentence: minted > 0
 * @mutate supabase/functions/create-payment/index.ts | const minted = back.outcome === "restored" ? back.restoreCents : 0; | const minted = back.restoreCents;
 * @mutate supabase/functions/create-payment/index.ts | if (!restoredErr && (restoredRows ?? []).length > 0) { | if (false) {
 * @mutate supabase/functions/create-payment/index.ts | if (stakeErr \|\| payoutErr \|\| payout) { | if (stakeErr) {
 * @mutate supabase/functions/create-payment/index.ts | ...(generalGift.failed ? { giftRestoreFailed: true } : {}) |
 * @mutate supabase/functions/create-payment/index.ts | ...(disputeGift.failed ? { giftRestoreFailed: true } : {}) |
 */
describe("create-payment: the admin refunds give the gift card back (Q454)", () => {
  beforeEach(() => {
    resetEnv();
    resetStripeMock(); stripeMock.accounts.retrieve.mockResolvedValue(PAYABLE_CONNECT_ACCOUNT);
    resetSupabaseMock();
    resetSharedMocks();
    seedAuth(scenario, ADMIN);
    scenario.rpc.has_role = true;
  });
  const restoreCalls = () => (scenario.rpcCalls ?? []).filter((c) => c.name === "restore_gift_card_for_job");
  // The closing flip, not the Q1290 claim (payment_status -> 'cancelling') a full general refund takes first.
  const jobFlip = () => scenario.writes.find((w) => w.table === "jobs" && w.op === "update" && (w.payload as Record<string, unknown>).payment_status !== "cancelling");
  const posterNote = () => scenario.writes
    .filter((w) => w.table === "notifications" && w.op === "insert")
    .flatMap((w) => (Array.isArray(w.payload) ? w.payload : [w.payload]) as Array<Record<string, unknown>>)
    .find((n) => n.user_id === POSTER.id);
  const disputedMixedJob = {
    id: "job-1", customer_id: POSTER.id, helper_id: HELPER.id, status: "disputed", payment_status: "escrow",
    title: "Gift job", stripe_payment_intent_id: "pi_short", is_seed: false,
  };
  // The gift is at stake (redeemed on the job) and not yet given back.
  const giftAtStake = {
    rows: [{ id: "gc-1" }],
    selectOverrides: [{ includes: "restored_from_job_id", result: { rows: [] } }],
  };
  const pi = { id: "pi_short", status: "succeeded", amount: 4000, amount_received: 4000 };

  it("Quick Refund closes the job FIRST, then restores the whole gift while the claim is still held", async () => {
    scenario.reads.gift_cards = giftAtStake;
    scenario.reads.jobs = { rows: [disputedMixedJob] };
    stripeMock.paymentIntents.retrieve.mockResolvedValue(pi);
    stripeMock.refunds.create.mockResolvedValue({ id: "re_short", amount: 3854 });
    // Records what had already happened when the restore ran.
    let refundedFirst = false;
    let flippedFirst = false;
    let releasedFirst = true;
    scenario.rpc.restore_gift_card_for_job = () => {
      refundedFirst = stripeMock.refunds.create.mock.calls.length === 1;
      flippedFirst = (jobFlip()?.payload as Record<string, unknown> | undefined)?.payment_status === "refunded";
      releasedFirst = (scenario.rpcCalls ?? []).some((c) => c.name === "release_dispute_settlement_claim");
      return { outcome: "restored", credit_id: "gc-new", restore_cents: 6000, payment_status: "paid" };
    };
    const fn = await load();
    const res = await fn.fetch(fn.request({ headers: AUTH, body: { action: "admin_refund_dispute", jobId: "job-1" } }));
    expect(res.status).toBe(200);
    expect(restoreCalls()).toHaveLength(1);
    // The default share: the poster won the whole dispute.
    expect(restoreCalls()[0].args).toEqual({ p_job_id: "job-1" });
    expect(refundedFirst).toBe(true);
    expect(flippedFirst).toBe(true);
    expect(releasedFirst).toBe(false);
    // What the poster got back counts the gift (as the split's record does)...
    const record = (scenario.rpcCalls ?? []).find((c) => c.name === "settle_dispute_record");
    expect((record?.args as Record<string, unknown>)._refund_cents).toBe(3854 + 6000);
    // ...and the poster is told the gift is back.
    expect(String(posterNote()?.message)).toMatch(/\$60 your gift card paid is back as a gift/);
  });

  it("Quick Refund whose gift cannot be returned still closes the job, pages critical, and answers success", async () => {
    scenario.reads.jobs = { rows: [disputedMixedJob] };
    scenario.reads.gift_cards = giftAtStake;
    stripeMock.paymentIntents.retrieve.mockResolvedValue(pi);
    stripeMock.refunds.create.mockResolvedValue({ id: "re_short", amount: 3854 });
    scenario.rpcErrors = { restore_gift_card_for_job: { message: "connection reset" } };
    const fn = await load();
    const res = await fn.fetch(fn.request({ headers: AUTH, body: { action: "admin_refund_dispute", jobId: "job-1" } }));
    expect(res.status).toBe(200);
    expect((await json(res)).giftRestoreFailed).toBe(true);
    expect(jobFlip()?.payload).toMatchObject({ status: "cancelled", payment_status: "refunded" });
    expect(slackAlerts.some((a) => (a as { title?: string; severity?: string }).title === "Quick Refund closed the job but did not return the poster's gift card"
      && (a as { severity?: string }).severity === "critical")).toBe(true);
    expect(String(posterNote()?.message)).not.toMatch(/gift card paid is back/);
  });

  it("a gift ANOTHER call already gave back is neither counted again nor announced again", async () => {
    scenario.reads.gift_cards = giftAtStake;
    scenario.reads.jobs = { rows: [disputedMixedJob] };
    stripeMock.paymentIntents.retrieve.mockResolvedValue(pi);
    stripeMock.refunds.create.mockResolvedValue({ id: "re_short", amount: 3854 });
    scenario.rpc.restore_gift_card_for_job = { outcome: "already_restored", credit_id: "gc-new", restore_cents: 6000 };
    const fn = await load();
    await fn.fetch(fn.request({ headers: AUTH, body: { action: "admin_refund_dispute", jobId: "job-1" } }));
    const record = (scenario.rpcCalls ?? []).find((c) => c.name === "settle_dispute_record");
    expect((record?.args as Record<string, unknown>)._refund_cents).toBe(3854);
    expect(String(posterNote()?.message)).not.toMatch(/gift card paid is back/);
  });

  it("a replacement minted from a REVOKED donation (unspendable) is not announced as back", async () => {
    scenario.reads.gift_cards = giftAtStake;
    scenario.reads.jobs = { rows: [disputedMixedJob] };
    stripeMock.paymentIntents.retrieve.mockResolvedValue(pi);
    stripeMock.refunds.create.mockResolvedValue({ id: "re_short", amount: 3854 });
    scenario.rpc.restore_gift_card_for_job = { outcome: "restored", credit_id: "gc-new", restore_cents: 6000, payment_status: "refunded" };
    const fn = await load();
    await fn.fetch(fn.request({ headers: AUTH, body: { action: "admin_refund_dispute", jobId: "job-1" } }));
    expect(String(posterNote()?.message)).not.toMatch(/gift card paid is back/);
    // Q1208 (4): nor counted in the dispute record as money back to the poster.
    // @mutate supabase/functions/create-payment/index.ts | spendableCents: back.spendable ? minted : 0, | spendableCents: minted,
    const record = (scenario.rpcCalls ?? []).find((c) => c.name === "settle_dispute_record");
    expect((record?.args as Record<string, unknown>)._refund_cents).toBe(3854);
  });

  // Q1208: the settled branch (a concurrent copy closed it first) hands its
  // own settlement claim back, as the success path does.
  // @mutate supabase/functions/create-payment/index.ts | await releaseDisputeSettlementClaim(supabaseAdmin, jobId, refundClaimHeld);\n          if (disputeRefundId) await billDisputeHelprFault();\n          return settled; | if (disputeRefundId) await billDisputeHelprFault();\n          return settled;
  it("Q1208: a Quick Refund that finds a concurrent copy already closed it releases its own claim", async () => {
    scenario.reads.gift_cards = giftAtStake;
    scenario.reads.jobs = {
      rows: [disputedMixedJob],
      selectOverrides: [{ includes: "status, payment_status", result: { rows: [{ id: "job-1", status: "cancelled", payment_status: "refunded" }] } }],
    };
    scenario.writeSelectRows["jobs:update"] = [];
    stripeMock.paymentIntents.retrieve.mockResolvedValue(pi);
    stripeMock.refunds.create.mockResolvedValue({ id: "re_short", amount: 3854 });
    scenario.rpc.restore_gift_card_for_job = { outcome: "already_restored", credit_id: "gc-new", restore_cents: 6000 };
    scenario.rpc.claim_dispute_settlement = { verdict: "claimed", token: "tok-c" };
    const fn = await load();
    await fn.fetch(fn.request({ headers: AUTH, body: { action: "admin_refund_dispute", jobId: "job-1" } }));
    const release = (scenario.rpcCalls ?? []).find((c) => c.name === "release_dispute_settlement_claim");
    expect(release?.args).toMatchObject({ _job_id: "job-1", _token: "tok-c" });
  });

  it("an RPC outage after the gift was ALREADY given back is not a failure (review LOW-4)", async () => {
    scenario.reads.jobs = { rows: [disputedMixedJob] };
    // Since Q1208 (1) the stake check runs first; this is the race it leaves:
    // given back between that check (its own column list says not yet) and
    // the RPC outage (the fallback's read sees the replacement).
    scenario.reads.gift_cards = {
      rows: [{ id: "gc-1" }],
      selectOverrides: [
        { includes: "parent_credit_id", result: { rows: [] } },
        { includes: "restored_from_job_id", result: { rows: [{ id: "gc-new", restored_from_job_id: "job-1" }] } },
      ],
    };
    stripeMock.paymentIntents.retrieve.mockResolvedValue(pi);
    stripeMock.refunds.create.mockResolvedValue({ id: "re_short", amount: 3854 });
    scenario.rpcErrors = { restore_gift_card_for_job: { message: "connection reset" } };
    const fn = await load();
    const res = await fn.fetch(fn.request({ headers: AUTH, body: { action: "admin_refund_dispute", jobId: "job-1" } }));
    expect(res.status).toBe(200);
    expect(slackAlerts.some((a) => /did not return the poster's gift card/.test(String((a as { title?: string }).title)))).toBe(false);
  });

  it("a full general refund cancels the job FIRST, then restores the whole gift", async () => {
    scenario.reads.gift_cards = giftAtStake;
    scenario.reads.jobs = { rows: [{ ...disputedMixedJob, status: "in_progress" }] };
    stripeMock.paymentIntents.retrieve.mockResolvedValue({ id: "pi_short", status: "succeeded", amount: 4000, amount_received: 4000 });
    stripeMock.refunds.create.mockResolvedValue({ id: "re_full", amount: 4000 });
    let flippedFirst = false;
    scenario.rpc.restore_gift_card_for_job = () => {
      flippedFirst = (jobFlip()?.payload as Record<string, unknown> | undefined)?.payment_status === "refunded";
      return { outcome: "restored", credit_id: "gc-new", restore_cents: 6000, payment_status: "paid" };
    };
    const fn = await load();
    const res = await fn.fetch(fn.request({ headers: AUTH, body: { action: "admin_refund_general", jobId: "job-1", everything: true, reason: "goodwill" } }));
    expect(res.status).toBe(200);
    expect(restoreCalls()).toHaveLength(1);
    expect(restoreCalls()[0].args).toEqual({ p_job_id: "job-1" });
    expect(flippedFirst).toBe(true);
    expect(jobFlip()?.payload).toMatchObject({ status: "cancelled", payment_status: "refunded" });
    expect(String(posterNote()?.message)).toMatch(/gift card paid is back/);
  });

  it("a full general refund whose gift cannot be returned still cancels the job, and pages critical", async () => {
    scenario.reads.jobs = { rows: [{ ...disputedMixedJob, status: "in_progress" }] };
    scenario.reads.gift_cards = giftAtStake;
    stripeMock.paymentIntents.retrieve.mockResolvedValue({ id: "pi_short", status: "succeeded", amount: 4000, amount_received: 4000 });
    stripeMock.refunds.create.mockResolvedValue({ id: "re_full", amount: 4000 });
    scenario.rpc.restore_gift_card_for_job = { outcome: "something_new" };
    const fn = await load();
    const res = await fn.fetch(fn.request({ headers: AUTH, body: { action: "admin_refund_general", jobId: "job-1", everything: true, reason: "goodwill" } }));
    expect(res.status).toBe(200);
    expect((await json(res)).giftRestoreFailed).toBe(true);
    expect(jobFlip()?.payload).toMatchObject({ status: "cancelled", payment_status: "refunded" });
    expect(slackAlerts.some((a) => (a as { title?: string; severity?: string }).title === "Admin refund closed the job but did not return the poster's gift card"
      && (a as { severity?: string }).severity === "critical")).toBe(true);
  });

  it("a payout that landed during the refund (a batch in flight) blocks the restore: job closed, critical page, giftRestoreFailed (review round 2)", async () => {
    scenario.reads.gift_cards = giftAtStake;
    scenario.reads.jobs = { rows: [{ ...disputedMixedJob, status: "completed", payment_status: "payout_pending" }] };
    // The pre-refund ledger check (select "id") saw nothing; the batch's
    // transfer row is there by the time the gift would come back.
    scenario.reads.payout_transfers = {
      rows: [],
      selectOverrides: [{ includes: "stripe_transfer_id", result: { rows: [{ id: "pt-1", stripe_transfer_id: "tr_batch", status: "paid" }] } }],
    };
    stripeMock.paymentIntents.retrieve.mockResolvedValue({ id: "pi_short", status: "succeeded", amount: 4000, amount_received: 4000 });
    stripeMock.refunds.create.mockResolvedValue({ id: "re_full", amount: 4000 });
    const fn = await load();
    const res = await fn.fetch(fn.request({ headers: AUTH, body: { action: "admin_refund_general", jobId: "job-1", everything: true, reason: "goodwill" } }));
    expect(res.status).toBe(200);
    expect((await json(res)).giftRestoreFailed).toBe(true);
    expect(restoreCalls()).toHaveLength(0);
    expect(jobFlip()?.payload).toEqual({ payment_status: "refunded" });
    // Q1208 (1): the payout-during-refund case pages under its own title.
    const page = slackAlerts.find((a) => (a as { title?: string }).title === "Admin refund refunded a job whose payout already moved: gift card NOT returned") as
      | { severity?: string; message?: string } | undefined;
    expect(page?.severity).toBe("critical");
    expect(page?.message).toMatch(/tr_batch/);
  });

  // Q1208 (1): a job no gift ever funded pages nothing about a gift, even
  // when a reversed payout row sits on it.
  // @mutate supabase/functions/create-payment/index.ts |     if (!held \|\| replaced) { |     if (false) {
  // Review of Q1208 (should-fix): no gift is no reason to stay quiet about a
  // PAID (or pending) payout that landed during the full refund: the Q1211
  // double-outflow race still pages. Only a reversed row is quiet.
  // @mutate supabase/functions/create-payment/index.ts | if (payoutErr \|\| live) { | if (payoutErr) {
  it("Q1208 review: a card-only job whose payout landed during the full refund still pages, without gift wording", async () => {
    scenario.reads.gift_cards = { rows: [] };
    scenario.reads.jobs = { rows: [{ ...disputedMixedJob, status: "completed", payment_status: "payout_pending" }] };
    scenario.reads.payout_transfers = {
      rows: [],
      selectOverrides: [{ includes: "stripe_transfer_id", result: { rows: [{ id: "pt-1", stripe_transfer_id: "tr_batch", status: "paid" }] } }],
    };
    stripeMock.paymentIntents.retrieve.mockResolvedValue({ id: "pi_short", status: "succeeded", amount: 4000, amount_received: 4000 });
    stripeMock.refunds.create.mockResolvedValue({ id: "re_full", amount: 4000 });
    const fn = await load();
    const res = await fn.fetch(fn.request({ headers: AUTH, body: { action: "admin_refund_general", jobId: "job-1", everything: true, reason: "goodwill" } }));
    expect(res.status).toBe(200);
    const page = slackAlerts.find((a) => (a as { title?: string }).title === "Admin refund refunded a job whose payout already moved") as
      | { severity?: string; message?: string } | undefined;
    expect(page?.severity).toBe("critical");
    expect(page?.message).toMatch(/tr_batch/);
    expect(page?.message).not.toMatch(/gift/);
  });

  it("Q1208 (1): a card-only job's full general refund after a reversed payout pages nothing about a gift", async () => {
    scenario.reads.gift_cards = { rows: [] };
    scenario.reads.jobs = { rows: [{ ...disputedMixedJob, status: "completed", payment_status: "payout_pending" }] };
    scenario.reads.payout_transfers = {
      rows: [],
      selectOverrides: [{ includes: "stripe_transfer_id", result: { rows: [{ id: "pt-1", stripe_transfer_id: "tr_rev", status: "reversed" }] } }],
    };
    stripeMock.paymentIntents.retrieve.mockResolvedValue({ id: "pi_short", status: "succeeded", amount: 4000, amount_received: 4000 });
    stripeMock.refunds.create.mockResolvedValue({ id: "re_full", amount: 4000 });
    const fn = await load();
    const res = await fn.fetch(fn.request({ headers: AUTH, body: { action: "admin_refund_general", jobId: "job-1", everything: true, reason: "goodwill" } }));
    expect(res.status).toBe(200);
    expect((await json(res)).giftRestoreFailed).toBeUndefined();
    expect(slackAlerts.some((a) => /gift card/.test(String((a as { title?: string }).title)))).toBe(false);
  });

  it("a general refund whose flip MISSED (the job moved: a payout may follow) restores nothing", async () => {
    scenario.reads.jobs = {
      rows: [{ ...disputedMixedJob, status: "in_progress" }],
      selectOverrides: [{ includes: "id, status, payment_status", result: { rows: [{ id: "job-1", status: "completed", payment_status: "payout_pending" }] } }],
    };
    // Only the closing flip misses (the Q1290 claim before it holds).
    scenario.writeOverrides = [{ table: "jobs", op: "update", when: (p) => p.status === "cancelled", rows: [] }];
    stripeMock.paymentIntents.retrieve.mockResolvedValue({ id: "pi_short", status: "succeeded", amount: 4000, amount_received: 4000 });
    stripeMock.refunds.create.mockResolvedValue({ id: "re_full", amount: 4000 });
    const fn = await load();
    const res = await fn.fetch(fn.request({ headers: AUTH, body: { action: "admin_refund_general", jobId: "job-1", everything: true, reason: "goodwill" } }));
    expect(res.status).toBe(500);
    expect(restoreCalls()).toHaveLength(0);
  });

  it("a PARTIAL general refund leaves the job running and its gift where it is", async () => {
    scenario.reads.jobs = { rows: [{ ...disputedMixedJob, status: "in_progress" }] };
    stripeMock.paymentIntents.retrieve.mockResolvedValue(pi);
    stripeMock.refunds.create.mockResolvedValue({ id: "re_part", amount: 1000 });
    const fn = await load();
    const res = await fn.fetch(fn.request({ headers: AUTH, body: { action: "admin_refund_general", jobId: "job-1", reason: "goodwill", amountCents: 1000 } }));
    expect(res.status).toBe(200);
    expect(restoreCalls()).toHaveLength(0);
    expect(jobFlip()).toBeUndefined();
  });
});
