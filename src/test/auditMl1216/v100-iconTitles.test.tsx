/**
 * V-100 (visual audit 12-03): the magnifier and sliders above the job list had no words, not even on hover. Each says
 * what it is on hover (title), as the map toggle and the labelled gear beside them do.
 *
 * @mutate src/components/dashboard/browseTasksToolbar/FiltersIconButton.tsx | title={name} |
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { BrowseFiltersButton } from "@/components/dashboard/browseTasksToolbar/BrowseTasksActions";
import { FiltersIconButton } from "@/components/dashboard/browseTasksToolbar/FiltersIconButton";

afterEach(cleanup);

const filters = (activeFilterCount: number) => ({ activeFilterCount, searchQuery: "", filtersOpen: false, setFiltersOpen: vi.fn(), searchOpen: false, setSearchOpen: vi.fn() });

describe("V-100: the Jobs row's icons say what they are on hover", () => {
  it("Jobs' Filters icon has a hover title, with the count when filters are on", () => {
    const { container, rerender } = render(<BrowseFiltersButton filters={filters(0) as never} />);
    expect(container.querySelector("button")?.getAttribute("title")).toBe("Filters");
    rerender(<BrowseFiltersButton filters={filters(2) as never} />);
    expect(container.querySelector("button")?.getAttribute("title")).toBe("Filters (2 active)");
  });

  it("the shared Filters icon has a hover title", () => {
    const { container } = render(<FiltersIconButton open={false} count={0} onClick={() => {}} />);
    expect(container.querySelector("button")?.getAttribute("title")).toBe("Filters");
  });
});
