/**
 * V-043: Jobs > Posted / Working on the desktop website draws ONE line under its tabs (SectionTabs' own), and the
 * selected tab's 2px mark is whole (the strip hides anything below the tab, so a mark at -1px showed half).
 *
 * @mutate src/components/job-card/JobListPage.tsx | <div className="shrink-0 -ml-px -mt-px pb-1" data-jobs-panel-header=""> | <div className="shrink-0 -ml-px -mt-px pb-1" data-jobs-panel-header="" style={{ borderBottom: "1px solid" }}>
 * @mutate src/components/JobsSectionSkeleton.tsx | <div className="shrink-0 -ml-px -mt-px pb-1" data-jobs-panel-header=""> | <div className="shrink-0 -ml-px -mt-px pb-1 border-b" data-jobs-panel-header="">
 * @mutate src/index.css |   bottom: 0;\n  height: 2px;\n  border-radius: 2px;\n  background: hsl(var(--bark)); |   bottom: -1px;\n  height: 2px;\n  border-radius: 2px;\n  background: hsl(var(--bark));
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (p: string) => readFileSync(p, "utf8");

describe("V-043 one line under the Jobs tabs", () => {
  const PANELS = ["src/components/job-card/JobListPage.tsx", "src/components/JobsSectionSkeleton.tsx"];
  it.each(PANELS)("%s: the panel's header row has no line of its own", (file) => {
    const tag = /<div[^>]*data-jobs-panel-header=""[^>]*>/.exec(read(file))?.[0];
    expect(tag).toBeTruthy();
    expect(tag).not.toMatch(/border/i);
  });

  it("the tabs row keeps its one line, and the strip clips what hangs below a tab", () => {
    expect(PANELS.flatMap((f) => read(f).match(/data-jobs-panel-header=""/g) ?? [])).toHaveLength(2);
    const tabs = read("src/components/sections/SectionTabs.tsx");
    expect(tabs).toContain('data-testid="section-tabs" className="flex items-end gap-1 border-b');
    expect(tabs).toContain("overflow-y-hidden");
  });

  it("the selected tab's 2px mark sits inside the tab", () => {
    const rule = /\.section-tab-selected::after \{([^}]*)\}/.exec(read("src/index.css"))?.[1] ?? "";
    expect(rule).toMatch(/bottom: 0;/);
    expect(rule).toMatch(/height: 2px;/);
  });
});
