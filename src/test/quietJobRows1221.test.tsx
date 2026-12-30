/**
 * Quiet list (owner 2026-12-21, "very busy" -> the picked layout). What this holds, on the signed-out Jobs and Declutter
 * screens and the job rows everyone sees:
 *   - the header's right end is the words "Join / Log in" and nothing else;
 *   - the tab row says the count, once, and holds search then filter at its right end;
 *   - a job is a plain row: title and rust price, then one grey line of words that is never cut off;
 *   - the empty page is a title, a line and "Get job alerts", on the wide site "Post a job" before it (12-30); filters that emptied it can still be cleared;
 *   - the list ends in that same one button, then the foot row: the way to add, and "How it works";
 *   - the payment, price and Helpr sentences live in the How it works sheet, word for word.
 *
 * @mutate src/components/job/cardGeometry.ts | export const JOB_ROW_META = " | export const JOB_ROW_META = "truncate 
 * @mutate src/components/dashboard/JobQuietRow.tsx |   if (job.is_urgent) { |   if (false) {
 * @mutate src/components/dashboard/JobQuietRow.tsx |   if (job.isBoosted) parts |   if (false) parts
 * @mutate src/components/dashboard/JobQuietRow.tsx |   else if (!job.date_needed) parts |   else if (false) parts
 * @mutate src/components/sections/GuestHowItWorks.tsx | ["pub.guest.intro.jobs", "pub.how.helpr", "pub.how.held"] | ["pub.guest.intro.jobs", "pub.how.helpr"]
 * @mutate src/components/sections/GuestHowItWorks.tsx |   ...(giveawayLinkShows(isNativePlatform) ? |   ...(true ?
 * @mutate src/components/sections/GuestHowItWorks.tsx | (declutterClosed ? ["work", "hire"] : ["work", "hire", "sell"]) | ["work", "hire", "sell"]
 * @mutate src/components/sections/GuestHowItWorks.tsx | <nav aria-label={t("pub.how.linksAria")} | <nav aria-label={t("footer.help")}
 * @mutate src/lib/i18n/enPublic.ts | "pub.how.held": "Payment is held safely until the work is approved.", | "pub.how.held": "Payment is safe.",
 * @mutate src/components/sections/GuestFootRow.tsx |         onClick={() => { setAsked(true); setOpen(true); }}> |         onClick={() => { setAsked(true); }}>
 * @mutate src/components/sections/GuestListEnd.tsx | wordInLang("decl.anyDistance", "Any distance") | "Any distance"
 * @mutate src/components/sections/GuestListEnd.tsx |       <GuestAlertsButton onNotify={onNotify} />\n |
 * @mutate src/components/dashboard/GuestEmptyStateActions.tsx |   if (!wide) return <GuestAlertsButton onNotify={onNotify} />; |   if (true) return <GuestAlertsButton onNotify={onNotify} />;
 * @mutate src/components/dashboard/GuestEmptyStateActions.tsx |   if (!wide) return <GuestAlertsButton onNotify={onNotify} />;\n |
 * @mutate src/components/sections/GuestSectionSwitch.tsx | count ? `${t("nav.jobs")} (${count})` : t("nav.jobs") | t("nav.jobs")
 * @mutate src/pages/home/GuestAuthActions.tsx |       {wordInLang("g.joinOrLogIn", "Join / Log in")} |       {wordInLang("g.joinOrLogIn", "Join")}
 */
import { existsSync, readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { blankComments } from "./helpers/blankNonCode";

const sections = vi.hoisted(() => ({ open: new Set<string>(["declutter"]) as Set<string> | null, settled: true }));
vi.mock("@/components/landing/useSectionsOpen", () => ({ useSectionsOpen: () => ({ open: sections.open, settled: sections.settled, failed: false }) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/lib/i18n/saveLanguage", () => ({ saveLanguage: vi.fn(async () => {}) }));

import { GuestAlertsButton, GuestEmptyStateActions } from "@/components/dashboard/GuestEmptyStateActions";
import { JobQuietRow } from "@/components/dashboard/JobQuietRow";
import { JOB_ROW_META, JOB_ROW_TITLE } from "@/components/job/cardGeometry";
import { GuestFootRow } from "@/components/sections/GuestFootRow";
import { GuestHowItWorks } from "@/components/sections/GuestHowItWorks";
import { GuestHowItWorksSheet } from "@/components/sections/GuestHowItWorksSheet";
import { GuestListEnd } from "@/components/sections/GuestListEnd";
import { GuestSectionSwitch } from "@/components/sections/GuestSectionSwitch";
import { setGuestJobsCount } from "@/components/sections/guestJobsCount";
import { SHELL_EMPTY_HTML, shellGuestTabsHtml } from "@/lib/browseShellCards.mjs";
import { esJobsHelpr } from "@/lib/i18n/esJobsHelpr";
import { esPublic } from "@/lib/i18n/esPublic";
import { GuestAuthActions } from "@/pages/home/GuestAuthActions";

afterEach(() => { cleanup(); vi.useRealTimers(); sections.open = new Set(["declutter"]); sections.settled = true; });
const code = (p: string) => blankComments(readFileSync(p, "utf8"));
const inRouter = (ui: React.ReactNode) => render(<MemoryRouter>{ui}</MemoryRouter>);

type RowJob = Parameters<typeof JobQuietRow>[0]["job"];
const LONG_TOWN = "Natchitoches Parish Airport Industrial Community";
const row = (job: Partial<RowJob>, o: Partial<Parameters<typeof JobQuietRow>[0]> = {}) => {
  render(<JobQuietRow job={{ id: "a", title: "Haul off a couch", ...job } as RowJob} recommended={false} town={LONG_TOWN} distance={null} timeLabel="7:30 AM" expiry={null} price={<span data-price="">$70</span>} {...o} />);
  // The words a sighted person reads: no screen-reader-only text.
  const line = document.querySelector("[data-job-row-meta]")!.cloneNode(true) as Element;
  line.querySelectorAll(".sr-only").forEach((n) => n.remove());
  return line.textContent!.replace(/\s+/g, " ").trim();
};

describe("a job row", () => {
  it("is the title with its price, then town, day and time", () => {
    const line = row({ date_needed: "2032-12-30" });
    expect(line).toMatch(new RegExp(`^${LONG_TOWN} · \\w{3}, Dec 30(, 2032)? · 7:30 AM$`));
    const h = screen.getByRole("heading", { level: 2 });
    expect(h.textContent).toBe("Haul off a couch");
    expect(h.parentElement!.querySelector("[data-price]")!.textContent).toBe("$70");
    expect(document.querySelectorAll("img, svg")).toHaveLength(0);
  });

  it("never cuts a word off: neither line truncates, clamps or hides what is past its edge", () => {
    row({ date_needed: "2032-12-30" });
    for (const c of [JOB_ROW_META, JOB_ROW_TITLE]) expect(c).not.toMatch(/truncate|line-clamp|overflow-hidden|text-ellipsis/);
    expect(document.querySelectorAll(".truncate, [class*=line-clamp], .overflow-hidden")).toHaveLength(0);
    expect(document.querySelector("[data-meta-town]")!.className).toContain("break-words");
  });

  it("keeps in words what a person decides by: flexible, crew, urgent, boosted, recommended, how far, closing soon", () => {
    expect(row({}, { timeLabel: null })).toBe(`${LONG_TOWN} · Flexible`);
    cleanup();
    const line = row(
      { date_needed: "2032-12-30", is_urgent: true, is_group_job: true, helpers_needed: 3, isBoosted: true },
      { recommended: true, distance: { text: "4 mi", spoken: "4 miles away" }, expiry: { text: "2h left", soon: true } },
    );
    for (const w of ["4 mi", "3 Helprs", "Urgent", "Boosted", "Good match", "2h left"]) expect(line).toContain(` · ${w}`);
  });
});

describe("the header and the tab row", () => {
  it("the header's right end is one text link, Join / Log in, 44px tall", () => {
    const { container } = inRouter(<GuestAuthActions to="/signup" />);
    expect(container.children).toHaveLength(1);
    const join = screen.getByRole("link");
    expect(join.textContent).toBe("Join / Log in");
    expect(join.className).toMatch(/\bh-11\b/);
    expect(container.querySelector("svg, img, button")).toBeNull();
  });

  it("the count is on the tab, and nowhere else on the page", () => {
    act(() => setGuestJobsCount("4"));
    inRouter(<GuestSectionSwitch at="jobs" end={<i data-end="" />} />);
    expect(document.querySelector('[data-guest-section="jobs"]')!.textContent).toBe("Jobs (4)");
    expect(document.querySelector("[data-guest-tabs-end] [data-end]")).not.toBeNull();
    cleanup();
    act(() => setGuestJobsCount(null));
    inRouter(<GuestSectionSwitch at="jobs" />);
    expect(document.querySelector('[data-guest-section="jobs"]')!.textContent).toBe("Jobs");
    expect(shellGuestTabsHtml()).toContain(">Jobs<");
  });

  it("search comes first, then the filter, on the phone's Jobs tab row", () => {
    const dg = code("src/pages/home/DashboardGuest.tsx");
    const row = dg.slice(dg.indexOf('<GuestSectionSwitch at="jobs" end={'));
    expect(row.indexOf("<SectionSearchBar")).toBeGreaterThan(0);
    expect(row.slice(row.indexOf("<SectionSearchBar"), row.indexOf("<SectionSearchBar") + 900)).toMatch(/filter=\{\s*<BrowseFiltersButton/);
  });

  it("while Declutter's answer is out its tab holds its place; closed, Jobs and the icons stay", () => {
    sections.settled = false;
    inRouter(<GuestSectionSwitch at="jobs" end={<i data-end="" />} />);
    expect(document.querySelector('[data-guest-section-pending="declutter"]')!.className).toMatch(/\binvisible\b/);
    cleanup();
    sections.settled = true;
    sections.open = new Set();
    inRouter(<GuestSectionSwitch at="jobs" end={<i data-end="" />} />);
    expect([...document.querySelectorAll("[data-guest-section]")].map((a) => a.getAttribute("data-guest-section"))).toEqual(["jobs"]);
    expect(document.querySelector("[data-end]")).not.toBeNull();
  });
});

describe("the empty page and the end of the list", () => {
  const empty = { hasFilters: false, nearbyActive: false, nextMiles: 10, onWiden: vi.fn(), onShowAllLocations: vi.fn(), onClearFilters: vi.fn(), onNotify: vi.fn() };

  it("no jobs: one button, Get job alerts, on the page and in the server shell", () => {
    const onNotify = vi.fn();
    const { container } = render(<GuestEmptyStateActions {...empty} onNotify={onNotify} />);
    expect([...container.querySelectorAll("button, a")].map((b) => b.textContent)).toEqual(["Get job alerts"]);
    fireEvent.click(screen.getByRole("button"));
    expect(onNotify).toHaveBeenCalledTimes(1);
    expect(SHELL_EMPTY_HTML).toContain("No open jobs right now.");
    expect(SHELL_EMPTY_HTML).toContain("New jobs show up here as people post them.");
    expect(SHELL_EMPTY_HTML.match(/<button /g) ?? []).toHaveLength(1);
    expect(SHELL_EMPTY_HTML).toContain(">Get job alerts<");
  });

  // Owner 12-30 (question 30, GRO-09): the wide site shows both, Post a job first; a phone has it in the foot row in view.
  it("no jobs on the wide site: Post a job, then a quiet Get job alerts; a phone never shows it twice", () => {
    const onNotify = vi.fn();
    const seen = vi.spyOn(window, "matchMedia").mockImplementation((q: string) => ({ matches: q === "(min-width: 900px)", media: q, onchange: null, addEventListener: () => {}, removeEventListener: () => {}, addListener: () => {}, removeListener: () => {}, dispatchEvent: () => false }) as unknown as MediaQueryList);
    try {
      const { container } = inRouter(<GuestEmptyStateActions {...empty} onNotify={onNotify} />);
      expect([...container.querySelectorAll("button, a")].map((b) => b.textContent)).toEqual(["Post a job", "Get job alerts"]);
      expect(screen.getByRole("link", { name: "Post a job" }).getAttribute("href")).toBe("/post-job");
      expect(container.querySelectorAll(".btn-grad-primary")).toHaveLength(1);
      fireEvent.click(screen.getByRole("button", { name: "Get job alerts" }));
      expect(onNotify).toHaveBeenCalledTimes(1);
      expect((esJobsHelpr as Record<string, string>)["jh.empty.postJob"]).toBeTruthy();
    } finally { seen.mockRestore(); }
    cleanup();
    inRouter(<><GuestEmptyStateActions {...empty} /><GuestFootRow at="jobs" to="/post-job" label="Post a job" pinned /></>);
    expect(screen.getAllByText("Post a job")).toHaveLength(1);
  });

  it("filters that emptied the list can be cleared", () => {
    const onClearFilters = vi.fn();
    render(<GuestEmptyStateActions {...empty} hasFilters onClearFilters={onClearFilters} />);
    fireEvent.click(screen.getByRole("button", { name: /clear/i }));
    expect(onClearFilters).toHaveBeenCalledTimes(1);
  });

  const filters = (o: object = {}) => ({ nearbyApplied: false, nearbyMiles: null, setLocationFilter: vi.fn(), ...o }) as never;
  it("the list ends in the same one button, with the way to widen only while a distance is on", () => {
    const end = render(<GuestListEnd filters={filters()} onNotify={vi.fn()} />);
    expect([...end.container.querySelectorAll("button")].map((b) => b.textContent)).toEqual(["Get job alerts"]);
    expect(end.container.textContent).toBe("Get job alerts");
    const cls = end.container.querySelector("button")!.className;
    cleanup();
    expect(render(<GuestAlertsButton onNotify={vi.fn()} />).container.querySelector("button")!.className).toBe(cls);
    cleanup();
    const setLocationFilter = vi.fn();
    render(<GuestListEnd filters={filters({ nearbyApplied: true, nearbyMiles: 5, setLocationFilter })} onNotify={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Widen to 10 mi" })); // JFI-22: the next distance Filters offers
    expect(setLocationFilter).toHaveBeenCalledWith("nearby:10");
    // Both widen words come from the dictionary, so Spanish has them.
    const s = code("src/components/sections/GuestListEnd.tsx");
    expect(s).toContain('wordInLang("decl.widenTo", `Widen to ${next} mi`, { miles: next })');
    expect(s).toContain('wordInLang("decl.anyDistance", "Any distance")');
  });
});

describe("the foot row and its How it works sheet", () => {
  it("adds on the left, explains on the right; the sheet opens on the first tap", async () => {
    inRouter(<GuestFootRow at="jobs" to="/post-job" label="Post a job" pinned />);
    const foot = document.querySelector("[data-guest-foot-row]")!;
    expect([...foot.querySelectorAll("a, button")].map((e) => e.textContent)).toEqual(["Post a job", "How it works"]);
    expect(foot.querySelector("a")!.getAttribute("href")).toBe("/post-job");
    for (const e of foot.querySelectorAll("a, button")) expect(e.className).toMatch(/\bmin-h-11\b/);
    fireEvent.click(screen.getByRole("button", { name: "How it works" }));
    await waitFor(() => expect(document.querySelector("[data-guest-how]")).not.toBeNull(), { timeout: 15_000 });
    expect(screen.getByRole("dialog", { name: /How/ })).toBeTruthy();
  }, 20_000);

  it("the sheet says where it was opened from: the Declutter one leads with selling", () => {
    inRouter(<GuestHowItWorksSheet at="declutter" open onOpenChange={vi.fn()} />);
    expect(document.querySelector("[data-guest-how-sheet] [data-guest-how-side]")!.getAttribute("data-guest-how-side")).toBe("sell");
  });

  const facts = () => [...document.querySelectorAll("[data-guest-how] p")].map((p) => p.textContent);
  const sides = () => [...document.querySelectorAll("[data-guest-how-side]")].map((d) => d.getAttribute("data-guest-how-side"));

  it("Jobs: every sentence the page used to show, word for word", () => {
    inRouter(<GuestHowItWorks at="jobs" />);
    expect(facts()).toEqual([
      "Louisiana’s local marketplace.",
      "Neighbors post these jobs. Each price is what the job pays, through Louisiana Helpr.",
      "A Helpr is the neighbor who does the job.",
      "Payment is held safely until the work is approved.",
    ]);
    expect(sides()).toEqual(["work", "hire", "sell"]);
    expect([...document.querySelectorAll("[data-guest-how] dd")].map((d) => d.textContent)).toEqual([
      "Find work nearby. Get picked. Get paid when it’s done.",
      "Post what you need. Pick your Helpr. Pay safely through Louisiana Helpr.",
      "Find it or list it. Buy now or make an offer. Hand it over.",
    ]);
    expect(document.querySelector("[data-guest-how]")!.textContent).not.toMatch(/sign up/i);
    expect(document.querySelectorAll("[data-guest-how] img, [data-guest-how] svg, [data-guest-how] button")).toHaveLength(0);
  });

  it("Declutter: selling first, and its own money sentence", () => {
    inRouter(<GuestHowItWorks at="declutter" />);
    expect(sides()).toEqual(["sell", "work", "hire"]);
    expect(facts()).toEqual([
      "Louisiana’s local marketplace.",
      "Checkout is built in. The seller is paid about a day after the buyer says they got it, or two days after the handover if they don’t answer.",
      "A Helpr is the neighbor who does the job.",
    ]);
  });

  it("says nothing of selling while Declutter is closed", () => {
    sections.open = new Set();
    inRouter(<GuestHowItWorks at="jobs" />);
    expect(sides()).toEqual(["work", "hire"]);
    expect(facts()[0]).toBe("Hire help or find work in Louisiana.");
  });

  it("carries the footer's doors, each 44px; the giveaway only while it runs", () => {
    const hrefs = () => [...document.querySelectorAll("[data-guest-how-link]")].map((a) => a.getAttribute("href"));
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-15T18:00:00Z"));
    inRouter(<GuestHowItWorks at="jobs" />);
    expect(hrefs()).toEqual(["/helprs", "/help", "/safety", "/fees", "/gift-guides", "/terms", "/privacy"]);
    for (const a of document.querySelectorAll("[data-guest-how-link]")) expect(a.className).toMatch(/\bmin-h-11\b/);
    expect(document.querySelector("[data-guest-how] nav")!.getAttribute("aria-label")).toBe("Safety, fees and help");
    expect(esPublic["pub.how.linksAria"]).toBe("Seguridad, tarifas y ayuda");
    cleanup();
    vi.setSystemTime(new Date("2026-12-10T18:00:00Z"));
    inRouter(<GuestHowItWorks at="jobs" />);
    expect(hrefs()).toContain("/25days");
  });

  it("both signed-out screens wear the foot row, and the floating + is gone from them", () => {
    expect(code("src/pages/home/DashboardGuest.tsx").match(/<GuestFootRow at="jobs"/g)).toHaveLength(2);
    expect(code("src/components/declutter/DeclutterGuestHome.tsx")).toContain('foot={<GuestFootRow at="declutter"');
    for (const f of ["src/pages/home/DashboardGuest.tsx", "src/components/declutter/DeclutterGuestHome.tsx"]) expect(code(f), f).not.toContain("SectionCreateFab");
    expect(existsSync("src/components/sections/GuestIntro.tsx")).toBe(false);
  });
});
