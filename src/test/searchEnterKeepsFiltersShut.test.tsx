/**
 * JOB-024: pressing Search (Enter) on the phone keyboard opened the Filters sheet. The Filters button sits inside
 * SectionSearchBar's <form role="search"> and had no type, so it was the form's default submit and Enter clicked it.
 * Enter now leaves the sheet shut and drops the keyboard (the field blurs), keeping the results.
 * @mutate src/components/dashboard/browseTasksToolbar/BrowseTasksActions.tsx | type="button"\n      ref={filtersButtonRef} | ref={filtersButtonRef}
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

vi.mock("@/lib/haptics", () => ({ hapticLight: () => {}, hapticMedium: () => {} }));

import { SectionSearchBar } from "@/components/sections/SectionSearchBar";
import { BrowseFiltersButton } from "@/components/dashboard/browseTasksToolbar/BrowseTasksActions";

afterEach(cleanup);

describe("Enter in the phone search field (JOB-024)", () => {
  it("does not click the Filters button and blurs the field", () => {
    const setFiltersOpen = vi.fn();
    const filters = {
      activeFilterCount: 0, searchQuery: "furniture", filtersOpen: false, searchOpen: true,
      setFiltersOpen, setSearchOpen: vi.fn(),
    };
    render(
      <MemoryRouter>
        <SectionSearchBar noun="jobs" home="/jobs" value="furniture" onChange={() => {}}
          filter={<BrowseFiltersButton filters={filters as any} />} />
      </MemoryRouter>,
    );
    const field = screen.getByRole("searchbox");
    field.focus();
    const form = screen.getByRole("search") as HTMLFormElement;
    // jsdom does not run implicit submission, so do what the browser does: click the form's default button.
    const defaultSubmit = form.querySelector<HTMLButtonElement>("button:not([type]), button[type=submit]");
    expect(defaultSubmit).toBeNull();
    fireEvent.submit(form);
    expect(setFiltersOpen).not.toHaveBeenCalled();
    expect(document.activeElement).not.toBe(field);
  });
});
