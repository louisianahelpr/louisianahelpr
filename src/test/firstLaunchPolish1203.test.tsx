/**
 * First launch 12-03 (owner, from a screenshot of the signed-out first screen), as it stands after the owner's quiet list
 * (12-21). The intro lines, the end card, the round "+", the header's gift icon and the open "How it works" text this file
 * used to hold are gone from the screen; what replaced them is held by src/test/quietJobRows1221.test.tsx. Still held here:
 *   - the guest H goes to "/" with backHome and the guest home otherwise (guestHomePath, owner 12-12), keeps its shape, and
 *     leaves a phone under 360px to the back arrow; the members' H is unchanged;
 *   - the tab row sits 4px under the bar on the page and in the server shell, and a tapped selected tab keeps the query;
 *   - an opened search stays open through a blur, so nothing moves under the finger on its way to the X;
 *   - the list end and the gift banner are optional lazies, and the desktop footer waits for them once, then stays;
 *   - ChecklistProgress draws its subtitle only when given, and Get started gives it.
 *
 * @mutate src/components/sections/AppTopBar.tsx | [&_img]:object-contain${backHome ? " max-[359px]:hidden" : ""}`} | [&_img]:object-contain`}
 * @mutate src/components/sections/AppTopBar.tsx |   const logoTo = !user && !hasPersistedAuthToken() ? "/" : "/home"; |   const logoTo = "/home";
 * @mutate src/components/sections/AppTopBar.tsx | <div className={`shrink-0${guestBar ? " group-has-[[data-search-open]]/top:hidden" : ""}`} data-top-bar-back=""> | <div className="shrink-0" data-top-bar-back="">
 * @mutate src/pages/home/homeDashboard/ChecklistProgress.tsx |       {subtitle && <p data-checklist-subtitle="" |       {false && <p data-checklist-subtitle=""
 * @mutate src/pages/home/homeDashboard/GetStartedGuide.tsx |         subtitle={t("home.gs.sub")}\n |
 * @mutate src/pages/home/DashboardGuest.tsx |         tightPanelGap\n |
 * @mutate src/pages/home/DashboardGuest.tsx |   const endExpected = view === "list" && feedReady |   const endExpected = feedReady
 * @mutate src/pages/home/DashboardGuest.tsx |       footer={footerNow \|\| footerShown} |       footer={footerNow}
 * @mutate src/pages/home/DashboardGuest.tsx | const GuestListEnd = optionalLazy( | const GuestListEnd = lazy(
 * @mutate src/lib/browseShellCards.mjs | border-b border-border/60 mt-1"> | border-b border-border/60 mt-1.5">
 * @mutate src/components/sections/GuestSectionSwitch.tsx |               onClick={sel ? (e) => e.preventDefault() : () => writeLastSection(undefined, v)}\n |
 */
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { blankComments } from "./helpers/blankNonCode";

const sections = vi.hoisted(() => ({ open: new Set<string>(["declutter"]) as Set<string> | null, settled: true }));
vi.mock("@/components/landing/useSectionsOpen", () => ({ useSectionsOpen: () => ({ open: sections.open, settled: sections.settled, failed: false }) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/lib/i18n/saveLanguage", () => ({ saveLanguage: vi.fn(async () => {}) }));

import { ChecklistProgress } from "@/pages/home/homeDashboard/ChecklistProgress";
import { shellGuestTabsHtml } from "@/lib/browseShellCards.mjs";
import { GuestSectionSwitch } from "@/components/sections/GuestSectionSwitch";
import { SectionSearchBar } from "@/components/sections/SectionSearchBar";
import { useState } from "react";

afterEach(() => { cleanup(); sections.open = new Set(["declutter"]); sections.settled = true; });

const code = (p: string) => blankComments(readFileSync(p, "utf8"));
const inRouter = (ui: React.ReactNode) => render(<MemoryRouter>{ui}</MemoryRouter>);

describe("the header", () => {
  it("the guest H goes to / with backHome (phone web) and the guest home in the app; the members' H is unchanged", () => {
    const bar = code("src/components/sections/AppTopBar.tsx");
    // Two guest bars (a page with a title, and Jobs / Declutter with the wordmark), one target.
    expect(bar.match(/<HelprMark size="sm" emblemOnly lockup to=\{backHome \? "\/" : guestHomePath\(\)\} className=/g) ?? []).toHaveLength(2);
    expect(bar.match(/<HelprMark size="sm" emblemOnly lockup to=\{logoTo\} \/>/g) ?? []).toHaveLength(2);
    expect(bar).toContain('const logoTo = !user && !hasPersistedAuthToken() ? "/" : "/home";');
  });

  it("the guest H is never squashed, and beside a back arrow it gives a phone under 360px to the title", () => {
    const bar = code("src/components/sections/AppTopBar.tsx");
    expect(bar).toContain('className={`[&_img]:shrink-0 [&_img]:object-contain${backHome ? " max-[359px]:hidden" : ""}`}');
    expect(bar).toContain('className="[&_img]:shrink-0 [&_img]:object-contain [&_.helpr-lockup-sm]:!flex"');
  });

  it("the back arrow hides on a guest bar while search is open, words or focus", () => {
    const bar = code("src/components/sections/AppTopBar.tsx");
    expect(bar).toContain('<div className={`shrink-0${guestBar ? " group-has-[[data-search-open]]/top:hidden" : ""}`} data-top-bar-back="">');
    expect(bar).not.toMatch(/data-search-open\]:focus-within\]/);
  });

  it("1. the open state those classes read: words keep data-search-open with no focus (a ?q= arrival) and through a blur", () => {
    function Bar({ initial }: { initial: string }) {
      const [v, setV] = useState(initial);
      return <SectionSearchBar noun="jobs" home="/browse" value={v} onChange={setV} />;
    }
    inRouter(<Bar initial="move" />);
    const form = () => document.querySelector("[data-search-open]");
    expect(form()).not.toBeNull();
    expect(form()!.contains(document.activeElement)).toBe(false);
    const input = screen.getByRole("searchbox");
    fireEvent.focus(input);
    fireEvent.blur(input, { relatedTarget: null });
    // Still open after the blur, so nothing in the bar moves under the finger on its way to the X.
    expect(form()).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /close search/i }));
    expect(form()).toBeNull();
  });
});

describe("a new member's Get started", () => {
  const step = (key: string) => ({ key, label: key, done: false, go: vi.fn() });
  it("ChecklistProgress draws the subtitle only when given", () => {
    const { container } = render(<ChecklistProgress title="Get started" subtitle="Start anywhere. It’s all one account." steps={[step("a"), step("b")]} rows={<ul />} />);
    expect(container.querySelector("[data-checklist-subtitle]")!.textContent).toBe("Start anywhere. It’s all one account.");
    cleanup();
    const plain = render(<ChecklistProgress title="Get started" steps={[step("a"), step("b")]} rows={<ul />} />);
    expect(plain.container.querySelector("[data-checklist-subtitle]")).toBeNull();
  });
  it("Get started passes it", () => {
    expect(code("src/pages/home/homeDashboard/GetStartedGuide.tsx")).toContain('subtitle={t("home.gs.sub")}');
  });
});

describe("the tab row", () => {
  it("sits 4px under the bar with nothing clipped: the scaffold's gap, no -mt-2, the same 4px in the server shell", () => {
    expect(code("src/pages/home/DashboardGuest.tsx")).toMatch(/<PageScaffold\s+maxWidth="narrow"\s+animate\s+tightGutter\s+tightPanelGap\s/);
    for (const f of ["src/pages/home/DashboardGuest.tsx", "src/components/declutter/DeclutterGuestHome.tsx", "src/components/declutter/DeclutterSkeletons.tsx", "src/components/GuestBrowseSkeleton.tsx"]) {
      expect(code(f), f).not.toMatch(/-mt-2/);
    }
    expect(shellGuestTabsHtml()).toContain('border-b border-border/60 mt-1">');
  });

  it("tapping the tab you are on keeps the page's query (the old chip did nothing)", () => {
    function Where() {
      const l = useLocation();
      return <span data-testid="where">{l.pathname + l.search}</span>;
    }
    render(
      <MemoryRouter initialEntries={["/browse?q=mow"]}>
        <GuestSectionSwitch at="jobs" />
        <Where />
      </MemoryRouter>,
    );
    const tabs = [...document.querySelectorAll<HTMLAnchorElement>("[data-guest-section]")];
    expect(tabs).toHaveLength(2);
    fireEvent.click(tabs.find((a) => a.getAttribute("aria-current") === "page")!);
    expect(screen.getByTestId("where").textContent).toBe("/browse?q=mow");
    fireEvent.click(tabs.find((a) => a.getAttribute("data-guest-section") === "declutter")!);
    expect(screen.getByTestId("where").textContent).toBe("/declutter");
  });
});

describe("the end of the page loads on its own", () => {
  it("the list end and the gift banner are optional lazies (a failed load draws nothing, never the error screen)", () => {
    const dg = code("src/pages/home/DashboardGuest.tsx");
    expect(dg).not.toMatch(/import \{[^}]*\bGuestListEnd\b|import \{[^}]*\bGuestHowItWorks\b/);
    expect(dg).toContain('const GuestListEnd = optionalLazy(() => loadGuestListEnd().then((m) => (m ? { default: m.GuestListEnd } : untilReload())), "GuestListEnd");');
    expect(code("src/components/declutter/DeclutterBrowseEnd.tsx")).toContain('const GiftGuidesPromo = optionalLazy(() => import("@/components/GiftGuidesPromo"), "GiftGuidesPromo");');
    expect(dg).toContain("useEffect(() => { if (feedReady) void loadGuestListEnd()");
  });

  it("the desktop footer does not wait for a list end the map view never draws, and stays once shown", () => {
    const dg = code("src/pages/home/DashboardGuest.tsx");
    expect(dg).toContain('const endExpected = view === "list" && feedReady && !isError && phase === "ready"');
    expect(dg).toContain("footer={footerNow || footerShown}");
    expect(dg).toContain("useEffect(() => { if (footerNow) setFooterShown(true); }, [footerNow]);");
  });
});

describe("the item page's words", () => {
  it("its real button is 'Buy now', for a guest and a member", () => {
    expect(code("src/lib/i18n/enGuest.ts")).toContain('"g.buyNow": "Buy now",');
    expect(code("src/lib/i18n/enDeclutter.ts")).toContain('"decl.buy.now": "Buy now",');
    expect(code("src/components/declutter/DeclutterGuest.tsx")).toContain('gw("g.buyNow")');
  });
});
