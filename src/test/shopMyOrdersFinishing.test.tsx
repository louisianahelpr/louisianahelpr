/**
 * SHO-361 (Shops deep audit 12-03, lane sho-05): after Stripe's return a just-paid download or preorder is accepted
 * before stripe-webhook records the capture, so its Download button (which needs captured_at) was missing until a
 * reload. The list keeps re-reading while such an order is still finishing, the card says the download is on its way,
 * and the buyer's Shops orders are read again on every mount (keepOrderReadsFresh).
 *
 * @mutate src/components/shops/ShopMyOrdersView.tsx | (!hasRecentOrder(q.state.data) \|\| recentOrderStillFinishing(q.state.data)) | !hasRecentOrder(q.state.data)
 */
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { readFileSync } from "node:fs";
import type { ShopOrder } from "@/lib/shops/orders";

vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: vi.fn(), from: vi.fn(), functions: { invoke: vi.fn() } } }));

import ShopDigitalOrder from "@/components/shops/ShopDigitalOrder";
import { recentOrderStillFinishing } from "@/components/shops/ShopMyOrdersView";
import { keepOrderReadsFresh } from "@/lib/declutter/orderFreshness";

const now = Date.parse("2026-12-16T20:00:00Z");
const o = (over: Partial<ShopOrder>) => ({
  id: "o1", status: "accepted", created_at: "2026-12-16T19:58:00Z", captured_at: null, is_digital: true,
  preorder_item_id: null, items_cents: 500, tax_cents: 0, setup_fee_cents: 0, setup_fee_state: null, shop_order_lines: [],
  ...over,
}) as unknown as ShopOrder;

describe("SHO-361", () => {
  it("a just-paid download or preorder without its capture keeps the list re-reading; captured, held or old ones don't", () => {
    expect(recentOrderStillFinishing([o({})], now)).toBe(true);
    expect(recentOrderStillFinishing([o({ is_digital: false, preorder_item_id: "i1" })], now)).toBe(true);
    expect(recentOrderStillFinishing([o({ captured_at: "2026-12-16T19:59:00Z" })], now)).toBe(false);
    expect(recentOrderStillFinishing([o({ is_digital: false })], now)).toBe(false);
    expect(recentOrderStillFinishing([o({ status: "held" })], now)).toBe(false);
    expect(recentOrderStillFinishing([o({ created_at: "2026-12-16T19:00:00Z" })], now)).toBe(false);
  });

  it("the list's refetch waits for the capture, not only for the order to appear", () => {
    const src = readFileSync("src/components/shops/ShopMyOrdersView.tsx", "utf8");
    expect(src).toContain('(!hasRecentOrder(q.state.data) || recentOrderStillFinishing(q.state.data))');
  });

  it("an accepted download not yet captured says it's getting ready", () => {
    render(<QueryClientProvider client={new QueryClient()}><ShopDigitalOrder order={o({})} side="buyer" /></QueryClientProvider>);
    expect(screen.getByTestId("shop-digital-order-finishing").textContent).toBe("Getting your download ready…");
  });

  it("the buyer's Shops orders are always read fresh", () => {
    const qc = new QueryClient();
    keepOrderReadsFresh(qc);
    expect(qc.getQueryDefaults(["shops", "my-orders", "u1"])).toMatchObject({ staleTime: 0, refetchOnMount: "always", refetchOnWindowFocus: "always" });
  });

  it("SHO-362: a download stopped by a different billing address says why and offers Buy again", () => {
    render(<MemoryRouter><QueryClientProvider client={new QueryClient()}><ShopDigitalOrder side="buyer"
      order={o({ status: "expired", close_reason: "amount_mismatch", shop_id: "s1", shop_order_lines: [{ id: "l1", item_id: "d1" }] } as never)} /></QueryClientProvider></MemoryRouter>);
    expect(screen.getByTestId("shop-digital-order-mismatch").textContent).toContain("Not charged: the card's billing address didn't match the one you typed.");
    expect(screen.getByRole("link", { name: "Buy again" }).getAttribute("href")).toBe("/shops/s1?buy=d1");
  });
  it("SHO-362: the card page and the address step both say to use the same billing address", () => {
    expect(readFileSync("supabase/functions/shop-checkout/index.ts", "utf8")).toContain("Use the same billing address you typed before: a different one stops the purchase and nothing is charged.");
  });
});
