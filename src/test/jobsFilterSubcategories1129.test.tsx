/**
 * Jobs Browse filter: sub-categories under the group chips (owner pop-up 2026-11-29, polish audit 11-27 #29,
 * "Sub-categories under chips"). The chips said Home / Yard / Moving & errands / Trades while the rows say Cleaning /
 * Handyman / Errands, so it was unclear which chip finds "Handyman". Tapping a group that holds more than one category
 * opens that group's categories underneath, from Post a job's own list (JOB_CATEGORY_GROUPS items, its screen 1b), and
 * picking one filters to that one category. Rows are not touched (owner's one-line row).
 *
 * Read through the sheet's own section builder (buildJobFilterSections), the production mount on the signed-in feed
 * and the signed-out /browse board alike.
 *
 * @mutate src/components/dashboard/JobFilters.tsx |   const openGroup = JOB_CATEGORY_GROUPS.find((g) => g.id === openGroupId && g.items.length > 1) ?? null; |   const openGroup = null as (typeof JOB_CATEGORY_GROUPS)[number] \| null;
 * @mutate src/components/dashboard/JobFilters.tsx | onClick={() => pick(on ? openGroup.id : it.value)} | onClick={() => pick(openGroup.id)}
 * @mutate src/components/dashboard/JobFilters.tsx | isJobCategoryGroupId(selectedCategory) ? selectedCategory : jobCategoryGroupOf(selectedCategory); | isJobCategoryGroupId(selectedCategory) ? selectedCategory : null;
 * @mutate src/components/dashboard/JobFilters.tsx |           {openGroup.items.map((it) => { |           {openGroup.items.slice(1).map((it) => {
 */
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";

vi.mock("@/hooks/useIsWebDesktop", () => ({ useIsWebDesktop: () => false }));

import { buildJobFilterSections } from "@/components/dashboard/filterSheet/jobFilterSections";
import { JOB_CATEGORY_GROUPS, categoryFilterMatches } from "@/lib/jobCategoryGroups";

function sheet(selected: string | null, set = vi.fn()) {
  const noop = () => {};
  const section = buildJobFilterSections({
    selectedCategory: selected, setSelectedCategory: set, sortBy: "smart", setSortBy: noop,
    minBudget: "", setMinBudget: noop, maxBudget: "", setMaxBudget: noop,
    jobWhen: "", setJobWhen: noop, expiresWithin: "", setExpiresWithin: noop,
    boostedOnly: false, setBoostedOnly: noop, urgentOnly: false, setUrgentOnly: noop,
  }).find((x) => x.key === "category")!;
  const view = render(<>{section.content}</>);
  const groups = within(screen.getByRole("group", { name: "Filter by category" })).getAllByRole("button");
  const subRow = view.container.querySelector<HTMLElement>("[data-category-subs]");
  const subs = subRow ? within(subRow).getAllByRole("button") : [];
  return { set, groups, subRow, subs, view };
}

const pressed = (els: HTMLElement[]) => els.filter((b) => b.getAttribute("aria-pressed") === "true");
const words = (els: HTMLElement[]) => els.map((b) => b.textContent?.trim());
const MULTI = JOB_CATEGORY_GROUPS.filter((g) => g.items.length > 1);
const SINGLE = JOB_CATEGORY_GROUPS.filter((g) => g.items.length === 1);

describe("Jobs filter: a group chip opens its sub-categories (owner 11-29, #29)", () => {
  it("nothing is open while no category is picked", () => {
    const { subRow } = sheet(null);
    expect(subRow).toBeNull();
  });

  it("every multi-category group opens exactly Post a job's categories for it, after an 'All' chip", () => {
    expect(MULTI.map((g) => g.id)).toEqual(expect.arrayContaining(["home", "moving_errands", "trades"]));
    let total = 0;
    for (const g of MULTI) {
      const { subRow, subs, groups, view } = sheet(g.id);
      expect(subRow, g.id).not.toBeNull();
      expect(subRow!.getAttribute("data-category-subs")).toBe(g.id);
      expect(words(subs), g.id).toEqual(["All", ...g.items.map((it) => it.label)]);
      expect(words(pressed(subs)), g.id).toEqual(["All"]);
      expect(pressed(groups).map((b) => b.getAttribute("data-category-group")), g.id).toEqual([g.id]);
      total += subs.length - 1;
      view.unmount();
    }
    expect(total).toBeGreaterThan(15);
  });

  it("a one-category group (Yard, Pets...) opens nothing: the group is the category", () => {
    expect(SINGLE.length).toBeGreaterThan(2);
    for (const g of SINGLE) {
      const { subRow, view } = sheet(g.id);
      expect(subRow, g.id).toBeNull();
      view.unmount();
    }
  });

  it("picking a sub-category filters to that one category", () => {
    const set = vi.fn();
    const { subs } = sheet("home", set);
    fireEvent.click(subs.find((b) => b.textContent?.trim() === "Handyman")!);
    expect(set).toHaveBeenLastCalledWith("handyman");
    expect(categoryFilterMatches("handyman", "handyman")).toBe(true);
    expect(categoryFilterMatches("handyman", "cleaning")).toBe(false);
  });

  it("with a sub-category on, its group stays lit and open, no extra legacy chip; tap it again for the whole group, tap the group to clear", () => {
    const set = vi.fn();
    const { groups, subs } = sheet("handyman", set);
    expect(pressed(groups).map((b) => b.getAttribute("data-category-group"))).toEqual(["home"]);
    expect(groups).toHaveLength(JOB_CATEGORY_GROUPS.length);
    expect(words(pressed(subs))).toEqual(["Handyman"]);
    fireEvent.click(pressed(subs)[0]);
    expect(set).toHaveBeenLastCalledWith("home");
    fireEvent.click(pressed(groups)[0]);
    expect(set).toHaveBeenLastCalledWith(null);
  });

  it("'All' goes back to the whole group", () => {
    const set = vi.fn();
    const { subs } = sheet("plumbing", set);
    fireEvent.click(subs.find((b) => b.textContent?.trim() === "All")!);
    expect(set).toHaveBeenLastCalledWith("trades");
  });
});
