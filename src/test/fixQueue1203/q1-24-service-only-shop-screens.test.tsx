/**
 * Fix queue 12-03, packet Q1-24, SHO-353 (review follow-up): the server lets a shop of at-home services (lawn care,
 * plumbing, a DJ) take orders with no pickup address, so the owner's screens must stop asking for one.
 *   - ShopSetupCard leaves the pickup row off when the shop has no address but takes_orders is true.
 *   - nudgePickupAddress shows no "item live, no pickup address" toast for an at-home service.
 *   - The shop page copy (takes_orders) is refreshed when an item goes live, comes down or changes where its work is.
 * Here: the real card and helper are mounted, with only the data calls stubbed.
 *
 * @mutate src/components/shops/ShopSetupCard.tsx |     ...(pickup.data \|\| shop.data.takes_orders !== true ? [pickupStep] : []), |     pickupStep,
 * @mutate src/components/shops/nudgePickupAddress.ts |   if (atHome) return;\n | \n
 * @mutate src/components/shops/nudgePickupAddress.ts |   refreshShopTakesOrders(qc);\n  if (atHome) return; |   if (atHome) return;
 * @mutate src/components/shops/ShopItemEditor.tsx | void nudgePickupAddress(qc, d.kind === "service" && item?.at_buyer === true); | void nudgePickupAddress(qc, false);
 * @mutate src/components/shops/ShopItemsSection.tsx |       refreshShopTakesOrders(qc); // SHO-353: the last item off can change whether the shop takes orders\n | \n
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { toast } from "sonner";
import type { ShopPage as ShopPageData } from "@/lib/shops/api";
import { blankComments } from "../helpers/blankNonCode";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("sonner", async () => (await import("@/test/helpers/sonnerMock")).sonnerMock());

const api = vi.hoisted(() => ({ fetchShop: vi.fn() }));
vi.mock("@/lib/shops/api", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/api")>()), ...api }));
const pick = vi.hoisted(() => ({ fetchMyPickupAddress: vi.fn(async () => null as unknown) }));
vi.mock("@/lib/shops/pickupAddress", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/pickupAddress")>()), ...pick }));
const items = vi.hoisted(() => ({ fetchShopItems: vi.fn(async () => [] as unknown[]) }));
vi.mock("@/lib/shops/items", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/items")>()), ...items }));

import ShopSetupCard from "@/components/shops/ShopSetupCard";
import { nudgePickupAddress, refreshShopTakesOrders } from "@/components/shops/nudgePickupAddress";

const ROOT = resolve(__dirname, "../../..");
const src = (p: string) => blankComments(readFileSync(resolve(ROOT, p), "utf8"));

const page = (over: Partial<ShopPageData> = {}): ShopPageData => ({
  id: "s1", owner_id: "u1", name: "Acadiana Lawn", about: "Mowing.", category: "lawn", parishes_served: ["Lafayette"],
  area_label: "Broussard", storefront: false, pin_lat: 30.15, pin_lng: -91.96, offers_selling: true, offers_quotes: false,
  paused: false, badges: {} as ShopPageData["badges"], rating: null, review_count: 0, follower_count: 0, following: false,
  mine: true, sos_number: null, hidden: null, hidden_reason: null, hours: [], photos: [], created_at: "2026-10-15", ...over,
});

function mountCard() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={qc}><MemoryRouter><ShopSetupCard shopId="s1" /></MemoryRouter></QueryClientProvider>);
}

beforeEach(() => {
  vi.clearAllMocks();
  pick.fetchMyPickupAddress.mockResolvedValue(null);
  items.fetchShopItems.mockResolvedValue([{ id: "i1", status: "live", title: "Mow a yard", kind: "service", at_buyer: true }]);
});

describe("SHO-353: an at-home service shop is not asked for a pickup address", () => {
  it("SHO-353 a shop that takes orders with no pickup address shows no pickup row on its setup card", async () => {
    api.fetchShop.mockResolvedValue(page({ takes_orders: true }));
    mountCard();
    const card = await screen.findByTestId("shop-setup-card"); // still open: no logo or cover yet
    expect(card.querySelectorAll("li").length).toBe(2);
    expect(screen.queryByTestId("shop-setup-pickup")).toBeNull();
    expect(card.textContent).not.toContain("Buyers can't order until you do.");
  });

  it("SHO-353 a shop that does not take orders yet (no address, ordinary items) is still asked (control)", async () => {
    api.fetchShop.mockResolvedValue(page({ takes_orders: false }));
    mountCard();
    const row = await screen.findByTestId("shop-setup-pickup");
    expect(row.getAttribute("data-done")).toBe("false");
    expect(row.textContent).toContain("Buyers can't order until you do.");
  });

  it("SHO-353 an at-home service going live shows no pickup toast; an ordinary item still does", async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    await nudgePickupAddress(qc, true);
    expect(toast.success).not.toHaveBeenCalled();
    expect(pick.fetchMyPickupAddress).not.toHaveBeenCalled();

    await nudgePickupAddress(qc, false);
    expect(pick.fetchMyPickupAddress).toHaveBeenCalledTimes(1);
    expect(toast.success).toHaveBeenCalledTimes(1);
  });

  it("SHO-353 an item going live, coming down or changing where its work is refreshes the shop's takes_orders", async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    qc.setQueryData(["shops", "page", "s1"], page({ takes_orders: false }));
    expect(qc.getQueryState(["shops", "page", "s1"])?.isInvalidated).toBe(false);
    refreshShopTakesOrders(qc);
    await waitFor(() => expect(qc.getQueryState(["shops", "page", "s1"])?.isInvalidated).toBe(true));

    qc.setQueryData(["shops", "page", "s1"], page({ takes_orders: false }));
    await nudgePickupAddress(qc, true);
    expect(qc.getQueryState(["shops", "page", "s1"])?.isInvalidated).toBe(true);

    const editor = src("src/components/shops/ShopItemEditor.tsx");
    expect(editor).toMatch(/if \(next === "live"\) void nudgePickupAddress\(qc, d\.kind === "service" && item\?\.at_buyer === true\);/);
    expect(editor).toMatch(/setShopItemAtBuyer\(id as string, v\),\s*onSuccess: \(\) => \{\s*refresh\(\);\s*refreshShopTakesOrders\(qc\);/);
    const section = src("src/components/shops/ShopItemsSection.tsx");
    // SHO-136: the mutation now removes a download draft's files first, then withdraws (item.id).
    expect(section).toMatch(/await withdrawShopItem\(item\.id\);\s*\},\s*onSuccess: \(\) => \{(?:(?!onError)[\s\S])*refreshShopTakesOrders\(qc\);/);
  });
});
