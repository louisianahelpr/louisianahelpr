import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// OPS-4 (2026-11-23): the prod core-loop canary was red because searchFeed only looked for the magnifier inside
// [data-feed-strip]; on a phone it is the title-bar button, outside the strip.
// Q1816 core-loop-canary (2026-11-29, runs 46110015383..46344085087): still red at "browse" because the phone title-bar
// magnifier is SectionSearchBar's SearchIconButton, which carries data-search-icon, never data-search-trigger (that
// one is the desktop cluster's, BrowseTasksActions). The trigger must match both markers.
const src = readFileSync("e2e/feedSearch.ts", "utf8");
const line = src.split("\n").find((l) => /const trigger = /.test(l)) ?? "";
const iconButton = readFileSync("src/components/ui/SearchIconButton.tsx", "utf8");
const sectionBar = readFileSync("src/components/sections/SectionSearchBar.tsx", "utf8");

describe("e2e searchFeed finds the phone Jobs magnifier", () => {
  // @mutate e2e/feedSearch.ts | page.locator(':is([data-search-trigger], [data-search-icon])[aria-label="Search jobs"]') | page.locator("[data-feed-strip] :is([data-search-trigger], [data-search-icon])")
  it("the trigger is not scoped to the desktop feed strip", () => {
    expect(src.length).toBeGreaterThan(200); // floor
    expect(line).toMatch(/\[aria-label="Search jobs"\]/);
    expect(line).not.toMatch(/data-feed-strip/);
  });
  // @mutate e2e/feedSearch.ts | :is([data-search-trigger], [data-search-icon])[aria-label="Search jobs"]').filter({ visible: true }).first(); | :is([data-search-trigger], [data-search-icon])[aria-label="Search jobs"]').first();
  it("only a visible trigger is pressed", () => {
    expect(line).toMatch(/filter\(\{ visible: true \}\)/);
  });
  // @mutate e2e/feedSearch.ts | ':is([data-search-trigger], [data-search-icon])[aria-label="Search jobs"]' | '[data-search-trigger][aria-label="Search jobs"]'
  it("matches the phone magnifier's own marker as well as the desktop one", () => {
    // The phone Jobs header's search is SectionSearchBar's SearchIconButton, and that button's marker is data-search-icon.
    expect(sectionBar).toMatch(/<SearchIconButton\b/);
    expect(iconButton).toMatch(/data-search-icon=""/);
    expect(line).toMatch(/\[data-search-icon\]/);
    expect(line).toMatch(/\[data-search-trigger\]/);
  });
});
