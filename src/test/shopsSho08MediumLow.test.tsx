/**
 * Shops deep audit 12-03, medium/low lane ml-sho-08 (client side).
 *   SHO-304 the buyer's refund deadline is a dated line ("until the end of Wed, Dec 3"), read on Louisiana's calendar.
 *   SHO-308 the shop's early ready tap ends the window on the card and the button, as shop_order_free_cancel_until.
 *   SHO-319 every card's handover read in one tick is ONE fetchHandovers call.
 *   SHO-312 a cancel racing a close says the order is closed (not "waiting for an answer").
 *   SHO-313 the comments describe the S2-019 preorder rule (a full refund, the shop carries the card fee).
 *   SHO-333 closed requests start folded; the dashboard puts them under Done (part="closed").
 *   SHO-334 the shop's request card names the buyer.
 *
 * @mutate src/lib/shops/orders.ts |   if (rule === "ends_at_tap") return Math.min(base, tap); |   if (rule === "ends_at_tap") return base;
 * @mutate src/lib/shops/orders.ts |     const day = louisianaDayText(cutoffMs - 1); |     const day = louisianaDayText(cutoffMs);
 * @mutate src/lib/shops/handoverBatch.ts |   if (!pending) { |   if (true) {
 * @mutate src/lib/shops/errors.ts |   order_not_open: "This order is already closed. Refresh to see where it stands.", |   order_not_open: "This order isn't waiting for an answer any more.",
 * @mutate src/components/shops/ShopCustomRequestsList.tsx |         <details className="space-y-3" data-testid="shop-custom-requests-earlier"> |         <details className="space-y-3" open data-testid="shop-custom-requests-earlier">
 * @mutate src/components/shops/ShopCustomRequestsList.tsx |   const shownOpen = part === "closed" ? [] : open; |   const shownOpen = open;
 * @mutate src/components/shops/ShopCustomRequestsList.tsx | : r.buyer_first_name ? `${r.buyer_first_name}'s request` : "A buyer's request"} | : "A buyer's request"}
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { CustomRequest } from "@/lib/shops/customRequests";
import type { ShopOrder } from "@/lib/shops/orders";

const sb = vi.hoisted(() => ({ rows: [] as unknown[] }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: async () => ({ data: sb.rows, error: null }), functions: { invoke: vi.fn() } } }));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));
const hv = vi.hoisted(() => ({ fetchHandovers: vi.fn(async (ids: string[]) => new Map(ids.map((id) => [id, { order_id: id, ready_at: null }]))) }));
vi.mock("@/lib/shops/handover", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/handover")>()), ...hv }));

import { orderCancelLine, refundUntilLine } from "@/lib/shops/orders";
import { refundTimeOver } from "@/components/shops/ShopOrderCancel";
import { loadHandover } from "@/lib/shops/handoverBatch";
import { shopsErrorMessage } from "@/lib/shops/errors";
import ShopCustomRequestsList from "@/components/shops/ShopCustomRequestsList";

const order = (over: Partial<ShopOrder>) => ({
  id: "o1", status: "accepted", handed_over_at: null, preorder_item_id: null, ready_date: "2026-12-05",
  cancel_policy: "until_24h_before_ready", ready_tap_cancel: "from_day_before", ...over,
}) as unknown as ShopOrder;
// Noon in Louisiana (CST, UTC-6).
const ct = (iso: string) => new Date(`${iso}-06:00`);

describe("SHO-304 / SHO-308 the refund deadline", () => {
  it("names the last whole Louisiana day under the 24-hour rule (Dec 3, 2026 is a Thursday)", () => {
    expect(refundUntilLine(order({}), ct("2026-12-02T12:00:00"))).toBe("Cancel for a refund until the end of Thu, Dec 3.");
    // After the cutoff (Thu, Dec 4 starts): no dated line; the card falls back to "has ended".
    expect(refundUntilLine(order({}), ct("2026-12-04T00:30:00"))).toBeNull();
    expect(orderCancelLine(order({}), ct("2026-12-04T00:30:00"))).toBe("The cancel-for-a-refund time has ended.");
  });
  it("under until_handover, says a ready tap can end it sooner, and once tapped names the exact moment", () => {
    const o = order({ cancel_policy: "until_handover", ready_tap_cancel: "ends_at_tap" });
    expect(refundUntilLine(o, ct("2026-12-02T12:00:00"))).toBe("Cancel for a refund until the end of Fri, Dec 4, or sooner if the shop marks it ready.");
    const tap = "2026-12-04T16:15:00Z"; // 10:15 AM CST
    expect(refundUntilLine(o, ct("2026-12-04T09:00:00"), tap)).toBe("Cancel for a refund until Fri, Dec 4 at 10:15 AM.");
    expect(refundUntilLine(order({ cancel_policy: "until_handover", ready_tap_cancel: "never_shortens" }), ct("2026-12-02T12:00:00")))
      .toBe("Cancel for a refund until the end of Fri, Dec 4.");
  });
  it("SHO-308: after the shop's early tap the card and the button say the time is over", () => {
    const o = order({ cancel_policy: "until_handover", ready_tap_cancel: "ends_at_tap" });
    const tap = "2026-12-03T15:00:00Z";
    const after = ct("2026-12-03T12:00:00");
    expect(orderCancelLine(o, after, tap)).toBe("The cancel-for-a-refund time has ended.");
    expect(refundTimeOver(o, after, tap)).toBe(true);
    expect(refundTimeOver(o, after, null)).toBe(false);
    // from_day_before: a tap two days early only counts from the day before (Dec 4).
    const fdb = order({ cancel_policy: "until_handover", ready_tap_cancel: "from_day_before" });
    expect(orderCancelLine(fdb, ct("2026-12-03T12:00:00"), "2026-12-02T15:00:00Z")).toBe("Cancel for a refund until your order is ready.");
    expect(orderCancelLine(fdb, ct("2026-12-04T00:30:00"), "2026-12-02T15:00:00Z")).toBe("The cancel-for-a-refund time has ended.");
  });
});

describe("SHO-319 one handover read for every card", () => {
  it("ids asked for in the same tick go out as one fetchHandovers call", async () => {
    hv.fetchHandovers.mockClear();
    const rows = await Promise.all(["a", "b", "c"].map((id) => loadHandover(id)));
    expect(hv.fetchHandovers).toHaveBeenCalledTimes(1);
    expect(hv.fetchHandovers.mock.calls[0][0]).toEqual(["a", "b", "c"]);
    expect(rows.map((r) => r?.order_id)).toEqual(["a", "b", "c"]);
    await loadHandover("d");
    expect(hv.fetchHandovers).toHaveBeenCalledTimes(2);
  });
});

describe("SHO-312 / SHO-313 words", () => {
  it("a cancel race says the order is closed", () => {
    expect(shopsErrorMessage({ message: "order_not_open" })).toBe("This order is already closed. Refresh to see where it stands.");
  });
  it("no comment describes the old preorder rule", () => {
    for (const f of ["src/components/shops/ShopOrderCancel.tsx", "supabase/functions/shop-checkout/index.ts"]) {
      const src = readFileSync(resolve(process.cwd(), f), "utf8");
      expect(src, f).not.toMatch(/everything back but\s+(\*\s+)?Stripe's card fee/);
      expect(src, f).not.toMatch(/less the card-processing cost and its tax\./);
    }
  });
});

const req = (over: Partial<CustomRequest>): CustomRequest => ({
  id: "r1", shop_id: "sh1", shop_name: "Bayou Bakes", role: "shop", description: "A blue cake", wanted_date: null,
  payment_plan: "full_hold", status: "requested", quote_cents: null, quote_note: null, quoted_at: null, expires_at: null,
  created_at: "2026-11-06T10:00:00Z", ...over,
});
const show = (part: "all" | "open" | "closed") => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<MemoryRouter><QueryClientProvider client={qc}><ShopCustomRequestsList side="shop" part={part} /></QueryClientProvider></MemoryRouter>);
};

describe("SHO-333 / SHO-334 the request list", () => {
  beforeEach(() => { sb.rows = []; });
  it("closed requests start folded even when nothing is open", async () => {
    sb.rows = [req({ id: "x", status: "declined", description: "Old ask" })];
    show("all");
    const earlier = await screen.findByTestId("shop-custom-requests-earlier");
    expect(earlier.hasAttribute("open")).toBe(false);
    expect(earlier.textContent).toContain("Earlier requests (1)");
  });
  it("part=open shows no closed request; part=closed shows no open one", async () => {
    sb.rows = [req({ id: "x", status: "declined", description: "Old ask" }), req({ id: "y", description: "New ask" })];
    const a = show("open");
    expect(await screen.findByText("New ask")).toBeTruthy();
    expect(screen.queryByText("Old ask")).toBeNull();
    a.unmount();
    show("closed");
    expect(await screen.findByText("Old ask")).toBeTruthy();
    expect(screen.queryByText("New ask")).toBeNull();
  });
  it("the shop's card names the buyer, or falls back", async () => {
    sb.rows = [req({ id: "x", buyer_first_name: "Ann" }), req({ id: "y", description: "Hidden ask", buyer_first_name: null })];
    show("open");
    expect(await screen.findByText("Ann's request")).toBeTruthy();
    expect(screen.getByText("A buyer's request")).toBeTruthy();
  });
  it("the dashboard puts closed requests under Done", () => {
    const dash = readFileSync(resolve(process.cwd(), "src/components/shops/ShopDashboardView.tsx"), "utf8");
    expect(dash.indexOf('<ShopCustomRequestsList side="shop" part="closed" />')).toBeGreaterThan(dash.indexOf('head("earlier", earlier.length)'));
  });
});
