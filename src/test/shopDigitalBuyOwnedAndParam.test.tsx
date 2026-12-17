/**
 * Shops deep audit 12-03, lane sho-05.
 *   SHO-369: arriving with ?buy=<item> opens that item's address step ONCE: the param is removed, so Cancel closes the
 *            step; the step is scrolled into view and the street field focused. Backing out of Stripe returns to ?buy=.
 *   SHO-370: a member who already owns a download sees "You own this · Open in Orders" instead of Buy.
 *
 * @mutate src/components/shops/ShopDigitalBuy.tsx |     setParams((p) => { const next = new URLSearchParams(p); next.delete("buy"); return next; }, { replace: true });\n  }, [buyParam, downloads, picked, setParams]); |   }, [buyParam, downloads, picked, setParams]);
 * @mutate src/components/shops/ShopDigitalBuy.tsx |             {owned.has(d.id) ? ( |             {false ? (
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ShopItem } from "@/lib/shops/items";

vi.mock("@/lib/nativeInit", () => ({ isNativePlatform: false }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { functions: { invoke: vi.fn() }, rpc: vi.fn() } }));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));
vi.mock("@/hooks/useFirstPayoutFee", () => ({ useFirstPayoutFeeCents: () => 0, useFirstPayoutFeeKnown: () => true }));
vi.mock("@/hooks/useDownloadBuyMode", () => ({ useDownloadBuyMode: () => "web" }));
vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ user: { id: "u1" }, isReady: true }) }));
const items = vi.hoisted(() => ({ fetchShopItems: vi.fn() }));
vi.mock("@/lib/shops/items", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/items")>()), ...items }));
const orders = vi.hoisted(() => ({ fetchMyOrders: vi.fn() }));
vi.mock("@/lib/shops/orders", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/orders")>()), ...orders }));

import ShopDigitalBuy, { ownedDownloadIds } from "@/components/shops/ShopDigitalBuy";

const download = (id: string, title: string) => ({
  id, kind: "digital", subtype: "digital", status: "live", title, description: "", price_cents: 500,
  lead_time_days: 0, stock_count: null, home_kitchen: false, photos: [],
}) as unknown as ShopItem;

let search = "";
function Where() {
  search = useLocation().search;
  return null;
}
function show(path = "/shops/s1") {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[path]}><ShopDigitalBuy shopId="s1" /><Where /></MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  items.fetchShopItems.mockResolvedValue([download("d1", "Coloring book"), download("d2", "Patterns")]);
  orders.fetchMyOrders.mockResolvedValue([]);
  Element.prototype.scrollIntoView = vi.fn();
});

describe("SHO-369 ?buy= opens the step once", () => {
  it("opens, scrolls to and focuses the address step, drops the param, and Cancel closes it", async () => {
    show("/shops/s1?buy=d1");
    expect(await screen.findByTestId("shop-digital-billing")).toBeTruthy();
    await waitFor(() => expect(search).toBe(""));
    expect(Element.prototype.scrollIntoView).toHaveBeenCalledWith({ block: "center" });
    expect(document.activeElement?.id).toBe("dl-line1");
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByTestId("shop-digital-billing")).toBeNull();
  });
  it("backing out of Stripe returns to ?buy=<item>, which the page reads", () => {
    const src = readFileSync("supabase/functions/shop-checkout/index.ts", "utf8");
    expect(src).toContain("cancel_url: buildRedirectUrl(`/shops/${item.shop_id}?buy=${itemId}`, false),");
    expect(src).not.toContain("?item=${itemId}");
  });
});

describe("SHO-370 an owned download is never offered again", () => {
  it("shows You own this for a paid download, Buy for the rest", async () => {
    orders.fetchMyOrders.mockResolvedValue([
      { is_digital: true, status: "accepted", shop_order_lines: [{ item_id: "d1" }] },
    ]);
    show();
    const link = await screen.findByTestId("shop-digital-owned");
    expect(link.textContent).toBe("You own this · Open in Orders");
    expect(link.getAttribute("href")).toBe("/shops/orders");
    expect(screen.getByRole("button", { name: "Buy · $5" })).toBeTruthy();
    expect(screen.getAllByRole("button", { name: /^Buy/ })).toHaveLength(1);
  });
  it("only a paid, not refunded download order counts", () => {
    const line = (id: string) => [{ item_id: id }] as never;
    expect([...ownedDownloadIds([
      { is_digital: true, status: "handed_over", shop_order_lines: line("a") },
      { is_digital: true, status: "refunded", shop_order_lines: line("b") },
      { is_digital: true, status: "expired", shop_order_lines: line("c") },
      { is_digital: false, status: "accepted", shop_order_lines: line("d") },
    ])]).toEqual(["a"]);
  });
});
