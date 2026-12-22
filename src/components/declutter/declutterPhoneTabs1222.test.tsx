/**
 * D-071 (design audit 12-21): a phone's Declutter row had six tabs in 375px. It has three (Browse, Buying, Selling);
 * a link to Free, Wanted or Deliver still opens it and shows it in the row, Wanted is a row in Browse's Filters, and
 * the header is the same height on every tab (no line of words under the open tab).
 *
 * @mutate src/components/declutter/declutterTabRow.tsx | PHONE_TABS.includes(l.value) \|\| l.value === open | true
 * @mutate src/components/declutter/declutterTabRow.tsx | \|\| l.value === open); | );
 * @mutate src/components/declutter/DeclutterHomeView.tsx | tabs={phoneTabs(tabDefs, view)} end= | tabs={tabDefs} showHint end=
 * @mutate src/components/declutter/DeclutterBrowseBar.tsx | footer={view ? <WantedRow /> : undefined} | footer={undefined}
 */
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { readFileSync } from "node:fs";

vi.mock("@/hooks/useFeature", () => ({ useFeature: () => true }));
vi.mock("@/hooks/useIsWebDesktop", () => ({ useIsWebDesktop: () => false }));

import { phoneTabs } from "./declutterTabRow";
import { DeclutterFilterSheet } from "./DeclutterBrowseBar";

const all = ["buying", "selling", "deliver", "wanted", "free"].map((value) => ({ value }));
const names = (open: string) => phoneTabs(all, open).map((l) => l.value);

describe("D-071: three Declutter tabs on a phone", () => {
  it("keeps Buying and Selling beside Browse, and adds only the page that is open", () => {
    expect(names("browse")).toEqual(["buying", "selling"]);
    expect(names("selling")).toEqual(["buying", "selling"]);
    expect(names("free")).toEqual(["buying", "selling", "free"]);
    expect(names("wanted")).toEqual(["buying", "selling", "wanted"]);
  });

  it("the phone's row uses it, with no line under the tabs", () => {
    const src = readFileSync("src/components/declutter/DeclutterHomeView.tsx", "utf8");
    expect(src).toContain("tabs={phoneTabs(tabDefs, view)} end=");
    expect(src.match(/showHint/g)).toHaveLength(1);
  });

  const sheet = (view?: { value: "list" | "map"; set: () => void }) =>
    render(
      <MemoryRouter>
        <DeclutterFilterSheet open onOpenChange={() => {}} sections={[{ key: "sort", title: "Sort by", content: <p>x</p> }]} filterCount={0} shown={3} onClearAll={() => {}} view={view} />
      </MemoryRouter>,
    );

  it("a phone member's Filters has the way to Wanted", () => {
    sheet({ value: "list", set: () => {} });
    expect(screen.getByTestId("filters-wanted-row").getAttribute("href")).toBe("/declutter?tab=wanted");
  });

  it("desktop and guests, who have the tab or no Wanted page, do not", () => {
    sheet();
    expect(screen.queryByTestId("filters-wanted-row")).toBeNull();
  });
});
