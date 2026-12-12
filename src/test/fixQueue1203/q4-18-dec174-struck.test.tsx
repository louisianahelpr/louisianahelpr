/**
 * Fix queue 1203, Q4-18 review (DEC-174): the buyer's no-show words reach the Buying tab. A paid order that
 * declutter_close_paid_order closes as the buyer's no-show moves its paid lines to 'missed', refunds the order and
 * gives ONE 'not_picked_up' strike saved against the first line. The tab used to read only 'missed_checkout' strikes,
 * so `struck` was always false there and the line never said the fee was kept or that it counted as a strike. Here the
 * real BuyingDash and the real strikes read run against a mocked declutter_strikes table.
 *
 * @mutate src/lib/declutter/strikes.ts |       .in("reason", ["missed_checkout", "not_picked_up"]) |       .in("reason", ["missed_checkout"])
 * @mutate src/lib/declutter/strikes.ts |   for (const l of missed) if (paidClosed(l) && noShowOrders.has(l.order_id as string)) struck.add(l.line_id); |
 * @mutate src/components/declutter/DeclutterBuyingViews.tsx |     queryFn: () => fetchMyEndedLineStrikes(user!.id, ended), |     queryFn: async () => new Set<string>(),
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { CartLine } from "@/lib/declutter/api";

type Row = Record<string, unknown>;
const db = vi.hoisted(() => ({ rows: [] as Record<string, unknown>[], trk: {} as Record<string, unknown> }));

// A declutter_strikes table that applies the filters the read uses (eq, in, is null, gt).
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: (table: string) => {
      const tests: ((r: Row) => boolean)[] = [];
      const b = {
        select: () => b,
        eq: (c: string, v: unknown) => { tests.push((r) => r[c] === v); return b; },
        in: (c: string, v: unknown[]) => { tests.push((r) => v.includes(r[c])); return b; },
        is: (c: string, v: unknown) => { tests.push((r) => (r[c] ?? null) === v); return b; },
        gt: (c: string, v: string) => { tests.push((r) => String(r[c]) > v); return b; },
        order: () => b,
        then: (ok: (v: unknown) => unknown) =>
          Promise.resolve({ data: table === "declutter_strikes" ? db.rows.filter((r) => tests.every((t) => t(r))) : [], error: null }).then(ok),
      };
      return b;
    },
    rpc: async () => ({ data: [], error: null }),
  },
}));
vi.mock("@/components/declutter/BuyingOrders", async (orig) => ({
  ...(await orig<typeof import("@/components/declutter/BuyingOrders")>()),
  useBuyingTracker: () => db.trk,
}));
vi.mock("@/components/declutter/DeclutterTradeViews", () => ({ CartView: () => null, OffersSection: () => null, PaidOrders: () => null, SectionHeading: () => null }));
vi.mock("@/components/declutter/DeclutterTabParts", async (orig) => ({ ...(await orig<typeof import("@/components/declutter/DeclutterTabParts")>()), PaidOrders: () => null, SectionHeading: () => null }));
vi.mock("@/components/declutter/DeclutterOffersSection", () => ({ OffersSection: () => null }));
vi.mock("@/components/declutter/DeclutterPickupDayCard", () => ({ PickupDayCard: () => null }));
vi.mock("@/components/declutter/DeclutterPaySettling", () => ({ usePaySettling: () => ({ settling: false }) }));
vi.mock("@/components/declutter/DeclutterFreeClaim", () => ({ FreePauseLine: () => null, MyFreeAsks: () => null, useMyFreeAsks: () => ({ data: [] }) }));
vi.mock("@/components/declutter/DeclutterWatching", () => ({ WatchingList: () => null }));
vi.mock("@/components/declutter/DeclutterBundleRequests", () => ({ BundleRequestsSection: () => null, useBuyerBundleAskCount: () => 0 }));
vi.mock("@/components/declutter/DeclutterTradeOffers", () => ({ TradeOffersSection: () => null }));
vi.mock("@/components/declutter/useMyTrades", () => ({ useMyTrades: () => ({ isLoading: false, data: [] }) }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "b1" } }) }));
vi.mock("@/lib/declutter/api", async (orig) => ({ ...(await orig<typeof import("@/lib/declutter/api")>()), fetchMyOffers: async () => [] }));

import { BuyingDash } from "@/components/declutter/DeclutterBuyingViews";

const BASE = {
  item_title: "Wicker basket", my_side: "buyer", seller_id: "s1", price_cents: 2000, status: "missed", checkout_by: null,
  order_status: "refunded", handover: "porch", premium_cents: 150, total_cents: 2150, porch_ok: true, closed_at: "2026-12-05T15:00:00Z",
};
const line = (line_id: string, order_id: string, item_id: string, title: string) =>
  ({ ...BASE, line_id, order_id, item_id, item_title: title }) as unknown as CartLine;

function show(ended: CartLine[], back: Map<string, number>) {
  db.trk = {
    ready: true, loading: false, failed: false, views: new Map(), checkouts: 0, ended, live: [], bookings: [], pickupsSettled: true,
    counts: { needs_you: 0, in_progress: 0, done: 0, cancelled: ended.length }, endedBack: back,
  };
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<MemoryRouter><QueryClientProvider client={qc}><BuyingDash todo={null} /></QueryClientProvider></MemoryRouter>);
}
const STRUCK = "the way you paid. This counted as a strike.";
const rowOf = (c: HTMLElement, title: string) => [...c.querySelectorAll("[data-ended-line]")].find((li) => li.textContent?.includes(title));

afterEach(() => { cleanup(); db.rows = []; });

describe("DEC-174: a paid order closed as the buyer's no-show says the amount back and the strike on the Buying tab", () => {
  it("both lines of the no-show order say it, read from the order's 'not_picked_up' strike; a no-fault close does not", async () => {
    // o1 (two lines) was closed as the buyer's no-show: one strike, saved against its first line l1.
    // o2 was closed with no fault (admin_no_fault): its line is 'missed' and refunded too, with no strike.
    db.rows = [
      { user_id: "b1", reason: "not_picked_up", removed_at: null, cart_line_id: "l1" },
      { user_id: "b2", reason: "not_picked_up", removed_at: null, cart_line_id: "l3" },
    ];
    const { container } = show(
      [line("l1", "o1", "i1", "Wicker basket"), line("l2", "o1", "i2", "Brass lamp"), line("l3", "o2", "i3", "Oak stool")],
      new Map([["o1", 3700], ["o2", 2000]]),
    );
    await waitFor(() => expect(rowOf(container, "Wicker basket")?.textContent).toContain(STRUCK));
    expect(rowOf(container, "Wicker basket")?.textContent).toContain("You missed the pickup, so this sale was cancelled. $37 is coming back to you the way you paid.");
    expect(rowOf(container, "Brass lamp")?.textContent).toContain(STRUCK);
    // Another member's strike on l3 is not this buyer's, and a no-fault close never says it.
    expect(rowOf(container, "Oak stool")?.textContent).toContain("This sale was cancelled. $20 is coming back to you the way you paid.");
    expect(rowOf(container, "Oak stool")?.textContent).not.toContain("strike");
  });

  it("a no-show strike taken back (removed) no longer says it counted", async () => {
    db.rows = [{ user_id: "b1", reason: "not_picked_up", removed_at: "2026-12-06T00:00:00Z", cart_line_id: "l1" }];
    const { container } = show([line("l1", "o1", "i1", "Wicker basket")], new Map([["o1", 2000]]));
    await waitFor(() => expect(rowOf(container, "Wicker basket")?.textContent).toContain("This sale was cancelled. $20 is coming back to you the way you paid."));
    await new Promise((r) => setTimeout(r, 20));
    expect(rowOf(container, "Wicker basket")?.textContent).not.toContain("strike");
  });

  it("a missed checkout's strike still marks only its own unpaid line (FTU-1175 kept)", async () => {
    db.rows = [{ user_id: "b1", reason: "missed_checkout", removed_at: null, cart_line_id: "l9" }];
    const unpaid = { ...BASE, line_id: "l9", item_id: "i9", item_title: "Rocking chair", order_id: null, order_status: null, total_cents: null, source: "offer" } as unknown as CartLine;
    const { container } = show([unpaid], new Map());
    await waitFor(() => expect(rowOf(container, "Rocking chair")?.textContent).toContain("This counted as a strike."));
  });
});
