/**
 * Q2222 (dashboards build run 4): at 320 a Jobs > Browse card cut its start time to "1" / "6:". The answer then was a
 * two-line meta row below 360px. Owner 2026-12-21 (Quiet list): a feed row's facts are ONE grey line that is "never cut
 * off (wrap if needed)", at every width, so the row holds the stronger rule: nothing in the line clips, ellipsizes or
 * refuses to wrap; each part (day, time) stays whole, and a long town name may break inside itself.
 * The map pin card (`bare`) keeps the older two-line break, pinned below.
 *
 * @mutate src/components/job/cardGeometry.ts | export const JOB_ROW_META = "mt-0.5 | export const JOB_ROW_META = "truncate mt-0.5
 * @mutate src/components/dashboard/JobQuietRow.tsx | <span className="break-words" data-meta-town=""> | <span className="truncate" data-meta-town="">
 * @mutate src/components/dashboard/JobCard.tsx | flex-nowrap ${distanceLabel ? "max-[399px]:flex-wrap" : "max-[359px]:flex-wrap"} overflow-hidden | flex-nowrap overflow-hidden
 * @mutate src/components/dashboard/JobCard.tsx | <span aria-hidden data-meta-break className={`hidden ${distanceLabel ? "max-[399px]:block" : "max-[359px]:block"} basis-full h-0.5`} /> | <span aria-hidden data-meta-break className="hidden" />
 * FTU-1749 (audit 12-16): with the distance pill a 375 row clipped the time ("10 A"), so with the pill it breaks below 400px.
 * @mutate src/components/dashboard/JobCard.tsx | flex-nowrap ${distanceLabel ? "max-[399px]:flex-wrap" : | flex-nowrap ${distanceLabel ? "max-[359px]:flex-wrap" :
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { JOB_ROW_META, JOB_ROW_TITLE } from "@/components/job/cardGeometry";
import { blankComments } from "./helpers/blankNonCode";

const code = (p: string) => blankComments(readFileSync(join(process.cwd(), p), "utf8"));
const CARD = code("src/components/dashboard/JobCard.tsx");
const ROW = code("src/components/dashboard/JobQuietRow.tsx");
const BONE = code("src/components/ui/skeletons/JobCardSkeleton.tsx");
const CUTS = /\b(truncate|line-clamp-\d|overflow-hidden|text-ellipsis|whitespace-nowrap|flex-nowrap|max-h-)/;

describe("a feed row's grey line wraps and never cuts a fact (owner 12-21; Q2222)", () => {
  it("the line and the title have no clip, ellipsis or nowrap", () => {
    expect(JOB_ROW_META).toContain("leading-normal");
    expect(JOB_ROW_META).not.toMatch(CUTS);
    expect(JOB_ROW_TITLE).toContain("break-words");
    expect(JOB_ROW_TITLE).not.toMatch(CUTS);
  });

  it("the town may break inside itself; the other parts stay whole; nothing in the row truncates", () => {
    expect(ROW).toContain('<span className="break-words" data-meta-town="">{town}</span>');
    expect(ROW).toContain("whitespace-nowrap");
    expect(ROW).not.toMatch(/\b(truncate|line-clamp|overflow-hidden|text-ellipsis)\b/);
  });

  it("the loading bone wears the same line", () => {
    expect(BONE).toContain("JOB_ROW_META");
    expect(BONE).toContain("JOB_ROW_BODY");
  });
});

describe("the map pin card's meta row takes two lines below 360px (Q2222)", () => {
  it("the row wraps only below 360px (below 400px with the distance pill, FTU-1749)", () => {
    expect(CARD).toContain('className={`job-meta-row flex items-center gap-x-2 flex-nowrap ${distanceLabel ? "max-[399px]:flex-wrap" : "max-[359px]:flex-wrap"} overflow-hidden`}>');
  });

  it("an unconditional full-width break sits between the place and the when group, and the dot before the date drops there", () => {
    const brk = CARD.indexOf('<span aria-hidden data-meta-break className={`hidden ${distanceLabel ? "max-[399px]:block" : "max-[359px]:block"} basis-full h-0.5`} />');
    const place = CARD.indexOf("{cityState}");
    const when = CARD.indexOf("{jobDayLabel(job)}"); // Q2408: the day reads through the window formatter
    expect(brk).toBeGreaterThan(place);
    expect(when).toBeGreaterThan(brk);
    expect(CARD.slice(brk, when)).toMatch(/<span data-meta-dot className=\{`shrink-0 [^`$]*\$\{distanceLabel \? "max-\[399px\]:hidden" : "max-\[359px\]:hidden"\}`\}>·<\/span>/);
    // Not behind a condition: every card breaks, so every card is one height.
    expect(CARD.slice(Math.max(0, brk - 120), brk)).not.toMatch(/&&\s*\(?\s*$/);
  });
});
