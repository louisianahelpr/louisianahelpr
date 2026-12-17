// @mutate supabase/functions/stripe-webhook/handlers/paymentIntentPaymentFailed.ts | if (failedJob && (FUNDED_PAYMENT_STATES.has(String(failedJob.payment_status)) \|\| failedJob.payment_status === "cancelling")) { | if (false) {
// @mutate supabase/functions/stripe-webhook/handlers/paymentIntentPaymentFailed.ts | if (job.stripe_payment_intent_id !== piId) { | if (false) {
// @mutate supabase/functions/stripe-webhook/handlers/paymentIntentPaymentFailed.ts | if (!liveStatus \|\| !FAILED_PI_STATUSES.has(liveStatus)) { | if (false) {
// @mutate supabase/functions/stripe-webhook/handlers/paymentIntentPaymentFailed.ts | const hired = Boolean(job.helper_id && job.helper_confirmed_at); | const hired = Boolean(job.helper_id);
// @mutate supabase/functions/stripe-webhook/handlers/paymentIntentPaymentFailed.ts | : job.status === "in_progress" | : job.status === "in_progressX"
// @mutate supabase/functions/stripe-webhook/handlers/paymentIntentPaymentFailed.ts | if (job.payment_status === "released") { | if (false) {
// @mutate supabase/functions/stripe-webhook/handlers/paymentIntentPaymentFailed.ts | } else if (cancelOutcome === "cancelled") { | } else if (cancelOutcome === "cancelledX") {
// @mutate supabase/functions/stripe-webhook/handlers/paymentIntentPaymentFailed.ts | const cancelNotDeployed = rpcNotDeployed(cancelErr); | const cancelNotDeployed = !!cancelErr;
// @mutate supabase/functions/stripe-webhook/handlers/paymentIntentPaymentFailed.ts | } else if (cancelOutcome === "moved_on" \|\| cancelOutcome === "not_found") { | } else if (cancelOutcome === "not_found") {
// @mutate supabase/functions/stripe-webhook/handlers/paymentIntentPaymentFailed.ts | } else if (cancelOutcome !== "not_hired" && cancelOutcome !== "not_cancellable") { | } else if (false) {
// @mutate supabase/functions/stripe-webhook/handlers/paymentIntentPaymentFailed.ts | { p_job_id: job.id, p_payment_intent_id: piId, p_gift_card_id: giftCardId }, | { p_job_id: job.id, p_payment_intent_id: piId, p_gift_card_id: null },
// @mutate supabase/functions/stripe-webhook/handlers/paymentIntentPaymentFailed.ts | if (giftCardId && gift?.outcome !== "returned" && gift?.outcome !== "not_consumed" && gift?.outcome !== "already_restored") { | if (false) {
// @mutate supabase/functions/stripe-webhook/handlers/paymentIntentPaymentFailed.ts |  && gift?.outcome !== "already_restored") { | ) {
// @mutate supabase/functions/stripe-webhook/handlers/paymentIntentPaymentFailed.ts | link: crew.length > 0 \|\| hired ? null : checkoutNudgeLink(String(job.id)), | link: null,
/**
 * A bank (ACH) payment that fails on a job already marked FUNDED takes the job
 * out of escrow (ach-fix, 2026-10-17).
 *
 * The incident: real job 7440a72d was paid by us_bank_account. Checkout
 * completed 10-12 and the job went to 'escrow' while the debit was pending; on
 * 10-15 the debit failed (insufficient_funds, PI now requires_payment_method,
 * amount_received 0). payment_intent.payment_failed WAS delivered and
 * processed, but the handler only acted on null/unpaid/failed jobs, so it
 * acked "Stale payment_failed ignored" and the job stayed in escrow: hired,
 * offered, reminded and re-broadcast to Helprs as funded.
 *
 * ME-046 (10-16) stopped a NEW async checkout from setting escrow, but an ACH
 * debit can also fail AFTER it first succeeded (a late bank return), which
 * lands on an escrow job again. This file is the funded-job half of the class.
 *
 * Q1972 (owner, 2026-10-17): a HIRED job whose bank payment failed is
 * cancelled, with no fee and no strike, through
 * public.cancel_job_after_failed_bank_payment (20261017205845), which decides
 * under the row lock and writes the poster's and confirmed Helprs' notices in
 * the same transaction. The handler calls it first and keeps the Q1970 un-fund
 * for a job the RPC leaves alone (nobody hired, work done) or while the RPC is
 * not deployed yet. The RPC's own behaviour is proved in PGlite:
 * src/test/pglite/failedBankPaymentCancelsHiredJob.pglite.mjs.
 *
 * Runs the REAL webhook source via the edge harness; Stripe and Supabase are
 * doubled (handler logic, not a prod verification).
 */
import { describe, it, expect, beforeEach } from "vitest";
import { loadEdgeFunction, type EdgeHarness } from "./harness";
import { setEnv, resetEnv } from "./mocks/deno-runtime";
import { stripeMock, resetStripeMock } from "./mocks/stripe";
import { scenario, resetSupabaseMock } from "./mocks/supabase";
import { slackAlerts, resetSharedMocks } from "./mocks/shared";

async function loadConfigured(): Promise<EdgeHarness> {
  setEnv({
    SUPABASE_URL: "https://x.supabase.co",
    SUPABASE_SERVICE_ROLE_KEY: "service-key",
    STRIPE_SECRET_KEY: "sk_test_abc",
    STRIPE_WEBHOOK_SECRET: "whsec_test_secret",
  });
  return loadEdgeFunction("stripe-webhook");
}

function webhookRequest(fn: EdgeHarness) {
  return fn.request({
    rawBody: "{}",
    headers: { "stripe-signature": "t=1,v1=abc", "content-type": "application/json" },
  });
}

const PI = "pi_ach_funded";

function failedEvent(piId = PI, metadata: Record<string, string> = {}) {
  stripeMock.webhooks.constructEventAsync.mockResolvedValue({
    id: `evt_${piId}`,
    type: "payment_intent.payment_failed",
    data: { object: { id: piId, metadata: { job_id: "job-ach", ...metadata } } },
  });
}

function fundedJob(over: Record<string, unknown> = {}) {
  scenario.reads.jobs = {
    rows: [{
      id: "job-ach",
      customer_id: "poster-1",
      title: "Mow & Weed Eat Yard",
      status: "accepted",
      payment_status: "escrow",
      stripe_session_id: "cs_live_done",
      stripe_payment_intent_id: PI,
      // The incident's shape: offered to a Helpr who had NOT confirmed.
      helper_id: "helper-1",
      helper_confirmed_at: null,
      is_seed: false,
      ...over,
    }],
  };
}

const CANCEL_RPC = "cancel_job_after_failed_bank_payment";
/** gift_cards.payment_status in return_bounced_gift_card's verdict (a gift card's own column, where "paid" is legal), never a jobs row. */
const GIFT_CARD_PAID = "paid";
/** What the cancel RPC answers for this scenario. */
function cancelAnswers(outcome: string, extra: Record<string, unknown> = {}) {
  scenario.rpc[CANCEL_RPC] = { outcome, ...extra };
}
/** The RPC is not deployed yet (edge function shipped before its migration). */
function cancelNotDeployed() {
  scenario.rpcErrors = { ...(scenario.rpcErrors ?? {}), [CANCEL_RPC]: { message: "Could not find the function", code: "PGRST202" } };
}
const cancelCalls = () => (scenario.rpcCalls ?? []).filter((c) => c.name === CANCEL_RPC);

const jobUpdates = () => scenario.writes.filter((w) => w.table === "jobs" && w.op === "update");
const notices = () =>
  scenario.writes
    .filter((w) => w.table === "notifications")
    .flatMap((w) => (Array.isArray(w.payload) ? w.payload : [w.payload])) as Array<Record<string, unknown>>;

describe("payment_intent.payment_failed on a job marked funded", () => {
  beforeEach(() => {
    resetEnv();
    resetStripeMock();
    resetSupabaseMock();
    resetSharedMocks();
  });

  // Q1978: a failure that lands while the Helpr's payout is already moving
  // (transfer sent, job not yet flipped 'released'; or a dispute split under
  // its settlement claim) writes nothing and tells nobody; ops is paged once.
  // @mutate supabase/functions/stripe-webhook/handlers/paymentIntentPaymentFailed.ts | if (payoutMoving && job.payment_status !== "released") { | if (false) {
  // @mutate supabase/functions/stripe-webhook/handlers/paymentIntentPaymentFailed.ts |   const payoutMoving = (movingRows ?? []).length > 0 \|\| (claimRows ?? []).length > 0; |   const payoutMoving = (movingRows ?? []).length > 0;
  // @mutate supabase/functions/stripe-webhook/handlers/paymentIntentPaymentFailed.ts |     .neq("status", "failed")\n    .limit(1); |     .limit(1);
  // @mutate supabase/functions/stripe-webhook/handlers/paymentIntentPaymentFailed.ts |   if (movingErr) throw new Error(`payout_transfers read failed for job ${job.id}: ${movingErr.message}`); |
  describe("Q1978 the payout is already moving", () => {
    const hiredDone = () => fundedJob({ status: "completed", payment_status: "payout_pending", helper_confirmed_at: "2026-10-16T18:40:55Z" });
    const assertNothingWritten = () => {
      expect(cancelCalls()).toHaveLength(0);
      expect(jobUpdates()).toHaveLength(0);
      expect(notices()).toHaveLength(0);
      expect(slackAlerts.some((a) => /WHILE the payout was being sent/.test(String((a as { title?: string }).title)))).toBe(true);
      expect(slackAlerts.some((a) => /taken out of escrow/.test(String((a as { title?: string }).title)))).toBe(false);
    };

    it("a payout_transfers row (transfer sent, job not yet released): nothing is written, nobody is told, ops paged", async () => {
      const fn = await loadConfigured();
      failedEvent();
      hiredDone();
      scenario.reads.payout_transfers = { rows: [{ id: "pt-1", status: "pending" }] };
      cancelAnswers("not_cancellable");
      stripeMock.paymentIntents.retrieve.mockResolvedValue({ id: PI, status: "requires_payment_method" });
      const res = await fn.fetch(webhookRequest(fn));
      expect(res.status).toBe(200);
      assertNothingWritten();
      // A 'failed' row (money never left) does not count as moving.
      const q = (scenario.readQueries ?? []).find((r) => r.table === "payout_transfers");
      expect(q?.filters).toContainEqual({ op: "neq", column: "status", value: "failed" });
    });

    it("a held dispute settlement claim (a split in progress): nothing is written, ops paged", async () => {
      const fn = await loadConfigured();
      failedEvent();
      hiredDone();
      scenario.reads.payout_transfers = { rows: [] };
      scenario.reads.dispute_settlement_claims = { rows: [{ job_id: "job-ach", action: "split" }] };
      cancelAnswers("not_cancellable");
      stripeMock.paymentIntents.retrieve.mockResolvedValue({ id: PI, status: "requires_payment_method" });
      const res = await fn.fetch(webhookRequest(fn));
      expect(res.status).toBe(200);
      assertNothingWritten();
    });

    it("a read that fails throws (500, Stripe retries), nothing written", async () => {
      const fn = await loadConfigured();
      failedEvent();
      hiredDone();
      scenario.reads.payout_transfers = { error: { message: "timeout" } } as never;
      cancelAnswers("not_cancellable");
      stripeMock.paymentIntents.retrieve.mockResolvedValue({ id: PI, status: "requires_payment_method" });
      const res = await fn.fetch(webhookRequest(fn));
      expect(res.status).toBeGreaterThanOrEqual(500);
      expect(cancelCalls()).toHaveLength(0);
      expect(jobUpdates()).toHaveLength(0);
    });

    // The same check inside the RPC, under the job's row lock (20261102055222): its 'payout_moving' answer is the
    // released branch too, never the unknown-outcome throw.
    // @mutate supabase/functions/stripe-webhook/handlers/paymentIntentPaymentFailed.ts | } else if (cancelOutcome === "payout_moving") { | } else if (false) {
    it("the RPC answers payout_moving (a payout appeared after the read): nothing written, ops paged, acked", async () => {
      const fn = await loadConfigured();
      failedEvent();
      hiredDone();
      scenario.reads.payout_transfers = { rows: [] };
      scenario.reads.dispute_settlement_claims = { rows: [] };
      cancelAnswers("payout_moving", { payment_status: "payout_pending" });
      stripeMock.paymentIntents.retrieve.mockResolvedValue({ id: PI, status: "requires_payment_method" });
      const res = await fn.fetch(webhookRequest(fn));
      expect(res.status).toBe(200);
      expect(cancelCalls()).toHaveLength(1);
      expect(jobUpdates()).toHaveLength(0);
      expect(notices()).toHaveLength(0);
      expect(slackAlerts.some((a) => /WHILE the payout was being sent/.test(String((a as { title?: string }).title)))).toBe(true);
    });

    it("control: no payout row and no claim: the job is taken out of escrow as before", async () => {
      const fn = await loadConfigured();
      failedEvent();
      hiredDone();
      scenario.reads.payout_transfers = { rows: [] };
      scenario.reads.dispute_settlement_claims = { rows: [] };
      cancelAnswers("not_cancellable");
      scenario.writeSelectRows.jobs = [{ id: "job-ach" }];
      stripeMock.paymentIntents.retrieve.mockResolvedValue({ id: PI, status: "requires_payment_method" });
      await fn.fetch(webhookRequest(fn));
      expect(cancelCalls()).toHaveLength(1);
      expect(jobUpdates().map((w) => w.payload)).toEqual([{ payment_status: "failed", stripe_session_id: null }]);
    });
  });

  it("replays 7440a72d (hired, unconfirmed): the job is CANCELLED through the sanctioned RPC, pinned to its own PI", async () => {
    const fn = await loadConfigured();
    failedEvent();
    fundedJob();
    cancelAnswers("cancelled", { helpers_told: [] });
    stripeMock.paymentIntents.retrieve.mockResolvedValue({ id: PI, status: "requires_payment_method", amount_received: 0 });
    const res = await fn.fetch(webhookRequest(fn));
    expect(res.status).toBe(200);

    expect(cancelCalls().map((c) => c.args)).toEqual([{ p_job_id: "job-ach", p_payment_intent_id: PI, p_gift_card_id: null }]);
    // The RPC did the whole cancel: the handler writes no second jobs row and
    // no notice of its own (the RPC wrote the poster's in the same transaction).
    expect(jobUpdates()).toHaveLength(0);
    expect(notices()).toHaveLength(0);
    expect(slackAlerts.some((a) => /cancelled/.test(String((a as { title?: string }).title)))).toBe(true);
  });

  it("hired and confirmed: cancelled the same way; the handler adds no notice of its own", async () => {
    const fn = await loadConfigured();
    failedEvent();
    fundedJob({ helper_confirmed_at: "2026-10-16T18:40:55Z" });
    cancelAnswers("cancelled", { helpers_told: ["helper-1"] });
    stripeMock.paymentIntents.retrieve.mockResolvedValue({ id: PI, status: "requires_payment_method" });
    const res = await fn.fetch(webhookRequest(fn));
    expect(res.status).toBe(200);
    expect(cancelCalls()).toHaveLength(1);
    expect(jobUpdates()).toHaveLength(0);
    expect(notices()).toHaveLength(0);
  });

  it("a job part-paid by a gift card: the RPC is handed the gift the checkout spent, and a gift it did not give back pages ops", async () => {
    for (const [giftOutcome, pages] of [["returned", false], ["not_consumed", false], ["already_restored", false], ["not_deployed", true], ["checkout_open", true]] as const) {
      resetStripeMock();
      resetSupabaseMock();
      resetSharedMocks();
      const fn = await loadConfigured();
      failedEvent(PI, { gift_card_id: "gift-1" });
      fundedJob();
      cancelAnswers("cancelled", { helpers_told: [], gift: { outcome: giftOutcome } });
      stripeMock.paymentIntents.retrieve.mockResolvedValue({ id: PI, status: "requires_payment_method" });
      const res = await fn.fetch(webhookRequest(fn));
      expect(res.status, giftOutcome).toBe(200);
      expect(cancelCalls().map((c) => c.args), giftOutcome).toEqual([{ p_job_id: "job-ach", p_payment_intent_id: PI, p_gift_card_id: "gift-1" }]);
      // The gift goes back inside the RPC only: the handler never calls a
      // second gift return (exactly once).
      expect((scenario.rpcCalls ?? []).filter((c) => c.name !== CANCEL_RPC), giftOutcome).toEqual([]);
      const paged = slackAlerts.some((a) => /gift card was NOT returned/.test(String((a as { title?: string }).title)));
      expect(paged, giftOutcome).toBe(pages);
    }
  });

  it("the job moved on under the lock (another PI, refunded, released): nothing is written and nobody told", async () => {
    for (const outcome of ["moved_on", "not_found"]) {
      resetStripeMock();
      resetSupabaseMock();
      resetSharedMocks();
      const fn = await loadConfigured();
      failedEvent();
      fundedJob({ helper_confirmed_at: "2026-10-16T00:00:00Z" });
      cancelAnswers(outcome);
      stripeMock.paymentIntents.retrieve.mockResolvedValue({ id: PI, status: "requires_payment_method" });
      const res = await fn.fetch(webhookRequest(fn));
      expect(res.status, outcome).toBe(200);
      expect(jobUpdates(), outcome).toHaveLength(0);
      expect(notices(), outcome).toHaveLength(0);
    }
  });

  // @mutate supabase/functions/stripe-webhook/handlers/paymentIntentPaymentFailed.ts | } else if (cancelOutcome === "moved_on" && (cancelVerdict as { payment_status?: string }).payment_status === "cancelling") { | } else if (false) {
  it("a job mid-refund ('cancelling') is retried (500), so a refund that puts it back in escrow cannot swallow the failure", async () => {
    const fn = await loadConfigured();
    failedEvent();
    fundedJob();
    cancelAnswers("moved_on", { payment_status: "cancelling" });
    stripeMock.paymentIntents.retrieve.mockResolvedValue({ id: PI, status: "requires_payment_method" });
    const res = await fn.fetch(webhookRequest(fn));
    expect(res.status).toBe(500);
    expect(jobUpdates()).toHaveLength(0);
    expect(notices()).toHaveLength(0);
  });

  // Q1973: the job's ROW reads 'cancelling' (a poster refund holds it). It used to fall to the unpaid branch and be
  // acked with no write; it now throws so Stripe retries, and a later delivery after the put-back to 'escrow'
  // un-funds it. Both halves, the row as the webhook reads it.
  // @mutate supabase/functions/stripe-webhook/handlers/paymentIntentPaymentFailed.ts | if (failedJob && (FUNDED_PAYMENT_STATES.has(String(failedJob.payment_status)) \|\| failedJob.payment_status === "cancelling")) { | if (failedJob && FUNDED_PAYMENT_STATES.has(String(failedJob.payment_status))) {
  it("Q1973: a failure while the row is 'cancelling' is retried (500), and the retry after the put-back to escrow un-funds it", async () => {
    let fn = await loadConfigured();
    failedEvent();
    fundedJob({ status: "open", helper_id: null, payment_status: "cancelling" });
    cancelAnswers("moved_on", { payment_status: "cancelling" });
    stripeMock.paymentIntents.retrieve.mockResolvedValue({ id: PI, status: "requires_payment_method" });
    let res = await fn.fetch(webhookRequest(fn));
    expect(res.status, "mid-refund: Stripe must retry, never an ack").toBe(500);
    expect(cancelCalls(), "inventory floor: the cancel RPC was asked under its lock").toHaveLength(1);
    expect(jobUpdates()).toHaveLength(0);
    expect(notices()).toHaveLength(0);

    // The refund's put-back landed: the same event, redelivered, now finds 'escrow'.
    resetStripeMock();
    resetSupabaseMock();
    resetSharedMocks();
    fn = await loadConfigured();
    failedEvent();
    fundedJob({ status: "open", helper_id: null, payment_status: "escrow" });
    cancelAnswers("not_hired");
    scenario.writeSelectRows.jobs = [{ id: "job-ach" }];
    stripeMock.paymentIntents.retrieve.mockResolvedValue({ id: PI, status: "requires_payment_method", amount_received: 0 });
    res = await fn.fetch(webhookRequest(fn));
    expect(res.status).toBe(200);
    expect(jobUpdates().map((w) => w.payload)).toEqual([{ payment_status: "failed", stripe_session_id: null }]);
    expect(notices().map((x) => x.user_id)).toEqual(["poster-1"]);
  });

  // Q1973: a finished refund ('refunded') is not routed: nothing to un-fund, acked, nothing written.
  it("Q1973: a failure after the refund finished ('refunded') is acked with nothing written and no cancel asked", async () => {
    const fn = await loadConfigured();
    failedEvent();
    fundedJob({ status: "cancelled", helper_id: null, payment_status: "refunded" });
    stripeMock.paymentIntents.retrieve.mockResolvedValue({ id: PI, status: "requires_payment_method" });
    const res = await fn.fetch(webhookRequest(fn));
    expect(res.status).toBe(200);
    expect(cancelCalls()).toHaveLength(0);
    // The unpaid branch's write is pinned to a null/unpaid row, so it cannot touch a refunded one.
    for (const w of jobUpdates()) {
      expect(JSON.stringify(w.filters)).toMatch(/payment_status\.is\.null,payment_status\.eq\.unpaid/);
    }
  });

  // Q1971 + Q1876 (merged with the train's returnBouncedGift): a funded job
  // NOBODY was hired on was never paid for, so after the un-fund its gift goes
  // back exactly as an unpaid bounce's does. Q1975 part 2 (lead decision
  // 11-01: 'failed' wins): a hired job the RPC would not cancel (work done) is
  // never paid from the gift alone, so its gift goes back too. Only a cancel
  // RPC that is not deployed keeps it, and the page names it.
  // @mutate supabase/functions/stripe-webhook/handlers/paymentIntentPaymentFailed.ts | const giftAsked = Boolean(giftCardId) && (cancelOutcome === "not_hired" \|\| cancelOutcome === "not_cancellable"); | const giftAsked = false;
  // @mutate supabase/functions/stripe-webhook/handlers/paymentIntentPaymentFailed.ts | const giftAsked = Boolean(giftCardId) && (cancelOutcome === "not_hired" \|\| cancelOutcome === "not_cancellable"); | const giftAsked = Boolean(giftCardId);
  // @mutate supabase/functions/stripe-webhook/handlers/paymentIntentPaymentFailed.ts | const giftAsked = Boolean(giftCardId) && (cancelOutcome === "not_hired" \|\| cancelOutcome === "not_cancellable"); | const giftAsked = Boolean(giftCardId) && cancelOutcome === "not_hired";
  // @mutate supabase/functions/stripe-webhook/handlers/paymentIntentPaymentFailed.ts | if (giftBack === "returned" && job.customer_id) { | if (false) {
  // @mutate supabase/functions/stripe-webhook/handlers/paymentIntentPaymentFailed.ts | : ` Its checkout spent gift card ${giftCardId}, which is NOT returned | : ` Its checkout spent a gift card, which is NOT returned
  it("nobody hired, or work done: the un-fund gives the spent gift back through return_bounced_gift_card and says so; an undeployed cancel RPC keeps it and pages", async () => {
    const giftCalls = () => (scenario.rpcCalls ?? []).filter((c) => c.name === "return_bounced_gift_card");
    {
      const fn = await loadConfigured();
      failedEvent(PI, { gift_card_id: "gift-1" });
      fundedJob({ status: "open", helper_id: null });
      cancelAnswers("not_hired");
      scenario.rpc.return_bounced_gift_card = { outcome: "returned", credit_id: "gift-1", payment_status: GIFT_CARD_PAID };
      stripeMock.paymentIntents.retrieve.mockResolvedValue({ id: PI, status: "requires_payment_method" });
      const res = await fn.fetch(webhookRequest(fn));
      expect(res.status).toBe(200);
      expect(jobUpdates().map((w) => w.payload)).toEqual([{ payment_status: "failed", stripe_session_id: null }]);
      expect(giftCalls().map((c) => c.args)).toEqual([{ p_job_id: "job-ach", p_gift_card_id: "gift-1" }]);
      const n = notices();
      expect(n.map((x) => x.user_id)).toEqual(["poster-1", "poster-1"]);
      expect(String(n[0].message)).toMatch(/isn't paid for/);
      // JOB-117 (a) (audit 12-03): nobody hired, so the notice opens the job's finish link (it had no link).
      expect(n[0].link).toBe("/post-job?finish=job-ach");
      expect(String(n[0].message)).toMatch(/Tap to post it again with a card; your details are filled in\./);
      expect(n[1].title).toBe("Gift card returned");
      expect(String(n[1].message)).toMatch(/is back in your account/);
      expect(slackAlerts.some((a) => /NOT returned/.test(String((a as { message?: string }).message)))).toBe(false);
    }
    // Delta review of dcfde9884 #1: a gift-return error throws for a retry,
    // but only AFTER the poster's notice and the un-fund page went out.
    resetStripeMock();
    resetSupabaseMock();
    resetSharedMocks();
    {
      const fn = await loadConfigured();
      failedEvent(PI, { gift_card_id: "gift-1" });
      fundedJob({ status: "open", helper_id: null });
      cancelAnswers("not_hired");
      scenario.rpcErrors = { return_bounced_gift_card: { message: "canceling statement due to statement timeout", code: "57014" } };
      stripeMock.paymentIntents.retrieve.mockResolvedValue({ id: PI, status: "requires_payment_method" });
      const res = await fn.fetch(webhookRequest(fn));
      expect(res.status).toBe(500);
      expect(notices().map((x) => x.title)).toEqual(["Your bank payment failed"]);
      expect(slackAlerts.some((a) => /taken out of escrow/.test(String((a as { title?: string }).title)))).toBe(true);
    }
    resetStripeMock();
    resetSupabaseMock();
    resetSharedMocks();
    {
      const fn = await loadConfigured();
      failedEvent(PI, { gift_card_id: "gift-1" });
      fundedJob({ status: "completed", helper_confirmed_at: "2026-10-16T18:40:55Z" });
      cancelAnswers("not_cancellable", { status: "completed" });
      scenario.rpc.return_bounced_gift_card = { outcome: "returned", credit_id: "gift-1", payment_status: GIFT_CARD_PAID };
      stripeMock.paymentIntents.retrieve.mockResolvedValue({ id: PI, status: "requires_payment_method" });
      const res = await fn.fetch(webhookRequest(fn));
      expect(res.status).toBe(200);
      // Q1975 part 2: work done, never paid from the gift alone, so the gift goes back.
      expect(giftCalls().map((c) => c.args)).toEqual([{ p_job_id: "job-ach", p_gift_card_id: "gift-1" }]);
      expect(notices().some((x) => x.title === "Gift card returned")).toBe(true);
      expect(slackAlerts.some((a) => /NOT returned/.test(String((a as { message?: string }).message)))).toBe(false);
    }
    resetStripeMock();
    resetSupabaseMock();
    resetSharedMocks();
    {
      // The cancel RPC not deployed: nothing decided, the gift is kept for a person and the page names it.
      const fn = await loadConfigured();
      failedEvent(PI, { gift_card_id: "gift-1" });
      fundedJob({ status: "completed", helper_confirmed_at: "2026-10-16T18:40:55Z" });
      cancelNotDeployed();
      stripeMock.paymentIntents.retrieve.mockResolvedValue({ id: PI, status: "requires_payment_method" });
      const res = await fn.fetch(webhookRequest(fn));
      expect(res.status).toBe(200);
      expect(giftCalls()).toHaveLength(0);
      expect(notices().some((x) => /gift card/.test(String(x.message)))).toBe(false);
      expect(slackAlerts.some((a) => /gift card gift-1, which is NOT returned/.test(String((a as { message?: string }).message)))).toBe(true);
    }
  });

  // Q1971 (lh-money-escrow review of 56346b5eb #6): a redelivery on a job the
  // cancel RPC already cancelled reaches the train's gift-retry path (the job
  // is 'failed' with no checkout). It must not say "isn't posted ... load
  // your draft" about a cancelled job.
  // @mutate supabase/functions/stripe-webhook/handlers/paymentIntentPaymentFailed.ts | if (failedJob.status === "cancelled" \|\| hiredOrWorked) { | if (false) {
  // @mutate supabase/functions/stripe-webhook/handlers/paymentIntentPaymentFailed.ts | if (back === "returned" && failedJob.customer_id) { | if (false) {
  it("a redelivery on an auto-cancelled gift job that returns the gift says only that the gift is back", async () => {
    for (const [giftOutcome, told] of [["returned", true], ["not_consumed", false]] as const) {
      resetStripeMock();
      resetSupabaseMock();
      resetSharedMocks();
      const fn = await loadConfigured();
      failedEvent(PI, { gift_card_id: "gift-1" });
      fundedJob({ status: "cancelled", payment_status: "failed", stripe_session_id: null });
      scenario.writeSelectRows.jobs = [];
      scenario.rpc.return_bounced_gift_card = giftOutcome === "returned"
        ? { outcome: "returned", credit_id: "gift-1", payment_status: GIFT_CARD_PAID }
        : { outcome: "not_consumed", credit_id: "gift-1" };
      const res = await fn.fetch(webhookRequest(fn));
      expect(res.status, giftOutcome).toBe(200);
      expect(cancelCalls(), giftOutcome).toHaveLength(0);
      const n = notices();
      expect(n.some((x) => /isn't posted|load your draft/.test(String(x.message))), giftOutcome).toBe(false);
      expect(n.length, giftOutcome).toBe(told ? 1 : 0);
      if (told) {
        expect(n[0].title).toBe("Gift card returned");
        expect(String(n[0].message)).toMatch(/is back in your account/);
      }
    }
  });

  // Q2078: a hired or finished job the funded path left 'failed' (the cancel
  // RPC answered not_cancellable) told its poster "Your bank payment failed"
  // before the gift return threw. The redelivery's gift return must not add
  // "isn't posted ... load your draft": the job is hired or its work is done.
  // @mutate supabase/functions/stripe-webhook/handlers/paymentIntentPaymentFailed.ts | if (failedJob.status === "cancelled" \|\| hiredOrWorked) { | if (failedJob.status === "cancelled") {
  it("a redelivery on a hired or finished gift job that returns the gift says only that the gift is back", async () => {
    for (const over of [
      { status: "completed", helper_id: "helper-1", helper_confirmed_at: "2026-11-01T10:00:00Z" },
      { status: "in_progress", helper_id: "helper-1", helper_confirmed_at: "2026-11-01T10:00:00Z" },
    ]) {
      resetStripeMock();
      resetSupabaseMock();
      resetSharedMocks();
      const fn = await loadConfigured();
      failedEvent(PI, { gift_card_id: "gift-1" });
      fundedJob({ ...over, payment_status: "failed", stripe_session_id: null });
      scenario.writeSelectRows.jobs = [];
      scenario.rpc.return_bounced_gift_card = { outcome: "returned", credit_id: "gift-1", payment_status: GIFT_CARD_PAID };
      const res = await fn.fetch(webhookRequest(fn));
      expect(res.status, over.status).toBe(200);
      const n = notices();
      expect(n.some((x) => /isn't posted|load your draft/.test(String(x.message))), over.status).toBe(false);
      expect(n.length, over.status).toBe(1);
      expect(n[0].title).toBe("Gift card returned");
    }
  });

  it("an RPC error is retried (500) with nothing written; an answer the handler does not know is too", async () => {
    for (const setup of [
      () => { scenario.rpcErrors = { [CANCEL_RPC]: { message: "deadlock detected", code: "40P01" } }; },
      () => cancelAnswers("something_new"),
    ]) {
      resetStripeMock();
      resetSupabaseMock();
      resetSharedMocks();
      const fn = await loadConfigured();
      failedEvent();
      fundedJob();
      setup();
      stripeMock.paymentIntents.retrieve.mockResolvedValue({ id: PI, status: "requires_payment_method" });
      const res = await fn.fetch(webhookRequest(fn));
      expect(res.status).toBe(500);
      expect(jobUpdates()).toHaveLength(0);
      expect(notices()).toHaveLength(0);
    }
  });

  it("nobody hired (not_hired): Q1970's un-fund — out of escrow, poster told plainly", async () => {
    const fn = await loadConfigured();
    failedEvent();
    fundedJob({ status: "open", helper_id: null });
    cancelAnswers("not_hired");
    stripeMock.paymentIntents.retrieve.mockResolvedValue({ id: PI, status: "requires_payment_method", amount_received: 0 });
    const res = await fn.fetch(webhookRequest(fn));
    expect(res.status).toBe(200);

    const [w, ...rest] = jobUpdates();
    expect(rest).toHaveLength(0);
    expect(w?.payload).toEqual({ payment_status: "failed", stripe_session_id: null });
    // Pinned to the PI that funded it and to a funded state, so a concurrent
    // refund/cancel/release wins.
    expect(w?.filters).toEqual(expect.arrayContaining([
      { op: "eq", column: "stripe_payment_intent_id", value: PI },
      { op: "in", column: "payment_status", value: ["escrow", "payout_pending"] },
    ]));

    const n = notices();
    expect(n.map((x) => x.user_id)).toEqual(["poster-1"]);
    expect(String(n[0].message)).toMatch(/bank payment .* didn't go through/);
    expect(String(n[0].message)).toMatch(/isn't paid for/);
    expect(slackAlerts.length).toBeGreaterThan(0);
  });

  it("before the RPC is deployed (PGRST202) the hired job still leaves escrow; only a confirmed Helpr is told", async () => {
    for (const [confirmedAt, users] of [[null, ["poster-1"]], ["2026-10-16T18:40:55Z", ["helper-1", "poster-1"]]] as const) {
      resetStripeMock();
      resetSupabaseMock();
      resetSharedMocks();
      const fn = await loadConfigured();
      failedEvent();
      fundedJob({ helper_confirmed_at: confirmedAt });
      cancelNotDeployed();
      stripeMock.paymentIntents.retrieve.mockResolvedValue({ id: PI, status: "requires_payment_method" });
      const res = await fn.fetch(webhookRequest(fn));
      expect(res.status).toBe(200);
      expect(jobUpdates()[0]?.payload).toEqual({ payment_status: "failed", stripe_session_id: null });
      const n = notices();
      expect(n.map((x) => x.user_id).sort()).toEqual([...users]);
      if (confirmedAt) {
        expect(String(n.find((x) => x.user_id === "helper-1")!.message)).toMatch(/don't start work/);
        // A hired job is not "hireable again" and cannot be re-checked-out from
        // My Posts (which hides 'failed'): no promise of a button that isn't there.
        const poster = n.find((x) => x.user_id === "poster-1")!;
        expect(String(poster.message)).not.toMatch(/hire|pay again|Post a job/i);
        expect(poster.link).toBeNull();
      }
    }
  });

  it("not yet deployed: a Helpr mid-job is asked to stop; work done (not_cancellable): the payout is on hold", async () => {
    for (const [over, want, setup] of [
      [{ status: "in_progress" }, /stop work on it/, cancelNotDeployed],
      [{ status: "completed", payment_status: "payout_pending" }, /payout for it is on hold/, () => cancelAnswers("not_cancellable")],
    ] as const) {
      resetStripeMock();
      resetSupabaseMock();
      resetSharedMocks();
      const fn = await loadConfigured();
      failedEvent();
      fundedJob({ helper_confirmed_at: "2026-10-16T00:00:00Z", ...over });
      setup();
      stripeMock.paymentIntents.retrieve.mockResolvedValue({ id: PI, status: "requires_payment_method" });
      await fn.fetch(webhookRequest(fn));
      const helper = notices().find((x) => x.user_id === "helper-1");
      expect(String(helper?.message), JSON.stringify(over)).toMatch(want);
    }
  });

  it("zero rows (a refund, cancel or release moved the job first) tells nobody", async () => {
    const fn = await loadConfigured();
    failedEvent();
    fundedJob({ helper_confirmed_at: "2026-10-16T00:00:00Z", status: "completed" });
    cancelAnswers("not_cancellable");
    stripeMock.paymentIntents.retrieve.mockResolvedValue({ id: PI, status: "requires_payment_method" });
    scenario.writeSelectRows["jobs:update"] = [];
    const res = await fn.fetch(webhookRequest(fn));
    expect(res.status).toBe(200);
    expect(notices()).toHaveLength(0);
  });

  it("payout_pending is taken out too, so the scheduled payout never selects it", async () => {
    const fn = await loadConfigured();
    failedEvent();
    fundedJob({ payment_status: "payout_pending", status: "completed", helper_confirmed_at: "2026-10-16T00:00:00Z" });
    cancelAnswers("not_cancellable");
    stripeMock.paymentIntents.retrieve.mockResolvedValue({ id: PI, status: "canceled" });
    await fn.fetch(webhookRequest(fn));
    expect(jobUpdates()[0]?.payload).toMatchObject({ payment_status: "failed" });
  });

  it("a live PI that is NOT failed (retried and processing, or succeeded) is left alone", async () => {
    for (const status of ["processing", "succeeded", "requires_action"]) {
      resetStripeMock();
      resetSupabaseMock();
      resetSharedMocks();
      const fn = await loadConfigured();
      failedEvent();
      fundedJob();
      stripeMock.paymentIntents.retrieve.mockResolvedValue({ id: PI, status });
      await fn.fetch(webhookRequest(fn));
      expect(jobUpdates(), status).toHaveLength(0);
      expect(notices(), status).toHaveLength(0);
      expect(cancelCalls(), status).toHaveLength(0);
    }
  });

  it("a failure for a DIFFERENT PaymentIntent than the one that funded the job is ignored", async () => {
    const fn = await loadConfigured();
    failedEvent("pi_old_card_decline");
    fundedJob();
    stripeMock.paymentIntents.retrieve.mockResolvedValue({ id: "pi_old_card_decline", status: "requires_payment_method" });
    await fn.fetch(webhookRequest(fn));
    expect(cancelCalls()).toHaveLength(0);
    expect(jobUpdates()).toHaveLength(0);
    expect(notices()).toHaveLength(0);
  });

  it("already released: writes nothing and pages (the Helpr was paid from money that never arrived)", async () => {
    const fn = await loadConfigured();
    failedEvent();
    fundedJob({ payment_status: "released", status: "completed" });
    stripeMock.paymentIntents.retrieve.mockResolvedValue({ id: PI, status: "requires_payment_method" });
    await fn.fetch(webhookRequest(fn));
    expect(cancelCalls()).toHaveLength(0); // a released job stays page-only
    expect(jobUpdates()).toHaveLength(0);
    expect(slackAlerts.some((a) => (a as { severity?: string }).severity === "critical")).toBe(true);
  });

  it("a Stripe read error is retried (500), never decided on the event alone", async () => {
    const fn = await loadConfigured();
    failedEvent();
    fundedJob();
    stripeMock.paymentIntents.retrieve.mockRejectedValue(new Error("stripe down"));
    const res = await fn.fetch(webhookRequest(fn));
    expect(res.status).toBe(500);
    expect(cancelCalls()).toHaveLength(0);
    expect(jobUpdates()).toHaveLength(0);
  });
});

// pi_3UPmYCKp2H4b7tEC07QmgrHJ (job 7440a72d): the job was cancelled after its
// bank debit failed, but the PaymentIntent stayed requires_payment_method
// (Stripe GET, 2026-10-25). The ACH-failure path now cancels it at Stripe,
// only when its checkout is COMPLETE (a card declined in an OPEN checkout can
// still be paid with another card).
// @mutate supabase/functions/stripe-webhook/handlers/paymentIntentPaymentFailed.ts |     logStep("Hired job's bank payment failed — job cancelled", { jobId: job.id, piId, liveStatus, helpersTold: told.length });\n    await cancelDeadBankPayment(stripe, piId, String(job.id), logStep, job.is_seed ?? false); |     logStep("Hired job's bank payment failed — job cancelled", { jobId: job.id, piId, liveStatus, helpersTold: told.length });
// @mutate supabase/functions/stripe-webhook/handlers/paymentIntentPaymentFailed.ts |   logStep("Funded job's payment failed — taken out of escrow", { jobId: job.id, piId, from: job.payment_status, liveStatus });\n  await cancelDeadBankPayment(stripe, piId, String(job.id), logStep, job.is_seed ?? false); |   logStep("Funded job's payment failed — taken out of escrow", { jobId: job.id, piId, from: job.payment_status, liveStatus });
// @mutate supabase/functions/stripe-webhook/handlers/paymentIntentPaymentFailed.ts |     if (!session \|\| session.status !== "complete") { |     if (!session) {
// @mutate supabase/functions/stripe-webhook/handlers/paymentIntentPaymentFailed.ts |     if (status !== "requires_payment_method") { |     if (false) {
describe("payment_intent.payment_failed: the dead bank payment is cancelled at Stripe", () => {
  beforeEach(() => {
    resetEnv();
    resetStripeMock();
    resetSupabaseMock();
    resetSharedMocks();
  });
  const cancelled = () => stripeMock.paymentIntents.cancel.mock.calls;
  const sessionIs = (status: string | null) =>
    stripeMock.checkout.sessions.list.mockResolvedValue({ data: status ? [{ id: "cs_live_done", status }] : [] });

  it("7440a72d's shape (hired, cancelled by the RPC): the requires_payment_method PI is cancelled, once, keyed to the PI", async () => {
    const fn = await loadConfigured();
    failedEvent();
    fundedJob();
    cancelAnswers("cancelled", { helpers_told: [] });
    stripeMock.paymentIntents.retrieve.mockResolvedValue({ id: PI, status: "requires_payment_method", amount_received: 0 });
    sessionIs("complete");
    stripeMock.paymentIntents.cancel.mockResolvedValue({ id: PI, status: "canceled" });
    const res = await fn.fetch(webhookRequest(fn));
    expect(res.status).toBe(200);
    expect(cancelled()).toEqual([[PI, { cancellation_reason: "abandoned" }, { idempotencyKey: `cancel-failed-bank-payment-${PI}` }]]);
  });

  it("nobody hired (un-funded by the handler): cancelled too", async () => {
    const fn = await loadConfigured();
    failedEvent();
    fundedJob({ helper_id: null });
    cancelAnswers("not_hired");
    scenario.writeSelectRows.jobs = [{ id: "job-ach" }];
    stripeMock.paymentIntents.retrieve.mockResolvedValue({ id: PI, status: "requires_payment_method" });
    sessionIs("complete");
    stripeMock.paymentIntents.cancel.mockResolvedValue({ id: PI, status: "canceled" });
    const res = await fn.fetch(webhookRequest(fn));
    expect(res.status).toBe(200);
    expect(cancelled()).toHaveLength(1);
  });

  it("never cancels a PaymentIntent whose checkout is still open, or that has no checkout", async () => {
    for (const status of ["open", null]) {
      resetStripeMock();
      resetSupabaseMock();
      resetSharedMocks();
      const fn = await loadConfigured();
      failedEvent();
      fundedJob();
      cancelAnswers("cancelled", { helpers_told: [] });
      stripeMock.paymentIntents.retrieve.mockResolvedValue({ id: PI, status: "requires_payment_method" });
      sessionIs(status);
      const res = await fn.fetch(webhookRequest(fn));
      expect(res.status, String(status)).toBe(200);
      expect(cancelled(), String(status)).toHaveLength(0);
    }
  });

  it("an already-cancelled PaymentIntent is left alone", async () => {
    const fn = await loadConfigured();
    failedEvent();
    fundedJob();
    cancelAnswers("cancelled", { helpers_told: [] });
    stripeMock.paymentIntents.retrieve.mockResolvedValue({ id: PI, status: "canceled" });
    sessionIs("complete");
    const res = await fn.fetch(webhookRequest(fn));
    expect(res.status).toBe(200);
    expect(cancelled()).toHaveLength(0);
  });

  it("a Stripe error on the cancel never fails the event (the job is settled): ops is paged to cancel it by hand", async () => {
    const fn = await loadConfigured();
    failedEvent();
    fundedJob();
    cancelAnswers("cancelled", { helpers_told: [] });
    stripeMock.paymentIntents.retrieve.mockResolvedValue({ id: PI, status: "requires_payment_method" });
    sessionIs("complete");
    stripeMock.paymentIntents.cancel.mockRejectedValue(new Error("Stripe is down"));
    const res = await fn.fetch(webhookRequest(fn));
    expect(res.status).toBe(200);
    expect(slackAlerts.some((a) => (a as { title?: string }).title === "A failed bank payment could not be cancelled at Stripe")).toBe(true);
  });
});
