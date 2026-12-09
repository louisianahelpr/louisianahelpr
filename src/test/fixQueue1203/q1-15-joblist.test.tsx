/**
 * Fix queue 12-03, packet Q1-15: the REAL Jobs > Working page (JobListPage), not a tab rendered on its own.
 * - JOB-217 / FTU-0319: the empty Working tab people actually see (ActivityEmptyState, drawn by JobListPage) offers
 *   "Share your page" and "Notify me when one lands" under Browse jobs (UX-4, owner approved 2026-10-29). They lived
 *   only in AppliedJobsTab's empty branch, which JobListPage never mounts.
 * - JOB-202 / FTU-0316: a Helpr whose only application was not picked sees it under All (no "No jobs yet"), and a
 *   /jobs?job=<id> link to it lands on All with that card named for the reveal.
 *
 * @mutate src/components/job-card/ActivityEmptyState.tsx | {!isPosted && isLiveEmpty && userId && <EmptyJobsWaysOut userId={userId} onNavigate={onNavigate} />} | {null}
 * @mutate src/components/job-card/JobListPage.tsx |               userId={user?.id} |               userId={undefined}
 * @mutate src/components/job-card/activityFilters.ts | (F260: what Needs you counts, All shows; it still does.)\n      else if (statusFilter === "all") statusMatch = true; | (F260)\n      else if (statusFilter === "all") statusMatch = workingChip(a) !== null;
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const h = vi.hoisted(() => ({
  apps: [] as unknown[],
  tabProps: [] as Array<{ apps: Array<{ id: string }>; highlightAppId?: string | null; groupByStatus?: boolean }>,
  share: vi.fn((_first: string) => Promise.resolve("shared")),
  notify: vi.fn(() => Promise.resolve()),
}));

vi.mock("@/integrations/supabase/client", () => {
  const chain: Record<string, unknown> = {};
  for (const op of ["select", "eq", "gt", "is", "neq", "in", "not", "limit", "or", "maybeSingle", "single"]) chain[op] = () => chain;
  chain.order = () => Promise.resolve({ data: [], error: null });
  chain.then = (res: (v: unknown) => unknown) => Promise.resolve({ data: [], error: null }).then(res);
  return { supabase: { from: () => chain, functions: { invoke: vi.fn() }, rpc: vi.fn(async () => ({ data: null, error: null })),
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
vi.mock("sonner", async () => (await import("@/test/helpers/sonnerMock")).sonnerMock());
vi.mock("@/lib/haptics", () => ({
  hapticLight: vi.fn(), hapticError: vi.fn(), hapticSuccess: vi.fn(),
  hapticMedium: vi.fn(), hapticSelection: vi.fn(), hapticWarning: vi.fn(), hapticHeavy: vi.fn(),
}));
vi.mock("@/lib/pushPermissionNudge", () => ({ usePushPermissionNudge: () => vi.fn() }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "helpr-1" }, loading: false }) }));
vi.mock("@/hooks/useProfile", () => ({ useProfile: () => ({ data: { full_name: "Ann Boudreaux" } }) }));
vi.mock("@/hooks/useNotifyWhenWorkLands", () => ({ useNotifyWhenWorkLands: () => h.notify }));
vi.mock("@/lib/profileLink/api", async (io) => ({ ...(await io<typeof import("@/lib/profileLink/api")>()), shareMyPage: h.share }));
vi.mock("@/components/job-card/useActivityActions", () => ({
  useActivityActions: () => ({ expandedJobIds: new Set<string>(), inlineApplicants: {}, applicantErrors: {}, tip: { target: null, open: () => {}, close: () => {} } }),
}));
vi.mock("@/components/job-card/ActivityDialogs", () => ({ ActivityDialogs: () => null }));
vi.mock("@/pages/posts/PostedJobsTab", () => ({ PostedJobsTab: () => <div data-testid="posted-tab" /> }));
vi.mock("@/pages/jobs/AppliedJobsTab", () => ({
  AppliedJobsTab: (p: { apps: Array<{ id: string }>; highlightAppId?: string | null; groupByStatus?: boolean }) => {
    h.tabProps.push(p);
    return <div data-testid="applied-tab">{p.apps.map((a) => a.id).join(",")}</div>;
  },
}));
vi.mock("@/hooks/useActivityData", () => ({
  useActivityData: () => ({
    loading: false, loadError: false, postedJobs: [], appliedApps: h.apps,
    applicantCounts: {}, pendingApplicantCounts: {}, helperNames: {}, helperAvatars: {},
    completedJobMeta: {}, declinedJobIds: new Set<string>(), helperReviewedJobIds: new Set<string>(),
    latestTracking: {}, groupHelpersByJob: {}, refresh: vi.fn(async () => {}),
  }),
}));

import Activity from "@/components/job-card/JobListPage";

if (typeof Element.prototype.scrollTo !== "function") {
  Element.prototype.scrollTo = () => {};
}

afterEach(cleanup);

function renderWorking(url = "/jobs?tab=working") {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[url]}>
        <Activity defaultTab="applied" embeddedHeader={<div />} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("JOB-217 / FTU-0319: the real empty Working tab offers the other ways to get work", () => {
  it("JOB-217: no applications: Browse jobs, Share your page and Notify me when one lands, and each one works", async () => {
    h.apps = [];
    h.share.mockClear(); h.notify.mockClear();
    renderWorking();
    expect(await screen.findByText("You haven't applied to any jobs yet")).toBeInTheDocument(); // V-136 (Q3-30)
    expect(screen.queryByTestId("applied-tab")).toBeNull(); // the page draws ActivityEmptyState, never AppliedJobsTab
    expect(screen.getByRole("button", { name: "Browse jobs" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Share your page" }));
    expect(h.share).toHaveBeenCalledWith("Ann");
    fireEvent.click(screen.getByRole("button", { name: "Notify me when one lands" }));
    expect(h.notify).toHaveBeenCalledTimes(1);
  });

  it("FTU-0319: the empty Posted tab does not grow them (Post a job stays its one step)", async () => {
    h.apps = [];
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={["/jobs?tab=posted"]}>
          <Activity defaultTab="posted" embeddedHeader={<div />} />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    expect(await screen.findByText("Nothing posted yet")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Share your page" })).toBeNull();
  });
});

const rejected = {
  id: "app-rejected", job_id: "job-rejected", helper_id: "helpr-1", status: "rejected", created_at: "2026-11-20T00:00:00Z",
  job: { id: "job-rejected", title: "Rake and bag leaves", description: "", location: "Lafayette, LA", status: "open",
    helper_confirmed_at: null, offered_to_helper_id: null, direct_offer_status: null },
};

describe("JOB-202 / FTU-0316: a closed application stays on the real Working page", () => {
  it("JOB-202: only a not-picked application: All lists it (grouped), not 'No jobs yet'", async () => {
    h.apps = [rejected];
    h.tabProps = [];
    renderWorking();
    expect((await screen.findByTestId("applied-tab")).textContent).toBe("app-rejected");
    expect(screen.queryByText("You haven't applied to any jobs yet")).toBeNull(); // V-136 (Q3-30)
    expect(h.tabProps[h.tabProps.length - 1].groupByStatus).toBe(true);
  });

  it("FTU-0316: a /jobs?job= notification link to it lands on All with the card named for the reveal", async () => {
    h.apps = [rejected];
    h.tabProps = [];
    renderWorking("/jobs?tab=working&job=job-rejected");
    expect((await screen.findByTestId("applied-tab")).textContent).toBe("app-rejected");
    const last = h.tabProps[h.tabProps.length - 1];
    expect(last.highlightAppId).toBe("app-rejected");
    expect(last.groupByStatus).toBe(true);
  });
});
