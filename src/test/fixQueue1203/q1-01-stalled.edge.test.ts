/**
 * Fix queue 1203, packet Q1-01, JOB-563 (deep audit 12-03), the stalled-release half: a job on the Stuck Jobs list
 * (in progress, past its end, NEITHER side marked it done, escalated by the stalled-completion sweep) had no admin
 * path that paid the Helpr. release forPoster needed the Helpr's done and an approval escalation; admin_release_dispute
 * needs a dispute. create-payment release now takes forPoster + stalled: allowed only while the job's
 * job_completion_nudges row is escalated (open, or already closed with Mark reviewed: review follow-up), solo jobs, never an admin on the job, audited as
 * approve_for_poster_stalled, and the job comes off the Stuck Jobs list in the same request.
 *
 * Runs the REAL create-payment through the edge harness.
 *
 * @mutate supabase/functions/create-payment/index.ts | helperDone = isHelper \|\| posterFinishes \|\| stalledPay ? true : !!job.helper_completed_at; | helperDone = isHelper \|\| posterFinishes ? true : !!job.helper_completed_at;
 * @mutate supabase/functions/create-payment/index.ts | if (!nudge \|\| !nudge.escalated_at) { | if (false) {
 * @mutate supabase/functions/create-payment/index.ts | if (!nudge \|\| !nudge.escalated_at) { | if (!nudge \|\| !nudge.escalated_at \|\| nudge.resolved_at != null) {
 * @mutate supabase/functions/create-payment/index.ts | stalledFlagAlreadyReviewed = nudge.resolved_at != null; | stalledFlagAlreadyReviewed = false;
 * @mutate supabase/functions/create-payment/index.ts | if (job.is_group_job === true \|\| !job.helper_id) { | if (false) {
 * @mutate supabase/functions/create-payment/index.ts | action: "approve_for_poster_stalled", | action: "approve_for_poster",
 */
import { beforeEach, describe, expect, it } from "vitest";
import { loadEdgeFunction } from "../edge/harness";
import { resetEnv, setEnv } from "../edge/mocks/deno-runtime";
import { PAYABLE_CONNECT_ACCOUNT, resetStripeMock, stripeMock } from "../edge/mocks/stripe";
import { resetSupabaseMock, scenario } from "../edge/mocks/supabase";
import { resetSharedMocks } from "../edge/mocks/shared";

const POSTER = { id: "poster-1", email: "poster@test.com" };
const HELPER = { id: "helper-1", email: "helper@test.com" };
const ADMIN = { id: "admin-9", email: "admin@test.com" };
const longAgo = new Date(Date.now() - 72 * 3600e3).toISOString();

const stuckRow = (over: Record<string, unknown> = {}) => ({
  id: "job-1", title: "Haul off storm debris", customer_id: POSTER.id, helper_id: HELPER.id, status: "in_progress",
  budget: 100, urgent_fee: 0, helper_fee_percent: 10, platform_fee_amount: 10, helper_confirmed_at: longAgo,
  poster_completed_at: null, helper_completed_at: null, stripe_payment_intent_id: "pi_123", payment_status: "escrow",
  is_group_job: false, has_active_dispute: false, ...over,
});
const OPEN_FLAG = { job_id: "job-1", escalated_at: longAgo, resolved_at: null };

async function pay(body: Record<string, unknown> = { forPoster: true, stalled: true }) {
  setEnv({
    SUPABASE_URL: "https://x.supabase.co",
    SUPABASE_ANON_KEY: "anon-key",
    SUPABASE_SERVICE_ROLE_KEY: "service-key",
    STRIPE_SECRET_KEY: "sk_test_abc123",
  });
  stripeMock.customers.list.mockResolvedValue({ data: [{ id: "cus_existing" }] });
  stripeMock.paymentIntents.retrieve.mockResolvedValue({ id: "pi_123", status: "succeeded" });
  const fn = await loadEdgeFunction("create-payment", { reuseModule: true });
  const res = await fn.fetch(fn.request({ headers: { Authorization: "Bearer t" }, body: { action: "release", jobId: "job-1", ...body } }));
  return { res, out: JSON.parse(await res.text()) as Record<string, unknown> };
}
const jobWrites = () => scenario.writes.filter((w) => w.table === "jobs");
const notes = () => scenario.writes.filter((w) => w.table === "notifications")
  .flatMap((w) => (Array.isArray(w.payload) ? w.payload : [w.payload]) as Record<string, unknown>[]);

function asAdmin(job = stuckRow(), flag: Record<string, unknown> | null = OPEN_FLAG) {
  scenario.authUser = ADMIN;
  scenario.rpc.has_role = true;
  scenario.reads.jobs = { rows: [job] };
  scenario.reads.job_completion_nudges = { rows: flag ? [flag] : [] };
}

describe("Q1-01 JOB-563: an admin can pay the Helpr on a stuck job", () => {
  beforeEach(() => {
    resetEnv();
    resetStripeMock();
    stripeMock.accounts.retrieve.mockResolvedValue(PAYABLE_CONNECT_ACCOUNT);
    resetSupabaseMock();
    resetSharedMocks();
  });

  it("JOB-563: pays: the poster's stamp, payout pending 3 days out, off the Stuck Jobs list, audited, both sides told", async () => {
    asAdmin();
    const { res, out } = await pay();
    expect(res.status).toBe(200);
    expect(out.bothDone).toBe(true);
    const update = jobWrites().find((w) => w.op === "update");
    const p = update?.payload as Record<string, unknown>;
    expect(p.status).toBe("completed");
    expect(p.payment_status).toBe("payout_pending");
    expect(p.poster_completed_at).toBeTruthy();
    // The Helpr never marked it done, and this does not pretend they did.
    expect(p.helper_completed_at).toBeUndefined();
    expect(Date.parse(String(p.payout_scheduled_at))).toBeGreaterThan(Date.now() + 71 * 3600e3);
    // Pinned on held escrow and on neither stamp, as every release write is.
    expect(update?.filters).toContainEqual({ op: "eq", column: "payment_status", value: "escrow" });
    expect(update?.filters).toContainEqual(expect.objectContaining({ op: "is", column: "helper_completed_at", value: null }));

    const cleared = scenario.writes.find((w) => w.table === "job_completion_nudges" && w.op === "update");
    expect(cleared?.payload).toMatchObject({ resolved_by: ADMIN.id });
    expect(cleared?.filters).toContainEqual(expect.objectContaining({ op: "is", column: "resolved_at", value: null }));
    expect(scenario.writes.some((w) => w.table === "job_approval_escalations")).toBe(false);

    const audit = scenario.writes.find((w) => w.table === "admin_audit_log");
    expect(audit?.payload).toMatchObject({ admin_id: ADMIN.id, action: "approve_for_poster_stalled", target_id: "job-1" });

    const toPoster = notes().find((n) => n.user_id === POSTER.id);
    expect(toPoster?.title).toBe("Helpr support approved your job");
    expect(String(toPoster?.message)).toMatch(/^Nobody marked "Haul off storm debris" done, so our team looked at it and approved it\. Your Helpr is paid /);
    expect(String(toPoster?.message)).not.toMatch(/You didn't answer/);
    const toHelper = notes().find((n) => n.user_id === HELPER.id);
    expect(toHelper?.title).toBe("Job approved!");
    expect(String(toHelper?.message)).toMatch(/^Our team approved "Haul off storm debris"\./);
    expect(notes().some((n) => n.user_id === ADMIN.id)).toBe(false);
  });

  it("JOB-563: without stalled, the approval rule still refuses a job the Helpr has not marked done", async () => {
    asAdmin();
    scenario.reads.job_approval_escalations = { rows: [{ job_id: "job-1" }] };
    const { out } = await pay({ forPoster: true });
    expect(String(out.error)).toMatch(/hasn't marked this job done/);
    expect(jobWrites()).toHaveLength(0);
  });

  it("JOB-563: refuses a job the sweep never put on the Stuck Jobs list (no row, or never escalated)", async () => {
    for (const flag of [null, { ...OPEN_FLAG, escalated_at: null }, { ...OPEN_FLAG, escalated_at: null, resolved_at: longAgo }]) {
      resetSupabaseMock();
      asAdmin(stuckRow(), flag);
      const { out } = await pay();
      expect(String(out.error)).toMatch(/isn't waiting on the Stuck Jobs list/);
      expect(jobWrites()).toHaveLength(0);
    }
  });

  it("JOB-563 review: a flag an admin already marked reviewed still pays, keeps its reviewer, and pages nobody", async () => {
    // resolve_stalled_job_flag (Mark reviewed) moves no money and the sweep escalates a job only once, so refusing a
    // reviewed flag left the Helpr with no way to be paid while the money sat held.
    const reviewedBy = "admin-2";
    asAdmin(stuckRow(), { ...OPEN_FLAG, resolved_at: longAgo, resolved_by: reviewedBy });
    const { res, out } = await pay();
    expect(res.status).toBe(200);
    expect(out.bothDone).toBe(true);
    const update = jobWrites().find((w) => w.op === "update");
    expect((update?.payload as Record<string, unknown>).payment_status).toBe("payout_pending");
    // The double-pay pins are the release write's own, not resolved_at.
    expect(update?.filters).toContainEqual({ op: "eq", column: "payment_status", value: "escrow" });
    expect(update?.filters).toContainEqual({ op: "eq", column: "status", value: "in_progress" });
    // Already off the list: no second resolve write (it would match nothing), so no false "stayed on the list" alert.
    expect(scenario.writes.some((w) => w.table === "job_completion_nudges")).toBe(false);
    expect(scenario.writes.some((w) => w.table === "job_approval_escalations")).toBe(false);
    const audit = scenario.writes.find((w) => w.table === "admin_audit_log");
    expect(audit?.payload).toMatchObject({ admin_id: ADMIN.id, action: "approve_for_poster_stalled", target_id: "job-1" });
  });

  it("JOB-563 review: a reviewed flag on a job someone already paid or marked done is still refused", async () => {
    const reviewed = { ...OPEN_FLAG, resolved_at: longAgo };
    const cases: [Record<string, unknown>, RegExp][] = [
      [{ status: "completed", payment_status: "payout_pending", poster_completed_at: longAgo }, /isn't in progress anymore/],
      [{ helper_completed_at: longAgo }, /already marked done, so it isn.t stuck/],
    ];
    for (const [over, msg] of cases) {
      resetSupabaseMock();
      asAdmin(stuckRow(over), reviewed);
      const { out } = await pay();
      expect(String(out.error), JSON.stringify(over)).toMatch(msg);
      expect(jobWrites()).toHaveLength(0);
    }
  });

  it("JOB-563: an unreadable Stuck Jobs list fails closed and says so", async () => {
    asAdmin();
    scenario.reads.job_completion_nudges = { error: { message: "timeout" } };
    const { out } = await pay();
    expect(String(out.error)).toMatch(/couldn't check the Stuck Jobs list/);
    expect(jobWrites()).toHaveLength(0);
  });

  it("JOB-563: refuses a crew job, a job someone marked done, an open dispute and a job no longer in progress", async () => {
    const cases: [Record<string, unknown>, RegExp][] = [
      [{ is_group_job: true, helper_id: null, helpers_needed: 2 }, /crew job or has no Helpr/],
      [{ helper_completed_at: longAgo }, /already marked done, so it isn.t stuck/],
      // (Q4-67 JOB-288: the poster's stamp alone no longer refuses; that job is filed here by auto-release-payment and
      // paid the same way. Proved in src/test/fixQueue1203/q4-67.edge.test.ts.)
      [{ has_active_dispute: true }, /open dispute/],
      [{ status: "accepted" }, /isn't in progress anymore/],
    ];
    for (const [over, msg] of cases) {
      resetSupabaseMock();
      asAdmin(stuckRow(over));
      scenario.reads.group_job_helpers = { rows: [] };
      const { out } = await pay();
      expect(String(out.error), JSON.stringify(over)).toMatch(msg);
      expect(jobWrites()).toHaveLength(0);
    }
  });

  it("JOB-563: refuses a caller who is not an admin, and an admin who is the Helpr on the job", async () => {
    asAdmin();
    scenario.authUser = { id: "stranger", email: "x@test.com" };
    scenario.rpc.has_role = false;
    expect(String((await pay()).out.error)).toMatch(/admin only/i);

    resetSupabaseMock();
    asAdmin();
    scenario.authUser = HELPER;
    expect(String((await pay()).out.error)).toMatch(/Another admin/);
    expect(jobWrites()).toHaveLength(0);
  });

  it("JOB-563: stalled without forPoster is not an admin path (the Helpr's own release is unchanged)", async () => {
    asAdmin();
    scenario.authUser = HELPER;
    scenario.rpc.has_role = false;
    const { out } = await pay({ stalled: true });
    // The Helpr's own done runs its own gates (arrival), never the stuck-job pay.
    expect(String(out.error)).not.toMatch(/Stuck Jobs/);
    expect(scenario.writes.some((w) => w.table === "job_completion_nudges")).toBe(false);
    expect(scenario.writes.some((w) => w.table === "admin_audit_log")).toBe(false);
  });
});
