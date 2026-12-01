import { useEffect, useState } from "react";
import { HOLIDAY_DEALS_FROM } from "@/content/giftGuideDeals.mjs";
import { loadModule } from "@/lib/loadModule";

/** The Holiday Deals page's slug (the renamed Cyber Monday page keeps its address; giftGuideDeals.mjs DEAL_EVENTS). */
export const HOLIDAY_DEALS_ID = "cyber-monday";

/**
 * Audit 12-1 #18: from Dec 1 the hub had no in-page link to Holiday Deals (its Cyber Monday row ended Nov 30), so a phone
 * found the page only in the menu. The hub's "Holiday deals and codes ›" row shows only while that page lists
 * something: its count from the guides menu's own numbers (railCounts.ts dealDayCount: live cards, codes and sales by the
 * page's own rules), loaded after the hub has drawn, in the menu's lazy chunk. Nothing joins the boot chunk or the hub's
 * first paint; until the count is in, no row. Before Dec 1 the hub keeps its Cyber Monday row instead. A failed load
 * leaves the row off (the menu still links the page). Guard: src/test/hubHolidayDealsRow1201.test.tsx.
 */
export function useHolidayDealsLive(today: string, enabled = true): boolean {
  const [live, setLive] = useState(false);
  const after = enabled && today >= HOLIDAY_DEALS_FROM;
  useEffect(() => {
    if (!after) return;
    let on = true;
    void loadModule(() => import("./railCounts"))
      .then((m) => (m ? m.railCounts() : null))
      .then((counts) => {
        if (on && counts) setLive((counts[HOLIDAY_DEALS_ID] ?? 0) > 0);
      })
      .catch((e: unknown) => {
        // The row stays off; the guides menu still links Holiday Deals.
        console.warn("gift guides: Holiday Deals row count failed", e);
      });
    return () => {
      on = false;
    };
  }, [after]);
  return after && live;
}
