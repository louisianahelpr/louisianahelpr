// @mutate src/components/sections/browseHeaderSpacing.ts | export const COMPACT_TOP_ROW = "app-top-bar flex items-center gap-1 pt-2 pb-0.5"; | export const COMPACT_TOP_ROW = "app-top-bar flex items-center gap-1 pt-2 pb-2";
// @mutate src/components/declutter/DeclutterBrowseEmpty.tsx | <div className={BROWSE_EMPTY_SLOT} data-browse-empty-slot=""> | <div data-browse-empty-slot="">
/**
 * OWNER 11-12 (iPhone screenshots of Jobs and Declutter Browse, both empty):
 * 1. Both Browses have ONE layout: search + filter, tabs (no category chip row since owner 11-25: the categories are
 *    in Filters, src/test/phoneCompactBrowse1125.test.tsx), then the shared empty state (BrowseEmptyState) in the same slot (BROWSE_EMPTY_SLOT), with the same icon
 *    circle, title, subline, primary pill and quiet link (EmptyStateActions; browseEmptyActionsOneLayout).
 * 2. Tighter header rhythm, shared: search -> tabs 6px (browseHeaderSpacing).
 *    Since the compact top (owner 11-14) the search row is the top bar itself (COMPACT_TOP_ROW, its 2px under-pad).
 * 3. The Declutter tabs have no "N more" pill: one sideways strip (sectionTabsNeverCutAWord).
 * 4. The light app background is white #FFFFFF (lightGroundIsWhite, owner 2026-11-17).
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { blankComments } from "./helpers/blankNonCode";

const read = (f: string) => blankComments(readFileSync(resolve(__dirname, "../..", f), "utf8"));

describe("owner 11-12: Jobs and Declutter Browse share one layout", () => {
  it("both empty states sit in the shared slot and use the shared BrowseEmptyState", () => {
    for (const f of ["src/components/dashboard/BrowseTasksFeed.tsx", "src/components/declutter/DeclutterBrowseEmpty.tsx"]) {
      const s = read(f);
      expect({ f, slot: s.includes("<div className={BROWSE_EMPTY_SLOT} data-browse-empty-slot=\"\">") }).toEqual({ f, slot: true });
      expect({ f, shared: s.includes("<BrowseEmptyState") }).toEqual({ f, shared: true });
    }
  });
  it("the header gaps come from one file, used by the real bar and its skeletons", () => {
    const sp = read("src/components/sections/browseHeaderSpacing.ts");
    expect(sp).toContain('export const COMPACT_TOP_ROW = "app-top-bar flex items-center gap-1 pt-2 pb-0.5";');
    for (const f of ["src/components/sections/AppTopBar.tsx", "src/components/DashboardRouteSkeleton.tsx", "src/components/JobsSectionSkeleton.tsx"]) {
      // The real bar adds its `group/top` hook (owner 11-21: the opened search hides the title) after the shared gaps.
      const s = read(f);
      expect({ f, pad: s.includes("className={COMPACT_TOP_ROW}") || s.includes("className={`${COMPACT_TOP_ROW} ") }).toEqual({ f, pad: true });
    }
    expect(read("src/pages/home/Dashboard.tsx").match(/tightPanelGap/g)?.length).toBe(2);
  });
  it("the tab row has no 'more' pill or chevrons", () => {
    const tabs = read("src/components/sections/SectionTabs.tsx");
    expect(tabs).not.toMatch(/data-tabs-more-button|tabs\.nMore|data-tabs-less-button|ChevronRight/);
    expect(tabs).toContain('data-tabs-strip=""');
  });
  it("the light background token is white #FFFFFF", () => {
    expect(read("src/index.css")).toMatch(/--parchment:\s+0 0% 100%;/);
    expect(readFileSync(resolve(__dirname, "../../index.html"), "utf8")).toContain('<meta name="theme-color" content="#FFFFFF" />');
  });
});
