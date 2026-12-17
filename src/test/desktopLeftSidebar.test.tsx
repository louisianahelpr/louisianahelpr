/**
 * The desktop website's navigation is a LEFT sidebar, always open (owner
 * 2026-10-19; board 11; HELPR-DESIGN-SPEC v2 §4.4). It replaced the RIGHT rail
 * and its hamburger. Top to bottom: the H logo (never the "Helpr" wordmark,
 * owner 2026-10-20 08:30Z), an olive "Create" pill that opens the create sheet,
 * Home, Explore with the member's sections nested under it, Inbox (Messages until 11-15), You.
 * Count badges are --alert. The shared insets move the page RIGHT of it:
 * `.app-shell-frame { left }`, `#root { padding-left }`, `[data-rail-inset] { left }`.
 *
 * @mutate src/components/DesktopSidebarNav.tsx | className={`fixed left-0 top-0 bottom-0 z-40 | className={`fixed right-0 top-0 bottom-0 z-40
 * @mutate src/components/DesktopSidebarNav.tsx | <HelprMark to="/home" size="md" emblemOnly lockup /> | <HelprMark to="/home" size="md" />
 * @mutate src/components/HelprMark.tsx | const name = label ?? (emblemOnly && lockup ? "Louisiana Helpr home" : "Helpr home"); | const name = label ?? "Helpr home";
 * @mutate src/components/DesktopSidebarNav.tsx |           onClick={() => setCreateOpen(true)} |           onClick={() => navigate("/post-job")}
 * @mutate src/components/DesktopSidebarNav.tsx |     leftItems[0],\n    exploreItem, |     leftItems[0],
 * @mutate src/components/DesktopSidebarNav.tsx |                       // Count badges are --alert, never rust (spec v2 §1.1).\n                      background: "hsl(var(--alert))", |                       // Count badges are --alert, never rust (spec v2 §1.1).\n                      background: "hsl(var(--burnt-sienna))",
 * @mutate src/components/DesktopSidebarNav.tsx |                 {count > 0 && (\n                  <span\n                    data-sidebar-badge | {false && (\n                  <span\n                    data-sidebar-badge
 * @mutate src/components/sidePanelOpen.tsx |   return true;\n}; |   return safeStorage.getItem(STORAGE_KEY) !== "0";\n};
 * @mutate src/components/DesktopTopNav.tsx |       data-rail-inset="" |       data-rail-off=""
 * @mutate src/components/DesktopTopNav.tsx |                 aria-label={avatarButtonLabel(wordInLang("nav.you", "You"), profile?.full_name)}\n                data-testid="desktop-top-profile" |                 aria-label="Settings"\n                data-testid="desktop-top-profile"
 * @mutate src/index.css |     padding-left: var(--desktop-sidebar-w); |     padding-right: var(--desktop-sidebar-w);
 * @mutate src/components/DesktopSidebarNav.tsx | to: inboxPath(lastInboxTab()), icon: Inbox, label: "Inbox", | icon: Inbox, label: "Inbox",
 * @mutate src/components/DesktopSidebarNav.tsx |     if (key === "messages") return inbox.total; |     if (key === "messages") return inbox.messages;
 * @mutate src/lib/i18n/navLabels.ts |   if (path === "/messages" && label === "Inbox") return "inbox.title";\n | \n
 * @mutate src/components/DesktopSidebarNav.tsx | icon: Inbox, label: "Inbox", badgeKey: "messages" | icon: messages.icon, label: messages.label, badgeKey: "messages"
 */
import { render, screen, fireEvent, cleanup, act } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
// The account's Customize row (useSectionPrefs, Q2199) is data, not what this spec measures: answered locally
// (no row yet, saves accepted); the device copy and the hook's own rules stay real.
vi.mock("@/lib/declutter/orderTalk", async (orig) => ({ ...(await orig<object>()), fetchMyOrderTalks: async () => [] })); // the Messages badge's order-chat count (DEC-464)
vi.mock("@/lib/sectionPrefsRow", () => ({
  fetchSectionPrefsRow: async () => ({ data: null, error: null }),
  saveSectionPrefsRow: async () => ({ error: null }),
}));
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { blankComments } from "./helpers/blankNonCode";

const state = vi.hoisted(() => ({ jobs: 2, unread: 12, shared: 0, sheetOpened: 0 }));
vi.mock("@/hooks/useIsWebDesktop", () => ({ useIsWebDesktop: () => true }));
// The "Preview" mark's read (useSectionTabs) stubbed as not loaded: no section is marked here (src/test/previewMark.test.tsx owns it).
// Launched by default; owner 2026-11-17: a section not yet open to everyone is not in the rail, for a tester too.
const everyone = vi.hoisted(() => ({ open: new Set(["declutter", "shops", "rentals"]) as ReadonlySet<string> | null }));
vi.mock("@/components/landing/useSectionsOpen", async (orig) => ({ ...(await orig<object>()), useOpenToEveryoneAnswer: () => everyone.open }));
// S2-016: the navs read the member's unread shop chats for the badge; none here.
vi.mock("@/lib/shops/talkUnread", () => ({ SHOP_TALKS_SUMMARY_KEY: ["shops", "my-talks", "summary"], SHOP_TALKS_UNREAD_EVENT: "lh-shop-talks-unread", fetchShopTalkSummary: async () => ({ total: 0, unread: 0 }) }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: (k: string) => k !== "rentals" }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "u1" }, isAdmin: false }) }));
vi.mock("@/hooks/useAgeGate", () => ({ useAgeGate: () => ({ underAge: false, gate: (_k: string, fn: () => void) => fn, gatedProps: () => ({}) }) }));
vi.mock("@/lib/needsYouStore", () => ({ useNeedsYouCounts: () => ({ total: state.jobs, jobs: state.jobs, shops: 0 }) }));
vi.mock("@/components/mobileNav/useNavUnreadCount", () => ({ useNavUnreadCount: () => ({ unreadCount: state.unread }) }));
// The rail's Inbox row reads the shared stores (owner 11-15): this messages count, no notifications.
vi.mock("@/components/mobileNav/navUnreadStore", async (orig) => ({ ...(await orig<object>()), useSharedUnreadCount: () => state.shared }));
vi.mock("@/components/admin/adminBadgeStore", () => ({ useAdminBadges: () => ({}) }));
vi.mock("@/lib/routePrefetch", () => ({ prefetchRoute: () => {} }));
vi.mock("@/components/mobileNav/useDockSheets", async () => { const m = await import("@/components/mobileNav/dockSheets"); return { useDockSheetsLoader: () => m }; }); // sheets at once: their lazy load is dockSheetsLoadOnTap.test.tsx
vi.mock("@/components/NotificationPanel", () => ({ default: () => <button type="button" aria-label="Notifications" /> }));
// The title bars draw NotificationBell, which swaps the panel in: the same stand-in.
vi.mock("@/components/notificationPanel/NotificationBell", () => ({ default: () => <button type="button" aria-label="Notifications" /> }));
vi.mock("@/components/create/CreateSheet", () => ({
  CreateSheet: ({ open }: { open: boolean }) => {
    if (open) state.sheetOpened++;
    return open ? <div data-testid="create-sheet" /> : null;
  },
}));

import DesktopSidebarNav from "@/components/DesktopSidebarNav";
import { readSidePanelOpen } from "@/components/sidePanelOpen";
import { rememberInboxTab } from "@/components/inbox/inboxTab";
import { __resetNotificationStore, setNotificationUser, setUnreadTotal } from "@/components/notificationPanel/notificationStore";
// The "Online for deliveries" pill (Q2440) reads the member's own row with React Query; it has its own test (goOnline.test.tsx).
vi.mock("@/components/declutter/DeliveryOnlinePill", () => ({ DeliveryOnlinePill: () => null }));
import DesktopTopNav from "@/components/DesktopTopNav";

const ROOT = resolve(__dirname, "../..");
const code = (rel: string) => blankComments(readFileSync(resolve(ROOT, rel), "utf8"));
const mount = (at = "/home") => render(<MemoryRouter initialEntries={[at]}><DesktopSidebarNav /></MemoryRouter>);
afterEach(() => { cleanup(); state.sheetOpened = 0; state.shared = 0; });

describe("the LEFT sidebar (board 11)", () => {
  it("is pinned to the LEFT edge, full height", () => {
    mount();
    const nav = document.querySelector('nav[aria-label="Primary"]') as HTMLElement;
    expect(nav.getAttribute("data-desktop-sidebar")).toBe("left");
    expect(nav.className).toMatch(/\bleft-0\b/);
    expect(nav.className).not.toMatch(/\bright-0\b/);
  });

  it("H logo with the LOUISIANA / Helpr lockup (owner 2026-12-15), never the old 'Helpr · LA' wordmark", () => {
    mount();
    const nav = document.querySelector('nav[aria-label="Primary"]') as HTMLElement;
    expect(nav.querySelector("img")).not.toBeNull();
    expect(nav.querySelector("[data-helpr-lockup]")?.textContent).toBe("Louisiana Helpr");
    // WCAG 2.5.3 (axe label-content-name-mismatch, CI smoke 12-15): the link's name holds the words it shows.
    expect(nav.querySelector("[data-helpr-lockup]")!.closest("a")!.getAttribute("aria-label")).toBe("Louisiana Helpr home");
    expect(nav.textContent ?? "").not.toMatch(/· LA/);
  });

  it("Create opens the create sheet", () => {
    mount();
    expect(screen.queryByTestId("create-sheet")).toBeNull();
    fireEvent.click(screen.getByTestId("sidebar-create"));
    expect(screen.getByTestId("create-sheet")).toBeTruthy();
  });

  it("Home, Explore, the sections nested, Messages, You (in order); a closed section is not listed (M8/M9)", () => {
    mount();
    const rows = [...document.querySelectorAll("[data-sidebar-item]")].map((b) => b.getAttribute("data-sidebar-item"));
    // Homes (rentals) is closed to this viewer: hidden until it launches (owner 11-16); Shops is on for them.
    // Owner 11-19 ("make sure the guides can be easily viewed and accessed when signed in or out"): the Holiday Gift
    // Guides row comes last (giftGuidesSignedIn1119.test.tsx).
    // Owner 2026-11-21 night: Gift Guides under Explore, right after Jobs and Declutter.
    expect(rows).toEqual(["/home", "/explore", "/jobs", "/declutter", "/gift-guides", "/shops", "/messages", "/profile"]);
  });

  it("owner 2026-11-17: Shops on for a tester but not yet open to everyone is not in the rail (no Coming soon row)", () => {
    everyone.open = new Set(["declutter"]);
    try {
      mount();
      const rows = [...document.querySelectorAll("[data-sidebar-item]")].map((b) => b.getAttribute("data-sidebar-item"));
      expect(rows.length).toBeGreaterThan(4);
      expect(rows).not.toContain("/shops");
      expect(document.body.textContent).not.toMatch(/coming soon/i);
    } finally {
      everyone.open = new Set(["declutter", "shops", "rentals"]);
    }
  });

  // V-037 (fix queue 1203): one current row. Inside a section only that section is current, not Explore too.
  it("inside a section, only that section is current", () => {
    mount("/declutter");
    expect(document.querySelector('[data-sidebar-item="/explore"]')?.getAttribute("aria-current")).toBeNull();
    expect(document.querySelector('[data-sidebar-item="/declutter"]')?.getAttribute("aria-current")).toBe("page");
    expect(document.querySelector('[data-sidebar-item="/home"]')?.getAttribute("aria-current")).toBeNull();
  });

  it("count badges are --alert, never rust", () => {
    state.shared = 12; // the Inbox row reads the shared store (owner 11-15)
    mount();
    const badges = [...document.querySelectorAll("[data-sidebar-badge]")];
    expect(badges.length).toBeGreaterThan(1);
    for (const b of badges) expect(b.getAttribute("style")).toContain("hsl(var(--alert))");
    expect(document.querySelector('[data-sidebar-item="/messages"] [data-sidebar-badge]')?.textContent).toBe("12"); // area 02 #16: the shared 99+ cap, as the header
  });

  // V-033 (visual audit 12-03): a red number with no words; hovering it says what it counts.
  it("each count says what it counts on hover", () => {
    state.shared = 16;
    mount();
    expect(document.querySelector('[data-sidebar-item="/messages"] [data-sidebar-badge]')?.getAttribute("title")).toBe("Inbox, 16 unread");
    const jobs = document.querySelector('[data-sidebar-item="/jobs"] [data-sidebar-badge]');
    expect(jobs?.getAttribute("title")).toBe(`${jobs?.textContent} to do`);
  });

  it("owner polish 11-20: each count sits at the right end of its row, never on the icon", () => {
    state.shared = 9;
    mount();
    const rows = [...document.querySelectorAll("[data-sidebar-item]")].filter((r) => r.querySelector("[data-sidebar-badge]"));
    expect(rows.length).toBeGreaterThan(1); // Jobs (2) and Inbox (9)
    for (const row of rows) {
      const badge = row.querySelector("[data-sidebar-badge]") as HTMLElement;
      // A direct child of the row, after the label: not inside the icon's wrapper, not absolutely placed on it.
      expect(badge.parentElement).toBe(row);
      expect(row.lastElementChild).toBe(badge);
      expect(badge.className).toMatch(/\bml-auto\b/);
      expect(badge.className).not.toMatch(/\babsolute\b/);
      expect(row.querySelector("svg")?.parentElement?.querySelector("[data-sidebar-badge]")).toBeNull();
    }
    expect(document.querySelector('[data-sidebar-item="/messages"] [data-sidebar-badge]')?.textContent).toBe("9");
  });

  it("the Messages row is Inbox (owner 11-15): the last tab viewed, the icon's combined badge", () => {
    state.shared = 2;
    act(() => { setNotificationUser("u1"); setUnreadTotal(3); });
    try {
      mount();
      const row = document.querySelector('[data-sidebar-item="/messages"]') as HTMLAnchorElement;
      expect(row.textContent).toContain("Inbox");
      expect(row.textContent).not.toContain("Messages");
      expect(row.querySelector("[data-sidebar-badge]")?.textContent).toBe("5"); // 2 threads + 3 notifications
      expect(row.getAttribute("href")).toBe("/messages"); // Messages, the default
      cleanup();
      rememberInboxTab("notifications");
      mount();
      expect(document.querySelector('[data-sidebar-item="/messages"]')?.getAttribute("href")).toBe("/messages?tab=notifications");
    } finally {
      state.shared = 0;
      localStorage.removeItem("lh.inbox.lastTab");
      __resetNotificationStore();
    }
  });

  it("is always open: a stored 'closed' from the old hamburger is ignored", () => {
    localStorage.setItem("helpr.sidePanelOpen", "0");
    expect(readSidePanelOpen()).toBe(true);
    localStorage.removeItem("helpr.sidePanelOpen");
  });

  it("the desktop top bar has no hamburger and insets beside the sidebar", () => {
    render(<MemoryRouter initialEntries={["/home"]}><DesktopTopNav /></MemoryRouter>);
    const header = document.querySelector("header") as HTMLElement;
    expect(header.hasAttribute("data-rail-inset")).toBe(true);
    expect(header.querySelector('[aria-label*="navigation panel"]')).toBeNull();
    // UX-6: Help, then board 11: the Inbox icon (the bell until owner 11-15), then the member's photo.
    expect([...header.querySelectorAll("button")].map((b) => b.getAttribute("aria-label"))).toEqual(["Help", "Inbox", "You"]); // FTU-0171
  });

  it("the shared insets move the page RIGHT of the sidebar (never a right-edge rail inset)", () => {
    const css = code("src/index.css");
    expect(css).toMatch(/html\.web-desktop\.app-shell\.desktop-rail\.side-panel-open \.app-shell-frame \{[^}]*\bleft: var\(--desktop-sidebar-w\);/);
    expect(css).toMatch(/:not\(\.app-shell\) #root \{\s*padding-left: var\(--desktop-sidebar-w\);/);
    expect(css).not.toMatch(/\bright: var\(--desktop-sidebar-w\)|padding-right: var\(--desktop-sidebar-w\)/);
  });
});
