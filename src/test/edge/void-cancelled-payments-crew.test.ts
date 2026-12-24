/**
 * A crew has no lead (docs/OPEN.md Q407): a late poster cancellation of a group
 * job pays EVERY hired member their own share of the fee, one Stripe transfer
 * each, from the server-owned crew_cancellation_fee_shares ledger that
 * poster_cancel_job writes (20260925154606). Before, the whole fee went to
 * jobs.helper_id, the crew's "lead", and the other members got nothing.
 *
 * Money-path properties proved here, on the REAL function source:
 *   - one transfer per member, each with its own idempotency key;
 *   - a share already marked paid is never paid again;
 *   - a member Stripe already shows a fee transfer for is never paid again (the
 *     ledger is repaired instead);
 *   - a share that does not match its recomputation moves NO money (F-MONEY-32);
 *   - an unreadable ledger moves no money.
 */
import { describe, it, expect, beforeEach } from "vitest";
import { loadEdgeFunction, type EdgeHarness } from "./harness";
import { setEnv, resetEnv } from "./mocks/deno-runtime";
import { stripeMock, resetStripeMock, PAYABLE_CONNECT_ACCOUNT } from "./mocks/stripe";
import { scenario, resetSupabaseMock } from "./mocks/supabase";
import { resetSharedMocks, slackAlerts } from "./mocks/shared";
import { testModeUnderLiveKey, captureTestModeSkips } from "../helpers/testModeUnderLiveKey";

const CRON_SECRET = "cron-secret-void-crew";

async function load(): Promise<EdgeHarness> {
  setEnv({
    SUPABASE_URL: "https://x.supabase.co",
    SUPABASE_ANON_KEY: "anon-key",
    SUPABASE_SERVICE_ROLE_KEY: "service-key",
    STRIPE_SECRET_KEY: "sk_test_void",
    CRON_SECRET,
  });
  return loadEdgeFunction("void-cancelled-payments");
}

const cronReq = () =>
  new Request("https://x/functions/v1/void-cancelled-payments", {
    method: "POST",
    headers: { Authorization: `Bearer ${CRON_SECRET}` },
  });

const MEMBERS = ["member-a", "member-b", "member-c"];

/**
 * $300 crew of 3, cancelled 1 hour before a 10:00 Central start: the 50% tier,
 * so each confirmed member's share is $300 * 50% / 3 = $50.00.
 */
function seedCancelledCrew(shares: Array<Record<string, unknown>> = MEMBERS.map((m, i) => ({
  id: `share-${i + 1}`, helper_id: m, committed: true, share_basis_cents: 10000, share_amount: "50.00", status: "pending", stripe_transfer_id: null,
}))) {
  scenario.reads.jobs = {
    selectOverrides: [
      {
        includes: "cancellation_fee",
        result: {
          rows: [{
            id: "job-crew",
            title: "Move a piano",
            stripe_session_id: null,
            stripe_payment_intent_id: "pi_crew",
            budget: 300,
            customer_fee_amount: 30,
            cancellation_fee: 150,
            date_needed: "2024-06-25",
            start_time: "10:00:00",
            cancelled_at: "2024-06-25T14:00:00Z",
            helper_id: null,
            helper_confirmed_at: null,
            customer_id: "poster-1",
            helper_fee_percent: 10,
            is_group_job: true,
            helpers_needed: 3,
          }],
        },
      },
    ],
    rows: [],
  };
  scenario.reads.crew_cancellation_fee_shares = { rows: shares };
  scenario.reads.profiles = { rows: [{ stripe_account_id: "acct_member", subscription_tier: null }] };
  stripeMock.paymentIntents.retrieve.mockResolvedValue({
    id: "pi_crew", status: "succeeded", amount: 33000, amount_received: 33000, latest_charge: "ch_crew",
  });
  stripeMock.refunds.create.mockResolvedValue({ id: "re_crew", amount: 15000 });
  stripeMock.transfers.create.mockImplementation(async (params: { metadata: { helper_id: string } }) => ({
    id: `tr_${params.metadata.helper_id}`,
  }));
}

const feeTransfers = () =>
  stripeMock.transfers.create.mock.calls.map(([params, opts]) => ({
    helper: (params as { metadata: { helper_id: string } }).metadata.helper_id,
    cents: (params as { amount: number }).amount,
    key: (opts as { idempotencyKey: string }).idempotencyKey,
  }));
const ledgerFlips = () =>
  scenario.writes
    .filter((w) => w.table === "crew_cancellation_fee_shares" && w.op === "update")
    .map((w) => w.payload as Record<string, unknown>);

describe("void-cancelled-payments — a crew's cancellation fee is split, one transfer per member", () => {
  beforeEach(() => {
    resetEnv();
    resetSupabaseMock();
    resetStripeMock(); stripeMock.accounts.retrieve.mockResolvedValue(PAYABLE_CONNECT_ACCOUNT);
    resetSharedMocks();
  });

  // @mutate supabase/functions/void-cancelled-payments/index.ts | crewShares ? payCrewCancellationFees(job, crewShares, pi, stripe) : payHelperCancellationFee(job, fee, pi, singleFeePercent, stripe) | payHelperCancellationFee(job, fee, pi, singleFeePercent, stripe)
  // @mutate supabase/functions/void-cancelled-payments/index.ts | (!e.code && /relation "[^"]*crew_cancellation_fee_shares[^"]*" does not exist | /does not exist/i.test(e.message ?? "") \|\| (!e.code && /relation "[^"]*crew_cancellation_fee_shares[^"]*" does not exist
  it("pays every member their own $50.00 share (minus commission) with its own idempotency key, and marks each paid", async () => {
    seedCancelledCrew();
    // Commission is each member's LIVE tier (getHelperFeePercent), as on the
    // single path: no subscription is the free tier, 12%, so $50.00 -> $44.00.
    const h = await load();
    await h.fetch(cronReq());
    expect(feeTransfers()).toEqual(
      MEMBERS.map((m) => ({ helper: m, cents: 4400, key: `cancel-fee-job-crew-${m}` })),
    );
    expect(ledgerFlips().map((p) => [p.status, p.stripe_transfer_id])).toEqual(
      MEMBERS.map((m) => ["paid", `tr_${m}`]),
    );
    // The poster keeps getting everything but the $150 fee and the service fee.
    expect(stripeMock.refunds.create).toHaveBeenCalledWith(
      { payment_intent: "pi_crew", amount: 33000 - 15000 - 3000 },
      { idempotencyKey: "cancel-refund-job-crew" },
    );
  });

  // Q1358: a member whose tier read FAILS is skipped this run (Part D retries
  // the share), never paid at the fallback rate; the others are still paid.
  // @mutate supabase/functions/void-cancelled-payments/index.ts |         if (!shareFeeRead.ok) { |         if (false) {
  it("a failed tier read pays no member at the fallback rate this run (Q1358)", async () => {
    seedCancelledCrew();
    scenario.reads.profiles = {
      rows: [{ stripe_account_id: "acct_member", subscription_tier: null }],
      selectOverrides: [{ includes: "subscription_tier", result: { error: { message: "tier read boom" } } }],
    };
    const h = await load();
    await h.fetch(cronReq());
    expect(feeTransfers()).toEqual([]);
    expect(ledgerFlips()).toEqual([]);
  });

  // @mutate supabase/functions/void-cancelled-payments/index.ts | const owed = shares.filter((s) => Number(s.share_amount ?? 0) > 0 && s.status !== "paid" && s.status !== "void"); | const owed = shares.filter((s) => Number(s.share_amount ?? 0) > 0 && s.status !== "void");
  it("never pays a share the ledger already marks paid", async () => {
    seedCancelledCrew(MEMBERS.map((m, i) => ({
      id: `share-${i + 1}`, helper_id: m, committed: true, share_basis_cents: 10000, share_amount: "50.00",
      status: i === 0 ? "paid" : "pending", stripe_transfer_id: i === 0 ? "tr_earlier" : null,
    })));
    const h = await load();
    await h.fetch(cronReq());
    expect(feeTransfers().map((t) => t.helper)).toEqual(["member-b", "member-c"]);
  });

  // @mutate supabase/functions/void-cancelled-payments/index.ts | const existing = priorByHelper.get(share.helper_id); | const existing = undefined;
  it("never pays a member Stripe already shows a fee transfer for; repairs the ledger instead", async () => {
    seedCancelledCrew();
    stripeMock.transfers.list.mockResolvedValue({
      data: [{ id: "tr_seen", amount: 4500, amount_reversed: 0, reversed: false, metadata: { job_id: "job-crew", helper_id: "member-a", type: "cancellation_fee" } }],
    });
    const h = await load();
    await h.fetch(cronReq());
    expect(feeTransfers().map((t) => t.helper)).toEqual(["member-b", "member-c"]);
    expect(ledgerFlips()[0]).toEqual(expect.objectContaining({ status: "paid", stripe_transfer_id: "tr_seen" }));
  });

  it("sends nothing when Stripe's transfer list is cut off", async () => {
    seedCancelledCrew();
    stripeMock.transfers.list.mockResolvedValue({ data: [], has_more: true });
    const h = await load();
    await h.fetch(cronReq());
    expect(stripeMock.transfers.list).toHaveBeenCalled();
    expect(stripeMock.transfers.create).not.toHaveBeenCalled();
    expect(ledgerFlips().filter((f) => (f as { status?: string }).status === "paid")).toHaveLength(0);
  });

  // @mutate supabase/functions/void-cancelled-payments/index.ts | if (priced.mismatch) { | if (false) {
  it("a share that does not match its recomputation moves NO money and pages critical", async () => {
    seedCancelledCrew(MEMBERS.map((m, i) => ({
      id: `share-${i + 1}`, helper_id: m, committed: true, share_basis_cents: 10000, share_amount: i === 2 ? "99.00" : "50.00", status: "pending", stripe_transfer_id: null,
    })));
    const h = await load();
    await h.fetch(cronReq());
    expect(stripeMock.refunds.create).not.toHaveBeenCalled();
    expect(stripeMock.transfers.create).not.toHaveBeenCalled();
    expect(scenario.writes.filter((w) => w.table === "jobs")).toHaveLength(0);
    expect((slackAlerts as Array<{ title?: string; severity?: string }>).some(
      (a) => a.title === "Crew cancellation-fee share does not match its price" && a.severity === "critical",
    )).toBe(true);
  });

  // Lead 2026-10-23: a member whose account Stripe rejected is not paid; the rest are.
  // @mutate supabase/functions/void-cancelled-payments/index.ts |         if (shareLive.held) { |         if (false) {
  it("a crew member whose account Stripe rejected is not paid their share; the rest are", async () => {
    seedCancelledCrew(MEMBERS.map((m, i) => ({
      id: `share-${i + 1}`, helper_id: m, committed: true, share_basis_cents: 10000, share_amount: "50.00", status: "pending", stripe_transfer_id: null,
    })));
    (scenario.reads.profiles as { eqOverrides?: unknown[] }).eqOverrides = [
      { column: "user_id", value: "member-c", result: { rows: [{ stripe_account_id: "acct_rejected", subscription_tier: null }] } },
    ];
    stripeMock.accounts.retrieve.mockImplementation(async (id: string) => id === "acct_rejected"
      ? { ...PAYABLE_CONNECT_ACCOUNT, id, requirements: { ...PAYABLE_CONNECT_ACCOUNT.requirements, disabled_reason: "rejected.other" } }
      : { ...PAYABLE_CONNECT_ACCOUNT, id });
    const h = await load();
    await h.fetch(cronReq());
    expect(feeTransfers().map((t) => t.helper)).toEqual(["member-a", "member-b"]);
  });

  it("a member recorded as not committed (the owner rule flipped) gets a $0 share, not paid; the rest still are", async () => {
    seedCancelledCrew(MEMBERS.map((m, i) => ({
      id: `share-${i + 1}`, helper_id: m, committed: i !== 2, share_basis_cents: 10000, share_amount: i === 2 ? "0.00" : "50.00", status: "pending", stripe_transfer_id: null,
    })));
    const h = await load();
    await h.fetch(cronReq());
    expect(feeTransfers().map((t) => t.helper)).toEqual(["member-a", "member-b"]);
    expect(stripeMock.refunds.create).toHaveBeenCalledWith(
      { payment_intent: "pi_crew", amount: 33000 - 10000 - 3000 },
      { idempotencyKey: "cancel-refund-job-crew" },
    );
  });

  // @mutate supabase/functions/_shared/crewShares.ts | if (basisTotal > budgetCents) { | if (false) {
  it("shares whose frozen bases add up to more than the budget move NO money", async () => {
    seedCancelledCrew(MEMBERS.map((m, i) => ({
      id: `share-${i + 1}`, helper_id: m, committed: true, share_basis_cents: 20000, share_amount: "100.00", status: "pending", stripe_transfer_id: null,
    })));
    const h = await load();
    await h.fetch(cronReq());
    expect(stripeMock.refunds.create).not.toHaveBeenCalled();
    expect(stripeMock.transfers.create).not.toHaveBeenCalled();
  });

  // @mutate supabase/functions/void-cancelled-payments/index.ts | if (job.is_group_job && !job.helper_id) { | if (job.is_group_job) {
  it("a crew cancelled before the no-lead migration (lead in helper_id, no ledger) settles on the single path, as deployed", async () => {
    seedCancelledCrew([]);
    const jobs = scenario.reads.jobs as { selectOverrides: Array<{ result: { rows: Array<Record<string, unknown>> } }> };
    Object.assign(jobs.selectOverrides[0].result.rows[0], { helper_id: "old-lead", helper_confirmed_at: "2024-06-24T12:00:00Z", budget: 300 });
    // The single path claims a cancellation_fee_transfers row first (LOW-2).
    scenario.writeSelectRows["cancellation_fee_transfers:insert"] = [{
      id: "fee-legacy", status: "pending", stripe_transfer_id: null, created_at: new Date().toISOString(),
      fee_amount: 150, commission_percent: 12, platform_cut: 18, helper_amount: 132,
    }];
    const h = await load();
    await h.fetch(cronReq());
    // 50% of $300 to the lead, one transfer with the single path's key.
    expect(stripeMock.transfers.create).toHaveBeenCalledTimes(1);
    expect(stripeMock.transfers.create.mock.calls[0][1]).toEqual({ idempotencyKey: "cancel-fee-fee-legacy" });
  });

  // Lead 2026-10-23: the single path's cancellation fee waits, like a payout
  // hold, when Stripe says the Helpr's account is not payable.
  // @mutate supabase/functions/void-cancelled-payments/index.ts |       if (feeLive.held) { |       if (false) {
  it("the single path's cancellation fee to an account Stripe rejected is not sent", async () => {
    seedCancelledCrew([]);
    const jobs = scenario.reads.jobs as { selectOverrides: Array<{ result: { rows: Array<Record<string, unknown>> } }> };
    Object.assign(jobs.selectOverrides[0].result.rows[0], { helper_id: "old-lead", helper_confirmed_at: "2024-06-24T12:00:00Z", budget: 300 });
    scenario.writeSelectRows["cancellation_fee_transfers:insert"] = [{
      id: "fee-legacy", status: "pending", stripe_transfer_id: null, created_at: new Date().toISOString(),
      fee_amount: 150, commission_percent: 12, platform_cut: 18, helper_amount: 132,
    }];
    stripeMock.accounts.retrieve.mockResolvedValue({
      ...PAYABLE_CONNECT_ACCOUNT,
      requirements: { ...PAYABLE_CONNECT_ACCOUNT.requirements, disabled_reason: "rejected.other" },
    });
    const h = await load();
    await h.fetch(cronReq());
    expect(stripeMock.transfers.create).not.toHaveBeenCalled();
  });

  // @mutate supabase/functions/void-cancelled-payments/index.ts | .in("status", ["pending", "failed"]) | .in("status", ["pending"])
  it("Part D retries a FAILED share on a crew job that already settled, without paging again", async () => {
    scenario.reads.jobs = {
      selectOverrides: [
        { includes: "cancellation_fee,", result: { rows: [] } },
        { includes: "cancellation_fee_status", result: { rows: [{ id: "job-crew", title: "Move a piano", helper_fee_percent: 10, payment_status: "refunded", cancellation_fee_status: "charged", stripe_payment_intent_id: "pi_crew" }] } },
      ],
      rows: [],
    };
    scenario.reads.crew_cancellation_fee_shares = {
      rows: [{ id: "share-2", job_id: "job-crew", helper_id: "member-b", committed: true, share_basis_cents: 10000, share_amount: "50.00", status: "failed", stripe_transfer_id: null }],
    };
    scenario.reads.profiles = { rows: [{ stripe_account_id: "acct_member", subscription_tier: null }] };
    stripeMock.paymentIntents.retrieve.mockResolvedValue({ id: "pi_crew", status: "succeeded", latest_charge: "ch_crew" });
    stripeMock.transfers.create.mockImplementation(async (params: { metadata: { helper_id: string } }) => ({ id: `tr_${params.metadata.helper_id}` }));
    const h = await load();
    await h.fetch(cronReq());
    // A FAILED share's retry is salted with the hour (Q1381): a new attempt, not Stripe's replay of the failure.
    // @mutate supabase/functions/void-cancelled-payments/index.ts | feeTransferIdempotencyKey(`cancel-fee-${job.id}-${share.helper_id}`, share.status === "failed"), | `cancel-fee-${job.id}-${share.helper_id}`,
    expect(feeTransfers()).toEqual([{ helper: "member-b", cents: 4400, key: expect.stringMatching(/^cancel-fee-job-crew-member-b-h\d+$/) }]);
    expect(ledgerFlips()[0]).toEqual(expect.objectContaining({ status: "paid", stripe_transfer_id: "tr_member-b" }));
    // The sweep asks for FAILED shares as well as pending ones.
    const sweep = (scenario.readQueries ?? []).find(
      (q) => q.table === "crew_cancellation_fee_shares" && q.filters.some((f) => f.column === "status"),
    );
    expect(sweep?.filters.find((f) => f.column === "status")?.value).toEqual(["pending", "failed"]);
    expect(slackAlerts).toHaveLength(0);
  });

  // Q1415 (c), lead 11-03: a poster's open ban review holds only the poster's refund. A crew share retry pays a
  // Helpr, so it still goes out for a poster under review.
  // @mutate supabase/functions/void-cancelled-payments/index.ts |     const refundsPoster = (j: any) => j.crew_share_retry !== true && j.fee_transfer_retry !== true; |     const refundsPoster = (_j: any) => true;
  it("a crew share retry still pays the Helpr while the poster is under ban review (Q1415 c)", async () => {
    scenario.reads.jobs = {
      selectOverrides: [
        { includes: "cancellation_fee,", result: { rows: [] } },
        { includes: "cancellation_fee_status", result: { rows: [{ id: "job-crew", title: "Move a piano", helper_fee_percent: 10, payment_status: "refunded", cancellation_fee_status: "charged", stripe_payment_intent_id: "pi_crew", customer_id: "poster-under-review" }] } },
      ],
      rows: [],
    };
    scenario.reads.ban_settlement_queue = { rows: [{ user_id: "poster-under-review" }] };
    scenario.reads.crew_cancellation_fee_shares = {
      rows: [{ id: "share-2", job_id: "job-crew", helper_id: "member-b", committed: true, share_basis_cents: 10000, share_amount: "50.00", status: "failed", stripe_transfer_id: null }],
    };
    scenario.reads.profiles = { rows: [{ stripe_account_id: "acct_member", subscription_tier: null }] };
    stripeMock.paymentIntents.retrieve.mockResolvedValue({ id: "pi_crew", status: "succeeded", latest_charge: "ch_crew" });
    stripeMock.transfers.create.mockImplementation(async (params: { metadata: { helper_id: string } }) => ({ id: `tr_${params.metadata.helper_id}` }));
    const h = await load();
    await h.fetch(cronReq());
    expect(feeTransfers()).toEqual([{ helper: "member-b", cents: 4400, key: expect.stringMatching(/^cancel-fee-job-crew-member-b-h\d+$/) }]);
  });

  // Q2356: a crew share's failed transfer (the webhook marked the share failed and remembered it) is not a
  // payment: Part D sends a NEW transfer instead of marking the share paid with the failed one.
  // @mutate supabase/functions/void-cancelled-payments/index.ts | .filter((t) => t.metadata?.type === "cancellation_fee" && !t.reversed && t.metadata?.helper_id && !knownFailed.has(t.id)) | .filter((t) => t.metadata?.type === "cancellation_fee" && !t.reversed && t.metadata?.helper_id)
  it("Q2356: Part D sends a FAILED share again even though Stripe still lists its failed transfer", async () => {
    scenario.reads.jobs = {
      selectOverrides: [
        { includes: "cancellation_fee,", result: { rows: [] } },
        { includes: "cancellation_fee_status", result: { rows: [{ id: "job-crew", title: "Move a piano", helper_fee_percent: 10, payment_status: "refunded", cancellation_fee_status: "charged", stripe_payment_intent_id: "pi_crew" }] } },
      ],
      rows: [],
    };
    scenario.reads.crew_cancellation_fee_shares = {
      rows: [{ id: "share-2", job_id: "job-crew", helper_id: "member-b", committed: true, share_basis_cents: 10000, share_amount: "50.00", status: "failed", stripe_transfer_id: "tr_failed_b", failed_transfer_ids: ["tr_failed_b"] }],
    };
    scenario.reads.profiles = { rows: [{ stripe_account_id: "acct_member", subscription_tier: null }] };
    stripeMock.paymentIntents.retrieve.mockResolvedValue({ id: "pi_crew", status: "succeeded", latest_charge: "ch_crew" });
    stripeMock.transfers.list.mockResolvedValue({
      data: [{ id: "tr_failed_b", amount: 4400, amount_reversed: 0, reversed: false, metadata: { job_id: "job-crew", helper_id: "member-b", type: "cancellation_fee", share_id: "share-2" } }],
    });
    stripeMock.transfers.create.mockImplementation(async (params: { metadata: { helper_id: string } }) => ({ id: `tr_${params.metadata.helper_id}` }));
    const h = await load();
    await h.fetch(cronReq());
    expect(feeTransfers().map((t) => t.helper)).toEqual(["member-b"]);
    expect(ledgerFlips()[0]).toEqual(expect.objectContaining({ status: "paid", stripe_transfer_id: "tr_member-b" }));
    // Review should-fix 1: the paid mark skips a share whose failure the webhook already recorded for this transfer.
    // @mutate supabase/functions/void-cancelled-payments/index.ts |           flip = flip.not("failed_transfer_ids", "cs", `{${patch.stripe_transfer_id}}`); |           void 0;
    const flip = scenario.writes.find((w) => w.table === "crew_cancellation_fee_shares" && w.op === "update");
    expect(flip?.filters).toContainEqual(expect.objectContaining({ op: "not", column: "failed_transfer_ids", operator: "cs", value: "{tr_member-b}" }));
  });

  // Q1381 review (lh-money-escrow, MEDIUM): a PENDING share whose transfer
  // times out may have been paid; it is not marked failed, so its next attempt
  // keeps the unsalted key and Stripe dedupes it.
  // @mutate supabase/functions/void-cancelled-payments/index.ts |           if (!isDefiniteStripeRefusal(transferErr)) {\n            // Q1381 review: the transfer may exist. The share keeps its status, |           if (false) {\n            // Q1381 review: the transfer may exist. The share keeps its status,
  it("a crew share whose transfer errors ambiguously stays pending (same key next time), never marked failed", async () => {
    scenario.reads.jobs = {
      selectOverrides: [
        { includes: "cancellation_fee,", result: { rows: [] } },
        { includes: "cancellation_fee_status", result: { rows: [{ id: "job-crew", title: "Move a piano", helper_fee_percent: 10, payment_status: "refunded", cancellation_fee_status: "charged", stripe_payment_intent_id: "pi_crew" }] } },
      ],
      rows: [],
    };
    scenario.reads.crew_cancellation_fee_shares = {
      rows: [{ id: "share-3", job_id: "job-crew", helper_id: "member-c", committed: true, share_basis_cents: 10000, share_amount: "50.00", status: "pending", stripe_transfer_id: null }],
    };
    scenario.reads.profiles = { rows: [{ stripe_account_id: "acct_member", subscription_tier: null }] };
    stripeMock.paymentIntents.retrieve.mockResolvedValue({ id: "pi_crew", status: "succeeded", latest_charge: "ch_crew" });
    stripeMock.transfers.create.mockRejectedValue(Object.assign(new Error("Request timed out"), { type: "StripeConnectionError" }));
    const h = await load();
    await h.fetch(cronReq());
    expect(feeTransfers()).toEqual([{ helper: "member-c", cents: 4400, key: "cancel-fee-job-crew-member-c" }]);
    expect(ledgerFlips().filter((p) => (p as Record<string, unknown>).status === "failed")).toHaveLength(0);
  });

  // FTU-0805: a share tried in whole dollars before the deploy and in exact
  // cents after it. The old key can never pay it; the row is marked failed, so
  // the next run looks for the first transfer and then takes a new key.
  // @mutate supabase/functions/void-cancelled-payments/index.ts |           if (isKeyUsedForAnotherRequest(transferErr)) { |           if (false) {
  it("a crew share whose key was used for another amount is paid by the next run, once, and an earlier transfer is adopted", async () => {
    const seed = (status: string) => {
      scenario.reads.jobs = {
        selectOverrides: [
          { includes: "cancellation_fee,", result: { rows: [] } },
          { includes: "cancellation_fee_status", result: { rows: [{ id: "job-crew", title: "Move a piano", helper_fee_percent: 10, payment_status: "refunded", cancellation_fee_status: "charged", stripe_payment_intent_id: "pi_crew" }] } },
        ],
        rows: [],
      };
      scenario.reads.crew_cancellation_fee_shares = {
        rows: [{ id: "share-3", job_id: "job-crew", helper_id: "member-c", committed: true, share_basis_cents: 10000, share_amount: "50.00", status, stripe_transfer_id: null }],
      };
      scenario.reads.profiles = { rows: [{ stripe_account_id: "acct_member", subscription_tier: null }] };
      stripeMock.paymentIntents.retrieve.mockResolvedValue({ id: "pi_crew", status: "succeeded", latest_charge: "ch_crew" });
    };
    seed("pending");
    stripeMock.transfers.create.mockRejectedValue(Object.assign(new Error("Keys for idempotent requests can only be used with the same parameters"), { type: "StripeIdempotencyError", statusCode: 400 }));
    let h = await load();
    await h.fetch(cronReq());
    expect(feeTransfers()).toHaveLength(1);
    const statuses = ledgerFlips().map((p) => (p as Record<string, unknown>).status);
    expect(statuses).toEqual(["failed"]);

    // The next run reads the status this one wrote.
    scenario.writes.length = 0;
    stripeMock.transfers.create.mockReset();
    stripeMock.transfers.create.mockResolvedValue({ id: "tr_member-c" });
    seed(statuses[0] as string);
    h = await load();
    await h.fetch(cronReq());
    expect(feeTransfers()).toHaveLength(1);
    expect(feeTransfers()[0].key).toMatch(/^cancel-fee-job-crew-member-c-h\d+$/);
    expect(ledgerFlips()[0]).toEqual(expect.objectContaining({ status: "paid", stripe_transfer_id: "tr_member-c" }));

    // Had the first attempt paid after all, the next run finds it and sends nothing.
    scenario.writes.length = 0;
    stripeMock.transfers.create.mockClear();
    stripeMock.transfers.list.mockResolvedValue({ data: [{ id: "tr_old", amount: 4300, amount_reversed: 0, reversed: false, metadata: { job_id: "job-crew", helper_id: "member-c", type: "cancellation_fee", share_id: "share-3" } }] });
    h = await load();
    await h.fetch(cronReq());
    expect(feeTransfers()).toHaveLength(0);
    expect(ledgerFlips()[0]).toEqual(expect.objectContaining({ status: "paid", stripe_transfer_id: "tr_old" }));
  });

  it("Part D pays nothing on a crew job with a decided, unexecuted dispute (Q231)", async () => {
    scenario.reads.jobs = {
      selectOverrides: [
        { includes: "cancellation_fee,", result: { rows: [] } },
        { includes: "cancellation_fee_status", result: { rows: [{ id: "job-crew", title: "Move a piano", helper_fee_percent: 10, payment_status: "refunded", cancellation_fee_status: "charged", stripe_payment_intent_id: "pi_crew" }] } },
      ],
      rows: [],
    };
    scenario.reads.crew_cancellation_fee_shares = {
      rows: [{ id: "share-2", job_id: "job-crew", helper_id: "member-b", committed: true, share_basis_cents: 10000, share_amount: "50.00", status: "failed", stripe_transfer_id: null }],
    };
    scenario.reads.disputes = { rows: [{ id: "dispute-1", execution_status: "pending", payout_split: { poster: 1, helper: 0 } }] };
    const h = await load();
    await h.fetch(cronReq());
    expect(stripeMock.transfers.create).not.toHaveBeenCalled();
  });

  it("fails CLOSED on a COLUMN error on an existing ledger (42703 is not 'table missing')", async () => {
    // Money review of daf5f8870: `column ... does not exist` matched the old
    // message-regex for a missing table, read as "no shares", refunded the
    // poster in full and dropped the crew's committed fee with no page.
    seedCancelledCrew();
    scenario.reads.crew_cancellation_fee_shares = {
      error: { code: "42703", message: "column crew_cancellation_fee_shares.stripe_transfer_id does not exist" },
    };
    const h = await load();
    const res = await h.fetch(cronReq());
    expect(stripeMock.refunds.create).not.toHaveBeenCalled();
    expect(stripeMock.transfers.create).not.toHaveBeenCalled();
    expect(res.status).toBe(500);
  });

  it("fails CLOSED when the crew ledger cannot be read: no refund, no transfer", async () => {
    seedCancelledCrew();
    scenario.reads.crew_cancellation_fee_shares = { error: { message: "ledger read blew up" } };
    const h = await load();
    const res = await h.fetch(cronReq());
    expect(stripeMock.refunds.create).not.toHaveBeenCalled();
    expect(stripeMock.transfers.create).not.toHaveBeenCalled();
    expect(res.status).toBe(500);
  });
  // ── Q891: Part D's PaymentIntent is a TEST-mode object under the live key ──
  /** A settled crew job with one FAILED share still owed (the Part D shape above). */
  function seedPartDRetry() {
    scenario.reads.jobs = {
      selectOverrides: [
        { includes: "cancellation_fee,", result: { rows: [] } },
        { includes: "cancellation_fee_status", result: { rows: [{ id: "job-crew", title: "Move a piano", helper_fee_percent: 10, payment_status: "refunded", cancellation_fee_status: "charged", stripe_payment_intent_id: "pi_test_old" }] } },
      ],
      rows: [],
    };
    scenario.reads.crew_cancellation_fee_shares = {
      rows: [{ id: "share-2", job_id: "job-crew", helper_id: "member-b", committed: true, share_basis_cents: 10000, share_amount: "50.00", status: "failed", stripe_transfer_id: null }],
    };
    scenario.reads.profiles = { rows: [{ stripe_account_id: "acct_member", subscription_tier: null }] };
    stripeMock.transfers.create.mockImplementation(async (params: { metadata: { helper_id: string } }) => ({ id: `tr_${params.metadata.helper_id}` }));
  }

  // @mutate supabase/functions/void-cancelled-payments/index.ts | logTestObjectUnderLiveKey("void-cancelled-payments", { job_id: job.id, object: "payment_intent", id: job.stripe_payment_intent_id });\n            continue;\n          }\n          defects.record(`crew share retry | throw retryErr;\n          }\n          defects.record(`crew share retry
  it("Q891: Part D on a TEST-mode PaymentIntent pays no share, records no defect (200), pages nobody, writes one structured line", async () => {
    const skips = captureTestModeSkips();
    try {
      seedPartDRetry();
      stripeMock.paymentIntents.retrieve.mockRejectedValue(testModeUnderLiveKey("payment_intent", "pi_test_old"));
      const h = await load();
      const res = await h.fetch(cronReq());
      const body = JSON.parse(await res.text()) as Record<string, unknown>;
      expect(res.status).toBe(200);
      expect(body.defects).toBe(0);
      expect(body.defectReasons).toBeUndefined();
      expect(body.crew_shares_retried).toBe(0);
      expect(stripeMock.paymentIntents.retrieve).toHaveBeenCalledWith("pi_test_old", { expand: ["latest_charge"] });
      expect(stripeMock.transfers.create).not.toHaveBeenCalled();
      expect(stripeMock.refunds.create).not.toHaveBeenCalled();
      expect(ledgerFlips()).toHaveLength(0);
      expect(scenario.writes.some((w) => w.table === "payout_transfers")).toBe(false);
      expect(slackAlerts).toHaveLength(0);
      expect(skips.lines()).toEqual([
        expect.objectContaining({ fn: "void-cancelled-payments", object: "payment_intent", id: "pi_test_old", job_id: "job-crew" }),
      ]);
    } finally {
      skips.restore();
    }
  });

  it("Q891 control: any OTHER Part D PaymentIntent error still fails closed (500, a defect, no transfer, no test-mode line)", async () => {
    const skips = captureTestModeSkips();
    try {
      seedPartDRetry();
      stripeMock.paymentIntents.retrieve.mockRejectedValue(
        Object.assign(new Error("Stripe is down"), { type: "StripeAPIError", statusCode: 503 }),
      );
      const h = await load();
      const res = await h.fetch(cronReq());
      const body = JSON.parse(await res.text()) as Record<string, unknown>;
      expect(res.status).toBe(500);
      expect((body.defectReasons as string[]).some((r) => r.startsWith("crew share retry job-crew"))).toBe(true);
      expect(stripeMock.transfers.create).not.toHaveBeenCalled();
      expect(skips.lines()).toEqual([]);
    } finally {
      skips.restore();
    }
  });
});

/**
 * Q1390: a crew cancelled after a poster blocked a committed member close to
 * the start still owes that member the block fee (crew_block_fees). It is tried
 * before the poster's refund and always withheld from it; one that cannot go now
 * never holds the refund up (lh-money-escrow review) and Part F pays it once
 * the job has settled.
 */
describe("void-cancelled-payments — a cancelled crew's block fee is paid before the refund (Q1390)", () => {
  beforeEach(() => {
    resetEnv();
    resetSupabaseMock();
    resetStripeMock(); stripeMock.accounts.retrieve.mockResolvedValue(PAYABLE_CONNECT_ACCOUNT);
    resetSharedMocks();
  });

  const seedWithBlockFee = () => {
    seedCancelledCrew();
    scenario.reads.crew_block_fees = {
      rows: [{ id: "bf-1", job_id: "job-crew", helper_id: "member-d", slot_no: 3, share_basis_cents: 10000, fee_percent: 25, fee_cents: 2500, status: "owed", stripe_transfer_id: null }],
    };
  };
  const blockTransfers = () =>
    stripeMock.transfers.create.mock.calls.filter(([p]) => (p as { metadata?: { type?: string } }).metadata?.type === "crew_block_fee");

  // @mutate supabase/functions/void-cancelled-payments/index.ts | cancellationFeeCents: Math.round(cancellationFee * 100), blockFeeCents, | cancellationFeeCents: Math.round(cancellationFee * 100), blockFeeCents: 0,
  // @mutate supabase/functions/void-cancelled-payments/index.ts |           await payBlockFees(pi);\n |           void payBlockFees;\n
  it("pays the block fee once and withholds it from the poster's refund", async () => {
    seedWithBlockFee();
    const h = await load();
    await h.fetch(cronReq());
    const fee = blockTransfers();
    expect(fee).toHaveLength(1);
    expect((fee[0][1] as { idempotencyKey: string }).idempotencyKey).toBe("crew-block-fee-bf-1");
    expect((fee[0][0] as { metadata: Record<string, unknown> }).metadata).toEqual(expect.objectContaining({ block_fee_id: "bf-1", helper_id: "member-d" }));
    expect(stripeMock.refunds.create).toHaveBeenCalledWith(
      { payment_intent: "pi_crew", amount: 33000 - 15000 - 2500 - 3000 },
      { idempotencyKey: "cancel-refund-job-crew" },
    );
  });

  it("a block fee that cannot be paid now never holds up the poster: still withheld, the rest refunded, the row failed for Part F", async () => {
    seedWithBlockFee();
    stripeMock.transfers.create.mockImplementation(async (params: { metadata: { helper_id: string; type?: string } }) => {
      if (params.metadata.type === "crew_block_fee") throw Object.assign(new Error("account restricted"), { type: "StripeInvalidRequestError" });
      return { id: `tr_${params.metadata.helper_id}` };
    });
    const h = await load();
    await h.fetch(cronReq());
    expect(stripeMock.refunds.create).toHaveBeenCalledWith(
      { payment_intent: "pi_crew", amount: 33000 - 15000 - 2500 - 3000 },
      { idempotencyKey: "cancel-refund-job-crew" },
    );
    expect(scenario.writes.some((w) => w.table === "crew_block_fees" && (w.payload as Record<string, unknown>).status === "failed")).toBe(true);
  });

  // Q1736: on an UNCAPTURED hold the capture takes the crew's cancellation fee
  // PLUS the block fees, and the job row is stamped with the cancellation fee
  // alone (Spent adds the block fees from poster_crew_block_fee_cents), so
  // stamp == (captured - blockCents) / 100.
  // @mutate supabase/functions/void-cancelled-payments/index.ts | cancellationFeeCents: Math.round(cancellationFee * 100), blockFeeCents: blockCents, | cancellationFeeCents: Math.round(cancellationFee * 100), blockFeeCents: 0,
  it("an uncaptured crew hold captures the fee plus the block fee, and stamps the fee alone (Q1736)", async () => {
    seedWithBlockFee();
    stripeMock.paymentIntents.retrieve.mockResolvedValue({
      id: "pi_crew", status: "requires_capture", amount: 33000, amount_received: 0, latest_charge: "ch_crew",
    });
    stripeMock.paymentIntents.capture.mockResolvedValue({ id: "pi_crew", status: "succeeded" });
    const h = await load();
    await h.fetch(cronReq());
    expect(stripeMock.paymentIntents.capture).toHaveBeenCalledTimes(1);
    const capturedCents = stripeMock.paymentIntents.capture.mock.calls[0][1].amount_to_capture as number;
    const blockCents = 2500;
    expect(capturedCents).toBe(15000 + blockCents);
    expect(stripeMock.refunds.create).not.toHaveBeenCalled();
    const settle = scenario.writes.find((w) => w.table === "jobs" && w.op === "update" &&
      (w.payload as Record<string, unknown>).cancellation_fee_status === "charged");
    expect(settle, "no settle write with cancellation_fee_status 'charged'").toBeDefined();
    expect((settle!.payload as Record<string, unknown>).payment_status).toBe("refunded");
    expect((settle!.payload as Record<string, unknown>).cancellation_fee).toBe((capturedCents - blockCents) / 100);
  });

  // Q1381 review (lh-money-escrow, MEDIUM): Part A's first attempt times out
  // (Stripe may have made the transfer); Part F re-reads the row later in the
  // SAME run. It must retry under the SAME key so Stripe dedupes it, never a
  // salted one that would be a second transfer.
  // @mutate supabase/functions/_shared/crewBlockFees.ts |       if (!isDefiniteStripeRefusal(e)) { |       if (false) {
  it("an ambiguous block-fee transfer error is retried in the same run under the same key, never a new one", async () => {
    seedWithBlockFee();
    stripeMock.transfers.create.mockImplementation(async (params: { metadata: { helper_id: string; type?: string } }) => {
      if (params.metadata.type === "crew_block_fee") throw Object.assign(new Error("Request timed out"), { type: "StripeConnectionError" });
      return { id: `tr_${params.metadata.helper_id}` };
    });
    const h = await load();
    await h.fetch(cronReq());
    expect(scenario.writes.some((w) => w.table === "crew_block_fees" && (w.payload as Record<string, unknown>).status === "failed")).toBe(false);
    const keys = new Set(
      stripeMock.transfers.create.mock.calls
        .filter((call) => (call[0] as { metadata?: { type?: string } }).metadata?.type === "crew_block_fee")
        .map((call) => (call[1] as { idempotencyKey: string }).idempotencyKey),
    );
    expect([...keys]).toEqual(["crew-block-fee-bf-1"]);
  });

  // FTU-0805: the same for a block fee.
  // @mutate supabase/functions/_shared/crewBlockFees.ts |       if (isKeyUsedForAnotherRequest(e)) { |       if (false) {
  it("a block fee whose key was used for another amount is marked failed, so its next attempt takes a new key", async () => {
    seedWithBlockFee();
    stripeMock.transfers.create.mockImplementation(async (params: { metadata: { helper_id: string; type?: string } }) => {
      if (params.metadata.type === "crew_block_fee") throw Object.assign(new Error("Keys for idempotent requests can only be used with the same parameters"), { type: "StripeIdempotencyError", statusCode: 400 });
      return { id: `tr_${params.metadata.helper_id}` };
    });
    const h = await load();
    await h.fetch(cronReq());
    expect(scenario.writes.filter((w) => w.table === "crew_block_fees").map((w) => (w.payload as Record<string, unknown>).status)).toContain("failed");
    expect(scenario.writes.some((w) => w.table === "crew_block_fees" && (w.payload as Record<string, unknown>).status === "paid")).toBe(false);
  });

  // HIGH (lh-money-escrow review): a block fee already out is this loop's own
  // transfer, never "the escrow was already paid to a Helpr".
  // @mutate supabase/functions/void-cancelled-payments/index.ts |  && t.metadata?.type !== "crew_block_fee"); | );
  it("a block-fee transfer already in the job's transfer group does not stop the refund", async () => {
    seedWithBlockFee();
    (scenario.reads.crew_block_fees as { rows: Array<Record<string, unknown>> }).rows[0].status = "paid";
    (scenario.reads.crew_block_fees as { rows: Array<Record<string, unknown>> }).rows[0].stripe_transfer_id = "tr_bf";
    stripeMock.transfers.list.mockResolvedValue({ data: [{ id: "tr_bf", amount: 2200, amount_reversed: 0, reversed: false, metadata: { job_id: "job-crew", helper_id: "member-d", type: "crew_block_fee", block_fee_id: "bf-1" } }] });
    const h = await load();
    await h.fetch(cronReq());
    expect(stripeMock.refunds.create).toHaveBeenCalledWith(
      { payment_intent: "pi_crew", amount: 33000 - 15000 - 2500 - 3000 },
      { idempotencyKey: "cancel-refund-job-crew" },
    );
    expect((slackAlerts as Array<{ title?: string }>).some((a) => /NOT refunded/.test(a.title ?? ""))).toBe(false);
  });

  // Part F: a fee still owed on a settled job is paid by the sweep, once.
  // @mutate supabase/functions/void-cancelled-payments/index.ts | const paid = await payCrewBlockFees({ stripe, admin: supabaseAdmin, fn: "void-cancelled-payments", settled: true, linkPi, liveGates }, fj, byJob.get(fj.id) ?? [], chargeId); | const paid = { problems: [] as string[] };
  it("Part F pays a block fee still owed on a settled job, keyed on its row", async () => {
    scenario.reads.jobs = {
      rows: [],
      selectOverrides: [{
        includes: "helper_fee_percent, helper_fee_flat_cents, payment_status, stripe_payment_intent_id",
        result: { rows: [{ id: "job-done", title: "Move a piano", helper_fee_percent: 10, payment_status: "refunded", stripe_payment_intent_id: "pi_done" }] },
      }],
    };
    scenario.reads.crew_block_fees = {
      rows: [{ id: "bf-9", job_id: "job-done", helper_id: "member-d", slot_no: 1, share_basis_cents: 10000, fee_percent: 25, fee_cents: 2500, status: "failed", stripe_transfer_id: null }],
    };
    scenario.reads.profiles = { rows: [{ stripe_account_id: "acct_member", subscription_tier: null }] };
    // A real succeeded PaymentIntent reports what it captured (Q1806: a fee is linked only while it fits in the charge).
    stripeMock.paymentIntents.retrieve.mockResolvedValue({ id: "pi_done", status: "succeeded", amount: 33000, amount_received: 33000, latest_charge: "ch_done" });
    stripeMock.transfers.create.mockImplementation(async (params: { metadata: { helper_id: string } }) => ({ id: `tr_${params.metadata.helper_id}` }));
    const h = await load();
    await h.fetch(cronReq());
    const fee = blockTransfers();
    expect(fee).toHaveLength(1);
    // A FAILED row's retry: keyed on its row, salted with the hour (Q1381).
    expect((fee[0][1] as { idempotencyKey: string }).idempotencyKey).toMatch(/^crew-block-fee-bf-9-h\d+$/);
    expect((fee[0][0] as Record<string, unknown>).source_transaction).toBe("ch_done");
    expect(stripeMock.refunds.create).not.toHaveBeenCalled();
  });

  // Round 2 nit 1: a fully refunded charge (an admin full refund) cannot fund
  // a source_transaction; the platform balance pays rather than failing hourly.
  // Q1806: the sweep hands payCrewBlockFees the PaymentIntent, whose
  // sourceChargeFor counts the refunded part as no room.
  // @mutate supabase/functions/void-cancelled-payments/index.ts | fn: "void-cancelled-payments", settled: true, linkPi, liveGates }, fj, | fn: "void-cancelled-payments", settled: true, liveGates }, fj,
  it("Part F never links a fully refunded charge to the fee transfer", async () => {
    scenario.reads.jobs = {
      rows: [],
      selectOverrides: [{
        includes: "helper_fee_percent, helper_fee_flat_cents, payment_status, stripe_payment_intent_id",
        result: { rows: [{ id: "job-done", title: "Move a piano", helper_fee_percent: 10, payment_status: "refunded", stripe_payment_intent_id: "pi_done" }] },
      }],
    };
    scenario.reads.crew_block_fees = {
      rows: [{ id: "bf-9", job_id: "job-done", helper_id: "member-d", slot_no: 1, share_basis_cents: 10000, fee_percent: 25, fee_cents: 2500, status: "failed", stripe_transfer_id: null }],
    };
    scenario.reads.profiles = { rows: [{ stripe_account_id: "acct_member", subscription_tier: null }] };
    stripeMock.paymentIntents.retrieve.mockResolvedValue({ id: "pi_done", status: "succeeded", latest_charge: { id: "ch_done", amount: 33000, amount_refunded: 33000 } });
    stripeMock.transfers.create.mockImplementation(async (params: { metadata: { helper_id: string } }) => ({ id: `tr_${params.metadata.helper_id}` }));
    const h = await load();
    await h.fetch(cronReq());
    const fee = blockTransfers();
    expect(fee).toHaveLength(1);
    expect((fee[0][0] as Record<string, unknown>).source_transaction).toBeUndefined();
  });

  it("an unreadable block-fee ledger moves no money for the job", async () => {
    seedWithBlockFee();
    scenario.reads.crew_block_fees = { error: { message: "boom" } } as never;
    const h = await load();
    await h.fetch(cronReq());
    expect(stripeMock.refunds.create).not.toHaveBeenCalled();
    expect(stripeMock.transfers.create).not.toHaveBeenCalled();
  });
});

/**
 * Q1490 (lh-money-escrow review of Q1390): a FULLY gift-funded crew has no
 * PaymentIntent, so it settles on the "no payment found" branch. The whole
 * gift used to come back to the poster while Part F paid the blocked member's
 * fee from the platform's balance. The gift now keeps the block fee: the
 * restore is sized (from a dry run of what the gift paid) to the gift less the
 * fee, by the largest share that does not overshoot.
 */
describe("void-cancelled-payments: a fully gift-funded crew's block fee is kept from the gift (Q1490)", () => {
  beforeEach(() => {
    resetEnv();
    resetSupabaseMock();
    resetStripeMock(); stripeMock.accounts.retrieve.mockResolvedValue(PAYABLE_CONNECT_ACCOUNT);
    resetSharedMocks();
  });

  const seedGiftCrew = (blockRows: Array<Record<string, unknown>>) => {
    // Uncommitted members owe no late-cancel fee, so these cases test the
    // block fee alone (Q1806's gift-funded crew FEE is proved in
    // void-cancelled-payments-gift-fee.test.ts).
    seedCancelledCrew(MEMBERS.map((m, i) => ({
      id: `share-${i + 1}`, helper_id: m, committed: false, share_basis_cents: 10000, share_amount: "0.00", status: "pending", stripe_transfer_id: null,
    })));
    const jobs = scenario.reads.jobs as { selectOverrides: Array<{ result: { rows: Array<Record<string, unknown>> } }> };
    jobs.selectOverrides[0].result.rows[0].stripe_payment_intent_id = null;
    // Copies: the fee payer marks its rows in place (paid, void).
    scenario.reads.crew_block_fees = { rows: blockRows.map((r) => ({ ...r })) };
    scenario.rpc.restore_gift_card_for_job = (args?: unknown) => {
      const a = (args ?? {}) as { p_dry_run?: boolean; p_share_bps?: number; p_restore_cents?: number };
      if (a.p_dry_run) return { outcome: "would_restore", credit_id: "gift-1", applied_cents: 30000, restore_cents: 30000 };
      const bps = a.p_share_bps ?? 10000;
      // Q1914: exact cents when given (capped to the gift), else the basis-point share.
      const cents = a.p_restore_cents !== undefined ? Math.min(Math.max(a.p_restore_cents, 0), 30000) : Math.floor((30000 * bps) / 10000);
      return { outcome: "restored", credit_id: "gift-2", recipient_id: "poster-1", applied_cents: 30000, restore_cents: cents };
    };
  };
  const restoreCalls = () => (scenario.rpcCalls ?? []).filter((c) => c.name === "restore_gift_card_for_job").map((c) => c.args as Record<string, unknown>);
  const BLOCK = { id: "bf-1", job_id: "job-crew", helper_id: "member-d", slot_no: 3, share_basis_cents: 10000, fee_percent: 25, fee_cents: 2500, status: "owed", stripe_transfer_id: null };

  // @mutate supabase/functions/void-cancelled-payments/index.ts |           giftFeeCents + giftBlockCents, |           giftFeeCents,
  // @mutate supabase/functions/void-cancelled-payments/index.ts |           const target = Math.max(0, applied - withholdCents); |           const target = applied;
  it("restores the gift less the block fee, never a cent of the fee", async () => {
    seedGiftCrew([BLOCK]);
    const h = await load();
    await h.fetch(cronReq());
    const calls = restoreCalls();
    expect(calls[0]).toEqual({ p_job_id: "job-crew", p_dry_run: true });
    const mint = calls.find((c) => !c.p_dry_run)!;
    // Q1914: exactly the gift less the block fee.
    expect(mint.p_restore_cents).toBe(30000 - 2500);
    expect(stripeMock.refunds.create).not.toHaveBeenCalled();
    expect(scenario.writes.some((w) => w.table === "jobs" && (w.payload as Record<string, unknown>).payment_status === "cancelled")).toBe(true);
  });

  // Review #7: the fees are tried first, as the card paths do, from the
  // platform balance (no charge to link); review #6: the gift notice says
  // what the gift kept.
  // @mutate supabase/functions/void-cancelled-payments/index.ts |           const paidFirst = await payCrewBlockFees({ stripe, admin: supabaseAdmin, fn: "void-cancelled-payments", liveGates }, job, blockFeeRows, null); |           const paidFirst = { problems: [] as string[] };
  // @mutate supabase/functions/void-cancelled-payments/index.ts |                   : ` $${formatExactDollars(Math.min(withholdCents, keptForBlockFees) / 100)} of it paid ${withholdReason}.` |                   : ""
  it("pays the block fee first from the platform balance, and the gift notice names what it kept", async () => {
    seedGiftCrew([BLOCK]);
    const h = await load();
    await h.fetch(cronReq());
    const fee = stripeMock.transfers.create.mock.calls.filter(([p]) => (p as { metadata?: { type?: string } }).metadata?.type === "crew_block_fee");
    expect(fee).toHaveLength(1);
    expect((fee[0][0] as Record<string, unknown>).source_transaction).toBeUndefined();
    const note = scenario.writes.find((w) => w.table === "notifications" && (w.payload as Record<string, unknown>).title === "Your gift is back");
    expect(String((note?.payload as Record<string, unknown>)?.message)).toMatch(/\$25 of it paid the crew members whose spots you closed close to the start\./);
    expect(String((note?.payload as Record<string, unknown>)?.message)).not.toMatch(/cancellation fee|card fee|card processing/i);
  });

  it("a member whose account is gone is voided first, so the whole gift comes back", async () => {
    seedGiftCrew([{ ...BLOCK, helper_id: null }]);
    const h = await load();
    await h.fetch(cronReq());
    expect(scenario.writes.some((w) => w.table === "crew_block_fees" && (w.payload as Record<string, unknown>).status === "void")).toBe(true);
    expect(restoreCalls()).toEqual([{ p_job_id: "job-crew" }]);
  });

  it("a void block fee (member gone) is not kept: the whole gift comes back, no dry run", async () => {
    seedGiftCrew([{ ...BLOCK, status: "void" }]);
    const h = await load();
    await h.fetch(cronReq());
    expect(restoreCalls()).toEqual([{ p_job_id: "job-crew" }]);
  });

  it("a crew with no block fee restores the gift exactly as before", async () => {
    seedGiftCrew([]);
    const h = await load();
    await h.fetch(cronReq());
    expect(restoreCalls()).toEqual([{ p_job_id: "job-crew" }]);
  });

  it("a dry run that fails leaves the job in escrow for the next run (fails closed)", async () => {
    seedGiftCrew([BLOCK]);
    scenario.rpcErrors = { restore_gift_card_for_job: { message: "boom" } };
    const h = await load();
    await h.fetch(cronReq());
    expect(scenario.writes.some((w) => w.table === "jobs" && (w.payload as Record<string, unknown>).payment_status === "cancelled")).toBe(false);
    // Never falls through to restoring the WHOLE gift.
    expect(restoreCalls().filter((c) => !c.p_dry_run)).toEqual([]);
  });

  // @mutate supabase/functions/void-cancelled-payments/index.ts |         if (dryErr) { |         if (false) {
  it("a dry run that fails only when the gift is about to go back never gives the WHOLE gift back", async () => {
    seedGiftCrew([BLOCK]);
    // The first read (what the gift paid) answers; every later one fails.
    scenario.rpcErrors = Object.defineProperty({}, "restore_gift_card_for_job", {
      enumerable: true, configurable: true,
      get: () => (restoreCalls().length > 1 ? { message: "boom" } : undefined),
    }) as typeof scenario.rpcErrors;
    const h = await load();
    await h.fetch(cronReq());
    expect(restoreCalls().filter((c) => c.p_dry_run).length).toBeGreaterThan(1);
    expect(restoreCalls().filter((c) => !c.p_dry_run)).toEqual([]);
    expect(scenario.writes.some((w) => w.table === "jobs" && (w.payload as Record<string, unknown>).payment_status === "cancelled")).toBe(false);
  });
});


/**
 * Q1913 (lh-money-escrow review of Q1806): a crew with NO PaymentIntent and NO
 * gift money behind it (a seed crew in escrow with no PaymentIntent, or a gift
 * an earlier run gave back whole) used to pay its owed crew block fees from the
 * platform's own balance, both on the no-payment branch and later in Part F.
 * Those rows are now voided and ops is told once a day; a gift that paid
 * something still pays them as before (Q1490, above).
 *
 * @mutate supabase/functions/void-cancelled-payments/index.ts |       if (funding.cents > 0) return "pay"; |       return "pay";
 * @mutate supabase/functions/void-cancelled-payments/index.ts |             if (!fj.stripe_payment_intent_id && (await blockFeesOnUnfundedJob(fj, byJob.get(fj.id) ?? [])) !== "pay") continue; |
 * @mutate supabase/functions/void-cancelled-payments/index.ts |          if (blockMoney === "not_settled") { |          if (false) {
 * @mutate supabase/functions/void-cancelled-payments/index.ts | const members = memberIds.map(firstName).join(", "); | const members = memberIds.join(", ");
 */
describe("void-cancelled-payments: an unfunded crew's block fee is never paid from the platform (Q1913)", () => {
  beforeEach(() => {
    resetEnv();
    resetSupabaseMock();
    resetStripeMock(); stripeMock.accounts.retrieve.mockResolvedValue(PAYABLE_CONNECT_ACCOUNT);
    resetSharedMocks();
  });

  const BLOCK = { id: "bf-1", job_id: "job-crew", helper_id: "member-d", slot_no: 3, share_basis_cents: 10000, fee_percent: 25, fee_cents: 2500, status: "owed", stripe_transfer_id: null };
  const blockFeeTransfers = () =>
    stripeMock.transfers.create.mock.calls.filter(([p]) => (p as { metadata?: { type?: string } }).metadata?.type === "crew_block_fee");
  const voidWrites = () =>
    scenario.writes.filter((w) => w.table === "crew_block_fees" && (w.payload as Record<string, unknown>).status === "void");

  /** A cancelled crew with no PaymentIntent; uncommitted members owe no late fee, so only the block fee is owed. */
  const seedNoPaymentCrew = (dry: Record<string, unknown>) => {
    seedCancelledCrew(MEMBERS.map((m, i) => ({
      id: `share-${i + 1}`, helper_id: m, committed: false, share_basis_cents: 10000, share_amount: "0.00", status: "pending", stripe_transfer_id: null,
    })));
    const jobs = scenario.reads.jobs as { selectOverrides: Array<{ result: { rows: Array<Record<string, unknown>> } }> };
    jobs.selectOverrides[0].result.rows[0].stripe_payment_intent_id = null;
    scenario.reads.crew_block_fees = { rows: [{ ...BLOCK }] };
    scenario.writeSelectRows.crew_block_fees = [{ id: "bf-1" }];
    scenario.rpc.restore_gift_card_for_job = () => dry;
    stripeMock.transfers.create.mockImplementation(async (params: { metadata: { helper_id: string } }) => ({ id: `tr_${params.metadata.helper_id}` }));
  };

  it("no card and no gift: the block fee is voided, not paid, the job settles, and ops is told", async () => {
    seedNoPaymentCrew({ outcome: "no_credit" });
    scenario.reads.profiles = { rows: [{ user_id: "member-d", full_name: "Dana Q. Smith", stripe_account_id: "acct_member", subscription_tier: null }] };
    const h = await load();
    const res = await h.fetch(cronReq());
    expect(blockFeeTransfers()).toHaveLength(0);
    expect(voidWrites()).toHaveLength(1);
    // Lead 11-03: the alert names the job and the members' first names, so a person can decide quickly.
    const alert = (slackAlerts as Array<{ title?: string; message?: string }>).find((a) => /Crew block fee not paid/.test(a.title ?? ""));
    expect(alert?.message).toContain("Move a piano");
    expect(alert?.message).toContain("to Dana,");
    expect(alert?.message).not.toContain("Smith");
    expect((voidWrites()[0].payload as Record<string, unknown>).failure_reason).toBe("no card or gift paid for this job");
    expect(scenario.writes.some((w) => w.table === "jobs" && (w.payload as Record<string, unknown>).payment_status === "cancelled")).toBe(true);
    expect((slackAlerts as Array<{ title?: string }>).some((a) => /Crew block fee not paid: nothing paid for this job/.test(a.title ?? ""))).toBe(true);
    const body = (await res.json()) as { results?: Array<{ status?: string }> };
    expect(body.results?.map((r) => r.status)).toContain("no_payment_found");
  });

  it("a gift an earlier run gave back WHOLE: the block fee is voided, not paid", async () => {
    seedNoPaymentCrew({ outcome: "already_restored", credit_id: "gift-2", applied_cents: 30000, restore_cents: 30000 });
    const h = await load();
    await h.fetch(cronReq());
    expect(blockFeeTransfers()).toHaveLength(0);
    expect(voidWrites()).toHaveLength(1);
  });

  it("an unreadable gift settles nothing this run (fails closed)", async () => {
    seedNoPaymentCrew({ outcome: "no_credit" });
    scenario.rpcErrors = { restore_gift_card_for_job: { message: "boom" } };
    const h = await load();
    const res = await h.fetch(cronReq());
    expect(blockFeeTransfers()).toHaveLength(0);
    expect(voidWrites()).toHaveLength(0);
    expect(scenario.writes.some((w) => w.table === "jobs" && (w.payload as Record<string, unknown>).payment_status === "cancelled")).toBe(false);
    const body = (await res.json()) as { results?: Array<{ status?: string }> };
    expect(body.results?.map((r) => r.status)).toEqual(["block_fee_funding_unreadable"]);
  });

  it("Part F: a block fee left owed on a settled job with no PaymentIntent and no gift is voided, not paid", async () => {
    scenario.reads.jobs = {
      rows: [],
      selectOverrides: [{
        includes: "helper_fee_percent, helper_fee_flat_cents, payment_status, stripe_payment_intent_id",
        result: { rows: [{ id: "job-done", title: "Move a piano", helper_fee_percent: 10, payment_status: "cancelled", stripe_payment_intent_id: null, is_seed: false }] },
      }],
    };
    scenario.reads.crew_block_fees = { rows: [{ ...BLOCK, job_id: "job-done", status: "failed" }] };
    scenario.writeSelectRows.crew_block_fees = [{ id: "bf-1" }];
    scenario.reads.profiles = { rows: [{ stripe_account_id: "acct_member", subscription_tier: null }] };
    scenario.rpc.restore_gift_card_for_job = () => ({ outcome: "no_credit" });
    stripeMock.transfers.create.mockImplementation(async (params: { metadata: { helper_id: string } }) => ({ id: `tr_${params.metadata.helper_id}` }));
    const h = await load();
    await h.fetch(cronReq());
    expect(blockFeeTransfers()).toHaveLength(0);
    expect(voidWrites()).toHaveLength(1);
  });

  it("control: Part F still pays a gift-funded settled job's left-owed block fee from what its gift kept", async () => {
    scenario.reads.jobs = {
      rows: [],
      selectOverrides: [{
        includes: "helper_fee_percent, helper_fee_flat_cents, payment_status, stripe_payment_intent_id",
        result: { rows: [{ id: "job-done", title: "Move a piano", helper_fee_percent: 10, payment_status: "cancelled", stripe_payment_intent_id: null, is_seed: false }] },
      }],
    };
    scenario.reads.crew_block_fees = { rows: [{ ...BLOCK, job_id: "job-done", status: "failed" }] };
    scenario.reads.profiles = { rows: [{ stripe_account_id: "acct_member", subscription_tier: null }] };
    // The gift was restored LESS the block fee: 2500 still kept for it.
    scenario.rpc.restore_gift_card_for_job = () => ({ outcome: "already_restored", credit_id: "gift-2", applied_cents: 30000, restore_cents: 27500 });
    stripeMock.transfers.create.mockImplementation(async (params: { metadata: { helper_id: string } }) => ({ id: `tr_${params.metadata.helper_id}` }));
    const h = await load();
    await h.fetch(cronReq());
    expect(blockFeeTransfers()).toHaveLength(1);
    expect(voidWrites()).toHaveLength(0);
  });
});
