/**
 * Owner 11-25 (phone screenshots of Jobs and Declutter, signed in and out):
 *   1. "move the category chips into the filter bc they take up too much space here" / "Same here": no category chip row
 *      on any Browse (Jobs, Declutter; member, guest, the app). Category is the FIRST section of each Filters sheet, and
 *      a category that is on stays visible as one small removable chip ("Home decor ×", "Home ×").
 *   2. "there is no way for signed out people to see the gift guides": the app's signed-out top bar carries the gift
 *      icon (to /gift-guides), with one "Join / Log in" pill (owner 11-22's phone header words) and the logo.
 *   3. "This needs polishing. They take up too much space." (signed-out Jobs list): compact job rows (40px tile, 10px
 *      above and below, ONE meta line with no calendar or clock icon, semibold title, no empty poster line on a
 *      guest card), and the guest Declutter's sign-up card is one slim line.
 *      Owner 12-21 (quiet list, DECISIONS.md) goes further: no tile, no icons, no poster; a title, a price, one grey line.
 *      The gift guides moved from the header into the "How it works" sheet, and the header keeps the words alone.
 *   4. Lead 11-25: with the chips gone, the app's signed-out Jobs bar gets the Filters icon (members' already had it).
 *
 * @mutate src/components/declutter/DeclutterFilterPanel.tsx |   sections.unshift(...sections.splice(at, 1)); |   sections.push(...sections.splice(at, 1));
 * @mutate src/components/dashboard/filterSheet/jobFilterSections.tsx |       key: "category", |       key: "category-moved",
 * @mutate src/components/declutter/DeclutterActiveFilters.tsx |   if (f.category) { |   if (f.category && false) {
 * @mutate src/components/dashboard/JobActiveFilters.tsx |   if (category) pills.push | if (category && false) pills.push
 * @mutate src/components/dashboard/JobActiveFilters.tsx | isJobCategoryGroupId(value) ? `postJob.group.${value}` : `jc.${value}` | `postJob.group.${value}`
 * @mutate src/pages/home/GuestAuthActions.tsx | text-ds-15 min-[375px]:text-ds-16 | text-ds-11 min-[375px]:text-ds-14
 * @mutate src/components/sections/GuestHowItWorks.tsx | "/gift-guides" | "/browse"
 * @mutate src/components/sections/AppTopBar.tsx |       {guestBar && ( |       {false && (
 * @mutate src/components/dashboard/JobCard.tsx |           {!isGuest && ( |           {(
 * @mutate src/components/declutter/DeclutterGuest.tsx |   if (!want) return null; |   if (false) return null;
 * @mutate src/pages/home/DashboardGuest.tsx |         filter={<BrowseFiltersButton short filters={filters} filtersButtonRef={filtersButtonRef} />} />\n    } />} |         />\n    } />}
 * @mutate src/components/job/cardGeometry.ts | export const JOB_ROW_BODY = "w-full py-4"; | export const JOB_ROW_BODY = "w-full py-6";
 * @mutate src/pages/home/Dashboard.tsx |     <JobActiveFilters filters={filters} category={filters.selectedCategory} | <JobCategoryChips value={filters.selectedCategory}
 */
import { readFileSync, existsSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { blankComments } from "./helpers/blankNonCode";
import { declutterFilterSections } from "@/components/declutter/DeclutterFilterPanel";
import { activeFilterPills } from "@/components/declutter/DeclutterActiveFilters";
import { buildJobFilterSections } from "@/components/dashboard/filterSheet/jobFilterSections";
import { JobActiveFilters } from "@/components/dashboard/JobActiveFilters";
import { setLang, ensureLangLoaded, __resetLangForTests } from "@/lib/i18n/language";
import { GuestAuthActions } from "@/pages/home/GuestAuthActions";
import { JOB_ROW_BODY } from "@/components/job/cardGeometry";
import { SHELL_CARD_CLASSES } from "@/lib/browseShellCards.mjs";
import { NO_FILTERS } from "@/lib/declutter/browseFilters";
import JobCard from "@/components/dashboard/JobCard";
import type { EnrichedJob } from "@/components/dashboard/types";
import { jobLocalDateISO } from "@/test/helpers/jobLocalDate";

vi.mock("@/hooks/useFirstPayoutFee", () => ({ useFirstPayoutFeeDollars: () => 0, useJobTakeHomeFeeDollars: () => 0, useFirstPayoutFeeCents: () => 0 }));
vi.mock("@/hooks/useMapKitJs", () => ({ useMapKitJs: () => "idle" }));
vi.mock("@/lib/haptics", () => ({ hapticLight: vi.fn() }));

afterEach(cleanup);

const code = (p: string) => blankComments(readFileSync(p, "utf8"));

/** Every Browse surface that drew (or could draw) a category chip row: members' and guests', Jobs' and Declutter's. */
const BROWSE_SURFACES = [
  "src/components/declutter/DeclutterBrowseView.tsx",
  "src/components/declutter/DeclutterHomeView.tsx",
  "src/components/declutter/DeclutterGuestHome.tsx",
  "src/pages/home/Dashboard.tsx",
  "src/pages/home/DashboardGuest.tsx",
  "src/pages/jobs/JobsSection.tsx",
  "src/components/JobsSectionSkeleton.tsx",
];

describe("1. no category chip row on Browse; Category leads Filters", () => {
  it("no Browse surface draws a category chip row (the row components are gone)", () => {
    expect(BROWSE_SURFACES.length).toBeGreaterThan(5);
    for (const f of BROWSE_SURFACES) {
      const src = code(f);
      expect(src, f).not.toMatch(/\bDeclutterCategoryChips\b|\bJobCategoryChips\b|data-chip-row|DeclutterChipBones|data-chips-bone/);
    }
    expect(existsSync("src/components/declutter/DeclutterCategoryChips.tsx")).toBe(false);
    expect(existsSync("src/components/dashboard/JobCategoryChips.tsx")).toBe(false);
  });

  it("Declutter's Filters sheet opens with Category, unfolded", () => {
    const sections = declutterFilterSections({
      filters: NO_FILTERS, onChange: () => {}, maxMiles: null, onMaxMiles: () => {},
      ask: { origin: { status: "none", zipOnFile: false }, asked: false, asking: false, canAskAgain: false, deviceNote: null, askDevice: () => {}, zip: null, guest: true } as never,
      showDrops: true,
    });
    expect(sections.length).toBeGreaterThan(4);
    expect(sections[0].key).toBe("category");
    expect(sections[0].more).toBeFalsy();
  });

  it("Jobs' Filters sheet (members and guests: one builder) opens with Category", () => {
    const sections = buildJobFilterSections({
      selectedCategory: null, setSelectedCategory: () => {}, sortBy: "newest", setSortBy: () => {},
      expiresWithin: "", setExpiresWithin: () => {}, boostedOnly: false, setBoostedOnly: () => {}, urgentOnly: false, setUrgentOnly: () => {},
      setMinBudget: () => {}, setMaxBudget: () => {}, setJobWhen: () => {}, setLocationFilter: () => {},
    });
    expect(sections.length).toBeGreaterThan(4);
    expect(sections[0].key).toBe("category");
  });

  it("a Declutter category that is on shows first as a removable chip, and Free too", () => {
    const pills = activeFilterPills({ ...NO_FILTERS, category: "home_decor", freeOnly: true }, null);
    expect(pills.map((p) => p.key)).toEqual(["category", "free"]);
    expect(pills[0].label).toBe("Home decor");
    expect(pills[0].clear({ ...NO_FILTERS, category: "home_decor" }, null).filters.category).toBeNull();
  });

  it("a Jobs category that is on shows as one removable chip, and pressing it clears it", () => {
    const clear = vi.fn();
    render(<JobActiveFilters category="home" onClearCategory={clear} />);
    fireEvent.click(screen.getByRole("button", { name: "Remove filter: Home" }));
    expect(clear).toHaveBeenCalledTimes(1);
    cleanup();
    const { container } = render(<JobActiveFilters category={null} onClearCategory={clear} />);
    expect(container.innerHTML).toBe("");
  });

  it("a single category from a /search chip (?cat=moving) is named in Spanish in Spanish, as the chip that led here was", async () => {
    render(<JobActiveFilters category="moving" onClearCategory={() => {}} />);
    expect(screen.getByRole("button", { name: "Remove filter: Moving" })).toBeTruthy();
    cleanup();
    setLang("es");
    await ensureLangLoaded();
    try {
      render(<JobActiveFilters category="moving" onClearCategory={() => {}} />);
      expect(screen.getByText("Mudanzas")).toBeTruthy();
      expect(screen.queryByText("Moving")).toBeNull();
    } finally {
      cleanup();
      __resetLangForTests();
    }
  });

  it("member Jobs Browse draws the filters-on chips where the chip row was", () => {
    expect(code("src/pages/home/Dashboard.tsx")).toMatch(/<JobActiveFilters filters=\{filters\} category=\{filters\.selectedCategory\}/);
  });
});

describe("2. the signed-out header is the logo and the words; the gift guides are in How it works", () => {
  it("the guest action is one text link, Join / Log in: no pill, no gift icon, never an icon alone", () => {
    render(<MemoryRouter><GuestAuthActions to="/auth?mode=signup" /></MemoryRouter>);
    const links = screen.getAllByRole("link");
    expect(links.map((a) => a.textContent)).toEqual(["Join / Log in"]);
    expect(links[0].getAttribute("href")).toBe("/auth?mode=signup");
    expect(links[0].querySelector("svg")).toBeNull();
    expect(links[0].className).not.toMatch(/btn-grad-primary|rounded-full|(?:^|\s)(?:max-\S+:)?hidden(?:\s|$)/);
  });

  it("its words never shrink under 15px and its target is 44px", () => {
    render(<MemoryRouter><GuestAuthActions to="/auth" /></MemoryRouter>);
    const join = screen.getByTestId("top-bar-join").className.split(/\s+/);
    expect(join).toEqual(expect.arrayContaining(["h-11", "whitespace-nowrap", "text-ds-15", "min-[375px]:text-ds-16"]));
  });

  it("AppTopBar draws it on its signed-out bar, and the sheet links the gift guides", () => {
    expect(code("src/components/sections/AppTopBar.tsx")).toMatch(/\{guestBar && \(\s*<div className="flex items-center" data-testid="top-bar-guest">\s*<GuestAuthActions /);
    expect(code("src/components/sections/GuestHowItWorks.tsx")).toContain('"/gift-guides"');
  });
});

describe("3. compact job rows and a slim guest sign-up line", () => {
  const job = {
    id: "job-1", title: "Deep clean 2 bedroom house", description: "x", category: "cleaning", budget: 120,
    location: "New Iberia, LA", parish: "Iberia", date_needed: null, start_time: null,
    created_at: new Date(Date.now() - 86_400_000).toISOString(), expires_at: new Date(Date.now() + 9 * 86_400_000).toISOString(),
    customer_id: "poster-1", is_urgent: false, urgent_fee: 0, is_group_job: false, helpers_needed: 1, is_recurring: false,
  } as unknown as EnrichedJob;

  it("the row has no tile: 16px above and below its words, and the pre-boot shell wears the same classes", () => {
    expect(JOB_ROW_BODY).toBe("w-full py-4");
    expect(SHELL_CARD_CLASSES.body).toBe(JOB_ROW_BODY);
    for (const gone of ["media", "mediaPad", "face", "chevron"]) expect(gone in SHELL_CARD_CLASSES, gone).toBe(false);
  });

  it("no row draws a photo, a poster or an icon, a member's included (they are on the job's own page)", () => {
    for (const el of [
      <JobCard key="g" job={job} variant="guest" effectiveFee={0.15} onApply={vi.fn()} onReport={vi.fn()} onSelect={vi.fn()} />,
      <JobCard key="m" job={{ ...job, posterName: "Pat" } as EnrichedJob} effectiveFee={0.15} onApply={vi.fn()} onReport={vi.fn()} onSelect={vi.fn()} />,
    ]) {
      const row = render(el).container;
      expect(row.querySelector("h2")!.textContent).toBe("Deep clean 2 bedroom house");
      expect(row.querySelector("[data-testid=job-card-media], [data-testid=job-card-poster], img, svg")).toBeNull();
      cleanup();
    }
  });

  it("the grey line says the hour as the job page does, in words with no icon", () => {
    const row = render(<JobCard job={{ ...job, date_needed: jobLocalDateISO(4), start_time: "09:00" } as EnrichedJob} variant="guest" effectiveFee={0.15} onApply={vi.fn()} onReport={vi.fn()} onSelect={vi.fn()} />).container;
    const meta = row.querySelector("[data-job-row-meta]")!;
    expect(meta.textContent).toMatch(/^New Iberia · \w{3}, \w{3} \d{1,2} · 9:00 AM$/);
    expect(meta.querySelector("svg")).toBeNull();
  });

  it("the app's signed-out Jobs bar has the Filters icon", () => {
    expect(code("src/pages/home/DashboardGuest.tsx")).toMatch(/<SectionSearchBar noun="jobs" home="\/browse" shortLabel[\s\S]{0,120}?\s+filter=\{<BrowseFiltersButton short filters=\{filters\} filtersButtonRef=\{filtersButtonRef\} \/>\}/);
  });

  // Owner 2026-11-27 ("there is a repetitive sign up"): 11-25's slim line is gone too; the top bar's "Join / Log in" is
  // the one way in. DeclutterBrowse.guest.test.tsx renders it.
  it("guest Declutter's plain visit draws no sign-up card at all", () => {
    const src = code("src/components/declutter/DeclutterGuest.tsx");
    expect(src).toMatch(/if \(!want\) return null;/);
    expect(src).not.toContain("data-guest-join-slim");
  });
});
