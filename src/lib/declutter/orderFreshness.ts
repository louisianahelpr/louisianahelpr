/**
 * Order and money reads are read again every time they are shown (Declutter deep audit #17 / SH-5, 2026-10-28,
 * shots 49b, 58 vs 58b, 76): the cache saved on the device showed an order's old state for 6 to 20 s after reopening
 * (a "1 to hand over" that was already done, a refund offer the buyer couldn't see yet, a paid order missing from
 * Purchases), with nothing on screen saying it was still updating.
 *
 * For these reads only: never "fresh" (staleTime 0), and read again on every mount and every return to the app,
 * even inside the app's usual 60 s fresh window. While one of them is reading again over data already on screen,
 * OrdersUpdating says "Updating…". Guard: src/test/orderReadsStayFresh.test.tsx.
 */
import type { QueryClient, QueryKey } from "@tanstack/react-query";

/** The second key part of every ["declutter", ...] read about an order or its money. */
export const ORDER_QUERY_HEADS = [
  "my-cart",
  "my-offers",
  "handover",
  "bookings",
  "payouts",
  "delivery-raise",
  "refund-request",
  "seller-delivery-booking",
  "order-meetup",
  "delivery-tips",
] as const;

const HEADS: ReadonlySet<string> = new Set(ORDER_QUERY_HEADS);

export function isOrderQueryKey(key: QueryKey): boolean {
  return key[0] === "declutter" && typeof key[1] === "string" && HEADS.has(key[1]);
}

/**
 * DEC-062 (fix queue 1203, Q4-44): the item page's own reads. The device's saved cache kept them "fresh" for the app's
 * usual 60 s, so a buyer opening the item from "The seller answered" saw the question still waiting, and an item the
 * seller had just deleted still showed Buy now. They are read again on every mount once they are 5 s old: the page
 * paints from the saved copy at once and the fresh read replaces it, while the route's own prefetch a moment before
 * (DeclutterItemPage) is not read twice. Not in ORDER_QUERY_HEADS: no "Updating…" line over the item page.
 */
export const ITEM_PAGE_QUERY_HEADS = ["item", "item-photos", "questions"] as const;
export const ITEM_PAGE_STALE_MS = 5_000;

// DEC-062's refused-buy check (refusedForItemState) lives in itemStateRefusal.ts: this file is on the boot path.

/** SHO-361 (Shops deep audit 12-03): the buyer's Shops orders are read again on every mount and return to the app too, so a
 * just-paid order (or its Download button) never waits out the 60 s fresh window. */
export const SHOPS_ORDER_QUERY_KEYS = [["shops", "my-orders"]] as const;

export function keepOrderReadsFresh(qc: QueryClient): void {
  for (const key of SHOPS_ORDER_QUERY_KEYS) {
    qc.setQueryDefaults([...key], { staleTime: 0, refetchOnMount: "always", refetchOnWindowFocus: "always" });
  }
  for (const head of ORDER_QUERY_HEADS) {
    qc.setQueryDefaults(["declutter", head], { staleTime: 0, refetchOnMount: "always", refetchOnWindowFocus: "always" });
  }
  for (const head of ITEM_PAGE_QUERY_HEADS) {
    qc.setQueryDefaults(["declutter", head], { staleTime: ITEM_PAGE_STALE_MS, refetchOnMount: true });
  }
}
