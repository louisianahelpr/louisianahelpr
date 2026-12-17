/**
 * Fix queue 12-03, packet Q2-07 (Shops), SHO-358: the iPhone app's download Buy links out to the website, which App
 * Review 3.1.1(a) / 3.1.3 allow only on the United States storefront. The app now reads the storefront from StoreKit
 * (InAppPurchase getStorefront, the plugin it already ships) and links out only when it is the USA; anywhere else, or
 * when it can't tell, the downloads show with no Buy and "Downloads aren't sold in the app." The website is unchanged.
 *
 * @mutate src/hooks/useDownloadBuyMode.ts |   return code === "USA" \|\| code === "US"; |   return true;
 * @mutate src/components/shops/ShopDigitalBuy.tsx |             ) : mode === "none" \|\| struck ? ( |             ) : false ? (
 * @mutate src/components/shops/ShopItemsList.tsx | && (buyMode === "web" \|\| buyMode === "app") ? buyDigital | ? buyDigital
 * @mutate src/components/shops/ShopItemSheet.tsx | (buyMode === "none" ? t("shb.items.notInApp") : t("sho.item.buyBelow")) | t("sho.item.buyBelow")
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ShopItem } from "@/lib/shops/items";

const nat = vi.hoisted(() => ({ on: true }));
vi.mock("@/lib/nativeInit", () => ({ get isNativePlatform() { return nat.on; } }));
const ext = vi.hoisted(() => ({ open: vi.fn(async () => undefined) }));
vi.mock("@/lib/openExternalUrl", () => ({ openExternalUrl: ext.open }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { functions: { invoke: vi.fn() }, rpc: vi.fn() } }));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));
vi.mock("@/hooks/useFirstPayoutFee", () => ({ useFirstPayoutFeeCents: () => 0, useFirstPayoutFeeKnown: () => true }));
const items = vi.hoisted(() => ({ fetchShopItems: vi.fn() }));
vi.mock("@/lib/shops/items", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/items")>()), ...items }));
vi.mock("@/lib/shops/variants", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/variants")>()), fetchItemOptions: async () => new Map() }));
vi.mock("@/lib/shops/preorders", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/preorders")>()), fetchItemPreorders: async () => new Map() }));
vi.mock("@/components/shops/ShopReport", () => ({ ShopReportItem: () => null }));

import ShopItemsList from "@/components/shops/ShopItemsList";
import ShopDigitalBuy from "@/components/shops/ShopDigitalBuy";
import { ShopCartProvider } from "@/components/shops/shopCart";
import { isUsStorefront, readAppStoreCountry } from "@/hooks/useDownloadBuyMode";
import { enShopsBrowse } from "@/lib/i18n/enShopsBrowse";
import { esShopsBrowse } from "@/lib/i18n/esShopsBrowse";

type Exec = (ok: (v: unknown) => void, fail: (e: unknown) => void, service: string, action: string, args: unknown[]) => void;
const setStorefront = (answer: string | null | "throw") => {
  const exec: Exec = (ok, fail, service, action) => {
    if (answer === "throw") throw new Error("no plugin");
    if (service !== "InAppPurchase" || action !== "getStorefront") return fail("wrong call");
    if (answer === null) fail("Storefront not available");
    else ok(answer);
  };
  (window as unknown as { cordova?: { exec: Exec } }).cordova = { exec };
};

const download = (id: string, title: string) => ({
  id, kind: "digital", subtype: "digital", status: "live", title, description: "", price_cents: 500,
  lead_time_days: 0, stock_count: null, home_kitchen: false, photos: [],
}) as unknown as ShopItem;

function shopPage() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <ShopCartProvider>
          <ShopItemsList shopId="s1" reportable orderable />
          <ShopDigitalBuy shopId="s1" />
        </ShopCartProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  nat.on = true;
  ext.open.mockClear();
  items.fetchShopItems.mockResolvedValue([download("d1", "Coloring book")]);
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(() => {
  cleanup();
  delete (window as unknown as { cordova?: unknown }).cordova;
});

describe("SHO-358 the app's download link-out is for the US App Store only", () => {
  it("SHO-358 on the US storefront the app's Buy opens the website, as before", async () => {
    setStorefront("USA");
    shopPage();
    const box = await screen.findByTestId("shop-digital-buy");
    fireEvent.click(within(box).getByRole("button", { name: /^Buy · \$5/ }));
    expect(ext.open).toHaveBeenCalledWith(expect.stringContaining("/shops/s1?buy=d1"));
    // The item card's Buy is there too.
    expect(screen.getByRole("button", { name: "Buy Coloring book" })).toBeTruthy();
    expect(screen.queryByTestId("shop-digital-not-in-app")).toBeNull();
  });

  for (const [why, answer] of [["another country's storefront", "CAN"], ["an unreadable storefront", null], ["no StoreKit plugin", "throw"]] as const) {
    it(`SHO-358 on ${why} the app shows the downloads with no Buy, no link, and says so`, async () => {
      setStorefront(answer);
      shopPage();
      const note = await screen.findByTestId("shop-digital-not-in-app");
      expect(note.textContent).toBe("Downloads aren't sold in the app.");
      const box = screen.getByTestId("shop-digital-buy");
      expect(within(box).getByText("Coloring book")).toBeTruthy();
      expect(within(box).queryAllByRole("button")).toHaveLength(0);
      expect(within(box).queryAllByRole("link")).toHaveLength(0);
      await waitFor(() => expect(screen.getByRole("heading", { name: "Items" })).toBeTruthy());
      expect(screen.queryByRole("button", { name: "Buy Coloring book" })).toBeNull();
      expect(ext.open).not.toHaveBeenCalled();
    });
  }

  it("SHO-358 the item sheet doesn't send a buyer outside the US to a Buy that isn't there", async () => {
    setStorefront("GBR");
    shopPage();
    await screen.findByTestId("shop-digital-not-in-app");
    fireEvent.click(screen.getAllByRole("button", { name: /Coloring book/ })[0]);
    const cant = await screen.findByTestId("shop-item-sheet-cant");
    expect(cant.textContent).toBe("Downloads aren't sold in the app.");
  });

  it("SHO-358 the website keeps its Buy and billing step and never asks StoreKit", async () => {
    nat.on = false;
    const exec = vi.fn();
    (window as unknown as { cordova?: { exec: unknown } }).cordova = { exec };
    shopPage();
    const box = await screen.findByTestId("shop-digital-buy");
    fireEvent.click(within(box).getByRole("button", { name: /^Buy · \$5/ }));
    expect(await screen.findByTestId("shop-digital-billing")).toBeTruthy();
    expect(exec).not.toHaveBeenCalled();
    expect(ext.open).not.toHaveBeenCalled();
  });

  it("SHO-358 StoreKit's codes: USA and US count, others don't; no plugin reads as unknown", async () => {
    expect(isUsStorefront("USA")).toBe(true);
    expect(isUsStorefront("US")).toBe(true);
    for (const c of ["CAN", "PRI", "", null, undefined]) expect(isUsStorefront(c)).toBe(false);
    expect(await readAppStoreCountry()).toBeNull();
    setStorefront("usa");
    expect(await readAppStoreCountry()).toBe("USA");
  });

  it("SHO-358 the line reads in English and Spanish", () => {
    expect(enShopsBrowse["shb.items.notInApp"]).toBe("Downloads aren't sold in the app.");
    expect((esShopsBrowse as Record<string, string>)["shb.items.notInApp"]).toBe("Las descargas no se venden en la app.");
  });
});
