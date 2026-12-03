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
 * @mutate src/pages/home/DashboardGuest.tsx |             <GuestIntro at="jobs" />\n |
 * @mutate src/pages/home/DashboardGuest.tsx |     {!appLook && <GuestIntro at="jobs" desktop />} |
 * @mutate src/components/declutter/DeclutterGuestHome.tsx | top={<><GuestIntro at="declutter" desktop={desktop} /><DeclutterGuestBrowseJoin /></>} | top={<DeclutterGuestBrowseJoin />}
 * @mutate src/components/sections/GuestIntroLines.tsx |   jobs: "Each price is what the job pays. Tap one for details.", |   jobs: "Each price is what the job pays. Sign up to apply.",
 * @mutate src/components/sections/GuestHowItWorks.tsx |   const sides: Side[] = at === "jobs" ? (declutterClosed ? ["work", "hire"] : ["work", "hire", "sell"]) | const sides: Side[] = at === "jobs" ? ["work", "hire", "sell"]
 * @mutate src/components/sections/GuestHowItWorks.tsx |       {links && ( |       {true && (
 * @mutate src/components/sections/GuestListEnd.tsx |   return listed > 0 && readCount < GUEST_JOBS_LIMIT; |   return listed > 0;
 * @mutate src/components/sections/GuestListEnd.tsx |       {!filters.hasFilters && <GuestHowItWorks | {<GuestHowItWorks
 * @mutate src/components/sections/GuestListEnd.tsx |           onAlerts={async () => navigate(NOTIFY_SIGNUP_URL)} |           onAlerts={async () => navigate("/signup")}
 * @mutate src/pages/home/GuestBrowseHeaderRow.tsx |         {!filters.searchOpen && <SectionAddLink to="/post-job" | {!filters.searchOpen && <SectionAddLink to="/signup"
 * @mutate src/components/sections/AppTopBar.tsx | <HelprMark size="sm" emblemOnly to={backHome ? "/" : "/browse"} /> | <HelprMark size="sm" emblemOnly to="/home" />
 * @mutate src/pages/home/GuestAuthActions.tsx | text-ds-11 min-[360px]:text-ds-13 h-11 | text-ds-11 h-11
 * @mutate src/pages/home/homeDashboard/FirstJobHome.tsx |       {subtitle && <p data-checklist-subtitle="" | {false && <p data-checklist-subtitle=""
 * @mutate src/pages/home/homeDashboard/GetStartedGuide.tsx |         subtitle={t("home.gs.sub")}\n |
 * @mutate vite.config.ts | \|components[\\/]sections[\\/]GuestIntro(Lines)?\.tsx)$/; | )$/;
 * @mutate src/lib/browseShellCards.mjs | <div class="flex min-w-0 flex-1 items-center">${h}</div></div>${SHELL_GUEST_TABS_HTML}</div>` | <div class="flex min-w-0 flex-1 items-center">${h}</div></div></div>`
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
import { browseShellHtml, SHELL_GUEST_TABS_HTML } from "@/lib/browseShellCards.mjs";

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
      declutter: "Used things for sale. Buy it or make an offer.",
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
    expect(dg).toMatch(/<PullToRefreshWrapper[\s\S]*?className="flex-1 min-h-0 px-0 pt-0 pb-0"\s*>\s*(\{\s*\}\s*)?<GuestIntro at="jobs" \/>\s*\{feedList\}/);
    expect(dg).toMatch(/\{!appLook && <GuestIntro at="jobs" desktop \/>\}\s*(\{\s*\}\s*)?\{!appLook && <GuestBrowseHeaderRow/);
    expect(code("src/components/declutter/DeclutterGuestHome.tsx")).toContain('top={<><GuestIntro at="declutter" desktop={desktop} /><DeclutterGuestBrowseJoin /></>}');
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
    expect(code("src/components/GuestBrowseSkeleton.tsx")).toMatch(/data-skeleton-section-switch="" \/>\s*<GuestIntroLines at="jobs" \/>/);
    expect(code("src/components/GuestBrowseSkeleton.tsx")).toContain('<GuestIntroLines at="jobs" desktop />');
    expect(code("src/components/declutter/DeclutterSkeletons.tsx")).toContain('<GuestIntroLines at="declutter" desktop={desktop} />');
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
    expect(code("src/pages/home/GuestBrowseHeaderRow.tsx")).toMatch(/\{!filters\.searchOpen && <SectionAddLink to="\/post-job" label=\{wordInLang\("cs\.postJob", "Post a job"\)\} data-guest-post-job="" \/>\}\s*<BrowseTasksActions/);
    // Below 360px the short label ("+ Publicar" in Spanish).
    expect(code("src/pages/home/DashboardGuest.tsx")).toMatch(/<span className="min-\[360px\]:hidden">\{wordInLang\("pub\.guest\.postShort", "Post a job"\)\}<\/span>\s*<span className="hidden min-\[360px\]:inline">\{wordInLang\("cs\.postJob", "Post a job"\)\}<\/span>/);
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
    expect(dg).toContain('const GuestListEnd = lazy(() => loadModule(() => import("@/components/sections/GuestListEnd"))');
    expect(dg).toMatch(/\{!isError && !filters\.hasFilters && \(\s*<Suspense fallback=\{null\}><GuestHowItWorks at="jobs" links=\{appLook\} \/>/);
  });
});

describe("the header", () => {
  it("the guest H goes to / with backHome (phone web) and /browse in the app; the members' H is unchanged", () => {
    const bar = code("src/components/sections/AppTopBar.tsx");
    expect(bar).toMatch(/title && guestBar \? \([\s\S]*?<HelprMark size="sm" emblemOnly to=\{backHome \? "\/" : "\/browse"\} \/>/);
    expect(bar.match(/<HelprMark size="sm" emblemOnly to="\/home" \/>/g) ?? []).toHaveLength(2);
  });

  it("Join reads 13px from 360px; the gift and Join (not the wrapper) hide while search is open", () => {
    const s = code("src/pages/home/GuestAuthActions.tsx");
    expect(s).toContain('className="text-ds-11 min-[360px]:text-ds-13 h-11 px-3 font-sans font-semibold btn-press whitespace-nowrap group-has-[[data-search-open]]/top:hidden"');
    expect(s.match(/group-has-\[\[data-search-open\]\]\/top:hidden/g) ?? []).toHaveLength(2);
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
