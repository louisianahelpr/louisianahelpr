/**
 * SHO-183 (Shops deep audit 12-03): every item card ended in an Order button AND a Report button, so a two-column grid
 * of ten items carried ten flags. Where a tap opens the item's sheet, Report now lives in that sheet; a card keeps it
 * only where no sheet opens (so every visitor can still report).
 *
 * @mutate src/components/shops/ShopProfile.tsx |                 {reportable && !onOpen && <ShopReportItem | {reportable && <ShopReportItem
 * @mutate src/components/shops/ShopItemsList.tsx |           preorders={preorders.data} reportable={reportable} /> |           preorders={preorders.data} />
 * @mutate src/components/shops/ShopItemSheet.tsx |         {reportable && (\n          <div className="flex justify-end" data-testid="shop-item-sheet-report"> |         {false && (\n          <div className="flex justify-end" data-testid="shop-item-sheet-report">
 */
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ShopItem } from "@/lib/shops/items";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => true, useFeatureStatus: () => ({ on: true, settled: true, lastAnswer: true }) }));
vi.mock("@/hooks/useDownloadBuyMode", () => ({ useDownloadBuyMode: () => "web" }));
const ITEM = { id: "p1", kind: "made", subtype: "candles", status: "live", title: "Fig candle", description: "", price_cents: 2000,
  lead_time_days: 0, stock_count: null, home_kitchen: false, photos: [] } as unknown as ShopItem;
vi.mock("@/lib/shops/items", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/items")>()), fetchShopItems: async () => [ITEM] }));
vi.mock("@/lib/shops/variants", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/variants")>()), fetchItemOptions: async () => new Map() }));
vi.mock("@/lib/shops/preorders", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/preorders")>()), fetchItemPreorders: async () => new Map() }));

import ShopItemsList from "./ShopItemsList";
import { ShopCartProvider } from "./shopCart";

function list(orderable: boolean) {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter><ShopCartProvider><ShopItemsList shopId="s1" reportable orderable={orderable} /></ShopCartProvider></MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("SHO-183: item Report sits in the item sheet, not on every card", () => {
  it("an orderable shop's cards carry no Report; the item's sheet does", async () => {
    list(true);
    await screen.findByText("Fig candle");
    expect(document.querySelector("[data-report-item]")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Fig candle" }));
    const inSheet = await screen.findByTestId("shop-item-sheet-report");
    expect(inSheet.querySelector("[data-report-item]")).not.toBeNull();
  });

  it("where no sheet opens, the card keeps Report", async () => {
    list(false);
    await screen.findByText("Fig candle");
    expect(document.querySelectorAll("[data-report-item]")).toHaveLength(1);
  });
});
