/**
 * Owner 12-12 (phone screenshots of the signed-out first screen), three decisions, on for everyone:
 *   1. A signed-out visitor with no saved tab choice opens on Declutter (the item grid); Jobs stays one tap away. The
 *      choice is the existing per-device key (src/lib/guestHomePath.ts, helpr_explore_last:guest), written "jobs" only by a tap on
 *      the Jobs tab, so a /browse or /jobs deep link still opens Jobs without becoming the choice.
 *   2. Owner 12-21 (quiet list) replaced the round floating "+": "Post a job" / "Sell something" is the left half of one
 *      bottom row on each guest page (GuestFootRow), "How it works" the right half. The tab row's end holds search and filter.
 *   3. The lead is "Louisiana’s local marketplace." ("El mercado local de Luisiana."), now in the How it works sheet.
 *
 * @mutate src/lib/guestHomePath.ts | === "jobs" ? "/browse" : "/declutter"; | === "jobs" ? "/browse" : "/browse";
 * @mutate src/components/NativeRedirect.tsx | <Navigate to={user ? back ?? "/home" : guestHomePath()} replace /> | <Navigate to={user ? back ?? "/home" : "/browse"} replace />
 * @mutate src/components/mobileNav/mobileNavHelpers.ts |   return path === "/home" ? guestHomePath() : | return path === "/home" ? "/browse" :
 * @mutate src/pages/explore/Explore.tsx | last === "jobs" ? "/browse" : "/declutter" | last === "declutter" ? "/declutter" : "/browse"
 * @mutate src/components/sections/GuestSectionSwitch.tsx | : () => writeLastSection(undefined, v)} | : undefined}
 * @mutate src/pages/home/DashboardGuest.tsx | label={wordInLang("cs.postJob", "Post a job")} pinned /> | label={wordInLang("cs.postJob", "Post a job")} pinned={false} />
 * @mutate src/components/declutter/DeclutterGuestHome.tsx | label={t("decl.sellSomething")} pinned={!desktop} | label={t("decl.sellSomething")} pinned={false}
 * @mutate src/lib/i18n/enPublic.ts | "pub.guest.intro.lead": "Louisiana’s local marketplace." | "pub.guest.intro.lead": "Hire help, find work, or buy and sell in Louisiana."
 * @mutate src/lib/i18n/esPublic.ts | "pub.guest.intro.lead": "El mercado local de Luisiana.", | "pub.guest.intro.lead": "Contrate ayuda, encuentre trabajo o compre y venda en Luisiana.",
 * @mutate src/lib/browseShellCards.mjs | border-b border-border/60 mt-1"> | border-b border-border/60 mt-1"><span>+ Post a job</span>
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
import { GuestHowItWorks } from "@/components/sections/GuestHowItWorks";
import { GuestFootRow } from "@/components/sections/GuestFootRow";
import { shellGuestTabsHtml } from "@/lib/browseShellCards.mjs";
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

describe("2. one bottom row carries the add action, not the tab row and not a floating +", () => {
  const screens = ["src/pages/home/DashboardGuest.tsx", "src/components/declutter/DeclutterGuestHome.tsx"];
  it("neither guest screen draws a floating + or an add button in the tab row; the server-drawn row has none either", () => {
    for (const f of screens) {
      expect(code(f), f).not.toMatch(/SectionCreateFab/);
      expect(code(f), f).toMatch(/<GuestSectionSwitch at="(jobs|declutter)" end=/);
    }
    expect(shellGuestTabsHtml()).toMatch(/section-tab-selected">Jobs</);
    expect(shellGuestTabsHtml()).not.toMatch(/Post a job|lucide-plus/);
  });

  it("each screen passes its own add action, held at the bottom on a phone", () => {
    expect(code(screens[0])).toContain('<GuestFootRow at="jobs" to="/post-job" label={wordInLang("cs.postJob", "Post a job")} pinned />');
    expect(code(screens[1])).toContain('<GuestFootRow at="declutter" to={SELL_START_PATH} label={t("decl.sellSomething")} pinned={!desktop} />');
  });

  it("the row: the add link first, How it works second, both 44px tall", () => {
    const { container } = render(<MemoryRouter><GuestFootRow at="jobs" to="/post-job" label="Post a job" pinned /></MemoryRouter>);
    const add = container.querySelector("[data-guest-foot-add]")!;
    const how = container.querySelector("[data-guest-foot-how]")!;
    expect(add.getAttribute("href")).toBe("/post-job");
    expect(add.textContent).toBe("Post a job");
    expect(how.textContent).toBe("How it works");
    expect(how).toHaveAttribute("aria-haspopup", "dialog");
    expect(add.compareDocumentPosition(how) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(container.querySelectorAll("a, button")).toHaveLength(2);
    for (const el of [add, how]) expect(el.className).toMatch(/\bmin-h-11\b/);
  });
});

describe("3. the lead line is Louisiana’s local marketplace.", () => {
  it("both tabs' How it works opens with it; Spanish too", () => {
    expect(enPublic["pub.guest.intro.lead"]).toBe("Louisiana’s local marketplace.");
    expect(esPublic["pub.guest.intro.lead"]).toBe("El mercado local de Luisiana.");
    for (const tab of ["jobs", "declutter"] as const) {
      const d = render(<MemoryRouter><GuestHowItWorks at={tab} /></MemoryRouter>);
      expect(d.container.querySelector("p")!.textContent).toBe("Louisiana’s local marketplace.");
      cleanup();
    }
  });
});
