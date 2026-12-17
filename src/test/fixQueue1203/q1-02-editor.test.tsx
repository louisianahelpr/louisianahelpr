/**
 * Fix queue 12-03, packet Q1-02: the item editor (SHO-108, SHO-109). The server side of SHO-108 is proved in
 * src/test/pglite/shopsServiceHasNoStock.pglite.mjs (NEW_MIGRATION=skip -> 3 FAIL).
 *
 * @mutate src/components/shops/ShopItemEditor.tsx |     stockCount: !digital && d.kind !== "service" && d.kind !== "rental" && d.readyNow ? | stockCount: !digital && d.kind !== "rental" && d.readyNow ?
 * @mutate src/components/shops/ShopItemEditor.tsx |   }).concat(publishHolds); |   });
 * @mutate src/components/shops/ShopItemEditor.tsx |       {beforePublish}\n |
 * @mutate src/components/shops/ShopItemOptionsEditor.tsx |   const dirty = sends(lists, rows) !== sends(start.lists, start.rows); |   const dirty = false;
 * @mutate supabase/migrations/20261206180247_shops_items_q2_01.sql |   IF p_kind = 'service' AND p_stock_count IS NOT NULL THEN | IF false THEN
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { join } from "node:path";
import type { CottageStatus, ShopItem } from "@/lib/shops/items";
import { blankSqlComments } from "@/test/helpers/blankNonCode";
import { effectiveDefs } from "@/test/helpers/effectiveFunctionDefs";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => true, useFeatureStatus: () => ({ on: true, settled: true, lastAnswer: true }) }));
const toast = vi.hoisted(() => Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }));
vi.mock("sonner", () => ({ toast }));
vi.mock("@/components/DatePickerField", () => ({ DatePickerField: () => <span>date</span> }));

const api = vi.hoisted(() => ({
  fetchShopItems: vi.fn(), fetchDailyOrderCap: vi.fn(), fetchCottageStatus: vi.fn(), fetchMyItemReview: vi.fn(),
  createShopItem: vi.fn(), updateShopItem: vi.fn(),
}));
vi.mock("@/lib/shops/items", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/items")>()), ...api, itemPhotoUrl: (p: string) => `https://cdn/${p}` }));
const variantsApi = vi.hoisted(() => ({ fetchItemOptions: vi.fn() }));
vi.mock("@/lib/shops/variants", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/variants")>()), ...variantsApi }));
vi.mock("@/lib/shops/preorders", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/preorders")>()), fetchItemPreorders: async () => new Map() }));

import ShopItemsSection from "@/components/shops/ShopItemsSection";
import ShopItemEditor from "@/components/shops/ShopItemEditor";

const cottage = { year: 2026, cap_cents: 3000000, sales_cents: 0, warn: false, reached: false, confirmed: true } as CottageStatus;
const item = (over: Partial<ShopItem> = {}): ShopItem => ({
  id: "it1", kind: "made", subtype: "candles", status: "draft", title: "Fig candle", description: "Soy wax.",
  price_cents: 1800, lead_time_days: 2, stock_count: null, home_kitchen: false, photos: [], ...over,
});
function renderWith(ui: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(<QueryClientProvider client={qc}><MemoryRouter>{ui}</MemoryRouter></QueryClientProvider>);
}

beforeEach(() => {
  for (const f of Object.values(api)) f.mockReset();
  api.fetchDailyOrderCap.mockResolvedValue(null);
  api.fetchCottageStatus.mockResolvedValue(cottage);
  api.fetchMyItemReview.mockResolvedValue(null);
  variantsApi.fetchItemOptions.mockReset().mockResolvedValue(new Map());
  toast.mockReset(); toast.success.mockReset(); toast.error.mockReset();
  Element.prototype.scrollIntoView = vi.fn();
});

describe("SHO-108: a service never carries a stock count", () => {
  it("SHO-108: ticking 'ready now' and then picking a service saves no count; the server refuses one too", async () => {
    api.createShopItem.mockResolvedValue("new1");
    renderWith(<ShopItemEditor ownerId="u1" item={null} onCreated={() => undefined} onDone={() => undefined} />);
    fireEvent.click(screen.getByRole("checkbox", { name: /I have some ready now/ }));
    fireEvent.change(screen.getByLabelText("How many are ready"), { target: { value: "5" } });
    fireEvent.change(screen.getByLabelText("What kind of item"), { target: { value: "service" } });
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Yard cleanup" } });
    fireEvent.change(screen.getByLabelText("Price for one booking ($)"), { target: { value: "40" } });
    fireEvent.click(screen.getByRole("button", { name: "Save and continue" }));
    await waitFor(() => expect(api.createShopItem).toHaveBeenCalledTimes(1));
    expect(api.createShopItem.mock.calls[0][0]).toMatchObject({ kind: "service", stockCount: null });
    // A service saved before the fix with a hidden count (its stock box is hidden): Save drops the count.
    api.updateShopItem.mockResolvedValue("draft");
    renderWith(<ShopItemEditor ownerId="u1" item={item({ id: "svc1", kind: "service", subtype: "lawn_care", stock_count: 5 } as Partial<ShopItem>)}
      onCreated={() => undefined} onDone={() => undefined} />);
    fireEvent.click(screen.getByRole("button", { name: "Save draft" }));
    await waitFor(() => expect(api.updateShopItem).toHaveBeenCalledTimes(1));
    expect(api.updateShopItem.mock.calls[0][1]).toMatchObject({ kind: "service", stockCount: null });
    const defs = effectiveDefs(join(process.cwd(), "supabase/migrations"));
    const live = (n: string) => blankSqlComments(defs.get(n)?.stmt ?? "").replace(/\s+/g, " ");
    expect(live("shops_check_item_fields")).toContain("IF p_kind = 'service' AND p_stock_count IS NOT NULL THEN RAISE EXCEPTION 'service_no_stock'");
    expect(live("shops_set_item_stock")).toContain("IF v_item.kind = 'service' AND p_stock_count IS NOT NULL THEN RAISE EXCEPTION 'service_no_stock'");
  });
});

describe("SHO-109: Options and Preorder come before Publish, and typed options hold it", () => {
  it("SHO-109: the Options card sits above Publish, and unsaved options keep Publish off with a reason", async () => {
    api.fetchShopItems.mockResolvedValue([item()]);
    renderWith(<ShopItemsSection shopId="s1" ownerId="u1" />);
    fireEvent.click(await screen.findByRole("button", { name: "Edit" }));
    const options = await screen.findByRole("heading", { name: "Options (optional)" });
    const publish = screen.getByRole("button", { name: "Publish" });
    expect(options.compareDocumentPosition(publish) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.queryByText("Save your options above first.")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Add an option list" }));
    fireEvent.change(screen.getByLabelText("Option name"), { target: { value: "Size" } });
    fireEvent.change(screen.getByLabelText("Choices, separated by commas"), { target: { value: "Small, Large" } });
    expect(await screen.findByText("Save your options above first.")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Publish" }) as HTMLButtonElement).disabled).toBe(true);
  });
});
