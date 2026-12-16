/**
 * After Stripe's page sends the buyer back to Shops > Orders (?sent=1, ?sent=preorder, ?bought=1), the order the
 * webhook is still writing may not be in the list yet. These decide when My orders re-reads.
 */
import type { ShopOrder } from "@/lib/shops/orders";

/** SHO-198: an order made in the last 10 minutes is in the list (the one the buyer just paid for has arrived). */
export function hasRecentOrder(rows: ShopOrder[] | undefined, now: number = Date.now()): boolean {
  return (rows ?? []).some((o) => now - Date.parse(o.created_at) < 10 * 60_000);
}

/**
 * SHO-361 (fix queue 12-15): a download just bought arrives "accepted" before stripe-webhook captures it, with no
 * Download button until captured_at is set. While one is in that gap, My orders keeps re-reading.
 */
export function downloadStillFinishing(rows: readonly Pick<ShopOrder, "is_digital" | "status" | "captured_at" | "created_at">[] | undefined, now: number = Date.now()): boolean {
  return (rows ?? []).some((o) => !!o.is_digital && o.status === "accepted" && !o.captured_at && now - Date.parse(o.created_at) < 10 * 60_000);
}

/** SHO-361: after a checkout return, keep re-reading for up to 60 s until the order is in and, for a download, captured. */
export function checkoutReturnRefetch(rows: ShopOrder[] | undefined, pollUntil: number, now: number = Date.now()): boolean {
  if (now >= pollUntil) return false;
  return !hasRecentOrder(rows, now) || downloadStillFinishing(rows, now);
}
