/**
 * SHO-361 (fix queue 12-15, Shops audit 12-03): Stripe sends the buyer back as soon as the card is taken; the webhook
 * captures a download later. My orders used to stop re-reading as soon as the new order showed up, so a download sat
 * on "Paid (finishing your payment)" with no Download button until a reload. It now re-reads every 2 s for up to 60 s
 * until the order is in AND, for a download, captured; the order says "Getting your download ready…" meanwhile.
 *
 * @mutate src/lib/shops/checkoutReturn.ts |   return !hasRecentOrder(rows, now) \|\| downloadStillFinishing(rows, now); |   return !hasRecentOrder(rows, now);
 * @mutate src/components/shops/ShopMyOrdersView.tsx |     refetchInterval: (q) => (checkoutReturnRefetch(q.state.data, pollUntil) ? 2000 : false), |     refetchInterval: false,
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { checkoutReturnRefetch, downloadStillFinishing } from "@/lib/shops/checkoutReturn";
import type { ShopOrder } from "@/lib/shops/orders";

const NOW = Date.parse("2026-12-15T18:00:00Z");
const row = (over: Partial<ShopOrder>) => ({ created_at: new Date(NOW - 20_000).toISOString(), status: "accepted", captured_at: null, is_digital: true, ...over }) as ShopOrder;

describe("SHO-361: My orders re-reads after a checkout return", () => {
  it("polls until the order is in, then until a download is captured, never past 60 s", () => {
    const until = NOW + 60_000;
    expect(checkoutReturnRefetch([], until, NOW)).toBe(true);
    expect(checkoutReturnRefetch([row({})], until, NOW)).toBe(true);
    expect(checkoutReturnRefetch([row({ captured_at: new Date(NOW).toISOString() })], until, NOW)).toBe(false);
    expect(checkoutReturnRefetch([row({ is_digital: false })], until, NOW)).toBe(false);
    expect(checkoutReturnRefetch([], until, until)).toBe(false);
    expect(checkoutReturnRefetch([], 0, NOW)).toBe(false);
  });

  it("an old uncaptured download doesn't keep it going", () => {
    expect(downloadStillFinishing([row({ created_at: new Date(NOW - 11 * 60_000).toISOString() })], NOW)).toBe(false);
  });

  it("the screen uses it, and the download says it's getting ready", () => {
    const view = readFileSync(resolve(__dirname, "../components/shops/ShopMyOrdersView.tsx"), "utf8");
    expect(view).toContain("refetchInterval: (q) => (checkoutReturnRefetch(q.state.data, pollUntil) ? 2000 : false),");
    expect(view).toContain("setPollUntil(Date.now() + 60_000);");
    const dl = readFileSync(resolve(__dirname, "../components/shops/ShopDigitalOrder.tsx"), "utf8");
    expect(dl).toContain('shopWords("Getting your download ready…")');
  });
});
