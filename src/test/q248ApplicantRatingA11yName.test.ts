// PROVEN ABLE TO FAIL: putting the raw signal strings back on the card (e.g. `{signals.join(" · ")}`) turns this red.
// @mutate src/pages/posts/postedJobs/ApplicantsPanel.tsx | {!wide && sortedApplications.slice(0, shown).map(({ app, neighborCount, distanceBand, promotedByTier }) => { | {!wide && sortedApplications.slice(0, shown).map(({ app, signals, neighborCount, distanceBand, promotedByTier }) => { void signals.join(" · ");

/**
 * Q248(d): the applicant trust-signal row could contain a rating string like
 * "4.9★" (src/lib/applicantScoring.ts, `signals.push(`${avgRating}★`)`). A
 * bare "★" glyph in text is read by screen readers as "black star", telling a
 * blind poster nothing.
 *
 * FTU-0239 (audit 12-03, fix queue Q4-38) took the scoring-signals line off the
 * applicant card altogether: it repeated the rating, jobs and repeat hires with
 * numbers that didn't match the trust line. The signals still rank the list.
 * So the card prints no signal string at all, and the only rating it shows is
 * the name row's Star icon plus the number, which carries no bare glyph.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { blankComments } from "./helpers/blankNonCode";

const SCORING_FILE = resolve(__dirname, "../lib/applicantScoring.ts");
const PANEL_FILE = resolve(__dirname, "../pages/posts/postedJobs/ApplicantsPanel.tsx");

describe("Q248(d): applicant rating star has an accessible name", () => {
  it("applicantScoring.ts still produces the raw '★' rating signal (sanity: this guard is testing the right source)", () => {
    const src = readFileSync(SCORING_FILE, "utf8");
    expect(src).toMatch(/signals\.push\(`\$\{a\.avgRating\.toFixed\(1\)\}★`\)/);
  });

  it("ApplicantsPanel renders no raw signal string (which would expose a bare ★ to screen readers)", () => {
    const src = blankComments(readFileSync(PANEL_FILE, "utf8"));
    expect(src).toContain("sortedApplications.slice(0, shown).map(");
    expect(src).not.toMatch(/\bsignals\b/);
    expect(src).not.toMatch(/\{visibleSignals\.join\(/);
  });

  it("the card's rating is the Star icon and the number, never a ★ text glyph", () => {
    const src = blankComments(readFileSync(PANEL_FILE, "utf8"));
    expect(src).toMatch(/<Star\s/);
    expect(src).not.toContain("★");
  });
});
