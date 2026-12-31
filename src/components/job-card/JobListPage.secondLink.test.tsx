/**
 * A second link tapped without leaving Jobs. The card a link opened stays on screen when the fresh list moves it to
 * another group (useFollowOpenCard), but the page remembered only the FIRST link's card: the second one vanished, and
 * the first could pull the list away from it.
 *
 * @mutate src/components/job-card/JobListPage.tsx |         setHighlightJobId(job.id); |         if (!highlightJobId) setHighlightJobId(job.id);
 * @mutate src/components/job-card/JobListPage.tsx |         setHighlightAppId(app.id); |         if (!highlightAppId) setHighlightAppId(app.id);
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, useNavigate, type NavigateFunction } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { todayYmd } from "@/lib/jobDate";

const data = vi.hoisted(() => ({ postedJobs: [] as unknown[], appliedApps: [] as unknown[] }));

vi.mock("@/integrations/supabase/client", () => {
  const chain: Record<string, unknown> = {};
  for (const op of ["select", "eq", "gt", "is", "neq", "in", "not", "limit"]) chain[op] = () => chain;
  chain.order = () => Promise.resolve({ data: [], error: null });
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
vi.mock("@/lib/pushPermissionNudge", () => ({ usePushPermissionNudge: () => vi.fn() }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "me" }, loading: false }) }));
vi.mock("@/components/job-card/useActivityActions", () => ({
  useActivityActions: () => ({ expandedJobIds: new Set<string>(), inlineApplicants: {}, applicantErrors: {}, tip: { target: null, open: () => {}, close: () => {} } }),
}));
vi.mock("@/components/job-card/ActivityDialogs", () => ({ ActivityDialogs: () => null }));
vi.mock("@/pages/posts/PostedJobsTab", () => ({
  PostedJobsTab: ({ jobs, highlightJobId }: { jobs: { id: string }[]; highlightJobId: string | null }) =>
    <div data-testid="list" data-named={highlightJobId ?? ""}>{jobs.map((j) => j.id).join(",")}</div>,
}));
vi.mock("@/pages/jobs/AppliedJobsTab", () => ({
  AppliedJobsTab: ({ apps, highlightAppId }: { apps: { job_id: string }[]; highlightAppId: string | null }) =>
    <div data-testid="list" data-named={highlightAppId ?? ""}>{apps.map((a) => a.job_id).join(",")}</div>,
}));
vi.mock("@/hooks/useActivityData", () => ({
  useActivityData: () => ({
    loading: false, loadError: false, postedJobs: data.postedJobs, appliedApps: data.appliedApps,
    applicantCounts: {}, pendingApplicantCounts: {}, helperNames: {}, helperAvatars: {},
    completedJobMeta: {}, declinedJobIds: new Set<string>(), helperReviewedJobIds: new Set<string>(),
    latestTracking: {}, groupHelpersByJob: {}, refresh: vi.fn(async () => {}),
  }),
}));

import JobListPage from "./JobListPage";

if (typeof Element.prototype.scrollTo !== "function") Element.prototype.scrollTo = () => {};

const now = () => new Date().toISOString();
/** On the way: Waiting for the poster. */
const onTheWay = (id: string) => ({ id, title: id, status: "in_progress", payment_status: "escrow", customer_id: "me", helper_id: "h1", helper_on_the_way_at: now(), created_at: now(), date_needed: todayYmd(), start_time: null, budget: 80, category: "yard_work" });
/** Reopened after a no-show: Needs you. */
const reopened = (id: string) => ({ ...onTheWay(id), status: "open", helper_id: null, helper_on_the_way_at: null });

let go: NavigateFunction;
const Nav = () => { go = useNavigate(); return null; };
function open(path: string, tab: "posted" | "applied") {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const ui = () => (
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[path]}><Nav /><JobListPage defaultTab={tab} embeddedHeader={<div />} /></MemoryRouter>
    </QueryClientProvider>
  );
  const { rerender } = render(ui());
  return { fresh: () => act(() => rerender(ui())) };
}
const listed = () => screen.getByTestId("list").textContent!.split(",");
const named = (id: string) => waitFor(() => expect(screen.getByTestId("list").dataset.named).toBe(id));

beforeEach(() => { data.postedJobs = []; data.appliedApps = []; });

describe("a second link opened without leaving the page", () => {
  const openBoth = async () => {
    data.postedJobs = [onTheWay("A"), onTheWay("B"), reopened("C")];
    const page = open("/posts?job=A", "posted");
    await named("A");
    act(() => go("/posts?job=B"));
    await named("B");
    expect(listed()).toEqual(["A", "B"]);
    return page;
  };

  it("Posted: the second job stays on screen when the fresh list moves it", async () => {
    const page = await openBoth();
    data.postedJobs = [onTheWay("A"), reopened("B"), reopened("C")];
    page.fresh();
    await waitFor(() => expect(listed()).toContain("B"));
    expect(listed()).not.toContain("A");
  });

  it("Posted: the first job's move no longer takes the list away from the second", async () => {
    const page = await openBoth();
    data.postedJobs = [reopened("A"), onTheWay("B"), reopened("C")];
    page.fresh();
    expect(listed()).toEqual(["B"]);
  });

  it("Working: the second link names its own card", async () => {
    const app = (n: string) => ({ id: `app-${n}`, job_id: n, helper_id: "me", status: "pending", closed_reason: null, created_at: now(), posterName: "Ann", job: { ...reopened(n), customer_id: "p1" } });
    data.appliedApps = [app("A"), app("B")];
    open("/jobs?job=A", "applied");
    await named("app-A");
    act(() => go("/jobs?job=B"));
    await named("app-B");
  });
});
