/**
 * Fix queue 12-3, packet Q5-147 (MobileNav, RouteErrorBoundary, PageTransition and neighbours). One test per finding,
 * each named with its id.
 *
 * @mutate src/components/mobileNav/tabReselect.ts |   if (typeof window.scrollTo === "function") window.scrollTo({ top: 0, behavior }); |
 * @mutate src/components/MobileNav.tsx | ${badgeKey?.startsWith("todo") ? ` ${tr("nav.toDo")}` : ""} |
 * @mutate src/components/PageTransition.tsx |     if (e.pointerType !== "touch") return;\n |
 * @mutate src/components/RouteErrorBoundary.tsx | <div role="alert" className="min-h-[60vh] | <div className="min-h-[60vh]
 * @mutate src/components/RouteErrorBoundary.tsx |             disabled={offline}\n |
 * @mutate src/components/ScrollToTop.tsx |   return p === "/25days" \|\| p === "/sponsor"; |   return p === "/25days";
 * @mutate src/components/StrikeBanner.tsx |   const { pathname: pathNow } = useLocation(); |   const pathNow = window.location.pathname;
 * @mutate src/components/help/HelpEntry.tsx |   if (pathname === "/support" \|\| pathname === "/help") return true; |   if (pathname === "/support") return true;
 * @mutate src/components/CompletionPrompts.tsx | <NpsPrompt userId={userId} onClose={closeNps} /> | <NpsPrompt userId={userId} onClose={() => { setStep(null); onDone(); }} />
 * @mutate src/components/CompletionPrompts.tsx | onDoneRef.current(); }, []); | onDone(); }, [onDone]);
 * @mutate src/components/profile/SavedHelpersTab.tsx | "No saved Helprs yet") : | "No saved Helprs yet.") :
 * @mutate src/components/RouteErrorBoundary.tsx | {wl("pub.goHome", "Go home")} | Go Home
 * @mutate src/components/RouteErrorBoundary.tsx | className="w-[88px] h-[88px] rounded-full | className="w-16 h-16 rounded-full
 * @mutate src/components/SectionBoundary.tsx | className="h-11 text-ds-13" | className="h-8 text-ds-13"
 * @mutate src/components/RouteErrorBoundary.tsx | wl("core.routeErr.title", "We couldn’t load this page.") | "This page hit a problem."
 * @mutate src/components/RouteErrorBoundary.tsx | wl("core.routeErr.body", "We’ve logged it. Try again, or go home.") | "We've logged it. Try again or head back home."
 * @mutate src/components/SectionBoundary.tsx | wordInLang("sect.err.aloneBodyNoTap", "Try again to load it.") | wordInLang("sect.err.aloneBody", "Tap Try again to load it again.")
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { blankComments } from "../helpers/blankNonCode";
import { enCore } from "@/lib/i18n/enCore";
import { es } from "@/lib/i18n/es";
import { enAccount } from "@/lib/i18n/enAccount";
import { esAccount } from "@/lib/i18n/esAccount";

// RouteErrorBoundary's connection: a switch the test flips, and the subscribers it would notify.
let offline = false;
const connSubs = new Set<() => void>();
vi.mock("@/lib/connectivity", () => ({
  isConfirmedOffline: () => offline,
  subscribeConnectivity: (fn: () => void) => { connSubs.add(fn); return () => { connSubs.delete(fn); }; },
}));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn(), installGlobalErrorHandlers: vi.fn() }));
vi.mock("@/lib/inAppHistory", () => ({ hasInAppHistory: () => true }));
vi.mock("@/hooks/useCurrentUser", () => ({
  useCurrentUser: () => ({ user: { id: "u-1" }, profile: { ban_status: "final_warning", auto_suspended_until: null }, isLoading: false }),
}));

import { announceTabReselect } from "@/components/mobileNav/tabReselect";
import PageTransition from "@/components/PageTransition";
import RouteErrorBoundary from "@/components/RouteErrorBoundary";
import StrikeBanner from "@/components/StrikeBanner";
import { onHelpScreen } from "@/components/help/HelpEntry";

const src = (p: string) => blankComments(readFileSync(resolve(__dirname, "../../..", p), "utf8"));
const raw = (p: string) => readFileSync(resolve(__dirname, "../../..", p), "utf8");

afterEach(() => {
  cleanup();
  offline = false;
  connSubs.clear();
  window.history.pushState({}, "", "/");
});

describe("Q5-147", () => {
  it("FTU-0180: re-tapping the current tab scrolls the page's scroller and the window back to the top", () => {
    const scroller = document.createElement("div");
    scroller.setAttribute("data-app-page-scroll", "");
    const scrollTo = vi.fn();
    Object.defineProperty(scroller, "scrollTo", { value: scrollTo });
    document.body.appendChild(scroller);
    const winScroll = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
    try {
      announceTabReselect("/jobs");
      expect(scrollTo).toHaveBeenCalledWith(expect.objectContaining({ top: 0 }));
      expect(winScroll).toHaveBeenCalledWith(expect.objectContaining({ top: 0 }));
    } finally {
      winScroll.mockRestore();
      scroller.remove();
    }
  });

  it("FTU-0182: a to-do badge's name says 'to do' (dock and rail), in English and Spanish", () => {
    expect(enCore["nav.toDo"]).toBe("to do");
    expect(es["nav.toDo"]).toBe("por hacer");
    const nav = src("src/components/MobileNav.tsx");
    expect(nav).toContain('const badgeName = `${dockBadgeText(badgeCount)} ${shown}${badgeKey?.startsWith("todo") ? ` ${tr("nav.toDo")}` : ""}`;');
    expect(nav).toMatch(/showBadge \? badgeName :/);
    const rail = src("src/components/DesktopSidebarNav.tsx");
    expect(rail).toContain('"aria-label": count > 0 && badgeKey?.startsWith("todo") ? `${shown}${sub ? ` ${sub}` : ""} ${formatUnreadBadge(count)} ${tr("nav.toDo")}` : undefined,');
  });

  it("FTU-1622: a desktop mouse drag from the left margin never slides the page or goes Back; a finger still does", () => {
    function Where() { return <p data-testid="where">{useLocation().pathname}</p>; }
    const setup = () => {
      render(
        <MemoryRouter initialEntries={["/home", "/terms"]} initialIndex={1}>
          <Routes><Route path="*" element={<PageTransition pageKey="p"><div data-testid="page"><Where /></div></PageTransition>} /></Routes>
        </MemoryRouter>,
      );
      return screen.getByTestId("page").parentElement as HTMLElement;
    };
    const pointer = (target: Window | Element, type: string, x: number, t: number, pointerType: string) => {
      const ev = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: 300, button: 0 });
      Object.defineProperty(ev, "pointerId", { value: 1 });
      Object.defineProperty(ev, "isPrimary", { value: true });
      Object.defineProperty(ev, "pointerType", { value: pointerType });
      Object.defineProperty(ev, "timeStamp", { value: t });
      fireEvent(target, ev);
    };
    const drag = (page: HTMLElement, pointerType: string) => {
      pointer(page, "pointerdown", 10, 1000, pointerType);
      for (let i = 1; i <= 8; i++) pointer(window, "pointermove", 10 + (190 * i) / 8, 1000 + 250 * i, pointerType);
      pointer(window, "pointerup", 200, 3100, pointerType);
    };
    let page = setup();
    pointer(page, "pointerdown", 10, 1000, "mouse");
    pointer(window, "pointermove", 60, 1500, "mouse");
    expect(page.style.transform).toBe("");
    pointer(window, "pointerup", 60, 1600, "mouse");
    drag(page, "mouse");
    expect(screen.getByTestId("where").textContent).toBe("/terms");
    cleanup();
    page = setup();
    drag(page, "touch");
    expect(screen.getByTestId("where").textContent).toBe("/home");
  });

  let boom = true;
  function Boom() {
    if (boom) throw new Error("route broke");
    return <p>page is back</p>;
  }
  const renderBroken = () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    render(<MemoryRouter><RouteErrorBoundary><Boom /></RouteErrorBoundary></MemoryRouter>);
    spy.mockRestore();
  };

  it("FTU-1621: the route error card is an alert, its heading is the page's h1, and focus moves to it", () => {
    boom = true;
    renderBroken();
    const alert = screen.getByRole("alert");
    const h1 = screen.getByRole("heading", { level: 1 });
    expect(alert.contains(h1)).toBe(true);
    expect(h1.textContent).toBe("We couldn’t load this page.");
    expect(document.activeElement).toBe(h1);
  });

  it("FTU-1620: offline, Try again waits for a connection, and the card retries by itself when it comes back", () => {
    boom = true;
    offline = true;
    renderBroken();
    expect(screen.getByText("You’re offline.")).toBeTruthy();
    expect((screen.getByRole("button", { name: /Try again/ }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText("Waiting for a connection…")).toBeTruthy();
    expect(connSubs.size).toBe(1);
    boom = false;
    offline = false;
    act(() => { for (const fn of [...connSubs]) fn(); });
    expect(screen.getByText("page is back")).toBeTruthy();
    expect(connSubs.size).toBe(0);
    expect(enAccount["core.waitingForConnection"]).toBe("Waiting for a connection…");
    expect(es["core.waitingForConnection"]).toBe("Esperando conexión…");
  });

  it("FTU-1113: the scroll-to-top button's giveaway look covers /sponsor as well as /25days", () => {
    const file = src("src/components/ScrollToTop.tsx");
    const start = file.indexOf("function onGiveawayPage(pathname: string): boolean {");
    expect(start).toBeGreaterThan(0);
    const body = file.slice(start, file.indexOf("\n}", start)).replace(/^[^{]*\{/, "");
    const onGiveawayPage = new Function("pathname", body) as (p: string) => boolean;
    expect(onGiveawayPage("/25days")).toBe(true);
    expect(onGiveawayPage("/sponsor")).toBe(true);
    expect(onGiveawayPage("/Sponsor")).toBe(true);
    expect(onGiveawayPage("/home")).toBe(false);
  });

  it("FTU-0187: the account-warning banner follows the router's path, not window.location", () => {
    // The address bar still says /login while the router has moved to /home (a client-side sign-in).
    window.history.pushState({}, "", "/login");
    render(<MemoryRouter initialEntries={["/home"]}><StrikeBanner /></MemoryRouter>);
    expect(document.querySelector(".strike-banner")).not.toBeNull();
    cleanup();
    window.history.pushState({}, "", "/home");
    render(<MemoryRouter initialEntries={["/account-banned"]}><StrikeBanner /></MemoryRouter>);
    expect(document.querySelector(".strike-banner")).toBeNull();
  });

  it("FTU-0963: the Help lifebuoy stays off the Help center page itself", () => {
    expect(onHelpScreen("/help", "")).toBe(true);
    expect(onHelpScreen("/support", "")).toBe(true);
    expect(onHelpScreen("/jobs", "")).toBe(false);
  });

  it("FTU-0094: the NPS sheet asks the question its anchors answer, and its onClose is stable", () => {
    expect(enAccount["nps.title"]).toBe("How likely are you to recommend Louisiana Helpr to a friend?");
    expect(es["nps.title"]).toBeTruthy();
    expect(enAccount["nps.scaleAria"]).toBe("1 is not likely, 5 is very likely");
    expect(es["nps.scaleAria"]).toBeTruthy();
    const nps = src("src/components/feedback/NpsPrompt.tsx");
    expect(nps).toContain('title={wl("nps.title", "How likely are you to recommend Louisiana Helpr to a friend?")}');
    expect(nps).not.toContain("How are we doing?");
    expect(nps).toContain('aria-label={wl("nps.scaleAria", "1 is not likely, 5 is very likely")}');
    const cp = src("src/components/CompletionPrompts.tsx");
    // onDone comes in as a new inline arrow from ActivityDialogs on every render, so it is read through a ref.
    expect(cp).toContain("onDoneRef.current = onDone;");
    expect(cp).toContain("const closeNps = useCallback(() => { setStep(null); onDoneRef.current(); }, []);");
    expect(cp).toContain("<NpsPrompt userId={userId} onClose={closeNps} />");
  });

  it("FTU-1142: Reviews and Saved Helprs use the olive icon bubble like their siblings; no period on empty titles", () => {
    const reviews = src("src/components/profile/ReviewsTab.tsx");
    const saved = src("src/components/profile/SavedHelpersTab.tsx");
    expect(reviews).toContain("icon={Star}");
    expect(saved).toContain("icon={Heart}");
    expect(reviews).not.toMatch(/illustration=/);
    expect(saved).not.toMatch(/illustration=/);
    expect(saved).toContain('"No saved Helprs yet"');
    expect(saved).not.toContain('"No saved Helprs yet."');
    const homes = src("src/components/rentals/listings/SavedHomes.tsx");
    expect(homes).toContain('title={t("hm.br.savedNone")}');
    expect(src("src/lib/i18n/enHomes.ts")).toContain('"hm.br.savedNone": "No saved homes yet",');
  });

  it("FTU-0179 FTU-0902 FTU-0163: the nav comments no longer describe a dock, Soon tag, GateSheet or top bar that are gone", () => {
    const dockItems = raw("src/components/mobileNav/dockItems.ts");
    const nav = raw("src/components/MobileNav.tsx");
    const help = raw("src/components/help/HelpEntry.tsx");
    const store = raw("src/components/mobileNav/createSheetStore.ts");
    expect(dockItems.length).toBeGreaterThan(500);
    expect(dockItems).not.toMatch(/Shops and Homes wear a "Soon" tag while/);
    expect(nav).not.toMatch(/Shops and Homes, while not open to everyone, wear a small "Soon" tag/);
    expect(nav).not.toMatch(/GateSheet is still used elsewhere/);
    // FTU-0902 (12-21): the tag no dock tab could show is gone from the code, not only from the comments.
    expect(`${dockItems}\n${nav}`).not.toMatch(/comingSoon|data-dock-soon|soon\.short/);
    expect(help).not.toMatch(/AppTopBar \(phone\)/);
    expect(store).not.toMatch(/which lives in AppTopBar/);
    // The places the comments now name really are true: AppTopBar mounts neither the Help entry nor the Create sheet.
    const topBar = src("src/components/sections/AppTopBar.tsx");
    expect(topBar).not.toMatch(/HelpEntry|setCreateSheetOpen/);
    expect(src("src/components/sections/SectionCreateFab.tsx")).toMatch(/setCreateSheetOpen/);
  });
});

describe("Q5-147 review round 2", () => {
  it("FTU-0163: GateSheet's buttons keep the page the guest was on", async () => {
    const { GateSheet } = await import("@/components/mobileNav/GateSheet");
    const seen: string[] = [];
    const Spy = () => { const l = useLocation(); seen.push(l.pathname + l.search); return null; };
    const renderAt = () =>
      render(
        <MemoryRouter initialEntries={["/jobs/abc?tab=map"]}>
          <Routes>
            <Route path="/jobs/:id" element={<GateSheet open onOpenChange={() => {}} />} />
            <Route path="*" element={<Spy />} />
          </Routes>
        </MemoryRouter>,
      );
    renderAt();
    fireEvent.click(screen.getByRole("button", { name: "Create free account" }));
    expect(seen[seen.length - 1]).toBe(`/signup?redirect=${encodeURIComponent("/jobs/abc?tab=map")}`);
    cleanup();
    renderAt();
    fireEvent.click(screen.getByRole("button", { name: "I already have an account" }));
    expect(seen[seen.length - 1]).toBe(`/login?redirect=${encodeURIComponent("/jobs/abc?tab=map")}`);
  });

  it("FTU-1142 / Q2880: the dead illustrations are gone, and an empty list is drawn only by JobListPage", () => {
    expect(existsSync(resolve(__dirname, "../../..", "src/components/empty-state"))).toBe(false);
    const page = src("src/components/job-card/JobListPage.tsx");
    expect(page).toContain('(tab === "posted" && filteredPostedJobs.length === 0) ||');
    expect(page).toContain('(tab === "applied" && filteredAppliedApps.length === 0);');
    for (const f of ["src/pages/posts/PostedJobsTab.tsx", "src/pages/jobs/AppliedJobsTab.tsx"]) {
      expect(src(f), f).not.toMatch(/<EmptyState\b|EmptyStateIllustration/);
    }
  });

  it("FTU-0094: NpsPrompt's comment matches the stable onClose CompletionPrompts passes", () => {
    const nps = raw("src/components/feedback/NpsPrompt.tsx");
    expect(nps).not.toMatch(/fresh inline arrow every render/);
    expect(nps).not.toMatch(/not made in this comment-only pass/);
    expect(nps).not.toMatch(/useCallback-stable onClose \(closeNps, FTU-0094\)/);
    expect(nps).toMatch(/onClose is read through a ref/);
    expect(nps).toContain("}, [userId]);");
    expect(nps).not.toContain("}, [userId, onClose]);");
    expect(src("src/components/CompletionPrompts.tsx")).toMatch(/onClose=\{closeNps\}/);
  });

  it("FTU-0179: the nav comments do not point at a removal report that docs/OPEN.md does not hold", () => {
    for (const f of ["src/components/MobileNav.tsx", "src/components/mobileNav/dockItems.ts"]) {
      const text = raw(f);
      expect(text).not.toMatch(/reported for removal/);
    }
    expect(raw("src/components/MobileNav.tsx")).toMatch(/see FTU-0179/);
  });
});

describe("Q5-147 FTU-1134", () => {
  it("FTU-1134: the route crash card wears ErrorState's look (88px bubble, pill button, sentence-case Go home); the section card drops 'Tap retry' and its button is 44px", () => {
    const route = src("src/components/RouteErrorBoundary.tsx");
    expect(route).toContain('className="w-[88px] h-[88px] rounded-full');
    expect(route).toContain("var(--empty-bubble-bg)");
    expect(route).toContain("<BarkPillButton");
    expect(route).toContain('wl("pub.goHome", "Go home")');
    expect(route).not.toMatch(/>\s*Go Home\s*</);
    expect(route).not.toContain("font-display");
    const section = src("src/components/SectionBoundary.tsx");
    expect(section).not.toMatch(/give this section another shot/);
    expect(section).toContain('wordInLang("sect.err.restStillWorks", "The rest of the page still works.")');
    expect(section).toContain('className="h-11 text-ds-13"');
    expect(section).not.toContain('className="h-8 text-ds-13"');
    expect(enAccount["sect.err.restStillWorks"]).toBe("The rest of the page still works.");
    expect(esAccount["sect.err.restStillWorks"]).toBe("El resto de la página sigue funcionando.");
  });

  it("FTU-1134: the route crash card is worded like ErrorState ('We couldn’t load this page.'), and the section card drops 'Tap'", () => {
    offline = false;
    function Crash(): null { throw new Error("route broke"); }
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    render(<MemoryRouter><RouteErrorBoundary><Crash /></RouteErrorBoundary></MemoryRouter>);
    spy.mockRestore();
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("We couldn’t load this page.");
    expect(screen.getByText("We’ve logged it. Try again, or go home.")).toBeTruthy();
    expect(screen.queryByText(/This page hit a problem|head back home/)).toBeNull();
    expect(enAccount["core.routeErr.title"]).toBe("We couldn’t load this page.");
    expect(enAccount["core.routeErr.body"]).toBe("We’ve logged it. Try again, or go home.");
    expect(es["core.routeErr.title"]).toBe("No pudimos cargar esta página.");
    expect(es["core.routeErr.body"]).toBe("Ya lo registramos. Intente de nuevo o vaya al inicio.");
    const section = blankComments(src("src/components/SectionBoundary.tsx"));
    expect(section).toContain('wordInLang("sect.err.aloneBodyNoTap", "Try again to load it.")');
    expect(section).not.toMatch(/"Tap Try again/);
    expect(enAccount["sect.err.aloneBodyNoTap"]).toBe("Try again to load it.");
    expect(esAccount["sect.err.aloneBodyNoTap"]).toBe("Intente de nuevo para cargarlo.");
  });
});
