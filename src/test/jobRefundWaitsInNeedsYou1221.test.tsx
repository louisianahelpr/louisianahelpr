/**
 * JOB-468 (audit 12-21): an open refund request is somebody's move on the lists, the card and Home, not only on the
 * opened job. The Helpr asked sits under Needs You with the amount and the answer-by time and can answer from the
 * folded card; the poster who asked reads Waiting. After answer_by it is our team's, so nobody's move.
 *
 * @mutate src/components/job-card/activityFilters.ts |   if (refundAnswerDue(app.job)) return "needs_you"; |
 * @mutate src/components/job-card/jobStatusLine.ts |   if (refundAnswerDue(job)) return "refund_answer"; |
 * @mutate src/lib/refundRequests/cardRequest.ts |   return Number.isFinite(by) && by > now ? r : null; |   return r;
 * @mutate src/components/refund/RefundRequestPanel.tsx |   const answerFolded = !expanded && job.helper_id === userId && !!refundAnswerDue(job); |   const answerFolded = false;
 */
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { jobLocalDateISO } from "@/test/helpers/jobLocalDate";
import type { AppliedApp, Job } from "@/components/job-card/activityConstants";

let latestRow: Record<string, unknown> | null = null;
vi.mock("@/integrations/supabase/client", () => {
  const chain: Record<string, unknown> = {};
  for (const m of ["from", "select", "eq", "neq", "in", "is", "or", "gte", "order", "limit"]) chain[m] = vi.fn(() => chain);
  chain.maybeSingle = vi.fn(() => Promise.resolve({ data: latestRow, error: null }));
  chain.then = (ok: (v: unknown) => unknown) => Promise.resolve({ data: [], error: null, count: 0 }).then(ok);
  return { supabase: { from: vi.fn(() => chain), rpc: vi.fn(() => Promise.resolve({ data: [], error: null })) } };
});
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => true }));
const coresPayload: { current: Record<string, unknown> | null } = { current: null };
vi.mock("@/lib/activityCores", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/activityCores")>()),
  fetchActivityCores: async () => coresPayload.current,
  fetchLeanPostedCores: async () => null,
}));
vi.mock("@/lib/jobSeriesState", () => ({ fetchJobSeriesState: async () => new Map() }));
vi.mock("@/lib/activityCoreContinueDays", () => ({ keepActiveContinueDays: () => {}, activeContinueDayByJob: () => new Map() }));

const { postedActivityBucket, appliedActivityBucket } = await import("@/components/job-card/activityFilters");
const { posterStatusLine, helperStatusLine } = await import("@/components/job-card/jobStatusLine");
const { fetchPostedActivity, fetchAppliedActivity } = await import("@/hooks/useActivityData");
const { deriveNeedsYouTodos } = await import("@/pages/home/homeDashboard/needsYouTodos");
const { RefundRequestPanel } = await import("@/components/refund/RefundRequestPanel");
const { RefundsOnContext } = await import("@/components/refund/RefundsSwitch");

const at = (h: number) => new Date(Date.now() + h * 3_600_000).toISOString();
const ask = (over: Record<string, unknown> = {}) => ({ job_id: "job-r", amount_cents: 2000, refund_scope: "part", answer_by: at(20), ...over });
const booked = (request: Record<string, unknown> | null, over: Record<string, unknown> = {}) =>
  ({ id: "job-r", status: "in_progress", payment_status: "escrow", is_group_job: false, helper_id: "helpr-1", customer_id: "me",
     title: "Assemble a bookshelf", budget: 40, date_needed: jobLocalDateISO(3), start_time: "10:00", open_refund_request: request, ...over }) as unknown as Job;
const app = (job: Job) =>
  ({ id: "app-r", job_id: job.id, helper_id: "helpr-1", status: "accepted", posterName: "Pierre B.", job }) as unknown as AppliedApp;

describe("JOB-468: an open refund request on the lists, the card and Home", () => {
  it("is the Helpr's move and the poster's wait, until answer_by passes", () => {
    expect(appliedActivityBucket(app(booked(ask())))).toBe("needs_you");
    expect(postedActivityBucket(booked(ask()))).toBe("waiting");
    expect(helperStatusLine(app(booked(null))).id).not.toBe("refund_answer");
    const sent = { helper_completed_at: at(-1) };
    expect(appliedActivityBucket(app(booked(null, sent)))).toBe("waiting");
    expect(appliedActivityBucket(app(booked(ask(), sent)))).toBe("needs_you");
    const late = ask({ answer_by: at(-1) });
    expect(appliedActivityBucket(app(booked(late)))).toBe(appliedActivityBucket(app(booked(null))));
    expect(appliedActivityBucket(app(booked(late, sent)))).toBe("waiting");
    expect(postedActivityBucket(booked(late))).toBe(postedActivityBucket(booked(null)));
    // Work marked done is still the poster's to approve.
    expect(postedActivityBucket(booked(ask(), { helper_completed_at: at(-1) }))).toBe("needs_you");
  });

  it("the card's line says how much and by when", () => {
    const line = helperStatusLine(app(booked(ask())));
    expect(line.id).toBe("refund_answer");
    expect(line.detail).toMatch(/^\$20 refund · answer by \w{3} \d{1,2}:\d{2} (AM|PM)$/);
    expect(line.eyebrow).toBe("Needs You");
    expect(helperStatusLine(app(booked(ask({ refund_scope: "all" })))).detail).toMatch(/^Full refund · answer by /);
    const mine = posterStatusLine(booked(ask()), 0, new Date(), undefined, false, "Hallie Hart");
    expect(mine.id).toBe("refund_waiting");
    expect(mine.detail).toBe("Waiting on Hallie to answer your refund request");
  });

  it("Home puts it under Needs You for the Helpr only", () => {
    const base = { pendingApplicantCounts: {}, shopOrders: [], backout: new Map() };
    const todos = deriveNeedsYouTodos({ ...base, postedJobs: [], appliedApps: [app(booked(ask()))] });
    expect(todos).toHaveLength(1);
    expect(todos[0].title).toMatch(/answer by /);
    expect(todos[0].action).toBe("Answer");
    expect(todos[0].to).toBe("/jobs/job-r");
    expect(deriveNeedsYouTodos({ ...base, postedJobs: [booked(ask())], appliedApps: [] })).toEqual([]);
  });

  it("the lists lay the server's open requests on their jobs (absent key = as before)", async () => {
    const jobRow = { id: "job-r", status: "in_progress", customer_id: "me", created_at: "2026-12-01T00:00:00Z" };
    const row = { ...ask(), status: "open" };
    const posted = { posted_jobs: [jobRow], poster_applications: [], offer_targets: [], open_continue_days: [], active_continue_days: [] };
    const read = (j: unknown) => (j as { open_refund_request?: { amount_cents: number } } | null)?.open_refund_request?.amount_cents ?? null;
    coresPayload.current = { ...posted, poster_refund_requests: [row] };
    expect((await fetchPostedActivity("me")).postedJobs.map(read)).toEqual([2000]);
    coresPayload.current = posted;
    expect((await fetchPostedActivity("me")).postedJobs.map(read)).toEqual([null]);
    coresPayload.current = {
      my_applications: [{ id: "app-r", job_id: "job-r", helper_id: "me", status: "accepted", created_at: "2026-12-01T00:00:00Z" }],
      application_jobs: [{ ...jobRow, customer_id: "poster-1", helper_id: "me" }],
      direct_offers: [], violations: [], reviews: [], open_continue_days: [], active_continue_days: [], helpr_refund_requests: [row],
    };
    expect((await fetchAppliedActivity("me")).appliedApps.map((a) => read(a.job))).toEqual([2000]);
  });

  it("the folded card carries the Answer button for the Helpr asked, and nothing for the poster", async () => {
    latestRow = { id: "req-1", job_id: "job-r", requester_id: "me", responder_id: "helpr-1", refund_scope: "part", amount_cents: 2000,
      budget_cents: 4000, reason: "Two shelves are still missing.", status: "open", answer_by: at(20), answered_at: null, dispute_id: null, created_at: at(-1) };
    const show = (userId: string, job: Job) => render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <RefundsOnContext.Provider value={true}>
          <RefundRequestPanel job={job as never} userId={userId} otherName="Pierre B." feeFallbackPercent={10} expanded={false} />
        </RefundsOnContext.Provider>
      </QueryClientProvider>,
    );
    const { unmount } = show("helpr-1", booked(ask()));
    expect(await screen.findByRole("button", { name: "Answer the refund request" })).toBeInTheDocument();
    unmount();
    expect(show("me", booked(ask())).container).toBeEmptyDOMElement();
  });
});
