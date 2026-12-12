/**
 * Fix queue 1203, Q4-51 FTU-0169 (with FTU-0104's sentence): Customize says "Hidden sections leave Home, the bottom
 * bar and Create". The phone dock now follows the member's sections: hidden ones leave it, and it keeps their order.
 *
 * @mutate src/components/MobileNav.tsx |   const dock = [dockAll[0], ...shownSections.flatMap((sec) => dockAll.filter((item) => item !== dockAll[0] && item.path === sec.path))]; |   const dock = dockAll;
 */
import { afterEach, describe, expect, it, vi } from "vitest";
vi.mock("@/lib/declutter/orderTalk", async (orig) => ({ ...(await orig<object>()), fetchMyOrderTalks: async () => [] })); // the Messages badge's order-chat count (DEC-464)
vi.mock("@/lib/sectionPrefsRow", () => ({
  fetchSectionPrefsRow: async () => ({ data: null, error: null }),
  saveSectionPrefsRow: async () => ({ error: null }),
}));
import { cleanup, render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

vi.mock("@/components/landing/useSectionsOpen", async (orig) => ({ ...(await orig<object>()), useOpenToEveryoneAnswer: () => null }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => false, useFeatureStatus: () => ({ on: false, settled: true }) }));
vi.mock("@/hooks/useCurrentUser", () => ({
  useCurrentUser: () => ({ user: { id: "u-q451", email_confirmed_at: "2026-01-01T00:00:00Z" }, profile: { avatar_url: null, full_name: "Test Person" }, isLoading: false, isAdmin: false }),
}));
vi.mock("@/components/mobileNav/useNavUnreadCount", () => ({ useNavUnreadCount: () => ({ unreadCount: 0, markAllRead: () => {} }) }));
vi.mock("@/lib/needsYouStore", () => ({ useNeedsYouCounts: () => ({ total: 0, jobs: 0, shops: 0 }) }));
vi.mock("@/hooks/useRecentPostedJobs", () => ({ prefetchRecentPostedJobs: () => {} }));
vi.mock("@/lib/routePrefetch", () => ({ prefetchRoute: () => {}, prefetchRoutesWhenIdle: () => () => {} }));
vi.mock("@/components/mobileNav/useDockSheets", () => ({ useDockSheetsLoader: () => null }));
vi.mock("@/lib/haptics", () => ({ hapticLight: () => {}, hapticMedium: () => {} }));
vi.mock("@/components/mobileNav/useDockMotion", async (orig) => ({ ...(await orig<object>()), useDockMotionLoader: () => null }));
vi.mock("@/components/mobileNav/useRecentConversationsPreview", () => ({ useRecentConversationsPreview: () => ({ data: [] }) }));
vi.mock("@/hooks/useStoredSessionHint", () => ({ useStoredSessionHint: () => true }));
vi.mock("@/lib/shops/api", () => ({ fetchMyShopId: async () => null }));

import MobileNav from "@/components/MobileNav";

const KEY = "helpr_section_prefs:u-q451";
const mount = () => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}><MemoryRouter initialEntries={["/home"]}><MobileNav /></MemoryRouter></QueryClientProvider>);
};
const tabs = () => [...document.querySelectorAll("[data-dock-tab]")].map((el) => el.getAttribute("data-dock-tab"));

afterEach(() => { cleanup(); localStorage.removeItem(KEY); });

describe("FTU-0169: the phone dock follows Customize", () => {
  it("FTU-0169: with no saved choice the dock is Home, Jobs, Declutter", () => {
    mount();
    expect(tabs()).toEqual(["/home", "/jobs", "/declutter"]);
  });
  it("FTU-0169: a hidden Declutter leaves the dock", () => {
    localStorage.setItem(KEY, JSON.stringify({ order: ["jobs", "declutter"], hidden: ["declutter"] }));
    mount();
    expect(tabs()).toEqual(["/home", "/jobs"]);
  });
  it("FTU-0169: Declutter moved above Jobs comes first in the dock too", () => {
    localStorage.setItem(KEY, JSON.stringify({ order: ["declutter", "jobs"], hidden: [] }));
    mount();
    expect(tabs()).toEqual(["/home", "/declutter", "/jobs"]);
  });
});
