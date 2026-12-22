/**
 * Unit tests for the `release-payout` Supabase edge function.
 *
 * `release-payout` is the function that actually moves money OUT of the
 * platform balance to a helper's Stripe Connect account. It is the most
 * sensitive money path: a bug here either fails to pay helpers or
 * double-pays them.
 *
 * Coverage focus (all previously untested):
 *   - Auth: CRON_SECRET / service-role key accepted; admin JWT accepted;
 *     everything else rejected 401.
 *   - Job eligibility gates: status must be 'completed', payment_status
 *     must be 'payout_pending', helper_id required.
 *   - Dispute defense-in-depth: any dispute marker blocks payout.
 *   - Duplicate-transfer guard: an existing pending/paid ledger row blocks.
 *   - Connect-account active check.
 *   - Payout math + the one-time $2 onboarding-fee deduction.
 *   - Ledger row written + job flipped to 'released'.
 *
 * Runs the REAL function source via the edge harness.
 */
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { testModeUnderLiveKey, captureTestModeSkips } from "../helpers/testModeUnderLiveKey";
import { loadEdgeFunction, type EdgeHarness } from "./harness";
import { payoutWithheldMetadata } from "../../../supabase/functions/_shared/money";
import { setEnv, resetEnv } from "./mocks/deno-runtime";
import { stripeMock, resetStripeMock } from "./mocks/stripe";
import {
  scenario,
  resetSupabaseMock,
  type SupabaseScenario,
} from "./mocks/supabase";
import { resetSharedMocks, slackAlerts } from "./mocks/shared";

const CRON_SECRET = "cron-secret-xyz";

async function load(): Promise<EdgeHarness> {
  setEnv({
    SUPABASE_URL: "https://x.supabase.co",
    SUPABASE_ANON_KEY: "anon-key",
    SUPABASE_SERVICE_ROLE_KEY: "service-key",
    STRIPE_SECRET_KEY: "sk_test_abc",
    CRON_SECRET,
  });
  return loadEdgeFunction("release-payout");
}

async function json(res: Response): Promise<Record<string, unknown>> {
  return JSON.parse(await res.text());
}

/**
 * The poster-side charge for a seeded job, in cents — what Stripe captured
 * into escrow. Budget + urgent fee + the 12% customer fee.
 *
 * Deliberately the POSTER total, not the helper payout: the cap asserts
 * payout <= captured, and capturing exactly the payout would satisfy that for
 * the wrong reason and stop catching a post-checkout budget raise.
 */
function capturedCentsFor(job: Record<string, unknown>): number {
  const budget = Number(job.budget ?? 0);
  const urgent = Number(job.urgent_fee ?? 0);
  return Math.round((budget + urgent) * 100 * 1.12);
}

/**
 * Seed a fully-payable job: completed, payout_pending, helper with an
 * active Connect account, no dispute, no existing transfer.
 */
function seedPayableJob(s: SupabaseScenario, overrides: Record<string, unknown> = {}) {
  const job = {
    id: "job-1",
    title: "Mow the lawn",
    status: "completed",
    payment_status: "payout_pending",
    helper_id: "helper-1",
    customer_id: "poster-1",
    budget: 100,
    urgent_fee: 0,
    dispute_status: null,
    disputed_at: null,
    is_group_job: false,
    helpers_needed: null,
    stripe_payment_intent_id: "pi_1",
    stripe_session_id: null,
    ...overrides,
  };
  s.reads.jobs = { rows: [job] };
  // Not a gift-card-funded job by default, and the escrow charge captured.
  //
  // The amount matters as much as the status. This mock carried only a status
  // until the payout cap started reading the figure — a succeeded
  // PaymentIntent with no amount is not a thing Stripe returns, and modelling
  // one meant every payout here was asserted against $0 of escrow.
  s.reads.gift_cards = { rows: [] };
  // A gift-funded job has no Stripe charge, so its escrow is valued through the
  // same dry-run RPC the other payout paths use. Seeded by default rather than
  // per-test: a test flips a job to gift-card-funded by seeding `gift_cards`,
  // and without this the valuation would fail and the payout 503 for a reason
  // that has nothing to do with what the test is asserting. A test that WANTS
  // the valuation to fail sets `scenario.rpcErrors`, which wins over this.
  s.rpc.restore_gift_card_for_job = {
    outcome: "would_restore",
    applied_cents: capturedCentsFor(job),
  };
  stripeMock.paymentIntents.retrieve.mockResolvedValue({
    id: "pi_1",
    status: "succeeded",
    amount: capturedCentsFor(job),
    amount_received: capturedCentsFor(job),
  });
  s.reads.profiles = {
    rows: [
      {
        stripe_account_id: "acct_helper",
        full_name: "Helpful Helper",
        onboarding_fee_paid: true,
      },
    ],
  };
  s.reads.platform_settings = {
    rows: [{ helper_fee_percent: 10, onboarding_fee_cents: 200 }],
  };
  s.reads.payout_transfers = { rows: [] };
  stripeMock.accounts.retrieve.mockResolvedValue({
    id: "acct_helper",
    payouts_enabled: true,
    charges_enabled: true,
    capabilities: { transfers: "active" },
  });
  stripeMock.transfers.create.mockResolvedValue({
    id: "tr_1",
    transfer_group: "job_job-1",
  });
}

describe("release-payout edge function", () => {
  beforeEach(() => {
    resetEnv();
    resetStripeMock();
    resetSupabaseMock();
    resetSharedMocks();
  });

  // Q1251: a sandbox Connect account under the live key is an answer, not an
  // outage. It was a 502 "retry" that no retry could ever clear.
  describe("an unusable Connect account (Q1251)", () => {
    it("answers 409 with what to do, moves nothing; a real outage stays 502", async () => {
      seedPayableJob(scenario);
      stripeMock.accounts.retrieve.mockRejectedValue(Object.assign(new Error("The account acct_helper was a test account created with a testmode key, and therefore can only be used with testmode keys."), { type: "StripeInvalidRequestError", statusCode: 400 }));
      const fn = await load();
      const res = await fn.fetch(fn.request({ headers: { Authorization: `Bearer ${CRON_SECRET}` }, body: { job_id: "job-1" } }));
      expect(res.status).toBe(409);
      expect((await json(res)).code).toBe("connect_account_unusable");
      expect(stripeMock.transfers.create).not.toHaveBeenCalled();

      resetStripeMock(); resetSupabaseMock(); resetSharedMocks();
      seedPayableJob(scenario);
      stripeMock.accounts.retrieve.mockRejectedValue(Object.assign(new Error("connection reset"), { type: "StripeConnectionError" }));
      const fn2 = await load();
      const res2 = await fn2.fetch(fn2.request({ headers: { Authorization: `Bearer ${CRON_SECRET}` }, body: { job_id: "job-1" } }));
      expect(res2.status).toBe(502);
    });
  });

  describe("authorization", () => {
    it("OPTIONS preflight returns 200", async () => {
      const fn = await load();
      const res = await fn.fetch(fn.request({ method: "OPTIONS" }));
      expect(res.status).toBe(200);
    });

    it("accepts the CRON_SECRET bearer token", async () => {
      seedPayableJob(scenario);
      const fn = await load();
      const res = await fn.fetch(
        fn.request({
          headers: { Authorization: `Bearer ${CRON_SECRET}` },
          body: { job_id: "job-1" },
        }),
      );
      expect(res.status).toBe(200);
      expect((await json(res)).success).toBe(true);
    });

    it("rejects an unknown bearer token with 401", async () => {
      // A non-cron token forces the admin-JWT path; getUser returns no user.
      scenario.authUser = null;
      const fn = await load();
      const res = await fn.fetch(
        fn.request({
          headers: { Authorization: "Bearer not-a-real-token" },
          body: { job_id: "job-1" },
        }),
      );
      expect(res.status).toBe(401);
    });

    it("rejects a valid JWT that lacks the admin role with 401", async () => {
      scenario.authUser = { id: "user-1", email: "u@test.com" };
      scenario.rpc.has_role = false;
      const fn = await load();
      const res = await fn.fetch(
        fn.request({
          headers: { Authorization: "Bearer user-jwt" },
          body: { job_id: "job-1" },
        }),
      );
      expect(res.status).toBe(401);
      expect((await json(res)).error).toMatch(/admin role required/i);
    });

    it("accepts an admin JWT", async () => {
      scenario.authUser = { id: "admin-1", email: "admin@test.com" };
      scenario.rpc.has_role = true;
      seedPayableJob(scenario);
      const fn = await load();
      const res = await fn.fetch(
        fn.request({
          headers: { Authorization: "Bearer admin-jwt" },
          body: { job_id: "job-1" },
        }),
      );
      expect(res.status).toBe(200);
      expect((await json(res)).initiated_by).toBe("admin");
    });
  });

  describe("request validation", () => {
    it("returns 400 on an invalid JSON body", async () => {
      const fn = await load();
      const res = await fn.fetch(
        fn.request({
          headers: { Authorization: `Bearer ${CRON_SECRET}` },
          rawBody: "{not json",
        }),
      );
      expect(res.status).toBe(400);
    });

    it("returns 400 when job_id is missing", async () => {
      const fn = await load();
      const res = await fn.fetch(
        fn.request({
          headers: { Authorization: `Bearer ${CRON_SECRET}` },
          body: {},
        }),
      );
      expect(res.status).toBe(400);
      expect((await json(res)).error).toMatch(/job_id required/i);
    });
  });

  describe("job eligibility gates", () => {
    it("returns 404 when the job does not exist", async () => {
      scenario.reads.jobs = { rows: [] };
      const fn = await load();
      const res = await fn.fetch(
        fn.request({
          headers: { Authorization: `Bearer ${CRON_SECRET}` },
          body: { job_id: "ghost" },
        }),
      );
      expect(res.status).toBe(404);
    });

    it("returns 409 when the job is not completed", async () => {
      seedPayableJob(scenario, { status: "in_progress" });
      const fn = await load();
      const res = await fn.fetch(
        fn.request({
          headers: { Authorization: `Bearer ${CRON_SECRET}` },
          body: { job_id: "job-1" },
        }),
      );
      expect(res.status).toBe(409);
      expect((await json(res)).error).toMatch(/expected completed/i);
    });

    it("returns 409 when payment_status is not payout_pending", async () => {
      seedPayableJob(scenario, { payment_status: "released" });
      const fn = await load();
      const res = await fn.fetch(
        fn.request({
          headers: { Authorization: `Bearer ${CRON_SECRET}` },
          body: { job_id: "job-1" },
        }),
      );
      expect(res.status).toBe(409);
      expect((await json(res)).error).toMatch(/expected payout_pending/i);
    });

    it("returns 409 when the job has no helper", async () => {
      seedPayableJob(scenario, { helper_id: null });
      const fn = await load();
      const res = await fn.fetch(
        fn.request({
          headers: { Authorization: `Bearer ${CRON_SECRET}` },
          body: { job_id: "job-1" },
        }),
      );
      expect(res.status).toBe(409);
      expect((await json(res)).error).toMatch(/no helper_id/i);
    });
  });

  describe("dispute defense-in-depth", () => {
    it("blocks payout on an active dispute marker", async () => {
      seedPayableJob(scenario, {
        disputed_at: new Date().toISOString(),
        dispute_status: "open",
      });
      const fn = await load();
      const res = await fn.fetch(
        fn.request({
          headers: { Authorization: `Bearer ${CRON_SECRET}` },
          body: { job_id: "job-1" },
        }),
      );
      expect(res.status).toBe(409);
      expect((await json(res)).error).toMatch(/active dispute marker/i);
    });

    it("allows payout when a dispute was resolved in the helper's favor", async () => {
      seedPayableJob(scenario, {
        disputed_at: new Date().toISOString(),
        dispute_status: "resolved",
      });
      const fn = await load();
      const res = await fn.fetch(
        fn.request({
          headers: { Authorization: `Bearer ${CRON_SECRET}` },
          body: { job_id: "job-1" },
        }),
      );
      expect(res.status).toBe(200);
      expect((await json(res)).success).toBe(true);
    });
  });

  describe("duplicate-transfer guard", () => {
    // TC-008. This block used to assert a flat 409 on an existing transfer,
    // and that 409 was how a real payout got stranded: transfer
    // tr_3UDDZQKp2H4b7tEC13IlnQEy ($22.00) went out, the follow-up jobs flip
    // died on a transient `57014 statement timeout`, and every retry after
    // that — the admin Release-payout button, auto-release-payment Phase 2 —
    // hit this branch and returned 409 without ever completing the flip. The
    // job read 'payout_pending' with the helper already paid, and no code path
    // could heal it. Refusing the second TRANSFER is right; refusing to finish
    // the job is what left the split state permanent.
    it("does not re-transfer when a paid transfer exists — it completes the missing status flip and returns 200", async () => {
      seedPayableJob(scenario);
      scenario.reads.payout_transfers = {
        rows: [{ id: "led-1", stripe_transfer_id: "tr_old", status: "paid" }],
      };
      const fn = await load();
      const res = await fn.fetch(
        fn.request({
          headers: { Authorization: `Bearer ${CRON_SECRET}` },
          body: { job_id: "job-1" },
        }),
      );
      const out = await json(res);
      expect(res.status).toBe(200);
      expect(out.already_paid).toBe(true);
      expect(out.stripe_transfer_id).toBe("tr_old");
      // The load-bearing pair: no second transfer, AND the job is finished.
      expect(stripeMock.transfers.create).not.toHaveBeenCalled();
      const jobWrite = scenario.writes.find((w) => w.table === "jobs" && w.op === "update");
      expect((jobWrite?.payload as Record<string, unknown>).payment_status).toBe("released");
    });

    // lh-money-escrow review N3 (2026-09-14): a 'reversed' row is money that
    // moved and was clawed back. Healing the job to released off it erased the
    // clawback silently, before any other guard could page.
    it("refuses (409) and pages when a transfer on the job was reversed — no heal, no transfer", async () => {
      seedPayableJob(scenario);
      scenario.reads.payout_transfers = {
        rows: [{ id: "led-1", stripe_transfer_id: "tr_rev", status: "reversed" }],
      };
      const fn = await load();
      const res = await fn.fetch(
        fn.request({
          headers: { Authorization: `Bearer ${CRON_SECRET}` },
          body: { job_id: "job-1" },
        }),
      );
      expect(res.status).toBe(409);
      expect(stripeMock.transfers.create).not.toHaveBeenCalled();
      expect(scenario.writes.some((w) => w.table === "jobs" && w.op === "update")).toBe(false);
      expect(
        (slackAlerts as Array<{ severity?: string; title: string }>).some(
          (a) => a.severity === "critical" && /revers/i.test(a.title),
        ),
      ).toBe(true);
    });

    it("still returns 409 when another run is mid-transfer (claim held, no transfer id yet)", async () => {
      seedPayableJob(scenario);
      // A `pending` claim with NO transfer id, created seconds ago: nothing is
      // known to have moved, so healing would be a guess. Stand down.
      scenario.reads.payout_transfers = {
        rows: [
          {
            id: "led-1",
            stripe_transfer_id: null,
            status: "pending",
            created_at: new Date().toISOString(),
          },
        ],
      };
      const fn = await load();
      const res = await fn.fetch(
        fn.request({
          headers: { Authorization: `Bearer ${CRON_SECRET}` },
          body: { job_id: "job-1" },
        }),
      );
      expect(res.status).toBe(409);
      expect(stripeMock.transfers.create).not.toHaveBeenCalled();
      expect(scenario.writes.some((w) => w.table === "jobs" && w.op === "update")).toBe(false);
    });
  });

  describe("the post-transfer flip is retried on a transient DB fault", () => {
    it("retries a 57014 statement timeout rather than stranding the payout", async () => {
      seedPayableJob(scenario);
      scenario.writeErrors.jobs = {
        message: "canceling statement due to statement timeout",
        code: "57014",
      };
      const fn = await load();
      const res = await fn.fetch(
        fn.request({
          headers: { Authorization: `Bearer ${CRON_SECRET}` },
          body: { job_id: "job-1" },
        }),
      );
      // The mock fails every attempt, so this still ends in the loud 500 —
      // what is asserted here is that it TRIED again instead of giving up on
      // the first timeout, which is the whole of TC-008's root cause.
      expect(res.status).toBe(500);
      expect((await json(res)).zero_row_match).toBe(false);
      const jobWrites = scenario.writes.filter((w) => w.table === "jobs" && w.op === "update");
      expect(jobWrites.length).toBe(4);
    }, 20000);

    it("does NOT retry a zero-row match — a refunded or charged-back job must alarm at once", async () => {
      seedPayableJob(scenario);
      scenario.writeSelectRows["jobs:update"] = [];
      const fn = await load();
      const res = await fn.fetch(
        fn.request({
          headers: { Authorization: `Bearer ${CRON_SECRET}` },
          body: { job_id: "job-1" },
        }),
      );
      expect(res.status).toBe(500);
      expect((await json(res)).zero_row_match).toBe(true);
      const jobWrites = scenario.writes.filter((w) => w.table === "jobs" && w.op === "update");
      expect(jobWrites.length).toBe(1);
    });

    it("does NOT retry a non-transient error", async () => {
      seedPayableJob(scenario);
      scenario.writeErrors.jobs = {
        message: "new row violates check constraint",
        code: "23514",
      };
      const fn = await load();
      const res = await fn.fetch(
        fn.request({
          headers: { Authorization: `Bearer ${CRON_SECRET}` },
          body: { job_id: "job-1" },
        }),
      );
      expect(res.status).toBe(500);
      const jobWrites = scenario.writes.filter((w) => w.table === "jobs" && w.op === "update");
      expect(jobWrites.length).toBe(1);
    });
  });

  describe("Connect account check", () => {
    it("returns 409 when the helper has no Connect account", async () => {
      seedPayableJob(scenario);
      scenario.reads.profiles = {
        rows: [{ stripe_account_id: null, onboarding_fee_paid: true }],
      };
      const fn = await load();
      const res = await fn.fetch(
        fn.request({
          headers: { Authorization: `Bearer ${CRON_SECRET}` },
          body: { job_id: "job-1" },
        }),
      );
      expect(res.status).toBe(409);
      expect((await json(res)).error).toMatch(/connect onboarding/i);
    });

    it("returns 409 when the Connect account is not fully active", async () => {
      seedPayableJob(scenario);
      stripeMock.accounts.retrieve.mockResolvedValue({
        id: "acct_helper",
        payouts_enabled: false,
        charges_enabled: true,
      });
      const fn = await load();
      const res = await fn.fetch(
        fn.request({
          headers: { Authorization: `Bearer ${CRON_SECRET}` },
          body: { job_id: "job-1" },
        }),
      );
      expect(res.status).toBe(409);
      expect((await json(res)).error).toMatch(/not fully active/i);
    });

    // Lead 2026-10-23: Stripe rejected the platform and every connected account.
    // @mutate supabase/functions/release-payout/index.ts |     if (isRejectedAccountError(e)) { |     if (false) {
    // @mutate supabase/functions/release-payout/index.ts |   if (!account.payouts_enabled \|\| !account.charges_enabled \|\| account.capabilities?.transfers !== "active" \|\| isRejectedAccount(account)) { |   if (!account.payouts_enabled \|\| !account.charges_enabled \|\| account.capabilities?.transfers !== "active") {
    // @mutate supabase/functions/release-payout/index.ts |     const shut = await closeCachedConnectGate(supabaseAdmin, job.helper_id as string, helper.stripe_account_id as string); |     const shut = { error: null };
    const closingWrites = () => scenario.writes.filter((w) => w.table === "profiles" && w.op === "update" &&
      (w.payload as Record<string, unknown>).stripe_payouts_enabled === false);
    it("a read Stripe refuses with \"has been rejected\": 409, nothing moved, cached gate closed, ops told", async () => {
      seedPayableJob(scenario);
      stripeMock.accounts.retrieve.mockRejectedValue(Object.assign(
        new Error("An account link cannot be created for this account because the account has been rejected."),
        { type: "StripeInvalidRequestError", statusCode: 400 },
      ));
      const fn = await load();
      const res = await fn.fetch(fn.request({ headers: { Authorization: `Bearer ${CRON_SECRET}` }, body: { job_id: "job-1" } }));
      expect(res.status).toBe(409);
      expect((await json(res)).code).toBe("connect_account_rejected");
      expect(stripeMock.transfers.create).not.toHaveBeenCalled();
      expect(closingWrites()).toHaveLength(1);
      expect((slackAlerts as Array<{ oncePerDayKey?: string }>).some((a) => a.oncePerDayKey === "payout-held-not-payable-helper-1")).toBe(true);
    });

    // @mutate supabase/functions/release-payout/index.ts |     if (isPlatformRejectedError(e)) { |     if (false) {
    it("Stripe refusing OUR platform: 409 stripe_platform_rejected, nothing moved, the cache left alone, one platform alert", async () => {
      seedPayableJob(scenario);
      stripeMock.accounts.retrieve.mockRejectedValue(Object.assign(
        new Error("You cannot create new accounts because your account has been rejected."),
        { type: "StripeInvalidRequestError", statusCode: 400 },
      ));
      const fn = await load();
      const res = await fn.fetch(fn.request({ headers: { Authorization: `Bearer ${CRON_SECRET}` }, body: { job_id: "job-1" } }));
      expect(res.status).toBe(409);
      expect((await json(res)).code).toBe("stripe_platform_rejected");
      expect(stripeMock.transfers.create).not.toHaveBeenCalled();
      expect(closingWrites()).toHaveLength(0);
      expect((slackAlerts as Array<{ oncePerDayKey?: string }>).map((a) => a.oncePerDayKey)).toContain("payout-held-platform-rejected");
    });

    // lh-silent-failure review of the live gate (M2): the same three facts the
    // shared gate requires, so transfers inactive is refused before any money moves.
    // @mutate supabase/functions/release-payout/index.ts | account.capabilities?.transfers !== "active" \|\| isRejectedAccount(account)) { | isRejectedAccount(account)) {
    it("payouts and charges enabled but the transfers capability inactive: 409 not payable, nothing moved", async () => {
      seedPayableJob(scenario);
      stripeMock.accounts.retrieve.mockResolvedValue({
        id: "acct_helper",
        payouts_enabled: true,
        charges_enabled: true,
        capabilities: { transfers: "inactive" },
      });
      const fn = await load();
      const res = await fn.fetch(fn.request({ headers: { Authorization: `Bearer ${CRON_SECRET}` }, body: { job_id: "job-1" } }));
      expect(res.status).toBe(409);
      expect((await json(res)).code).toBe("connect_account_not_payable");
      expect(stripeMock.transfers.create).not.toHaveBeenCalled();
    });

    it("an account whose flags read enabled but Stripe rejected it: 409, nothing moved, cached gate closed", async () => {
      seedPayableJob(scenario);
      stripeMock.accounts.retrieve.mockResolvedValue({
        id: "acct_helper",
        payouts_enabled: true,
        charges_enabled: true,
        capabilities: { transfers: "active" },
        requirements: { disabled_reason: "rejected.other" },
      });
      const fn = await load();
      const res = await fn.fetch(fn.request({ headers: { Authorization: `Bearer ${CRON_SECRET}` }, body: { job_id: "job-1" } }));
      expect(res.status).toBe(409);
      expect(stripeMock.transfers.create).not.toHaveBeenCalled();
      expect(closingWrites()).toHaveLength(1);
    });
  });

  describe("payout math + transfer", () => {
    it("transfers budget minus the platform fee, writes a ledger row, flips job to released", async () => {
      seedPayableJob(scenario, { budget: 100, urgent_fee: 0 });
      const fn = await load();
      const res = await fn.fetch(
        fn.request({
          headers: { Authorization: `Bearer ${CRON_SECRET}` },
          body: { job_id: "job-1" },
        }),
      );
      const out = await json(res);
      expect(res.status).toBe(200);
      // Untiered helper resolves to the free tier → 12% fee.
      // $100 budget - 12% fee = $88 → 8800 cents
      expect(out.amount_cents).toBe(8800);
      expect(out.platform_fee_cents).toBe(1200);

      const transferArgs = stripeMock.transfers.create.mock.calls[0][0];
      expect(transferArgs.amount).toBe(8800);
      expect(transferArgs.destination).toBe("acct_helper");

      // The ledger row is INSERTed as `pending` BEFORE Stripe is called, then
      // settled to `paid` by a follow-up update. That inversion is the claim
      // protocol (20260831190418): the row is what arbitrates between two
      // concurrent payout paths — a partial unique index on
      // (job_id, helper_id) means the loser gets 23505 and never reaches
      // transfers.create. Writing it afterwards, as this test used to assert,
      // is exactly the ordering that allowed a double transfer.
      const ledger = scenario.writes.find(
        (w) => w.table === "payout_transfers" && w.op === "insert",
      );
      expect((ledger?.payload as Record<string, unknown>).status).toBe("pending");
      expect((ledger?.payload as Record<string, unknown>).amount_cents).toBe(8800);

      // …and it must be settled once the transfer returns, or the claim
      // strands and blocks every future payout on this job.
      const settle = scenario.writes.find(
        (w) => w.table === "payout_transfers" && w.op === "update",
      );
      expect((settle?.payload as Record<string, unknown>).status).toBe("paid");

      const jobWrite = scenario.writes.find(
        (w) => w.table === "jobs" && w.op === "update",
      );
      expect((jobWrite?.payload as Record<string, unknown>).payment_status).toBe(
        "released",
      );
    });

    it("includes the whole urgent_fee in the gross payout (Q362)", async () => {
      seedPayableJob(scenario, { budget: 100, urgent_fee: 20 });
      const fn = await load();
      const res = await fn.fetch(
        fn.request({
          headers: { Authorization: `Bearer ${CRON_SECRET}` },
          body: { job_id: "job-1" },
        }),
      );
      // Untiered helper → free tier → 12%.
      // Q362: the Helpr gets the WHOLE $20 urgent bonus (the poster paid its
      // card fee on top). net = (100 − 12% of 100) + 20 = $108 (Q236: whole dollars).
      expect((await json(res)).amount_cents).toBe(10800);
    });

    it("deducts the one-time $2 onboarding fee from a helper who has not paid it", async () => {
      seedPayableJob(scenario, { budget: 100 });
      scenario.reads.profiles = {
        rows: [
          {
            stripe_account_id: "acct_helper",
            full_name: "New Helper",
            onboarding_fee_paid: false,
          },
        ],
      };
      // The atomic claim UPDATE returns 1 row → this payout owns the deduction.
      scenario.writeSelectRows.profiles = [{ user_id: "helper-1" }];
      const fn = await load();
      const res = await fn.fetch(
        fn.request({
          headers: { Authorization: `Bearer ${CRON_SECRET}` },
          body: { job_id: "job-1" },
        }),
      );
      // Untiered helper → free tier → 12%.
      // $88 net - $2 onboarding fee = $86 → 8600 cents
      expect((await json(res)).amount_cents).toBe(8600);
    });

    it("takes a non-whole-dollar onboarding fee BEFORE the one whole-dollar floor, not between two (Q236)", async () => {
      // A non-whole unrounded payout, or the two orders give the same answer
      // and this test proves nothing: $100 at the free tier's 12% + $19.50
      // urgent = $107.50.
      seedPayableJob(scenario, { budget: 100, urgent_fee: 19.5 });
      scenario.reads.platform_settings = {
        rows: [{ helper_fee_percent: 10, onboarding_fee_cents: 230 }],
      };
      scenario.reads.profiles = {
        rows: [
          {
            stripe_account_id: "acct_helper",
            full_name: "New Helper",
            onboarding_fee_paid: false,
          },
        ],
      };
      scenario.writeSelectRows.profiles = [{ user_id: "helper-1" }];
      const fn = await load();
      const res = await fn.fetch(
        fn.request({
          headers: { Authorization: `Bearer ${CRON_SECRET}` },
          body: { job_id: "job-1" },
        }),
      );
      // $107.50 owed − $2.30 fee = $105.20 paid to the cent
      // (FTU-0805).
      expect((await json(res)).amount_cents).toBe(10520);
      // Q1520: the ledger row records what was withheld and never sent (the
      // $2.30 fee; nothing is rounded off any more), on the claim AND on the
      // settle, so the earnings export's gross is what was earned, not only
      // what was paid. A row that did drop cents still says how many.
      // @mutate supabase/functions/_shared/money.ts |     rounding_remainder_cents: Math.max(0, Math.round(unroundedPayoutCents) - onboarding - fault - Math.round(paidCents)), |     rounding_remainder_cents: 0,
      // @mutate supabase/functions/release-payout/index.ts |       ...payoutWithheldMetadata(unroundedPayoutCents, onboardingFeeDeductedCents, payoutCents, helprFaultFeeCents),\n    }, |     },
      expect(payoutWithheldMetadata(5280, 0, 5200)).toEqual({ onboarding_fee_cents: 0, rounding_remainder_cents: 80 });
      const withheld = { onboarding_fee_cents: 230, rounding_remainder_cents: 0 };
      const claim = scenario.writes.find((w) => w.table === "payout_transfers" && w.op === "insert");
      const settle = scenario.writes.find((w) => w.table === "payout_transfers" && w.op === "update");
      expect((claim?.payload as { metadata?: unknown } | undefined)?.metadata).toEqual(expect.objectContaining(withheld));
      expect((settle?.payload as { metadata?: unknown } | undefined)?.metadata).toEqual(expect.objectContaining(withheld));
    });

    it("returns 502 when the Stripe transfer call fails", async () => {
      seedPayableJob(scenario);
      stripeMock.transfers.create.mockRejectedValue(
        Object.assign(new Error("insufficient funds"), { type: "StripeError" }),
      );
      const fn = await load();
      const res = await fn.fetch(
        fn.request({
          headers: { Authorization: `Bearer ${CRON_SECRET}` },
          body: { job_id: "job-1" },
        }),
      );
      expect(res.status).toBe(502);
      expect((await json(res)).error).toMatch(/transfers\.create failed/i);
    });

    it("rolls back the onboarding-fee claim when the transfer fails so the retry re-collects it", async () => {
      seedPayableJob(scenario, { budget: 100 });
      scenario.reads.profiles = {
        rows: [
          {
            stripe_account_id: "acct_helper",
            full_name: "New Helper",
            onboarding_fee_paid: false,
          },
        ],
      };
      // The atomic claim UPDATE returns 1 row → this payout owned the deduction.
      scenario.writeSelectRows.profiles = [{ user_id: "helper-1" }];
      // A DEFINITE refusal (no transfer exists). A timeout keeps the claim
      // (lead 11-02; helprFaultFeeComesOutOfPayout.test.ts).
      stripeMock.transfers.create.mockRejectedValue(
        Object.assign(new Error("insufficient funds"), { type: "StripeInvalidRequestError" }),
      );
      const fn = await load();
      const res = await fn.fetch(
        fn.request({
          headers: { Authorization: `Bearer ${CRON_SECRET}` },
          body: { job_id: "job-1" },
        }),
      );
      expect(res.status).toBe(502);
      const profileWrites = scenario.writes.filter(
        (w) => w.table === "profiles" && w.op === "update",
      );
      // First write claims the fee (true); the last un-claims it (false) so a
      // retry sees onboarding_fee_paid=false and deducts the $2 again.
      expect((profileWrites[0].payload as Record<string, unknown>).onboarding_fee_paid).toBe(true);
      const last = profileWrites[profileWrites.length - 1].payload as Record<string, unknown>;
      expect(last.onboarding_fee_paid).toBe(false);
      expect(last.onboarding_fee_charged_at).toBeNull();
    });

    it("splits the budget per-helper on a group job instead of paying one helper the full budget", async () => {
      // 3-helper $300 group job: poster charged the budget ONCE, so each helper
      // is paid 300/3 = $100 → minus 12% free-tier fee = $88 → 8800 cents.
      // The pre-fix bug paid the FULL $300 (26400 cents) to a single helper.
      seedPayableJob(scenario, {
        budget: 300,
        is_group_job: true,
        helpers_needed: 3,
      });
      const fn = await load();
      const res = await fn.fetch(
        fn.request({
          headers: { Authorization: `Bearer ${CRON_SECRET}` },
          body: { job_id: "job-1" },
        }),
      );
      const out = await json(res);
      expect(res.status).toBe(200);
      expect(out.amount_cents).toBe(8800);
      expect(out.platform_fee_cents).toBe(1200);
      expect(stripeMock.transfers.create.mock.calls[0][0].amount).toBe(8800);
    });

    it("refuses the payout when the group roster CANNOT be read, instead of paying the lead helper", async () => {
      // Regression: the roster guard used to drop the read error, so a failed
      // lookup produced roster === null → rosterSize 0 → the `> 1` refusal
      // never fired → we transferred to the lead helper and flipped the job to
      // "released", permanently stranding the rest of the roster's shares. A
      // guard that disappears when its own lookup fails is not a guard.
      seedPayableJob(scenario, {
        budget: 300,
        is_group_job: true,
        helpers_needed: 3,
      });
      scenario.reads.group_job_helpers = {
        error: { message: "connection reset by peer" },
      };
      const fn = await load();
      const res = await fn.fetch(
        fn.request({
          headers: { Authorization: `Bearer ${CRON_SECRET}` },
          body: { job_id: "job-1" },
        }),
      );
      expect(res.status).toBe(503);
      expect((await json(res)).error).toMatch(/roster/i);
      // The whole point: no money moved.
      expect(stripeMock.transfers.create).not.toHaveBeenCalled();
    });

    it("refuses a multi-member group roster with 409 and moves no money", async () => {
      seedPayableJob(scenario, {
        budget: 300,
        is_group_job: true,
        helpers_needed: 3,
      });
      scenario.reads.group_job_helpers = {
        rows: [{ helper_id: "helper-1" }, { helper_id: "helper-2" }],
      };
      const fn = await load();
      const res = await fn.fetch(
        fn.request({
          headers: { Authorization: `Bearer ${CRON_SECRET}` },
          body: { job_id: "job-1" },
        }),
      );
      const out = await json(res);
      expect(res.status).toBe(409);
      expect(out.roster_size).toBe(2);
      expect(stripeMock.transfers.create).not.toHaveBeenCalled();
    });

    // ── The payout CAP ────────────────────────────────────────────────────
    //
    // These four are the tests the cap shipped without. It landed with every
    // fixture in this file modelling a succeeded PaymentIntent that carried no
    // amount at all, so the guard read $0 captured, refused all 20 payouts,
    // and turned main red — while the case it exists to catch had no coverage
    // in either direction. A guard nothing exercises is indistinguishable from
    // a guard that is wrong.
    it("refuses the payout when the budget was raised after checkout", async () => {
      // Escrow captured $112 for a $100 job; the budget is then $500. Nothing
      // about the PaymentIntent changes — this is exactly the shape of the bug.
      seedPayableJob(scenario);
      stripeMock.paymentIntents.retrieve.mockResolvedValue({
        id: "pi_1",
        status: "succeeded",
        amount: 11200,
        amount_received: 11200,
      });
      scenario.reads.jobs = {
        rows: [{ ...(scenario.reads.jobs!.rows as Record<string, unknown>[])[0], budget: 500 }],
      };
      const fn = await load();
      const res = await fn.fetch(
        fn.request({ headers: { Authorization: `Bearer ${CRON_SECRET}` }, body: { job_id: "job-1" } }),
      );
      expect(res.status).toBe(409);
      expect((await json(res)).error).toMatch(/exceeds captured escrow/i);
      expect(stripeMock.transfers.create).not.toHaveBeenCalled();
    });

    it("refuses a gift-funded payout the gift does not cover", async () => {
      // The gift path omits `source_transaction`, so Stripe's own ceiling is
      // absent and this assertion is the ONLY thing standing there.
      seedPayableJob(scenario, { stripe_payment_intent_id: null, stripe_session_id: null, budget: 500 });
      scenario.reads.gift_cards = { rows: [{ id: "gift-1" }] };
      scenario.rpc.restore_gift_card_for_job = { outcome: "would_restore", applied_cents: 5000 };
      const fn = await load();
      const res = await fn.fetch(
        fn.request({ headers: { Authorization: `Bearer ${CRON_SECRET}` }, body: { job_id: "job-1" } }),
      );
      expect(res.status).toBe(409);
      expect((await json(res)).error).toMatch(/exceeds captured escrow/i);
      expect(stripeMock.transfers.create).not.toHaveBeenCalled();
    });

    it("refuses under its OWN error when the captured amount cannot be established", async () => {
      // A succeeded intent with no amount is not a poster problem, and must not
      // be reported as one — "exceeds captured escrow" would send the on-call
      // after a budget that is perfectly fine.
      seedPayableJob(scenario);
      stripeMock.paymentIntents.retrieve.mockResolvedValue({ id: "pi_1", status: "succeeded" });
      const fn = await load();
      const res = await fn.fetch(
        fn.request({ headers: { Authorization: `Bearer ${CRON_SECRET}` }, body: { job_id: "job-1" } }),
      );
      expect(res.status).toBe(409);
      const body = await json(res);
      expect(body.error).toMatch(/could not verify how much escrow was captured/i);
      expect(body.error).not.toMatch(/exceeds/i);
      expect(stripeMock.transfers.create).not.toHaveBeenCalled();
    });

    it("pays out on `amount` when Stripe omits `amount_received`", async () => {
      // The fallback that keeps one missing field from halting every payout on
      // the platform. On a succeeded intent the two are equal.
      seedPayableJob(scenario);
      stripeMock.paymentIntents.retrieve.mockResolvedValue({
        id: "pi_1",
        status: "succeeded",
        amount: 11200,
      });
      const fn = await load();
      const res = await fn.fetch(
        fn.request({ headers: { Authorization: `Bearer ${CRON_SECRET}` }, body: { job_id: "job-1" } }),
      );
      expect(res.status).toBe(200);
      expect(stripeMock.transfers.create).toHaveBeenCalled();
    });

    it("refuses to transfer and returns 409 when the escrow charge did not capture", async () => {
      seedPayableJob(scenario);
      stripeMock.paymentIntents.retrieve.mockResolvedValue({
        id: "pi_1",
        status: "requires_payment_method",
      });
      const fn = await load();
      const res = await fn.fetch(
        fn.request({
          headers: { Authorization: `Bearer ${CRON_SECRET}` },
          body: { job_id: "job-1" },
        }),
      );
      expect(res.status).toBe(409);
      expect((await json(res)).error).toMatch(/not captured/i);
      // No money moves against an uncaptured charge.
      expect(stripeMock.transfers.create).not.toHaveBeenCalled();
    });

    it("returns 409 when there is no payment intent to verify (non-gift-card job)", async () => {
      seedPayableJob(scenario, {
        stripe_payment_intent_id: null,
        stripe_session_id: null,
      });
      const fn = await load();
      const res = await fn.fetch(
        fn.request({
          headers: { Authorization: `Bearer ${CRON_SECRET}` },
          body: { job_id: "job-1" },
        }),
      );
      expect(res.status).toBe(409);
      expect((await json(res)).error).toMatch(/cannot verify escrow capture/i);
      expect(stripeMock.transfers.create).not.toHaveBeenCalled();
    });

    // ── Q891: an id minted under the TEST key, read under the LIVE key ──────
    // Stripe answers 404 resource_missing with "a similar object exists in test
    // mode". No real money is behind it, so the payout is refused with a 409
    // and one structured log line — never a 502/500, never a page, never a
    // transfer or a ledger row.
    describe("a test-mode Stripe id read under the live key (Q891)", () => {
      let cap: ReturnType<typeof captureTestModeSkips>;
      beforeEach(() => {
        cap = captureTestModeSkips();
      });
      afterEach(() => cap.restore());

      const noMoneyNoWrites = () => {
        expect(stripeMock.transfers.create).not.toHaveBeenCalled();
        expect(stripeMock.refunds.create).not.toHaveBeenCalled();
        expect(scenario.writes.filter((w) => w.table === "payout_transfers")).toHaveLength(0);
        expect(scenario.writes.filter((w) => w.table === "jobs")).toHaveLength(0);
        expect(slackAlerts).toHaveLength(0);
      };

      // @mutate supabase/functions/release-payout/index.ts | logTestObjectUnderLiveKey("release-payout", { job_id: job.id, object: "checkout.session", id: job.stripe_session_id }); | throw e;
      it("a test-mode checkout session is treated as absent: 409 no payment intent, logged, nothing moved", async () => {
        seedPayableJob(scenario, { stripe_payment_intent_id: null, stripe_session_id: "cs_test_old" });
        stripeMock.checkout.sessions.retrieve.mockRejectedValue(
          testModeUnderLiveKey("checkout.session", "cs_test_old"),
        );
        const fn = await load();
        const res = await fn.fetch(
          fn.request({ headers: { Authorization: `Bearer ${CRON_SECRET}` }, body: { job_id: "job-1" } }),
        );
        expect(res.status).toBe(409);
        expect((await json(res)).error).toMatch(/no payment intent on file/i);
        expect(stripeMock.paymentIntents.retrieve).not.toHaveBeenCalled();
        noMoneyNoWrites();
        expect(cap.lines()).toEqual([
          expect.objectContaining({
            event: "stripe_test_object_under_live_key",
            fn: "release-payout",
            object: "checkout.session",
            id: "cs_test_old",
            job_id: "job-1",
          }),
        ]);
      });

      // @mutate supabase/functions/release-payout/index.ts | logTestObjectUnderLiveKey("release-payout", { job_id: job.id, object: "payment_intent", id: paymentIntentId }); | throw e;
      it("a test-mode PaymentIntent refuses the payout with 409 — no 502, no transfer, no ledger row", async () => {
        seedPayableJob(scenario, { stripe_payment_intent_id: "pi_test_old" });
        stripeMock.paymentIntents.retrieve.mockRejectedValue(
          testModeUnderLiveKey("payment_intent", "pi_test_old"),
        );
        const fn = await load();
        const res = await fn.fetch(
          fn.request({ headers: { Authorization: `Bearer ${CRON_SECRET}` }, body: { job_id: "job-1" } }),
        );
        expect(res.status).toBe(409);
        const body = await json(res);
        expect(body.error).toMatch(/test mode/i);
        expect(body.error).toMatch(/No money was moved/);
        noMoneyNoWrites();
        expect(cap.lines()).toEqual([
          expect.objectContaining({
            event: "stripe_test_object_under_live_key",
            fn: "release-payout",
            object: "payment_intent",
            id: "pi_test_old",
            job_id: "job-1",
          }),
        ]);
      });

      // @mutate supabase/functions/release-payout/index.ts | return jsonResponse({ error: "could not verify escrow charge — retry" }, 502); | return jsonResponse({ error: "x" }, 409);
      it("control: any OTHER PaymentIntent read failure still fails closed with 502 and no log line", async () => {
        seedPayableJob(scenario);
        stripeMock.paymentIntents.retrieve.mockRejectedValue(
          Object.assign(new Error("An unknown error occurred"), { type: "StripeAPIError", statusCode: 500 }),
        );
        const fn = await load();
        const res = await fn.fetch(
          fn.request({ headers: { Authorization: `Bearer ${CRON_SECRET}` }, body: { job_id: "job-1" } }),
        );
        expect(res.status).toBe(502);
        expect((await json(res)).error).toMatch(/could not verify escrow charge/i);
        expect(stripeMock.transfers.create).not.toHaveBeenCalled();
        expect(cap.lines()).toEqual([]);
      });
    });

    it("pays a gift-card-funded job from platform balance WITHOUT requiring a captured charge", async () => {
      // gift-card jobs are funded from the prepaid platform balance and have no poster
      // charge on this job, so the PI-capture gate must be skipped for them.
      seedPayableJob(scenario, {
        stripe_payment_intent_id: null,
        stripe_session_id: null,
      });
      scenario.reads.gift_cards = { rows: [{ id: "gift-1" }] };
      const fn = await load();
      const res = await fn.fetch(
        fn.request({
          headers: { Authorization: `Bearer ${CRON_SECRET}` },
          body: { job_id: "job-1" },
        }),
      );
      expect(res.status).toBe(200);
      expect((await json(res)).success).toBe(true);
      // Never touched Stripe to verify a (nonexistent) charge.
      expect(stripeMock.paymentIntents.retrieve).not.toHaveBeenCalled();
    });

    // Q1211: a refund that flipped the job after this call read it stops the
    // transfer at the claim; nothing moves and the unsent claim is released.
    it("Q1211: a job a refund flipped after it was read is not paid (409, claim released)", async () => {
      seedPayableJob(scenario);
      (scenario.reads.jobs as { selectOverrides?: unknown[] }).selectOverrides = [
        { includes: "id, payment_status", result: { rows: [{ id: "job-1", payment_status: "refunded" }] } },
      ];
      const fn = await load();
      const res = await fn.fetch(
        fn.request({ headers: { Authorization: `Bearer ${CRON_SECRET}` }, body: { job_id: "job-1" } }),
      );
      expect(res.status).toBe(409);
      expect((await json(res)).error).toMatch(/no longer payout_pending/);
      expect(stripeMock.transfers.create).not.toHaveBeenCalled();
      expect(scenario.writes.find((w) => w.table === "payout_transfers" && w.op === "update")?.payload).toMatchObject({ status: "canceled" });
    });

    // Q1210: a gift smaller than the cost reserves the gift and collects the
    // shortfall by card (create-payment's gift branch), so the escrow is the
    // gift PLUS the shortfall charge. Capping at the gift alone refused every
    // payout larger than it, so the job could never pay out.
    describe("Q1210 a job paid partly by gift and partly by card", () => {
      function seedMixed(piStatus = "succeeded") {
        // Budget $100: a $50 gift plus a $50 card shortfall. The payout
        // ($100 less the 12% free-tier commission = $88) is more than the gift alone.
        seedPayableJob(scenario, { stripe_payment_intent_id: "pi_diff", stripe_session_id: "cs_diff", budget: 100 });
        scenario.reads.gift_cards = { rows: [{ id: "gift-1" }] };
        scenario.rpc.restore_gift_card_for_job = { outcome: "would_restore", applied_cents: 5000 };
        stripeMock.paymentIntents.retrieve.mockResolvedValue({
          id: "pi_diff",
          status: piStatus,
          amount: 5000,
          amount_received: piStatus === "succeeded" ? 5000 : 0,
          latest_charge: "ch_diff",
        });
      }

      // @mutate supabase/functions/release-payout/index.ts | if (!giftFunded \|\| job.stripe_payment_intent_id \|\| job.stripe_session_id) { | if (!giftFunded) {
      // @mutate supabase/functions/release-payout/index.ts | escrowChargeId = giftFunded | escrowChargeId = false
      it("pays it, capped at the card capture plus the gift", async () => {
        seedMixed();
        const fn = await load();
        const res = await fn.fetch(
          fn.request({ headers: { Authorization: `Bearer ${CRON_SECRET}` }, body: { job_id: "job-1" } }),
        );
        expect(res.status).toBe(200);
        expect(stripeMock.paymentIntents.retrieve).toHaveBeenCalledWith("pi_diff");
        expect(stripeMock.transfers.create).toHaveBeenCalledTimes(1);
        const args = stripeMock.transfers.create.mock.calls[0][0];
        expect(args.amount).toBe(8800);
        // Never drawn from the shortfall charge: it holds $50, the payout is
        // $88, so Stripe would refuse a transfer pinned to it every time.
        expect(args.source_transaction).toBeUndefined();
      });

      it("still refuses a payout above card + gift", async () => {
        seedMixed();
        scenario.rpc.restore_gift_card_for_job = { outcome: "would_restore", applied_cents: 3000 };
        const fn = await load();
        const res = await fn.fetch(
          fn.request({ headers: { Authorization: `Bearer ${CRON_SECRET}` }, body: { job_id: "job-1" } }),
        );
        expect(res.status).toBe(409);
        expect((await json(res)).error).toMatch(/exceeds captured escrow/i);
        expect(stripeMock.transfers.create).not.toHaveBeenCalled();
      });

      // Q1728: the card leg of a taxed gift job also carries the job-site sales tax (a shortfall + tax
      // checkout, or a tax-only one when the gift covers the whole job). That tax is the state's money: the
      // cap never counts it as payout headroom, and a small tax-only capture never caps the payout down.
      // @mutate supabase/functions/release-payout/index.ts |   const escrowValueCents = (escrowAmountReceivedCents ?? 0) - escrowTaxCents + giftAppliedCents; |   const escrowValueCents = (escrowAmountReceivedCents ?? 0) + giftAppliedCents;
      // @mutate supabase/functions/_shared/capturedEscrow.ts | && /^\d+$/.test(raw) ? Number(raw) : 0; | && /^\d+$/.test(raw) ? 0 : 0;
      // The PI's metadata is built apart from the PI literal: its tax_calculation_id key made fixtureSchemaContract
      // read the PI mock as a recurring_visit_payments row (whose status CHECK has no "succeeded").
      const siteTaxMetadata = (taxCents: number) => ({ job_id: "job-1", gift_card_id: "gift-1", tax_calculation_id: "taxcalc_1", job_tax_cents: String(taxCents) });
      const taxedLeg = (amount: number, taxCents: number) => stripeMock.paymentIntents.retrieve.mockResolvedValue({
        id: "pi_diff", status: "succeeded", amount, amount_received: amount, latest_charge: "ch_diff",
        metadata: siteTaxMetadata(taxCents),
      });
      it("Q1728: a shortfall + tax capture: the tax is not headroom (gift 3000 + card 5000 + tax 1000 < payout 8800: refused)", async () => {
        seedMixed();
        scenario.rpc.restore_gift_card_for_job = { outcome: "would_restore", applied_cents: 3000 };
        taxedLeg(6000, 1000);
        const fn = await load();
        const res = await fn.fetch(fn.request({ headers: { Authorization: `Bearer ${CRON_SECRET}` }, body: { job_id: "job-1" } }));
        expect(res.status).toBe(409);
        expect((await json(res)).error).toMatch(/exceeds captured escrow/i);
        expect(stripeMock.transfers.create).not.toHaveBeenCalled();
      });
      it("Q1728: a shortfall + tax capture that covers the job pays the payout, tax excluded (gift 3800 + card 5000 + tax 1000)", async () => {
        seedMixed();
        scenario.rpc.restore_gift_card_for_job = { outcome: "would_restore", applied_cents: 3800 };
        taxedLeg(6000, 1000);
        const fn = await load();
        const res = await fn.fetch(fn.request({ headers: { Authorization: `Bearer ${CRON_SECRET}` }, body: { job_id: "job-1" } }));
        expect(res.status).toBe(200);
        expect(stripeMock.transfers.create.mock.calls[0][0].amount).toBe(8800);
      });
      it("Q1728: a tax-only capture on a fully gift-paid job never caps the payout down to the tax", async () => {
        seedMixed();
        scenario.rpc.restore_gift_card_for_job = { outcome: "would_restore", applied_cents: 10000 };
        taxedLeg(900, 900);
        const fn = await load();
        const res = await fn.fetch(fn.request({ headers: { Authorization: `Bearer ${CRON_SECRET}` }, body: { job_id: "job-1" } }));
        expect(res.status).toBe(200);
        const args = stripeMock.transfers.create.mock.calls[0][0];
        expect(args.amount).toBe(8800);
        expect(args.source_transaction).toBeUndefined();
      });

      // Q1728 follow-up: a legacy (or fallback) automatic_tax capture has no job_tax_cents; its Stripe Tax
      // figure (on the intent, else on its Checkout Session) is no payout headroom either. An unreadable
      // session counts no tax, so the cap is the capture, as before.
      // @mutate supabase/functions/release-payout/index.ts | siteTaxCents > 0 ? siteTaxCents : await automaticTaxCentsFor(stripe, pi)); | siteTaxCents);
      // @mutate supabase/functions/_shared/refundAmount.ts |     return cents(session?.total_details?.amount_tax ?? 0);\n  } catch (e) {\n    console.warn(`[refundAmount] could not read the Checkout Session tax for ${pi.id}; the payout cap | return 0;\n  } catch (e) {\n    console.warn(`[refundAmount] could not read the Checkout Session tax for ${pi.id}; the payout cap
      const autoTaxLeg = (amount: number, piTax: number | null) => stripeMock.paymentIntents.retrieve.mockResolvedValue({
        id: "pi_diff", status: "succeeded", amount, amount_received: amount, latest_charge: "ch_diff",
        metadata: { job_id: "job-1", gift_card_id: "gift-1" },
        ...(piTax != null ? { amount_details: { tax: { total_tax_amount: piTax } } } : {}),
      });
      it("Q1728 follow-up: an automatic_tax capture's tax (on the intent) is not headroom (gift 3000 + card 5000 + tax 1000 < 8800)", async () => {
        seedMixed();
        scenario.rpc.restore_gift_card_for_job = { outcome: "would_restore", applied_cents: 3000 };
        autoTaxLeg(6000, 1000);
        const fn = await load();
        const res = await fn.fetch(fn.request({ headers: { Authorization: `Bearer ${CRON_SECRET}` }, body: { job_id: "job-1" } }));
        expect(res.status).toBe(409);
        expect((await json(res)).error).toMatch(/exceeds captured escrow/i);
        expect(stripeMock.transfers.create).not.toHaveBeenCalled();
      });
      it("Q1728 follow-up: the tax read from the Checkout Session is not headroom either", async () => {
        seedMixed();
        scenario.rpc.restore_gift_card_for_job = { outcome: "would_restore", applied_cents: 3000 };
        autoTaxLeg(6000, null);
        stripeMock.checkout.sessions.list.mockResolvedValue({ data: [{ total_details: { amount_tax: 1000 }, metadata: {} }] });
        const fn = await load();
        const res = await fn.fetch(fn.request({ headers: { Authorization: `Bearer ${CRON_SECRET}` }, body: { job_id: "job-1" } }));
        expect(res.status).toBe(409);
        expect(stripeMock.transfers.create).not.toHaveBeenCalled();
      });
      it("Q1728 follow-up: an unreadable Checkout Session counts no tax (the cap is the capture, as before)", async () => {
        seedMixed();
        scenario.rpc.restore_gift_card_for_job = { outcome: "would_restore", applied_cents: 3000 };
        autoTaxLeg(6000, null);
        stripeMock.checkout.sessions.list.mockRejectedValue(new Error("stripe down"));
        const fn = await load();
        const res = await fn.fetch(fn.request({ headers: { Authorization: `Bearer ${CRON_SECRET}` }, body: { job_id: "job-1" } }));
        expect(res.status).toBe(200);
        expect(stripeMock.transfers.create.mock.calls[0][0].amount).toBe(8800);
      });

      // @mutate supabase/functions/release-payout/index.ts | if (pi && giftFunded && pi.status !== "succeeded") { | if (false) {
      it("counts an uncaptured card leg as zero instead of refusing the gift's share", async () => {
        // A leftover intent that never captured adds nothing; the gift alone
        // still pays whatever it covers, as before Q1210.
        seedMixed("requires_payment_method");
        scenario.rpc.restore_gift_card_for_job = { outcome: "would_restore", applied_cents: 10000 };
        const fn = await load();
        const res = await fn.fetch(
          fn.request({ headers: { Authorization: `Bearer ${CRON_SECRET}` }, body: { job_id: "job-1" } }),
        );
        expect(res.status).toBe(200);
        expect(stripeMock.transfers.create.mock.calls[0][0].amount).toBe(8800);
      });

      it("defers (502) when the card leg cannot be read, rather than capping at the gift", async () => {
        seedMixed();
        stripeMock.paymentIntents.retrieve.mockRejectedValue(new Error("stripe down"));
        const fn = await load();
        const res = await fn.fetch(
          fn.request({ headers: { Authorization: `Bearer ${CRON_SECRET}` }, body: { job_id: "job-1" } }),
        );
        expect(res.status).toBe(502);
        expect(stripeMock.transfers.create).not.toHaveBeenCalled();
      });

      // @mutate supabase/functions/release-payout/index.ts | } else if (giftFunded) { | } else if (false) {
      it("defers (502) when the shortfall SESSION cannot be read", async () => {
        seedMixed();
        scenario.reads.jobs = {
          rows: [{ ...(scenario.reads.jobs as { rows: Record<string, unknown>[] }).rows[0], stripe_payment_intent_id: null }],
        };
        stripeMock.checkout.sessions.retrieve.mockRejectedValue(new Error("stripe down"));
        const fn = await load();
        const res = await fn.fetch(
          fn.request({ headers: { Authorization: `Bearer ${CRON_SECRET}` }, body: { job_id: "job-1" } }),
        );
        expect(res.status).toBe(502);
        expect(stripeMock.transfers.create).not.toHaveBeenCalled();
      });
    });

    // ── Fee fallback when the helper's PROFILE READ FAILS ──────────────────
    //
    // Not the same thing as the "untiered helper" case above: that one reads a
    // real profile row with no tier and resolves 12 through the ladder. THIS
    // one never gets a row at all, so `getHelperFeePercent` returns whatever
    // fallback the caller passed — the number under test.
    //
    // It fires on every gift-card-funded job, because create-payment's gift card
    // branch short-circuits before the escrow stamp, so a gift-card job carries no
    // frozen `helper_fee_percent` to prefer.
    describe("fee fallback on a failed tier read", () => {
      /** Error ONLY the `subscription_tier` read; leave the Connect-account read healthy. */
      function failTierRead() {
        const healthy = scenario.reads.profiles;
        scenario.reads.profiles = {
          ...healthy,
          selectOverrides: [
            {
              includes: "subscription_tier",
              result: { error: { message: "tier read boom" } },
            },
          ],
        };
      }

      it("falls back to the FREE rate (12), not the global 10, on a gift-card job with no frozen percent", async () => {
        seedPayableJob(scenario, {
          stripe_payment_intent_id: null,
          stripe_session_id: null,
        });
        scenario.reads.gift_cards = { rows: [{ id: "gift-1" }] };
        // The global is deliberately left at the legacy 10 so this test still
        // proves the code no longer reads it, even after platform_settings is
        // retuned to 12 in prod.
        scenario.reads.platform_settings = {
          rows: [{ helper_fee_percent: 10, onboarding_fee_cents: 200 }],
        };
        failTierRead();

        const fn = await load();
        const res = await fn.fetch(
          fn.request({
            headers: { Authorization: `Bearer ${CRON_SECRET}` },
            body: { job_id: "job-1" },
          }),
        );
        const out = await json(res);
        expect(res.status).toBe(200);
        // $100 budget: 12% = $12.00 platform cut, $88.00 to the helper.
        // At the old global-10 fallback these were 1000 / 9000.
        expect(out.platform_fee_cents).toBe(1200);
        expect(out.amount_cents).toBe(8800);

        // …and the percent COMMITTED to the job row is 12, so the ledger and
        // every downstream display agree with what was actually transferred.
        const jobWrite = scenario.writes.find(
          (w) => w.table === "jobs" && w.op === "update",
        );
        expect((jobWrite?.payload as Record<string, unknown>).helper_fee_percent).toBe(12);
      });

      it("still prefers the rate FROZEN on the job over the free rate", async () => {
        // An Elite helper's job funded at 8% must not be re-priced to 12 just
        // because their profile happened to be unreadable at payout time.
        seedPayableJob(scenario, { helper_fee_percent: 8 });
        failTierRead();

        const fn = await load();
        const res = await fn.fetch(
          fn.request({
            headers: { Authorization: `Bearer ${CRON_SECRET}` },
            body: { job_id: "job-1" },
          }),
        );
        const out = await json(res);
        expect(res.status).toBe(200);
        expect(out.platform_fee_cents).toBe(800);
        expect(out.amount_cents).toBe(9200);
      });
    });

    it("a failed ledger write means NO transfer was attempted", async () => {
      // This test used to assert the opposite shape — "the transfer succeeded
      // but the ledger write failed", 500 with a transfer id to reconcile by
      // hand. That scenario is no longer reachable, and its unreachability is
      // the whole point of the claim protocol (20260831190418).
      //
      // The ledger row is now INSERTed as `pending` BEFORE Stripe is called,
      // because that row is what arbitrates between two concurrent payout
      // paths: a partial unique index on (job_id, helper_id) means the second
      // claimant gets 23505 and stands down without reaching transfers.create.
      // A consequence worth having is this one — money can no longer move
      // while the record of it fails to. The old ordering left an operator
      // reconciling a real transfer by hand from an error message.
      seedPayableJob(scenario);
      scenario.writeErrors.payout_transfers = {
        message: "ledger insert failed",
      };
      const fn = await load();
      const res = await fn.fetch(
        fn.request({
          headers: { Authorization: `Bearer ${CRON_SECRET}` },
          body: { job_id: "job-1" },
        }),
      );
      expect(res.status).toBe(500);
      expect((await json(res)).error).toMatch(/claim/i);
      // The load-bearing assertion: Stripe was never touched, so there is no
      // real transfer stranded behind a failed write.
      expect(stripeMock.transfers.create).not.toHaveBeenCalled();
    });
  });
});

// Proof this guard can fail: take the platform's cut out of the payout math and
// the helper is paid the FULL budget ($100 instead of $88) — the commission
// direction bug this file's `payout math + transfer` block exists to catch.
// @mutate supabase/functions/release-payout/index.ts | const payoutDollars = grossDollars - platformFeeDollars; | const payoutDollars = grossDollars;
// @mutate supabase/functions/release-payout/index.ts | if (payoutCents > escrowValueCents) { | if (false) {
