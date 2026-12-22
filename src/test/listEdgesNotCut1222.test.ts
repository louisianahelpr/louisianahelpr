/**
 * D-052 (design audit 12-21): letters and card edges cut at the sides of a list. Two causes, one rule each:
 *  1. the shared pull-to-refresh scroller clips at its own edge, so a 1px ring drawn outside a card lost its sides:
 *     it keeps 2px of side room;
 *  2. the Jobs title card and list panel draw no border, but kept a rounded corner that still clipped the first tab's
 *     underline and the first letter under it: a frame nobody sees has no corner.
 *
 * @mutate src/components/PullToRefreshWrapper.tsx | relative overflow-auto px-0.5 | relative overflow-auto
 * @mutate src/index.css | .page-title-card:has(.app-top-bar) { padding: 0 !important; border-width: 0 !important; border-radius: 0 !important; } | .page-title-card:has(.app-top-bar) { padding: 0 !important; border-width: 0 !important; }
 * @mutate src/index.css | .page-panel { border-width: 0 !important; border-radius: 0 !important; } | .page-panel { border-width: 0 !important; }
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { blankComments } from "./helpers/blankNonCode";

const read = (f: string) => readFileSync(f, "utf8");

describe("list edges are drawn whole (D-052)", () => {
  it("the shared scroller leaves room for a ring drawn outside a card", () => {
    expect(read("src/components/PullToRefreshWrapper.tsx")).toMatch(/`relative overflow-auto px-0\.5 \$\{className\}`/);
  });

  it("no list hands the scroller px-0, which would take that room back", () => {
    for (const f of ["src/components/job-card/JobListPage.tsx", "src/components/JobsSectionSkeleton.tsx", "src/pages/home/DashboardGuest.tsx"]) {
      expect(read(f), f).not.toMatch(/flex-1 min-h-0[^"`]* px-0(?![.\w])/);
    }
  });

  it("a frame with no border has no rounded corner either", () => {
    const css = blankComments(read("src/index.css"));
    const borderless = [...css.matchAll(/^([^{}\n]*(?:\.page-title-card:has\(\.(?:app-top-bar|explore-header)\)|\.app-top-bar\) \.page-panel)) \{([^}]*)\}/gm)]
      .filter((m) => /border-width: 0/.test(m[2]));
    expect(borderless.length).toBe(3);
    for (const m of borderless) expect(m[2], m[1]).toMatch(/border-radius: 0 !important/);
  });
});
