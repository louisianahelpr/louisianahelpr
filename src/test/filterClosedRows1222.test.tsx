/**
 * D-054 (design audit 12-21): Filters opened on about twenty pills at once, and "No jobs match" was the label of the
 * big green button. Each filter is one closed row now (title, the choice in effect) that opens on tap, and at zero
 * results the footer is plain text beside an outlined Clear all.
 *
 * @mutate src/components/dashboard/FilterSheet.tsx |   const section = (s: FilterSheetSection) => s.row ? | const section = (s: FilterSheetSection) => false ?
 * @mutate src/components/dashboard/filterSheet/FilterSheetFooter.tsx |   if (resultCount === 0) { |   if (resultCount === -1) {
 * @mutate src/components/declutter/DeclutterFilterPanel.tsx |       row: { value: categoryRowValue(filters) }, |
 * @mutate src/components/dashboard/filterSheet/jobFilterSections.tsx |       row: { value: t(`jh.f.sort.${sortBy}` as MsgKey) }, |
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { FilterSheet } from "@/components/dashboard/FilterSheet";
import { buildJobFilterSections } from "@/components/dashboard/filterSheet/jobFilterSections";
import { declutterFilterSections } from "@/components/declutter/DeclutterFilterPanel";
import { NO_FILTERS } from "@/lib/declutter/browseFilters";
import { MemoryRouter } from "react-router-dom";
import { __resetLangForTests, ensureLangLoaded, setLang } from "@/lib/i18n/language";

const noop = () => {};
const jobSections = (over = {}) =>
  buildJobFilterSections({
    selectedCategory: null, setSelectedCategory: noop, sortBy: "smart", setSortBy: noop,
    minBudget: "", setMinBudget: noop, maxBudget: "", setMaxBudget: noop,
    locationFilter: "", setLocationFilter: noop, jobWhen: "", setJobWhen: noop,
    expiresWithin: "", setExpiresWithin: noop, boostedOnly: false, setBoostedOnly: noop,
    urgentOnly: false, setUrgentOnly: noop, ...over,
  } as Parameters<typeof buildJobFilterSections>[0]);
const declSections = (filters = NO_FILTERS) =>
  declutterFilterSections({
    filters, onChange: noop, maxMiles: null, onMaxMiles: noop, showDrops: true,
    ask: { origin: { status: "none", zipOnFile: false }, asked: false, asking: false, askDevice: noop, guest: true } as never,
  });
type Sheet = Partial<Parameters<typeof FilterSheet>[0]>;
const show = (props: Sheet) =>
  render(<MemoryRouter><FilterSheet open onOpenChange={noop} sections={[]} activeFilterCount={0} onClearAll={noop} {...props} /></MemoryRouter>);
const row = (key: string) => document.querySelector<HTMLElement>(`[data-filter-section="${key}"] [data-filter-row]`)!;

beforeEach(() => { __resetLangForTests(); setLang("en"); });
afterEach(() => { cleanup(); __resetLangForTests(); });

describe("D-054: the filters open as closed rows", () => {
  it("Jobs: five closed rows with the choice in effect; a tap opens one", () => {
    show({ sections: jobSections({ sortBy: "newest", jobWhen: "today", locationFilter: "nearby:10" }) });
    const keys = ["category", "sort", "price", "nearby", "when"];
    for (const k of keys) expect(row(k), k).toHaveAttribute("aria-expanded", "false");
    expect(row("sort")).toHaveTextContent("Newest");
    expect(row("when")).toHaveTextContent("Today");
    expect(row("nearby")).toHaveTextContent("10 mi");
    expect(document.querySelector("[data-category-group]")).toBeNull();
    fireEvent.click(row("category"));
    expect(document.querySelectorAll("[data-category-group]").length).toBeGreaterThan(5);
  });

  it("Declutter: Category, Sort, Distance and Price are closed rows; the rest stays under More filters", () => {
    show({ sections: declSections({ ...NO_FILTERS, maxDollars: 40 }) });
    for (const k of ["category", "sort", "distance", "price"]) expect(row(k), k).toHaveAttribute("aria-expanded", "false");
    expect(row("category")).toHaveTextContent("All or Free");
    expect(row("price")).toHaveTextContent("Up to $40");
    expect(document.querySelector('[data-filter-section="condition"]')).toBeNull();
    fireEvent.click(row("category"));
    expect(screen.getByRole("button", { name: "Free" })).toBeInTheDocument();
  });

  it("the rows read Spanish", async () => {
    setLang("es"); await ensureLangLoaded();
    show({ sections: declSections({ ...NO_FILTERS, minDollars: 5 }) });
    expect(row("price")).toHaveTextContent("Desde $5");
    expect(row("category")).toHaveTextContent("Todo o gratis");
  });
});

describe("D-054: no results is text, not the green button", () => {
  it("says so in plain text with an outlined Clear all", () => {
    const onClearAll = vi.fn();
    show({ sections: jobSections(), resultCount: 0, resultNoun: ["job", "jobs"], activeFilterCount: 2, onClearAll });
    const foot = within(screen.getByTestId("filter-sheet-footer"));
    expect(foot.getByRole("status")).toHaveTextContent("No jobs match");
    const [only, ...rest] = foot.getAllByRole("button");
    expect(rest).toHaveLength(0);
    expect(only).toHaveTextContent("Clear all");
    expect(only.className).not.toContain("btn-grad-primary");
    fireEvent.click(only);
    expect(onClearAll).toHaveBeenCalledTimes(1);
  });

  it("with nothing to clear, the button closes the sheet", () => {
    const onOpenChange = vi.fn();
    show({ sections: jobSections(), resultCount: 0, activeFilterCount: 0, onOpenChange });
    fireEvent.click(within(screen.getByTestId("filter-sheet-footer")).getByRole("button", { name: "Close" }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});
