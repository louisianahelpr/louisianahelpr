/**
 * Q1668: a notification link to a job that is not on My Posts (or My Jobs)
 * says so, and the page opens on the first bucket that holds anything.
 *
 * Found 2026-10-12 in e2e-journeys 38181872855 (notifications milestones
 * `link_posts_job_8f7f2e80...` and `..._bfb11c76...`, chromium 390): both
 * links pointed at poster-e2e's cancelled, never-paid is_seed jobs (read-only
 * SQL 2026-10-17: status cancelled, payment_status unpaid). My Posts drops a
 * never-paid job from every bucket (jobIsUnfundedDraft), yet the deep-link
 * effect still found it in the raw list and chose its bucket, and Q1537's
 * open-on-the-first-bucket rule skipped any page load whose link carried
 * `?job=`. The poster read "No jobs in this view" with a job sitting in
 * Waiting and no word about the job the notification named.
 *
 * Class: every `?job=` link whose job is in no bucket on this tab (never paid,
 * or not in the list at all), on both tabs. A job that IS on the list still
 * opens its own bucket with no notice.
 *
 * @mutate src/components/job-card/JobListPage.tsx |       if (job && !jobIsUnfundedDraft(job)) { |       if (job) {
 * @mutate src/components/job-card/JobListPage.tsx |       toast(notOnPostedCopy(postedJobs.find((j) => j.id === linkedId)), { |       void (notOnPostedCopy(postedJobs.find((j) => j.id === linkedId)), {
 *
 * JOB-097 (review 12-06): a job whose bank payment is on its way is 'unpaid' with its PaymentIntent stored, in no
 * bucket, but Posts shows it (PendingBankPayments). A link to it said "That job is no longer in Posted." right after
 * the checkout return said it was on its way. It now lands with no notice; a cancelled one still gets the notice.
 *
 * @mutate src/components/job-card/JobListPage.tsx |       onList = waitsOnPostsForBank(job); |       void waitsOnPostsForBank;
 * @mutate src/components/job-card/useManageDeepLink.ts |   !!job && jobAwaitsBankPayment(job); |   !!job;
 *
 * 2026-10-19 (Q2205): My Posts / My Jobs became Jobs > Posted / Working, which open
 * on EVERY group, so the open-on-the-first-bucket half (and its @mutate on the
 * effect's order) went with the old screens; the notice now names the tab.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const data = vi.hoisted(() => ({ postedJobs: [] as unknown[], appliedApps: [] as unknown[] }));
const toastShown = vi.hoisted(() => vi.fn());

vi.mock("@/integrations/supabase/client", () => {
  const chain: Record<string, unknown> = {};
  for (const op of ["select", "eq", "gt", "is", "neq", "in", "not", "limit"]) chain[op] = () => chain;
  chain.order = () => Promise.resolve({ data: [], error: null });
  return { supabase: { from: () => chain, functions: { invoke: vi.fn() }, rpc: vi.fn(async () => ({ data: null, error: null })),
    // useFeature (JobListQuotesSlot) waits on useAuthReady, which subscribes to auth.
    auth: {
      getSession: async () => ({ data: { session: null }, error: null }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }),
    } } };
});
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));
vi.mock("@/lib/pinnedConversations", async (io) =>
  (await import("@/test/helpers/threadStoresOffline")).pinnedConversationsOffline(io));
vi.mock("@/lib/archivedConversations", async (io) =>
  (await import("@/test/helpers/threadStoresOffline")).archivedConversationsOffline(io));
vi.mock("sonner", () => ({ toast: Object.assign(toastShown, { error: vi.fn(), success: vi.fn(), info: vi.fn() }) }));
vi.mock("@/lib/haptics", () => ({
  hapticLight: vi.fn(), hapticError: vi.fn(), hapticSuccess: vi.fn(),
  hapticMedium: vi.fn(), hapticSelection: vi.fn(), hapticWarning: vi.fn(), hapticHeavy: vi.fn(),
}));
vi.mock("@/lib/pushPermissionNudge", () => ({ usePushPermissionNudge: () => vi.fn() }));
vi.mock("@/hooks/useCurrentUser", () => ({
  useCurrentUser: () => ({ user: { id: "poster-1" }, loading: false }),
}));
vi.mock("@/components/job-card/useActivityActions", () => ({
  useActivityActions: () => ({ expandedJobIds: new Set<string>(), inlineApplicants: {}, applicantErrors: {}, tip: { target: null, open: () => {}, close: () => {} } }),
}));
vi.mock("@/components/job-card/ActivityDialogs", () => ({ ActivityDialogs: () => null }));
vi.mock("@/pages/posts/PostedJobsTab", () => ({
  PostedJobsTab: ({ jobs }: { jobs: { id: string }[] }) => <div data-testid="posted-tab">{jobs.map((j) => j.id).join(",")}</div>,
}));
vi.mock("@/pages/jobs/AppliedJobsTab", () => ({ AppliedJobsTab: () => <div data-testid="applied-tab" /> }));
vi.mock("@/hooks/useActivityData", () => ({
  useActivityData: () => ({
    loading: false, loadError: false, postedJobs: data.postedJobs, appliedApps: data.appliedApps,
    applicantCounts: {}, pendingApplicantCounts: {}, helperNames: {}, helperAvatars: {},
    completedJobMeta: {}, declinedJobIds: new Set<string>(), helperReviewedJobIds: new Set<string>(),
    latestTracking: {}, groupHelpersByJob: {}, refresh: vi.fn(async () => {}),
  }),
}));

import Activity from "@/components/job-card/JobListPage";

if (typeof Element.prototype.scrollTo !== "function") {
  Element.prototype.scrollTo = () => {};
}

const inDays = (d: number) => new Date(Date.now() + d * 86_400_000).toISOString();
/** Paid, open, no applicants, its day ahead: Waiting. */
const waitingJob = {
  id: "j-open", title: "Rake the yard", status: "open", payment_status: "escrow", customer_id: "poster-1",
  created_at: inDays(-1), date_needed: inDays(5).slice(0, 10), expires_at: inDays(4), budget: 80, category: "yard_work",
};
/** The journeys' job: cancelled before it was ever paid. In the raw list, in no bucket. */
const neverPaidJob = {
  id: "j-gone", title: "SEED cancelled draft", status: "cancelled", payment_status: "unpaid", customer_id: "poster-1",
  created_at: inDays(-2), date_needed: inDays(3).slice(0, 10), expires_at: inDays(2), budget: 40, category: "yard_work",
};

/** JOB-097: a bank (ACH) Checkout finished, the bank hasn't settled: 'unpaid' with the PaymentIntent stored. */
const bankJob = {
  id: "j-bank", title: "Pressure wash the drive", status: "open", payment_status: "unpaid", customer_id: "poster-1",
  stripe_payment_intent_id: "pi_ach_1", created_at: inDays(-1), date_needed: inDays(6).slice(0, 10),
  expires_at: inDays(5), budget: 90, category: "yard_work",
};

function renderAt(path: string, tab: "posted" | "applied") {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[path]}>
        <Activity defaultTab={tab} embeddedHeader={<div />} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  toastShown.mockClear();
  data.postedJobs = [waitingJob, neverPaidJob];
  data.appliedApps = [];
});

describe("Q1668: a ?job= link to a job not on the list", () => {
  it("a never-paid job: Posted says so and still lists the poster's job", async () => {
    renderAt("/posts?job=j-gone", "posted");
    expect(await screen.findByTestId("posted-tab")).toHaveTextContent("j-open");
    expect(toastShown).toHaveBeenCalledWith("That job is no longer in Posted.", expect.anything());
    expect(screen.queryByText(/No jobs in this view/)).toBeNull();
  });

  it("JOB-223: an open never-paid draft says it needs paying, not 'no longer in Posted'", async () => {
    data.postedJobs = [waitingJob, { ...neverPaidJob, status: "open" }];
    renderAt("/posts?job=j-gone", "posted");
    await waitFor(() => expect(toastShown).toHaveBeenCalledWith("That job isn't paid yet, so it isn't on Posted. Open it to pay for it.", expect.anything()));
  });

  it("JOB-231: the notice carries an Open job action to the job's page", async () => {
    renderAt("/posts?job=not-mine", "posted");
    await waitFor(() => expect(toastShown).toHaveBeenCalled());
    const opts = toastShown.mock.calls[0][1] as { action: { label: string; onClick: () => void } };
    expect(opts.action.label).toBe("Open job");
  });

  it("a job not in the list at all: the same", async () => {
    renderAt("/posts?job=not-mine", "posted");
    expect(await screen.findByTestId("posted-tab")).toHaveTextContent("j-open");
    expect(toastShown).toHaveBeenCalledWith("That job is no longer in Posted.", expect.anything());
  });

  // FTU-0362 (12-03): Working no longer says "no longer in Working" for a job the member never had; it opens the
  // job's own page (q4-40.test.tsx pins the landing).
  it("Working sends a job it does not hold to the job's page, with no notice", async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={["/jobs?job=not-applied"]}>
          <Routes>
            <Route path="/jobs" element={<Activity defaultTab="applied" embeddedHeader={<div />} />} />
            <Route path="/jobs/:id" element={<div data-testid="job-page" />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    expect(await screen.findByTestId("job-page")).toBeInTheDocument();
    expect(toastShown).not.toHaveBeenCalled();
  });

  // JOB-095: a live job whose card hold failed is on no Posted list; the notice links /jobs/<id> now, and an older
  // /posts?job= link opens the job's page (which has the pay button) instead of a toast.
  it("JOB-095: a live job whose card hold failed opens its own page, with no notice", async () => {
    data.postedJobs = [waitingJob, { ...bankJob, id: "j-failed", payment_status: "failed", stripe_payment_intent_id: null }];
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={["/posts?job=j-failed"]}>
          <Routes>
            <Route path="/posts" element={<Activity defaultTab="posted" embeddedHeader={<div />} />} />
            <Route path="/jobs/:id" element={<div data-testid="job-page" />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    expect(await screen.findByTestId("job-page")).toBeInTheDocument();
    expect(toastShown).not.toHaveBeenCalled();
  });

  it("a job that IS on the list opens its bucket with no notice", async () => {
    renderAt("/posts?job=j-open", "posted");
    expect(await screen.findByTestId("posted-tab")).toHaveTextContent("j-open");
    expect(toastShown).not.toHaveBeenCalled();
  });

  it("JOB-097: a job whose bank payment is on its way lands with no notice (Posts shows it waiting)", async () => {
    data.postedJobs = [waitingJob, bankJob];
    renderAt("/posts?job=j-bank", "posted");
    expect(await screen.findByText(/Bank payment pending/)).toBeInTheDocument();
    await new Promise((r) => setTimeout(r, 50));
    expect(toastShown).not.toHaveBeenCalled();
  });

  it("JOB-097: the same by ?highlight=, with no 'isn't paid yet' notice", async () => {
    data.postedJobs = [waitingJob, bankJob];
    renderAt("/posts?highlight=j-bank", "posted");
    expect(await screen.findByText(/Bank payment pending/)).toBeInTheDocument();
    await new Promise((r) => setTimeout(r, 50));
    expect(toastShown).not.toHaveBeenCalled();
  });

  it("JOB-097: a cancelled job with a PaymentIntent is not waiting, so it still gets the notice", async () => {
    data.postedJobs = [waitingJob, { ...bankJob, status: "cancelled" }];
    renderAt("/posts?job=j-bank", "posted");
    await waitFor(() => expect(toastShown).toHaveBeenCalledWith("That job is no longer in Posted.", expect.anything()));
  });

  it("a plain open lists every group, with no notice", async () => {
    renderAt("/posts", "posted");
    expect(await screen.findByTestId("posted-tab")).toHaveTextContent("j-open");
    expect(toastShown).not.toHaveBeenCalled();
  });
});
