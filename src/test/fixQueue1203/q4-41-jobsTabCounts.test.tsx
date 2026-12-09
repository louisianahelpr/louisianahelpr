/**
 * Fix queue 12-03, Q4-69 JOB-207 (render proof): the Jobs section's Posted and Working tabs carry the to-do counts
 * Home's list publishes (needsYouStore.jobsPosted / jobsWorking), on the phone's SectionTabs and the desktop's. This
 * renders the real JobsSection and SectionTabs with jobsPosted=2 and jobsWorking=1 and reads [data-tab-count].
 *
 * @mutate src/pages/jobs/JobsSection.tsx |   const tabs = JOBS_TABS.map((t) => ({ ...t, count: todoFor[t.value], hint: tr(JOBS_TAB_CAPTIONS[t.value]) })); |   const tabs = JOBS_TABS;
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

vi.mock("@/lib/sectionPrefsRow", () => ({
  fetchSectionPrefsRow: async () => ({ data: null, error: null }),
  saveSectionPrefsRow: async () => ({ error: null }),
}));
vi.mock("@/pages/home/Dashboard", () => ({
  default: ({ embeddedHeader }: { embeddedHeader: () => ReactNode }) => <div data-testid="feed">{embeddedHeader()}</div>,
}));
vi.mock("@/components/job-card/JobListPage", async (orig) => {
  const real = await orig<typeof import("@/components/job-card/JobListPage")>();
  return {
    ...real,
    default: ({ defaultTab, embeddedHeader }: { defaultTab: string; embeddedHeader: () => ReactNode }) => (
      <div data-testid={`list-${defaultTab}`}>{embeddedHeader()}</div>
    ),
  };
});
vi.mock("@/components/NotificationPanel", () => ({ default: () => <button type="button" aria-label="Notifications" /> }));
vi.mock("@/components/notificationPanel/NotificationBell", () => ({ default: () => <button type="button" aria-label="Notifications" /> }));
vi.mock("@/hooks/useCurrentUser", () => ({
  useCurrentUser: () => ({ user: { id: "u-1" }, profile: { avatar_url: null, full_name: "Test Person" }, isLoading: false, isAdmin: false }),
}));
vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ user: { id: "u-1" }, isReady: true }) }));
vi.mock("@/hooks/useAgeGate", () => ({
  useAgeGate: () => ({ underAge: false, explain: () => {}, gate: (_k: string, f: () => void) => f, gatedProps: () => ({}) }),
}));
vi.mock("@/lib/haptics", () => ({ hapticLight: () => {}, hapticMedium: () => {} }));
vi.mock("@/components/sections/sectionUsed", () => ({ fetchSectionUsed: () => Promise.resolve(true) })); // FTU-0167 newcomer line: no Supabase read here

vi.mock("@/components/landing/useSectionsOpen", async (orig) => ({ ...(await orig<object>()), useOpenToEveryoneAnswer: () => null }));
// Browse's newcomer line asks whether the member used Jobs yet (FTU-0167); answered here so no read reaches the network.
vi.mock("@/components/sections/sectionUsed", () => ({ fetchSectionUsed: async () => true }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => false, useFeatureStatus: () => ({ on: false, settled: true }) }));
const desktop = vi.hoisted(() => ({ on: false }));
vi.mock("@/hooks/useIsWebDesktop", () => ({ useIsWebDesktop: () => desktop.on }));

import JobsSection from "@/pages/jobs/JobsSection";
import { clearNeedsYou, publishNeedsYou, NO_TODOS } from "@/lib/needsYouStore";

const open = (url: string) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[url]}>
        <Routes>
          <Route path="/jobs" element={<JobsSection />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );

/** The tab's [data-tab-count], or null when it carries none. */
const countOn = (value: string) =>
  within(screen.getByTestId("section-tabs")).getByRole("tab", { name: new RegExp(`^${value}`, "i") }).getAttribute("data-tab-count");

afterEach(() => { cleanup(); desktop.on = false; act(() => clearNeedsYou()); });

describe("JOB-207: the Posted and Working tabs read needsYouStore's jobsPosted and jobsWorking", () => {
  for (const width of ["phone", "desktop"] as const) {
    it(`${width}: jobsPosted=2 and jobsWorking=1 read 2 on Posted and 1 on Working`, () => {
      desktop.on = width === "desktop";
      act(() => publishNeedsYou("u-1", { ...NO_TODOS, total: 3, jobs: 3, jobsPosted: 2, jobsWorking: 1 }));
      open("/jobs");
      expect(screen.getAllByTestId("section-tabs")).toHaveLength(1);
      expect(countOn("Posted")).toBe("2");
      expect(countOn("Working")).toBe("1");
    });
  }

  it("nothing to do: neither tab carries a count", () => {
    open("/jobs");
    expect(countOn("Posted")).toBeNull();
    expect(countOn("Working")).toBeNull();
  });
});
