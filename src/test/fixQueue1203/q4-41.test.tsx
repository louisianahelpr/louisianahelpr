/**
 * Fix queue 12-03, units Q4-41 (You: profile, settings, schedule, support) and Q4-69 (Jobs: the job page, the lists'
 * empty states and groups). One test per finding, named by its id.
 *
 * @mutate src/components/job-card/ActivityBucketGroups.tsx |               <PagedActivityList items={list} getKey={getKey} renderItem={renderItem} revealKey={revealKey} /> |               <>{list.map((it) => <div key={getKey(it)}>{renderItem(it)}</div>)}</>
 * @mutate src/components/job-card/ActivityEmptyState.tsx |   const ctaTo = isPosted ? "/post-job" : "/jobs"; |   const ctaTo = isPosted ? "/post-job" : "/home";
 * @mutate src/components/job-card/ActivityEmptyState.tsx |   const bankPending = isPosted && isTrulyEmpty && !hasSearch && !!bankPendingJobs?.some(jobAwaitsBankPayment); |   const bankPending = false;
 * @mutate src/components/profile/ScheduleTab.tsx |                       onClick={() => navigate("/jobs")} |                       onClick={() => navigate("/home")}
 * @mutate src/components/profile/ScheduleTab.tsx |       {loadError ? ( |       {false ? (
 * @mutate src/components/profile/ScheduleTab.tsx | className="min-w-0 order-first min-[1024px]:order-none" | className="min-w-0"
 * @mutate src/components/profile/ProfileTabFallback.tsx | className="min-w-0 space-y-3 order-first min-[1024px]:order-none" | className="min-w-0 space-y-3"
 * @mutate src/components/profile/ScheduleTab.tsx |     scrollToListAfterPick.current = !(window.matchMedia?.("(min-width: 1024px)").matches ?? false); |     scrollToListAfterPick.current = false;
 * @mutate src/components/profile/ScheduleTab.tsx | <div ref={listRef} data-testid="schedule-list" | <div data-testid="schedule-list"
 * @mutate src/components/profile/ScheduleTab.tsx | <ProfileTabBody bottomClearance="calc(var(--bottom-nav-h, 96px) + var(--section-fab-clearance, 0px))"> | <ProfileTabBody>
 * @mutate src/pages/jobs/jobPage/useHelprPageExits.tsx | label: t("jw.cancelJob"), | label: "Cancel job",
 * @mutate src/pages/jobs/jobPage/useHelprPageExits.tsx | label: askedByMe ? t("jw.askDifferentTime") : t("jw.askNewTime"), | label: askedByMe ? "Ask for a different date or time" : "Ask for a new date or time",
 * @mutate src/pages/profile/WorkRecord.tsx | <BarkPillButton onClick={() => navigate("/jobs")} className="mt-1"> | <BarkPillButton onClick={() => navigate("/home")} className="mt-1">
 * @mutate src/components/profile/ProfilePageSkeleton.tsx |           {Array.from({ length: tileCount }, (_, i) => ( |           {Array.from({ length: 8 }, (_, i) => (
 * @mutate src/components/support/SupportForm.tsx | {draft.topic === "report_someone" && user && <SupportBlockHint />} | {null}
 * @mutate src/components/profile/profileEditForm/PhotoNameSection.tsx |         <label className="relative shrink-0 cursor-pointer" data-avatar-picker=""> |         <div className="relative shrink-0" data-avatar-picker="">
 * @mutate src/pages/jobs/JobsSection.tsx |   const tabs = JOBS_TABS.map((t) => ({ ...t, count: todoFor[t.value], hint: tr(JOBS_TAB_CAPTIONS[t.value]) })); |   const tabs = JOBS_TABS;
 * @mutate src/pages/jobs/jobPage/JobPage.tsx | go: arrival.ask, disabled: arrival.confirming } | go: () => void arrival.confirm(), disabled: arrival.confirming }
 * @mutate src/pages/jobs/jobPage/usePageConfirmArrival.ts | onPrimary: () => { setAsking(false); void confirm(); } | onPrimary: () => setAsking(false)
 * @mutate src/pages/jobs/jobPage/usePosterPageFlows.tsx | import { RefundsSwitchProvider } from "@/components/refund/RefundsSwitch"; | import { Fragment as RefundsSwitchProvider } from "react";
 * @mutate src/pages/jobs/jobPage/JobPage.tsx | ? null : work, ...helprExits.actions, ...helprMore.actions, sos.action].filter( | ? null : work, ...helprMore.actions, sos.action].filter(
 * @mutate src/pages/jobs/jobPage/useHelprPageExits.tsx |   const canCancel = !job.helper_on_the_way_at && !hasJobStarted(job.date_needed, job.start_time); |   const canCancel = !hasJobStarted(job.date_needed, job.start_time);
 * @mutate src/pages/jobs/jobPage/posterPageActions.tsx |     canBoost && { key: "boost", label: boostLabel, go: flows.boost, disabled: !flows.ready }, |     false,
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { blankComments } from "@/test/helpers/blankNonCode";

const nav = vi.hoisted(() => ({ to: [] as string[] }));
vi.mock("react-router-dom", async (orig) => {
  const real = await orig<typeof import("react-router-dom")>();
  return { ...real, useNavigate: () => (to: string) => { nav.to.push(to); } };
});
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: () => ({ insert: async () => ({ data: null, error: null }) }),
    storage: { from: () => ({ upload: async () => ({ error: null }) }) },
    functions: { invoke: async () => ({ data: { success: true }, error: null }) },
  },
}));
vi.mock("@/components/help/HelpEntry", () => ({ HelpEntry: () => null }));
vi.mock("@/lib/haptics", () => ({ hapticError: vi.fn(), hapticLight: vi.fn(), hapticSuccess: vi.fn(), hapticMedium: vi.fn() }));
vi.mock("@/hooks/useAgeGate", () => ({ useAgeGate: () => ({ gate: (_: string, fn: () => void) => fn, gatedProps: () => ({}) }) }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ profile: null, user: null, isAdmin: false }) }));
vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ user: { id: "u-1" }, isReady: true }) }));
// A member with Declutter open (Jobs has no switch); Shops and Homes are unlisted until they launch.
vi.mock("@/hooks/useProfile", () => ({ useProfile: () => ({ data: { full_name: "Lucy Malveaux", email: "lucy@bayoumail.net" }, isLoading: false }) }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: (k: string) => k === "declutter" }));
vi.mock("@/components/landing/useSectionsOpen", async (orig) => ({ ...(await orig<object>()), useOpenToEveryoneAnswer: () => null }));
vi.mock("@/components/sections/AppTopBar", () => ({ AppTopBar: ({ title }: { title?: string }) => <header><h1>{title}</h1></header> }));
const sched = vi.hoisted(() => ({ pending: null as null | { requested_by: string; responder_id: string } }));
vi.mock("@/lib/scheduleChange", async (orig) => ({
  ...(await orig<object>()),
  fetchPendingScheduleChange: async () => sched.pending,
}));
vi.mock("@/hooks/usePayoutRowState", () => ({ usePayoutRowState: () => "hidden" }));

import { renderHook, waitFor, act } from "@testing-library/react";
import { useHelprPageExits } from "@/pages/jobs/jobPage/useHelprPageExits";
import type { JobPageRow } from "@/pages/jobs/jobPage/useJobPage";
import { ActivityBucketGroups } from "@/components/job-card/ActivityBucketGroups";
import { ActivityEmptyState } from "@/components/job-card/ActivityEmptyState";
import { ScheduleTab } from "@/components/profile/ScheduleTab";
import { ProfilePageSkeleton } from "@/components/profile/ProfilePageSkeleton";
import { ProfileTabBodyReserve } from "@/components/profile/ProfileTabFallback";
import { es } from "@/lib/i18n/es";
import { SupportInline } from "@/components/profile/SupportInline";
import { PhotoNameSection, avatarCaption } from "@/components/profile/profileEditForm/PhotoNameSection";
import type { Profile } from "@/components/profile/profileEditForm/types";
import { enAccount } from "@/lib/i18n/enAccount";
import { esAccount } from "@/lib/i18n/esAccount";
import { enJobWorking } from "@/lib/i18n/enJobWorking";
import { esJobWorking } from "@/lib/i18n/esJobWorking";
import { setLang, ensureLangLoaded, __resetLangForTests } from "@/lib/i18n/language";
import { enJobPoster } from "@/lib/i18n/enJobPoster";
import { enScreens } from "@/lib/i18n/enScreens";
import { enZipWords } from "@/lib/i18n/enZipWords";

const ROOT = resolve(__dirname, "../../..");
const read = (f: string) => blankComments(readFileSync(resolve(ROOT, f), "utf8"));
const AI_TELLS = /—|seamless|effortless|elevate|unlock|empower|journey/i;

describe("Q4-69: Jobs lists and the job page", () => {
  it("JOB-214: opening Done with 120 cards draws 50 and a 'Show older (50 of 120)' row", () => {
    const items = Array.from({ length: 120 }, (_, i) => ({ id: `j${i}` }));
    render(
      <ActivityBucketGroups items={items} getKey={(j) => j.id} bucketOf={() => "done"}
        renderItem={(j) => <p data-card="">{j.id}</p>}
        labels={{ needs_you: "Needs you", waiting: "Waiting", scheduled: "Scheduled", done: "Done", cancelled: "Cancelled" }} />,
    );
    expect(document.querySelectorAll("[data-card]").length).toBe(0);
    fireEvent.click(screen.getByRole("button", { name: /Done/ }));
    expect(document.querySelectorAll("[data-card]").length).toBe(50);
    const older = screen.getByRole("button", { name: /Show older/ });
    expect(older.textContent).toContain("(50 of 120)");
    fireEvent.click(older);
    expect(document.querySelectorAll("[data-card]").length).toBe(100);
  });

  it("JOB-203: Working's empty 'Browse jobs' goes to the job feed (/jobs), not Home", () => {
    const go = vi.fn();
    render(
      <MemoryRouter>
        <ActivityEmptyState tab="applied" loadError={false} postedJobsCount={0} appliedAppsCount={0} statusFilter="all"
          hasSearch={false} onRetry={() => {}} onNavigate={go} />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Browse jobs" }));
    expect(go).toHaveBeenCalledWith("/jobs");
    expect(read("src/pages/jobs/AppliedJobsTab.tsx")).not.toMatch(/navigate\("\/home"\)/);
  });

  it("JOB-219: a job waiting on a bank payment is 'almost posted', with a quiet 'Post another job'", () => {
    const go = vi.fn();
    const { unmount } = render(
      <MemoryRouter>
        <ActivityEmptyState tab="posted" loadError={false} postedJobsCount={0} appliedAppsCount={0} statusFilter="all"
          hasSearch={false} onRetry={() => {}} onNavigate={go} bankPendingJobs={[{ payment_status: "unpaid", stripe_payment_intent_id: "pi_1", status: "draft" }]} />
      </MemoryRouter>,
    );
    expect(screen.getByText("Your job is almost posted")).toBeTruthy();
    expect(document.body.textContent).not.toContain("Nothing posted yet");
    const another = screen.getByRole("button", { name: "Post another job" });
    expect(screen.queryByRole("button", { name: "Post a job" })).toBeNull();
    fireEvent.click(another);
    expect(go).toHaveBeenCalledWith("/post-job");
    unmount();
    // The page hands it the Posted tab's jobs (it picks the bank-pending ones), and the pending card uses the type scale.
    expect(read("src/components/job-card/JobListPage.tsx")).toMatch(/bankPendingJobs=\{tab === "posted" \? postedJobs : undefined\}/);
    expect(read("src/pages/posts/postedJobs/PendingBankPayments.tsx")).not.toMatch(/\btext-sm\b/);
    for (const k of ["jw.bankPendingTitle", "jw.bankPendingBody", "jw.bankPendingPostAnother"] as const) {
      expect(esJobWorking[k]).toBeTruthy();
      expect(enJobWorking[k]).not.toMatch(AI_TELLS);
    }
  });

  it("JOB-207: the Posted and Working tabs carry their to-do counts on both SectionTabs", () => {
    const src = read("src/pages/jobs/JobsSection.tsx");
    expect(src).toMatch(/const tabs = JOBS_TABS\.map\(\(t\) => \(\{ \.\.\.t, count: todoFor\[t\.value\](, hint: tr\(JOBS_TAB_CAPTIONS\[t\.value\]\))? \}\)\);/);
    expect((src.match(/<SectionTabs [^>]*tabs=\{tabs\}/g) ?? []).length).toBe(2);
    expect(src).not.toMatch(/tabs=\{JOBS_TABS\}/);
  });

  it("JOB-270: the job page's 'Confirm they've arrived' asks 'Did they arrive?' before it writes", () => {
    const src = read("src/pages/jobs/jobPage/JobPage.tsx");
    expect(src).toMatch(/label: arrival\.confirming \? t\("jp\.confirming"\) : t\("jp\.confirmArrived"\), go: arrival\.ask,/);
    expect(src).toContain("{posterActions.dialogs}{arrival.askDialog}");
    const hook = read("src/pages/jobs/jobPage/usePageConfirmArrival.ts");
    expect(hook).toMatch(/createElement\(ArriveConfirm, \{ open: asking, first, onClose: \(\) => setAsking\(false\), onPrimary: \(\) => \{ setAsking\(false\); void confirm\(\); \} \}\)/);
    expect(enJobPoster["jp.arriveBody"]).toBe("Only confirm if you know they're there, in person or on a call. This lets them start working.");
  });

  it("JOB-475: the poster's More options panel sits inside the refunds switch's provider", () => {
    const flows = read("src/pages/jobs/jobPage/usePosterPageFlows.tsx");
    expect(flows).toMatch(/const panel = \(\s*<Suspense fallback=\{null\}>\s*<RefundsSwitchProvider>\s*<JobStepMenuContext\.Provider value=\{menu\}>/);
    expect(flows).toMatch(/<\/JobStepMenuContext\.Provider>\s*<\/RefundsSwitchProvider>\s*<\/Suspense>/);
  });

  it("JOB-209: an open job's page offers Boost under OpenStep's rule, through the card's own boost dialog", () => {
    const actions = read("src/pages/jobs/jobPage/posterPageActions.tsx");
    expect(actions).toMatch(/canBoost && \{ key: "boost", label: boostLabel, go: flows\.boost, disabled: !flows\.ready \}/);
    expect(actions).toMatch(/const canBoost = !draft && status === "open" && flows\.canBoost && total === 0 && pending === 0;/);
    const flows = read("src/pages/jobs/jobPage/usePosterPageFlows.tsx");
    expect(flows).toMatch(/boost: \(\) => setBoostJobId\(job\.id\)/);
    expect(flows).toMatch(/canBoost: job\.status === "open" && !\(job\.boost_expires_at && new Date\(job\.boost_expires_at\) > new Date\(\)\)/);
    expect(flows).toMatch(/!boostPurchasePausedHere\(\)/);
  });

  describe("JOB-210: the hired Helpr's page has Ask for a new date or time and Cancel job", () => {
    const booked = {
      id: "job-1", title: "Mow the yard", status: "accepted", helper_id: "u-1", customer_id: "p-1", is_group_job: false,
      helper_confirmed_at: "2099-01-01T00:00:00Z", date_needed: "2099-06-01", start_time: "09:00:00",
    } as unknown as JobPageRow;
    const wrap = ({ children }: { children: React.ReactNode }) => (
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{children}</QueryClientProvider>
    );
    const keys = (job: JobPageRow | undefined, hired = true) => {
      const r = renderHook(() => useHelprPageExits({ job, userId: "u-1", hired, onCancelled: () => {} }), { wrapper: wrap });
      return r;
    };

    it("JOB-210: a booked job, before the start, offers both, in the More options menu", async () => {
      sched.pending = null;
      const { result } = keys(booked);
      await waitFor(() => expect(result.current.actions.map((a) => a.key)).toEqual(["reschedule", "helpr-cancel"]));
      expect(result.current.actions.map((a) => a.label)).toEqual(["Ask for a new date or time", "Cancel job"]);
      expect(result.current.actions.every((a) => a.inMenu)).toBe(true);
      expect(result.current.actions[1].danger).toBe(true);
    });

    it("JOB-210: once the Helpr is on the way there is no Cancel job; nothing for an unconfirmed offer, a crew, or a non-hired viewer", async () => {
      sched.pending = null;
      const { result } = keys({ ...booked, helper_on_the_way_at: "2099-05-31T08:00:00Z" });
      await waitFor(() => expect(result.current.actions.map((a) => a.key)).toEqual(["reschedule"]));
      expect(keys({ ...booked, helper_confirmed_at: null }).result.current.actions).toEqual([]);
      expect(keys({ ...booked, is_group_job: true }).result.current.actions).toEqual([]);
      expect(keys(booked, false).result.current.actions).toEqual([]);
      expect(keys({ ...booked, helper_id: "someone-else" }).result.current.actions).toEqual([]);
    });

    it("JOB-210: an ask waiting on this Helpr hides the ask; their own ask reads 'a different date or time'", async () => {
      sched.pending = { requested_by: "p-1", responder_id: "u-1" };
      const a = keys(booked);
      await waitFor(() => expect(a.result.current.actions.map((x) => x.key)).toEqual(["helpr-cancel"]));
      sched.pending = { requested_by: "u-1", responder_id: "p-1" };
      const b = keys(booked);
      await waitFor(() => expect(b.result.current.actions[0].label).toBe("Ask for a different date or time"));
    });

    it("JOB-210: Cancel job opens the Working card's own 'Cancel this job?' confirm", async () => {
      sched.pending = null;
      const { result } = keys(booked);
      await waitFor(() => expect(result.current.actions.length).toBe(2));
      act(() => result.current.actions[1].go());
      render(<>{result.current.dialogs}</>, { wrapper: wrap });
      expect(await screen.findByText("Cancel this job?")).toBeTruthy();
      expect(screen.getByRole("button", { name: "Keep job" })).toBeTruthy();
    });

    it("JOB-210: a Spanish-speaking Helpr gets the labels in Spanish (both keys in en and es)", async () => {
      expect(enJobWorking["jw.askNewTime"]).toBe("Ask for a new date or time");
      expect(enJobWorking["jw.askDifferentTime"]).toBe("Ask for a different date or time");
      expect(esJobWorking["jw.askNewTime"]).toBe("Pedir otra fecha u hora");
      expect(esJobWorking["jw.askDifferentTime"]).toBe("Pedir una fecha u hora distinta");
      try {
        await act(async () => { setLang("es"); await ensureLangLoaded(); });
        sched.pending = null;
        const a = keys(booked);
        await waitFor(() => expect(a.result.current.actions.map((x) => x.label)).toEqual(["Pedir otra fecha u hora", esJobWorking["jw.cancelJob"]]));
        sched.pending = { requested_by: "u-1", responder_id: "p-1" };
        const b = keys(booked);
        await waitFor(() => expect(b.result.current.actions[0].label).toBe("Pedir una fecha u hora distinta"));
      } finally {
        __resetLangForTests();
      }
    });

    it("JOB-210: JobPage puts them on the hired Helpr's row, before SOS, and mounts their dialogs", () => {
      const src = read("src/pages/jobs/jobPage/JobPage.tsx");
      expect(src).toContain("? null : work, ...helprExits.actions, ...helprMore.actions, sos.action].filter(");
      expect(src).toContain("{hiredFace && helprExits.dialogs}");
      // One cancel flow for the card and the page.
      expect(read("src/pages/jobs/appliedJobCard/ConfirmedSection.tsx")).toContain("<HelperCancelBookingDialog");
      expect(read("src/pages/jobs/appliedJobCard/ConfirmedSection.tsx")).not.toContain("helper_cancel_booking");
    });
  });
});

function renderSchedule(props: Partial<React.ComponentProps<typeof ScheduleTab>> = {}) {
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>
        <ScheduleTab postedJobs={[]} assignedJobs={[]} loading={false} userId="" onBack={() => {}} {...props} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("Q4-41: You, profile, settings", () => {
  it("FTU-0648 / FTU-0649 / FTU-1395: Schedule's and Work record's empty 'Browse jobs' open the Jobs feed", () => {
    nav.to = [];
    renderSchedule();
    fireEvent.click(screen.getByRole("button", { name: "Browse jobs" }));
    expect(nav.to).toEqual(["/jobs"]);
    expect(screen.queryByText(/Browse open Jobs/)).toBeNull();
    const record = read("src/pages/profile/WorkRecord.tsx");
    expect(record).toMatch(/<BarkPillButton onClick=\{\(\) => navigate\("\/jobs"\)\} className="mt-1">\s*\{wordInLang\("[^"]+", "Browse jobs"\)\}/);
    expect(record).not.toMatch(/navigate\("\/home"\)/);
  });

  it("FTU-1394: a failed schedule read says so, with a retry, never \"Calendar's clear\"", () => {
    const retry = vi.fn();
    renderSchedule({ loadError: true, onRetry: retry });
    expect(screen.queryByText("Calendar's clear.")).toBeNull();
    expect(screen.getByRole("alert").textContent).toContain("Couldn't load your schedule.");
    fireEvent.click(screen.getByRole("button", { name: /Try again/ }));
    expect(retry).toHaveBeenCalledTimes(1);
    expect(read("src/pages/profile/ProfileTabPanels.tsx")).toMatch(/loadError=\{scheduleQuery\.isError\}/);
  });

  it("V-397: on a phone the Upcoming jobs list comes before the month grid; at 1024px it is the right column again", () => {
    renderSchedule();
    const list = screen.getByTestId("schedule-list");
    expect(list.className.split(" ")).toEqual(expect.arrayContaining(["order-first", "min-[1024px]:order-none"]));
    expect(within(list).getByRole("button", { name: /Post a job/ })).toBeTruthy();
  });

  it("V-397: the Schedule loading frame stacks the same way: list bone first on a phone, calendar first at 1024px", () => {
    const { container } = render(<ProfileTabBodyReserve tab="schedule" />);
    const reserve = container.querySelector<HTMLElement>("[data-schedule-reserve]")!;
    const [calendarBone, listBone] = Array.from(reserve.children) as HTMLElement[];
    expect(reserve.children).toHaveLength(2);
    expect(calendarBone.getAttribute("data-testid")).toBe("profile-tab-fallback");
    expect(listBone.hasAttribute("data-schedule-reserve-list")).toBe(true);
    // The real list's own order classes (schedule-list), so the loaded tab never swaps the two.
    renderSchedule();
    const real = screen.getByTestId("schedule-list").className.split(" ");
    for (const c of ["order-first", "min-[1024px]:order-none"]) {
      expect(listBone.className.split(" ")).toContain(c);
      expect(real).toContain(c);
    }
    expect(calendarBone.className).not.toMatch(/\border-/);
  });

  describe("V-397 review: picking a day on a phone brings that day's list into view", () => {
    const realMatchMedia = window.matchMedia;
    const realScroll = Element.prototype.scrollIntoView;
    afterEach(() => {
      window.matchMedia = realMatchMedia;
      Element.prototype.scrollIntoView = realScroll;
    });
    const at = (width: number) => {
      window.matchMedia = ((query: string) => {
        const min = /min-width:\s*(\d+)px/.exec(query);
        return { ...realMatchMedia(query), matches: min ? width >= Number(min[1]) : false };
      }) as typeof window.matchMedia;
    };
    const spyScroll = () => {
      const calls: { el: Element; opts: unknown }[] = [];
      Element.prototype.scrollIntoView = function (this: Element, opts?: unknown) { calls.push({ el: this, opts }); };
      return calls;
    };
    const dayButton = () => {
      const d = new Date();
      return screen.getAllByRole("button").find((b) => b.getAttribute("aria-pressed") !== null && b.textContent === String(d.getDate()))!;
    };

    it("V-397: at 375 a day tap scrolls the list (now that day's heading) to the top of the screen", () => {
      at(375);
      const calls = spyScroll();
      renderSchedule();
      fireEvent.click(dayButton());
      const list = screen.getByTestId("schedule-list");
      const heading = within(list).getByRole("heading", { level: 3 });
      expect(heading.textContent).toBe(new Date().toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" }));
      expect(calls).toHaveLength(1);
      expect(calls[0].el).toBe(list);
      expect(list.firstElementChild!.contains(heading)).toBe(true);
      expect(calls[0].opts).toEqual({ block: "start", behavior: "smooth" });
    });

    it("V-397: at 1440 the list is the column beside the grid, so nothing scrolls", () => {
      at(1440);
      const calls = spyScroll();
      renderSchedule();
      fireEvent.click(dayButton());
      expect(within(screen.getByTestId("schedule-list")).getByRole("heading", { level: 3 })).toBeTruthy();
      expect(calls).toHaveLength(0);
    });

    it("V-397: the tab reserves the floating bar's height (plus a floating pill) under its last card", () => {
      const { container } = renderSchedule();
      const body = container.firstElementChild as HTMLElement;
      expect(body.style.paddingBottom).toBe("calc(var(--bottom-nav-h, 96px) + var(--section-fab-clearance, 0px))");
    });
  });

  it("FTU-0601: the You skeleton draws the tiles Your activity will (Jobs + Declutter = 4), the page-link card and the gift guides row", () => {
    const { container } = render(<MemoryRouter><ProfilePageSkeleton /></MemoryRouter>);
    expect(container.querySelectorAll(".h-\\[62px\\]").length).toBe(4);
    expect(container.querySelector("[data-skeleton-your-page]")).not.toBeNull();
    expect(container.querySelector("[data-skeleton-gift-guides]")).not.toBeNull();
    // YourActivity reads the same rule (no second copy to drift).
    expect(read("src/components/profile/profileLanding/YourActivity.tsx")).toMatch(/const \{ open, closed \} = useOpenActivitySections\(\);/);
  });

  it("FTU-1415: after sending, the tab keeps its header and back, says where the reply comes, and offers Back to You", async () => {
    const back = vi.fn();
    render(<MemoryRouter initialEntries={["/profile?tab=support"]}><SupportInline onBack={back} /></MemoryRouter>);
    fireEvent.change(screen.getByLabelText(/message/i), { target: { value: "My payout is late" } });
    fireEvent.submit(document.querySelector("form")!);
    expect(await screen.findByText("Message sent")).toBeTruthy();
    expect(screen.getByText(/answer in Messages \(Louisiana Helpr Team\) and by email/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Back to You" }));
    expect(back).toHaveBeenCalledTimes(1);
    // ProfileTabHeader's own back button sits above the card.
    expect(screen.getAllByRole("button").length).toBeGreaterThan(2);
    expect(enAccount["acct.help.backToYou"]).not.toMatch(AI_TELLS);
    expect(esAccount["acct.help.backToYou"]).toBeTruthy();
  });

  it("FTU-1416: 'Report someone' says call 911 first and links to blocking", () => {
    render(<MemoryRouter initialEntries={["/profile?tab=support&topic=report_someone"]}><SupportInline onBack={() => {}} /></MemoryRouter>);
    const note = document.querySelector("[data-support-safety]") as HTMLElement;
    expect(note).not.toBeNull();
    expect(document.querySelector("form")!.textContent).toContain("Call 911 first");
    expect(within(note).getByRole("link").getAttribute("href")).toBe("/profile?tab=blocked");
    expect(es["safety.call911First"]).toContain("911");
  });

  it("FTU-1416: no safety note on other topics", () => {
    render(<MemoryRouter initialEntries={["/profile?tab=support"]}><SupportInline onBack={() => {}} /></MemoryRouter>);
    expect(document.querySelector("[data-support-safety]")).toBeNull();
  });

  it("FTU-0596: the photo itself opens the picker (one label holds the avatar and the file input)", () => {
    const { container } = render(
      <PhotoNameSection profile={{ user_id: "u-1", avatar_url: null } as unknown as Profile} firstName="Lexi" lastName="Lombas"
        initials="LL" avatarUploading={false} onAvatarUpload={vi.fn()} />,
    );
    const picker = container.querySelector("[data-avatar-picker]") as HTMLElement;
    expect(picker.tagName).toBe("LABEL");
    expect(picker.querySelector('input[type="file"]')).not.toBeNull();
    expect(picker.textContent).toContain("LL"); // the avatar (initials fallback) is inside the label
    expect(container.querySelectorAll("label label").length).toBe(0);
  });

  it("FTU-0597: copy in this area talks to every member, not only Helprs", () => {
    expect(avatarCaption("no-photo")).toBe("Add a photo so neighbors know who they're dealing with.");
    expect(enScreens["deleteAccount.keptReviewsWritten"]).not.toMatch(/Helpr/);
    expect(enZipWords["zip.unknown"]).not.toMatch(/work won't reach you/);
    expect(read("src/components/profile/profileEditForm/RecentWorkSection.tsx")).toMatch(/data-recent-work-hint="">\{t\("profile\.recentWork\.onlyIfWork"\)\}/);
    for (const s of [enScreens["deleteAccount.keptReviewsWritten"], enZipWords["zip.unknown"], enAccount["profile.photo.addCaption"]]) expect(s).not.toMatch(AI_TELLS);
    expect(esAccount["profile.recentWork.onlyIfWork"]).toBeTruthy();
  });
});
