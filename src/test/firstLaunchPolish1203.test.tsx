/**
 * First launch 12-03 (owner, from a screenshot of the signed-out first screen: "full detailed design audit, like the
 * chips for jobs and declutter take up too much space... polish and do whatever you think is best"; spec "Design spec -
 * first launch.md"). What this holds:
 *   - the two intro lines on guest /browse (app look and desktop) and guest Declutter, in these exact words, never
 *     "Sign up"; the server shell and the chunk skeletons draw the same rows;
 *   - "+ Post a job" to /post-job at the end of the phone tab row and in the desktop count row;
 *   - the text "How it works": three sides, the sell side gone while Declutter is closed, the Safety / Fees / Help row
 *     only when asked, no img / svg / button;
 *   - the end card under the guest read's cap and not at GUEST_JOBS_LIMIT, its alerts to NOTIFY_SIGNUP_URL;
 *   - the guest H goes to "/" with backHome and "/browse" otherwise (the members' H unchanged);
 *   - Join 13px from 360px, gift and Join hidden while search is open;
 *   - ChecklistProgress draws its subtitle only when given, and Get started gives it.
 *
 * @mutate src/pages/home/DashboardGuest.tsx |             <GuestIntro at="jobs" hidePriceLine={hidePriceLine} />\n |
 * @mutate src/pages/home/DashboardGuest.tsx |     {!appLook && <GuestIntro at="jobs" desktop hidePriceLine={hidePriceLine} />} |
 * @mutate src/components/declutter/DeclutterGuestHome.tsx | {!desktop && <GuestIntro at="declutter" inGapColumn />}<DeclutterGuestBrowseJoin /> | <DeclutterGuestBrowseJoin />
 * @mutate src/components/sections/GuestIntroLines.tsx |   jobs: "Each price is what the job pays. Tap one for details.", |   jobs: "Each price is what the job pays. Sign up to apply.",
 * @mutate src/components/sections/GuestHowItWorks.tsx |   const sides: Side[] = at === "jobs" ? (declutterClosed ? ["work", "hire"] : ["work", "hire", "sell"]) | const sides: Side[] = at === "jobs" ? ["work", "hire", "sell"]
 * @mutate src/components/sections/GuestHowItWorks.tsx |       {links && ( |       {true && (
 * @mutate src/components/sections/GuestListEnd.tsx |   return listed > 0 && readCount < GUEST_JOBS_LIMIT; |   return listed > 0;
 * @mutate src/components/sections/GuestListEnd.tsx |       {!filters.hasFilters && <GuestHowItWorks | {<GuestHowItWorks
 * @mutate src/components/sections/GuestListEnd.tsx |           onAlerts={async () => navigate(NOTIFY_SIGNUP_URL)} |           onAlerts={async () => navigate("/signup")}
 * @mutate src/pages/home/GuestBrowseHeaderRow.tsx |         <SectionAddLink to="/post-job" label= |         <SectionAddLink to="/signup" label=
 * @mutate src/components/sections/AppTopBar.tsx | <HelprMark size="sm" emblemOnly to={backHome ? "/" : "/browse"} className= | <HelprMark size="sm" emblemOnly to="/home" className=
 * @mutate src/pages/home/GuestAuthActions.tsx | text-ds-11 min-[360px]:text-ds-13 h-11 | text-ds-11 h-11
 * @mutate src/pages/home/homeDashboard/FirstJobHome.tsx |       {subtitle && <p data-checklist-subtitle="" | {false && <p data-checklist-subtitle=""
 * @mutate src/pages/home/homeDashboard/GetStartedGuide.tsx |         subtitle={t("home.gs.sub")}\n |
 * @mutate vite.config.ts | \|components[\\/]sections[\\/]GuestIntro(Lines)?\.tsx)$/; | )$/;
 * @mutate src/lib/browseShellCards.mjs | <div class="flex min-w-0 flex-1 items-center">${h}</div></div>${empty ? SHELL_GUEST_TABS_EMPTY_HTML : SHELL_GUEST_TABS_HTML}</div>` | <div class="flex min-w-0 flex-1 items-center">${h}</div></div></div>`
 * Review fixes 12-03 (the row clipped and the Declutter row over the bar, the map-view footer, Declutter's "How it works"
 * on searches, the intro's language, skeleton/shell geometry, the zero-jobs bottom clearance, Spanish widen words, the
 * selected tab's no-op, the copy kept equal to the dictionary):
 * @mutate src/pages/home/DashboardGuest.tsx |         tightPanelGap\n |
 * @mutate src/pages/home/DashboardGuest.tsx | {appLook && <GuestSectionSwitch at="jobs" end= | {appLook && <GuestSectionSwitch at="jobs" className="-mt-2" end=
 * @mutate src/components/declutter/DeclutterGuestHome.tsx | <GuestSectionSwitch at="declutter" end={guestSell(true)} /> | <GuestSectionSwitch at="declutter" className="-mt-2" end={guestSell(true)} />
 * @mutate src/pages/home/DashboardGuest.tsx | const endExpected = view === "list" && feedReady | const endExpected = feedReady
 * @mutate src/components/declutter/DeclutterBrowseView.tsx | after={itemsPhase !== "offline-empty" && !searched ? after : undefined} | after={after}
 * @mutate src/components/sections/GuestIntro.tsx |   useLanguage();\n |
 * @mutate src/components/GuestBrowseSkeleton.tsx | px-4 pt-0.5"> | px-4 pt-4">
 * @mutate src/pages/home/DashboardGuest.tsx | <div className={appLook ? feedBottomClass : undefined}> | <div>
 * @mutate src/lib/browseShellCards.mjs | <div class="mx-auto page-measure">${SHELL_GUEST_DESK_ROWS_HTML}` | <div class="mx-auto page-measure">`
 * @mutate src/lib/browseShellCards.mjs | border-b border-border/60 mt-1"> | border-b border-border/60 mt-1.5">
 * @mutate src/components/sections/GuestListEnd.tsx | wordInLang("decl.anyDistance", "Any distance") | "Any distance"
 * @mutate src/components/sections/GuestSectionSwitch.tsx |               onClick={sel ? (e) => e.preventDefault() : undefined}\n |
 * @mutate src/components/sections/GuestIntroLines.tsx | inGapColumn ? "pt-1 -mb-2" : "py-2" | "py-2"
 * @mutate src/components/declutter/DeclutterGuestHome.tsx | top={<div className="flex flex-col gap-4 -mb-4"> | top={<div className="flex flex-col gap-4">
 * Second review 12-03 (optional lazies, one Suspense on Declutter, the price line, focus-only hides, Spanish/Bigger text):
 * @mutate src/pages/home/DashboardGuest.tsx | const GuestListEnd = optionalLazy( | const GuestListEnd = lazy(
 * @mutate src/components/declutter/DeclutterGuestHome.tsx | const GuestHowItWorksLazy = optionalLazy( | const GuestHowItWorksLazy = lazy(
 * @mutate src/components/declutter/DeclutterGuestHome.tsx | after={<GuestHowItWorksLazy at="declutter" links={!siteBar} />} | after={<GuestHowItWorksLazy at="declutter" links={!desktop} />}
 * @mutate src/components/sections/GuestIntroLines.tsx | ${hidePriceLine && at === "jobs" ? " invisible" : ""} | ${""}
 * @mutate src/pages/home/DashboardGuest.tsx |             <GuestIntro at="jobs" hidePriceLine={hidePriceLine} /> |             <GuestIntro at="jobs" />
 * @mutate src/pages/home/DashboardGuest.tsx |   const hidePriceLine = phase === "offline-empty" \|\| (feedReady && filters.filteredJobs.length === 0); |   const hidePriceLine = false;
 * @mutate src/lib/browseShellCards.mjs |     shellPhoneTopHtml(emblem, empty) + |     shellPhoneTopHtml(emblem) +
 * @mutate src/pages/home/GuestAuthActions.tsx | whitespace-nowrap group-has-[[data-search-open]:focus-within]/top:hidden" | whitespace-nowrap group-has-[[data-search-open]]/top:hidden"
 * @mutate src/components/sections/AppTopBar.tsx | <div className={`shrink-0${guestBar ? " group-has-[[data-search-open]:focus-within]/top:hidden" : ""}`} data-top-bar-back=""> | <div className="shrink-0" data-top-bar-back="">
 * @mutate src/components/sections/GuestSectionSwitch.tsx |       <div className={`${ROW} ${className} border-transparent`} data-guest-section-switch-pending=""> |       <div className={`${ROW} ${className} invisible`} aria-hidden data-guest-section-switch-pending="">
 * @mutate src/components/sections/GuestListEnd.tsx |   if (!card && filters.hasFilters) return null;\n |
 * @mutate src/pages/home/DashboardGuest.tsx |       footer={footerNow \|\| footerShown} |       footer={footerNow}
 * Visual check 12-03 (the H squashed at 320, Declutter's desktop intro under the count row, the zero-jobs screen offering
 * posting twice and the desktop price line over zero jobs):
 * @mutate src/components/sections/AppTopBar.tsx | [&_img]:shrink-0 [&_img]:object-contain${backHome ? " max-[359px]:hidden" : ""} | ${""}
 * @mutate src/lib/browseShellCards.mjs | class="helpr-emblem h-8 w-auto shrink-0 object-contain max-[359px]:hidden select-none" | class="helpr-emblem h-8 w-auto select-none"
 * @mutate src/components/declutter/DeclutterGuestHome.tsx |         <GuestIntro at="declutter" desktop />\n |
 * @mutate src/components/declutter/DeclutterSkeletons.tsx |           {!hasPersistedAuthToken() && <GuestIntroLines at="declutter" desktop />}\n |
 * @mutate src/components/declutter/DeclutterSkeletons.tsx | {!guestJoin && desktop && !hasPersistedAuthToken() && <div aria-hidden data-skeleton-part="results-top" />} | {null}
 * @mutate src/pages/home/DashboardGuest.tsx | onHire={appLook ? undefined : () => navigate("/post-job")} | onHire={() => navigate("/post-job")}
 * @mutate src/components/dashboard/GuestEmptyStateActions.tsx |       {onHire && ( |       {true && (
 * @mutate src/components/sections/GuestIntroLines.tsx | {hidePriceLine && at === "jobs" ? <span className="invisible">{line}</span> : line} | {line}
 * @mutate src/pages/home/DashboardGuest.tsx |             variant={appLook && !filters.hasFilters ? "bare" : undefined}\n |
 * @mutate src/pages/home/DashboardGuest.tsx | onDeclutter={declutterClosed ? undefined : () => navigate("/declutter")} | onDeclutter={() => navigate("/declutter")}
 * @mutate src/pages/home/DashboardGuest.tsx | <span className="min-[360px]:hidden [.senior-mode_&]:!inline"> | <span className="min-[360px]:hidden">
 * @mutate src/components/sections/GuestHowItWorks.tsx | <nav aria-label={t("pub.how.linksAria")} | <nav aria-label={t("footer.help")}
 * @mutate src/components/declutter/DeclutterSkeletons.tsx | !hasPersistedAuthToken() && !guestFrame && <DeclutterGuestSwitchBones /> | !hasPersistedAuthToken() && <DeclutterGuestSwitchBones />
 * @mutate src/components/GuestBrowseSkeleton.tsx | <div className="h-11 [.senior-mode_&]:h-12" /> | <div className="h-11" />
 * @mutate src/pages/home/DashboardGuest.tsx | filters.selectedCategory && <div className="pt-2"><JobActiveFilters | filters.selectedCategory && <div><JobActiveFilters
 */
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { blankComments } from "./helpers/blankNonCode";

const sections = vi.hoisted(() => ({ open: new Set<string>(["declutter"]) as Set<string> | null, settled: true }));
vi.mock("@/components/landing/useSectionsOpen", () => ({ useSectionsOpen: () => ({ open: sections.open, settled: sections.settled, failed: false }) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));

import { GuestIntro } from "@/components/sections/GuestIntro";
import { GUEST_INTRO_EN, GuestIntroLines } from "@/components/sections/GuestIntroLines";
import { GuestHowItWorks } from "@/components/sections/GuestHowItWorks";
import { GuestListEnd, guestListEndShowsCard } from "@/components/sections/GuestListEnd";
import { ChecklistProgress } from "@/pages/home/homeDashboard/FirstJobHome";
import { GUEST_JOBS_LIMIT } from "@/lib/guestJobsQuery";
import { NOTIFY_SIGNUP_URL } from "@/lib/jobIntent";
import { browseShellHtml, SHELL_GUEST_DESK_ROWS_HTML, SHELL_GUEST_TABS_EMPTY_HTML, SHELL_GUEST_TABS_HTML } from "@/lib/browseShellCards.mjs";
import { GuestEmptyStateActions } from "@/components/dashboard/GuestEmptyStateActions";
import { esPublic } from "@/lib/i18n/esPublic";
import { enPublic } from "@/lib/i18n/enPublic";
import { GuestSectionSwitch } from "@/components/sections/GuestSectionSwitch";

afterEach(() => { cleanup(); sections.open = new Set(["declutter"]); sections.settled = true; });

const code = (p: string) => blankComments(readFileSync(p, "utf8"));
const inRouter = (ui: React.ReactNode) => render(<MemoryRouter>{ui}</MemoryRouter>);

describe("the two intro lines", () => {
  it("are the approved words, line 1 bold, line 2 muted; desktop is one line", () => {
    expect(GUEST_INTRO_EN).toEqual({
      lead: "Hire help, find work, or buy and sell in Louisiana.",
      leadJobsOnly: "Hire help or find work in Louisiana.",
      jobs: "Each price is what the job pays. Tap one for details.",
      jobsDesk: "Each price is what the job pays.",
      declutter: "Used things for sale. Buy now or make an offer.",
    });
    const { container } = render(<GuestIntro at="jobs" />);
    const ps = [...container.querySelectorAll("[data-guest-intro] p")];
    expect(ps.map((p) => p.textContent)).toEqual([GUEST_INTRO_EN.lead, GUEST_INTRO_EN.jobs]);
    expect(ps[0].className).toMatch(/\btext-ds-13 font-semibold text-foreground\b/);
    expect(ps[1].className).toMatch(/\btext-ds-13 text-muted-foreground\b/);
    cleanup();
    const d = render(<GuestIntro at="declutter" desktop />);
    expect(d.container.querySelector("p[data-guest-intro]")!.textContent).toBe(`${GUEST_INTRO_EN.lead} ${GUEST_INTRO_EN.declutter}`);
  });

  it("drop 'buy and sell' while Declutter is closed, never while the answer is out", () => {
    sections.open = new Set();
    render(<GuestIntro at="jobs" />);
    expect(screen.getByText(GUEST_INTRO_EN.leadJobsOnly)).toBeTruthy();
    cleanup();
    sections.settled = false;
    render(<GuestIntro at="jobs" />);
    expect(screen.getByText(GUEST_INTRO_EN.lead)).toBeTruthy();
  });

  it("sit in guest /browse (app look inside the scrolling list, desktop above the count row) and guest Declutter", () => {
    const dg = code("src/pages/home/DashboardGuest.tsx");
    expect(dg).toMatch(/<PullToRefreshWrapper[\s\S]*?className="flex-1 min-h-0 px-0 pt-0 pb-0"\s*>\s*(\{\s*\}\s*)?<GuestIntro at="jobs" hidePriceLine=\{hidePriceLine\} \/>\s*\{feedList\}/);
    expect(dg).toMatch(/\{!appLook && <GuestIntro at="jobs" desktop hidePriceLine=\{hidePriceLine\} \/>\}\s*(\{\s*\}\s*)?\{!appLook && <GuestBrowseHeaderRow/);
    expect(code("src/components/declutter/DeclutterGuestHome.tsx")).toContain('top={<div className="flex flex-col gap-4 -mb-4">{!desktop && <GuestIntro at="declutter" inGapColumn />}<DeclutterGuestBrowseJoin /></div>}');
  });

  it("are in the server shell (after the app bar, before the first card) and the loading frames", () => {
    expect(SHELL_GUEST_TABS_HTML).toContain(`>${GUEST_INTRO_EN.lead}<`);
    expect(SHELL_GUEST_TABS_HTML).toContain(`>${GUEST_INTRO_EN.jobs}<`);
    expect(SHELL_GUEST_TABS_HTML).toMatch(/section-tab-selected">Jobs</);
    expect(SHELL_GUEST_TABS_HTML).toContain("Post a job</span>");
    const row = { id: "j1", title: "Help move furniture", category: "moving", budget: 71, location: "New Orleans, LA", status: "open", created_at: "2026-12-02T00:00:00Z" };
    const html = browseShellHtml([row, { ...row, id: "j2" }], Date.parse("2026-12-03T00:00:00Z"));
    expect(html.length).toBeGreaterThan(1000);
    const at = html.indexOf(SHELL_GUEST_TABS_HTML);
    expect(at).toBeGreaterThan(html.indexOf('class="app-top-bar'));
    expect(at).toBeLessThan(html.indexOf("data-feed-card"));
    expect(code("src/components/GuestBrowseSkeleton.tsx")).toMatch(/data-skeleton-section-switch=""><div className="h-11 \[\.senior-mode_&\]:h-12" \/><\/div>\s*<GuestIntroLines at="jobs" \/>/);
    expect(code("src/components/GuestBrowseSkeleton.tsx")).toContain('<GuestIntroLines at="jobs" desktop />');
    expect(code("src/components/declutter/DeclutterSkeletons.tsx")).toContain('!hasPersistedAuthToken() && !desktop && <GuestIntroLines at="declutter" inGapColumn />');
  });

  it("never say Sign up", () => {
    for (const f of ["src/components/sections/GuestIntroLines.tsx", "src/components/sections/GuestHowItWorks.tsx"]) {
      expect(code(f), f).not.toMatch(/sign up/i);
    }
    const { container } = inRouter(<><GuestIntroLines at="jobs" /><GuestHowItWorks at="jobs" links /></>);
    expect(container.textContent!.length).toBeGreaterThan(100);
    expect(container.textContent).not.toMatch(/sign up/i);
  });
});

describe('"+ Post a job"', () => {
  it("ends the phone tab row and the desktop count row, to /post-job", () => {
    expect(code("src/pages/home/DashboardGuest.tsx")).toContain('end={<SectionAddLink to="/post-job" label={postJobLabel} data-guest-post-job="" />}');
    // Review 12-03: while search is open it hides below 1024px only (a held search no longer takes the way in away).
    expect(code("src/pages/home/GuestBrowseHeaderRow.tsx")).toMatch(/<SectionAddLink to="\/post-job" label=\{wordInLang\("cs\.postJob", "Post a job"\)\} className=\{filters\.searchOpen \? "hidden lg:inline-flex" : ""\} data-guest-post-job="" \/>\s*<BrowseTasksActions/);
    // Below 360px, and with Bigger text at every width, the short label ("+ Publicar" in Spanish).
    expect(code("src/pages/home/DashboardGuest.tsx")).toMatch(/<span className="min-\[360px\]:hidden \[\.senior-mode_&\]:!inline">\{wordInLang\("pub\.guest\.postShort", "Post a job"\)\}<\/span>\s*<span className="hidden min-\[360px\]:inline \[\.senior-mode_&\]:!hidden">\{wordInLang\("cs\.postJob", "Post a job"\)\}<\/span>/);
  });
});

describe('the text "How it works"', () => {
  const sides = () => [...document.querySelectorAll("[data-guest-how-side]")].map((d) => d.getAttribute("data-guest-how-side"));

  it("Jobs: work, hire, sell, each the three landing step titles; the facts; links only when asked", () => {
    inRouter(<GuestHowItWorks at="jobs" links />);
    expect(sides()).toEqual(["work", "hire", "sell"]);
    const dds = [...document.querySelectorAll("[data-guest-how] dd")].map((d) => d.textContent);
    expect(dds).toEqual([
      "Find work nearby. Get picked. Get paid when it’s done.",
      "Post what you need. Pick your Helpr. Pay when it’s done.",
      "List it in a minute. Neighbors buy or offer. Hand it over, get paid.",
    ]);
    expect(screen.getByText("Buy or sell on Declutter")).toBeTruthy();
    expect(screen.getByText("A Helpr is the neighbor who does the job.")).toBeTruthy();
    expect(screen.getByText("Payment is held safely until the work is approved.")).toBeTruthy();
    const links = [...document.querySelectorAll<HTMLAnchorElement>("[data-guest-how-link]")];
    expect(links.map((a) => a.getAttribute("href"))).toEqual(["/safety", "/fees", "/help"]);
    for (const a of links) expect(a.className).toMatch(/\bmin-h-11\b/);
    cleanup();
    inRouter(<GuestHowItWorks at="jobs" links={false} />);
    expect(document.querySelectorAll("[data-guest-how-link]")).toHaveLength(0);
    expect(screen.getByText("A Helpr is the neighbor who does the job. Payment is held safely until the work is approved.")).toBeTruthy();
  });

  it("Declutter: sell first, then work and hire; its money line", () => {
    inRouter(<GuestHowItWorks at="declutter" links />);
    expect(sides()).toEqual(["sell", "work", "hire"]);
    expect(screen.getByText("Checkout is built in. The seller is paid once the buyer says they got it.")).toBeTruthy();
  });

  it("no sell side while Declutter is closed", () => {
    sections.open = new Set();
    inRouter(<GuestHowItWorks at="jobs" links />);
    expect(sides()).toEqual(["work", "hire"]);
  });

  it("text only: no img, svg or button", () => {
    const { container } = inRouter(<GuestHowItWorks at="jobs" links />);
    const how = container.querySelector("[data-guest-how]")!;
    expect(how.textContent!.length).toBeGreaterThan(100);
    expect(how.querySelectorAll("img, svg, button")).toHaveLength(0);
  });
});

describe("the end of a short guest list", () => {
  function filters(o: { n?: number; hasFilters?: boolean } = {}) {
    return {
      filteredJobs: Array.from({ length: o.n ?? 2 }, (_, i) => ({ id: `j${i}` })),
      nearbyApplied: false,
      nearbyMiles: null,
      activeFilterCount: o.hasFilters ? 1 : 0,
      hasFilters: !!o.hasFilters,
      setLocationFilter: vi.fn(),
    } as never;
  }
  function Where() {
    return <span data-testid="where">{useLocation().pathname + useLocation().search}</span>;
  }
  const mount = (ui: React.ReactNode) =>
    render(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter initialEntries={["/browse"]}>{ui}<Routes><Route path="*" element={<Where />} /></Routes></MemoryRouter>
      </QueryClientProvider>,
    );

  it("the end card says every open job only under the cap, then How it works", () => {
    expect(guestListEndShowsCard(2, 2)).toBe(true);
    expect(guestListEndShowsCard(2, GUEST_JOBS_LIMIT - 1)).toBe(true);
    expect(guestListEndShowsCard(40, GUEST_JOBS_LIMIT)).toBe(false);
    expect(guestListEndShowsCard(0, 0)).toBe(false);
    mount(<GuestListEnd filters={filters()} readCount={2} links />);
    expect(screen.getByText("That's every open job for now.")).toBeTruthy();
    expect(document.querySelector("[data-guest-how]")).not.toBeNull();
    expect(document.querySelector("[data-guest-list-end]")!.className).toMatch(/\bcol-span-full\b/);
    cleanup();
    mount(<GuestListEnd filters={filters({ n: GUEST_JOBS_LIMIT })} readCount={GUEST_JOBS_LIMIT} links />);
    expect(screen.queryByText("That's every open job for now.")).toBeNull();
    expect(document.querySelector("[data-guest-how]")).not.toBeNull();
  });

  it("Turn on alerts goes to the sign-up page with reason=notify", async () => {
    mount(<GuestListEnd filters={filters()} readCount={2} links />);
    fireEvent.click(screen.getByRole("button", { name: /Turn on alerts/ }));
    await vi.waitFor(() => expect(screen.getByTestId("where").textContent).toBe(NOTIFY_SIGNUP_URL));
    expect(NOTIFY_SIGNUP_URL).toContain("reason=notify");
  });

  it("no How it works while a search or filter is on", () => {
    mount(<GuestListEnd filters={filters({ hasFilters: true })} readCount={2} links />);
    expect(document.querySelector("[data-guest-how]")).toBeNull();
  });

  it("is lazy (out of the first-screen chunk), and zero jobs with no filter gets How it works too", () => {
    const dg = code("src/pages/home/DashboardGuest.tsx");
    expect(dg).not.toMatch(/import \{[^}]*\bGuestListEnd\b|import \{[^}]*\bGuestHowItWorks\b/);
    expect(dg).toContain('const loadGuestListEnd = () => import("@/components/sections/GuestListEnd");');
    expect(dg).toContain('const GuestListEnd = optionalLazy(() => loadGuestListEnd().then((m) => ({ default: m.GuestListEnd })), "GuestListEnd");');
    expect(dg).toMatch(/\{!isError && !filters\.hasFilters && \(\s*<div className=\{appLook \? feedBottomClass : undefined\}>\s*<Suspense fallback=\{null\}><GuestHowItWorks at="jobs" links=\{appLook\} \/>/);
  });
});

describe("the header", () => {
  it("the guest H goes to / with backHome (phone web) and /browse in the app; the members' H is unchanged", () => {
    const bar = code("src/components/sections/AppTopBar.tsx");
    expect(bar).toMatch(/title && guestBar \? \([\s\S]*?<HelprMark size="sm" emblemOnly to=\{backHome \? "\/" : "\/browse"\} className=/);
    expect(bar.match(/<HelprMark size="sm" emblemOnly to="\/home" \/>/g) ?? []).toHaveLength(2);
  });

  it("Join reads 13px from 360px; the gift hides while search is open, Join only while the field has focus", () => {
    const s = code("src/pages/home/GuestAuthActions.tsx");
    // Review 12-03: a ?q= arrival (field open, unfocused) or a dismissed keyboard keeps "Join / Log in" on screen.
    expect(s).toContain('className="text-ds-11 min-[360px]:text-ds-13 h-11 px-3 font-sans font-semibold btn-press whitespace-nowrap group-has-[[data-search-open]:focus-within]/top:hidden"');
    expect(s.match(/group-has-\[\[data-search-open\]\]\/top:hidden/g) ?? []).toHaveLength(1);
    expect(s.match(/group-has-\[\[data-search-open\]:focus-within\]\/top:hidden/g) ?? []).toHaveLength(1);
  });
});

describe("nothing slow: the intro rides outside the guest-browse chunk group", () => {
  it("BROWSE_GROUP_SKIPS names GuestIntro and GuestIntroLines (in the group, /declutter/item/:id went 393 -> 421 KB gz)", () => {
    const vite = readFileSync("vite.config.ts", "utf8");
    const skips = /const BROWSE_GROUP_SKIPS = (\/.*\/);/.exec(vite)?.[1];
    expect(skips).toBeTruthy();
    const skip = new Function(`return ${skips}`)() as RegExp;
    expect(skip.test("/r/src/components/sections/GuestIntroLines.tsx")).toBe(true);
    expect(skip.test("/r/src/components/sections/GuestIntro.tsx")).toBe(true);
    expect(skip.test("/r/src/components/sections/GuestHowItWorks.tsx")).toBe(false);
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

describe("review fixes 12-03", () => {
  it("the copy inlined for the first paint is the dictionary's, and the phone shell carries both lines", () => {
    expect(GUEST_INTRO_EN.lead).toBe(enPublic["pub.guest.intro.lead"]);
    expect(GUEST_INTRO_EN.leadJobsOnly).toBe(enPublic["pub.guest.intro.leadJobsOnly"]);
    expect(GUEST_INTRO_EN.jobs).toBe(enPublic["pub.guest.intro.jobs"]);
    expect(GUEST_INTRO_EN.jobsDesk).toBe(enPublic["pub.guest.intro.jobsDesk"]);
    expect(GUEST_INTRO_EN.declutter).toBe(enPublic["pub.guest.intro.declutter"]);
    expect(SHELL_GUEST_TABS_HTML).toContain(GUEST_INTRO_EN.jobs);
  });

  it("both tab rows sit at y58 with nothing clipped: the scaffold's 4px gap, no -mt-2 on either row or its bones", () => {
    const dg = code("src/pages/home/DashboardGuest.tsx");
    expect(dg).toMatch(/<PageScaffold\s+maxWidth="narrow"\s+animate\s+tightGutter\s+tightPanelGap\s/);
    expect(dg).toContain('{appLook && <GuestSectionSwitch at="jobs" end={<SectionAddLink');
    expect(code("src/components/declutter/DeclutterGuestHome.tsx")).toContain('tabs: siteBar ? undefined : <GuestSectionSwitch at="declutter" end={guestSell(true)} />,');
    for (const f of ["src/pages/home/DashboardGuest.tsx", "src/components/declutter/DeclutterGuestHome.tsx", "src/components/declutter/DeclutterSkeletons.tsx", "src/components/GuestBrowseSkeleton.tsx"]) {
      expect(code(f), f).not.toMatch(/-mt-2/);
    }
    // The shell's row: 54px bar + mt-1 = y58.
    expect(SHELL_GUEST_TABS_HTML).toContain('border-b border-border/60 mt-1">');
    // The chunk skeleton: h-14 (56) + pt-0.5 = 58, the row 44 + its 1px hairline, then the intro, then the bones (no gap).
    const sk = code("src/components/GuestBrowseSkeleton.tsx");
    expect(sk).toMatch(/<div className="mx-auto w-full max-w-3xl lg:max-w-5xl px-4 pt-0\.5">\s*<div className="invisible flex items-center border-b border-border\/60" aria-hidden data-skeleton-section-switch=""><div className="h-11 \[\.senior-mode_&\]:h-12" \/><\/div>\s*<GuestIntroLines at="jobs" \/>\s*(\{\s*\}\s*)?<div className="space-y-list">/);
    expect(sk).not.toMatch(/pt-4 space-y-4/);
  });

  it("the desktop footer does not wait for a list end the map view never draws", () => {
    expect(code("src/pages/home/DashboardGuest.tsx")).toContain('const endExpected = view === "list" && feedReady && !isError && phase === "ready"');
  });

  it("Declutter's How it works: not on a search, filter or offline screen", () => {
    expect(code("src/components/declutter/DeclutterBrowseView.tsx")).toContain('{!preview && <DeclutterBrowseEnd after={itemsPhase !== "offline-empty" && !searched ? after : undefined} gap={rows.length === 0 ? "column" : "stack"} />}');
    expect(code("src/components/declutter/DeclutterBrowseView.tsx")).not.toMatch(/\{!preview && after\}/);
  });

  it("the intro follows the language itself (its Declutter parent does not re-render on a switch)", () => {
    const s = code("src/components/sections/GuestIntro.tsx");
    expect(s).toContain('import { useLanguage } from "@/lib/i18n/language";');
    expect(s).toMatch(/export function GuestIntro\([^)]*\)[^{]*\{\s*useLanguage\(\);/);
  });

  it("in a gap column the intro draws no space of its own under it (Declutter page and skeleton alike)", () => {
    const { container } = render(<GuestIntroLines at="declutter" inGapColumn />);
    expect(container.querySelector("[data-guest-intro]")!.className).toBe("pt-1 -mb-2");
    cleanup();
    const d = render(<GuestIntroLines at="declutter" desktop inGapColumn />);
    expect(d.container.querySelector("p[data-guest-intro]")!.className).not.toMatch(/\bmb-3\b/);
    cleanup();
    const j = render(<GuestIntroLines at="jobs" />);
    expect(j.container.querySelector("[data-guest-intro]")!.className).toBe("py-2");
  });

  it("the desktop server shell holds the intro and the count row above the cards", () => {
    expect(SHELL_GUEST_DESK_ROWS_HTML).toContain(`<span class="font-semibold text-foreground">${GUEST_INTRO_EN.lead}</span> ${GUEST_INTRO_EN.jobsDesk}</p>`);
    expect(SHELL_GUEST_DESK_ROWS_HTML).toMatch(/^<div class="hidden min-\[900px\]:block"><p data-shell-guest-intro-desk="" class="mb-3 text-ds-15 text-muted-foreground">/);
    expect(SHELL_GUEST_DESK_ROWS_HTML).toContain('<div class="mb-3 flex min-h-11 items-center invisible"></div></div>');
    const row = { id: "j1", title: "Help move furniture", category: "moving", budget: 71, location: "New Orleans, LA", status: "open", created_at: "2026-12-02T00:00:00Z" };
    const html = browseShellHtml([row], Date.parse("2026-12-03T00:00:00Z"));
    const at = html.indexOf(SHELL_GUEST_DESK_ROWS_HTML);
    expect(at).toBeGreaterThan(html.indexOf("<h1"));
    expect(at).toBeLessThan(html.indexOf("data-feed-card"));
  });

  it("the guest end card's widen words come from the dictionary (Spanish has them)", () => {
    const s = code("src/components/sections/GuestListEnd.tsx");
    expect(s).toContain('wordInLang("decl.widenTo", `Widen to ${next} mi`, { miles: next })');
    expect(s).toContain('wordInLang("decl.anyDistance", "Any distance")');
    expect(s).not.toMatch(/: "Any distance"\}/);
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

describe("second review 12-03", () => {
  it("line 2 (prices) is held invisible, box kept, while no job is listed: page, and the server shell over its empty state", () => {
    const { container } = render(<GuestIntro at="jobs" hidePriceLine />);
    const ps = [...container.querySelectorAll("[data-guest-intro] p")];
    expect(ps).toHaveLength(2);
    expect(ps[1].className).toMatch(/\binvisible\b/);
    expect(ps[1].textContent).toBe(GUEST_INTRO_EN.jobs);
    expect(ps[0].className).not.toMatch(/\binvisible\b/);
    cleanup();
    // Declutter's line stays true with no items, so it is never hidden.
    const d = render(<GuestIntro at="declutter" hidePriceLine />);
    expect(d.container.querySelector(".invisible")).toBeNull();
    expect(code("src/pages/home/DashboardGuest.tsx")).toContain('const hidePriceLine = phase === "offline-empty" || (feedReady && filters.filteredJobs.length === 0);');
    expect(SHELL_GUEST_TABS_EMPTY_HTML).not.toBe(SHELL_GUEST_TABS_HTML);
    expect(SHELL_GUEST_TABS_EMPTY_HTML).toContain(`[text-wrap:pretty] invisible">${GUEST_INTRO_EN.jobs}<`);
    const empty = browseShellHtml([], Date.parse("2026-12-03T00:00:00Z"));
    expect(empty).toContain("data-shell-empty");
    expect(empty).toContain(SHELL_GUEST_TABS_EMPTY_HTML);
    const row = { id: "j1", title: "Help move furniture", category: "moving", budget: 71, location: "New Orleans, LA", status: "open", created_at: "2026-12-02T00:00:00Z" };
    expect(browseShellHtml([row], Date.parse("2026-12-03T00:00:00Z"))).not.toContain(SHELL_GUEST_TABS_EMPTY_HTML);
  });

  it("the end-of-list extras and the gift banner are optional lazies (a failed load draws nothing, never the error screen)", () => {
    const dg = code("src/pages/home/DashboardGuest.tsx");
    expect(dg).toContain('const GuestHowItWorks = optionalLazy(() => import("@/components/sections/GuestHowItWorks").then((m) => ({ default: m.GuestHowItWorks })), "GuestHowItWorks");');
    expect(code("src/components/declutter/DeclutterGuestHome.tsx")).toContain('const GuestHowItWorksLazy = optionalLazy(() => import("@/components/sections/GuestHowItWorks").then((m) => ({ default: m.GuestHowItWorks })), "GuestHowItWorks");');
    expect(code("src/components/declutter/DeclutterBrowseEnd.tsx")).toContain('const GiftGuidesPromo = optionalLazy(() => import("@/components/GiftGuidesPromo"), "GiftGuidesPromo");');
    // The chunk starts once the feed is in, and the desktop footer stays once shown.
    expect(dg).toContain("useEffect(() => { if (feedReady) void loadGuestListEnd()");
    expect(dg).toContain("footer={footerNow || footerShown}");
    expect(dg).toContain("useEffect(() => { if (footerNow) setFooterShown(true); }, [footerNow]);");
  });

  it("Declutter: How it works and the gift banner reveal in one Suspense; its links only in the app (the web footer has them)", () => {
    const b = code("src/components/declutter/DeclutterBrowseEnd.tsx").replace(/\s+/g, " ");
    expect(b).toContain('<Suspense fallback={null}> {after && <div className={gap === "column" ? "-mt-4" : "!mt-2"} data-browse-after="">{after}</div>} <GiftGuidesPromo where="declutter" /> </Suspense>');
    const g = code("src/components/declutter/DeclutterGuestHome.tsx");
    expect(g).toContain('after={<GuestHowItWorksLazy at="declutter" links={!siteBar} />}');
    expect(g).not.toMatch(/<Suspense fallback=\{null\}><GuestHowItWorksLazy/);
  });

  it("the back arrow hides on a guest bar while the field has focus; the pending tab row still shows + Post a job", () => {
    expect(code("src/components/sections/AppTopBar.tsx")).toContain('<div className={`shrink-0${guestBar ? " group-has-[[data-search-open]:focus-within]/top:hidden" : ""}`} data-top-bar-back="">');
    sections.settled = false;
    inRouter(<GuestSectionSwitch at="jobs" end={<a href="/post-job" data-testid="end">Post a job</a>} />);
    const row = document.querySelector("[data-guest-section-switch-pending]")!;
    expect(row.className).not.toMatch(/\binvisible\b/);
    expect(row.hasAttribute("aria-hidden")).toBe(false);
    expect(row.className).toMatch(/\bborder-transparent\b/);
    const end = screen.getByTestId("end");
    expect(end.closest(".invisible")).toBeNull();
    expect(end.closest("[aria-hidden]")).toBeNull();
    expect(row.querySelectorAll(".invisible [data-guest-section-pending]")).toHaveLength(2);
  });

  it("a capped read with a filter on draws no empty end cell", () => {
    const f = { filteredJobs: Array.from({ length: GUEST_JOBS_LIMIT }, (_, i) => ({ id: `j${i}` })), nearbyApplied: false, nearbyMiles: null, activeFilterCount: 1, hasFilters: true, setLocationFilter: vi.fn() } as never;
    const { container } = render(<QueryClientProvider client={new QueryClient()}><MemoryRouter><GuestListEnd filters={f} readCount={GUEST_JOBS_LIMIT} links /></MemoryRouter></QueryClientProvider>);
    expect(container.querySelector("[data-guest-list-end]")).toBeNull();
    expect(GUEST_JOBS_LIMIT).toBeGreaterThan(1);
  });

  it("zero jobs: the bare empty state in the app look (no doubled bottom clearance); no Declutter link while Declutter is closed", () => {
    const dg = code("src/pages/home/DashboardGuest.tsx");
    expect(dg).toContain('variant={appLook && !filters.hasFilters ? "bare" : undefined}');
    expect(dg).toContain('onDeclutter={declutterClosed ? undefined : () => navigate("/declutter")}');
    const props = { hasFilters: false, nearbyActive: false, nextMiles: 10, onWiden: vi.fn(), onShowAllLocations: vi.fn(), onClearFilters: vi.fn(), onNotify: vi.fn(), onHire: vi.fn() };
    render(<GuestEmptyStateActions {...props} onDeclutter={vi.fn()} />);
    expect(screen.getByText("Browse Declutter while you wait")).toBeTruthy();
    cleanup();
    render(<GuestEmptyStateActions {...props} />);
    expect(screen.queryByText("Browse Declutter while you wait")).toBeNull();
    expect(screen.getByText("Notify me when work lands")).toBeTruthy();
  });

  it("the links row has its own name, in both languages", () => {
    inRouter(<GuestHowItWorks at="jobs" links />);
    expect(document.querySelector("[data-guest-how] nav")!.getAttribute("aria-label")).toBe("Safety, fees and help");
    expect(esPublic["pub.how.linksAria"]).toBe("Seguridad, tarifas y ayuda");
  });

  it("phone-web guest Declutter draws no tab-row bones; the category chip row owns its gap; Bigger text holds 48px rows", () => {
    expect(code("src/components/declutter/DeclutterSkeletons.tsx")).toContain("!hasPersistedAuthToken() && !guestFrame && <DeclutterGuestSwitchBones />");
    expect(code("src/components/declutter/DeclutterSkeletons.tsx")).toContain('<div className="flex h-11 items-center gap-5 [.senior-mode_&]:h-12">');
    expect(code("src/pages/home/DashboardGuest.tsx")).toContain('{appLook && filters.selectedCategory && <div className="pt-2"><JobActiveFilters');
  });
});

// Visual check 12-03 (~/.lh-shots/ftux-1203/first-launch-build, built branch at 375/320/1440): problems 2-4.
describe("visual check 12-03", () => {
  it("the guest H keeps its shape: never shrunk in the row, hidden below 360px beside the back arrow (page and shell)", () => {
    const bar = code("src/components/sections/AppTopBar.tsx");
    expect(bar).toContain('<HelprMark size="sm" emblemOnly to={backHome ? "/" : "/browse"} className={`[&_img]:shrink-0 [&_img]:object-contain${backHome ? " max-[359px]:hidden" : ""}`} />');
    const row = { id: "j1", title: "Help move furniture", category: "moving", budget: 71, location: "New Orleans, LA", status: "open", created_at: "2026-12-02T00:00:00Z" };
    const html = browseShellHtml([row], Date.parse("2026-12-03T00:00:00Z"), { src: "/h.webp", srcset: "/h.webp 1x" });
    const top = html.slice(html.indexOf("data-shell-phone-top"), html.indexOf('class="app-top-bar') + 2000);
    const img = /<img [^>]*class="helpr-emblem[^"]*"/.exec(top)?.[0] ?? "";
    expect(img).toMatch(/\bshrink-0\b/);
    expect(img).toMatch(/\bobject-contain\b/);
    expect(img).toContain("max-[359px]:hidden");
  });

  it("desktop Declutter's intro sits above the count row, as Jobs' does (page and loading frame); the phone keeps it in top", () => {
    const home = code("src/components/declutter/DeclutterGuestHome.tsx");
    const intro = home.indexOf('<GuestIntro at="declutter" desktop />');
    expect(intro).toBeGreaterThan(0);
    expect(intro).toBeLessThan(home.indexOf("data-guest-count-row"));
    expect(home).toContain('{!desktop && <GuestIntro at="declutter" inGapColumn />}');
    expect(home.match(/<GuestIntro /g) ?? []).toHaveLength(2);
    const sk = code("src/components/declutter/DeclutterSkeletons.tsx");
    expect(sk).toMatch(/tabs=\{desktop \? \(\s*<div>\s*\{!hasPersistedAuthToken\(\) && <GuestIntroLines at="declutter" desktop \/>\}\s*<Skeleton className="h-11 w-full rounded-ds-md" aria-hidden \/>/);
    expect(sk).toContain('{!guestJoin && desktop && !hasPersistedAuthToken() && <div aria-hidden data-skeleton-part="results-top" />}');
    // Jobs' desktop intro has the same 12px under it.
    const d = render(<GuestIntroLines at="declutter" desktop />);
    expect(d.container.querySelector("p[data-guest-intro]")!.className).toMatch(/\bmb-3\b/);
  });

  it("zero jobs in the app look offers posting once (the tab row's + Post a job); desktop keeps 'Or hire someone'", () => {
    expect(code("src/pages/home/DashboardGuest.tsx")).toContain('onHire={appLook ? undefined : () => navigate("/post-job")}');
    const props = { hasFilters: false, nearbyActive: false, nextMiles: 10, onWiden: vi.fn(), onShowAllLocations: vi.fn(), onClearFilters: vi.fn(), onNotify: vi.fn() };
    render(<GuestEmptyStateActions {...props} />);
    expect(screen.queryByText("Or hire someone for a job")).toBeNull();
    expect(screen.getByText("Notify me when work lands")).toBeTruthy();
    cleanup();
    const onHire = vi.fn();
    render(<GuestEmptyStateActions {...props} onHire={onHire} />);
    fireEvent.click(screen.getByText("Or hire someone for a job"));
    expect(onHire).toHaveBeenCalledTimes(1);
  });

  it("desktop zero jobs holds 'Each price is what the job pays.' invisible (box kept), as the phone does", () => {
    expect(code("src/pages/home/DashboardGuest.tsx")).toContain('{!appLook && <GuestIntro at="jobs" desktop hidePriceLine={hidePriceLine} />}');
    const hidden = render(<GuestIntroLines at="jobs" desktop hidePriceLine />);
    const span = hidden.container.querySelector("p[data-guest-intro] span.invisible");
    expect(span?.textContent).toBe(GUEST_INTRO_EN.jobsDesk);
    expect(hidden.container.querySelector("p[data-guest-intro]")!.textContent).toBe(`${GUEST_INTRO_EN.lead} ${GUEST_INTRO_EN.jobsDesk}`);
    cleanup();
    const shown = render(<GuestIntroLines at="jobs" desktop />);
    expect(shown.container.querySelector(".invisible")).toBeNull();
    cleanup();
    // Declutter's line is never held.
    const decl = render(<GuestIntroLines at="declutter" desktop hidePriceLine />);
    expect(decl.container.querySelector(".invisible")).toBeNull();
  });
});
