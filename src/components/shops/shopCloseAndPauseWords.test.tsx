/**
 * Shops deep audit 12-03:
 * - SHO-062: "Close my shop" is not offered while the shop has open orders (shops_close_my_shop refuses them, after
 *   the confirm); the card says how many, with a way to them. With none it is the close button as before.
 * - SHO-060: pausing says what it stops and what it doesn't: the row ("Pause new orders" without closing, orders you
 *   already have still get made), and the owner's and a visitor's paused notice on the shop page each have a body.
 *
 * @mutate src/components/shops/ShopCloseCard.tsx |         {open > 0 ? ( |         {false ? (
 *   (The shop page's notices render in src/components/shops/shopViewQuotesLine.test.tsx.)
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { enShopOrders } from "@/lib/i18n/enShopOrders";
import { enShopsBrowse } from "@/lib/i18n/enShopsBrowse";

const state = vi.hoisted(() => ({ open: 0 }));
vi.mock("@/lib/shops/orders", async (orig) => ({ ...(await orig<object>()), fetchShopOpenOrderCount: async () => state.open }));
vi.mock("@/lib/shops/handover", async (orig) => ({ ...(await orig<object>()), fetchShopCloseBlock: async () => null }));
vi.mock("@/lib/shops/api", async (orig) => ({
  ...(await orig<object>()),
  closeMyShop: vi.fn(),
  fetchShop: async () => ({ id: "s1", paused: false }),
}));

import ShopCloseCard from "./ShopCloseCard";

afterEach(() => {
  cleanup();
  state.open = 0;
});

function wrap(node: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}><MemoryRouter>{node}</MemoryRouter></QueryClientProvider>);
}

describe("SHO-062: Close my shop waits for open orders", () => {
  it("2 open orders: no close button; the count and a link to the orders", async () => {
    state.open = 2;
    wrap(<ShopCloseCard shopId="s1" hidden={false} />);
    const line = await screen.findByText(/You have 2 open orders\. Finish them before closing your shop\./);
    expect(line.closest("[data-close-open-orders]")?.getAttribute("data-close-open-orders")).toBe("2");
    expect(screen.getByRole("link", { name: "See your orders" }).getAttribute("href")).toBe("/shops?tab=shop");
    expect(screen.queryByRole("button", { name: "Close my shop" })).toBeNull();
  });

  it("no open order: the close button, enabled once the count is in", async () => {
    wrap(<ShopCloseCard shopId="s1" hidden={false} />);
    const close = await screen.findByRole("button", { name: "Close my shop" });
    await vi.waitFor(() => expect((close as HTMLButtonElement).disabled).toBe(false));
    expect(screen.queryByText(/open order/)).toBeNull();
  });
});

describe("SHO-060: pause words say what stops and what doesn't", () => {
  it("the button, the row and both notices", () => {
    // SHO-085: the shop page's own pause button is gone; the page shows Shop settings' "Take a break" row (ShopPauseRow).
    expect(enShopOrders).not.toHaveProperty("shv.pause");
    expect(enShopOrders["shv.pausedBody"]).toMatch(/New orders and custom requests are stopped\. Orders you already have still need to be made and handed over\./);
    expect(enShopOrders["shv.pausedBody"]).toMatch(/shared link says it's paused/);
    expect(enShopOrders["shv.pausedVisitorBody"]).toMatch(/isn't taking new orders right now/);
    expect(enShopsBrowse["shb.dash.pauseRowBody"]).toMatch(/without closing/);
    expect(enShopsBrowse["shb.dash.pauseRowBody"]).toMatch(/orders you already have still need to be made and handed over/);
  });
});
