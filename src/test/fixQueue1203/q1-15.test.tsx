/**
 * Fix queue 12-03, packet Q1-15 (Jobs: My Posts, My Jobs, the job card and Home to-dos).
 * One test per finding, each named by its id. The JobListPage mounts (JOB-217 / FTU-0319, and JOB-202 / FTU-0316 from a
 * /jobs?job= link) are in q1-15-joblist.test.tsx; this file holds the rest.
 *
 * @mutate src/pages/posts/PostedJobsTab.tsx |   return job.status === "cancelled" && postedActivityBucket(job, pendingApplicantCount) !== "needs_you"; |   return job.status === "cancelled" \|\| job.status === "disputed";
 * @mutate src/data/seasonalJobs.ts |     title: "Move furniture for guests", |     title: "Move furniture for holiday guests",
 * @mutate src/components/job-card/activityFilters.ts | (F260: what Needs you counts, All shows; it still does.)\n      else if (statusFilter === "all") statusMatch = true; | (F260)\n      else if (statusFilter === "all") statusMatch = bucketAppliedApp(a) !== "cancelled" \|\| appliedActivityBucket(a) === "needs_you";
 * @mutate src/components/job-card/activityFilters.ts |       counts.all++; |       if (box !== "cancelled") counts.all++;
 * @mutate src/components/dashboard/applyConfirmDialog/ApplyBody.tsx |     setApplyMessage(saved \|\| template \|\| ""); |     if (!applyMessage) setApplyMessage(saved \|\| template \|\| "");
 * @mutate src/components/job-card/activityActions/useApplicantsState.ts |       if (enriched.length > 0) markApplicationsViewed(job.id); |       if (enriched.length < 0) markApplicationsViewed(job.id);
 */
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ComponentProps, ReactNode } from "react";

const mocks = vi.hoisted(() => ({
  rpc: vi.fn(async (_fn: string, _args?: unknown) => ({ data: null, error: null as unknown })),
  report: vi.fn(),
  applicationRows: [] as Array<Record<string, unknown>>,
}));

vi.mock("@/integrations/supabase/client", () => {
  const chain: Record<string, unknown> = {};
  for (const m of ["select", "eq", "in", "or", "order", "limit", "maybeSingle", "single", "is", "neq", "gt"]) chain[m] = () => chain;
  chain.then = (res: (v: unknown) => unknown) => Promise.resolve({ data: mocks.applicationRows, error: null }).then(res);
  return {
    supabase: {
      from: () => chain,
      rpc: (fn: string, args?: unknown) => mocks.rpc(fn, args),
      auth: {
        getSession: async () => ({ data: { session: null }, error: null }),
        onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }),
      },
    },
  };
});
vi.mock("@/lib/errorLogger", async (io) => ({ ...(await io<typeof import("@/lib/errorLogger")>()), report: mocks.report }));
vi.mock("@/lib/reviewStats", () => ({ fetchRatingStats: async () => new Map() }));
vi.mock("@/pages/posts/postedJobs/useApplicantSignals", () => ({
  applicantSignalHelperIds: () => [],
  prefetchApplicantSignals: () => {},
  useApplicantSignals: () => ({
    neighborCountMap: {}, completedCountsMap: {}, repeatHireMap: {}, onTimeMap: {}, distanceBandMap: {}, signalsPending: false,
  }),
}));
vi.mock("@/pages/posts/postedJobs/useJobAnalytics", () => ({ useJobAnalytics: () => ({ jobAnalyticsMap: {} }) }));
vi.mock("@/pages/posts/postedJobs/ApplicantsPanel", () => ({ ApplicantsPanel: () => null }));
vi.mock("@/pages/posts/postedJobs/RecurringVisitPayments", () => ({ RecurringVisitPayments: () => null }));
vi.mock("@/pages/posts/PostedJobCard", () => ({
  PostedJobCard: ({ job }: { job: { id: string } }) => <div data-testid="posted-card">{job.id}</div>,
}));
vi.mock("@/pages/posts/postedJobs/BulkDismissibleWrapper", () => ({
  BulkDismissibleWrapper: ({ children }: { children: ReactNode }) => <div data-testid="dismissible">{children}</div>,
}));
// ApplyBody's own hooks (payout setup open, signed in, online), as pitchPerAccount.test.tsx sets them.
vi.mock("@/hooks/usePayoutSetupPaused", () => ({ usePayoutSetupPaused: () => false }));
vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ user: { id: "helpr-1" }, isReady: true }) }));
vi.mock("@/hooks/useAwardBlockReason", () => ({ useAwardBlockReason: () => null }));
vi.mock("@/lib/useOnlineStatus", () => ({ useOnlineStatus: () => ({ online: true }) }));
vi.mock("sonner", async () => (await import("@/test/helpers/sonnerMock")).sonnerMock());

import { PostedJobsTab } from "@/pages/posts/PostedJobsTab";
import { seasonalJobs } from "@/data/seasonalJobs";
import { sampleJobs } from "@/data/sampleJobs";
import { TITLE_MAX, DESCRIPTION_MAX } from "@/components/postjob/detailsSection/detailsSectionConstants";
import { useActivityFilters, appliedActivityBucket, workingChip } from "@/components/job-card/activityFilters";
import { ActivityBucketGroups, workingGroupWords } from "@/components/job-card/ActivityBucketGroups";
import type { AppliedApp } from "@/components/job-card/activityConstants";
import { ApplyBody } from "@/components/dashboard/applyConfirmDialog/ApplyBody";
import { pitchDraftKey, pitchTemplateKey } from "@/components/dashboard/applyConfirmDialog/applyConfirmDialogHelpers";
import { safeStorage } from "@/lib/safeStorage";
import { useApplicantsState } from "@/components/job-card/activityActions/useApplicantsState";

afterEach(cleanup);

// ---------------------------------------------------------------------------------------------------------------------
type PostedProps = ComponentProps<typeof PostedJobsTab>;
const noop = () => {};
function renderPosted(jobs: Array<Record<string, unknown>>) {
  const props = {
    jobs, applicantCounts: {}, pendingApplicantCounts: {}, closedApplicantSummaries: {}, expandedJobIds: new Set<string>(),
    toggleExpandedJobId: noop, helperNames: {}, helperAvatars: {}, completedJobMeta: {}, latestTracking: {}, groupHelpersByJob: {},
    userId: "poster-1", onBoost: noop, onEdit: noop, onCancel: noop, onComplete: noop, completingJobId: null, onNoShow: noop,
    onTip: noop, onReview: noop, onDispute: noop, onReport: noop, onViewDispute: noop, onConfirmArrival: noop,
    confirmingArrivalJobId: null, onConfirmWorking: noop, confirmingWorkingJobId: null, onLoadApplications: noop,
    selectedJob: null, setSelectedJob: noop, applications: [], onAcceptApplication: noop, onDeclineApplication: noop,
    onLoadInlineApplicants: noop, inlineApplicants: {}, loadingApplicants: {}, applicantErrors: {}, onActionComplete: noop,
  } as unknown as PostedProps;
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>
        <PostedJobsTab {...props} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("JOB-201: a disputed job can't be long-pressed away from Posted", () => {
  beforeEach(() => { sessionStorage.clear(); localStorage.clear(); });

  it("JOB-201: a disputed job renders no BulkDismissibleWrapper and survives a dismissed set holding its id", () => {
    // The dismissed set (useBulkDismiss's localStorage since Q4-22 FTU-0247) already holds the ids, as after a long-press + Hide.
    localStorage.setItem("activity:dismissed:posted", JSON.stringify(["job-disputed", "job-cancelled", "job-backout"]));
    renderPosted([
      { id: "job-disputed", title: "Fix the fence", status: "disputed", customer_id: "poster-1" },
      { id: "job-cancelled", title: "Old post", status: "cancelled", customer_id: "poster-1" },
      // Cancelled, but a Helpr backed out and the poster has not tapped Got it: still Needs you.
      { id: "job-backout", title: "Rake leaves", status: "cancelled", customer_id: "poster-1", backout_notice: { at: "2026-12-01T12:00:00Z" } },
      { id: "job-open", title: "Mow", status: "open", customer_id: "poster-1" },
    ]);
    const shown = screen.getAllByTestId("posted-card").map((c) => c.textContent);
    expect(shown).toContain("job-disputed");
    expect(shown).toContain("job-backout");
    expect(shown).not.toContain("job-cancelled"); // a settled cancelled post still hides
    // The disputed and back-out cards are not wrapped for long-press dismiss.
    const wrapped = screen.queryAllByTestId("dismissible").map((w) => w.textContent);
    expect(wrapped).not.toContain("job-disputed");
    expect(wrapped).not.toContain("job-backout");
  });

  it("JOB-201: a settled cancelled post is still dismissible", () => {
    renderPosted([
      { id: "job-cancelled", title: "Old post", status: "cancelled", customer_id: "poster-1" },
      { id: "job-disputed", title: "Fix the fence", status: "disputed", customer_id: "poster-1" },
    ]);
    expect(screen.getAllByTestId("dismissible").map((w) => w.textContent)).toEqual(["job-cancelled"]);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
describe("JOB-048: every template fits the title and description rules", () => {
  it("JOB-048: no sample or seasonal template is longer than TITLE_MAX or DESCRIPTION_MAX", () => {
    const all = [...sampleJobs, ...seasonalJobs];
    expect(all.length).toBeGreaterThan(10);
    const tooLong = all.filter((j) => j.title.length > TITLE_MAX || j.description.length > DESCRIPTION_MAX).map((j) => j.title);
    expect(tooLong).toEqual([]);
    expect(seasonalJobs.find((j) => j.id === "holiday-furniture-move")?.title).toBe("Move furniture for guests");
  });
});

// ---------------------------------------------------------------------------------------------------------------------
const HELPR = "helpr-1";
function app(id: string, status: string, jobStatus: string, extra: Record<string, unknown> = {}): AppliedApp {
  return {
    id, job_id: `job-${id}`, helper_id: HELPR, status, created_at: "2026-11-20T00:00:00Z",
    job: {
      id: `job-${id}`, title: `Job ${id}`, description: "", location: "Lafayette, LA", status: jobStatus,
      helper_confirmed_at: null, offered_to_helper_id: null, direct_offer_status: null, ...extra,
    },
  } as unknown as AppliedApp;
}
function filters(apps: AppliedApp[], statusFilter: string) {
  return renderHook(() => useActivityFilters({ postedJobs: [], appliedApps: apps, statusFilter, searchQuery: "", userId: HELPR })).result.current;
}

describe("JOB-202 / FTU-0316: Working's All holds every row, closed ones included", () => {
  const pending = app("pending", "pending", "open");
  const rejected = app("rejected", "rejected", "open");
  // The poster cancelled after hiring this Helpr (cancellation pay applies); Got it already tapped (no back-out notice).
  const cancelledHire = app("cancelled-hire", "accepted", "cancelled", { helper_id: HELPR, cancelled_by: "poster-1" });
  const apps = [pending, rejected, cancelledHire];

  it("JOB-202: a not-picked application and a poster-cancelled hire show under All, and All counts them", () => {
    expect(workingChip(rejected)).toBeNull();
    expect(workingChip(cancelledHire)).toBeNull();
    const { filteredAppliedApps, appliedCounts } = filters(apps, "all");
    expect(filteredAppliedApps.map((a) => a.id).sort()).toEqual(["cancelled-hire", "pending", "rejected"]);
    expect(appliedCounts.all).toBe(3);
    expect(appliedCounts.all).toBe(filteredAppliedApps.length);
  });

  it("FTU-0316: All's grouped view draws the closed rows as the collapsed foot row, and a link to one opens it", async () => {
    const { filteredAppliedApps } = filters(apps, "all");
    const { rerender } = render(
      <ActivityBucketGroups items={filteredAppliedApps} getKey={(a) => a.id} bucketOf={appliedActivityBucket}
        renderItem={(a) => <div data-testid="working-card">{a.id}</div>} labels={workingGroupWords()} revealKey={null} />,
    );
    const foot = document.querySelector('[data-group="cancelled"]');
    expect(foot).not.toBeNull();
    expect(foot?.textContent).toContain(workingGroupWords().cancelled);
    expect(foot?.textContent).toContain("2");
    // Collapsed until tapped: only the live card is drawn.
    expect(screen.getAllByTestId("working-card").map((c) => c.textContent)).toEqual(["pending"]);
    // A /jobs?job= link to the rejected one (JobListPage passes the app id as highlightAppId -> revealKey) opens the row.
    rerender(
      <ActivityBucketGroups items={filteredAppliedApps} getKey={(a) => a.id} bucketOf={appliedActivityBucket}
        renderItem={(a) => <div data-testid="working-card">{a.id}</div>} labels={workingGroupWords()} revealKey="rejected" />,
    );
    await waitFor(() => expect(screen.getAllByTestId("working-card").map((c) => c.textContent)).toContain("rejected"));
  });
});

// ---------------------------------------------------------------------------------------------------------------------
function ApplyHarness({ jobId }: { jobId: string }) {
  return <ApplyHost jobId={jobId} />;
}
// One applyMessage for the whole feed, as useApplyFlow holds it; the job on the sheet changes under it.
let setJob: (id: string) => void = () => {};
function ApplyHost({ jobId: first }: { jobId: string }) {
  const [msg, setMsg] = useState("");
  const [jobId, setJobId] = useState(first);
  setJob = setJobId;
  return (
    <MemoryRouter>
      <ApplyBody
        open
        confirmApplyJob={{ id: jobId, budget: 35 } as never}
        platformFee={12}
        applyMessage={msg}
        setApplyMessage={setMsg}
        applyLoading={false}
        handleApplyConfirm={() => {}}
        hideEarnings
        onClose={() => {}}
        applyFiles={[]}
        setApplyFiles={() => {}}
      />
      <output data-testid="msg">{msg}</output>
    </MemoryRouter>
  );
}

describe("JOB-130: a note typed for one job never opens in the next job's form", () => {
  beforeEach(() => localStorage.clear());

  it("JOB-130: type in job A, swipe to job B: the field shows B's own draft, then the template, never A's text", async () => {
    safeStorage.setItem(pitchDraftKey(HELPR, "job-b")!, "Hi, I can come Tuesday");
    safeStorage.setItem(pitchTemplateKey(HELPR)!, "My usual hello");
    render(<ApplyHarness jobId="job-a" />);
    // No draft for A yet: the template.
    expect(screen.getByTestId("msg").textContent).toBe("My usual hello");
    const box = screen.getByRole("textbox");
    fireEvent.change(box, { target: { value: "Hi Sam, I can mow Saturday" } });
    expect(screen.getByTestId("msg").textContent).toBe("Hi Sam, I can mow Saturday");
    act(() => setJob("job-b"));
    expect(screen.getByTestId("msg").textContent).toBe("Hi, I can come Tuesday");
    // Job C has no draft: the template, not A's or B's note.
    act(() => setJob("job-c"));
    expect(screen.getByTestId("msg").textContent).toBe("My usual hello");
    await new Promise((r) => setTimeout(r, 260));
    // Nothing of A's note was saved under another job.
    expect(safeStorage.getItem(pitchDraftKey(HELPR, "job-b")!)).toBe("Hi, I can come Tuesday");
    expect(safeStorage.getItem(pitchDraftKey(HELPR, "job-c")!)).not.toBe("Hi Sam, I can mow Saturday");
  });
});

// ---------------------------------------------------------------------------------------------------------------------
describe("JOB-129: opening the applicant list marks the applications seen", () => {
  beforeEach(() => { mocks.rpc.mockClear(); mocks.report.mockClear(); });

  function hook() {
    const qc = new QueryClient();
    return renderHook(() => useApplicantsState(null), {
      wrapper: ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>,
    }).result;
  }

  it("JOB-129: onLoadApplications (View applicants) calls mark_applications_viewed for that job", async () => {
    mocks.applicationRows = [{ id: "app-1", job_id: "job-1", helper_id: "h-1", status: "pending" }];
    const result = hook();
    await act(async () => { await result.current.loadApplications({ id: "job-1" } as never); });
    expect(result.current.applications.map((a) => a.id)).toEqual(["app-1"]);
    expect(mocks.rpc).toHaveBeenCalledWith("mark_applications_viewed", { p_job_id: "job-1" });
  });

  it("JOB-129: an empty list marks nothing, and a failed mark is reported, not dropped", async () => {
    mocks.applicationRows = [];
    const result = hook();
    await act(async () => { await result.current.loadApplications({ id: "job-2" } as never); });
    expect(mocks.rpc.mock.calls.filter(([fn]) => fn === "mark_applications_viewed")).toEqual([]);

    mocks.applicationRows = [{ id: "app-3", job_id: "job-3", helper_id: "h-1", status: "pending" }];
    mocks.rpc.mockImplementation(async (fn: string) =>
      fn === "mark_applications_viewed" ? { data: null, error: { message: "boom", code: "XX000" } } : { data: null, error: null });
    await act(async () => { await result.current.loadApplications({ id: "job-3" } as never); });
    await waitFor(() => expect(mocks.report).toHaveBeenCalled());
    mocks.rpc.mockImplementation(async () => ({ data: null, error: null }));
  });
});
