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
 * @mutate src/components/sections/GuestIntroLines.tsx |   jobs: "Neighbors post these jobs. Each price is what the job pays, through Helpr.", |   jobs: "Each price is what the job pays. Sign up to apply.",
 * @mutate src/components/sections/GuestHowItWorks.tsx |   const sides: Side[] = at === "jobs" ? (declutterClosed ? ["work", "hire"] : ["work", "hire", "sell"]) | const sides: Side[] = at === "jobs" ? ["work", "hire", "sell"]
 * @mutate src/components/sections/GuestHowItWorks.tsx |       {links && ( |       {true && (
 * @mutate src/components/sections/GuestListEnd.tsx |   return listed > 0 && readCount < GUEST_JOBS_LIMIT; |   return listed > 0;
 * @mutate src/components/sections/GuestListEnd.tsx |       {!filters.hasFilters && <GuestHowItWorks | {<GuestHowItWorks
 * @mutate src/components/sections/GuestListEnd.tsx |           onAlerts={async () => navigate(NOTIFY_SIGNUP_URL)} |           onAlerts={async () => navigate("/signup")}
 * @mutate src/pages/home/GuestBrowseHeaderRow.tsx |         <SectionAddLink to="/post-job" label= |         <SectionAddLink to="/signup" label=
 * @mutate src/components/sections/AppTopBar.tsx | <HelprMark size="sm" emblemOnly to={backHome ? "/" : "/browse"} className= | <HelprMark size="sm" emblemOnly to="/home" className=
 * @mutate src/pages/home/GuestAuthActions.tsx | text-ds-11 min-[360px]:text-ds-13 min-[375px]:text-ds-14 h-11 | text-ds-11 h-11
 * @mutate src/pages/home/GuestAuthActions.tsx |  min-[375px]:text-ds-14 h-11 |  h-11
 * @mutate src/pages/home/homeDashboard/ChecklistProgress.tsx |       {subtitle && <p data-checklist-subtitle="" | {false && <p data-checklist-subtitle=""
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
 * @mutate src/components/declutter/DeclutterGuestHome.tsx | after={<GuestHowItWorksLazy at="declutter" links={!siteBar} oneLine={desktop} />} | after={<GuestHowItWorksLazy at="declutter" links={!desktop} oneLine={desktop} />}
 * @mutate src/components/sections/GuestIntroLines.tsx | ${hidePriceLine && at === "jobs" ? " invisible" : ""} | ${""}
 * @mutate src/pages/home/DashboardGuest.tsx |             <GuestIntro at="jobs" hidePriceLine={hidePriceLine} /> |             <GuestIntro at="jobs" />
 * @mutate src/pages/home/DashboardGuest.tsx |   const hidePriceLine = phase === "offline-empty" \|\| (feedReady && filters.filteredJobs.length === 0); |   const hidePriceLine = false;
 * @mutate src/lib/browseShellCards.mjs |     shellPhoneTopHtml(emblem, empty) + |     shellPhoneTopHtml(emblem) +
 * @mutate src/pages/home/GuestAuthActions.tsx | whitespace-nowrap group-has-[[data-search-open]]/top:hidden" | whitespace-nowrap group-has-[[data-search-open]:focus-within]/top:hidden"
 * @mutate src/components/sections/AppTopBar.tsx | <div className={`shrink-0${guestBar ? " group-has-[[data-search-open]]/top:hidden" : ""}`} data-top-bar-back=""> | <div className="shrink-0" data-top-bar-back="">
 * @mutate src/components/sections/GuestSectionSwitch.tsx |       <div className={`${ROW} ${className} border-transparent`} data-guest-section-switch-pending=""> |       <div className={`${ROW} ${className} invisible`} aria-hidden data-guest-section-switch-pending="">
 * @mutate src/components/sections/GuestListEnd.tsx |   if (!card && filters.hasFilters) return null;\n |
 * @mutate src/pages/home/DashboardGuest.tsx |       footer={footerNow \|\| footerShown} |       footer={footerNow}
 * Visual check 12-03 (the H squashed at 320, Declutter's desktop intro under the count row, the zero-jobs screen offering
 * posting twice and the desktop price line over zero jobs):
 * @mutate src/components/sections/AppTopBar.tsx | [&_img]:shrink-0 [&_img]:object-contain${backHome ? " max-[359px]:hidden" : ""} | ${""}
 * @mutate src/lib/browseShellCards.mjs | class="helpr-emblem h-8 w-auto shrink-0 max-[359px]:hidden select-none" style="object-fit:contain" | class="helpr-emblem h-8 w-auto select-none"
 * @mutate src/components/declutter/DeclutterGuestHome.tsx |         <GuestIntro at="declutter" desktop />\n |
 * @mutate src/components/declutter/DeclutterSkeletons.tsx |           {!hasPersistedAuthToken() && <GuestIntroLines at="declutter" desktop />}\n |
 * @mutate src/components/declutter/DeclutterSkeletons.tsx | {!guestJoin && desktop && !hasPersistedAuthToken() && <div aria-hidden data-skeleton-part="results-top" />} | {null}
 * @mutate src/components/dashboard/GuestEmptyStateActions.tsx |         {wordInLang("g.notifyWorkLands", "Notify me when work lands")}\n |         {wordInLang("g.notifyWorkLands", "Notify me when work lands")} · Or hire someone for a job\n
 * @mutate src/components/sections/GuestIntroLines.tsx | {hidePriceLine && at === "jobs" ? <span className="invisible">{line}</span> : line} | {line}
 * @mutate src/pages/home/DashboardGuest.tsx |             variant={appLook && !filters.hasFilters ? "bare" : undefined}\n |
 * @mutate src/pages/home/DashboardGuest.tsx | onDeclutter={declutterClosed ? undefined : () => navigate("/declutter")} | onDeclutter={() => navigate("/declutter")}
 * @mutate src/pages/home/DashboardGuest.tsx | <span className="min-[360px]:hidden [.senior-mode_&]:!inline"> | <span className="min-[360px]:hidden">
 * @mutate src/components/sections/GuestHowItWorks.tsx | <nav aria-label={t("pub.how.linksAria")} | <nav aria-label={t("footer.help")}
 * @mutate src/components/declutter/DeclutterSkeletons.tsx | !hasPersistedAuthToken() && !guestFrame && <DeclutterGuestSwitchBones /> | !hasPersistedAuthToken() && <DeclutterGuestSwitchBones />
 * @mutate src/components/GuestBrowseSkeleton.tsx | <div className="h-11 [.senior-mode_&]:h-12" /> | <div className="h-11" />
 * @mutate src/pages/home/DashboardGuest.tsx | filters.selectedCategory && <div className="pt-2"><JobActiveFilters | filters.selectedCategory && <div><JobActiveFilters
 * Visual check 2 12-03 (one tap on Close search closes it, Spanish "Sell", the row's time ellipsis, the shell's empty
 * state, two facts on a phone, one rule above a capped list's How it works):
 * @mutate src/components/declutter/DeclutterGuestHome.tsx | <Plus aria-hidden className="h-3.5 w-3.5" />{t("decl.hv.sell")} | <Plus aria-hidden className="h-3.5 w-3.5" />{"Sell"}
 * @mutate src/components/dashboard/JobCard.tsx | <span className="font-sans truncate" data-meta-time-tail=""> | <span className="font-sans whitespace-nowrap" data-meta-time-tail="">
 * @mutate src/components/dashboard/JobCard.tsx | overflow-hidden${row ? " shrink-[999]" : ""}`}> | overflow-hidden${""}`}>
 * @mutate src/lib/browseShellCards.mjs | <span class="font-sans truncate" data-meta-time-tail=""> | <span class="font-sans whitespace-nowrap" data-meta-time-tail="">
 * @mutate src/components/sections/GuestListEnd.tsx | links={links} rule={card} /> | links={links} />
 * @mutate src/components/sections/GuestHowItWorks.tsx | className={`mt-2 ${rule ? "border-t border-border/60 " : ""}pt-4 pb-2`}> | className={`mt-2 border-t border-border/60 pt-4 pb-2`}>
 * @mutate src/components/sections/GuestHowItWorks.tsx | export function GuestHowItWorks({ at, links, oneLine = !links, rule = true } | export function GuestHowItWorks({ at, links, oneLine = true, rule = true }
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
vi.mock("@/lib/i18n/saveLanguage", () => ({ saveLanguage: vi.fn(async () => {}) }));

import { GuestIntro } from "@/components/sections/GuestIntro";
import { GUEST_INTRO_EN, GuestIntroLines } from "@/components/sections/GuestIntroLines";
import { GuestHowItWorks } from "@/components/sections/GuestHowItWorks";
import { GuestListEnd, guestListEndShowsCard } from "@/components/sections/GuestListEnd";
import { ChecklistProgress } from "@/pages/home/homeDashboard/ChecklistProgress";
import { GUEST_JOBS_LIMIT } from "@/lib/guestJobsQuery";
import { NOTIFY_SIGNUP_URL } from "@/lib/jobIntent";
import { browseShellHtml, SHELL_EMPTY_HTML, SHELL_GUEST_DESK_ROWS_HTML, SHELL_GUEST_TABS_EMPTY_HTML, SHELL_GUEST_TABS_HTML, shellWhenHtml } from "@/lib/browseShellCards.mjs";
import { GuestEmptyStateActions } from "@/components/dashboard/GuestEmptyStateActions";
import { esPublic } from "@/lib/i18n/esPublic";
import { enPublic } from "@/lib/i18n/enPublic";
import { GuestSectionSwitch } from "@/components/sections/GuestSectionSwitch";
import { SectionSearchBar } from "@/components/sections/SectionSearchBar";
import { GuestTitleRowSell } from "@/components/declutter/DeclutterGuestHome";
import { __resetLangForTests, ensureLangLoaded, setLang } from "@/lib/i18n/language";
import { useState } from "react";
import { GuestAuthActions } from "@/pages/home/GuestAuthActions";
import { esDeclutter } from "@/lib/i18n/esDeclutter";

afterEach(() => { cleanup(); sections.open = new Set(["declutter"]); sections.settled = true; });

const code = (p: string) => blankComments(readFileSync(p, "utf8"));
const inRouter = (ui: React.ReactNode) => render(<MemoryRouter>{ui}</MemoryRouter>);

describe("the two intro lines", () => {
  it("are the approved words, line 1 bold, line 2 muted; desktop is one line", () => {
    expect(GUEST_INTRO_EN).toEqual({
      lead: "Hire help, find work, or buy and sell in Louisiana.",
      leadJobsOnly: "Hire help or find work in Louisiana.",
      jobs: "Neighbors post these jobs. Each price is what the job pays, through Helpr.",
      jobsDesk: "Neighbors post these jobs. Each price is what the job pays, through Helpr.",
      leadDeclutter: "Used things for sale from Louisiana neighbors.",
      declutter: "Buy now or make an offer. Pay in the app, then pick it up or meet up.",
    });
    const { container } = render(<GuestIntro at="jobs" />);
    const ps = [...container.querySelectorAll("[data-guest-intro] p")];
    expect(ps.map((p) => p.textContent)).toEqual([GUEST_INTRO_EN.lead, GUEST_INTRO_EN.jobs]);
    expect(ps[0].className).toMatch(/\btext-ds-13 font-semibold text-foreground\b/);
    expect(ps[1].className).toMatch(/\btext-ds-13 text-muted-foreground\b/);
    cleanup();
    const d = render(<GuestIntro at="declutter" desktop />);
    expect(d.container.querySelector("p[data-guest-intro]")!.textContent).toBe(`${GUEST_INTRO_EN.leadDeclutter} ${GUEST_INTRO_EN.declutter}`);
    cleanup();
    // FTUD-221: the phone Declutter intro leads with used things for sale, not jobs.
    const ph = render(<GuestIntro at="declutter" />);
    expect([...ph.container.querySelectorAll("[data-guest-intro] p")].map((p) => p.textContent)).toEqual([GUEST_INTRO_EN.leadDeclutter, GUEST_INTRO_EN.declutter]);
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
    expect(code("src/components/declutter/DeclutterGuestHome.tsx")).toContain('top={<div className="flex flex-col gap-4 -mb-4">{!desktop && <GuestIntro at="declutter" inGapColumn />}<DeclutterGuestBrowseJoin />');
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
      "Post what you need. Pick your Helpr. Pay safely through Helpr.",
      "Find it or list it. Buy now or make an offer. Hand it over.",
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
    expect(dg).toContain('const loadGuestListEnd = () => loadModule(() => import("@/components/sections/GuestListEnd"));');
    expect(dg).toContain('const GuestListEnd = optionalLazy(() => loadGuestListEnd().then((m) => (m ? { default: m.GuestListEnd } : untilReload())), "GuestListEnd");');
    expect(dg).toMatch(/\{!isError && !filters\.hasFilters && \(\s*<div className=\{appLook \? feedBottomClass : undefined\}>\s*<Suspense fallback=\{null\}><GuestHowItWorks at="jobs" links=\{appLook\} \/>/);
  });
});

describe("the header", () => {
  it("the guest H goes to / with backHome (phone web) and /browse in the app; the members' H is unchanged", () => {
    const bar = code("src/components/sections/AppTopBar.tsx");
    expect(bar).toMatch(/title && guestBar \? \([\s\S]*?<HelprMark size="sm" emblemOnly to=\{backHome \? "\/" : "\/browse"\} className=/);
    // Fix queue Q1-12: the members' H goes through logoTo, which is still /home for anyone signed in (or holding a
    // stored session); only a signed-out visitor on the member bar goes to /.
    expect(bar.match(/<HelprMark size="sm" emblemOnly to=\{logoTo\} \/>/g) ?? []).toHaveLength(2);
    expect(bar).toContain('const logoTo = !user && !hasPersistedAuthToken() ? "/" : "/home";');
  });

  it("Join reads 13px from 360px and 14px from 375px (FTU-0156); the gift and Join hide while search is open (words in it or focus)", () => {
    const s = code("src/pages/home/GuestAuthActions.tsx");
    // Visual check 2 (12-03): focus-only hiding made Join come back on the X's pointerdown, so the X moved and the tap missed.
    // FTU-0156: 14px from 375px, like the web Navbar's Join / Log in (13px below 375 there too).
    expect(s).toContain('className="text-ds-11 min-[360px]:text-ds-13 min-[375px]:text-ds-14 h-11 px-3 font-sans font-semibold btn-press whitespace-nowrap group-has-[[data-search-open]]/top:hidden"');
    expect(s.match(/group-has-\[\[data-search-open\]\]\/top:hidden/g) ?? []).toHaveLength(2);
    expect(s).not.toContain("focus-within]/top:hidden");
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
    expect(GUEST_INTRO_EN.leadDeclutter).toBe(enPublic["pub.guest.intro.leadDeclutter"]);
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
    expect(SHELL_GUEST_TABS_EMPTY_HTML).toContain(`text-muted-foreground invisible" style="text-wrap:pretty">${GUEST_INTRO_EN.jobs}<`);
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
    expect(g).toContain('after={<GuestHowItWorksLazy at="declutter" links={!siteBar} oneLine={desktop} />}');
    expect(g).not.toMatch(/<Suspense fallback=\{null\}><GuestHowItWorksLazy/);
  });

  it("the back arrow hides on a guest bar while search is open; the pending tab row still shows + Post a job", () => {
    expect(code("src/components/sections/AppTopBar.tsx")).toContain('<div className={`shrink-0${guestBar ? " group-has-[[data-search-open]]/top:hidden" : ""}`} data-top-bar-back="">');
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
    const props = { hasFilters: false, nearbyActive: false, nextMiles: 10, onWiden: vi.fn(), onShowAllLocations: vi.fn(), onClearFilters: vi.fn(), onNotify: vi.fn() };
    render(<GuestEmptyStateActions {...props} onDeclutter={vi.fn()} />);
    expect(screen.getByText("Browse used items for sale (Declutter)")).toBeTruthy();
    cleanup();
    render(<GuestEmptyStateActions {...props} />);
    expect(screen.queryByText("Browse used items for sale (Declutter)")).toBeNull();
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
    const img = /<img [^>]*class="helpr-emblem[^>]*>/.exec(top)?.[0] ?? "";
    expect(img).toMatch(/\bshrink-0\b/);
    // object-contain as an inline style (same declaration), so /browse's inlined CSS stays under its cap.
    expect(img).toContain('style="object-fit:contain"');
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

  it("zero jobs offers posting once: the tab row's / count row's + Post a job, never 'Or hire someone' (visual check 2)", () => {
    expect(code("src/pages/home/DashboardGuest.tsx")).not.toContain("onHire=");
    const props = { hasFilters: false, nearbyActive: false, nextMiles: 10, onWiden: vi.fn(), onShowAllLocations: vi.fn(), onClearFilters: vi.fn(), onNotify: vi.fn(), onDeclutter: vi.fn() };
    const { container } = render(<GuestEmptyStateActions {...props} />);
    expect(container.textContent).not.toContain("hire someone");
    expect(screen.getByText("Notify me when work lands")).toBeTruthy();
    expect(container.querySelectorAll("button")).toHaveLength(2);
    // Desktop's way in stays: "+ Post a job" in the count row, to /post-job.
    expect(code("src/pages/home/GuestBrowseHeaderRow.tsx")).toContain('<SectionAddLink to="/post-job" label={wordInLang("cs.postJob", "Post a job")}');
  });

  it("desktop zero jobs holds the price line invisible (box kept), as the phone does", () => {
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

// Visual check 2 12-03 (lead, built branch @d51542c1d9): the items the second visual check left open.
describe("visual check 2 12-03", () => {
  it("1. Join, the gift and the back arrow hide while search is OPEN (words or focus), never on focus alone", () => {
    // Focus-only: the X's pointerdown blurred the field, Join and the arrow came back, the X jumped x249 -> x144 and
    // the tap missed; a ?q= arrival had ~37px to type in.
    for (const f of ["src/pages/home/GuestAuthActions.tsx", "src/components/sections/AppTopBar.tsx"]) expect(code(f)).not.toMatch(/data-search-open\]:focus-within\]/);
    const bar = code("src/components/sections/AppTopBar.tsx");
    expect(bar).toContain('<div className={`shrink-0${guestBar ? " group-has-[[data-search-open]]/top:hidden" : ""}`} data-top-bar-back="">');
    render(<MemoryRouter><GuestAuthActionsProbe /></MemoryRouter>);
    for (const id of ["top-bar-join", "top-bar-gift-guides"]) expect(screen.getByTestId(id).className.split(/\s+/)).toContain("group-has-[[data-search-open]]/top:hidden");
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

  it("2. the title-row Sell reads Spanish once es.ts lands, though its module loaded in English", async () => {
    try {
      setLang("es");
      await ensureLangLoaded();
      inRouter(<GuestTitleRowSell />);
      expect(document.querySelector("[data-guest-sell]")!.textContent).toBe(esDeclutterSell());
      expect(esDeclutterSell()).toBe("Vender");
    } finally {
      __resetLangForTests();
    }
    expect(code("src/components/declutter/DeclutterGuestHome.tsx")).not.toMatch(/^const \w+ = \(\s*</m);
  });

  it("3. a row's time keeps the clock whole and ends ' · Flexible' in an ellipsis; the town gives first (page and shell)", () => {
    const html = shellWhenHtml({ date_needed: "2032-12-05", start_time: "13:00", is_flexible_schedule: true });
    expect(html).toContain('<span data-meta-time="true" class="min-w-0 flex items-center gap-1">');
    expect(html).toContain('<span class="font-sans whitespace-nowrap">1 PM</span><span class="font-sans truncate" data-meta-time-tail=""> · Flexible</span>');
    expect(html).toContain('<span class="inline-flex items-center min-w-0 gap-x-2.5">');
    // A time alone is one unbroken label, as before.
    expect(shellWhenHtml({ date_needed: "2032-12-05", start_time: "09:00" })).toContain('<span class="font-sans whitespace-nowrap">9 AM</span></span>');
    const card = code("src/components/dashboard/JobCard.tsx");
    expect(card).toContain('<span className="font-sans truncate" data-meta-time-tail="">{rowTime.slice(rowTimeSplit)}</span>');
    expect(card).toContain('<span className={`flex items-center gap-1 min-w-[3.625rem] overflow-hidden${row ? " shrink-[999]" : ""}`}>');
    const row = { id: "j1", title: "Wrap gifts", category: "errands", budget: 35, location: "Baton Rouge, LA", status: "open", created_at: "2026-12-02T00:00:00Z" };
    expect(browseShellHtml([row], Date.parse("2026-12-03T00:00:00Z"))).toContain('<span class="flex items-center gap-1 min-w-[3.625rem] overflow-hidden shrink-[999]">');
  });

  it("4. the server-drawn empty state is the client's: no 'Or hire someone for a job'", () => {
    expect(SHELL_EMPTY_HTML).not.toContain("hire someone");
    expect(SHELL_EMPTY_HTML).toContain(">Notify me when work lands<");
    expect(SHELL_EMPTY_HTML.match(/<button /g) ?? []).toHaveLength(2);
  });

  it("5. Declutter's line 2 names the item page's real button: 'Buy now' (en), 'Compre ya' beside 'Comprar ahora' (es)", () => {
    expect(GUEST_INTRO_EN.declutter).toBe("Buy now or make an offer. Pay in the app, then pick it up or meet up.");
    expect(enPublic["pub.guest.intro.declutter"]).toBe(GUEST_INTRO_EN.declutter);
    expect(esPublic["pub.guest.intro.declutter"]).toBe("Compre ya o haga una oferta. Pague en la app y luego recójalo o encuéntrense.");
    // The guest item page's button and the member's both say exactly "Buy now".
    expect(code("src/lib/i18n/enGuest.ts")).toContain('"g.buyNow": "Buy now",');
    expect(code("src/lib/i18n/enDeclutter.ts")).toContain('"decl.buy.now": "Buy now",');
    expect(code("src/components/declutter/DeclutterGuest.tsx")).toContain('gw("g.buyNow")');
  });

  it("6a. How it works: two facts are two <p> on a phone (phone-web Declutter too), one line on desktop", () => {
    inRouter(<GuestHowItWorks at="declutter" links={false} oneLine={false} />);
    expect([...document.querySelectorAll("[data-guest-how] > p")].map((p) => p.textContent)).toEqual([
      "Checkout is built in. The seller is paid once the buyer says they got it.",
      "A Helpr is the neighbor who does the job.",
    ]);
    cleanup();
    inRouter(<GuestHowItWorks at="declutter" links={false} oneLine />);
    expect(document.querySelectorAll("[data-guest-how] > p")).toHaveLength(1);
    cleanup();
    // Jobs keeps its default: two <p> with links (the app look), one line without (desktop).
    inRouter(<GuestHowItWorks at="jobs" links />);
    expect(document.querySelectorAll("[data-guest-how] > p")).toHaveLength(2);
    expect(code("src/components/declutter/DeclutterGuestHome.tsx")).toContain('after={<GuestHowItWorksLazy at="declutter" links={!siteBar} oneLine={desktop} />}');
  });

  it("6b. a capped list (no end card) draws one rule above How it works: the last row's own border", () => {
    const f = (n: number) => ({ filteredJobs: Array.from({ length: n }, (_, i) => ({ id: `j${i}` })), nearbyApplied: false, nearbyMiles: null, activeFilterCount: 0, hasFilters: false, setLocationFilter: vi.fn() }) as never;
    const mount = (n: number, read: number) => render(<QueryClientProvider client={new QueryClient()}><MemoryRouter><GuestListEnd filters={f(n)} readCount={read} links /></MemoryRouter></QueryClientProvider>);
    mount(GUEST_JOBS_LIMIT, GUEST_JOBS_LIMIT);
    expect(document.querySelector("[data-guest-how]")!.className).not.toMatch(/\bborder-t\b/);
    cleanup();
    // Under the cap the end card sits between the last row and How it works, so its rule stays.
    mount(2, 2);
    expect(screen.getByText("That's every open job for now.")).toBeTruthy();
    expect(document.querySelector("[data-guest-how]")!.className).toMatch(/\bborder-t border-border\/60\b/);
  });
});

function GuestAuthActionsProbe() {
  return <GuestAuthActions onSignup={vi.fn()} />;
}
function esDeclutterSell(): string {
  return esDeclutter["decl.hv.sell"];
}
