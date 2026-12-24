/**
 * Unit tests for the `process-scheduled-payouts` Supabase edge function.
 *
 * This cron is the AUTOMATED sibling of `release-payout`: it sweeps every
 * completed, `payout_pending`, undisputed job whose `payout_scheduled_at`
 * has elapsed and transfers the helper's net to their Stripe Connect account.
 * It is a money-moving path, so the same invariants that guard release-payout
 * apply here — plus one this file exists to pin down:
 *
 *   The one-time $2 onboarding fee is claimed with a race-safe atomic
 *   `UPDATE ... WHERE onboarding_fee_paid = false`, and that claim is
 *   DEFERRED to immediately before the Stripe transfer. Every viability
 *   `continue` (no Connect account, no/failed payment intent, ledger read
 *   error, an already-existing transfer) runs BEFORE the claim, and the two
 *   post-claim exits — a too-small payout and a failed transfer — both roll
 *   the claim back. Otherwise a skip-after-claim would orphan
 *   `onboarding_fee_paid = true` with no money collected, and the retry would
 *   read the flag as paid and never charge the $2 (a silent fee leak).
 *
 * Runs the REAL function source via the edge harness.
 */
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { loadEdgeFunction, type EdgeHarness } from "./harness";
import { setEnv, resetEnv } from "./mocks/deno-runtime";
import { stripeMock, resetStripeMock, PAYABLE_CONNECT_ACCOUNT } from "./mocks/stripe";
import {
  scenario,
  resetSupabaseMock,
  type SupabaseScenario,
} from "./mocks/supabase";
import { resetSharedMocks, slackAlerts } from "./mocks/shared";
import { testModeUnderLiveKey, captureTestModeSkips } from "../helpers/testModeUnderLiveKey";

const CRON_SECRET = "cron-secret-xyz";

async function load(): Promise<EdgeHarness> {
  setEnv({
    SUPABASE_URL: "https://x.supabase.co",
    SUPABASE_ANON_KEY: "anon-key",
    SUPABASE_SERVICE_ROLE_KEY: "service-key",
    STRIPE_SECRET_KEY: "sk_test_abc",
    CRON_SECRET,
  });
  return loadEdgeFunction("process-scheduled-payouts");
}

async function json(res: Response): Promise<Record<string, unknown>> {
  return JSON.parse(await res.text());
}

/**
 * Seed one fully-payable scheduled job: completed, payout_pending, helper with
 * an active Connect account, PI succeeded, no existing transfer.
 * `onboarding_fee_paid` defaults FALSE (fee owed) so the claim path runs.
 */
/**
 * The poster-side charge for a seeded job, in cents — i.e. what Stripe
 * captured into escrow. Budget + urgent fee + the 12% customer fee.
 *
 * Deliberately the POSTER total and not the helper payout: the cap under test
 * asserts payout <= captured, and a fixture that captured exactly the payout
 * would pass that assertion for the wrong reason and stop catching a raise.
 */
function capturedCentsFor(job: Record<string, unknown>): number {
  const budget = Number(job.budget ?? 0);
  const urgent = Number(job.urgent_fee ?? 0);
  return Math.round((budget + urgent) * 100 * 1.12);
}

function seedPayableJob(s: SupabaseScenario, overrides: {
  job?: Record<string, unknown>;
  profile?: Record<string, unknown>;
} = {}) {
  const job = {
    id: "job-1",
    title: "Mow the lawn",
    helper_id: "helper-1",
    customer_id: "poster-1",
    budget: 100,
    platform_fee_amount: 10,
    helper_fee_percent: 10,
    urgent_fee: 0,
    stripe_session_id: "cs_1",
    stripe_payment_intent_id: "pi_1",
    status: "completed",
    payment_status: "payout_pending",
    is_group_job: false,
    helpers_needed: 1,
    sales_tax_rate: 0,
    ...overrides.job,
  };
  s.reads.jobs = { rows: [job] };
  s.reads.platform_settings = { rows: [{ onboarding_fee_cents: 200 }] };
  s.reads.profiles = {
    rows: [
      {
        stripe_account_id: "acct_helper",
        onboarding_fee_paid: false,
        subscription_tier: null, // a real member (memberships retired 2026-11-04): the standard 12% commission
        subscription_expires_at: null,
        ...overrides.profile,
      },
    ],
  };
  s.reads.payout_transfers = { rows: [] };
  s.reads.user_roles = { rows: [] };
  // A successful atomic claim: the `.update(...).select("user_id")` returns a row.
  s.writeSelectRows.profiles = [{ user_id: "helper-1" }];

  // What the POSTER was charged, which is what Stripe captured — budget plus
  // the urgent fee plus the 12% customer fee. Derived from the seeded job so a
  // test that raises the budget raises the escrow with it.
  //
  // This mock used to carry a status and no amount at all, which no real
  // succeeded PaymentIntent ever does. That was invisible for as long as
  // nothing read the figure; the moment the payout cap did, every test in this
  // file failed, because a fixture that models a $100 job had been asserting
  // payouts against $0 of escrow the whole time.
  stripeMock.paymentIntents.retrieve.mockResolvedValue({
    id: "pi_1",
    status: "succeeded",
    latest_charge: "ch_1",
    amount: capturedCentsFor(job),
    amount_received: capturedCentsFor(job),
  });
  stripeMock.transfers.create.mockResolvedValue({ id: "tr_1" });
}

function profileUpdates() {
  return scenario.writes.filter((w) => w.table === "profiles" && w.op === "update");
}

describe("process-scheduled-payouts edge function", () => {
  beforeEach(() => {
    resetEnv();
    resetStripeMock(); stripeMock.accounts.retrieve.mockResolvedValue(PAYABLE_CONNECT_ACCOUNT);
    resetSupabaseMock();
    resetSharedMocks();
  });

  describe("authorization", () => {
    it("OPTIONS preflight returns 200", async () => {
      const fn = await load();
      const res = await fn.fetch(fn.request({ method: "OPTIONS" }));
      expect(res.status).toBe(200);
    });

    it("rejects a request with no bearer token 401", async () => {
      const fn = await load();
      const res = await fn.fetch(fn.request({ body: {} }));
      expect(res.status).toBe(401);
    });

    it("accepts the CRON_SECRET bearer token", async () => {
      seedPayableJob(scenario);
      const fn = await load();
      const res = await fn.fetch(
        fn.request({ headers: { Authorization: `Bearer ${CRON_SECRET}` }, body: {} }),
      );
      expect(res.status).toBe(200);
    });
  });

  // ── A FAILED tier read skips the job this run (Q1358) ────────────────────
  //
  // This used to price the transfer at the fallback (the frozen percent, then
  // the free 12), so a paid-tier Helpr was paid up to 4 points wrong on a
  // transient read (lh-money-escrow review of Q592, 2026-10-05). The job now
  // stays payout_pending and the next run pays it at the real rate. A Helpr
  // with NO profile row (deleted) has no tier to read, so the fallback still
  // applies there: the frozen percent, then DEFAULT_TIER_FEE_PERCENT.
  //
  // @mutate supabase/functions/process-scheduled-payouts/index.ts |       if (!feeRead.ok) { |       if (false) {
  describe("fee read failure skips the job; no tier row falls back (Q1358)", () => {
    function tierRead(result: { error?: { message: string }; rows?: Array<Record<string, unknown>> }) {
      const healthy = scenario.reads.profiles;
      scenario.reads.profiles = {
        ...healthy,
        selectOverrides: [{ includes: "subscription_tier", result }],
      };
    }

    it("a failed tier read moves no money and leaves the job for the next run", async () => {
      seedPayableJob(scenario, {
        job: { helper_fee_percent: 8 },
        profile: { onboarding_fee_paid: true },
      });
      tierRead({ error: { message: "tier read boom" } });

      const fn = await load();
      const res = await fn.fetch(
        fn.request({ headers: { Authorization: `Bearer ${CRON_SECRET}` }, body: {} }),
      );
      const body = await json(res);
      expect((body.results as Array<Record<string, unknown>>)[0]).toMatchObject({ status: "helper_fee_read_error" });
      expect(stripeMock.transfers.create).not.toHaveBeenCalled();
      expect(scenario.writes.find((w) => w.table === "jobs" && w.op === "update")).toBeUndefined();
    });

    it("no tier row at all falls back to the FREE rate (12) when the job carries no frozen percent", async () => {
      seedPayableJob(scenario, {
        job: { helper_fee_percent: null, platform_fee_amount: null },
        profile: { onboarding_fee_paid: true },
      });
      tierRead({ rows: [] });

      const fn = await load();
      const res = await fn.fetch(
        fn.request({ headers: { Authorization: `Bearer ${CRON_SECRET}` }, body: {} }),
      );
      expect(res.status).toBe(200);
      const jobWrite = scenario.writes.find((w) => w.table === "jobs" && w.op === "update");
      expect((jobWrite?.payload as Record<string, unknown>).helper_fee_percent).toBe(12);
      expect(stripeMock.transfers.create.mock.calls[0][0].amount).toBe(8800);
    });

    it("no tier row prefers the rate FROZEN on the job over the free rate", async () => {
      seedPayableJob(scenario, {
        job: { helper_fee_percent: 8 },
        profile: { onboarding_fee_paid: true },
      });
      tierRead({ rows: [] });

      const fn = await load();
      await fn.fetch(
        fn.request({ headers: { Authorization: `Bearer ${CRON_SECRET}` }, body: {} }),
      );
      const jobWrite = scenario.writes.find((w) => w.table === "jobs" && w.op === "update");
      expect((jobWrite?.payload as Record<string, unknown>).helper_fee_percent).toBe(8);
      expect(stripeMock.transfers.create.mock.calls[0][0].amount).toBe(9200);
    });
  });

  // JOB-308: one payout notice per transfer. The release flip fires notify_on_payment_escrowed's "Payout released"
  // (the mock has no trigger, so the scenario seeds its row); this function then adds only its fee note to that row.
  describe("one payout notice per transfer (JOB-308)", () => {
    const triggerRow = { id: "n-trigger", message: 'Your $88.00 pay for "Mow the lawn" is on its way to your bank. It lands on your usual payout schedule.' };
    it("the trigger told the Helpr: no second 'Payout sent', and the fee note goes on the trigger's notice", async () => {
      seedPayableJob(scenario);
      scenario.reads.notifications = { rows: [triggerRow] };
      const fn = await load();
      const res = await fn.fetch(fn.request({ headers: { Authorization: `Bearer ${CRON_SECRET}` }, body: {} }));
      expect(res.status).toBe(200);
      expect(stripeMock.transfers.create).toHaveBeenCalledTimes(1);
      const inserted = scenario.writes.filter((w) => w.table === "notifications" && w.op === "insert");
      expect(inserted.filter((w) => JSON.stringify(w.payload).includes("Payout sent"))).toHaveLength(0);
      const noted = scenario.writes.find((w) => w.table === "notifications" && w.op === "update");
      expect((noted?.payload as { message?: string })?.message).toBe(`${triggerRow.message} Note: one-time $2.00 account setup fee deducted.`);
      expect(noted?.filters).toContainEqual(expect.objectContaining({ op: "eq", column: "id", value: "n-trigger" }));
    });
    it("no fee: the trigger's notice is the only one, untouched", async () => {
      seedPayableJob(scenario, { profile: { onboarding_fee_paid: true } });
      scenario.reads.notifications = { rows: [triggerRow] };
      const fn = await load();
      await fn.fetch(fn.request({ headers: { Authorization: `Bearer ${CRON_SECRET}` }, body: {} }));
      expect(scenario.writes.filter((w) => w.table === "notifications")).toHaveLength(0);
    });
    it("the trigger's row is not there: the old 'Payout sent' still goes out (never silence)", async () => {
      seedPayableJob(scenario);
      scenario.reads.notifications = { rows: [] };
      const fn = await load();
      await fn.fetch(fn.request({ headers: { Authorization: `Bearer ${CRON_SECRET}` }, body: {} }));
      expect(scenario.writes.filter((w) => w.table === "notifications" && JSON.stringify(w.payload).includes("Payout sent"))).toHaveLength(1);
    });
  });

  describe("onboarding-fee claim + deduction", () => {
    it("claims and deducts the $2 fee on the helper's first payout", async () => {
      seedPayableJob(scenario);
      const fn = await load();
      const res = await fn.fetch(
        fn.request({ headers: { Authorization: `Bearer ${CRON_SECRET}` }, body: {} }),
      );
      expect(res.status).toBe(200);
      const body = await json(res);
      expect((body.results as Array<Record<string, unknown>>)[0].status).toBe("transferred");

      // Exactly one profiles update — the claim — flipping the flag true.
      const updates = profileUpdates();
      expect(updates).toHaveLength(1);
      expect((updates[0].payload as Record<string, unknown>).onboarding_fee_paid).toBe(true);

      // Transfer amount = budget(100) - 12% commission(12) - $2 fee = $86 → 8600¢ (memberships retired: the standard rate).
      const transferArg = stripeMock.transfers.create.mock.calls[0][0] as Record<string, unknown>;
      expect(transferArg.amount).toBe(8600);
      expect((transferArg.metadata as Record<string, unknown>).onboarding_fee_first_payout).toBe("true");
    });

    // FTU-0547 (audit ml-1216): the release flip's trigger already wrote "Payout released" for this Helpr, so the run
    // adds its fee note to that row and writes no second "Payout sent" (the jobs train's JOB-308 code, its words).
    // @mutate supabase/functions/process-scheduled-payouts/index.ts |             toldByTrigger = true; | 
    it("FTU-0547: one payout notice; the setup fee clause goes on the trigger's Payout released row", async () => {
      seedPayableJob(scenario);
      scenario.reads.notifications = { rows: [{ id: "n-released", message: 'Your $86.00 pay for "Mow" is on its way to your bank. It lands on your usual payout schedule.' }] };
      const fn = await load();
      const res = await fn.fetch(fn.request({ headers: { Authorization: `Bearer ${CRON_SECRET}` }, body: {} }));
      expect(res.status).toBe(200);
      const notes = scenario.writes.filter((w) => w.table === "notifications");
      expect(notes.filter((w) => w.op === "insert" && JSON.stringify(w.payload).includes("Payout sent"))).toEqual([]);
      const upd = notes.find((w) => w.op === "update");
      expect((upd?.payload as { message?: string }).message).toBe(
        'Your $86.00 pay for "Mow" is on its way to your bank. It lands on your usual payout schedule. Note: one-time $2.00 account setup fee deducted.',
      );
    });

    it("takes a non-whole-dollar fee off the exact payout, once (FTU-0805)", async () => {
      seedPayableJob(scenario, { job: { urgent_fee: 19.5 } });
      scenario.reads.platform_settings = { rows: [{ onboarding_fee_cents: 230 }] };
      const fn = await load();
      const res = await fn.fetch(
        fn.request({ headers: { Authorization: `Bearer ${CRON_SECRET}` }, body: {} }),
      );
      expect(res.status).toBe(200);
      // $88 + $19.50 urgent (Q362: paid whole) = $107.50 owed − $2.30 fee =
      // $105.20, sent to the cent.
      const transferArg = stripeMock.transfers.create.mock.calls[0][0] as Record<string, unknown>;
      expect(transferArg.amount).toBe(10520);
      // Q1520: the ledger row records the $2.30 fee and nothing rounded off.
      // @mutate supabase/functions/process-scheduled-payouts/index.ts |             ...payoutWithheldMetadata(unroundedPayoutCents, owesOnboardingFee ? onboardingFeeCents : 0, payoutCents, helprFaultFeeCents), |
      const withheld = { onboarding_fee_cents: 230, rounding_remainder_cents: 0 };
      const claim = scenario.writes.find((w) => w.table === "payout_transfers" && w.op === "insert");
      const settle = scenario.writes.find((w) => w.table === "payout_transfers" && w.op === "update");
      expect((claim?.payload as { metadata?: unknown } | undefined)?.metadata).toEqual(expect.objectContaining(withheld));
      expect((settle?.payload as { metadata?: unknown } | undefined)?.metadata).toEqual(expect.objectContaining(withheld));
    });

    // Owner 2026-10-30: the giveaway pays exactly $50, setup fee owed or not; an owed fee is covered from the leftover.
    // @mutate supabase/functions/process-scheduled-payouts/index.ts |             unroundedPayoutCents += onboardingFeeCents; |
    // @mutate supabase/functions/process-scheduled-payouts/index.ts |             ledgerCommissionCents -= onboardingFeeCents; |
    // @mutate supabase/functions/process-scheduled-payouts/index.ts |           owesOnboardingFee && !isGiveawayFixedPayJob(job) ? `one-time | owesOnboardingFee ? `one-time
    for (const feePaid of [false, true]) {
      it(`pays the giveaway exactly $50 and books it (onboarding_fee_paid ${feePaid})`, async () => {
        seedPayableJob(scenario, {
          job: { budget: 60, platform_fee_amount: 10, helper_fee_percent: 5, helper_fee_flat_cents: 700 },
          profile: { onboarding_fee_paid: feePaid },
        });
        const fn = await load();
        const res = await fn.fetch(fn.request({ headers: { Authorization: `Bearer ${CRON_SECRET}` }, body: {} }));
        expect(res.status).toBe(200);
        expect(stripeMock.transfers.create).toHaveBeenCalledTimes(1);
        const transferArg = stripeMock.transfers.create.mock.calls[0][0] as Record<string, unknown>;
        expect(transferArg.amount).toBe(5000);
        expect((transferArg.metadata as Record<string, unknown>).onboarding_fee_first_payout).toBe(feePaid ? "false" : "true");
        // Marked paid exactly once, by the normal claim; never touched when already paid.
        const updates = profileUpdates();
        expect(updates).toHaveLength(feePaid ? 0 : 1);
        if (!feePaid) expect((updates[0].payload as Record<string, unknown>).onboarding_fee_paid).toBe(true);
        const settle = scenario.writes.find((w) => w.table === "payout_transfers" && w.op === "update");
        expect(settle?.payload).toEqual(expect.objectContaining({
          amount_cents: 5000,
          platform_fee_cents: feePaid ? 1000 : 800,
          metadata: expect.objectContaining({ onboarding_fee_cents: feePaid ? 0 : 200, rounding_remainder_cents: 0 }),
        }));
        // The winner is told $50, and no fee was taken from it.
        const notice = scenario.writes.find((w) => w.table === "notifications" && JSON.stringify(w.payload).includes("Payout sent"));
        expect(JSON.stringify(notice?.payload)).toContain("$50 for");
        expect(JSON.stringify(notice?.payload)).not.toMatch(/setup fee/);
      });
    }

    // @mutate supabase/functions/process-scheduled-payouts/index.ts |       if (!isGiveawayFixedPayJob(job)) {\n        const take = claim.resumed |       {\n        const take = claim.resumed
    it("the giveaway: a Helpr-fault debt waits for the next payout, the transfer stays $50", async () => {
      seedPayableJob(scenario, {
        job: { budget: 60, platform_fee_amount: 10, helper_fee_percent: 5, helper_fee_flat_cents: 700 },
        profile: { onboarding_fee_paid: true },
      });
      scenario.rpc.take_helpr_fault_fee = 340;
      const fn = await load();
      await fn.fetch(fn.request({ headers: { Authorization: `Bearer ${CRON_SECRET}` }, body: {} }));
      expect((stripeMock.transfers.create.mock.calls[0][0] as { amount: number }).amount).toBe(5000);
      expect((scenario.rpcCalls ?? []).filter((c) => c.name === "take_helpr_fault_fee")).toHaveLength(0);
    });

    it("the giveaway: a failed transfer un-claims the fee, so the retry claims it once and still sends $50", async () => {
      seedPayableJob(scenario, {
        job: { budget: 60, platform_fee_amount: 10, helper_fee_percent: 5, helper_fee_flat_cents: 700 },
      });
      // A DEFINITE refusal: a timeout keeps the claim (lead 11-02).
      stripeMock.transfers.create.mockRejectedValueOnce(Object.assign(new Error("stripe refused"), { type: "StripeInvalidRequestError" }));
      const fn = await load();
      await fn.fetch(fn.request({ headers: { Authorization: `Bearer ${CRON_SECRET}` }, body: {} }));
      const updates = profileUpdates();
      expect((updates[0].payload as Record<string, unknown>).onboarding_fee_paid).toBe(true);
      expect((updates[updates.length - 1].payload as Record<string, unknown>).onboarding_fee_paid).toBe(false);
      await fn.fetch(fn.request({ headers: { Authorization: `Bearer ${CRON_SECRET}` }, body: {} }));
      const amounts = stripeMock.transfers.create.mock.calls.map((c) => (c[0] as { amount: number }).amount);
      expect(amounts).toEqual([5000, 5000]);
    });

    it("does not claim or deduct when the helper already paid the fee", async () => {
      seedPayableJob(scenario, { profile: { onboarding_fee_paid: true } });
      const fn = await load();
      const res = await fn.fetch(
        fn.request({ headers: { Authorization: `Bearer ${CRON_SECRET}` }, body: {} }),
      );
      expect(res.status).toBe(200);

      // No profiles update at all — the fee was already collected elsewhere.
      expect(profileUpdates()).toHaveLength(0);

      // Full net payout, no deduction: 100 - 12 = $88 → 8800¢.
      const transferArg = stripeMock.transfers.create.mock.calls[0][0] as Record<string, unknown>;
      expect(transferArg.amount).toBe(8800);
      expect((transferArg.metadata as Record<string, unknown>).onboarding_fee_first_payout).toBe("false");
    });

    // ── The payout CAP ────────────────────────────────────────────────────
    //
    // This cron pays MOST jobs and had no cap at all until it was added; it
    // then shipped with no test, against fixtures whose PaymentIntent carried
    // no amount. Both directions are asserted here so the guard cannot rot
    // into either a no-op or a blanket refusal.
    it("refuses the payout when the budget was raised after checkout", async () => {
      seedPayableJob(scenario, { job: { budget: 500 } });
      // Escrow still holds what the $100 session captured.
      stripeMock.paymentIntents.retrieve.mockResolvedValue({
        id: "pi_1",
        status: "succeeded",
        latest_charge: "ch_1",
        amount: 11200,
        amount_received: 11200,
      });
      const fn = await load();
      const res = await fn.fetch(
        fn.request({ headers: { Authorization: `Bearer ${CRON_SECRET}` }, body: {} }),
      );
      expect(res.status).not.toBe(200);
      const results = (await json(res)).results as Array<Record<string, unknown>>;
      expect(results[0].status).toBe("exceeds_captured_escrow");
      expect(stripeMock.transfers.create).not.toHaveBeenCalled();
    });

    it("skips under its OWN status when the captured amount cannot be established", async () => {
      seedPayableJob(scenario);
      stripeMock.paymentIntents.retrieve.mockResolvedValue({
        id: "pi_1",
        status: "succeeded",
        latest_charge: "ch_1",
      });
      const fn = await load();
      const res = await fn.fetch(
        fn.request({ headers: { Authorization: `Bearer ${CRON_SECRET}` }, body: {} }),
      );
      const results = (await json(res)).results as Array<Record<string, unknown>>;
      // Not "exceeds_captured_escrow": that would point the on-call at the
      // poster's budget for what is an integration fault.
      expect(results[0].status).toBe("escrow_amount_unverifiable");
      expect(stripeMock.transfers.create).not.toHaveBeenCalled();
    });

    it("rolls back the claim when the transfer fails so the retry re-collects the fee", async () => {
      seedPayableJob(scenario);
      // A DEFINITE refusal: a timeout keeps the claim (lead 11-02).
      stripeMock.transfers.create.mockRejectedValue(
        Object.assign(new Error("insufficient funds"), { type: "StripeInvalidRequestError" }),
      );
      const fn = await load();
      const res = await fn.fetch(
        fn.request({ headers: { Authorization: `Bearer ${CRON_SECRET}` }, body: {} }),
      );
      // Non-2xx, not 200. A cron that answers 200 on a failed run is invisible
      // to sweep_cron_http_failures — which is how auto-release-payment failed
      // a payout 83 times with nobody able to see it from the outside. The
      // defect tracker now decides the status code, so a run that could not
      // move money says so at the HTTP layer.
      expect(res.status).not.toBe(200);
      const body = await json(res);
      expect((body.results as Array<Record<string, unknown>>)[0].status).toBe("transfer_failed");

      // Two profiles updates: the claim (true), then the rollback (false + null).
      const updates = profileUpdates();
      expect(updates.length).toBeGreaterThanOrEqual(2);
      expect((updates[0].payload as Record<string, unknown>).onboarding_fee_paid).toBe(true);
      const last = updates[updates.length - 1].payload as Record<string, unknown>;
      expect(last.onboarding_fee_paid).toBe(false);
      expect(last.onboarding_fee_charged_at).toBeNull();
    });

    // Lead 2026-10-25: this cron runs hourly, and the "Payout account required"
    // notice went out on every run while the job waited (the dedupe trigger
    // looks back 10 minutes). Now once a day per job.
    it("tells a payee with no payout account once a day per job, not every hourly run", async () => {
      const notices = () => scenario.writes.filter((w) => w.table === "notifications" && (w.payload as { title?: string } | Array<{ title?: string }>) &&
        JSON.stringify(w.payload).includes("Payout account required"));
      seedPayableJob(scenario, { profile: { stripe_account_id: null } });
      scenario.reads.notifications = { rows: [], count: 0 };
      let fn = await load();
      await fn.fetch(fn.request({ headers: { Authorization: `Bearer ${CRON_SECRET}` }, body: {} }));
      expect(notices(), "first run tells them").toHaveLength(1);

      scenario.writes.length = 0;
      scenario.reads.notifications = { rows: [{ id: "n1" }], count: 1 };
      fn = await load();
      const res = await fn.fetch(fn.request({ headers: { Authorization: `Bearer ${CRON_SECRET}` }, body: {} }));
      expect((((await json(res)).results) as Array<Record<string, unknown>>)[0].status).toBe("no_connect_account");
      expect(notices(), "told already today: no second notice").toHaveLength(0);
    });

    it("does NOT claim the fee before the no-Connect-account skip (no orphaned claim)", async () => {
      seedPayableJob(scenario, { profile: { stripe_account_id: null } });
      const fn = await load();
      const res = await fn.fetch(
        fn.request({ headers: { Authorization: `Bearer ${CRON_SECRET}` }, body: {} }),
      );
      expect(res.status).toBe(200);
      const body = await json(res);
      expect((body.results as Array<Record<string, unknown>>)[0].status).toBe("no_connect_account");

      // The claim is deferred past this skip, so the flag was never flipped —
      // nothing to orphan, and the retry will still collect the $2.
      expect(profileUpdates()).toHaveLength(0);
      expect(stripeMock.transfers.create).not.toHaveBeenCalled();
    });

    it("does NOT claim the fee before the already-transferred skip", async () => {
      seedPayableJob(scenario);
      scenario.reads.payout_transfers = {
        rows: [{ stripe_transfer_id: "tr_prior", status: "paid" }],
      };
      const fn = await load();
      const res = await fn.fetch(
        fn.request({ headers: { Authorization: `Bearer ${CRON_SECRET}` }, body: {} }),
      );
      expect(res.status).toBe(200);
      const body = await json(res);
      expect((body.results as Array<Record<string, unknown>>)[0].status).toBe("already_transferred");
      expect(profileUpdates()).toHaveLength(0);
      expect(stripeMock.transfers.create).not.toHaveBeenCalled();
    });
  });

  // TC-008. "Already transferred, skip" is right about the transfer and was
  // wrong about the job: when a prior run's post-transfer flip died, every
  // subsequent run reached that skip, logged itself healthy, and left the job
  // reading 'payout_pending' with the helper already paid. Only hand-written
  // SQL could fix it.
  // Round-5 money review, HIGH: this cron and release-payout share the claim
  // row but not the idempotency key, so a claim orphaned by one and resumed by
  // the other under its own key paid the Helpr twice. Stripe is asked first.
  describe("an unrecorded transfer at Stripe", () => {
    const orphan = () => ({ id: "led-orphan", helper_id: "helper-1", stripe_transfer_id: null, status: "pending", created_at: new Date(Date.now() - 10 * 60 * 1000).toISOString() });
    const run = async () => {
      const fn = await load();
      return fn.fetch(fn.request({ headers: { Authorization: `Bearer ${CRON_SECRET}` }, body: {} }));
    };

    it("an orphaned claim + a MATCHING unrecorded transfer: adopted, no transfers.create", async () => {
      // The amount this job pays, observed from a clean run.
      seedPayableJob(scenario, { profile: { onboarding_fee_paid: true } });
      await run();
      const amount = stripeMock.transfers.create.mock.calls[0][0].amount as number;
      resetSupabaseMock(); resetStripeMock(); stripeMock.accounts.retrieve.mockResolvedValue(PAYABLE_CONNECT_ACCOUNT); resetSharedMocks();

      seedPayableJob(scenario, { profile: { onboarding_fee_paid: true } });
      scenario.reads.payout_transfers = { rows: [orphan()] };
      // release-payout's transfer (its own key) went out; its ledger stamp did not.
      stripeMock.transfers.list.mockResolvedValue({
        data: [{ id: "tr_release", amount, amount_reversed: 0, destination: "acct_helper", metadata: { job_id: "job-1", helper_id: "helper-1" } }],
      });
      await run();
      expect(stripeMock.transfers.create).not.toHaveBeenCalled();
      const settle = scenario.writes.find((w) => w.table === "payout_transfers" && w.op === "update");
      expect((settle?.payload as Record<string, unknown>)?.stripe_transfer_id).toBe("tr_release");
    });

    // Q2176: the orphan's run withheld $2 more than this run would; the ledger records what Stripe sent.
    // @mutate supabase/functions/process-scheduled-payouts/index.ts |         if (adoptedTransferId && unrecorded.kind === "adopt") payoutCents = unrecorded.amountCents; |
    it("Q2176: an adopted transfer settles the ledger with Stripe's amount, not this run's recompute", async () => {
      seedPayableJob(scenario, { profile: { onboarding_fee_paid: true } });
      await run();
      const recompute = stripeMock.transfers.create.mock.calls[0][0].amount as number;
      resetSupabaseMock(); resetStripeMock(); stripeMock.accounts.retrieve.mockResolvedValue(PAYABLE_CONNECT_ACCOUNT); resetSharedMocks();

      const sent = recompute - 200;
      seedPayableJob(scenario, { profile: { onboarding_fee_paid: true } });
      scenario.reads.payout_transfers = { rows: [{ ...orphan(), amount_cents: sent }] };
      stripeMock.transfers.list.mockResolvedValue({
        data: [{ id: "tr_release", amount: sent, amount_reversed: 0, destination: "acct_helper", metadata: { job_id: "job-1", helper_id: "helper-1" } }],
      });
      await run();
      expect(stripeMock.transfers.create).not.toHaveBeenCalled();
      const settle = scenario.writes.find((w) => w.table === "payout_transfers" && w.op === "update" && (w.payload as Record<string, unknown>)?.stripe_transfer_id === "tr_release");
      expect((settle?.payload as Record<string, unknown>)?.amount_cents).toBe(sent);
    });

    it("an orphaned claim + a NON-matching unrecorded transfer: skipped, paged, no transfers.create", async () => {
      seedPayableJob(scenario);
      scenario.reads.payout_transfers = { rows: [orphan()] };
      stripeMock.transfers.list.mockResolvedValue({
        data: [{ id: "tr_other", amount: 1, amount_reversed: 0, destination: "acct_someone_else", metadata: { job_id: "job-1" } }],
      });
      await run();
      expect(stripeMock.transfers.create).not.toHaveBeenCalled();
      expect((slackAlerts as Array<{ severity?: string }>).some((a) => a.severity === "critical")).toBe(true);
    });
  });

  describe("already-transferred heal", () => {
    it("completes the missing status flip on a single-helper job instead of skipping forever", async () => {
      seedPayableJob(scenario);
      scenario.reads.payout_transfers = {
        rows: [{ stripe_transfer_id: "tr_prior", status: "paid" }],
      };
      const fn = await load();
      const res = await fn.fetch(
        fn.request({ headers: { Authorization: `Bearer ${CRON_SECRET}` }, body: {} }),
      );
      const body = await json(res);
      const first = (body.results as Array<Record<string, unknown>>)[0];
      expect(first.status).toBe("already_transferred");
      expect(first.healed).toBe(true);
      // The load-bearing pair: no second transfer, AND the job is finished.
      expect(stripeMock.transfers.create).not.toHaveBeenCalled();
      const jobWrite = scenario.writes.find((w) => w.table === "jobs" && w.op === "update");
      expect((jobWrite?.payload as Record<string, unknown>).payment_status).toBe("released");
      // The fee columns are NOT rewritten — this path never resolved the tier,
      // and a guess would overwrite what the paid transfer was built from.
      expect(jobWrite?.payload).not.toHaveProperty("helper_fee_percent");
      expect(jobWrite?.payload).not.toHaveProperty("platform_fee_amount");
    });

    it("does NOT heal a group job — the flip there owes the whole roster", async () => {
      seedPayableJob(scenario, { job: { is_group_job: true, helpers_needed: 3 } });
      scenario.reads.payout_transfers = {
        rows: [{ stripe_transfer_id: "tr_prior", status: "paid" }],
      };
      const fn = await load();
      const res = await fn.fetch(
        fn.request({ headers: { Authorization: `Bearer ${CRON_SECRET}` }, body: {} }),
      );
      const body = await json(res);
      expect((body.results as Array<Record<string, unknown>>)[0].status).toBe("already_transferred");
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
      await fn.fetch(
        fn.request({ headers: { Authorization: `Bearer ${CRON_SECRET}` }, body: {} }),
      );
      const jobWrites = scenario.writes.filter((w) => w.table === "jobs" && w.op === "update");
      expect(jobWrites.length).toBe(4);
    }, 20000);

    it("does NOT retry a zero-row match — a refunded or charged-back job must alarm at once", async () => {
      seedPayableJob(scenario);
      scenario.writeSelectRows["jobs:update"] = [];
      const fn = await load();
      await fn.fetch(
        fn.request({ headers: { Authorization: `Bearer ${CRON_SECRET}` }, body: {} }),
      );
      const jobWrites = scenario.writes.filter((w) => w.table === "jobs" && w.op === "update");
      expect(jobWrites.length).toBe(1);
    });
  });

  // Defense in depth for OPEN.md (HIGH, d7a04acb9): a dismissed card inquiry
  // used to clear disputed_at — this cron's only dispute guard — on jobs whose
  // real hold lives off the job row. Both holds are now read here directly.
  describe("holds the job row may not show", () => {
    it("(1) refuses a job whose decided dispute has not executed, even with disputed_at cleared", async () => {
      seedPayableJob(scenario, { profile: { onboarding_fee_paid: true } });
      scenario.reads.disputes = {
        rows: [{ id: "disp-1", execution_status: "pending", payout_split: { poster: 0.5, helper: 0.5 } }],
      };
      const fn = await load();
      const res = await fn.fetch(
        fn.request({ headers: { Authorization: `Bearer ${CRON_SECRET}` }, body: {} }),
      );
      const body = await json(res);
      expect(stripeMock.transfers.create).not.toHaveBeenCalled();
      expect((body.results as Array<Record<string, unknown>>)[0].status).toBe("unsettled_dispute_hold");
      expect(scenario.writes.some((w) => w.table === "jobs" && w.op === "update")).toBe(false);
    });

    it("(2) refuses a job with a reversed transfer the per-helper ledger read does not see", async () => {
      seedPayableJob(scenario, { profile: { onboarding_fee_paid: true } });
      // The per-helper dedupe read (keyed on this helper_id) sees nothing — a
      // legacy or NULLed-helper ledger row — while the job-wide read sees the
      // reversal. Before: a second transfer went out.
      scenario.reads.payout_transfers = {
        rows: [],
        selectOverrides: [{
          includes: "helper_id",
          result: { rows: [{ id: "pt-1", status: "reversed", stripe_transfer_id: "tr_rev", helper_id: null }] },
        }],
      };
      const fn = await load();
      const res = await fn.fetch(
        fn.request({ headers: { Authorization: `Bearer ${CRON_SECRET}` }, body: {} }),
      );
      const body = await json(res);
      expect(stripeMock.transfers.create).not.toHaveBeenCalled();
      expect((body.results as Array<Record<string, unknown>>)[0].status).toBe("reversed_transfer_hold");
    });

    it("(2) a reversed transfer is never 'healed' to released — the clawback stays visible", async () => {
      seedPayableJob(scenario);
      scenario.reads.payout_transfers = {
        rows: [{ id: "pt-1", stripe_transfer_id: "tr_rev", status: "reversed", helper_id: "helper-1" }],
      };
      const fn = await load();
      await fn.fetch(
        fn.request({ headers: { Authorization: `Bearer ${CRON_SECRET}` }, body: {} }),
      );
      expect(stripeMock.transfers.create).not.toHaveBeenCalled();
      expect(scenario.writes.some((w) => w.table === "jobs" && w.op === "update")).toBe(false);
    });

    it("fails closed and records a defect when a hold cannot be read", async () => {
      seedPayableJob(scenario, { profile: { onboarding_fee_paid: true } });
      scenario.reads.disputes = { error: { message: "disputes down" } };
      const fn = await load();
      const res = await fn.fetch(
        fn.request({ headers: { Authorization: `Bearer ${CRON_SECRET}` }, body: {} }),
      );
      expect(res.status).toBe(500);
      expect(stripeMock.transfers.create).not.toHaveBeenCalled();
    });

    it("a reversal an operator cleared (reversal_cleared) does not block", async () => {
      seedPayableJob(scenario, { profile: { onboarding_fee_paid: true } });
      // The mock hands rows back whatever the filter says, so this also pins
      // that the code judges each row's status itself. (The disputes query's
      // own filter is pinned in release-payout-unsettled-dispute.test.ts.)
      scenario.reads.payout_transfers = {
        rows: [],
        selectOverrides: [{
          includes: "helper_id",
          result: { rows: [{ id: "pt-1", status: "reversal_cleared", stripe_transfer_id: "tr_old", helper_id: "helper-1" }] },
        }],
      };
      const fn = await load();
      await fn.fetch(
        fn.request({ headers: { Authorization: `Bearer ${CRON_SECRET}` }, body: {} }),
      );
      expect(stripeMock.transfers.create).toHaveBeenCalledTimes(1);
    });
  });

  // ── Q891: a Stripe id minted under the TEST key, read under the LIVE key ──
  //
  // Every job funded before prod went live (2026-09-27) holds one. Stripe
  // answers 404 resource_missing "a similar object exists in test mode". There
  // is no real money behind it, so the row is skipped with ONE structured log
  // line: never a 500, never a defect, never a page, never a transfer or a
  // ledger claim. Every other error keeps failing closed (the controls below).
  describe("Q891: a test-mode Stripe object under the live key", () => {
    let skips: ReturnType<typeof captureTestModeSkips>;
    beforeEach(() => {
      skips = captureTestModeSkips();
    });
    afterEach(() => {
      skips.restore();
    });

    const runCron = async () => {
      const fn = await load();
      return fn.fetch(fn.request({ headers: { Authorization: `Bearer ${CRON_SECRET}` }, body: {} }));
    };

    function expectNoMoneyMoved() {
      expect(stripeMock.transfers.create).not.toHaveBeenCalled();
      expect(stripeMock.refunds.create).not.toHaveBeenCalled();
      expect(scenario.writes.some((w) => w.table === "payout_transfers")).toBe(false);
      expect(profileUpdates()).toHaveLength(0);
      expect(scenario.writes.some((w) => w.table === "jobs" && w.op === "update")).toBe(false);
      // Q1220: a REAL job's hit pages one warning (a seed job's stays quiet,
      // below); nothing else is posted.
      expect((slackAlerts as Array<{ title?: string }>).map((a) => a.title)).toEqual(["Real job stuck on a Stripe test-mode object"]);
    }

    // @mutate supabase/functions/process-scheduled-payouts/index.ts | logTestObjectUnderLiveKey("process-scheduled-payouts", { job_id: job.id, object: "checkout.session", id: job.stripe_session_id }); | throw e;
    it("skips (200, no defect, no transfer, no claim) when the checkout SESSION is a test-mode object", async () => {
      seedPayableJob(scenario, { job: { stripe_payment_intent_id: null, stripe_session_id: "cs_test_old" } });
      stripeMock.checkout.sessions.retrieve.mockRejectedValue(testModeUnderLiveKey("checkout.session", "cs_test_old"));

      const res = await runCron();
      expect(res.status).toBe(200);
      const body = await json(res);
      expect(body.defects).toBe(0);
      expect(body.defectReasons).toBeUndefined();
      expect((body.results as Array<Record<string, unknown>>)[0]).toMatchObject({ job_id: "job-1", status: "skipped_test_mode_object" });
      expect(stripeMock.paymentIntents.retrieve).not.toHaveBeenCalled();
      expectNoMoneyMoved();
      expect(skips.lines()).toEqual([
        expect.objectContaining({ fn: "process-scheduled-payouts", object: "checkout.session", id: "cs_test_old", job_id: "job-1" }),
      ]);
    });

    // @mutate supabase/functions/process-scheduled-payouts/index.ts | logTestObjectUnderLiveKey("process-scheduled-payouts", { job_id: job.id, object: "payment_intent", id: paymentIntentId }); | throw e;
    it("skips (200, no defect, no transfer, no claim) when the PaymentIntent to verify is a test-mode object", async () => {
      seedPayableJob(scenario, { job: { stripe_payment_intent_id: "pi_test_old" } });
      stripeMock.paymentIntents.retrieve.mockRejectedValue(testModeUnderLiveKey("payment_intent", "pi_test_old"));

      const res = await runCron();
      expect(res.status).toBe(200);
      const body = await json(res);
      expect(body.defects).toBe(0);
      expect(body.defectReasons).toBeUndefined();
      expect((body.results as Array<Record<string, unknown>>)[0]).toMatchObject({ job_id: "job-1", status: "skipped_test_mode_object" });
      expectNoMoneyMoved();
      expect(skips.lines()).toEqual([
        expect.objectContaining({ fn: "process-scheduled-payouts", object: "payment_intent", id: "pi_test_old", job_id: "job-1" }),
      ]);
    });

    // @mutate supabase/functions/process-scheduled-payouts/index.ts | if (job.is_seed === true) return;\n        await postSlackOpsAlert({ | await postSlackOpsAlert({
    it("Q1220: a SEED job's test-mode PaymentIntent is skipped quietly (no page)", async () => {
      seedPayableJob(scenario, { job: { stripe_payment_intent_id: "pi_test_old", is_seed: true } });
      stripeMock.paymentIntents.retrieve.mockRejectedValue(testModeUnderLiveKey("payment_intent", "pi_test_old"));
      const res = await runCron();
      expect(res.status).toBe(200);
      expect(slackAlerts).toHaveLength(0);
      expect(stripeMock.transfers.create).not.toHaveBeenCalled();
    });

    // @mutate supabase/functions/process-scheduled-payouts/index.ts | await alertRealJobOnTestObject("payment_intent", paymentIntentId); |
    // @mutate supabase/functions/process-scheduled-payouts/index.ts | await alertRealJobOnTestObject("checkout.session", job.stripe_session_id); |
    it("Q1220: a REAL job's test-mode object pages one warning naming the job (session and PaymentIntent)", async () => {
      for (const which of ["session", "pi"] as const) {
        resetSupabaseMock();
        resetStripeMock(); stripeMock.accounts.retrieve.mockResolvedValue(PAYABLE_CONNECT_ACCOUNT);
        resetSharedMocks();
        if (which === "session") {
          seedPayableJob(scenario, { job: { stripe_payment_intent_id: null, stripe_session_id: "cs_test_old" } });
          stripeMock.checkout.sessions.retrieve.mockRejectedValue(testModeUnderLiveKey("checkout.session", "cs_test_old"));
        } else {
          seedPayableJob(scenario, { job: { stripe_payment_intent_id: "pi_test_old" } });
          stripeMock.paymentIntents.retrieve.mockRejectedValue(testModeUnderLiveKey("payment_intent", "pi_test_old"));
        }
        await runCron();
        const alerts = slackAlerts as Array<{ title?: string; severity?: string; fields?: Record<string, unknown> }>;
        expect(alerts, which).toHaveLength(1);
        expect(alerts[0]).toMatchObject({ severity: "warning", fields: expect.objectContaining({ job_id: "job-1" }) });
      }
    });

    it("control: any OTHER PaymentIntent verify error still fails closed (500, verify_error, no transfer, no log line)", async () => {
      seedPayableJob(scenario);
      stripeMock.paymentIntents.retrieve.mockRejectedValue(
        Object.assign(new Error("Stripe is down"), { type: "StripeAPIError", statusCode: 503 }),
      );

      const res = await runCron();
      expect(res.status).toBe(500);
      const body = await json(res);
      expect((body.results as Array<Record<string, unknown>>)[0].status).toBe("verify_error");
      expect(String((body.defectReasons as string[])[0])).toMatch(/payment verify job-1/);
      expect(stripeMock.transfers.create).not.toHaveBeenCalled();
      expect(skips.lines()).toEqual([]);
    });
  });

  // Q1210: a gift smaller than the cost is reserved and the shortfall paid by
  // card, so the escrow is gift + capture. Capping at the gift alone refused
  // every payout larger than it, so the job could never pay out.
  describe("Q1210 a job paid partly by gift and partly by card", () => {
    function seedMixed(piStatus = "succeeded") {
      // $100 budget = $50 gift + $50 card shortfall; standard 12% → $88 payout (memberships retired 2026-11-04).
      seedPayableJob(scenario, { profile: { onboarding_fee_paid: true } });
      scenario.reads.gift_cards = { rows: [{ id: "gift-1" }] };
      scenario.rpc.restore_gift_card_for_job = { outcome: "would_restore", applied_cents: 5000 };
      stripeMock.paymentIntents.retrieve.mockResolvedValue({
        id: "pi_1",
        status: piStatus,
        latest_charge: "ch_1",
        amount: 5000,
        amount_received: piStatus === "succeeded" ? 5000 : 0,
      });
    }
    const runCron = async () => {
      const fn = await load();
      return fn.fetch(fn.request({ headers: { Authorization: `Bearer ${CRON_SECRET}` }, body: {} }));
    };

    // @mutate supabase/functions/process-scheduled-payouts/index.ts | if (!isPifFunded \|\| paymentIntentId \|\| job.stripe_session_id) { | if (!isPifFunded) {
    it("pays it, capped at the card capture plus the gift, never drawn from the shortfall charge", async () => {
      seedMixed();
      const res = await runCron();
      const body = await json(res);
      expect((body.results as Array<Record<string, unknown>>)[0].status).not.toBe("exceeds_captured_escrow");
      expect(stripeMock.paymentIntents.retrieve).toHaveBeenCalledWith("pi_1", { expand: ["latest_charge.balance_transaction"] });
      expect(stripeMock.transfers.create).toHaveBeenCalledTimes(1);
      const args = stripeMock.transfers.create.mock.calls[0][0];
      expect(args.amount).toBe(8800);
      expect(args.source_transaction).toBeUndefined();
    });

    it("still refuses a payout above card + gift", async () => {
      seedMixed();
      scenario.rpc.restore_gift_card_for_job = { outcome: "would_restore", applied_cents: 3000 };
      const res = await runCron();
      const body = await json(res);
      expect((body.results as Array<Record<string, unknown>>)[0].status).toBe("exceeds_captured_escrow");
      expect(stripeMock.transfers.create).not.toHaveBeenCalled();
    });

    // Q1728: the job-site sales tax on a gift job's card leg (shortfall + tax, or tax alone) is never payout headroom.
    // @mutate supabase/functions/process-scheduled-payouts/index.ts |       const escrowValueCents = capturedCents - capturedTaxCents + giftAppliedCents; |       const escrowValueCents = capturedCents + giftAppliedCents;
    // A PaymentIntent's job-site tax metadata (built apart from the PI literal: its tax_calculation_id key made
    // fixtureSchemaContract read the PI mock as a recurring_visit_payments row).
    const siteTaxMetadata = (taxCents: number) => ({ tax_calculation_id: "taxcalc_1", job_tax_cents: String(taxCents) });
    const taxedLeg = (amount: number, taxCents: number) => stripeMock.paymentIntents.retrieve.mockResolvedValue({
      id: "pi_1", status: "succeeded", latest_charge: "ch_1", amount, amount_received: amount,
      metadata: siteTaxMetadata(taxCents),
    });
    it("Q1728: a shortfall + tax capture: the tax is not headroom (gift 3000 + card 5000 + tax 1000 < payout 8800)", async () => {
      seedMixed();
      scenario.rpc.restore_gift_card_for_job = { outcome: "would_restore", applied_cents: 3000 };
      taxedLeg(6000, 1000);
      const body = await json(await runCron());
      expect((body.results as Array<Record<string, unknown>>)[0].status).toBe("exceeds_captured_escrow");
      expect(stripeMock.transfers.create).not.toHaveBeenCalled();
    });
    it("Q1728: shortfall + tax that covers the job pays 8800, and a tax-only capture never caps it down", async () => {
      seedMixed();
      scenario.rpc.restore_gift_card_for_job = { outcome: "would_restore", applied_cents: 4000 };
      taxedLeg(6000, 1000);
      await runCron();
      expect(stripeMock.transfers.create.mock.calls[0][0].amount).toBe(8800);
    });
    // Q1728 follow-up: a legacy / fallback automatic_tax capture (no job_tax_cents): its Stripe Tax figure is no headroom.
    // @mutate supabase/functions/process-scheduled-payouts/index.ts | siteTaxCents > 0 ? siteTaxCents : await automaticTaxCentsFor(stripe, pi)); | siteTaxCents);
    it("Q1728 follow-up: an automatic_tax capture's tax is not headroom (gift 3000 + card 5000 + tax 1000 < payout 8800)", async () => {
      seedMixed();
      scenario.rpc.restore_gift_card_for_job = { outcome: "would_restore", applied_cents: 3000 };
      stripeMock.paymentIntents.retrieve.mockResolvedValue({
        id: "pi_1", status: "succeeded", latest_charge: "ch_1", amount: 6000, amount_received: 6000, metadata: {},
      });
      stripeMock.checkout.sessions.list.mockResolvedValue({ data: [{ total_details: { amount_tax: 1000 }, metadata: {} }] });
      const body = await json(await runCron());
      expect((body.results as Array<Record<string, unknown>>)[0].status).toBe("exceeds_captured_escrow");
      expect(stripeMock.transfers.create).not.toHaveBeenCalled();
    });
    it("Q1728: a tax-only capture on a fully gift-paid job pays the whole payout", async () => {
      seedMixed();
      scenario.rpc.restore_gift_card_for_job = { outcome: "would_restore", applied_cents: 10000 };
      taxedLeg(900, 900);
      await runCron();
      expect(stripeMock.transfers.create).toHaveBeenCalledTimes(1);
      expect(stripeMock.transfers.create.mock.calls[0][0].amount).toBe(8800);
    });

    // @mutate supabase/functions/process-scheduled-payouts/index.ts | if (pi.status !== "succeeded" && isPifFunded) { | if (false) {
    it("counts a not-yet-captured (held) card leg as zero instead of blocking the gift's share", async () => {
      seedMixed("requires_capture");
      scenario.rpc.restore_gift_card_for_job = { outcome: "would_restore", applied_cents: 10000 };
      await runCron();
      expect(stripeMock.transfers.create).toHaveBeenCalledTimes(1);
      expect(stripeMock.transfers.create.mock.calls[0][0].amount).toBe(8800);
    });

    // Q1975 part 2 (lead decision 11-01: 'failed' wins): a FAILED card/bank
    // leg is never paid from the gift alone; the job is skipped and ops told.
    // @mutate supabase/functions/process-scheduled-payouts/index.ts | if (isPifFunded && (pi.status === "requires_payment_method" \|\| pi.status === "canceled")) { | if (false) {
    // @mutate supabase/functions/process-scheduled-payouts/index.ts | if (isPifFunded && (pi.status === "requires_payment_method" \|\| pi.status === "canceled")) { | if (isPifFunded && pi.status === "requires_payment_method") {
    it("never pays a gift + card job whose card or bank leg FAILED from the gift alone (Q1975)", async () => {
      for (const status of ["requires_payment_method", "canceled"]) {
        resetStripeMock(); stripeMock.accounts.retrieve.mockResolvedValue(PAYABLE_CONNECT_ACCOUNT);
        resetSupabaseMock();
        resetSharedMocks();
        seedMixed(status);
        scenario.rpc.restore_gift_card_for_job = { outcome: "would_restore", applied_cents: 10000 };
        const res = await runCron();
        const body = await json(res);
        expect((body.results as Array<Record<string, unknown>>)[0].status, status).toBe("gift_job_card_leg_failed");
        expect(stripeMock.transfers.create, status).not.toHaveBeenCalled();
        expect((slackAlerts as Array<{ title?: string; kind?: string }>).some(
          (a) => a.kind === "money_at_risk" && /card or bank payment failed/.test(a.title ?? ""),
        ), status).toBe(true);
      }
    });

    it("defers (verify_error) when the card leg cannot be read, rather than capping at the gift", async () => {
      seedMixed();
      stripeMock.paymentIntents.retrieve.mockRejectedValue(new Error("stripe down"));
      const res = await runCron();
      const body = await json(res);
      expect((body.results as Array<Record<string, unknown>>)[0].status).toBe("verify_error");
      expect(stripeMock.transfers.create).not.toHaveBeenCalled();
    });

    // @mutate supabase/functions/process-scheduled-payouts/index.ts | } else if (isPifFunded) { | } else if (false) {
    it("defers (verify_error) when the shortfall SESSION cannot be read", async () => {
      seedMixed();
      scenario.reads.jobs = {
        rows: [{ ...(scenario.reads.jobs as { rows: Record<string, unknown>[] }).rows[0], stripe_payment_intent_id: null }],
      };
      stripeMock.checkout.sessions.retrieve.mockRejectedValue(new Error("stripe down"));
      const res = await runCron();
      const body = await json(res);
      expect((body.results as Array<Record<string, unknown>>)[0].status).toBe("verify_error");
      expect(stripeMock.transfers.create).not.toHaveBeenCalled();
    });
  });

  // Q1211: a full refund (or cancel) that lands after this batch read its due
  // jobs flips the job; the batch used to transfer anyway (card refunded AND
  // Helpr paid). The claim re-reads the job and stands down.
  describe("Q1211 a refund that lands during the batch", () => {
    // @mutate supabase/functions/process-scheduled-payouts/index.ts | status: claim.jobMoved ? "job_moved_on" : "already_claimed" | status: "already_claimed"
    it("does not transfer, releases its claim, and reports job_moved_on (no defect)", async () => {
      seedPayableJob(scenario, { profile: { onboarding_fee_paid: true } });
      // The batch query returned the job as payout_pending; the re-read under
      // the claim sees the refund's flip.
      (scenario.reads.jobs as { selectOverrides?: unknown[] }).selectOverrides = [
        { includes: "id, payment_status", result: { rows: [{ id: "job-1", payment_status: "refunded" }] } },
      ];
      const fn = await load();
      const res = await fn.fetch(fn.request({ headers: { Authorization: `Bearer ${CRON_SECRET}` }, body: {} }));
      const body = await json(res);
      expect(stripeMock.transfers.create).not.toHaveBeenCalled();
      expect((body.results as Array<Record<string, unknown>>)[0].status).toBe("job_moved_on");
      expect(body.defects).toBe(0);
      const release = scenario.writes.find((w) => w.table === "payout_transfers" && w.op === "update");
      expect(release?.payload).toMatchObject({ status: "canceled" });
    });
  });

  // Q1222 / Q1223: money a payout hold kept back is re-driven here, every
  // run, once the hold is released: claim rows + fixed idempotency keys.
  describe("Q1222/Q1223 re-drive of held money after the hold is released", () => {
    const HOLD = { helper_id: "helper-1", reason: "review", held_at: null, denied_at: null };
    const DAY = 86_400_000;
    const runCron = async () => {
      const fn = await load();
      return fn.fetch(fn.request({ headers: { Authorization: `Bearer ${CRON_SECRET}` }, body: {} }));
    };
    const seedNoJobs = () => {
      scenario.reads.jobs = { rows: [] };
      scenario.reads.platform_settings = { rows: [{ onboarding_fee_cents: 200 }] };
      scenario.reads.payout_transfers = { rows: [] };
      scenario.reads.chargeback_clawbacks = { rows: [] };
      scenario.reads.tip_hold_redrives = { rows: [] };
      scenario.reads.payout_holds = { rows: [] };
      scenario.reads.helpr_task_tips = { rows: [{ tip_cents: 1500, stripe_payment_intent_id: "pi_tip", payout_transfer_id: null }] };
      tipPayment(0);
    };
    // A $15.00 tip with an 80c card fee, sent whole to the Helpr as tr_tip; the hold then took all of tr_tip back.
    const tipPayment = (amount_refunded: number, feeBack = 0) => {
      stripeMock.paymentIntents.retrieve.mockResolvedValue({
        id: "pi_tip",
        status: "succeeded",
        latest_charge: { id: "ch_tip", amount: 1580, amount_refunded, transfer: "tr_tip", application_fee_amount: 80, application_fee: { id: "fee_1", amount_refunded: feeBack } },
      });
      stripeMock.transfers.retrieve.mockResolvedValue({ id: "tr_tip", amount: 1580, amount_reversed: 1580 });
    };
    const heldTip = (over: Record<string, unknown> = {}) => ({
      tip_id: "tip-1", helper_id: "helper-1", transfer_id: "tr_tip", amount_cents: 1500, status: "reversed",
      updated_at: new Date(Date.now() - 3600_000).toISOString(), created_at: new Date(Date.now() - DAY).toISOString(), ...over,
    });
    const tipUpdates = () =>
      scenario.writes.filter((w) => w.table === "tip_hold_redrives" && w.op === "update");
    const alerts = () => slackAlerts as Array<{ severity?: string; title: string; message: string }>;
    const repayReady = () => {
      scenario.reads.profiles = { rows: [{ stripe_account_id: "acct_helper" }] };
      scenario.reads.tips = { rows: [{ job_id: "job-1", amount: 15, stripe_payment_intent_id: "pi_tip" }] };
      stripeMock.transfers.list.mockResolvedValue({ data: [] });
    };

    // @mutate supabase/functions/process-scheduled-payouts/index.ts | const tipRedrive = await redriveHeldTips(stripe, supabaseAdmin, redriveStripeFor); | const tipRedrive = { repaid: 0, kept: 0, waiting: 0, defects: [] as string[] };
    // @mutate supabase/functions/_shared/heldTipRepay.ts |   const group = `tip_${r.tip_id}`; |   const group = `job_${tipRow?.job_id}`;
    it("Q1222: a reversed tip is re-paid once its Helpr's hold is gone (claim, own tip_ group, fixed key, Helpr told)", async () => {
      seedNoJobs();
      scenario.reads.tip_hold_redrives = { rows: [heldTip()] };
      repayReady();
      stripeMock.transfers.create.mockResolvedValue({ id: "tr_repay" });
      const res = await runCron();
      expect(res.status).toBe(200);
      // tip_<id>, never job_<id>: the original tip has no group, so a job_
      // transfer would be an unrecorded job payout (review of Q1222).
      expect(stripeMock.transfers.list).toHaveBeenCalledWith(expect.objectContaining({ transfer_group: "tip_tip-1" }));
      expect(stripeMock.transfers.create).toHaveBeenCalledWith(
        expect.objectContaining({ amount: 1500, destination: "acct_helper", transfer_group: "tip_tip-1", metadata: expect.objectContaining({ tip_id: "tip-1" }) }),
        { idempotencyKey: "tip-hold-repay-tip-1-1500c" },
      );
      const updates = tipUpdates().map((w) => w.payload as Record<string, unknown>);
      expect(updates[0]).toMatchObject({ status: "repaying" });
      expect(updates[updates.length - 1]).toMatchObject({ status: "repaid", repay_transfer_id: "tr_repay" });
      expect(scenario.writes.some((w) => w.table === "notifications" && (w.payload as Record<string, unknown>).user_id === "helper-1")).toBe(true);
      expect((await json(res)).heldRedrive).toMatchObject({ tips_repaid: 1 });
    });

    // A part refund lowers the row (stripe-webhook) after this run read it: the claim must miss, or the old amount is sent.
    // @mutate supabase/functions/_shared/heldTipRepay.ts | \n        .eq("amount_cents", r.amount_cents); | ;
    // @mutate supabase/functions/_shared/heldTipRepay.ts | }-${r.amount_cents}c` | }`
    it("a re-pay only claims a tip whose amount is still the one it read", async () => {
      seedNoJobs();
      scenario.reads.tip_hold_redrives = { rows: [heldTip()] };
      repayReady();
      stripeMock.transfers.create.mockResolvedValue({ id: "tr_repay" });
      await runCron();
      const claim = scenario.writes.find((w) => w.table === "tip_hold_redrives" && (w.payload as Record<string, unknown>).status === "repaying");
      expect(claim?.filters).toContainEqual(expect.objectContaining({ op: "eq", column: "amount_cents", value: 1500 }));
    });

    // A tip already sent, part refunded, and only then taken back by a hold: no refund event comes after the hold to
    // lower its row, so the re-pay itself asks Stripe what the refunds leave (plus our card fee, which Stripe collects
    // from the Helpr's own transfer and which the full reversal took from them a second time).
    // @mutate supabase/functions/_shared/heldTipRepay.ts | r.amount_cents = left.send; | void 0;
    // @mutate supabase/functions/_shared/heldTipRepay.ts | if (left.send >= r.amount_cents) return left.tipLeft; | if (left) return left.tipLeft;
    // @mutate supabase/functions/_shared/heldTipRepay.ts | paidOut, ...repayIds] | paidOut]
    // @mutate supabase/functions/_shared/heldTipRepay.ts | (sentCents ?? Infinity) / 100 | Infinity
    // @mutate supabase/functions/_shared/heldTipRepay.ts | Math.min(tipLeft, transfer.amount ?? Infinity) | transfer.amount
    // @mutate supabase/functions/_shared/tipLeftToSend.ts | left -= t.amount - (t.amount_reversed ?? 0) - feeOurs; | left -= Math.max(0, t.amount - (t.amount_reversed ?? 0) - feeOurs);
    it.each([
      ["nothing refunded: all of it", "job", 0, 0, 1580, 1500],
      ["the refund only used up the card fee", "job", 80, 0, 1580, 1500],
      ["400 refunded: 1180 of the tip is left", "job", 400, 0, 1260, 1180],
      ["400 refunded and the fee given back to them", "job", 400, 80, 1180, 1180],
      ["a delivery tip, 400 refunded", "delivery", 400, 0, 1260, null],
    ])("a held tip that was part refunded before the hold is re-paid only what is left: %s", async (_why, tip_source, refunded, feeBack, sent, told) => {
      seedNoJobs();
      scenario.reads.tip_hold_redrives = { rows: [heldTip({ tip_source, amount_cents: 1580 })] };
      repayReady();
      tipPayment(refunded, feeBack);
      stripeMock.transfers.create.mockResolvedValue({ id: "tr_repay", amount: sent });
      await runCron();
      expect(stripeMock.transfers.create).toHaveBeenCalledTimes(1);
      expect(stripeMock.transfers.create).toHaveBeenCalledWith(expect.objectContaining({ amount: sent }), { idempotencyKey: `tip-hold-repay-tip-1-${sent}c` });
      // The row says it first, pinned to the claim and to the amount it was read at.
      const lowered = tipUpdates().filter((w) => "amount_cents" in (w.payload as Record<string, unknown>));
      expect(lowered.map((w) => (w.payload as Record<string, unknown>).amount_cents)).toEqual(sent === 1580 ? [] : [sent]);
      for (const w of lowered) {
        expect(w.filters).toContainEqual(expect.objectContaining({ column: "status", value: "repaying" }));
        expect(w.filters).toContainEqual(expect.objectContaining({ column: "amount_cents", value: 1580 }));
      }
      expect(tipUpdates().pop()?.payload).toMatchObject({ status: "repaid", repay_transfer_id: "tr_repay" });
      const notices = scenario.writes.filter((w) => w.table === "notifications").map((w) => JSON.stringify(w.payload));
      expect(notices).toHaveLength(told === null ? 0 : 1);
      if (told !== null) expect(notices[0]).toContain(`tipped you $${(told / 100).toFixed(2)}"`);
    });

    // @mutate supabase/functions/_shared/heldTipRepay.ts | if (none) return null; | void 0;
    // @mutate supabase/functions/_shared/heldTipRepay.ts | none ? { status: "cancelled", failure_reason: "refunded" } | none ? { status: "reversed" }
    // @mutate supabase/functions/_shared/tipLeftToSend.ts | if (tipLeft <= 0) return { send: 0, tipLeft: 0 }; | void 0;
    it.each([
      ["nothing of the payment is left", () => tipPayment(1580)],
      ["the Helpr already holds more than what is left", () => {
        tipPayment(1000);
        stripeMock.transfers.retrieve.mockResolvedValue({ id: "tr_tip", amount: 1580, amount_reversed: 500 });
      }],
      ["an earlier re-pay they still hold uses it up", () => {
        tipPayment(1000);
        stripeMock.transfers.retrieve.mockImplementation(async (id: string) => id === "tr_r1" ? { id, amount: 700, amount_reversed: 0 }
          : id === "tr_r2" ? { id, amount: 100, amount_reversed: 100 } : { id, amount: 1580, amount_reversed: 1580 });
        stripeMock.transfers.list.mockResolvedValue({ data: [
          { id: "tr_r2", amount: 100, amount_reversed: 100, reversed: true, metadata: { type: "tip_hold_repay", tip_id: "tip-1" } },
          { id: "tr_r1", amount: 700, amount_reversed: 0, reversed: false, metadata: { type: "tip_hold_repay", tip_id: "tip-1" } },
        ] });
      }],
    ])("a held tip with nothing left to send is closed, never sent: %s", async (_why, arrange) => {
      seedNoJobs();
      scenario.reads.tip_hold_redrives = { rows: [heldTip({ amount_cents: 1580 })] };
      repayReady();
      arrange();
      stripeMock.transfers.create.mockResolvedValue({ id: "tr_repay" });
      await runCron();
      expect(stripeMock.transfers.create).not.toHaveBeenCalled();
      expect(tipUpdates().pop()?.payload).toMatchObject({ status: "cancelled" });
      expect(scenario.writes.some((w) => w.table === "notifications")).toBe(false);
    });

    // @mutate supabase/functions/_shared/heldTipRepay.ts | await backToWaiting(supabase, r.tip_id, `refunds_unread: ${message(err)}`);\n    out.defects.push(`tip ${r.tip_id}: what refunds left of it could not be read: ${message(err)}`);\n    return null; | return Infinity;
    // @mutate supabase/functions/_shared/heldTipRepay.ts | if (typeof piId !== "string" \|\| !piId \|\| !(cents > 0)) throw | if (false) throw
    it.each([
      ["Stripe cannot be asked", () => stripeMock.paymentIntents.retrieve.mockRejectedValue(new Error("no such payment"))],
      ["Stripe shows no charge", () => stripeMock.paymentIntents.retrieve.mockResolvedValue({ id: "pi_tip", status: "succeeded", latest_charge: null })],
      ["the payment has not settled", () => stripeMock.paymentIntents.retrieve.mockResolvedValue({ id: "pi_tip", status: "processing", latest_charge: { id: "ch_tip", amount: 1580, amount_refunded: 0, transfer: "tr_tip", application_fee_amount: 80 } })],
      ["the tip names no payment", () => { scenario.reads.tips = { rows: [{ job_id: "job-1", amount: 15, stripe_payment_intent_id: null }] }; }],
    ])("a held tip whose payment cannot be read waits, and nobody is asked to pay it by hand: %s", async (_why, arrange) => {
      seedNoJobs();
      scenario.reads.tip_hold_redrives = { rows: [heldTip()] };
      repayReady();
      arrange();
      stripeMock.transfers.create.mockResolvedValue({ id: "tr_repay" });
      const res = await runCron();
      expect(stripeMock.transfers.create).not.toHaveBeenCalled();
      expect(tipUpdates().pop()?.payload).toMatchObject({ status: "reversed" });
      expect(alerts().some((a) => /could not be re-paid/.test(a.title))).toBe(false);
      expect(JSON.stringify(await json(res))).toContain("what refunds left of it");
    });

    // @mutate supabase/functions/_shared/heldTipRepay.ts | if (lowerErr \|\| !lowered?.length) { | if (false) {
    // @mutate supabase/functions/_shared/heldTipRepay.ts | .eq("amount_cents", r.amount_cents).select("tip_id"); | .select("tip_id");
    it("a held tip whose lowered amount is not recorded is not sent", async () => {
      seedNoJobs();
      scenario.reads.tip_hold_redrives = { rows: [heldTip({ amount_cents: 1580 })] };
      repayReady();
      tipPayment(400);
      scenario.writeOverrides = [{ table: "tip_hold_redrives", op: "update", when: (p) => "amount_cents" in p, rows: [] }];
      stripeMock.transfers.create.mockResolvedValue({ id: "tr_repay" });
      await runCron();
      expect(stripeMock.transfers.create).not.toHaveBeenCalled();
    });

    // @mutate supabase/functions/_shared/heldTipRepay.ts | (data?.payout_transfer_id as string \| null \| undefined) ?? null | null
    it("a delivery tip counts what the Helpr still holds of its first payout, which the row no longer names", async () => {
      seedNoJobs();
      scenario.reads.tip_hold_redrives = { rows: [heldTip({ tip_source: "delivery", transfer_id: "tr_r1" })] };
      repayReady();
      scenario.reads.helpr_task_tips = { rows: [{ tip_cents: 1500, stripe_payment_intent_id: "pi_tip", payout_transfer_id: "tr_paid" }] };
      stripeMock.paymentIntents.retrieve.mockResolvedValue({ id: "pi_tip", status: "succeeded", latest_charge: { id: "ch_tip", amount: 1580, amount_refunded: 380, transfer: null } });
      stripeMock.transfers.retrieve.mockImplementation(async (id: string) => id === "tr_paid" ? { id, amount: 1500, amount_reversed: 500 } : { id, amount: 500, amount_reversed: 500 });
      stripeMock.transfers.create.mockResolvedValue({ id: "tr_repay", amount: 200 });
      await runCron();
      // 1200 of the tip is left and they hold 1000 of it.
      expect(stripeMock.transfers.create).toHaveBeenCalledWith(expect.objectContaining({ amount: 200 }), expect.anything());
    });

    // A second dispute took back only 500c of an earlier re-pay and we won it: Stripe still lists that re-pay as not
    // (fully) reversed, but the row names it as the transfer the money came back from, so the 500c is sent anew.
    // @mutate supabase/functions/_shared/heldTipRepay.ts |  && t.id !== r.transfer_id); | );
    // @mutate supabase/functions/_shared/heldTipRepay.ts | repays.slice(0, 1).find( | repays.find(
    it("a re-pay the row already took money back from is never mistaken for the new one", async () => {
      seedNoJobs();
      scenario.reads.tip_hold_redrives = { rows: [heldTip({ transfer_id: "tr_r1", amount_cents: 500 })] };
      repayReady();
      stripeMock.transfers.list.mockResolvedValue({ data: [
        { id: "tr_r1", amount: 1500, amount_reversed: 500, reversed: false, metadata: { type: "tip_hold_repay", tip_id: "tip-1" } },
      ] });
      stripeMock.transfers.create.mockResolvedValue({ id: "tr_r2", amount: 500 });
      await runCron();
      expect(stripeMock.transfers.create).toHaveBeenCalledWith(expect.objectContaining({ amount: 500 }), { idempotencyKey: "tip-hold-repay-tip-1-1-500c" });
      expect(tipUpdates().pop()?.payload).toMatchObject({ status: "repaid", repay_transfer_id: "tr_r2" });
      expect(JSON.stringify(scenario.writes.find((w) => w.table === "notifications")?.payload)).toContain("tipped you $5.00");
    });

    // Q2459: a Declutter delivery tip (helpr_task_tips, tip_source 'delivery') rides the same ledger. It has
    // no job (its Stripe mode is the Helpr's own) and its Helpr was told when it was paid, so the re-pay
    // reads no public.tips row and sends no second notice.
    // @mutate supabase/functions/_shared/heldTipRepay.ts |   if (r.tip_source === "delivery") return null; |
    // @mutate supabase/functions/_shared/heldTipRepay.ts |   if (!isDelivery) await notifyKept( |   await notifyKept(
    // @mutate supabase/functions/_shared/heldTipRepay.ts | first_repay_attempt_at, tip_source, stripe_mode, held_for") | first_repay_attempt_at, stripe_mode, held_for")
    it("Q2459: a reversed DELIVERY tip is re-paid in its own tip_ group with no job read and no second notice", async () => {
      seedNoJobs();
      scenario.reads.tip_hold_redrives = { rows: [heldTip({ tip_source: "delivery" })] };
      scenario.reads.profiles = { rows: [{ stripe_account_id: "acct_helper" }] };
      stripeMock.transfers.list.mockResolvedValue({ data: [] });
      stripeMock.transfers.create.mockResolvedValue({ id: "tr_repay" });
      const res = await runCron();
      expect(res.status).toBe(200);
      expect(stripeMock.transfers.create).toHaveBeenCalledWith(
        expect.objectContaining({ amount: 1500, destination: "acct_helper", transfer_group: "tip_tip-1", metadata: expect.objectContaining({ tip_id: "tip-1" }) }),
        { idempotencyKey: "tip-hold-repay-tip-1-1500c" },
      );
      const updates = tipUpdates().map((w) => w.payload as Record<string, unknown>);
      expect(updates[updates.length - 1]).toMatchObject({ status: "repaid", repay_transfer_id: "tr_repay" });
      expect(scenario.readQueries.some((q) => q.table === "tips")).toBe(false);
      // The mock hands back every column whatever is selected: the source must be in the projection itself.
      expect(scenario.readQueries.some((q) => q.table === "tip_hold_redrives" && /\btip_source\b/.test(q.cols))).toBe(true);
      expect(scenario.writes.some((w) => w.table === "notifications" && (w.payload as Record<string, unknown>).user_id === "helper-1")).toBe(false);
      expect((await json(res)).heldRedrive).toMatchObject({ tips_repaid: 1 });
    });

    // Lead 2026-10-23: a NEW tip re-payment waits when Stripe says the account
    // is not payable (an existing one would be adopted: no money moves).
    // @mutate supabase/functions/_shared/heldTipRepay.ts |       if (live.held) { |       if (false) {
    it("a tip re-payment to an account Stripe rejected is not sent; the row goes back to waiting", async () => {
      seedNoJobs();
      scenario.reads.tip_hold_redrives = { rows: [heldTip()] };
      repayReady();
      stripeMock.accounts.retrieve.mockResolvedValue({
        ...PAYABLE_CONNECT_ACCOUNT,
        requirements: { ...PAYABLE_CONNECT_ACCOUNT.requirements, disabled_reason: "rejected.other" },
      });
      stripeMock.transfers.create.mockResolvedValue({ id: "tr_repay" });
      await runCron();
      expect(stripeMock.transfers.create).not.toHaveBeenCalled();
      const updates = tipUpdates().map((w) => w.payload as Record<string, unknown>);
      expect(updates[updates.length - 1]).toMatchObject({ status: "reversed" });
      expect(updates.some((u) => u.status === "repaid")).toBe(false);
    });

    // Owner 2026-10-30: no money reaches an unverified Helpr. A tip held before the switch went on waits too.
    // @mutate supabase/functions/_shared/heldTipRepay.ts |       const idHold = await checkIdentityHold(supabase, r.helper_id); |       const idHold = { kind: "clear" as const };
    it("a tip re-payment to a Helpr who has not verified their ID waits: nothing sent, the row back to waiting", async () => {
      seedNoJobs();
      scenario.reads.tip_hold_redrives = { rows: [heldTip()] };
      repayReady();
      scenario.rpc.payout_waits_on_identity = true;
      stripeMock.transfers.create.mockResolvedValue({ id: "tr_repay" });
      const res = await runCron();
      expect(stripeMock.transfers.create).not.toHaveBeenCalled();
      const updates = tipUpdates().map((w) => w.payload as Record<string, unknown>);
      expect(updates[updates.length - 1]).toMatchObject({ status: "reversed", failure_reason: "identity_not_verified", first_repay_attempt_at: null });
      expect(updates.some((u) => u.status === "repaid")).toBe(false);
      expect((await json(res)).heldRedrive).toMatchObject({ tips_repaid: 0 });
    });

    it("an unreadable ID answer sends nothing and counts as a defect", async () => {
      seedNoJobs();
      scenario.reads.tip_hold_redrives = { rows: [heldTip()] };
      repayReady();
      scenario.rpcErrors = { payout_waits_on_identity: { message: "boom" } };
      stripeMock.transfers.create.mockResolvedValue({ id: "tr_repay" });
      await runCron();
      expect(stripeMock.transfers.create).not.toHaveBeenCalled();
      const updates = tipUpdates().map((w) => w.payload as Record<string, unknown>);
      expect(updates[updates.length - 1]).toMatchObject({ status: "reversed" });
    });

    it("a re-pay Stripe already holds is adopted without asking: no money moves", async () => {
      seedNoJobs();
      scenario.reads.tip_hold_redrives = { rows: [heldTip({ status: "repaying" })] };
      repayReady();
      scenario.rpc.payout_waits_on_identity = true;
      stripeMock.transfers.list.mockResolvedValue({ data: [{ id: "tr_prev", metadata: { type: "tip_hold_repay", tip_id: "tip-1" }, reversed: false }] });
      await runCron();
      expect(stripeMock.transfers.create).not.toHaveBeenCalled();
      const updates = tipUpdates().map((w) => w.payload as Record<string, unknown>);
      expect(updates[updates.length - 1]).toMatchObject({ status: "repaid", repay_transfer_id: "tr_prev" });
    });

    // @mutate supabase/functions/_shared/heldTipRepay.ts |       if (held) {\n        out.waiting++; |       if (false) {\n        out.waiting++;
    it("Q1222: a tip whose Helpr is STILL held waits: nothing moves, no page while young", async () => {
      seedNoJobs();
      scenario.reads.tip_hold_redrives = { rows: [heldTip()] };
      scenario.reads.payout_holds = { rows: [HOLD] };
      repayReady();
      stripeMock.transfers.create.mockResolvedValue({ id: "tr_repay" });
      await runCron();
      expect(stripeMock.transfers.create).not.toHaveBeenCalled();
      expect(scenario.writes.some((w) => w.table === "tip_hold_redrives")).toBe(false);
      expect(alerts().some((a) => /tip/i.test(a.title))).toBe(false);
    });

    // @mutate supabase/functions/_shared/heldTipRepay.ts |   if (!Number.isFinite(since) \|\| now - since < HELD_TIP_AGE_ALERT_MS) return; |   return;
    it("Q1222: a held tip still owed after 14 days pages a WARNING that says not to pay it by hand", async () => {
      seedNoJobs();
      scenario.reads.tip_hold_redrives = { rows: [heldTip({ created_at: new Date(Date.now() - 15 * DAY).toISOString() })] };
      scenario.reads.payout_holds = { rows: [HOLD] };
      await runCron();
      const a = alerts().find((x) => /still owed/.test(x.title));
      expect(a?.severity).toBe("warning");
      expect(a?.message).toMatch(/NOT pay it by hand/);
    });

    // @mutate supabase/functions/_shared/heldTipRepay.ts | transfer = repays.slice(0, 1).find((t) => !t.reversed && t.id !== r.transfer_id); | transfer = undefined;
    it("Q1222: a re-pay Stripe already holds (a run died after the transfer) is adopted, never sent twice", async () => {
      seedNoJobs();
      scenario.reads.tip_hold_redrives = { rows: [heldTip({ status: "repaying" })] };
      repayReady();
      stripeMock.transfers.list.mockResolvedValue({ data: [{ id: "tr_prev", metadata: { type: "tip_hold_repay", tip_id: "tip-1" }, reversed: false }] });
      await runCron();
      expect(stripeMock.transfers.create).not.toHaveBeenCalled();
      const last = tipUpdates().pop();
      expect(last?.payload).toMatchObject({ status: "repaid", repay_transfer_id: "tr_prev" });
    });

    // @mutate supabase/functions/_shared/heldTipRepay.ts |       if (!claimed \|\| claimed.length === 0) continue; // another run took it |       if (false) continue;
    it("Q1222: a claim another run took first moves nothing here", async () => {
      seedNoJobs();
      scenario.reads.tip_hold_redrives = { rows: [heldTip()] };
      // Everything a re-pay would need is there: only the lost claim stops it.
      repayReady();
      stripeMock.transfers.create.mockResolvedValue({ id: "tr_repay" });
      scenario.writeSelectRows["tip_hold_redrives:update"] = [];
      await runCron();
      expect(stripeMock.transfers.create).not.toHaveBeenCalled();
    });

    // review of Q1222: two runs that both read a row stale cannot both take it.
    // @mutate supabase/functions/_shared/heldTipRepay.ts |       if (r.status === "repaying") claimQ = claimQ.eq("updated_at", r.updated_at); |
    it("Q1222: re-taking a stale 'repaying' claim is pinned to the updated_at it was read at", async () => {
      seedNoJobs();
      const at = new Date(Date.now() - 3600_000).toISOString();
      scenario.reads.tip_hold_redrives = { rows: [heldTip({ status: "repaying", updated_at: at })] };
      repayReady();
      stripeMock.transfers.create.mockResolvedValue({ id: "tr_repay" });
      await runCron();
      const claim = tipUpdates()[0];
      expect(claim.payload).toMatchObject({ status: "repaying" });
      expect(claim.filters).toContainEqual({ op: "eq", column: "status", value: "repaying" });
      expect(claim.filters).toContainEqual({ op: "eq", column: "updated_at", value: at });
    });

    // review of Q1222: Stripe, not the row, says whether the reversal went out.
    // @mutate supabase/functions/_shared/heldTipRepay.ts |           const found = await ourReversal(await stripeForRow(), r.transfer_id, r.tip_id); |           const found = null;
    it("Q1222: a stale 'owed' row whose reversal Stripe holds becomes 'reversed' (never 'kept' with the money stranded)", async () => {
      seedNoJobs();
      scenario.reads.tip_hold_redrives = { rows: [heldTip({ status: "owed" })] };
      stripeMock.transfers.listReversals.mockResolvedValue({ data: [{ id: "trr_prev", metadata: { reason: "payout_hold", tip_id: "tip-1" } }] });
      await runCron();
      expect(stripeMock.transfers.listReversals).toHaveBeenCalledWith("tr_tip", expect.anything());
      const ups = tipUpdates().map((w) => w.payload as Record<string, unknown>);
      expect(ups.some((p) => p.status === "kept")).toBe(false);
      expect(ups).toContainEqual(expect.objectContaining({ status: "reversed", reversal_id: "trr_prev" }));
    });

    it("Q1222: a stale 'owed' row with no reversal at Stripe and the hold gone is 'kept' (the Helpr keeps the tip)", async () => {
      seedNoJobs();
      scenario.reads.tip_hold_redrives = { rows: [heldTip({ status: "owed" })] };
      await runCron();
      expect(stripeMock.transfers.createReversal).not.toHaveBeenCalled();
      expect(tipUpdates().map((w) => w.payload)).toContainEqual(expect.objectContaining({ status: "kept" }));
      // Second review (S-E): nobody told the Helpr when the tip was paid.
      expect(scenario.writes.some((w) => w.table === "notifications" && (w.payload as Record<string, unknown>).user_id === "helper-1")).toBe(true);
    });

    // Second review (S-F): the sweep's refused-reversal page names the tip, not "(sweep)".
    it("Q1222: a stale 'owed' row still held whose re-reversal Stripe refuses pages with the tip id", async () => {
      seedNoJobs();
      scenario.reads.tip_hold_redrives = { rows: [heldTip({ status: "owed" })] };
      scenario.reads.payout_holds = { rows: [HOLD] };
      stripeMock.transfers.createReversal.mockRejectedValue(Object.assign(new Error("transfer already fully reversed"), { type: "StripeInvalidRequestError" }));
      await runCron();
      const page = alerts().find((a) => /could not be pulled back/.test(a.title));
      expect(page?.message).toContain("tip-1");
      expect(page?.message).not.toContain("(sweep)");
    });

    // @mutate supabase/functions/_shared/heldTipRepay.ts |     else await ageAlert(r, now, "the Helpr has no payout account to send it to"); |     else void 0;
    it("Q1222: a Helpr with no payout account waits (back to 'reversed') and an old one pages a warning", async () => {
      seedNoJobs();
      scenario.reads.tip_hold_redrives = { rows: [heldTip({ created_at: new Date(Date.now() - 15 * DAY).toISOString() })] };
      scenario.reads.profiles = { rows: [{ stripe_account_id: null }] };
      await runCron();
      expect(stripeMock.transfers.create).not.toHaveBeenCalled();
      expect(tipUpdates().pop()?.payload).toMatchObject({ status: "reversed" });
      expect(alerts().some((a) => a.severity === "warning" && /no payout account/.test(a.message))).toBe(true);
    });

    // review of Q1222: a key reused with other parameters never fixes itself.
    // @mutate supabase/functions/_shared/heldTipRepay.ts | type === "StripeRateLimitError" \|\|\n    (typeof | type === "StripeRateLimitError" \|\| type === "StripeIdempotencyError" \|\|\n    (typeof
    it("Q1222: StripeIdempotencyError on the re-pay is final ('failed', critical page), not retried forever", async () => {
      seedNoJobs();
      scenario.reads.tip_hold_redrives = { rows: [heldTip()] };
      repayReady();
      stripeMock.transfers.create.mockRejectedValue(Object.assign(new Error("Keys for idempotent requests can only be used with the same parameters"), { type: "StripeIdempotencyError" }));
      await runCron();
      expect(tipUpdates().pop()?.payload).toMatchObject({ status: "failed" });
      expect(alerts().some((a) => a.severity === "critical" && /could not be re-paid/.test(a.title))).toBe(true);
    });

    // Q1293: the refused re-pay's 'failed' write is read; one that did not land
    // pages "mark it first" and is a defect, so a manual payment is not doubled
    // by a later run re-taking the still-'repaying' row.
    // @mutate supabase/functions/_shared/heldTipRepay.ts |     const unmarked = !!failErr \|\| !failedRows \|\| failedRows.length === 0; |     const unmarked = false;
    it("Q1293: a refused re-pay whose 'failed' write matches 0 rows pages 'mark it first' and is a defect", async () => {
      seedNoJobs();
      scenario.reads.tip_hold_redrives = { rows: [heldTip()] };
      repayReady();
      stripeMock.transfers.create.mockRejectedValue(Object.assign(new Error("account closed"), { type: "StripeInvalidRequestError" }));
      scenario.writeOverrides = [{ table: "tip_hold_redrives", op: "update", when: (p) => p.status === "failed", rows: [] }];
      const res = await runCron();
      expect(tipUpdates().pop()?.payload).toMatchObject({ status: "failed" });
      const page = alerts().find((a) => a.severity === "critical" && /NOT marked failed/.test(a.title));
      expect(page?.message).toMatch(/FIRST set that row's status to 'failed'/);
      const body = await res.json();
      expect(JSON.stringify(body)).toContain("refused re-pay not marked 'failed'");
    });

    // review of Q1222: the re-pay has no source charge, so a short balance waits.
    // @mutate supabase/functions/_shared/heldTipRepay.ts |     if (isBalanceShort(err)) { |     if (false) {
    it("Q1222: balance_insufficient on the re-pay waits (back to 'reversed'), never a final 'failed'", async () => {
      seedNoJobs();
      scenario.reads.tip_hold_redrives = { rows: [heldTip()] };
      repayReady();
      stripeMock.transfers.create.mockRejectedValue(Object.assign(new Error("Insufficient funds in Stripe account"), { type: "StripeInvalidRequestError", code: "balance_insufficient" }));
      await runCron();
      const last = tipUpdates().pop()?.payload as Record<string, unknown>;
      expect(last).toMatchObject({ status: "reversed" });
      expect(tipUpdates().some((w) => (w.payload as Record<string, unknown>).status === "failed")).toBe(false);
      expect(alerts().some((a) => a.severity === "critical")).toBe(false);
    });

    const owedRow = (over: Record<string, unknown> = {}) => ({
      id: "cb-1", dispute_id: "dp_1", job_id: "job-1", helper_id: "helper-1", original_transfer_id: "tr_1",
      stripe_account_id: "acct_helper", transfer_amount_cents: 9000, reversed_cents: 9000,
      stripe_reversal_id: "trr_1", repay_transfer_id: null, status: "reversed",
      failure_reason: "payout_hold: re-pay owed once the hold is released",
      held_repay_owed_at: new Date(Date.now() - DAY).toISOString(),
      updated_at: new Date(Date.now() - DAY).toISOString(), ...over,
    });
    const jobTitle = () => {
      scenario.reads.jobs = { rows: [], selectOverrides: [{ includes: "id, title", result: { rows: [{ id: "job-1", title: "Fence" }] } }] };
    };

    // @mutate supabase/functions/process-scheduled-payouts/index.ts | const clawbackRedrive = await redriveHeldClawbackRepays({ | const clawbackRedrive = { disputes: 0, repaidCents: 0, waiting: 0, defects: [] as string[] }; void ({
    // @mutate supabase/functions/_shared/chargebackClawback.ts |     .not("held_repay_owed_at", "is", null)\n    .in("status", ["reversed", "repay_failed", "repaying"]) |     .in("status", ["reversed", "repay_failed", "repaying"])
    // @mutate supabase/functions/_shared/chargebackClawback.ts |       if (res.rows > 0 && res.failed.length === 0 && res.held.length === 0 && res.holdErrors.length === 0 && res.balanceShort.length === 0 && res.othersOpen === 0) { |       if (false) {
    it("Q1223: a won chargeback's held re-pay runs once the hold is gone, under the webhook's own key, and the job returns to released", async () => {
      seedNoJobs();
      scenario.reads.chargeback_clawbacks = { rows: [owedRow()] };
      jobTitle();
      stripeMock.transfers.create.mockResolvedValue({ id: "tr_back" });
      const res = await runCron();
      expect(res.status).toBe(200);
      const read = scenario.readQueries.find((q) => q.table === "chargeback_clawbacks" && q.cols.includes("held_repay_owed_at"));
      expect(read?.filters).toContainEqual({ op: "not", column: "held_repay_owed_at", operator: "is", value: null });
      expect(stripeMock.transfers.create).toHaveBeenCalledWith(
        expect.objectContaining({ amount: 9000, destination: "acct_helper" }),
        { idempotencyKey: "clawback-repay-dp_1-tr_1" },
      );
      expect(scenario.writes.some((w) => w.table === "chargeback_clawbacks" && (w.payload as Record<string, unknown>).held_repay_owed_at === null)).toBe(true);
      const back = scenario.writes.find((w) => w.table === "jobs" && (w.payload as Record<string, unknown>).payment_status === "released");
      expect(back?.filters).toContainEqual({ op: "eq", column: "payment_status", value: "chargeback" });
      expect((await json(res)).heldRedrive).toMatchObject({ clawback_disputes: 1, clawback_repaid_cents: 9000 });
    });

    // Q1291: a sweep re-pay refused for a short platform balance stays owed
    // (its first owed time kept) and the job stays in chargeback.
    // @mutate supabase/functions/_shared/chargebackClawback.ts | res.holdErrors.length === 0 && res.balanceShort.length === 0 && res.othersOpen === 0) { | res.holdErrors.length === 0 && res.othersOpen === 0) {
    it("Q1291: a sweep re-pay refused for a short balance keeps the row owed and the job in chargeback", async () => {
      seedNoJobs();
      const owedAt = new Date(Date.now() - 3 * DAY).toISOString();
      scenario.reads.chargeback_clawbacks = { rows: [owedRow({ held_repay_owed_at: owedAt })] };
      jobTitle();
      stripeMock.transfers.create.mockRejectedValue(Object.assign(new Error("Your platform balance is too low"), { type: "StripeInvalidRequestError", code: "balance_insufficient" }));
      const res = await runCron();
      expect(res.status).toBe(200);
      const waits = scenario.writes.filter((w) => w.table === "chargeback_clawbacks" && (w.payload as Record<string, unknown>).status === "repay_failed");
      expect(waits).toHaveLength(1);
      expect(waits[0].payload as Record<string, unknown>).not.toHaveProperty("held_repay_owed_at");
      expect(scenario.writes.some((w) => w.table === "jobs" && (w.payload as Record<string, unknown>).payment_status === "released")).toBe(false);
      expect((slackAlerts as Array<{ severity?: string }>).some((a) => a.severity === "critical")).toBe(false);
    });

    // @mutate supabase/functions/_shared/chargebackClawback.ts |     if (r.helper_id && holds.holds.has(r.helper_id)) { |     if (false) {
    it("Q1223: still held, it waits (no transfer, no page while young)", async () => {
      seedNoJobs();
      scenario.reads.chargeback_clawbacks = { rows: [owedRow()] };
      scenario.reads.payout_holds = { rows: [HOLD] };
      jobTitle();
      stripeMock.transfers.create.mockResolvedValue({ id: "tr_back" });
      await runCron();
      expect(stripeMock.transfers.create).not.toHaveBeenCalled();
      expect(slackAlerts).toHaveLength(0);
    });

    // @mutate supabase/functions/_shared/chargebackClawback.ts |       if (Number.isFinite(since) && now - since >= HELD_REPAY_AGE_ALERT_MS) { |       if (false) {
    it("Q1223: still held after 14 days pages a WARNING that says not to pay it by hand", async () => {
      seedNoJobs();
      scenario.reads.chargeback_clawbacks = { rows: [owedRow({ held_repay_owed_at: new Date(Date.now() - 15 * DAY).toISOString() })] };
      scenario.reads.payout_holds = { rows: [HOLD] };
      await runCron();
      const a = alerts().find((x) => /still waits on a payout hold/.test(x.title));
      expect(a?.severity).toBe("warning");
      expect(a?.message).toMatch(/NOT pay it by hand/);
    });

    // review of Q1223: one held crew member no longer makes the dispute wait.
    it("Q1223: per row — a clear Helpr is re-paid while a crew-mate on the same dispute stays held", async () => {
      seedNoJobs();
      scenario.reads.chargeback_clawbacks = {
        rows: [
          owedRow(),
          owedRow({ id: "cb-2", helper_id: "helper-2", original_transfer_id: "tr_2", stripe_account_id: "acct_h2", reversed_cents: 4000, transfer_amount_cents: 4000 }),
        ],
      };
      scenario.reads.payout_holds = { rows: [HOLD] };
      jobTitle();
      stripeMock.transfers.create.mockResolvedValue({ id: "tr_back2" });
      await runCron();
      expect(stripeMock.transfers.create).toHaveBeenCalledTimes(1);
      expect(stripeMock.transfers.create).toHaveBeenCalledWith(
        expect.objectContaining({ amount: 4000, destination: "acct_h2" }),
        { idempotencyKey: "clawback-repay-dp_1-tr_2" },
      );
      // One member still waits, so the job stays 'chargeback'.
      expect(scenario.writes.some((w) => w.table === "jobs" && (w.payload as Record<string, unknown>).payment_status === "released")).toBe(false);
    });

    // review of Q1223: a run that died after the claim is picked up again.
    // @mutate supabase/functions/_shared/chargebackClawback.ts |     r.status !== "repaying" \|\| !r.updated_at \|\| now - Date.parse(r.updated_at) > STALE_REPAYING_MS); |     r.status !== "repaying");
    it("Q1223: a stale 'repaying' row (the run died after the claim) is re-driven", async () => {
      seedNoJobs();
      scenario.reads.chargeback_clawbacks = { rows: [owedRow({ status: "repaying" })] };
      jobTitle();
      stripeMock.transfers.list.mockResolvedValue({ data: [] });
      stripeMock.transfers.create.mockResolvedValue({ id: "tr_back" });
      await runCron();
      expect(stripeMock.transfers.create).toHaveBeenCalledWith(expect.anything(), { idempotencyKey: "clawback-repay-dp_1-tr_1" });
    });

    it("Q1223: a FRESH 'repaying' row belongs to a live run and is not touched", async () => {
      seedNoJobs();
      scenario.reads.chargeback_clawbacks = { rows: [owedRow({ status: "repaying", updated_at: new Date().toISOString() })] };
      jobTitle();
      stripeMock.transfers.create.mockResolvedValue({ id: "tr_back" });
      await runCron();
      expect(stripeMock.transfers.create).not.toHaveBeenCalled();
    });

    // review of Q1223: a transient failure must not erase the debt record.
    // @mutate supabase/functions/_shared/chargebackClawback.ts |       if (isTransientStripeError(err)) {\n        // held_repay_owed_at stays: the re-drive retries it. |       await clearHeldRepayOwed(supabase, row.id, logStep);\n      if (isTransientStripeError(err)) {
    // SECOND review of Q1223, MUST-1 (double pay): row A was held (owed), its
    // sibling B was REFUSED by Stripe and handed to a person ("pay it by hand").
    // When A's hold lifts the sweep must pay A only: B may already be paid.
    // @mutate supabase/functions/_shared/chargebackClawback.ts |     if (opts.owned && (!sweepRow \|\| | if (opts.owned && (false \|\|
    it("Q1223: the sweep re-pays ONLY the owed row; a refused sibling is never paid again and keeps the job in chargeback", async () => {
      seedNoJobs();
      const a = owedRow();
      const b = owedRow({
        id: "cb-2", helper_id: "helper-2", original_transfer_id: "tr_2", stripe_account_id: "acct_h2", reversed_cents: 4000,
        transfer_amount_cents: 4000, status: "repay_failed", failure_reason: "account closed", held_repay_owed_at: null,
      });
      scenario.reads.chargeback_clawbacks = { rows: [a, b], selectOverrides: [{ includes: "held_repay_owed_at", result: { rows: [a] } }] };
      jobTitle();
      stripeMock.transfers.list.mockResolvedValue({ data: [] });
      stripeMock.transfers.create.mockResolvedValue({ id: "tr_back" });
      await runCron();
      expect(stripeMock.transfers.create).toHaveBeenCalledTimes(1);
      expect(stripeMock.transfers.create).toHaveBeenCalledWith(expect.objectContaining({ destination: "acct_helper" }), expect.anything());
      expect(stripeMock.transfers.create).not.toHaveBeenCalledWith(expect.objectContaining({ destination: "acct_h2" }), expect.anything());
      expect(scenario.writes.some((w) => w.table === "jobs" && (w.payload as Record<string, unknown>).payment_status === "released")).toBe(false);
    });

    // Second review (MUST-1): the sweep's claim is pinned to what it read.
    // @mutate supabase/functions/_shared/chargebackClawback.ts |     if (row.updated_at) claimQ = claimQ.eq("updated_at", row.updated_at); |
    it("Q1223: the sweep's claim is a compare-and-set on the status AND the updated_at it read", async () => {
      seedNoJobs();
      const at = new Date(Date.now() - DAY).toISOString();
      scenario.reads.chargeback_clawbacks = { rows: [owedRow({ updated_at: at })] };
      jobTitle();
      stripeMock.transfers.create.mockResolvedValue({ id: "tr_back" });
      await runCron();
      const claim = scenario.writes.find((w) => w.table === "chargeback_clawbacks" && (w.payload as Record<string, unknown>).status === "repaying");
      expect(claim?.filters).toContainEqual({ op: "eq", column: "status", value: "reversed" });
      expect(claim?.filters).toContainEqual({ op: "eq", column: "updated_at", value: at });
      // First attempt stamped: the clock money-reconciliation measures from.
      expect((claim?.payload as Record<string, unknown>).held_repay_first_attempt_at).toEqual(expect.any(String));
    });

    // Q1295: a sweep that loses its claim to a webhook redelivery counts the
    // row as still open, so the job is not returned to 'released' this run.
    // @mutate supabase/functions/_shared/chargebackClawback.ts |       if (opts.owned) out.othersOpen++;\n      continue;\n    } |       continue;\n    }
    it("Q1295: a sweep that loses the claim leaves the job in chargeback", async () => {
      seedNoJobs();
      scenario.reads.chargeback_clawbacks = { rows: [owedRow()] };
      jobTitle();
      scenario.writeOverrides = [{ table: "chargeback_clawbacks", op: "update", when: (p) => p.status === "repaying", rows: [] }];
      stripeMock.transfers.create.mockResolvedValue({ id: "tr_back" });
      await runCron();
      expect(stripeMock.transfers.create).not.toHaveBeenCalled();
      expect(scenario.writes.some((w) => w.table === "jobs" && (w.payload as Record<string, unknown>).payment_status === "released")).toBe(false);
    });

    // Q1296: the sweep never reconciles a sibling it does not own.
    // @mutate supabase/functions/_shared/chargebackClawback.ts |       if (opts.owned && !opts.owned.has(row.id)) {\n        const inFlight | if (false) {\n        const inFlight
    it("Q1296: an in-flight sibling reversal the sweep does not own is left alone and keeps the job in chargeback", async () => {
      seedNoJobs();
      const a = owedRow();
      const b = owedRow({ id: "cb-2", helper_id: "helper-2", original_transfer_id: "tr_2", stripe_account_id: "acct_h2", status: "reversing", stripe_reversal_id: null, held_repay_owed_at: null, updated_at: new Date().toISOString() });
      scenario.reads.chargeback_clawbacks = { rows: [a, b], selectOverrides: [{ includes: "held_repay_owed_at", result: { rows: [a] } }] };
      jobTitle();
      stripeMock.transfers.listReversals.mockResolvedValue({ data: [{ id: "trr_2", amount: 9000, metadata: { dispute_id: "dp_1" } }] });
      stripeMock.transfers.create.mockResolvedValue({ id: "tr_back" });
      await runCron();
      expect(stripeMock.transfers.listReversals).not.toHaveBeenCalled();
      expect(scenario.writes.some((w) => w.table === "chargeback_clawbacks" && w.filters.some((f: { column?: string; value?: unknown }) => f.column === "id" && f.value === "cb-2"))).toBe(false);
      expect(scenario.writes.some((w) => w.table === "jobs" && (w.payload as Record<string, unknown>).payment_status === "released")).toBe(false);
    });

    // Q1296 review: a STALE 'reversing' sibling is one the webhook already
    // found never reversed; it must not pin the job in chargeback forever.
    // @mutate supabase/functions/_shared/chargebackClawback.ts |         const inFlight = row.status === "reversing" && !!row.updated_at && |         const inFlight = row.status === "reversing" &&
    it("Q1296: a STALE sibling reversal the sweep does not own does not keep the job in chargeback", async () => {
      seedNoJobs();
      const a = owedRow();
      const b = owedRow({ id: "cb-2", helper_id: "helper-2", original_transfer_id: "tr_2", stripe_account_id: "acct_h2", status: "reversing", stripe_reversal_id: null, held_repay_owed_at: null, updated_at: new Date(Date.now() - DAY).toISOString() });
      scenario.reads.chargeback_clawbacks = { rows: [a, b], selectOverrides: [{ includes: "held_repay_owed_at", result: { rows: [a] } }] };
      jobTitle();
      stripeMock.transfers.create.mockResolvedValue({ id: "tr_back" });
      await runCron();
      expect(stripeMock.transfers.listReversals).not.toHaveBeenCalled();
      expect(scenario.writes.some((w) => w.table === "jobs" && (w.payload as Record<string, unknown>).payment_status === "released")).toBe(true);
    });

    it("Q1223: a TRANSIENT re-pay failure keeps the row owed for the next run", async () => {
      seedNoJobs();
      scenario.reads.chargeback_clawbacks = { rows: [owedRow()] };
      jobTitle();
      stripeMock.transfers.create.mockRejectedValue(Object.assign(new Error("socket hang up"), { type: "StripeConnectionError" }));
      await runCron();
      expect(scenario.writes.some((w) => w.table === "chargeback_clawbacks" && (w.payload as Record<string, unknown>).held_repay_owed_at === null)).toBe(false);
    });
  });

  describe("group-job urgent split (#114)", () => {
    it("splits the urgent fee across the roster like the budget", async () => {
      // The poster is charged the urgent fee ONCE, bundled into escrow, so a
      // group job must divide it across helpers — else N helpers each collect
      // the full urgent bonus and the platform over-pays N×.
      // budget 300 / 3 helpers = $100 each; 12% commission = $12; urgent $30
      // is paid WHOLE (Q362: the poster paid its card fee on top) and splits
      // 3 ways = $10. Payout = 100 − 12 + 10 = $98 → paid 9800¢ (Q236).
      // (Fee already paid so no $2 onboarding deduction clouds the urgent math.)
      seedPayableJob(scenario, {
        job: { budget: 300, urgent_fee: 30, is_group_job: true, helpers_needed: 3 },
        profile: { onboarding_fee_paid: true },
      });
      const fn = await load();
      const res = await fn.fetch(
        fn.request({ headers: { Authorization: `Bearer ${CRON_SECRET}` }, body: {} }),
      );
      expect(res.status).toBe(200);
      const transferArg = stripeMock.transfers.create.mock.calls[0][0] as Record<string, unknown>;
      // Q362: $98 owed, paid in whole dollars (Q236).
      expect(transferArg.amount).toBe(9800);
    });
  });
});

// Proof this guard can fail: restore the legacy 10% fallback rate and every
// payout on a job with no frozen percent under-collects the platform fee
// ($4 on a $200 job) — the fallback this file's `fee fallback` block pins to 12.
// @mutate supabase/functions/process-scheduled-payouts/index.ts | job.helper_fee_percent ?? DEFAULT_TIER_FEE_PERCENT, | job.helper_fee_percent ?? 10,

// Lead 2026-10-23: Stripe rejected the platform and every connected account,
// and this sender read no live account state before its transfer. Now one live
// read must say "payable" before any claim or transfer; anything else holds.
// @mutate supabase/functions/process-scheduled-payouts/index.ts |         if (live.held) { |         if (false) {
// @mutate supabase/functions/_shared/livePayoutHold.ts |   if (holdClosesCache(gate) && i.helperId) { |   if (false) {
// @mutate supabase/functions/_shared/livePayoutHold.ts |   if (gate.kind === "cannot_verify") defects.push( |   if (false) defects.push(
// @mutate supabase/functions/_shared/livePayoutHold.ts |       ? "payout-held-platform-rejected"\n      : `payout-held-not-payable-${i.helperId ?? `account-${i.accountId}`}`, |       ? `payout-held-not-payable-${i.helperId}`\n      : `payout-held-not-payable-${i.helperId ?? `account-${i.accountId}`}`,
// @mutate supabase/functions/_shared/livePayoutGate.ts |     !isRejectedAccount(account); |     true;
// @mutate supabase/functions/_shared/livePayoutGate.ts |     if (isRejectedAccountError(e)) return { ok: false, kind: "rejected", reason: message }; |
// @mutate supabase/functions/_shared/livePayoutGate.ts |     if (isPlatformRejectedError(e)) return { ok: false, kind: "platform_rejected", reason: message }; |
// @mutate supabase/functions/_shared/livePayoutGate.ts |   return !gate.ok && (gate.kind === "rejected" \|\| gate.kind === "unusable"); |   return !gate.ok;
describe("process-scheduled-payouts: a payout is held, not attempted, unless Stripe says the account is payable", () => {
  beforeEach(() => {
    resetEnv();
    resetStripeMock();
    resetSupabaseMock();
    resetSharedMocks();
  });

  async function run() {
    const fn = await load();
    const res = await fn.fetch(fn.request({ headers: { Authorization: `Bearer ${CRON_SECRET}` }, body: {} }));
    return { res, body: await json(res) };
  }
  const heldAlert = () => (slackAlerts as Array<{ oncePerDayKey?: string; fields?: Record<string, unknown> }>)
    .find((a) => a.oncePerDayKey === "payout-held-not-payable-helper-1");

  it("a payable account is paid (the gate is not a blanket refusal)", async () => {
    seedPayableJob(scenario);
    stripeMock.accounts.retrieve.mockResolvedValue(PAYABLE_CONNECT_ACCOUNT);
    const { res, body } = await run();
    expect(res.status).toBe(200);
    expect((body.results as Array<Record<string, unknown>>)[0].status).toBe("transferred");
    expect(stripeMock.transfers.create).toHaveBeenCalledTimes(1);
    expect(heldAlert()).toBeUndefined();
  });

  it("Stripe rejected the account: no claim, no transfer, cached gate closed, ops told once a day", async () => {
    seedPayableJob(scenario);
    stripeMock.accounts.retrieve.mockResolvedValue({
      ...PAYABLE_CONNECT_ACCOUNT,
      charges_enabled: false,
      payouts_enabled: false,
      capabilities: { transfers: "inactive" },
      requirements: { ...PAYABLE_CONNECT_ACCOUNT.requirements, disabled_reason: "rejected.other" },
    });
    const { res, body } = await run();
    expect(res.status, JSON.stringify(body)).toBe(200);
    expect((body.results as Array<Record<string, unknown>>)[0]).toMatchObject({ status: "payee_not_payable", gate: "rejected" });
    expect(stripeMock.transfers.create).not.toHaveBeenCalled();
    const updates = profileUpdates();
    // The only profiles write closes the cached gate; the $2 claim never ran.
    expect(updates).toHaveLength(1);
    expect(updates[0].payload).toEqual({ stripe_charges_enabled: false, stripe_payouts_enabled: false });
    expect(updates[0].filters).toEqual(expect.arrayContaining([
      expect.objectContaining({ column: "user_id", value: "helper-1" }),
      expect.objectContaining({ column: "stripe_account_id", value: "acct_helper" }),
    ]));
    expect(heldAlert()?.fields).toMatchObject({ job_id: "job-1", gate: "rejected" });
    expect(scenario.writes.some((w) => w.table === "payout_transfers")).toBe(false);
  });

  it("flags still read enabled but Stripe rejected it: held all the same", async () => {
    seedPayableJob(scenario);
    stripeMock.accounts.retrieve.mockResolvedValue({
      ...PAYABLE_CONNECT_ACCOUNT,
      requirements: { ...PAYABLE_CONNECT_ACCOUNT.requirements, disabled_reason: "rejected.fraud" },
    });
    const { body } = await run();
    expect((body.results as Array<Record<string, unknown>>)[0]).toMatchObject({ status: "payee_not_payable", gate: "rejected" });
    expect(stripeMock.transfers.create).not.toHaveBeenCalled();
  });

  it("the read is refused with \"the account has been rejected\": held, cached gate closed", async () => {
    seedPayableJob(scenario);
    stripeMock.accounts.retrieve.mockRejectedValue(Object.assign(
      new Error("An account link cannot be created for this account because the account has been rejected."),
      { type: "StripeInvalidRequestError", statusCode: 400 },
    ));
    const { res, body } = await run();
    expect(res.status, JSON.stringify(body)).toBe(200);
    expect((body.results as Array<Record<string, unknown>>)[0]).toMatchObject({ status: "payee_not_payable", gate: "rejected" });
    expect(stripeMock.transfers.create).not.toHaveBeenCalled();
    expect(profileUpdates().map((u) => u.payload)).toEqual([{ stripe_charges_enabled: false, stripe_payouts_enabled: false }]);
  });

  it("Stripe refusing OUR platform: held, cache untouched, no defect, ONE platform alert (not per Helpr)", async () => {
    seedPayableJob(scenario);
    stripeMock.accounts.retrieve.mockRejectedValue(Object.assign(
      new Error("You cannot create new accounts because your account has been rejected."),
      { type: "StripeInvalidRequestError", statusCode: 400 },
    ));
    const { res, body } = await run();
    expect(res.status, JSON.stringify(body)).toBe(200);
    expect((body.results as Array<Record<string, unknown>>)[0]).toMatchObject({ status: "payee_not_payable", gate: "platform_rejected" });
    expect(stripeMock.transfers.create).not.toHaveBeenCalled();
    expect(profileUpdates()).toEqual([]);
    expect((slackAlerts as Array<{ oncePerDayKey?: string }>).map((a) => a.oncePerDayKey)).toContain("payout-held-platform-rejected");
    expect(heldAlert()).toBeUndefined();
  });

  it("not payable but not rejected (payouts off): held, the cache is left to the refresh (no flapping writers)", async () => {
    seedPayableJob(scenario);
    stripeMock.accounts.retrieve.mockResolvedValue({ ...PAYABLE_CONNECT_ACCOUNT, payouts_enabled: false });
    const { res, body } = await run();
    expect(res.status, JSON.stringify(body)).toBe(200);
    expect((body.results as Array<Record<string, unknown>>)[0]).toMatchObject({ status: "payee_not_payable", gate: "not_payable" });
    expect(stripeMock.transfers.create).not.toHaveBeenCalled();
    expect(profileUpdates()).toEqual([]);
    expect(heldAlert()?.fields).toMatchObject({ gate: "not_payable" });
  });

  // Q2407 (lh-silent-failure@baf9ffc31c#9): an orphaned claim whose transfer
  // Stripe already holds is adopted BEFORE the gate, as chargebackClawback
  // does: the money already went out, so the ledger records it whatever the
  // account reads now. Only a NEW transfer waits for a payable account.
  // @mutate supabase/functions/process-scheduled-payouts/index.ts |         adoptBeforeGate = peek.kind === "adopt"; |         adoptBeforeGate = false;
  // @mutate supabase/functions/process-scheduled-payouts/index.ts |         const live = adoptBeforeGate ? { held: false as const } : await holdUnlessPayable({ |         const live = await holdUnlessPayable({
  describe("Q2407 an orphaned claim whose transfer Stripe holds, on an account that reads not payable", () => {
    const orphan = (amount_cents: number) => ({ id: "led-orphan", helper_id: "helper-1", stripe_transfer_id: null, status: "pending", amount_cents, created_at: new Date(Date.now() - 10 * 60 * 1000).toISOString() });
    const notPayable = () => stripeMock.accounts.retrieve.mockResolvedValue({ ...PAYABLE_CONNECT_ACCOUNT, payouts_enabled: false });
    async function cleanAmount(): Promise<number> {
      seedPayableJob(scenario, { profile: { onboarding_fee_paid: true } });
      stripeMock.accounts.retrieve.mockResolvedValue(PAYABLE_CONNECT_ACCOUNT);
      await run();
      const amount = stripeMock.transfers.create.mock.calls[0][0].amount as number;
      resetSupabaseMock(); resetStripeMock(); resetSharedMocks();
      return amount;
    }

    it("a MATCHING unrecorded transfer is adopted into the ledger; no new transfer, no hold", async () => {
      const amount = await cleanAmount();
      seedPayableJob(scenario, { profile: { onboarding_fee_paid: true } });
      notPayable();
      scenario.reads.payout_transfers = { rows: [orphan(amount)] };
      stripeMock.transfers.list.mockResolvedValue({
        data: [{ id: "tr_release", amount, amount_reversed: 0, destination: "acct_helper", metadata: { job_id: "job-1", helper_id: "helper-1" } }],
      });
      const { body } = await run();
      expect(stripeMock.transfers.create).not.toHaveBeenCalled();
      const settle = scenario.writes.find((w) => w.table === "payout_transfers" && w.op === "update");
      expect((settle?.payload as Record<string, unknown>)?.stripe_transfer_id, JSON.stringify(body)).toBe("tr_release");
      expect((body.results as Array<Record<string, unknown>>)[0].status).not.toBe("payee_not_payable");
      expect(heldAlert()).toBeUndefined();
    });

    // FTU-0805: an attempt made in whole dollars before the deploy, picked up
    // in exact cents after it. This lane already recovers; these prove it.
    it("a claim priced in whole dollars whose transfer went out is adopted at that amount, never re-sent in exact cents (FTU-0805)", async () => {
      const amount = await cleanAmount();
      const old = amount - 37;
      seedPayableJob(scenario, { profile: { onboarding_fee_paid: true } });
      stripeMock.accounts.retrieve.mockResolvedValue(PAYABLE_CONNECT_ACCOUNT);
      scenario.reads.payout_transfers = { rows: [orphan(old)] };
      stripeMock.transfers.list.mockResolvedValue({
        data: [{ id: "tr_release", amount: old, amount_reversed: 0, destination: "acct_helper", metadata: { job_id: "job-1", helper_id: "helper-1" } }],
      });
      await run();
      expect(stripeMock.transfers.create).not.toHaveBeenCalled();
      const settle = scenario.writes.find((w) => w.table === "payout_transfers" && w.op === "update");
      expect((settle?.payload as Record<string, unknown>)?.stripe_transfer_id).toBe("tr_release");
    });

    // @mutate supabase/functions/process-scheduled-payouts/index.ts |         const idempotencyKey = failedCount > 0 |         const idempotencyKey = failedCount > 99
    it("a claim whose key was used for another amount is marked failed, and the next run pays once under a new key (FTU-0805)", async () => {
      const amount = await cleanAmount();
      const seed = (row: Record<string, unknown>) => {
        seedPayableJob(scenario, { profile: { onboarding_fee_paid: true } });
        stripeMock.accounts.retrieve.mockResolvedValue(PAYABLE_CONNECT_ACCOUNT);
        scenario.reads.payout_transfers = { rows: [row] };
        stripeMock.transfers.list.mockResolvedValue({ data: [] });
      };
      seed(orphan(amount - 37));
      stripeMock.transfers.create.mockRejectedValueOnce(Object.assign(
        new Error("Keys for idempotent requests can only be used with the same parameters"),
        { type: "StripeIdempotencyError", statusCode: 400 },
      ));
      await run();
      expect(stripeMock.transfers.create).toHaveBeenCalledTimes(1);
      const firstKey = (stripeMock.transfers.create.mock.calls[0][1] as { idempotencyKey: string }).idempotencyKey;
      expect(scenario.writes.some((w) => w.table === "payout_transfers" && (w.payload as Record<string, unknown>).status === "failed")).toBe(true);

      resetSupabaseMock(); resetStripeMock(); resetSharedMocks();
      seed({ ...orphan(amount - 37), status: "failed" });
      await run();
      expect(stripeMock.transfers.create).toHaveBeenCalledTimes(1);
      expect(stripeMock.transfers.create.mock.calls[0][0].amount).toBe(amount);
      expect((stripeMock.transfers.create.mock.calls[0][1] as { idempotencyKey: string }).idempotencyKey).toBe(`${firstKey}-r1`);
    });

    it("a NON-matching unrecorded transfer is not adopted early: the gate still holds, nothing moves", async () => {
      const amount = await cleanAmount();
      seedPayableJob(scenario, { profile: { onboarding_fee_paid: true } });
      notPayable();
      scenario.reads.payout_transfers = { rows: [orphan(amount)] };
      stripeMock.transfers.list.mockResolvedValue({
        data: [{ id: "tr_other", amount: amount + 1, amount_reversed: 0, destination: "acct_helper", metadata: { job_id: "job-1" } }],
      });
      const { body } = await run();
      expect((body.results as Array<Record<string, unknown>>)[0]).toMatchObject({ status: "payee_not_payable", gate: "not_payable" });
      expect(stripeMock.transfers.create).not.toHaveBeenCalled();
      expect(scenario.writes.some((w) => w.table === "payout_transfers")).toBe(false);
    });

    it("no orphaned claim: Stripe's transfer list is not read before the gate, and the gate holds", async () => {
      seedPayableJob(scenario, { profile: { onboarding_fee_paid: true } });
      notPayable();
      const { body } = await run();
      expect((body.results as Array<Record<string, unknown>>)[0]).toMatchObject({ status: "payee_not_payable" });
      expect(stripeMock.transfers.list).not.toHaveBeenCalled();
      expect(stripeMock.transfers.create).not.toHaveBeenCalled();
    });

    it("the transfer list fails before the gate: the gate decides (held), never read as adoptable", async () => {
      seedPayableJob(scenario, { profile: { onboarding_fee_paid: true } });
      notPayable();
      scenario.reads.payout_transfers = { rows: [orphan(9000)] };
      stripeMock.transfers.list.mockRejectedValue(new Error("stripe 503"));
      const { body } = await run();
      expect((body.results as Array<Record<string, unknown>>)[0]).toMatchObject({ status: "payee_not_payable" });
      expect(stripeMock.transfers.create).not.toHaveBeenCalled();
    });
  });

  it("a read that fails for any other reason is \"cannot verify\": held, never read as payable, a defect, the cache untouched", async () => {
    seedPayableJob(scenario);
    stripeMock.accounts.retrieve.mockRejectedValue(Object.assign(new Error("stripe 503"), { statusCode: 503 }));
    const { res, body } = await run();
    expect(res.status).toBe(500);
    expect((body.results as Array<Record<string, unknown>>)[0]).toMatchObject({ status: "payee_not_payable", gate: "cannot_verify" });
    expect(stripeMock.transfers.create).not.toHaveBeenCalled();
    expect(profileUpdates()).toEqual([]);
    expect(heldAlert()?.fields).toMatchObject({ gate: "cannot_verify" });
  });
});

// Jobs audit item 8: a payout past its day tells the Helpr, not only admins and ops.
// @mutate supabase/functions/process-scheduled-payouts/index.ts |         await tellHelprPayIsDelayed(supabaseAdmin, { helperId, job, why: "sending", source: "process-scheduled-payouts" });\n |
// @mutate supabase/functions/process-scheduled-payouts/index.ts |           await tellHelprPayIsDelayed(supabaseAdmin, { helperId, job, why: payDelayWhyForGate(live.kind), source: "process-scheduled-payouts" });\n |
// @mutate supabase/functions/_shared/payDelayNotice.ts |   if (!error && count) return;\n |
// @mutate supabase/functions/_shared/payDelayNotice.ts |   if (job.is_seed === true \|\| !payIsOverdue(job.payout_scheduled_at)) return; |   if (job.is_seed === true) return;
// @mutate supabase/functions/_shared/payDelayNotice.ts |   if (job.is_seed === true \|\| !payIsOverdue(job.payout_scheduled_at)) return; |   if (!payIsOverdue(job.payout_scheduled_at)) return;
describe("process-scheduled-payouts: a payout past its day tells the Helpr", () => {
  beforeEach(() => {
    resetEnv();
    resetStripeMock();
    resetSupabaseMock();
    resetSharedMocks();
    stripeMock.accounts.retrieve.mockResolvedValue(PAYABLE_CONNECT_ACCOUNT);
  });
  const hoursAgo = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString();
  const delayNotices = () => scenario.writes
    .filter((w) => w.table === "notifications" && w.op === "insert")
    .flatMap((w) => (Array.isArray(w.payload) ? w.payload : [w.payload]) as Record<string, unknown>[])
    .filter((n) => n.title === "Your pay is delayed");
  const runCron = async () => {
    const fn = await load();
    await fn.fetch(fn.request({ headers: { Authorization: `Bearer ${CRON_SECRET}` }, body: {} }));
  };
  const transferFails = () => stripeMock.transfers.create.mockRejectedValue(
    Object.assign(new Error("insufficient funds"), { type: "StripeError" }),
  );
  const accountNotPayable = () => stripeMock.accounts.retrieve.mockResolvedValue({
    ...PAYABLE_CONNECT_ACCOUNT, payouts_enabled: false, capabilities: { transfers: "inactive" },
  });

  it("a failed transfer: told, with no job for them to do", async () => {
    seedPayableJob(scenario, { job: { payout_scheduled_at: hoursAgo(13) } });
    transferFails();
    await runCron();
    expect(delayNotices()).toHaveLength(1);
    expect(delayNotices()[0]).toMatchObject({ user_id: "helper-1", job_id: "job-1", type: "financial_alerts", link: "/jobs?job=job-1" });
    expect(String(delayNotices()[0].message)).toMatch(/couldn't send it\. You don't need to do anything/);
  });

  it("an account Stripe won't pay: told where to look", async () => {
    seedPayableJob(scenario, { job: { payout_scheduled_at: hoursAgo(13) } });
    accountNotPayable();
    await runCron();
    expect(stripeMock.transfers.create).not.toHaveBeenCalled();
    expect(delayNotices()).toHaveLength(1);
    expect(delayNotices()[0]).toMatchObject({ link: "/profile?tab=payment" });
    expect(String(delayNotices()[0].message)).toMatch(/payout account can't receive money/);
  });

  // Q2497: every other exit of ours that leaves the job payout_pending tells the Helpr too.
  // @mutate supabase/functions/process-scheduled-payouts/index.ts |        if (!r.job_id \|\| !r.status \|\| told.has(r.job_id) \|\| !PAY_DELAY_SENDING_STATUSES.has(r.status)) continue; |        continue;
  // @mutate supabase/functions/process-scheduled-payouts/index.ts |        if (!job \|\| job.is_group_job === true \|\| !job.helper_id) continue; |        if (!job \|\| !job.is_group_job) continue;
  it("a ledger the cron cannot read (or any other exit of ours): told once, the same words (Q2497)", async () => {
    seedPayableJob(scenario, { job: { payout_scheduled_at: hoursAgo(13) } });
    scenario.reads.payout_transfers = { rows: [], error: { message: "connection reset" } };
    await runCron();
    expect(stripeMock.transfers.create).not.toHaveBeenCalled();
    expect(delayNotices()).toHaveLength(1);
    expect(delayNotices()[0]).toMatchObject({ user_id: "helper-1", job_id: "job-1", link: "/jobs?job=job-1" });
    expect(String(delayNotices()[0].message)).toMatch(/couldn't send it\. You don't need to do anything/);
  });

  it("an exit of ours inside the grace says nothing yet (Q2497)", async () => {
    seedPayableJob(scenario, { job: { payout_scheduled_at: hoursAgo(2) } });
    scenario.reads.payout_transfers = { rows: [], error: { message: "connection reset" } };
    await runCron();
    expect(delayNotices()).toEqual([]);
  });

  it("a blip the next run can fix says nothing yet", async () => {
    seedPayableJob(scenario, { job: { payout_scheduled_at: hoursAgo(2) } });
    transferFails();
    await runCron();
    expect(delayNotices()).toEqual([]);
  });

  it("once a day per job, while the cron retries hourly", async () => {
    seedPayableJob(scenario, { job: { payout_scheduled_at: hoursAgo(13) } });
    transferFails();
    scenario.reads.notifications = { rows: [], count: 1 };
    await runCron();
    expect(delayNotices()).toEqual([]);
  });

  it("test jobs tell nobody", async () => {
    seedPayableJob(scenario, { job: { payout_scheduled_at: hoursAgo(13), is_seed: true } });
    transferFails();
    await runCron();
    expect(delayNotices()).toEqual([]);
  });

  it("a payout that goes through says nothing", async () => {
    seedPayableJob(scenario, { job: { payout_scheduled_at: hoursAgo(13) } });
    await runCron();
    expect(stripeMock.transfers.create).toHaveBeenCalledTimes(1);
    expect(delayNotices()).toEqual([]);
  });
});
