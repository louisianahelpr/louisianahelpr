/**
 * Audit 12-1 #86: Holiday Deals' questions read "What Holiday deals are on this page?" and "When do the Holiday top
 * deals end?" (the event's title is now "Holiday"). Mid-sentence it is the common word: "holiday". Black Friday keeps
 * its capitals (a day's name).
 *
 * @mutate src/lib/guideQa.mjs |   const name = day.holiday ? day.title.toLowerCase() : day.title; |   const name = day.title;
 */
import { describe, expect, it } from "vitest";
import DEALS from "@/content/giftGuideDeals.json";
import { HOLIDAY_DEALS_FROM, type Deal } from "@/content/giftGuideDeals.mjs";
import { STORE_CODES } from "@/content/giftGuideDealCounts";
import { dealsDayQa } from "@/lib/guideQa.mjs";

const deals = DEALS as Deal[];

describe("#86: Holiday Deals' questions say 'holiday' in lower case", () => {
  it("Holiday Deals: 'What holiday deals ...', 'When do the holiday store sales end?'", () => {
    const qa = dealsDayQa("cyber-monday", deals, HOLIDAY_DEALS_FROM, { codes: 1, sales: 1, storeCodes: STORE_CODES });
    expect(qa.length).toBeGreaterThan(1);
    const text = qa.map((x) => `${x.q} ${x.a}`).join(" ");
    expect(text).not.toMatch(/\bthe Holiday\b|What Holiday\b/);
    expect(qa.map((x) => x.q)).toContain("What holiday deals are on this page?");
  });

  it("Black Friday keeps its capitals", () => {
    const qa = dealsDayQa("black-friday", deals, "2026-11-27", { codes: 1, sales: 1, storeCodes: STORE_CODES });
    expect(qa.map((x) => x.q)).toContain("What Black Friday deals are on this page?");
  });
});
