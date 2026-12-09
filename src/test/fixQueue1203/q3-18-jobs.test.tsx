/**
 * Fix queue 12-03, packet Q3-18 review, FTU-0174 (Jobs half): "Working" is jobs you applied to (/jobs?tab=working).
 * The My Jobs sheet's rows carry a caption and the Jobs tabs a hover title, the same plumbing Declutter uses
 * (sectionMine caption, SectionTabs hint). The tab row keeps its one word (owner 10-19). Renders the real JobsSection.
 *
 * @mutate src/pages/jobs/JobsSection.tsx | , caption: tr(JOBS_TAB_CAPTIONS[t.value]) })), |  })),
 * @mutate src/pages/jobs/JobsSection.tsx | , hint: tr(JOBS_TAB_CAPTIONS[t.value]) })); |  }));
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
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
vi.mock("@/components/landing/useSectionsOpen", async (orig) => ({ ...(await orig<object>()), useOpenToEveryoneAnswer: () => null }));
vi.mock("@/components/sections/sectionUsed", () => ({ fetchSectionUsed: async () => true }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => false, useFeatureStatus: () => ({ on: false, settled: true }) }));
const desktop = vi.hoisted(() => ({ on: false }));
vi.mock("@/hooks/useIsWebDesktop", () => ({ useIsWebDesktop: () => desktop.on }));

import JobsSection, { JOBS_TAB_CAPTIONS } from "@/pages/jobs/JobsSection";
import { en } from "@/lib/i18n/en";
import { es } from "@/lib/i18n/es";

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

const tab = (name: string) => within(screen.getByTestId("section-tabs")).getByRole("tab", { name: new RegExp(`^${name}`) });

afterEach(() => { cleanup(); desktop.on = false; });

describe("Q3-18 FTU-0174: Jobs says what Posted and Working hold", () => {
  it("the words, in English and Spanish, plain", () => {
    expect(JOBS_TAB_CAPTIONS).toEqual({ posted: "jobs.cap.posted", working: "jobs.cap.working" });
    expect(en["jobs.cap.posted"]).toBe("Jobs you posted");
    expect(en["jobs.cap.working"]).toBe("Jobs you applied to or are doing");
    expect(es["jobs.cap.posted"]).toBe("Trabajos que publicó");
    expect(es["jobs.cap.working"]).toBe("Trabajos a los que aplicó o que está haciendo");
    // The tab row keeps its one word (owner 10-19).
    expect(en["jobs.tabWorking"]).toBe("Working");
  });

  for (const width of ["phone", "desktop"] as const) {
    it(`${width}: the Posted and Working tabs carry the caption as their hover title, and keep one word`, () => {
      desktop.on = width === "desktop";
      open("/jobs?tab=working");
      expect(tab("Posted")).toHaveAttribute("title", "Jobs you posted");
      expect(tab("Working")).toHaveAttribute("title", "Jobs you applied to or are doing");
      expect(tab("Working").textContent).toMatch(/^Working/);
    });
  }

  it("phone: the My Jobs sheet's Posted and Working rows each have their caption", async () => {
    open("/jobs");
    fireEvent.click(screen.getByRole("button", { name: /My Jobs/ }));
    const working = (await screen.findByText("Jobs you applied to or are doing")).closest("[data-mine-item]") as HTMLElement;
    expect(working).toHaveAttribute("data-mine-item", "working");
    expect(within(working).getByText("Working")).toBeTruthy();
    const posted = document.querySelector('[data-mine-item="posted"]') as HTMLElement;
    expect(within(posted).getByText("Jobs you posted")).toHaveAttribute("data-mine-caption", "posted");
  });
});
