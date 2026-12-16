/**
 * Owner 12-12 (phone screenshots of the signed-out first screen), three decisions, on for everyone:
 *   1. A signed-out visitor with no saved tab choice opens on Declutter (the item grid); Jobs stays one tap away. The
 *      choice is the existing per-device key (src/lib/guestHomePath.ts, helpr_explore_last:guest), written "jobs" only by a tap on
 *      the Jobs tab, so a /browse or /jobs deep link still opens Jobs without becoming the choice.
 *   2. "+ Post a job" / "+ Sell" left the Jobs | Declutter tab row: ONE round floating "+" at the bottom right
 *      (SectionCreateFab: over the dock on bottom-safe-nav, named for the tab), and the list ends above it.
 *   3. The intro is "Louisiana’s local marketplace." ("El mercado local de Luisiana."); Declutter has no second line.
 *
 * @mutate src/lib/guestHomePath.ts | === "jobs" ? "/browse" : "/declutter"; | === "jobs" ? "/browse" : "/browse";
 * @mutate src/components/NativeRedirect.tsx | <Navigate to={user ? "/home" : guestHomePath()} replace /> | <Navigate to={user ? "/home" : "/browse"} replace />
 * @mutate src/components/mobileNav/mobileNavHelpers.ts |   return path === "/home" ? guestHomePath() : | return path === "/home" ? "/browse" :
 * @mutate src/pages/explore/Explore.tsx | last === "jobs" ? "/browse" : "/declutter" | last === "declutter" ? "/declutter" : "/browse"
 * @mutate src/components/sections/GuestSectionSwitch.tsx | : () => writeLastSection(undefined, v)} | : undefined}
 * @mutate src/pages/home/DashboardGuest.tsx |     {appLook && <GuestSectionSwitch at="jobs" />} |     {appLook && <GuestSectionSwitch at="jobs" end={<SectionAddLink to="/post-job" label="Post a job" />} />}
 * @mutate src/pages/home/DashboardGuest.tsx |         <SectionCreateFab section="jobs" text={wordInLang("pub.guest.postShort", "Post")} round /> |
 * @mutate src/components/declutter/DeclutterGuestHome.tsx | fab={desktop ? undefined : <GuestSellFab />} | fab={desktop \|\| siteBar ? undefined : <GuestSellFab />}
 * @mutate src/components/declutter/DeclutterGuestHome.tsx |     search: browse.search, |     search: siteBar ? <div data-guest-title-row-sell="">{browse.search}<span data-guest-sell-pill="">+ Sell</span></div> : browse.search,
 * @mutate src/pages/home/DashboardGuest.tsx | const feedBottomClass = appLook ? GUEST_FAB_BOTTOM_CLASS : "pb-4"; | const feedBottomClass = appLook ? "pb-safe-nav" : "pb-4";
 * @mutate src/components/sections/GuestIntroLines.tsx |   lead: "Louisiana’s local marketplace.", |   lead: "Hire help, find work, or buy and sell in Louisiana.",
 * @mutate src/lib/i18n/esPublic.ts | "pub.guest.intro.lead": "El mercado local de Luisiana.", | "pub.guest.intro.lead": "Contrate ayuda, encuentre trabajo o compre y venda en Luisiana.",
 * @mutate src/lib/browseShellCards.mjs | justify-between gap-3 border-b border-border/60 mt-1">` + | justify-between gap-3 border-b border-border/60 mt-1">` + `<span>+ Post a job</span>` +
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { blankComments } from "./helpers/blankNonCode";

const auth = vi.hoisted(() => ({ user: null as { id: string } | null }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: auth.user, profile: null, isLoading: false }) }));
vi.mock("@/components/landing/useSectionsOpen", () => ({ useSectionsOpen: () => ({ open: new Set(["declutter"]), settled: true, failed: false }) }));
vi.mock("@/hooks/useIsWebDesktop", () => ({ useIsWebDesktop: () => false }));

import { readLastSection } from "@/components/sections/lastSection";
import { guestHomePath } from "@/lib/guestHomePath";
import NativeRedirect from "@/components/NativeRedirect";
import { guestTabPath } from "@/components/mobileNav/mobileNavHelpers";
import { GuestSectionSwitch } from "@/components/sections/GuestSectionSwitch";
import { GUEST_INTRO_EN, GuestIntroLines } from "@/components/sections/GuestIntroLines";
import { SectionCreateFab } from "@/components/sections/SectionCreateFab";
import { sectionByKey } from "@/components/sections/sectionsConfig";
import { SHELL_GUEST_TABS_HTML } from "@/lib/browseShellCards.mjs";
import { enPublic } from "@/lib/i18n/enPublic";
import { esPublic } from "@/lib/i18n/esPublic";

const code = (f: string) => blankComments(readFileSync(f, "utf8"));
function Where() {
  return <span data-testid="where">{useLocation().pathname}</span>;
}
const at = (path: string, ui: React.ReactNode) =>
  render(<MemoryRouter initialEntries={[path]}><Routes><Route path="/" element={ui} /><Route path="*" element={<Where />} /></Routes></MemoryRouter>);

beforeEach(() => localStorage.clear());
afterEach(() => { cleanup(); auth.user = null; localStorage.clear(); document.documentElement.classList.remove("has-section-fab"); });

describe("1. a signed-out visitor opens on Declutter unless this device picked Jobs", () => {
  it("guestHomePath: no choice -> /declutter; a tapped Jobs -> /browse; Declutter -> /declutter", () => {
    expect(guestHomePath()).toBe("/declutter");
    localStorage.setItem("helpr_explore_last:guest", "jobs");
    expect(guestHomePath()).toBe("/browse");
    localStorage.setItem("helpr_explore_last:guest", "declutter");
    expect(guestHomePath()).toBe("/declutter");
  });

  it("the app's cold launch (NativeRedirect) sends a guest to Declutter, a member still to /home", () => {
    at("/", <NativeRedirect />);
    expect(screen.getByTestId("where").textContent).toBe("/declutter");
    cleanup();
    localStorage.setItem("helpr_explore_last:guest", "jobs");
    at("/", <NativeRedirect />);
    expect(screen.getByTestId("where").textContent).toBe("/browse");
    cleanup();
    auth.user = { id: "m1" };
    at("/", <NativeRedirect />);
    expect(screen.getByTestId("where").textContent).toBe("/home");
  });

  it("the guest's Home tab and Explore open the guest home; the guest H too", () => {
    expect(guestTabPath("/home")).toBe("/declutter");
    expect(guestTabPath("/profile")).toBe("/login");
    localStorage.setItem("helpr_explore_last:guest", "jobs");
    expect(guestTabPath("/home")).toBe("/browse");
    expect(code("src/pages/explore/Explore.tsx")).toContain('if (!user) return <Navigate replace to={last === "jobs" ? "/browse" : "/declutter"} />;');
    expect(code("src/components/sections/AppTopBar.tsx")).toContain('emblemOnly lockup to={backHome ? "/" : guestHomePath()}');
    // Every guest landing reads the one helper (inventory floor: NativeRedirect, the launch route x4, the dock, the H).
    const uses = ["src/components/NativeRedirect.tsx", "src/lib/nativeLaunchRoute.ts", "src/components/mobileNav/mobileNavHelpers.ts", "src/components/sections/AppTopBar.tsx"]
      .reduce((n, f) => n + (code(f).match(/guestHomePath\(\)/g) ?? []).length, 0);
    expect(uses).toBeGreaterThan(6);
  });

  it("a tap on a tab is the choice (the existing per-device key); a deep link alone is not", () => {
    render(<MemoryRouter initialEntries={["/declutter"]}><GuestSectionSwitch at="declutter" /><Routes><Route path="*" element={<Where />} /></Routes></MemoryRouter>);
    expect(readLastSection(undefined)).toBeNull();
    fireEvent.click(screen.getByRole("link", { name: "Jobs" }));
    expect(screen.getByTestId("where").textContent).toBe("/browse");
    expect(readLastSection(undefined)).toBe("jobs");
    expect(guestHomePath()).toBe("/browse");
    cleanup();
    render(<MemoryRouter initialEntries={["/browse"]}><GuestSectionSwitch at="jobs" /><Routes><Route path="*" element={<Where />} /></Routes></MemoryRouter>);
    fireEvent.click(screen.getByRole("link", { name: "Declutter" }));
    expect(readLastSection(undefined)).toBe("declutter");
    expect(guestHomePath()).toBe("/declutter");
    // Deep links still open Jobs: /browse is the Jobs page and /jobs (signed out, no query) still forwards to it.
    expect(code("src/App.tsx")).toMatch(/<Route path="\/browse" element=\{[^\n]*<DashboardGuest \/>/);
    expect(code("src/components/ProtectedRoute.tsx")).toContain('location.pathname === "/jobs" && !location.search && !hadSessionOnThisBrowser()) return <Navigate to="/browse" replace />;');
  });
});

describe("2. the add button left the tab row (and phone web's title row) for one round floating +", () => {
  it("the tab row takes no end slot, and neither guest screen passes one", () => {
    const sw = code("src/components/sections/GuestSectionSwitch.tsx");
    expect(sw).not.toMatch(/\bend\b\s*[?:]|endSlot|SectionAddLink/);
    expect(sw).toContain("export function GuestSectionSwitch({ at, className = \"\" }: { at: GuestSection; className?: string })");
    const callers = ["src/pages/home/DashboardGuest.tsx", "src/components/declutter/DeclutterGuestHome.tsx"].map(code);
    const switches = callers.flatMap((s) => s.match(/<GuestSectionSwitch\b[^>]*\/>/g) ?? []);
    expect(switches.length).toBeGreaterThan(1);
    for (const s of switches) expect(s).not.toMatch(/\bend=/);
    expect(callers[0]).toContain('{appLook && <GuestSectionSwitch at="jobs" />}');
    // The server-drawn first paint of /browse matches: the tab row has no "+ Post a job".
    expect(SHELL_GUEST_TABS_HTML).toMatch(/section-tab-selected">Jobs</);
    expect(SHELL_GUEST_TABS_HTML).not.toMatch(/Post a job|lucide-plus/);
  });

  it("each guest screen draws the round + for its tab, and the list ends above it", () => {
    const dg = code("src/pages/home/DashboardGuest.tsx");
    expect(dg).toContain('<SectionCreateFab section="jobs" text={wordInLang("pub.guest.postShort", "Post")} round />');
    expect(dg).toContain('const feedBottomClass = appLook ? GUEST_FAB_BOTTOM_CLASS : "pb-4";');
    expect(dg).toMatch(/const GUEST_FAB_BOTTOM_CLASS = "pb-\[calc\(var\(--safe-area-bottom,0px\)\+var\(--bottom-nav-h,96px\)\+1rem\+var\(--section-fab-clearance,0px\)\)\]";/);
    const dh = code("src/components/declutter/DeclutterGuestHome.tsx");
    expect(dh).toContain('return <SectionCreateFab section="declutter" text={t("decl.hv.sell")} round />;');
    // Declutter's: SectionScreen's `fab` (pb-[88px] under the last row), on every phone: the app's (tab row) and phone
    // web's (site bar). Owner 12-12: no "+ Sell" pill near the top, so phone web's title-row pill is gone too.
    expect(dh).toContain("fab={desktop ? undefined : <GuestSellFab />}");
    expect(dh).toContain("search: browse.search,");
    expect(dh).not.toMatch(/GuestTitleRowSell|data-guest-title-row-sell|data-guest-sell-pill/);
  });

  it("the + is named for the tab, sits on the dock's clearance with the safe-area inset, and reserves room", () => {
    expect(sectionByKey("jobs").add).toMatchObject({ label: "Post a job", path: "/post-job" });
    expect(sectionByKey("declutter").add).toMatchObject({ label: "Sell an item" });
    render(<MemoryRouter><SectionCreateFab section="jobs" text="Post" round /></MemoryRouter>);
    const fab = screen.getByTestId("section-create-fab");
    expect(fab).toHaveAttribute("aria-label", "Post a job");
    expect(fab.className).toMatch(/\bfixed bottom-safe-nav\b/);
    expect(fab.className).toMatch(/\brounded-full\b/);
    expect(fab.getAttribute("style")).toContain("var(--safe-area-right, 0px)");
    expect(document.documentElement.classList.contains("has-section-fab")).toBe(true);
    cleanup();
    render(<MemoryRouter><SectionCreateFab section="declutter" text="Sell" round /></MemoryRouter>);
    expect(screen.getByTestId("section-create-fab")).toHaveAttribute("aria-label", "Sell an item");
  });
});

describe("3. the intro is one line: Louisiana’s local marketplace.", () => {
  it("both tabs lead with it; Declutter has no second line; Spanish too", () => {
    expect(GUEST_INTRO_EN.lead).toBe("Louisiana’s local marketplace.");
    expect(enPublic["pub.guest.intro.lead"]).toBe(GUEST_INTRO_EN.lead);
    expect(esPublic["pub.guest.intro.lead"]).toBe("El mercado local de Luisiana.");
    for (const desktop of [false, true]) {
      const d = render(<GuestIntroLines at="declutter" desktop={desktop} />);
      expect(d.container.querySelectorAll("p")).toHaveLength(1);
      expect(d.container.textContent).toBe("Louisiana’s local marketplace.");
      cleanup();
    }
    const j = render(<GuestIntroLines at="jobs" />);
    expect([...j.container.querySelectorAll("p")].map((p) => p.textContent)).toEqual([GUEST_INTRO_EN.lead, GUEST_INTRO_EN.jobs]);
    for (const dict of [enPublic, esPublic] as Record<string, string>[]) {
      expect(dict).not.toHaveProperty("pub.guest.intro.declutter");
      expect(dict).not.toHaveProperty("pub.guest.intro.leadDeclutter");
    }
    expect(code("src/components/sections/GuestIntroLines.tsx")).not.toMatch(/Used things for sale|Hire help, find work, or buy and sell/);
  });
});
