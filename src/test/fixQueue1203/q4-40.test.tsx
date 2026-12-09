/**
 * Fix queue 1203, packet Q4-40 (Jobs · BudgetSection, DashboardRouteSkeleton, JobBoostDialog). One test per finding,
 * each named with its id.
 *
 * @mutate src/components/postjob/BudgetSection.tsx | {tr("postJob.f.urgentToggle")}</Label> | {tr("postJob.f.urgent")}</Label>
 * @mutate src/components/RouteWaitNotice.tsx | export const ROUTE_STUCK_MS = 30_000; | export const ROUTE_STUCK_MS = 8_000;
 * @mutate src/components/RouteWaitNotice.tsx |   if (!online) { |   if (online === null) {
 * @mutate src/components/postjob/PetPicker.tsx |           onClick={(e) => { e.preventDefault(); setLeaveOpen(true); }} |           onClick={() => {}}
 * @mutate src/hooks/useNotifyFromSignup.ts |     void notify(); |     void 0;
 * @mutate src/lib/jobIntent.ts | signupUrlFor("/jobs?notify=1") | signupUrlFor("/jobs")
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { blankComments } from "@/test/helpers/blankNonCode";

const auth = vi.hoisted(() => ({ user: null as { id: string } | null }));
vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ user: auth.user, ready: true }) }));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));
vi.mock("@/lib/haptics", () => ({
  hapticLight: vi.fn(), hapticError: vi.fn(), hapticSuccess: vi.fn(),
  hapticMedium: vi.fn(), hapticSelection: vi.fn(), hapticWarning: vi.fn(), hapticHeavy: vi.fn(),
}));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "user-1" } }) }));
vi.mock("@/integrations/supabase/client", () => {
  const chain: Record<string, unknown> = {};
  for (const op of ["select", "eq", "order"]) chain[op] = () => chain;
  (chain as { then: unknown }).then = (res: (v: unknown) => unknown) => Promise.resolve({ data: [], error: null }).then(res);
  return { supabase: { from: () => chain } };
});

import { BudgetSection } from "@/components/postjob/BudgetSection";
import DashboardRouteSkeleton from "@/components/DashboardRouteSkeleton";
import { ROUTE_SLOW_MS, ROUTE_STUCK_MS } from "@/components/RouteWaitNotice";
import { setConnectivity } from "@/lib/connectivity";
import { PetPicker } from "@/components/postjob/PetPicker";
import { useNotifyFromSignup } from "@/hooks/useNotifyFromSignup";
import { NOTIFY_SIGNUP_URL } from "@/lib/jobIntent";
import { RPC_ERROR_COPY } from "@/lib/lifecycleErrorCopy";
import { enPostJob } from "@/lib/i18n/enPostJob";
import { enCore } from "@/lib/i18n/enCore";
import { enHome } from "@/lib/i18n/enHome";
import { enJobPoster } from "@/lib/i18n/enJobPoster";
import { enTracker } from "@/lib/i18n/enTracker";
import { es } from "@/lib/i18n/es";
import { esJobPoster } from "@/lib/i18n/esJobPoster";
import { esTracker } from "@/lib/i18n/esTracker";

const ROOT = join(__dirname, "..", "..", "..");
const code = (p: string) => blankComments(readFileSync(join(ROOT, p), "utf8"));

beforeEach(() => { auth.user = null; });
afterEach(() => { cleanup(); vi.useRealTimers(); setConnectivity(true); });

const budgetProps = {
  stepNumber: 3, budget: "60", setBudget: () => {}, isUrgent: false, setIsUrgent: () => {}, urgentFee: "",
  setUrgentFee: () => {}, customUrgentFee: false, setCustomUrgentFee: () => {}, budgetComplete: true,
};

describe("Q4-40", () => {
  it("FTU-0283 FTU-1712 the bonus switch is named for what it is, and a same-day job says why it helps", () => {
    const { rerender } = render(<BudgetSection {...budgetProps} sameDay />);
    expect(screen.getByText("Add an urgent bonus")).toBeInTheDocument();
    expect(screen.queryByText("Mark as urgent")).toBeNull();
    expect(screen.getByTestId("urgent-same-day-hint")).toHaveTextContent("Same-day jobs fill faster with a bonus.");
    // Never switched on for them: it is money. Once on, or on another day, no hint.
    rerender(<BudgetSection {...budgetProps} sameDay isUrgent />);
    expect(screen.queryByTestId("urgent-same-day-hint")).toBeNull();
    rerender(<BudgetSection {...budgetProps} />);
    expect(screen.queryByTestId("urgent-same-day-hint")).toBeNull();
    expect(code("src/pages/post-job/FormStep.tsx")).toContain("sameDay={!form.isRecurring && form.dateNeeded === todayYmd()}");
    expect(es["postJob.f.urgentToggle"]).toBeTruthy();
    expect(es["postJob.f.urgentSameDay"]).toBeTruthy();
    expect(enPostJob["postJob.f.urgentHelp"]).not.toMatch(/Boost|⚡|notified the moment/);
  });

  it("FTU-1128 FTU-0091 Home's bones: a quiet line at 10 s, the card only at 30 s, never blaming 'our end'", () => {
    vi.useFakeTimers();
    render(<MemoryRouter><DashboardRouteSkeleton /></MemoryRouter>);
    act(() => { vi.advanceTimersByTime(8_010); });
    expect(screen.queryByTestId("route-wait-card"), "8 s is slow, not broken").toBeNull();
    act(() => { vi.advanceTimersByTime(ROUTE_SLOW_MS - 8_000); });
    expect(screen.getByTestId("route-wait-slow")).toHaveTextContent("Still loading… slow connection?");
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
    act(() => { vi.advanceTimersByTime(ROUTE_STUCK_MS - ROUTE_SLOW_MS); });
    expect(screen.getByTestId("route-wait-card")).toHaveTextContent("Home is taking too long to load.");
    expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/our end/);
    expect(enHome["home.loadingAria"]).toBe("Loading your Home");
    for (const k of ["route.slow", "route.offlineTitle", "route.offlineBody", "route.tooLong", "home.tooLong"] as const) {
      expect(enCore[k]).toBeTruthy();
      expect(es[k]).toBeTruthy();
    }
  });

  it("FTU-1128 confirmed offline shows the offline card at once, with no Try again", () => {
    vi.useFakeTimers();
    render(<MemoryRouter><DashboardRouteSkeleton /></MemoryRouter>);
    act(() => { setConnectivity(false); });
    expect(screen.getByTestId("route-wait-card")).toHaveTextContent("You're offline.");
    expect(screen.getByTestId("route-wait-card")).toHaveTextContent("This loads as soon as you're back.");
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
  });

  it("FTU-1128 every route skeleton uses the same two stages", () => {
    const files = [
      "src/components/DashboardRouteSkeleton.tsx", "src/components/JobsSectionSkeleton.tsx",
      "src/components/MessagesRouteSkeleton.tsx", "src/components/ProfileRouteSkeleton.tsx",
      "src/components/DeclutterRouteSkeleton.tsx", "src/components/LoginRouteSkeleton.tsx",
    ];
    for (const f of files) expect(code(f), f).toMatch(/<RouteWaitNotice\b/);
    expect(code("src/components/DashboardRouteSkeleton.tsx")).not.toContain("home.stuckBody");
  });

  it("FTU-0258 FTU-1713 Boost names what it does, not 'More applicants'", () => {
    const dialog = code("src/components/JobBoostDialog.tsx");
    expect(dialog).not.toContain("More applicants");
    expect(dialog).toContain('t("jp.boostPerkSeen", { hours: BOOST_DURATION_HOURS })');
    expect(enJobPoster["jp.boostPerkSeen"]).toBe("Shown to more Helprs near you for {hours} hours");
    expect(esJobPoster["jp.boostPerkSeen"]).toBeTruthy();
  });

  it("FTU-0519 the Location line names the way to retry (pull down to refresh)", () => {
    expect(enTracker["trk.gpsBenefit"]).toMatch(/^Turn Location on, then pull down to refresh\./);
    expect(enTracker["trk.gpsBenefit"]).toMatch(/GPS proof you were here lets you start now/);
    expect(esTracker["trk.gpsBenefit"]).toBeTruthy();
    expect(code("src/components/JobTrackingView.tsx")).toContain('{t("trk.gpsBenefit")}');
  });

  it("FTU-0362 a Working ?job= link for a job never held goes to the job's page, not 'no longer in Working'", () => {
    const list = code("src/components/job-card/JobListPage.tsx");
    const at = list.indexOf('if (deepLinkJobId && !onList && tab !== "posted")');
    expect(at).toBeGreaterThan(0);
    expect(list.slice(at, at + 200)).toContain("navigate(`/jobs/${encodeURIComponent(deepLinkJobId)}`, { replace: true })");
    // The rendered landing is pinned in src/test/activityLinkedJobNotOnList.test.tsx ("Working sends a job ...").
  });

  it("FTU-0290 Add a pet asks before leaving Post a job, and only leaves on yes", async () => {
    function Where() { return <p data-testid="where">{useLocation().pathname}</p>; }
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={["/post-job"]}>
          <PetPicker selectedIds={[]} onToggle={() => {}} />
          <Routes><Route path="*" element={<Where />} /></Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    fireEvent.click(screen.getByRole("link", { name: /Add a pet/ }));
    expect(screen.getByTestId("where")).toHaveTextContent("/post-job");
    expect(await screen.findByText("Add a pet now?")).toBeInTheDocument();
    expect(screen.getByText(/your photos will need adding again/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Stay on my post" }));
    expect(screen.getByTestId("where")).toHaveTextContent("/post-job");
    fireEvent.click(screen.getByRole("link", { name: /Add a pet/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Add a pet" }));
    expect(screen.getByTestId("where")).toHaveTextContent("/profile");
    expect(es["postJob.pet.leaveTitle"]).toBeTruthy();
  });

  it("FTU-0353 the job sheet swipes the on-screen list and shows Recommended exactly when the card does", () => {
    const dialog = code("src/components/dashboard/JobDetailDialog.tsx");
    expect(dialog).not.toMatch(/_allJobs\[0\]/);
    expect(dialog).toContain("const isRecommended = recommended;");
    expect(code("src/components/dashboard/BrowseTasksFeed.tsx")).toContain("onSheetOrder?.({ jobs: combinedVisible, recommendedId: recommendedBadgeId })");
    const dash = code("src/pages/home/Dashboard.tsx");
    expect(dash).toContain("allJobs={sheetOrder.jobs} recommended={detailJob.id === sheetOrder.recommendedId}");
    expect(dash).toContain("onSheetOrder={setSheetOrder}");
  });

  it("FTU-0743 a crew member's ID refusal says what to do, and the crew card says it ahead of time", () => {
    const want = "Verify your ID with Stripe first. It takes about 2 minutes, once.";
    expect((RPC_ERROR_COPY.rpc_group_member_on_the_way as Record<string, string>).identity_required_to_start).toBe(want);
    expect((RPC_ERROR_COPY.rpc_group_member_mark_arrival as Record<string, string>).identity_required_to_start).toBe(want);
    const crew = code("src/pages/jobs/appliedJobCard/CrewMemberSection.tsx");
    expect(crew).toMatch(/\(step === "set_out" \|\| step === "waiting_for_crew"\) && needsIdentityCheck\(me\)/);
    expect(crew).toContain('<IdentityPromptCard compact reason="start" idvStatus={me?.idv_status} />');
  });

  it("FTU-0149 back from 'Notify me' sign-up, the alerts are turned on once and the param leaves the URL", async () => {
    expect(NOTIFY_SIGNUP_URL).toContain(`redirect=${encodeURIComponent("/jobs?notify=1")}`);
    expect(NOTIFY_SIGNUP_URL).toContain("reason=notify");
    const notify = vi.fn(async () => {});
    function Probe() {
      useNotifyFromSignup(notify);
      const loc = useLocation();
      return <p data-testid="where">{loc.pathname + loc.search}</p>;
    }
    // Signed out: nothing runs (never a bounce back to sign-up).
    const view = render(<MemoryRouter initialEntries={["/jobs?notify=1"]}><Probe /></MemoryRouter>);
    expect(notify).not.toHaveBeenCalled();
    view.unmount();
    auth.user = { id: "u1" };
    render(<MemoryRouter initialEntries={["/jobs?notify=1&tab=browse"]}><Probe /></MemoryRouter>);
    await vi.waitFor(() => expect(notify).toHaveBeenCalledTimes(1));
    expect(screen.getByTestId("where")).toHaveTextContent("/jobs?tab=browse");
    expect(code("src/components/dashboard/BrowseTasksFeed.tsx")).toContain("useNotifyFromSignup(notifyWhenWorkLands);");
  });
});
