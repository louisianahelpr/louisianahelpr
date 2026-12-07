/**
 * F140 (owner UI audit 11-09): /quotes' empty state said "On Post a Job, pick Get quotes", but step 1 of Post a job
 * has no Get quotes; the choice is on the Price step (FormStep page 3, PriceModeChoice). The line names that step by
 * the stepper's own word, and the Price page is where the choice is drawn.
 *
 * V-124 (audit 12-03) replaced the step directions with a button that opens Post a job with Get quotes already picked
 * (?price=quotes, read by usePostJobForm), so the empty state no longer names a step at all: it must name none
 * wrongly, and its button must land on the Get quotes choice.
 * The path lives in src/lib/quotes/homes.ts (Q3-30 review) so the no-posts empty state (ActivityEmptyState) asks the
 * same way, without the old "Pick Get quotes on the Budget step" line.
 * @mutate src/lib/quotes/homes.ts | export const ASK_FOR_QUOTES_PATH = "/post-job?price=quotes"; | export const ASK_FOR_QUOTES_PATH = "/post-job";
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { blankComments } from "./helpers/blankNonCode";
import { en } from "@/lib/i18n/en";

const ROOT = join(__dirname, "..", "..");
const read = (p: string) => blankComments(readFileSync(join(ROOT, p), "utf8"));

describe("/quotes' empty state names the step Get quotes is on (F140)", () => {
  it("the line names the Price step by the stepper's word", () => {
    const quotes = read("src/components/quotes/JobListQuotes.tsx");
    // No step directions left to go wrong (V-124): the old "On Post a Job, pick Get quotes" line is gone.
    expect(quotes).not.toMatch(/On Post a Job,? pick Get quotes/);
    expect(en["postJob.rail.budget"]).toBe("Budget");
    // The button opens the form on the Get quotes choice, which the form reads from the URL.
    expect(read("src/lib/quotes/homes.ts")).toContain('export const ASK_FOR_QUOTES_PATH = "/post-job?price=quotes";');
    expect(quotes).toContain("navigate(ASK_FOR_QUOTES_PATH)");
    const empty = read("src/components/job-card/ActivityEmptyState.tsx");
    expect(empty).toContain("onNavigate(ASK_FOR_QUOTES_PATH)");
    expect(empty).not.toMatch(/Budget step/);
    expect(read("src/pages/post-job/usePostJobForm.ts")).toContain('searchParams.get("price") === "quotes" ? "quotes" : "price"');
  });

  it("Get quotes (PriceModeChoice) is drawn on the Price page, not page 1", () => {
    const form = read("src/pages/post-job/FormStep.tsx");
    const page3 = form.indexOf('<div data-form-page="4"'); // owner 11-20: Budget is page 4, after When
    const page4 = form.indexOf("</form>");
    const choice = form.indexOf("<PriceModeChoice");
    expect(page3).toBeGreaterThan(0);
    expect(choice).toBeGreaterThan(page3);
    expect(page4 === -1 || choice < page4).toBe(true);
    expect(form.slice(page3, choice)).toContain('screen="price"');
  });
});
