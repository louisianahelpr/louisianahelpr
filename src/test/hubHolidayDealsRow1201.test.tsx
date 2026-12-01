/**
 * Audit 12-1 #18: from Dec 1 the gift guides hub had no in-page link to Holiday Deals (its Cyber Monday row ended
 * Nov 30). The hub now shows a "Holiday deals and codes ›" row while that page lists something: the guides menu's own
 * count (railCounts), loaded after the hub draws. No count, no row; before Dec 1 the Cyber Monday row stays.
 *
 * @mutate src/pages/info/giftGuides/useHolidayDealsLive.ts |         if (on && counts) setLive((counts[HOLIDAY_DEALS_ID] ?? 0) > 0); |         if (on && counts) setLive(true);
 * @mutate src/pages/info/giftGuides/GiftGuideLanding.tsx |       {!cyberMonday && holidayDeals && ( |       {false && (
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { blankComments } from "@/test/helpers/blankNonCode";
import { giftGuides } from "@/content/giftGuides";
import { giftGuidesEs } from "@/content/giftGuidesEs";

const counts = vi.hoisted(() => ({ now: {} as Record<string, number> }));
vi.mock("@/pages/info/giftGuides/railCounts", () => ({ railCounts: async () => counts.now }));

import { HOLIDAY_DEALS_ID, useHolidayDealsLive } from "@/pages/info/giftGuides/useHolidayDealsLive";
import { dealDay } from "@/content/giftGuideDeals.mjs";

const tick = () => new Promise((r) => setTimeout(r, 20));

describe("#18: the hub's Holiday Deals row shows only while the page lists something", () => {
  afterEach(() => {
    counts.now = {};
  });

  it("the row's page is Holiday Deals", () => {
    expect(dealDay(HOLIDAY_DEALS_ID)?.pageTitle).toBe("Holiday Deals");
  });

  it("Dec 2 with deals listed: on", async () => {
    counts.now = { [HOLIDAY_DEALS_ID]: 12, "black-friday": 3 };
    const { result } = renderHook(() => useHolidayDealsLive("2026-12-02"));
    await waitFor(() => expect(result.current).toBe(true));
  });

  it("Dec 20 with nothing listed (the count leaves the page out): off", async () => {
    counts.now = { "black-friday": 3 };
    const { result } = renderHook(() => useHolidayDealsLive("2026-12-20"));
    await tick();
    expect(result.current).toBe(false);
  });

  it("before Dec 1 (the Cyber Monday row's days): off", async () => {
    counts.now = { [HOLIDAY_DEALS_ID]: 12 };
    const { result } = renderHook(() => useHolidayDealsLive("2026-11-29"));
    await tick();
    expect(result.current).toBe(false);
  });

  it("the finder view (no hub rows) loads no count: off", async () => {
    counts.now = { [HOLIDAY_DEALS_ID]: 12 };
    const { result } = renderHook(() => useHolidayDealsLive("2026-12-02", false));
    await tick();
    expect(result.current).toBe(false);
  });

  it("the hub draws the row from the hook, after the Cyber Monday row, in both languages", () => {
    const landing = blankComments(readFileSync(join(__dirname, "..", "pages/info/giftGuides/GiftGuideLanding.tsx"), "utf8"));
    expect(landing).toContain("const holidayDeals = useHolidayDealsLive(today, !finder);");
    expect(landing).toMatch(/\{!cyberMonday && holidayDeals && \(\s*<Link to=\{`\/gift-guides\/\$\{HOLIDAY_DEALS_ID\}`\} className="gg-cm-row" data-gift-holiday-deals-row="">/);
    expect(giftGuides.holidayDealsRow).toBe("Holiday deals and codes");
    expect(giftGuidesEs.holidayDealsRow).toBe("Ofertas y códigos navideños");
    // Lazy: the hook reaches railCounts only through a dynamic import.
    const hook = blankComments(readFileSync(join(__dirname, "..", "pages/info/giftGuides/useHolidayDealsLive.ts"), "utf8"));
    expect(hook).toContain('loadModule(() => import("./railCounts"))');
    expect(hook).not.toMatch(/^import .*railCounts/m);
  });
});
