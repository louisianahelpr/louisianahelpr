/**
 * DEC-017 (Declutter deep audit 12-03): Filters opened on Category with all ~32 chips under 5 headings unfolded (about
 * 900px), so Sort, Distance and "Use my location" sat far below; and "Change" beside "Near you" / the miles origin only
 * opened the sheet at its top, so it felt like a button that did nothing.
 *   1. Category stays first (owner 11-25) but compact: All, Free and the five heading chips; a heading opens only its
 *      own chips (like Jobs' groups, owner 11-29); the chosen category's heading starts open.
 *   2. "Change" opens Filters scrolled to the Distance section.
 *
 * @mutate src/components/declutter/DeclutterFilterPanel.tsx |       {openGroup && ( |       {CATEGORY_GROUPS.map((openGroup) => (
 * @mutate src/components/declutter/DeclutterFilterPanel.tsx |   const [open, setOpen] = useState<CategoryGroupHeading \| null>(() => groupOf(filters.category)); |   const [open, setOpen] = useState<CategoryGroupHeading \| null>(() => null);
 * @mutate src/components/declutter/DeclutterBrowseView.tsx | closest={sortNow === "closest"} onChange={() => openFilters("distance")} /> | closest={sortNow === "closest"} onChange={() => openFilters()} />
 * @mutate src/components/declutter/DeclutterBrowseView.tsx | <DeclutterMilesOrigin ask={ask} onChange={() => openFilters("distance")} /> | <DeclutterMilesOrigin ask={ask} onChange={() => openFilters()} />
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { blankComments } from "@/test/helpers/blankNonCode";

vi.mock("@/hooks/useIsWebDesktop", () => ({ useIsWebDesktop: () => false }));

const { DeclutterCategoryChips } = await import("@/components/declutter/DeclutterFilterPanel");
const { NO_FILTERS } = await import("@/lib/declutter/browseFilters");
const { CATEGORY_GROUPS, CATEGORY_LABEL } = await import("@/lib/declutter/categoryIcons");
type Filters = typeof NO_FILTERS;

afterEach(cleanup);

const categoryChipCount = () =>
  Object.values(CATEGORY_LABEL).filter((label) => screen.queryByRole("button", { name: label })).length;

describe("DEC-017: Filters' Category is compact", () => {
  it("opens on All, Free and the five headings only; no category chip until a heading is tapped", () => {
    render(<DeclutterCategoryChips filters={NO_FILTERS} onChange={() => {}} />);
    // Inventory floor: there are still ~32 categories under 5 headings.
    expect(Object.keys(CATEGORY_LABEL).length).toBeGreaterThan(20);
    expect(CATEGORY_GROUPS.length).toBe(5);
    expect(document.querySelectorAll("[data-category-heading]").length).toBe(5);
    expect(document.querySelectorAll("[data-category-group]").length).toBe(0);
    expect(categoryChipCount()).toBe(0);
    const home = screen.getByRole("button", { name: "Home" });
    expect(home).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(home);
    expect(home).toHaveAttribute("aria-expanded", "true");
    const homeGroup = CATEGORY_GROUPS.find((g) => g.heading === "Home")!;
    expect(document.querySelectorAll("[data-category-group]").length).toBe(1);
    expect(categoryChipCount()).toBe(homeGroup.values.length);
    fireEvent.click(home);
    expect(categoryChipCount()).toBe(0);
  });

  it("the chosen category's heading starts open, pressed, with the category pressed", () => {
    const g = CATEGORY_GROUPS[1];
    const key = g.values[0];
    const picked: Filters = { ...NO_FILTERS, category: key };
    const onChange = vi.fn();
    render(<DeclutterCategoryChips filters={picked} onChange={onChange} />);
    const heading = document.querySelector(`[data-category-heading="${g.heading}"]`)!;
    expect(heading).toHaveAttribute("aria-expanded", "true");
    expect(heading).toHaveAttribute("aria-pressed", "true");
    const chip = screen.getByRole("button", { name: CATEGORY_LABEL[key] });
    expect(chip).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(chip);
    expect(onChange).toHaveBeenCalledWith({ ...picked, category: null });
  });
});

describe("DEC-017: Change opens Filters at Distance", () => {
  const src = blankComments(readFileSync(resolve(__dirname, "../components/declutter/DeclutterBrowseView.tsx"), "utf8"));
  it("Near you's and the miles origin's Change pass the distance section", () => {
    expect(src).toMatch(/<DeclutterNearYou [^>]*onChange=\{\(\) => openFilters\("distance"\)\}/);
    expect(src).toMatch(/<DeclutterMilesOrigin [^>]*onChange=\{\(\) => openFilters\("distance"\)\}/);
    // openFilters scrolls the named section into view.
    expect(src).toMatch(/const openFilters = \(section\?: string\) => \{[\s\S]{0,400}data-filter-section="\$\{section\}"[\s\S]{0,200}\.click\(\)[\s\S]{0,120}scrollIntoView/);
  });
});
