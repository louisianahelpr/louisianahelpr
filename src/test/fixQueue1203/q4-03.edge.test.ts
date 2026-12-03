/**
 * Fix queue 1203, packet Q4-03 (edge half): review-nag-cron, the REAL function through the edge harness.
 * JOB-370: only jobs a review can still be written for (payment released / payout_pending, no open dispute).
 * JOB-369: Instant Release jobs (no poster_completed_at) and crews (no helper_id) are reminded too.
 *
 * Red before (origin/train/ftux-1203 6f4dba97fd): the scan filtered `.not("helper_id","is",null)` and
 * `.gte("poster_completed_at", …)` with no payment filter, so the refunded and disputed jobs below were nagged and
 * the crew and Instant Release jobs were not.
 *
 * @mutate supabase/functions/review-nag-cron/index.ts |       REVIEWABLE_PAYMENT.includes(j.payment_status ?? "") && |       true &&
 * @mutate supabase/functions/review-nag-cron/index.ts |       j.is_group_job === true ? (crewMembers.get(j.id) ?? []) : j.helper_id ? [j.helper_id] : []; |       j.helper_id ? [j.helper_id] : [];
 * @mutate supabase/functions/review-nag-cron/index.ts |         job.completed_at ?? job.poster_completed_at ?? job.helper_completed_at ?? 0, |         job.poster_completed_at ?? 0,
 */
import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { loadEdgeFunction, type EdgeHarness } from "../edge/harness";
import { setEnv, resetEnv } from "../edge/mocks/deno-runtime";
import { scenario, resetSupabaseMock } from "../edge/mocks/supabase";
import { resetSharedMocks } from "../edge/mocks/shared";

// ── review-nag-cron (the REAL function through the edge harness) ─────────────
const CRON_SECRET = "cron-secret";
async function loadCron(): Promise<EdgeHarness> {
  setEnv({ SUPABASE_URL: "https://x.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "service-key", CRON_SECRET });
  return loadEdgeFunction("review-nag-cron");
}
const runCron = async (fn: EdgeHarness) =>
  JSON.parse(await (await fn.fetch(fn.request({ headers: { Authorization: `Bearer ${CRON_SECRET}` } }))).text()) as Record<string, unknown>;
const nags = () => scenario.writes.filter((w) => w.table === "notifications" && w.op === "insert").map((w) => (w.payload as { user_id: string }).user_id);
const hoursAgo = (h: number) => new Date(Date.now() - h * 3600_000).toISOString();

describe("Q4-03: review-nag-cron", () => {
  beforeEach(() => {
    resetEnv();
    resetSupabaseMock();
    resetSharedMocks();
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 200 })));
    scenario.reads.reviews = { rows: [] };
    scenario.reads.notifications = { rows: [] };
  });
  afterEach(() => vi.unstubAllGlobals());

  it("JOB-370: a refunded or disputed completed job gets no nag; the scan asks only for reviewable jobs", async () => {
    const fn = await loadCron();
    scenario.reads.jobs = {
      rows: [
        { id: "j-refunded", title: "A", customer_id: "p1", helper_id: "h1", completed_at: hoursAgo(30), poster_completed_at: hoursAgo(30), helper_completed_at: null, payment_status: "refunded" },
        { id: "j-dispute", title: "B", customer_id: "p2", helper_id: "h2", completed_at: hoursAgo(30), poster_completed_at: hoursAgo(30), helper_completed_at: null, payment_status: "released", has_active_dispute: true, dispute_resolved_at: null },
        { id: "j-ok", title: "C", customer_id: "p3", helper_id: "h3", completed_at: hoursAgo(30), poster_completed_at: hoursAgo(30), helper_completed_at: null, payment_status: "released", has_active_dispute: false },
      ],
    };
    const b = await runCron(fn);
    expect(nags().sort()).toEqual(["h3", "p3"]);
    expect(b.nags_sent).toBe(2);
    const scan = scenario.readQueries.find((q) => q.table === "jobs")!;
    expect(scan.filters).toContainEqual(expect.objectContaining({ op: "in", column: "payment_status", value: ["released", "payout_pending"] }));
    expect(scan.filters).toContainEqual(expect.objectContaining({ op: "or", value: "has_active_dispute.eq.false,dispute_resolved_at.not.is.null" }));
  });

  it("JOB-369: an Instant Release job (no poster_completed_at) is nagged from completed_at, and the scan no longer needs helper_id", async () => {
    const fn = await loadCron();
    scenario.reads.jobs = {
      rows: [{ id: "j-ir", title: "D", customer_id: "p1", helper_id: "h1", completed_at: hoursAgo(30), poster_completed_at: null, helper_completed_at: null, payment_status: "released" }],
    };
    await runCron(fn);
    expect(nags().sort()).toEqual(["h1", "p1"]);
    const scan = scenario.readQueries.find((q) => q.table === "jobs")!;
    expect(scan.filters).toContainEqual(expect.objectContaining({ op: "gte", column: "completed_at" }));
    expect(scan.filters.some((f) => f.column === "helper_id")).toBe(false);
    expect(scan.filters.some((f) => f.column === "poster_completed_at")).toBe(false);
  });

  it("JOB-369: a 2-member crew: the poster and both members are reminded; a member already reviewed by the poster still leaves the poster owing one", async () => {
    const fn = await loadCron();
    scenario.reads.jobs = {
      rows: [{ id: "j-crew", title: "E", customer_id: "p1", helper_id: null, is_group_job: true, completed_at: hoursAgo(30), poster_completed_at: hoursAgo(30), helper_completed_at: null, payment_status: "released" }],
    };
    scenario.reads.group_job_helpers = { rows: [{ job_id: "j-crew", helper_id: "m1" }, { job_id: "j-crew", helper_id: "m2" }] };
    scenario.reads.reviews = { rows: [{ reviewer_id: "p1", reviewee_id: "m1" }, { reviewer_id: "m2", reviewee_id: "p1" }] };
    await runCron(fn);
    // p1 still owes m2; m1 owes p1; m2 already reviewed p1.
    expect(nags().sort()).toEqual(["m1", "p1"]);
    const posterNag = scenario.writes.find((w) => w.table === "notifications" && (w.payload as { user_id: string }).user_id === "p1")!;
    expect((posterNag.payload as { message: string }).message).toContain("your crew");
  });

  it("JOB-369: a crew whose roster cannot be read is skipped and reported, never nagged blind", async () => {
    const fn = await loadCron();
    scenario.reads.jobs = {
      rows: [{ id: "j-crew", title: "E", customer_id: "p1", helper_id: null, is_group_job: true, completed_at: hoursAgo(30), poster_completed_at: hoursAgo(30), helper_completed_at: null, payment_status: "released" }],
    };
    scenario.reads.group_job_helpers = { error: { message: "permission denied" } };
    const b = await runCron(fn);
    expect(nags()).toEqual([]);
    expect(String(b.defectReasons)).toContain("crew read");
  });
});
