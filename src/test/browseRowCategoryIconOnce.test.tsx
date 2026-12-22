/**
 * Owner 2026-11-17: a Browse job ROW showed its category icon twice, in the thumbnail tile and again on its place line.
 * Owner 2026-12-21 (Quiet list): a row shows neither the tile nor the category; the job's own page names it. The map
 * pin card keeps its one category label with its one icon, and the raw-HTML shell draws what the row draws.
 * A short list also sat ~80px above the footer (PublicHeaderPage pb-16 plus the feed's pb-4): the page pads pb-4.
 *
 * @mutate src/components/dashboard/JobQuietRow.tsx | data-meta-town="">{town}</span> | data-meta-town=""><svg />{town}</span>
 * @mutate src/components/job/JobCategoryTab.tsx |       {icon && ( |       {true && (
 * @mutate src/pages/home/DashboardGuest.tsx |       bottomPaddingClassName="pb-4" |       bottomPaddingClassName="pb-16"
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { render } from "@testing-library/react";
import { JobCategoryTab } from "@/components/job/JobCategoryTab";
import { blankComments } from "./helpers/blankNonCode";

const src = (p: string) => blankComments(readFileSync(p, "utf8"));

describe("a Browse row names its category without repeating the tile's icon", () => {
  it("JobCategoryTab draws the icon by default and none with icon={false}", () => {
    const on = render(<JobCategoryTab category="cleaning" />);
    expect(on.container.querySelectorAll("svg").length).toBe(1);
    on.unmount();
    const off = render(<JobCategoryTab category="cleaning" icon={false} />);
    expect(off.container.querySelectorAll("svg").length).toBe(0);
    expect(off.container.textContent).toMatch(/clean/i);
  });

  it("the feed row draws no category and no icon at all; the map card keeps the one label with its icon", () => {
    expect(src("src/components/dashboard/JobCard.tsx").match(/<JobCategoryTab [^>]*\/>/g)).toEqual(["<JobCategoryTab category={job.category} flexible />"]);
    const row = src("src/components/dashboard/JobQuietRow.tsx");
    expect(row).toContain("data-job-row-meta");
    expect(row).not.toMatch(/<svg|lucide-react|CategoryIcon|JobCategoryTab/);
  });

  it("the raw-HTML shell's cards name no category either, and the page pads pb-4 under a short list", () => {
    const shell = src("src/lib/browseShellCards.mjs");
    expect(shell).not.toMatch(/catLabel|jobCategoryTint/);
    expect(src("src/pages/home/DashboardGuest.tsx")).toContain('bottomPaddingClassName="pb-4"');
    expect(shell).toContain('<div class="px-5 sm:px-8 lg:px-12 pb-4"><div class="mx-auto page-measure">');
  });
});
