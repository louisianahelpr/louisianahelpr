/**
 * Fix queue 1203, Q5-122 V-037: the signed-in desktop rail. Explore is a small grey heading over the sections (no icon,
 * no pill), and every rail page has exactly one current row: Find a Helpr lights Jobs, and a section page with no row of
 * its own (Homes, or Shops when it is not listed) lights Explore.
 *
 * @mutate src/components/DesktopSidebarNav.tsx |   const isActive = (path: string) => path === currentPath; |   const isActive = (path: string) => path === exploreItem.path ? location.pathname === path : rowFor(path);
 * @mutate src/components/DesktopSidebarNav.tsx |           if (path === exploreItem.path) { |           if (false) {
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

vi.mock("@/lib/sectionPrefsRow", () => ({
  fetchSectionPrefsRow: async () => ({ data: null, error: null }),
  saveSectionPrefsRow: async () => ({ error: null }),
}));
vi.mock("@/hooks/useIsWebDesktop", () => ({ useIsWebDesktop: () => true }));
const everyone = vi.hoisted(() => ({ open: new Set(["declutter", "shops", "rentals"]) as ReadonlySet<string> | null }));
vi.mock("@/components/landing/useSectionsOpen", async (orig) => ({ ...(await orig<object>()), useOpenToEveryoneAnswer: () => everyone.open }));
vi.mock("@/lib/declutter/orderTalk", async (orig) => ({ ...(await orig<object>()), fetchMyOrderTalks: async () => [] })); // the Messages badge's order-chat count (DEC-464)
vi.mock("@/lib/shops/talkUnread", () => ({ SHOP_TALKS_SUMMARY_KEY: ["shops", "my-talks", "summary"], SHOP_TALKS_UNREAD_EVENT: "lh-shop-talks-unread", fetchShopTalkSummary: async () => ({ total: 0, unread: 0 }) }));
// Homes (rentals) is off for this member, so it has no row; Declutter and Shops are on.
vi.mock("@/hooks/useFeature", () => ({ useFeature: (k: string) => k !== "rentals" }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "u1" }, isAdmin: false }) }));
vi.mock("@/lib/needsYouStore", () => ({ useNeedsYouCounts: () => ({ total: 0, jobs: 0, shops: 0, declutter: 0 }) }));
vi.mock("@/components/mobileNav/useNavUnreadCount", () => ({ useNavUnreadCount: () => ({ unreadCount: 0 }) }));
vi.mock("@/components/mobileNav/navUnreadStore", async (orig) => ({ ...(await orig<object>()), useSharedUnreadCount: () => 0 }));
vi.mock("@/components/admin/adminBadgeStore", () => ({ useAdminBadges: () => ({}) }));
vi.mock("@/lib/routePrefetch", () => ({ prefetchRoute: () => {} }));
vi.mock("@/components/mobileNav/useDockSheets", () => ({ useDockSheetsLoader: () => null }));

import DesktopSidebarNav from "@/components/DesktopSidebarNav";

const mount = (at: string) => render(<MemoryRouter initialEntries={[at]}><DesktopSidebarNav /></MemoryRouter>);
const current = () => [...document.querySelectorAll('[data-sidebar-item][aria-current="page"]')].map((r) => r.getAttribute("data-sidebar-item"));
afterEach(() => { cleanup(); everyone.open = new Set(["declutter", "shops", "rentals"]); });

describe("V-037: the rail always shows where you are, once", () => {
  it.each([
    ["/helprs", "/jobs"],
    ["/shops", "/shops"],
    ["/rentals", "/explore"],
    ["/explore", "/explore"],
    ["/declutter/settings", "/declutter"],
    ["/home", "/home"],
  ])("on %s exactly one row is current: %s", (at, row) => {
    mount(at);
    expect(current()).toEqual([row]);
  });

  it("Shops not listed for this member: /shops lights Explore, not nothing", () => {
    everyone.open = new Set(["declutter"]);
    mount("/shops");
    expect(document.querySelector('[data-sidebar-item="/shops"]')).toBeNull();
    expect(current()).toEqual(["/explore"]);
  });

  it("Explore is a small grey heading: no icon, no pill, grey until it is the page you are on", () => {
    mount("/home");
    const explore = document.querySelector('[data-sidebar-item="/explore"]') as HTMLElement;
    expect(explore.hasAttribute("data-sidebar-heading")).toBe(true);
    expect(explore.querySelector("svg")).toBeNull();
    expect(explore.className).not.toMatch(/rounded-full/);
    expect(explore.className.split(/\s+/)).toContain("text-ds-12");
    expect(explore.getAttribute("style")).toContain("hsl(var(--muted-foreground))");
    expect(explore.getAttribute("href")).toBe("/explore");
    // The rows still wear their icons.
    expect(document.querySelector('[data-sidebar-item="/jobs"] svg')).not.toBeNull();
  });
});
