/**
 * JOB-466: the refund promise ("the money moves automatically when the other side agrees") and the Helpr Guarantee,
 * walked end to end through the REAL edge functions. refundAgreementGuard.test.ts answers the sweep's call to
 * execute-dispute-split with a canned 200; here that call lands in the real split handler, on one shared database
 * and one shared Stripe, so a mismatch between the two (the key, the body, the proof, the answer it reads) fails.
 *
 *   refund_requests_sweep -> refund_agreements_due -> refund-request-sweep -> execute-dispute-split
 *     -> Stripe refund + transfer -> payment_refunds + payout_transfers -> both people's notices
 *
 * The database half (ask, answer, decline to a dispute, come back and finish, the Guarantee's fix / escalate, and
 * what the two hand-out functions return) is proven on the real SQL in src/test/pglite/refundRequests.pglite.mjs and
 * helprGuarantee.pglite.mjs. Stripe is a mock: this is not a Stripe test-mode run.
 *
 * @mutate supabase/functions/refund-request-sweep/index.ts |             body: JSON.stringify({ dispute_id: row.dispute_id }), |             body: JSON.stringify({ id: row.dispute_id }),
 * @mutate supabase/functions/refund-request-sweep/index.ts |       if (res.ok && body?.success === true) { |       if (res.ok) { settled--;
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { loadEdgeFunction } from "./harness";
import { setEnv, resetEnv } from "./mocks/deno-runtime";
import { stripeMock, resetStripeMock } from "./mocks/stripe";
import { scenario, resetSupabaseMock } from "./mocks/supabase";
import { resetSharedMocks } from "./mocks/shared";

const KEY = "service-key";
const DISPUTE = "11111111-1111-4111-8111-111111111111";
const JOB = "22222222-2222-4222-8222-222222222222";
const POSTER = "33333333-3333-4333-8333-333333333333";
const HELPR = "44444444-4444-4444-8444-444444444444";
const REQUEST = "55555555-5555-4555-8555-555555555555";
const ADMIN = "66666666-6666-4666-8666-666666666666";
const SPLIT_URL = "https://x.supabase.co/functions/v1/execute-dispute-split";

type Row = Record<string, unknown>;
const written = (table: string) =>
  scenario.writes.filter((w) => w.table === table && w.op === "insert").flatMap((w) => (Array.isArray(w.payload) ? w.payload : [w.payload]) as Row[]);
const noticesTo = (user: string) => written("notifications").filter((n) => n.user_id === user);
const refunds = () => stripeMock.refunds.create.mock.calls as unknown as Array<[{ amount: number }, { idempotencyKey: string }]>;
const transfers = () => stripeMock.transfers.create.mock.calls as unknown as Array<[{ amount: number }, { idempotencyKey: string }]>;
const settledOnce = () => scenario.writes.some((w) => w.table === "disputes" && (w.payload as Row)?.execution_status === "executed");

/** A $40 job in escrow whose dispute is decided. `amountCents` null means no agreement is recorded. */
function world(o: { amountCents: number | null; urgentFee?: number; posterShare: number }) {
  setEnv({ SUPABASE_URL: "https://x.supabase.co", SUPABASE_ANON_KEY: "anon-key", SUPABASE_SERVICE_ROLE_KEY: KEY, STRIPE_SECRET_KEY: "sk_test_abc" });
  const rush = o.urgentFee ?? 0;
  scenario.reads.disputes = {
    rows: [{
      id: DISPUTE, job_id: JOB, status: "decided", decided_at: "2026-10-21T10:00:00Z",
      payout_split: { poster: o.posterShare, helper: 1 - o.posterShare }, decision_text: "Settled.",
      execution_status: "pending", execution_error: null, execution_transfer_id: null, execution_refund_id: null,
    }],
  };
  scenario.reads.jobs = {
    rows: [{
      id: JOB, title: "Assemble a bookshelf", status: "completed", payment_status: "escrow", helper_id: HELPR, customer_id: POSTER,
      budget: 40, urgent_fee: rush, helper_fee_percent: 10, helper_fee_flat_cents: 70, is_group_job: false, helpers_needed: null,
      stripe_payment_intent_id: "pi_1", stripe_session_id: null,
    }],
  };
  scenario.reads.gift_cards = { rows: [] };
  scenario.reads.platform_settings = { rows: [{ helper_fee_percent: 10 }] };
  scenario.reads.profiles = { rows: [{ stripe_account_id: "acct_helper", full_name: "Test Helpr", subscription_tier: "free", subscription_expires_at: null }] };
  scenario.reads.payout_transfers = { rows: [] };
  scenario.reads.payment_refunds = { rows: [] };
  scenario.writeSelectRows.disputes = [{ id: DISPUTE }];
  scenario.writeSelectRows.jobs = [{ id: JOB }];
  scenario.rpc.refund_agreement_for_dispute = o.amountCents === null ? null : {
    request_id: REQUEST, dispute_id: DISPUTE, job_id: JOB, poster_id: POSTER, helper_id: HELPR,
    amount_cents: o.amountCents, budget_cents: 4000, answered_at: "2026-10-21T10:00:00Z",
  };
  scenario.rpc.refund_requests_sweep = { closed: 0, expired: 0, declined: 0, failed: 0, errors: [] };
  // As the SQL: an agreement is handed out until its dispute is settled.
  scenario.rpc.refund_agreements_due = () =>
    o.amountCents === null || settledOnce() ? [] : [{ request_id: REQUEST, dispute_id: DISPUTE, job_id: JOB, held: false }];
  stripeMock.paymentIntents.retrieve.mockResolvedValue({ id: "pi_1", status: "succeeded", amount_received: 4500 + rush * 100, latest_charge: "ch_1" });
  stripeMock.accounts.retrieve.mockResolvedValue({ id: "acct_helper", payouts_enabled: true, charges_enabled: true, capabilities: { transfers: "active" } });
  stripeMock.transfers.create.mockResolvedValue({ id: "tr_1", transfer_group: `job_${JOB}` });
  stripeMock.refunds.create.mockImplementation(async (p: { amount: number }) => ({ id: "re_1", amount: p.amount, currency: "usd", status: "succeeded" }));
}

/** The split as a caller reaches it over HTTP. */
async function callSplit(headers: Record<string, string>, body: unknown) {
  const fn = await loadEdgeFunction("execute-dispute-split");
  return fn.fetch(fn.request({ method: "POST", headers, body }));
}

/** Runs the cron. Its HTTP call to the split is delivered to the real split. */
async function runSweep() {
  const sweep = await loadEdgeFunction("refund-request-sweep");
  const passThrough = globalThis.fetch;
  const splitAnswers: number[] = [];
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    if (String(input) !== SPLIT_URL) return passThrough(input, init);
    const res = await callSplit(init?.headers as Record<string, string>, JSON.parse(String(init?.body)));
    splitAnswers.push(res.status);
    return res;
  });
  const res = await sweep.fetch(sweep.request({ method: "POST", headers: { Authorization: `Bearer ${KEY}` }, body: {} }));
  return { status: res.status, body: JSON.parse(await res.text()) as Row, splitAnswers };
}

beforeEach(() => {
  resetEnv();
  resetStripeMock();
  resetSupabaseMock();
  resetSharedMocks();
});
afterEach(() => vi.unstubAllGlobals());

describe("an agreed refund, from the cron's hand-out to the money and the notices (JOB-466)", () => {
  it("part of the price on a rush job: one refund, one payout, both booked, both people told", async () => {
    world({ amountCents: 2000, urgentFee: 10, posterShare: 0.5 });
    const run = await runSweep();
    expect(run.splitAnswers).toEqual([200]);
    expect(run.status).toBe(200);
    expect(run.body).toMatchObject({ agreements_due: 1, settled: 1, refused: [] });

    // $20 asked and $5, the same half of the $10 rush fee.
    expect(refunds()).toHaveLength(1);
    expect(refunds()[0][0].amount).toBe(2500);
    // $20 + $5 of the rush fee, less the job's stamped 10% + 70c ($3.20): $21.80, paid to the cent (FTU-0805).
    expect(transfers()).toHaveLength(1);
    expect(transfers()[0][0].amount).toBe(2180);

    expect(written("payment_refunds")).toEqual([expect.objectContaining({ job_id: JOB, stripe_refund_id: "re_1", amount_cents: 2500 })]);
    expect(written("payout_transfers")).toEqual([
      expect.objectContaining({ job_id: JOB, helper_id: HELPR, stripe_transfer_id: "tr_1", amount_cents: 2180, initiated_by: "system" }),
    ]);
    expect(noticesTo(HELPR)).toEqual([expect.objectContaining({ title: "Settled as agreed: your share was sent", message: expect.stringContaining("$21.80") })]);
    expect(JSON.stringify(noticesTo(POSTER))).toContain("$25");
  });

  // MOQ-05 (12-28): why refund_request_part_limit answers 0 once any refund is on the job. If the split ever learns to
  // settle beside an earlier refund, this goes red and that limit can offer what is left.
  it.each([
    ["an admin's part refund of the job", { source: "admin_refund_general", stripe_payment_intent_id: "pi_1", amount_cents: 700 }],
    ["a refund of only the job's tip", { source: "charge.refunded", stripe_payment_intent_id: "pi_tip", amount_cents: 300 }],
  ])("%s is already recorded: the split refuses the agreed part, and nothing moves", async (_name, row) => {
    world({ amountCents: 2000, posterShare: 0.5 });
    scenario.reads.payment_refunds = { rows: [{ id: "pr-0", job_id: JOB, stripe_refund_id: "re_before", metadata: {}, ...row }] };
    const run = await runSweep();
    expect(run.splitAnswers).toEqual([409]);
    expect(run.body).toMatchObject({ settled: 0 });
    expect(refunds()).toHaveLength(0);
    expect(transfers()).toHaveLength(0);
    expect(JSON.stringify(scenario.writes)).toContain("money already moved by another path: refund re_before");
  });

  it("the next run finds nothing due: the money moves once", async () => {
    world({ amountCents: 2000, posterShare: 0.5 });
    await runSweep();
    vi.unstubAllGlobals();
    const again = await runSweep();
    expect(again.splitAnswers).toEqual([]);
    expect(again.body).toMatchObject({ agreements_due: 0, settled: 0 });
    expect(refunds()).toHaveLength(1);
    expect(transfers()).toHaveLength(1);
  });

  it("the whole price: the poster is refunded and the Helpr is paid nothing", async () => {
    world({ amountCents: 4000, posterShare: 1 });
    const run = await runSweep();
    expect(run.splitAnswers).toEqual([200]);
    expect(run.body).toMatchObject({ settled: 1 });
    expect(refunds()).toHaveLength(1);
    expect(refunds()[0][0].amount).toBeGreaterThanOrEqual(4000);
    expect(transfers()).toHaveLength(0);
    expect(written("payment_refunds")).toHaveLength(1);
    expect(written("payout_transfers")).toHaveLength(0);
    expect(noticesTo(POSTER).length).toBeGreaterThan(0);
  });

  it("declined: the database files the dispute and hands nothing out, so no money moves", async () => {
    world({ amountCents: null, posterShare: 0.5 });
    scenario.rpc.refund_requests_sweep = { closed: 0, expired: 0, declined: 1, failed: 0, errors: [] };
    const run = await runSweep();
    expect(run.status).toBe(200);
    expect(run.body).toMatchObject({ declined: 1, agreements_due: 0, settled: 0 });
    expect(refunds()).toHaveLength(0);
    expect(transfers()).toHaveLength(0);
  });

  it("handed out with no recorded agreement: the split refuses, nothing moves, and the run is red", async () => {
    world({ amountCents: null, posterShare: 0.5 });
    scenario.rpc.refund_agreements_due = [{ request_id: REQUEST, dispute_id: DISPUTE, job_id: JOB, held: false }];
    const run = await runSweep();
    expect(run.splitAnswers).toEqual([403]);
    expect(run.status).toBe(500);
    expect(refunds()).toHaveLength(0);
    expect(transfers()).toHaveLength(0);
  });

  it("the Helpr cannot be paid yet: the split refuses, nothing moves, and the run reports it as refused, not settled", async () => {
    world({ amountCents: 2000, posterShare: 0.5 });
    (scenario.reads.profiles.rows as Row[])[0].stripe_account_id = null;
    const run = await runSweep();
    expect(run.body).toMatchObject({ settled: 0, refused: [expect.objectContaining({ dispute_id: DISPUTE })] });
    expect(refunds()).toHaveLength(0);
    expect(transfers()).toHaveLength(0);
  });
});

describe("a Helpr Guarantee request that an admin decided (JOB-466)", () => {
  it("full refund: the job price goes back, the rush fee does not, and it is booked and told", async () => {
    world({ amountCents: null, urgentFee: 10, posterShare: 1 });
    scenario.rpc.guarantee_claim_for_dispute = "77777777-7777-4777-8777-777777777777";
    scenario.rpc.has_role = true;
    scenario.authUser = { id: ADMIN, email: "admin@test.com" };
    const res = await callSplit({ Authorization: "Bearer admin-jwt" }, { dispute_id: DISPUTE });
    expect(res.status).toBe(200);
    expect(refunds()).toHaveLength(1);
    expect(refunds()[0][0].amount).toBe(4000);
    expect(written("payment_refunds")).toEqual([expect.objectContaining({ job_id: JOB, amount_cents: 4000 })]);
    expect(JSON.stringify(noticesTo(POSTER))).toContain("$40");
    expect(settledOnce()).toBe(true);
  });
});
