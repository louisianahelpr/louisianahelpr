/**
 * SHO-369 / SHO-370 (fix queue 12-15, Shops audit 12-03) on a shop page's Downloads:
 * - SHO-369: a ?buy=<item> link opens that item's address step once (the param is dropped), so Cancel closes it and it
 *   stays closed; the step scrolls into view with the cursor in Street. Backing out of Stripe returns to ?buy=<item>.
 * - SHO-370: a download the member already owns reads "You own this · Open in Orders" (a link to /shops/orders), never
 *   Buy, so nobody types an address only to hear "You already bought this".
 *
 * @mutate src/components/shops/ShopDigitalBuy.tsx |     setParams((p) => { const next = new URLSearchParams(p); next.delete("buy"); return next; }, { replace: true });\n  }, [buyParam, items.data, setParams]); |   }, [buyParam, items.data, setParams]);
 * @mutate src/components/shops/ShopDigitalBuy.tsx |             {owned.has(d.id) ? ( |             {false ? (
 * @mutate supabase/functions/shop-checkout/index.ts |       cancel_url: buildRedirectUrl(`/shops/${item.shop_id}?buy=${itemId}`, false), |       cancel_url: buildRedirectUrl(`/shops/${item.shop_id}?item=${itemId}`, false),
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { ShopItem } from "@/lib/shops/items";
import type { ShopOrder } from "@/lib/shops/orders";

const items = vi.hoisted(() => ({ fetchShopItems: vi.fn() }));
const orders = vi.hoisted(() => ({ fetchMyOrders: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { functions: { invoke: vi.fn() }, rpc: vi.fn() } }));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));
vi.mock("@/hooks/useFirstPayoutFee", () => ({ useFirstPayoutFeeCents: () => 0, useFirstPayoutFeeKnown: () => true }));
vi.mock("@/hooks/useDownloadBuyMode", () => ({ useDownloadBuyMode: () => "web" }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "u1" } }) }));
vi.mock("@/lib/shops/items", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/items")>()), ...items }));
vi.mock("@/lib/shops/orders", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/orders")>()), ...orders }));

import ShopDigitalBuy, { ownedDownloadIds } from "./ShopDigitalBuy";

const dl = (id: string, title: string): ShopItem => ({
  id, kind: "digital", subtype: "digital", status: "live", title, description: "", price_cents: 500, lead_time_days: 0,
  stock_count: null, home_kitchen: false, photos: [],
} as unknown as ShopItem);
const order = (itemId: string, status: ShopOrder["status"]) =>
  ({ id: `o-${itemId}`, is_digital: true, status, shop_order_lines: [{ item_id: itemId }] }) as unknown as ShopOrder;

let where = "";
function Where() {
  const l = useLocation();
  where = l.search;
  return null;
}
function page(at = "/shops/s1") {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[at]}><ShopDigitalBuy shopId="s1" /><Where /></MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  items.fetchShopItems.mockResolvedValue([dl("d1", "Coloring book"), dl("d2", "Recipe cards")]);
  orders.fetchMyOrders.mockResolvedValue([]);
  Element.prototype.scrollIntoView = vi.fn();
});

describe("SHO-369: a ?buy= link opens the step once", () => {
  it("opens the item's address step, drops the param, focuses Street, and Cancel keeps it closed", async () => {
    page("/shops/s1?x=1&buy=d2");
    await screen.findByTestId("shop-digital-billing");
    await waitFor(() => expect(where).toBe("?x=1"));
    expect(document.activeElement?.id).toBe("dl-line1");
    expect(Element.prototype.scrollIntoView).toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByTestId("shop-digital-billing")).toBeNull();
  });

  it("backing out of Stripe returns to ?buy=<item>, which this screen reads", () => {
    const edge = readFileSync(resolve(__dirname, "../../../supabase/functions/shop-checkout/index.ts"), "utf8");
    expect(edge).toContain("cancel_url: buildRedirectUrl(`/shops/${item.shop_id}?buy=${itemId}`, false),");
    expect(edge).not.toContain("?item=${itemId}");
  });
});

describe("SHO-370: an owned download says so", () => {
  it("shows You own this, linking to Orders, in place of Buy", async () => {
    orders.fetchMyOrders.mockResolvedValue([order("d1", "handed_over")]);
    page();
    const owned = await screen.findByTestId("shop-digital-owned");
    expect(owned.textContent).toBe("You own this · Open in Orders");
    expect(owned.getAttribute("href")).toBe("/shops/orders");
    expect(screen.getAllByRole("button", { name: /^Buy/ })).toHaveLength(1);
  });

  it("counts only paid, unrefunded digital orders, as the server's already_bought does", () => {
    expect([...ownedDownloadIds([order("a", "accepted"), order("b", "handed_over"), order("c", "refunded" as ShopOrder["status"]),
      order("d", "expired" as ShopOrder["status"])])]).toEqual(["a", "b"]);
    expect(ownedDownloadIds(undefined).size).toBe(0);
  });
});
