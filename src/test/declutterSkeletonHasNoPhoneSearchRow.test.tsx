// @mutate src/components/declutter/DeclutterSkeletons.tsx | <div className="flex h-11 items-center gap-7 [.senior-mode_&]:h-12"> | <div className="flex h-10 items-center gap-7 [.senior-mode_&]:h-12">
import { describe, it, expect, vi } from "vitest";
import { render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { blankComments } from "@/test/helpers/blankNonCode";

vi.mock("@/hooks/useIsWebDesktop", () => ({ useIsWebDesktop: () => false }));
vi.mock("@/components/sections/SectionScreen", () => ({
  SectionScreen: ({ search, tabs, children }: { search?: React.ReactNode; tabs: React.ReactNode; children: React.ReactNode }) => (
    <div>
      <div data-slot="search">{search}</div>
      <div data-slot="tabs">{tabs}</div>
      <div data-slot="body">{children}</div>
    </div>
  ),
}));
import { DeclutterHomeSkeleton } from "@/components/declutter/DeclutterSkeletons";

/**
 * Q1695 (loading-states refresh 2026-11-03 19:40Z, bot PR #3963, 375, customer and anon): /declutter's loading
 * frame drew a phone search row under the tabs that the page did not have, so the body started 43px lower than the
 * page that replaced it ("row 672px -> 715px"). Since the quiet Jobs list (owner 2026-12-21, test updated 2026-12-22)
 * a guest's bar holds the logo and "Join / Log in" only, and the search and Filters icons sit at the right end of the
 * "Jobs | Declutter" tab row (GuestSectionSwitch's `end`): the frame draws exactly that, nothing in the bar's search
 * slot and one 44px row with two tab bones and two 44px icon bones, and no second row. A member's slot is the tab
 * row's bones (memberDeclutterEarly).
 */
describe("Q1695: /declutter's loading frame draws the page's own phone header rows, no extra search row", () => {
  it("at 375 (a guest): the bar has no search bone, and the slot under it is ONE 44px row: two tab bones, then search and Filters", () => {
    const r = render(<MemoryRouter><DeclutterHomeSkeleton /></MemoryRouter>);
    const search = r.container.querySelector("[data-slot='search']") as HTMLElement;
    expect(search.children).toHaveLength(0);
    const slot = r.container.querySelector("[data-slot='tabs']") as HTMLElement;
    expect(slot.children).toHaveLength(1);
    // The real row's box (GuestSectionSwitch): underline tabs in a 44px row over a hairline at y58 like Jobs' (no
    // -mt-2: review 12-03, one up overlapped the bar), then the magnifier and Filters, 44px each, not a pill.
    const row = slot.children[0] as HTMLElement;
    expect(row.className).not.toMatch(/-mt-\d/);
    expect(row.className).toMatch(/\bborder-b\b/);
    expect(row.children).toHaveLength(2);
    const tabs = row.children[0] as HTMLElement;
    expect(tabs.children.length).toBe(2);
    expect(tabs.className).toMatch(/\bh-11\b/);
    const icons = Array.from(row.children[1].children) as HTMLElement[];
    expect(icons.map((c) => /\bh-11\b/.test(c.className) && /\bw-11\b/.test(c.className))).toEqual([true, true]);
    expect(row.querySelector(".w-full")).toBeNull();
    expect(r.container.querySelector("[data-slot='body'] [role='status']")).not.toBeNull();
  });

  it("the real guest page puts its search at the end of the tab row, with no chip row under it (the premise above)", () => {
    const view = blankComments(readFileSync(resolve(__dirname, "../components/declutter/DeclutterBrowseView.tsx"), "utf8"));
    expect(view).toMatch(/search: \(\s*<SectionSearchBar /);
    expect(view).not.toMatch(/chips: /);
    expect(blankComments(readFileSync(resolve(__dirname, "../components/declutter/DeclutterGuestHome.tsx"), "utf8"))).toContain('<GuestSectionSwitch at="declutter" end={browse.search} />');
    expect(view).toMatch(/search=\{head\.search\}[^>]*tabs=\{head\.tabs\}/);
  });
});
