/**
 * Q342 + Q343: the stripe-webhook writes that closed (or failed to close) an
 * escrow's record, run through the REAL function source.
 *
 * Q342: a LOST chargeback on a job whose internal dispute was decided but whose
 * split never ran left that dispute decided/'pending' forever: the split
 * refuses a 'chargeback' job, supersede and the no-payment close refuse too.
 * The lost branch now calls settle_dispute_by_chargeback (proved in PGlite by
 * src/test/pglite/chargebackLostClosesDecidedDispute.pglite.mjs) and pages on
 * every answer but "nothing to close".
 *
 * Q343: charge.refunded set payment_status='refunded' matched on id alone, so
 * a full refund overwrote 'released' (the Helpr was already paid: the platform
 * paid twice and the row hid it) and 'chargeback'. It is a compare-and-set on
 * REFUND_CLOSABLE_PAYMENT_STATES now; anything else pages and is left alone.
 *
 * @mutate supabase/functions/stripe-webhook/handlers/chargeDisputeClosed.ts | await closeDecidedDisputeOnLostChargeback( | void (
 * @mutate supabase/functions/stripe-webhook/handlers/chargeDisputeClosed.ts | if (outcome === "no_unsettled_dispute") return outcome; | if (outcome !== "closed") return outcome;
 * @mutate supabase/functions/stripe-webhook/handlers/chargeDisputeClosed.ts | _disputed_cents: dispute.amount, | _disputed_cents: chargeCents,
 * @mutate supabase/functions/stripe-webhook/handlers/chargeRefunded.ts | .in("payment_status", [...REFUND_CLOSABLE_PAYMENT_STATES]) | .neq("id", "")
 * @mutate supabase/functions/stripe-webhook/handlers/chargeRefunded.ts | "escrow", "payout_pending", "cancelling", | "escrow", "payout_pending", "cancelling", "released", "chargeback",
 * @mutate supabase/functions/stripe-webhook/handlers/chargeDisputeClosed.ts | if (decidedClose !== "closed" && lost.rows === 0 | if (lost.rows === 0
 * @mutate supabase/functions/stripe-webhook/handlers/chargeRefunded.ts | && nowStatus !== "refunded") { | ) {
 *
 * Q449: a WON chargeback on a job an internal hold still holds (a decided
 * split that has not run) left it 'chargeback' forever; it now restores the
 * pre-chargeback payment state, keeping the hold's markers.
 * Q450: a FULL refund made outside the split (the Stripe Dashboard) on a
 * decided-but-unexecuted dispute left it pending forever; charge.refunded now
 * closes it via settle_dispute_by_external_refund, keyed on WHO refunded.
 *
 * @mutate supabase/functions/stripe-webhook/handlers/chargeDisputeClosed.ts | } else if (repaid.rows === 0 && held && closedJob.payment_status === "chargeback") { | } else if (false) {
 * @mutate supabase/functions/stripe-webhook/handlers/chargeDisputeClosed.ts | disputed_at: closedJob.disputed_at ?? new Date().toISOString(), | disputed_at: null,
 * @mutate supabase/functions/stripe-webhook/handlers/chargeDisputeClosed.ts | if (hold.readError) { | if (false) {
 * @mutate supabase/functions/stripe-webhook/handlers/chargeDisputeClosed.ts | .eq("status", closedJob.status) |
 * @mutate supabase/functions/stripe-webhook/handlers/chargeRefunded.ts | if (nowRefunded) { | if (false) {
 * @mutate supabase/functions/stripe-webhook/handlers/chargeRefunded.ts | if (decisions.length === 0) return "no_unsettled_dispute"; |
 * @mutate supabase/functions/stripe-webhook/handlers/chargeRefunded.ts | if (crew) { | if (false) {
 * @mutate supabase/functions/stripe-webhook/handlers/chargeRefunded.ts | severity: helperShare > 0 ? "critical" : "warning", | severity: "warning",
 * @mutate supabase/functions/stripe-webhook/handlers/chargeDisputeClosed.ts | hold.unsettledExecutionStatus !== "crew_fanout" && |
 * @mutate supabase/functions/stripe-webhook/handlers/chargeDisputeClosed.ts | closedJob.is_group_job !== true && |
 * @mutate supabase/functions/stripe-webhook/handlers/chargeDisputeClosed.ts | hold.unsettledDisputeId != null && hold.unsettledDisputeId !== "unknown" && | hold.unsettledDisputeId != null &&
 * @mutate supabase/functions/stripe-webhook/handlers/chargeDisputeClosed.ts | holdReasons(closedJob, { openDisputeId: hold.openDisputeId, reversedTransferId: hold.reversedTransferId }).length === 0; | true;
 * @mutate supabase/functions/stripe-webhook/handlers/chargeDisputeClosed.ts | return job.payout_scheduled_at ? "payout_pending" : "escrow"; | return "payout_pending";
 * @mutate supabase/functions/stripe-webhook/handlers/chargeDisputeClosed.ts | wonNeedsHuman = true; |
 * @mutate supabase/functions/stripe-webhook/handlers/chargeDisputeClosed.ts | severity: outcome === "won" ? (wonNeedsHuman ? "critical" : "info") | severity: outcome === "won" ? (wonNeedsHuman ? "warning" : "info")
 * @mutate supabase/functions/stripe-webhook/handlers/_chargebackHold.ts | ? "a settlement of this job is running or stopped part-way (a settlement claim is held)" | ? `dispute ${hold.unsettledDisputeId} is decided and its split has not executed`
 * @mutate supabase/functions/stripe-webhook/handlers/chargeDisputeClosed.ts |           : wonNeedsHuman\n          ? " It stays blocked as |           : true\n          ? " It stays blocked as
 * @mutate supabase/functions/stripe-webhook/handlers/chargeRefunded.ts | if (outcome === "busy") { | if (false) {
 * @mutate supabase/functions/stripe-webhook/handlers/chargeRefunded.ts | if (outside.length === 0 && bySplit.every((r) => splitOf(r) === decidedId)) { | if (false) {
 *
 * Q1193: a webhook's minimal Charge carries no `refunds`; the handler lists them.
 *
 * @mutate supabase/functions/stripe-webhook/handlers/chargeRefunded.ts |     : await listChargeRefunds(); |     : [];
 * @mutate supabase/functions/stripe-webhook/handlers/chargeRefunded.ts | throw new Error(`Could not list the refunds on charge ${charge.id}: ${String(e)}`); | return [];
 * @mutate supabase/functions/stripe-webhook/handlers/chargeRefunded.ts | listed ??= (async () => { | listed = (async () => {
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

function post(fn: EdgeHarness) {
  return fn.fetch(fn.request({ rawBody: "{}", headers: { "stripe-signature": "t=1,v1=abc" } }));
}

type Alert = { title: string; severity?: string; message?: string };
const alerts = () => slackAlerts as unknown as Alert[];

beforeEach(() => {
  resetEnv();
  resetStripeMock();
  resetSupabaseMock();
  resetSharedMocks();
});

describe("Q342: a lost chargeback closes a decided-but-unexecuted dispute", () => {
  function closed(id: string, status: string, amount = 5000) {
    stripeMock.webhooks.constructEventAsync.mockResolvedValue({
      id,
      type: "charge.dispute.closed",
      data: { object: { id: `dp_${id}`, status, amount, payment_intent: "pi_disputed", charge: "ch_d" } },
    });
    stripeMock.charges.retrieve.mockResolvedValue({ id: "ch_d", amount: 5000, amount_captured: 5000 });
  }
  const decidedJob = {
    id: "job-decided", customer_id: "p", helper_id: "h", title: "Gutter clean",
    dispute_status: "resolved", disputed_at: "2026-09-20T00:00:00.000Z",
    payment_status: "chargeback", status: "completed", payout_scheduled_at: null,
  };
  const rpcCalls = () => (scenario.rpcCalls ?? []).filter((c) => c.name === "settle_dispute_by_chargeback");

  it("calls settle_dispute_by_chargeback with the job, the Stripe dispute and both amounts", async () => {
    const fn = await loadConfigured();
    closed("evt_q342_close", "lost");
    scenario.reads.jobs = { rows: [decidedJob] };
    scenario.rpc.settle_dispute_by_chargeback = {
      outcome: "closed", dispute_id: "d-1", payout_split: { poster: 0.5, helper: 0.5 },
    };
    const res = await post(fn);
    expect(res.status).toBe(200);
    expect(rpcCalls()).toHaveLength(1);
    expect(rpcCalls()[0].args).toEqual({
      _job_id: "job-decided",
      _stripe_dispute_id: "dp_evt_q342_close",
      _disputed_cents: 5000,
      _charge_cents: 5000,
    });
    const a = alerts().find((x) => /dispute closed, nothing left to split/i.test(x.title));
    expect(a, JSON.stringify(alerts().map((x) => x.title))).toBeDefined();
    // A decision that gave the Helpr a share the platform no longer holds says so.
    expect(a?.message).toMatch(/Helpr a share/);
  });

  it("pages ops (critical) when the close answers needs_human, e.g. a partial chargeback", async () => {
    const fn = await loadConfigured();
    closed("evt_q342_partial", "lost", 2000);
    scenario.reads.jobs = { rows: [decidedJob] };
    scenario.rpc.settle_dispute_by_chargeback = {
      outcome: "needs_human", dispute_id: "d-1", reason: "the bank took back 2000 of 5000 cents",
      payout_split: { poster: 1, helper: 0 },
    };
    const res = await post(fn);
    expect(res.status).toBe(200);
    expect(rpcCalls()[0].args).toMatchObject({ _disputed_cents: 2000, _charge_cents: 5000 });
    const a = alerts().find((x) => /settle it by hand/i.test(x.title));
    expect(a?.severity).toBe("critical");
    expect(a?.message).toMatch(/2000 of 5000/);
  });

  it("stays quiet when there is no decided dispute to close", async () => {
    const fn = await loadConfigured();
    closed("evt_q342_none", "lost");
    scenario.reads.jobs = { rows: [{ ...decidedJob, dispute_status: "stripe_chargeback" }] };
    scenario.rpc.settle_dispute_by_chargeback = { outcome: "no_unsettled_dispute" };
    await post(fn);
    expect(rpcCalls()).toHaveLength(1);
    expect(alerts().some((x) => /decided dispute/i.test(x.title))).toBe(false);
  });

  it("a DB error on the close throws (non-2xx) so Stripe redelivers, and pages", async () => {
    const fn = await loadConfigured();
    closed("evt_q342_err", "lost");
    scenario.reads.jobs = { rows: [decidedJob] };
    scenario.rpcErrors = { settle_dispute_by_chargeback: { message: "connection reset" } };
    const res = await post(fn);
    expect(res.status).toBeGreaterThanOrEqual(500);
    expect(alerts().some((x) => /decided dispute NOT closed/i.test(x.title) && x.severity === "critical")).toBe(true);
  });

  it("a failed charge read throws (Stripe redelivers) instead of stranding the dispute (review L1)", async () => {
    const fn = await loadConfigured();
    closed("evt_q342_ch_err", "lost");
    stripeMock.charges.retrieve.mockRejectedValue(new Error("stripe down"));
    scenario.reads.jobs = { rows: [decidedJob] };
    const res = await post(fn);
    expect(res.status).toBeGreaterThanOrEqual(500);
    expect(rpcCalls()).toHaveLength(0);
  });

  it("a Helpr share the close leaves unpaid becomes a lasting admin notice, and both parties are told once (review M2)", async () => {
    const fn = await loadConfigured();
    closed("evt_q342_notices", "lost");
    scenario.reads.jobs = { rows: [decidedJob] };
    scenario.reads.user_roles = { rows: [{ user_id: "admin-1" }] };
    // The Helpr WAS told their payout was on hold, so the old lost-branch
    // notice would fire too without the dedupe.
    scenario.reads.notifications = { rows: [{ id: "n-hold" }] };
    scenario.rpc.settle_dispute_by_chargeback = {
      outcome: "closed", dispute_id: "d-1", payout_split: { poster: 0.5, helper: 0.5 },
    };
    await post(fn);
    const notes = scenario.writes.filter((w) => w.table === "notifications" && w.op === "insert")
      .map((w) => w.payload as Record<string, unknown>);
    expect(notes.some((n) => n.user_id === "admin-1" && /Helpr share unpaid/.test(String(n.title)))).toBe(true);
    expect(notes.filter((n) => n.user_id === "p" && /closed by your bank/i.test(String(n.title)))).toHaveLength(1);
    // The Helpr gets the close notice and NOT also the lost branch's "stays on hold" one.
    expect(notes.filter((n) => n.user_id === "h")).toHaveLength(1);
  });

  it("the close is only attempted on a LOST outcome (won and warning_closed return the money)", async () => {
    for (const status of ["won", "warning_closed"]) {
      resetSupabaseMock();
      const fn = await loadConfigured();
      closed(`evt_q342_${status}`, status);
      scenario.reads.jobs = { rows: [decidedJob] };
      await post(fn);
      expect(rpcCalls(), status).toHaveLength(0);
    }
  });
});

describe("Q343: charge.refunded is a compare-and-set on the refundable states", () => {
  function refunded(id: string) {
    stripeMock.webhooks.constructEventAsync.mockResolvedValue({
      id,
      type: "charge.refunded",
      data: { object: { id: `ch_${id}`, payment_intent: "pi_r", amount: 5000, amount_refunded: 5000, currency: "usd", refunds: { data: [{ id: `re_${id}`, amount: 5000 }] } } },
    });
  }
  const statusWrite = () =>
    scenario.writes.find((w) => w.table === "jobs" && w.op === "update" && "payment_status" in (w.payload as object));

  it("escrow -> refunded, with the CAS filter and an observable row count", async () => {
    const fn = await loadConfigured();
    refunded("evt_q343_escrow");
    scenario.reads.jobs = { rows: [{ id: "job-r", customer_id: "p", title: "Job", payment_status: "escrow" }] };
    await post(fn);
    const w = statusWrite();
    expect((w?.payload as Record<string, unknown>).payment_status).toBe("refunded");
    const cas = w?.filters.find((f) => f.column === "payment_status");
    expect(cas?.op).toBe("in");
    expect(cas?.value).not.toContain("released");
    expect(cas?.value).not.toContain("chargeback");
    expect(w?.selectCols).toBe("id");
  });

  for (const prior of ["released", "chargeback"]) {
    it(`a full refund on a '${prior}' job never overwrites it, pages critical, and still writes the ledger`, async () => {
      const fn = await loadConfigured();
      refunded(`evt_q343_${prior}`);
      scenario.reads.jobs = { rows: [{ id: "job-r", customer_id: "p", title: "Job", payment_status: prior }] };
      const res = await post(fn);
      expect(res.status).toBe(200);
      expect(statusWrite()).toBeUndefined();
      expect(alerts().some((x) => x.severity === "critical" && x.title.includes(`'${prior}'`))).toBe(true);
      expect(scenario.writes.some((w) => w.table === "payment_refunds")).toBe(true);
    });
  }

  it("zero rows on a closable state (moved since the read) pages instead of passing silently", async () => {
    const fn = await loadConfigured();
    refunded("evt_q343_zero");
    scenario.reads.jobs = { rows: [{ id: "job-r", customer_id: "p", title: "Job", payment_status: "payout_pending" }] };
    scenario.writeSelectRows["jobs:update"] = [];
    await post(fn);
    expect(alerts().some((x) => /changed underneath/i.test(x.title))).toBe(true);
  });

  it("zero rows because the refund path already wrote 'refunded' is quiet (review L2)", async () => {
    const fn = await loadConfigured();
    refunded("evt_q343_raced");
    scenario.reads.jobs = {
      rows: [{ payment_status: "refunded" }],
      selectOverrides: [{ includes: "customer_id", result: { rows: [{ id: "job-r", customer_id: "p", title: "Job", payment_status: "cancelling" }] } }],
    };
    scenario.writeSelectRows["jobs:update"] = [];
    await post(fn);
    expect(alerts().some((x) => x.severity === "critical")).toBe(false);
  });

  it("an already-refunded job (redelivery, or another path's own write) is a quiet no-op", async () => {
    const fn = await loadConfigured();
    refunded("evt_q343_again");
    scenario.reads.jobs = { rows: [{ id: "job-r", customer_id: "p", title: "Job", payment_status: "refunded" }] };
    await post(fn);
    expect(statusWrite()).toBeUndefined();
    expect(alerts().some((x) => x.severity === "critical")).toBe(false);
  });
});

describe("Q449: a WON chargeback lets a decided split run", () => {
  const HELD_AT = "2026-09-20T00:00:00.000Z";
  function won(id: string) {
    stripeMock.webhooks.constructEventAsync.mockResolvedValue({
      id,
      type: "charge.dispute.closed",
      data: { object: { id: `dp_${id}`, status: "won", amount: 5000, payment_intent: "pi_disputed", charge: "ch_d" } },
    });
  }
  // What rpc_decide_dispute leaves (completed / resolved / disputed_at) after
  // charge.dispute.created blocked the escrow as 'chargeback'.
  const decidedJob = {
    id: "job-decided", customer_id: "p", helper_id: "h", title: "Gutter clean",
    dispute_status: "resolved", disputed_at: HELD_AT,
    payment_status: "chargeback", status: "completed", payout_scheduled_at: null,
  };
  const decidedRow = { id: "d-1", execution_status: "pending", payout_split: { poster: 0.5, helper: 0.5 } };
  const jobUpdates = () => scenario.writes.filter((w) => w.table === "jobs" && w.op === "update");
  const payloadOf = (w: { payload: unknown }) => w.payload as Record<string, unknown>;
  const adminNotes = () => scenario.writes
    .filter((w) => w.table === "notifications" && w.op === "insert")
    .map((w) => w.payload as Record<string, unknown>)
    .filter((n) => n.user_id === "admin-1");

  it("restores the state the DECISION left, KEEPS disputed_at, CAS on status + block + the read dispute_status", async () => {
    const fn = await loadConfigured();
    won("evt_q449_restore");
    scenario.reads.jobs = { rows: [decidedJob] };
    scenario.reads.disputes = { rows: [decidedRow] };
    scenario.reads.user_roles = { rows: [{ user_id: "admin-1" }] };
    const res = await post(fn);
    expect(res.status).toBe(200);
    const restore = jobUpdates().find((w) => "payment_status" in payloadOf(w));
    expect(restore, JSON.stringify(jobUpdates())).toBeDefined();
    // rpc_decide_dispute never touches payment_status or payout_scheduled_at:
    // no schedule means the decision left 'escrow' (preDecisionPaymentStatus),
    // even on a completed job (review LOW-5: payout_pending with no schedule
    // would page money-reconciliation's payout_pending_stranded).
    expect(payloadOf(restore!).payment_status).toBe("escrow");
    expect(payloadOf(restore!).disputed_at).toBe(HELD_AT);
    expect(restore?.filters).toContainEqual({ op: "eq", column: "payment_status", value: "chargeback" });
    expect(restore?.filters).toContainEqual({ op: "eq", column: "status", value: "completed" });
    expect(restore?.filters).toContainEqual({ op: "or", column: "", value: "dispute_status.eq.resolved" });
    expect(restore?.selectCols).toBe("id");
    // The internal dispute's markers are not this outcome's to write.
    for (const w of jobUpdates()) expect(payloadOf(w)).not.toHaveProperty("dispute_status");
    // Admins are told to run the decided split now.
    const note = adminNotes()[0];
    expect(String(note?.title)).toMatch(/still on hold/);
    expect(String(note?.message)).toMatch(/back to escrow/);
    expect(String(note?.message)).toMatch(/Retry settlement/);
    // Q1425: a won-dispute charge CAN be refunded (Q449, measured in test
    // mode), so the notice sends the admin straight to Retry settlement.
    // @mutate supabase/functions/stripe-webhook/handlers/chargeDisputeClosed.ts | so the decided split can run now: Retry settlement on the dispute.` | so the decided split can run now: Retry settlement on the dispute. First check in Stripe that this charge can still be refunded.`
    expect(String(note?.message)).not.toMatch(/check in Stripe|can still be refunded/i);
    // ...and so does the Slack page about the same outcome.
    // @mutate supabase/functions/stripe-webhook/handlers/chargeDisputeClosed.ts | so an admin can Retry settlement. Do not release | so an admin can Retry settlement (check first that the charge can still be refunded). Do not release
    expect(alerts().length).toBeGreaterThan(0);
    for (const a of alerts()) expect(JSON.stringify(a)).not.toMatch(/check in Stripe|can still be refunded|check first/i);
    expect(alerts().some((a) => a.severity === "critical")).toBe(false);
  });

  it("a decided job whose payout was already scheduled restores to payout_pending", async () => {
    const fn = await loadConfigured();
    won("evt_q449_sched");
    scenario.reads.jobs = { rows: [{ ...decidedJob, payout_scheduled_at: "2026-09-19T00:00:00.000Z" }] };
    scenario.reads.disputes = { rows: [decidedRow] };
    await post(fn);
    const restore = jobUpdates().find((w) => "payment_status" in payloadOf(w));
    expect(payloadOf(restore!).payment_status).toBe("payout_pending");
  });

  it("with NO internal hold the job stays 'chargeback' (a human confirms before a payout)", async () => {
    const fn = await loadConfigured();
    won("evt_q449_nohold");
    scenario.reads.jobs = { rows: [{ ...decidedJob, dispute_status: "stripe_chargeback" }] };
    await post(fn);
    expect(jobUpdates().some((w) => "payment_status" in payloadOf(w))).toBe(false);
  });

  // lh-money-escrow review, HIGH: every OTHER hold has an automatic settler
  // that lifting the block would switch back on, so the job stays blocked and
  // a person is paged, critical (no admin tool can settle a 'chargeback' job;
  // review LOW-b), with the manual step named.
  const staysBlocked = async (id: string) => {
    expect(jobUpdates().some((w) => "payment_status" in payloadOf(w)), id).toBe(false);
    const page = alerts().find((a) => /settle it by hand/.test(a.title));
    expect(page?.severity, id).toBe("critical");
    expect(page?.message, id).toMatch(/restore its payment state by hand/);
    return page;
  };

  it("an OPEN internal dispute (the 72h sweep would auto-settle it) keeps the job 'chargeback' and pages", async () => {
    const fn = await loadConfigured();
    won("evt_q449_open");
    scenario.reads.jobs = { rows: [{ ...decidedJob, status: "disputed", dispute_status: "open" }] };
    scenario.reads.disputes = {
      rows: [],
      selectOverrides: [{ includes: "opener_id", result: { rows: [{ id: "d-open", status: "open", opener_id: "p" }] } }],
    };
    await post(fn);
    await staysBlocked("open dispute");
  });

  it("a CREW decision (the payout fan-out would run it) keeps the job 'chargeback' and pages", async () => {
    const fn = await loadConfigured();
    won("evt_q449_crew");
    scenario.reads.jobs = { rows: [{ ...decidedJob, is_group_job: false }] };
    scenario.reads.disputes = { rows: [{ ...decidedRow, execution_status: "crew_fanout" }] };
    await post(fn);
    await staysBlocked("crew_fanout");
  });

  it("a legacy GROUP decision (the split refuses group jobs) keeps the job 'chargeback' and pages", async () => {
    const fn = await loadConfigured();
    won("evt_q449_group");
    scenario.reads.jobs = { rows: [{ ...decidedJob, is_group_job: true }] };
    scenario.reads.disputes = { rows: [decidedRow] };
    await post(fn);
    await staysBlocked("group job");
  });

  it("a settlement CLAIM with no decided row behind it keeps the job 'chargeback' and pages", async () => {
    const fn = await loadConfigured();
    won("evt_q449_claim");
    scenario.reads.jobs = { rows: [decidedJob] };
    scenario.reads.disputes = { rows: [] };
    scenario.reads.dispute_settlement_claims = { rows: [{ action: "release", claimed_at: HELD_AT }] };
    await post(fn);
    const page = await staysBlocked("claim");
    // A claim is worded as a claim, never as "dispute unknown is decided" (review LOW-c).
    expect(page?.message).toMatch(/settlement claim is held/);
    expect(page?.message).not.toMatch(/dispute unknown/);
  });

  it("a held job the restore cannot reach (read as 'chargeback', moved since) is not told it 'stays blocked' (review LOW-a)", async () => {
    const fn = await loadConfigured();
    won("evt_q449_copy");
    scenario.reads.jobs = { rows: [decidedJob] };
    scenario.reads.disputes = { rows: [decidedRow] };
    scenario.reads.user_roles = { rows: [{ user_id: "admin-1" }] };
    scenario.writeSelectRows["jobs:update"] = [];
    await post(fn);
    const note = adminNotes()[0];
    expect(String(note?.message)).not.toMatch(/stays blocked/);
    expect(alerts().some((a) => /stays blocked/.test(a.message ?? ""))).toBe(false);
  });

  it("a decided split PLUS a reversed payout keeps the job 'chargeback' and pages", async () => {
    const fn = await loadConfigured();
    won("evt_q449_reversed");
    scenario.reads.jobs = { rows: [decidedJob] };
    scenario.reads.disputes = { rows: [decidedRow] };
    scenario.reads.payout_transfers = { rows: [{ id: "pt-1", status: "reversed", stripe_transfer_id: "tr_rev" }] };
    await post(fn);
    await staysBlocked("reversed transfer");
  });

  it("a restore that matches no row (state moved underneath) pages critical", async () => {
    const fn = await loadConfigured();
    won("evt_q449_zero");
    scenario.reads.jobs = { rows: [decidedJob] };
    scenario.reads.disputes = { rows: [decidedRow] };
    scenario.writeSelectRows["jobs:update"] = [];
    const res = await post(fn);
    expect(res.status).toBe(200);
    expect(alerts().some((a) => a.severity === "critical" && /restore matched no row/.test(a.title))).toBe(true);
  });

  it("a restore DB error pages and throws (Stripe redelivers)", async () => {
    const fn = await loadConfigured();
    won("evt_q449_dberr");
    scenario.reads.jobs = { rows: [decidedJob] };
    scenario.reads.disputes = { rows: [decidedRow] };
    scenario.writeErrors.jobs = { message: "connection reset" };
    const res = await post(fn);
    expect(res.status).toBeGreaterThanOrEqual(500);
    expect(alerts().some((a) => a.severity === "critical" && /payment state NOT restored/.test(a.title))).toBe(true);
  });

  it("a failed hold read fails closed BEFORE any write (500, Stripe redelivers)", async () => {
    const fn = await loadConfigured();
    won("evt_q449_readerr");
    scenario.reads.jobs = { rows: [decidedJob] };
    scenario.reads.payout_transfers = { error: { message: "boom" } };
    const res = await post(fn);
    expect(res.status).toBeGreaterThanOrEqual(500);
    expect(jobUpdates()).toHaveLength(0);
    expect(alerts().some((a) => a.severity === "critical" && /HOLD CHECK FAILED/.test(a.title))).toBe(true);
  });
});

describe("Q450: a full refund made outside the split closes a decided dispute", () => {
  function refundedEvent(id: string) {
    stripeMock.webhooks.constructEventAsync.mockResolvedValue({
      id,
      type: "charge.refunded",
      data: { object: { id: `ch_${id}`, payment_intent: "pi_r", amount: 5000, amount_refunded: 5000, currency: "usd", refunds: null } },
    });
  }
  const job = { id: "job-r", customer_id: "p", helper_id: "h", title: "Job", payment_status: "escrow" };
  const closeCalls = () => (scenario.rpcCalls ?? []).filter((c) => c.name === "settle_dispute_by_external_refund");
  const notes = () => scenario.writes
    .filter((w) => w.table === "notifications" && w.op === "insert")
    .map((w) => w.payload as Record<string, unknown>);
  const dashboardRefund = { id: "re_dash", amount: 5000, status: "succeeded", metadata: {} };

  // Review of the 12-25 message fixes: a Helpr whose decided share was $0 heard nothing when the refund closed it.
  // @mutate supabase/functions/stripe-webhook/handlers/chargeRefunded.ts |     if (job.helper_id) {\n      // Its own insert |     if (job.helper_id && helperShare > 0) {\n      // Its own insert
  it("a Helpr whose decided share was $0 is told once that it is settled with no pay", async () => {
    const fn = await loadConfigured();
    refundedEvent("evt_q450_zero");
    scenario.reads.jobs = { rows: [job] };
    scenario.reads.disputes = { rows: [{ id: "d-1" }] };
    stripeMock.refunds.list.mockResolvedValue({ data: [dashboardRefund] });
    scenario.rpc.settle_dispute_by_external_refund = { outcome: "closed", dispute_id: "d-1", payout_split: { poster: 1, helper: 0 } };
    expect((await post(fn)).status).toBe(200);
    const helperNote = notes().filter((n) => n.user_id === "h");
    expect(helperNote).toHaveLength(1);
    expect(helperNote[0]).toMatchObject({ title: "Dispute settled", type: "payment", link: "/jobs/job-r?case=1" });
    expect(String(helperNote[0].message)).toMatch(/is settled with no pay to you for this job\. Tap to read our decision\.$/);
  });

  it("closes it with the charge and both amounts, and says what the Helpr is owed", async () => {
    const fn = await loadConfigured();
    refundedEvent("evt_q450_close");
    scenario.reads.jobs = { rows: [job] };
    scenario.reads.disputes = { rows: [{ id: "d-1" }] };
    scenario.reads.user_roles = { rows: [{ user_id: "admin-1" }] };
    stripeMock.refunds.list.mockResolvedValue({ data: [dashboardRefund] });
    scenario.rpc.settle_dispute_by_external_refund = {
      outcome: "closed", dispute_id: "d-1", payout_split: { poster: 0.5, helper: 0.5 },
    };
    const res = await post(fn);
    expect(res.status).toBe(200);
    expect(closeCalls()).toHaveLength(1);
    expect(closeCalls()[0].args).toEqual({
      _job_id: "job-r", _stripe_charge_id: "ch_evt_q450_close", _refunded_cents: 5000, _charge_cents: 5000,
    });
    expect(stripeMock.refunds.list).toHaveBeenCalledWith(expect.objectContaining({ charge: "ch_evt_q450_close" }));
    const read = (scenario.readQueries ?? []).find((q) => q.table === "disputes");
    // A crew decision is READ (to page it) but never closed (the RPC skips it).
    expect(read?.filters).toContainEqual({ op: "or", column: "", value: "execution_status.is.null,execution_status.in.(pending,executing,failed,crew_fanout)" });
    expect(read?.filters).toContainEqual({ op: "eq", column: "status", value: "decided" });
    // A decided Helpr share the platform no longer holds is critical (review LOW-7).
    expect(alerts().find((a) => /dispute closed, nothing left to split/.test(a.title))?.severity).toBe("critical");
    expect(notes().some((n) => n.user_id === "admin-1" && /decided Helpr share unpaid/.test(String(n.title)))).toBe(true);
    // Q1208 (3): the person deciding whether to pay the Helpr is told the
    // gift (if any) goes back to the poster whole.
    // @mutate supabase/functions/stripe-webhook/handlers/chargeRefunded.ts | decide whether to pay it. ${GIFT_GOES_BACK_WHOLE}` | decide whether to pay it.`
    expect(notes().some((n) => n.user_id === "admin-1" && /gift card that paid part of this job is given back in full to the person who posted it/.test(String(n.message)))).toBe(true);
    expect(alerts().find((a) => /dispute closed, nothing left to split/.test(a.title))?.message).toMatch(/given back in full to the person who posted it/);
    const helperNote = notes().filter((n) => n.user_id === "h");
    expect(helperNote).toHaveLength(1);
    expect(helperNote[0].link).toBe("/jobs?job=job-r");
    // The refund's own effects still happen after the close.
    // The event is a minimal Charge (refunds: null): the ledger row comes from the
    // refunds list the handler read from Stripe (Q1193), and that one list also
    // served the close above (no second Stripe call).
    expect(scenario.writes.find((w) => w.table === "payment_refunds")?.payload).toMatchObject({ stripe_refund_id: "re_dash", source: "stripe_dashboard" });
    expect(stripeMock.refunds.list).toHaveBeenCalledTimes(1);
    expect(notes().some((n) => n.user_id === "p" && String(n.title).startsWith("Refund issued:"))).toBe(true);
  });

  it("a CREW decision on the refunded job is handed to a person (the fan-out never runs on a refunded job), with no refund read for the close", async () => {
    const fn = await loadConfigured();
    refundedEvent("evt_q450_crew");
    scenario.reads.jobs = { rows: [job] };
    scenario.reads.disputes = { rows: [{ id: "d-crew", execution_status: "crew_fanout" }] };
    const res = await post(fn);
    expect(res.status).toBe(200);
    expect(closeCalls()).toHaveLength(0);
    // Only the handler's own refund read (Q1193); the close adds none.
    expect(stripeMock.refunds.list).toHaveBeenCalledTimes(1);
    const page = alerts().find((a) => /settle it by hand/.test(a.title));
    expect(page?.severity).toBe("critical");
    expect(page?.message).toMatch(/crew decision/);
  });

  it("the split's OWN refund (metadata.dispute_id) is never closed here: the split records itself", async () => {
    const fn = await loadConfigured();
    refundedEvent("evt_q450_own");
    scenario.reads.jobs = { rows: [job] };
    scenario.reads.disputes = { rows: [{ id: "d-1" }] };
    stripeMock.refunds.list.mockResolvedValue({ data: [{ ...dashboardRefund, id: "re_split", metadata: { dispute_id: "d-1" } }] });
    const res = await post(fn);
    expect(res.status).toBe(200);
    expect(closeCalls()).toHaveLength(0);
    expect(alerts().some((a) => a.severity === "critical")).toBe(false);
  });

  it("a charge with BOTH the split's refund and an outside one pages critical and closes nothing", async () => {
    const fn = await loadConfigured();
    refundedEvent("evt_q450_mixed");
    scenario.reads.jobs = { rows: [job] };
    scenario.reads.disputes = { rows: [{ id: "d-1" }] };
    stripeMock.refunds.list.mockResolvedValue({
      data: [{ ...dashboardRefund, amount: 2000 }, { ...dashboardRefund, id: "re_split", amount: 3000, metadata: { dispute_id: "d-1" } }],
    });
    await post(fn);
    expect(closeCalls()).toHaveLength(0);
    expect(alerts().some((a) => a.severity === "critical" && /settle it by hand/.test(a.title))).toBe(true);
  });

  it("no decided dispute waiting: no close, and no refund read beyond the handler's own one (Q1193)", async () => {
    const fn = await loadConfigured();
    refundedEvent("evt_q450_none");
    scenario.reads.jobs = { rows: [job] };
    scenario.reads.disputes = { rows: [] };
    await post(fn);
    expect(stripeMock.refunds.list).toHaveBeenCalledTimes(1);
    expect(closeCalls()).toHaveLength(0);
  });

  it("a run in flight ('busy') throws before the ledger row and the notice, so Stripe redelivers", async () => {
    const fn = await loadConfigured();
    refundedEvent("evt_q450_busy");
    scenario.reads.jobs = { rows: [job] };
    scenario.reads.disputes = { rows: [{ id: "d-1" }] };
    stripeMock.refunds.list.mockResolvedValue({ data: [dashboardRefund] });
    scenario.rpc.settle_dispute_by_external_refund = { outcome: "busy", dispute_id: "d-1" };
    const res = await post(fn);
    expect(res.status).toBeGreaterThanOrEqual(500);
    expect(notes().some((n) => String(n.title).startsWith("Refund issued:"))).toBe(false);
  });

  it("needs_human pages critical with the reason (200: nothing to retry)", async () => {
    const fn = await loadConfigured();
    refundedEvent("evt_q450_human");
    scenario.reads.jobs = { rows: [job] };
    scenario.reads.disputes = { rows: [{ id: "d-1" }] };
    stripeMock.refunds.list.mockResolvedValue({ data: [dashboardRefund] });
    scenario.rpc.settle_dispute_by_external_refund = {
      outcome: "needs_human", dispute_id: "d-1", reason: "a gift card funded part of this job",
      payout_split: { poster: 0.5, helper: 0.5 },
    };
    const res = await post(fn);
    expect(res.status).toBe(200);
    const a = alerts().find((x) => /settle it by hand/.test(x.title));
    expect(a?.severity).toBe("critical");
    expect(a?.message).toMatch(/gift card funded part/);
  });

  it("a DB error on the close pages and throws; a failed refund list throws before the RPC", async () => {
    const fn = await loadConfigured();
    refundedEvent("evt_q450_err");
    scenario.reads.jobs = { rows: [job] };
    scenario.reads.disputes = { rows: [{ id: "d-1" }] };
    stripeMock.refunds.list.mockResolvedValue({ data: [dashboardRefund] });
    scenario.rpcErrors = { settle_dispute_by_external_refund: { message: "connection reset" } };
    expect((await post(fn)).status).toBeGreaterThanOrEqual(500);
    expect(alerts().some((a) => a.severity === "critical" && /dispute NOT closed \(DB error\)/.test(a.title))).toBe(true);

    resetSupabaseMock();
    resetSharedMocks();
    const fn2 = await loadConfigured();
    refundedEvent("evt_q450_listerr");
    scenario.reads.jobs = { rows: [job] };
    scenario.reads.disputes = { rows: [{ id: "d-1" }] };
    stripeMock.refunds.list.mockRejectedValue(new Error("stripe down"));
    expect((await post(fn2)).status).toBeGreaterThanOrEqual(500);
    expect(closeCalls()).toHaveLength(0);
  });

  it("a job the refund could not close ('released') never reaches the decided-dispute close", async () => {
    const fn = await loadConfigured();
    refundedEvent("evt_q450_released");
    scenario.reads.jobs = { rows: [{ ...job, payment_status: "released" }] };
    scenario.reads.disputes = { rows: [{ id: "d-1" }] };
    await post(fn);
    expect(closeCalls()).toHaveLength(0);
    expect(stripeMock.refunds.list).toHaveBeenCalledTimes(1);
  });
});

describe("Q1193: charge.refunded reads the refunds from Stripe, not from the event's Charge", () => {
  // A webhook's Charge is minimal: since API version 2022-11-15 it carries no
  // `refunds` at all (not even null), and webhook objects are never expanded.
  function minimalChargeEvent(id: string, amountRefunded: number) {
    stripeMock.webhooks.constructEventAsync.mockResolvedValue({
      id,
      type: "charge.refunded",
      data: { object: { id: `ch_${id}`, object: "charge", payment_intent: "pi_r", amount: 5000, amount_refunded: amountRefunded, currency: "usd" } },
    });
  }
  const job = { id: "job-m", customer_id: "p", helper_id: "h", title: "Job", payment_status: "escrow" };
  const ledger = () => scenario.writes.filter((w) => w.table === "payment_refunds").map((w) => w.payload as Record<string, unknown>);

  it("FULL Dashboard refund on a minimal Charge still writes the ledger row (red on main: no row)", async () => {
    const fn = await loadConfigured();
    minimalChargeEvent("evt_q1193_full", 5000);
    scenario.reads.jobs = { rows: [job] };
    stripeMock.refunds.list.mockResolvedValue({ data: [{ id: "re_full", amount: 5000, status: "succeeded", reason: "requested_by_customer", metadata: {} }] });
    expect((await post(fn)).status).toBe(200);
    expect(stripeMock.refunds.list).toHaveBeenCalledWith(expect.objectContaining({ charge: "ch_evt_q1193_full" }));
    expect(ledger()).toEqual([expect.objectContaining({
      job_id: "job-m", stripe_refund_id: "re_full", amount_cents: 5000, is_partial: false, source: "stripe_dashboard",
    })]);
    expect(alerts().some((a) => /payment_refunds ledger/.test(a.title))).toBe(false);
  });

  // @mutate supabase/functions/stripe-webhook/handlers/chargeRefunded.ts |                 amount_cents: r.amount,\n                currency: charge.currency,\n                is_partial: r.id !== latestRefund.id, |                 amount_cents: charge.amount_refunded,\n                currency: charge.currency,\n                is_partial: r.id !== latestRefund.id,
  it("a charge refunded in two steps: each row records ITS amount, not the running total (review of Q1193, must-fix 2)", async () => {
    const fn = await loadConfigured();
    minimalChargeEvent("evt_q1193_steps", 5000);
    scenario.reads.jobs = { rows: [job] };
    // Newest first: the 4,700 that completed it, then the earlier 300.
    stripeMock.refunds.list.mockResolvedValue({ data: [
      { id: "re_rest", amount: 4700, status: "succeeded", metadata: {} },
      { id: "re_first", amount: 300, status: "succeeded", metadata: {} },
    ] });
    expect((await post(fn)).status).toBe(200);
    // Q1300: the earlier refund gets its row too (an upsert that skips it when
    // its own delivery already wrote it); only the completing one is not partial.
    expect(ledger()).toEqual([
      expect.objectContaining({ stripe_refund_id: "re_rest", amount_cents: 4700, is_partial: false }),
      expect.objectContaining({ stripe_refund_id: "re_first", amount_cents: 300, is_partial: true }),
    ]);
  });

  // Q1300: the event does not name its refund; list[0] alone dropped the
  // earlier of two close refunds and could read an ordinary one as a correction.
  // @mutate supabase/functions/stripe-webhook/handlers/chargeRefunded.ts |       for (const r of ordinaryRefunds) {\n        const { error: partialLedgerErr } | for (const r of ordinaryRefunds.slice(0, 1)) {\n        const { error: partialLedgerErr }
  it("Q1300: two partial Dashboard refunds close together both get a ledger row", async () => {
    const fn = await loadConfigured();
    minimalChargeEvent("evt_q1300_two", 800);
    scenario.reads.jobs = { rows: [job] };
    stripeMock.refunds.list.mockResolvedValue({ data: [
      { id: "re_b", amount: 500, status: "succeeded", metadata: {} },
      { id: "re_a", amount: 300, status: "succeeded", metadata: {} },
    ] });
    expect((await post(fn)).status).toBe(200);
    expect(ledger().map((r) => [r.stripe_refund_id, r.amount_cents, r.is_partial])).toEqual([["re_b", 500, true], ["re_a", 300, true]]);
  });

  // @mutate supabase/functions/stripe-webhook/handlers/chargeRefunded.ts |   const isOnboardingFeeCorrection = liveRefunds.length > 0 && ordinaryRefunds.length === 0; |   const isOnboardingFeeCorrection = liveRefunds.length > 0 && isCorrection(liveRefunds[0]);
  it("Q1300: an ordinary refund followed by a fee correction is still ledgered (never read as the correction)", async () => {
    const fn = await loadConfigured();
    minimalChargeEvent("evt_q1300_mix", 500);
    scenario.reads.jobs = { rows: [job] };
    stripeMock.refunds.list.mockResolvedValue({ data: [
      { id: "re_fee", amount: 200, status: "succeeded", metadata: { reason: "duplicate_onboarding_fee" } },
      { id: "re_dash", amount: 300, status: "succeeded", metadata: {} },
    ] });
    expect((await post(fn)).status).toBe(200);
    // The correction's own row is written where it is made (settleOnboardingFee).
    expect(ledger().map((r) => r.stripe_refund_id)).toEqual(["re_dash"]);
  });

  // @mutate supabase/functions/stripe-webhook/handlers/chargeRefunded.ts | !!r?.id && r.status !== "failed" && r.status !== "canceled" | !!r?.id
  it("Q1300: a failed or canceled refund moved no money and gets no row", async () => {
    const fn = await loadConfigured();
    minimalChargeEvent("evt_q1300_failed", 300);
    scenario.reads.jobs = { rows: [job] };
    stripeMock.refunds.list.mockResolvedValue({ data: [
      { id: "re_bad", amount: 900, status: "failed", metadata: {} },
      { id: "re_cxl", amount: 700, status: "canceled", metadata: {} },
      { id: "re_ok", amount: 300, status: "succeeded", metadata: {} },
    ] });
    expect((await post(fn)).status).toBe(200);
    expect(ledger().map((r) => r.stripe_refund_id)).toEqual(["re_ok"]);
  });

  it("PARTIAL Dashboard refund on a minimal Charge writes the partial ledger row (it was silent)", async () => {
    const fn = await loadConfigured();
    minimalChargeEvent("evt_q1193_part", 300);
    scenario.reads.jobs = { rows: [job] };
    stripeMock.refunds.list.mockResolvedValue({ data: [{ id: "re_part", amount: 300, status: "succeeded", metadata: {} }] });
    expect((await post(fn)).status).toBe(200);
    expect(ledger()).toEqual([expect.objectContaining({ stripe_refund_id: "re_part", amount_cents: 300, is_partial: true, source: "stripe_dashboard" })]);
    expect(scenario.writes.some((w) => w.table === "jobs" && w.op === "update")).toBe(false);
  });

  it("an onboarding-fee correction is recognised from the listed refund: no job flip, no ledger row", async () => {
    const fn = await loadConfigured();
    minimalChargeEvent("evt_q1193_fee", 5000);
    scenario.reads.jobs = { rows: [job] };
    stripeMock.refunds.list.mockResolvedValue({ data: [{ id: "re_fee", amount: 5000, status: "succeeded", metadata: { reason: "duplicate_onboarding_fee" } }] });
    expect((await post(fn)).status).toBe(200);
    expect(scenario.writes.some((w) => w.table === "jobs" && w.op === "update")).toBe(false);
    expect(ledger()).toHaveLength(0);
  });

  it("an event that does carry refunds (older API version) is used as is: no Stripe list", async () => {
    const fn = await loadConfigured();
    stripeMock.webhooks.constructEventAsync.mockResolvedValue({
      id: "evt_q1193_old",
      type: "charge.refunded",
      data: { object: { id: "ch_old", payment_intent: "pi_r", amount: 5000, amount_refunded: 300, currency: "usd", refunds: { data: [{ id: "re_old", amount: 300 }] } } },
    });
    scenario.reads.jobs = { rows: [job] };
    expect((await post(fn)).status).toBe(200);
    expect(stripeMock.refunds.list).not.toHaveBeenCalled();
    expect(ledger()).toEqual([expect.objectContaining({ stripe_refund_id: "re_old" })]);
  });

  // Q1325: an embedded list says has_more past 10 refunds; the whole list is read.
  // @mutate supabase/functions/stripe-webhook/handlers/chargeRefunded.ts | charge.refunds?.data && !charge.refunds.has_more | charge.refunds?.data
  it("Q1325: an embedded refund list that has more is read in full from Stripe", async () => {
    const fn = await loadConfigured();
    stripeMock.webhooks.constructEventAsync.mockResolvedValue({
      id: "evt_q1325_more",
      type: "charge.refunded",
      data: { object: { id: "ch_more", payment_intent: "pi_r", amount: 5000, amount_refunded: 600, currency: "usd", refunds: { data: [{ id: "re_10", amount: 300 }], has_more: true } } },
    });
    scenario.reads.jobs = { rows: [job] };
    stripeMock.refunds.list.mockResolvedValue({ data: [{ id: "re_10", amount: 300, status: "succeeded", metadata: {} }, { id: "re_11", amount: 300, status: "succeeded", metadata: {} }] });
    expect((await post(fn)).status).toBe(200);
    expect(stripeMock.refunds.list).toHaveBeenCalledWith(expect.objectContaining({ charge: "ch_more" }));
    expect(ledger().map((r) => r.stripe_refund_id)).toEqual(["re_10", "re_11"]);
  });

  // Q1261 (7): Stripe's list says has_more past 100 refunds; every page is read.
  // @mutate supabase/functions/stripe-webhook/handlers/chargeRefunded.ts |           if (!list?.has_more \|\| rows.length === 0) return all; |           return all;
  it("Q1261 (7): a refunds list with more pages is read to its end (starting_after)", async () => {
    const fn = await loadConfigured();
    minimalChargeEvent("evt_q1261_pages", 600);
    scenario.reads.jobs = { rows: [job] };
    stripeMock.refunds.list
      .mockResolvedValueOnce({ data: [{ id: "re_p1", amount: 300, status: "succeeded", metadata: {} }], has_more: true })
      .mockResolvedValueOnce({ data: [{ id: "re_p2", amount: 300, status: "succeeded", metadata: {} }], has_more: false });
    expect((await post(fn)).status).toBe(200);
    expect(stripeMock.refunds.list).toHaveBeenLastCalledWith(expect.objectContaining({ charge: "ch_evt_q1261_pages", starting_after: "re_p1" }));
    expect(ledger().map((r) => r.stripe_refund_id)).toEqual(["re_p1", "re_p2"]);
  });

  it("a failed refunds list throws BEFORE any write, so Stripe redelivers (never a silent skip)", async () => {
    const fn = await loadConfigured();
    minimalChargeEvent("evt_q1193_down", 5000);
    scenario.reads.jobs = { rows: [job] };
    stripeMock.refunds.list.mockRejectedValue(new Error("stripe down"));
    expect((await post(fn)).status).toBeGreaterThanOrEqual(500);
    expect(scenario.writes.some((w) => (w.table === "jobs" || w.table === "payment_refunds" || w.table === "notifications"))).toBe(false);
  });
});


/**
 * Q454: a FULL refund of a partly gift-funded job's PaymentIntent (only the
 * shortfall) marked the job refunded and dropped the gift part. The webhook
 * now gives the whole gift back after the flip, unless a decided dispute owns
 * the escrow (its decision splits the gift; the close pages instead) or a
 * payout already moved out of it (lh-money-escrow review, MEDIUM).
 *
 * @mutate supabase/functions/stripe-webhook/handlers/chargeRefunded.ts | const stake = (decided === "no_unsettled_dispute" \|\| decided === "closed") | const stake = (true)
 * @mutate supabase/functions/stripe-webhook/handlers/chargeRefunded.ts | const giftBack = await restoreGiftForRefundedJob(supabase, String(refundedJob.id)); | const giftBack = { ok: true as const, outcome: null, restoreCents: 0, spendable: false };
 * @mutate supabase/functions/stripe-webhook/handlers/chargeRefunded.ts | throw new Error(`Gift restore failed for refunded job | void new Error(`Gift restore failed for refunded job
 * @mutate supabase/functions/stripe-webhook/handlers/chargeRefunded.ts | if (payout.transferId) { | if (false) {
 * @mutate supabase/functions/stripe-webhook/handlers/chargeRefunded.ts | if (giftBack.outcome === "restored" && giftBack.spendable && giftBack.restoreCents > 0) { | if (giftBack.outcome === "restored" && giftBack.restoreCents > 0) {
 * @mutate supabase/functions/stripe-webhook/handlers/_giftCardRestore.ts | if (!restoredErr && !giftErr && ((giftRows ?? []) as unknown[]).length === 0) { | if (false) {
 * @mutate supabase/functions/stripe-webhook/handlers/_giftCardRestore.ts | if (!restoredErr && ((restoredRows ?? []) as unknown[]).length > 0) { | if (false) {
 */
describe("Q454: a full refund gives the job's gift card back", () => {
  function refundedEvent(id: string) {
    stripeMock.webhooks.constructEventAsync.mockResolvedValue({
      id,
      type: "charge.refunded",
      data: { object: { id: `ch_${id}`, payment_intent: "pi_short", amount: 4000, amount_refunded: 4000, currency: "usd", refunds: null } },
    });
    // Q1714: the refund Stripe lists for the charge; the notice is claimed on it.
    stripeMock.refunds.list.mockResolvedValue({ data: [{ id: `re_${id}`, amount: 4000, status: "succeeded", metadata: {} }] });
  }
  const job = { id: "job-g", customer_id: "p", helper_id: "h", title: "Gift job", payment_status: "escrow" };
  const restoreCalls = () => (scenario.rpcCalls ?? []).filter((c) => c.name === "restore_gift_card_for_job");
  const refundNote = () => scenario.writes
    .filter((w) => w.table === "notifications" && w.op === "insert")
    .map((w) => w.payload as Record<string, unknown>)
    .find((n) => String(n.title).startsWith("Refund issued:"));
  // A gift redeemed on the job and not yet given back.
  const giftAtStake = {
    rows: [{ id: "gc-1" }],
    selectOverrides: [{ includes: "restored_from_job_id", result: { rows: [] } }],
  };

  it("restores the whole gift (default share) after the flip, before the card holder's notice, which says so", async () => {
    const fn = await loadConfigured();
    refundedEvent("evt_q454_gift");
    scenario.reads.jobs = { rows: [job] };
    scenario.reads.gift_cards = giftAtStake;
    let noticedFirst = true;
    let flippedFirst = false;
    scenario.rpc.restore_gift_card_for_job = () => {
      noticedFirst = !!refundNote();
      flippedFirst = scenario.writes.some((w) => w.table === "jobs" && w.op === "update");
      return { outcome: "restored", credit_id: "gc-new", restore_cents: 6000, payment_status: "paid" };
    };
    const res = await post(fn);
    expect(res.status).toBe(200);
    expect(restoreCalls()).toHaveLength(1);
    expect(restoreCalls()[0].args).toEqual({ p_job_id: "job-g" });
    expect(flippedFirst).toBe(true);
    expect(noticedFirst).toBe(false);
    expect(String(refundNote()?.message)).toMatch(/\$60 your gift card paid is back as a gift/);
    // The payout read that gates it asked for every transfer that moved money.
    const payoutRead = (scenario.readQueries ?? []).find((q) => q.table === "payout_transfers");
    expect(payoutRead?.filters).toContainEqual({ op: "in", column: "status", value: ["pending", "paid", "reversed"] });
  });

  it("a replacement minted from a REVOKED donation (unspendable) is not announced as back", async () => {
    const fn = await loadConfigured();
    refundedEvent("evt_q454_revoked");
    scenario.reads.jobs = { rows: [job] };
    scenario.reads.gift_cards = giftAtStake;
    scenario.rpc.restore_gift_card_for_job = { outcome: "restored", credit_id: "gc-new", restore_cents: 6000, payment_status: "refunded" };
    await post(fn);
    expect(restoreCalls()).toHaveLength(1);
    expect(String(refundNote()?.message)).not.toMatch(/gift card paid is back/);
  });

  it("a payout already moved out of this escrow: no restore, a critical page, and the refund still acks (review MEDIUM)", async () => {
    const fn = await loadConfigured();
    refundedEvent("evt_q454_paid");
    scenario.reads.jobs = { rows: [{ ...job, payment_status: "payout_pending" }] };
    scenario.reads.gift_cards = giftAtStake;
    scenario.reads.payout_transfers = { rows: [{ id: "pt-1", stripe_transfer_id: "tr_paid", status: "paid" }] };
    const res = await post(fn);
    expect(res.status).toBe(200);
    expect(restoreCalls()).toHaveLength(0);
    const page = alerts().find((a) => /payout transfer — gift card NOT returned/.test(a.title));
    expect(page?.severity).toBe("critical");
    expect(page?.message).toMatch(/tr_paid/);
    expect(refundNote()).toBeDefined();
  });

  // Q1208 (1): the same refund on a job no gift ever funded (a reversed
  // payout, say) paged "gift card NOT returned" about a gift that never was.
  // @mutate supabase/functions/stripe-webhook/handlers/chargeRefunded.ts | if (stake.atStake) { | if (true) {
  it("Q1208 (1): a card-only job's full refund after a reversed payout pages nothing about a gift", async () => {
    const fn = await loadConfigured();
    refundedEvent("evt_q1208_nogift");
    scenario.reads.jobs = { rows: [{ ...job, payment_status: "payout_pending" }] };
    scenario.reads.gift_cards = { rows: [] };
    scenario.reads.payout_transfers = { rows: [{ id: "pt-1", stripe_transfer_id: "tr_rev", status: "reversed" }] };
    const res = await post(fn);
    expect(res.status).toBe(200);
    expect(restoreCalls()).toHaveLength(0);
    expect(alerts().some((a) => /gift card NOT returned/.test(a.title))).toBe(false);
    expect(refundNote()).toBeDefined();
  });

  // Review of Q1208 (should-fix): a card-only job whose payout is pending or
  // paid during a full refund is the Q1211 double outflow: it still pages.
  // @mutate supabase/functions/stripe-webhook/handlers/chargeRefunded.ts | if (livePayout.liveTransferId) { | if (false) {
  it("Q1208 review: a card-only job whose payout is PAID during the full refund still pages", async () => {
    const fn = await loadConfigured();
    refundedEvent("evt_q1208_paid_nogift");
    scenario.reads.jobs = { rows: [{ ...job, payment_status: "payout_pending" }] };
    scenario.reads.gift_cards = { rows: [] };
    scenario.reads.payout_transfers = { rows: [{ id: "pt-1", stripe_transfer_id: "tr_paid", status: "paid" }] };
    const res = await post(fn);
    expect(res.status).toBe(200);
    const page = alerts().find((a) => a.title === "Full refund on a job whose payout already moved");
    expect(page?.severity).toBe("critical");
    expect(page?.message).toMatch(/tr_paid/);
    expect(restoreCalls()).toHaveLength(0);
  });

  // @mutate supabase/functions/stripe-webhook/handlers/chargeRefunded.ts | throw new Error(`Gift read failed before the gift restore | void new Error(`Gift read failed before the gift restore
  it("Q1208 (1): an unreadable gift ledger throws (Stripe redelivers), never reads as 'no gift'", async () => {
    const fn = await loadConfigured();
    refundedEvent("evt_q1208_giftread");
    scenario.reads.jobs = { rows: [job] };
    scenario.reads.gift_cards = { error: { message: "connection reset" } };
    const res = await post(fn);
    expect(res.status).toBeGreaterThanOrEqual(500);
  });

  it("leaves the gift to the decision when a decided dispute owns the escrow", async () => {
    const fn = await loadConfigured();
    refundedEvent("evt_q454_decided");
    scenario.reads.jobs = { rows: [job] };
    // A gift IS at stake: the decision, not this refund, decides it.
    scenario.reads.gift_cards = giftAtStake;
    scenario.reads.disputes = { rows: [{ id: "d-1" }] };
    stripeMock.refunds.list.mockResolvedValue({ data: [{ id: "re_dash", amount: 4000, status: "succeeded", metadata: {} }] });
    scenario.rpc.settle_dispute_by_external_refund = {
      outcome: "needs_human", dispute_id: "d-1", reason: "a gift card funded part of this job",
    };
    await post(fn);
    expect(restoreCalls()).toHaveLength(0);
  });

  it("a gift that cannot be returned pages and throws BEFORE the card holder's notice (Stripe redelivers)", async () => {
    const fn = await loadConfigured();
    refundedEvent("evt_q454_fail");
    scenario.reads.jobs = { rows: [job] };
    scenario.reads.gift_cards = giftAtStake;
    scenario.rpcErrors = { restore_gift_card_for_job: { message: "connection reset" } };
    const res = await post(fn);
    expect(res.status).toBeGreaterThanOrEqual(500);
    expect(alerts().some((a) => a.severity === "critical" && /gift card was NOT returned/.test(a.title))).toBe(true);
    expect(refundNote()).toBeUndefined();
  });

  it("an RPC outage after the gift was ALREADY given back does not throw for days (review LOW-4)", async () => {
    const fn = await loadConfigured();
    refundedEvent("evt_q454_already");
    scenario.reads.jobs = { rows: [job] };
    scenario.reads.gift_cards = {
      rows: [{ id: "gc-1" }],
      selectOverrides: [{ includes: "restored_from_job_id", result: { rows: [{ id: "gc-new", restored_from_job_id: "job-g" }] } }],
    };
    scenario.rpcErrors = { restore_gift_card_for_job: { message: "connection reset" } };
    const res = await post(fn);
    expect(res.status).toBe(200);
    expect(refundNote()).toBeDefined();
    expect(String(refundNote()?.message)).not.toMatch(/gift card paid is back/);
  });

  // Since Q1208 (1) the stake check runs first, so the restore's own
  // fallbacks are reached only in a race: the gift was given back, or left,
  // between that check and an RPC outage. Each is modelled by answering the
  // check (its own column lists) and the fallback differently.
  it("Q1208 race: given back between the stake check and an RPC outage is not a failure", async () => {
    const fn = await loadConfigured();
    refundedEvent("evt_q1208_race_restored");
    scenario.reads.jobs = { rows: [job] };
    scenario.reads.gift_cards = {
      rows: [{ id: "gc-1" }],
      selectOverrides: [
        { includes: "parent_credit_id", result: { rows: [] } },
        { includes: "restored_from_job_id", result: { rows: [{ id: "gc-new", restored_from_job_id: "job-g" }] } },
      ],
    };
    scenario.rpcErrors = { restore_gift_card_for_job: { message: "connection reset" } };
    const res = await post(fn);
    expect(res.status).toBe(200);
    expect(refundNote()).toBeDefined();
  });

  it("Q1208 race: gone between the stake check and an RPC outage is not a failure", async () => {
    const fn = await loadConfigured();
    refundedEvent("evt_q1208_race_gone");
    scenario.reads.jobs = { rows: [job] };
    scenario.reads.gift_cards = {
      rows: [],
      selectOverrides: [
        { includes: "restored_from_job_id", result: { rows: [] } },
        { includes: "id, status", result: { rows: [{ id: "gc-1" }] } },
      ],
    };
    scenario.rpcErrors = { restore_gift_card_for_job: { message: "function does not exist", code: "PGRST202" } };
    const res = await post(fn);
    expect(res.status).toBe(200);
    expect(refundNote()).toBeDefined();
  });

  it("no gift at stake: an unavailable restore does not hold the refund hostage", async () => {
    const fn = await loadConfigured();
    refundedEvent("evt_q454_nogift");
    scenario.reads.jobs = { rows: [job] };
    scenario.reads.gift_cards = { rows: [] };
    scenario.rpcErrors = { restore_gift_card_for_job: { message: "function does not exist", code: "PGRST202" } };
    const res = await post(fn);
    expect(res.status).toBe(200);
    expect(refundNote()).toBeDefined();
  });

  it("a job the full refund could not close ('released') keeps its gift (nothing was cancelled)", async () => {
    const fn = await loadConfigured();
    refundedEvent("evt_q454_released");
    scenario.reads.jobs = { rows: [{ ...job, payment_status: "released" }] };
    await post(fn);
    expect(restoreCalls()).toHaveLength(0);
  });
});
