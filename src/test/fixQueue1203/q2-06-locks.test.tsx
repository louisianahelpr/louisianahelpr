/**
 * Fix queue 12-03, packet Q2-06, SHO-041 and SHO-046 with the real sections of Edit my shop (q2-06.test.tsx mocks them).
 *
 * At 3 Shops strikes every save the server refuses (shops_assert_owner_eligible) is off and says why: permit, items.
 * A hidden shop locks only adding and editing items (shop_hidden). What the server still allows stays on: taking an
 * item down, removing a photo, and (SHO-090, 20261216191800) the pickup address and the daily limit.
 *
 * @mutate src/components/shops/ShopEditView.tsx | <ShopPickupAddressSection /> | <ShopPickupAddressSection lockedNote={pausedNote} />
 * @mutate src/components/shops/ShopEditView.tsx | <ShopPermitSection userId={user.id} lockedNote={pausedNote} /> | <ShopPermitSection userId={user.id} />
 * @mutate src/components/shops/ShopEditView.tsx | ownerId={user.id} lockedNote={lockedNote} | ownerId={user.id} lockedNote={lockedNote} capLockedNote={pausedNote}
 * @mutate src/components/shops/ShopEditView.tsx | ownerId={user.id} lockedNote={lockedNote} | ownerId={user.id}
 * @mutate src/components/shops/ShopEditView.tsx | lockedNote={lockedNote} removeLocked={hidden} held= | lockedNote={lockedNote} removeLocked={!!lockedNote} held=
 * @mutate src/components/shops/ShopEditView.tsx |           {!lockedNote ? (\n |           {true ? (\n
 * @mutate src/components/shops/ShopEditView.tsx | onAdd={() => (dirtySections.length > 0 ? | onAdd={() => (false ?
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import type { ShopPage as ShopPageData } from "@/lib/shops/api";
import { enShopsBrowse } from "@/lib/i18n/enShopsBrowse";

vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: vi.fn(async () => ({ data: null, error: null })) } }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => true, useFeatureStatus: () => ({ on: true, settled: true, lastAnswer: true }) }));
vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ user: { id: "u1" }, isReady: true }) }));
const account = { user: { id: "u1" }, profile: {}, isLoading: false };
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => account }));
vi.mock("sonner", async () => (await import("@/test/helpers/sonnerMock")).sonnerMock());
vi.mock("@/components/AppPage", () => ({
  default: ({ title, children }: { title: string; children: ReactNode }) => <main><h1>{title}</h1>{children}</main>,
}));
vi.mock("@/components/shops/ShopNotificationsRow", () => ({ ShopNotificationsRow: () => null }));
vi.mock("@/components/shops/ShopItemEditor", () => ({ default: () => <p>Item editor</p> }));

const api = vi.hoisted(() => ({ fetchShop: vi.fn(), fetchMyShopId: vi.fn(async () => "s1" as string | null) }));
vi.mock("@/lib/shops/api", async (orig) => ({
  ...(await orig<typeof import("@/lib/shops/api")>()),
  ...api,
  fetchShopCategories: async () => [{ slug: "bakery", label: "Bakery", group_slug: "food", group_label: "Food" }],
  shopPhotoUrl: (p: string) => `https://cdn/${p}`,
}));
vi.mock("@/lib/shops/orders", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/orders")>()), fetchCustomOrders: async () => "off" }));
const ITEM = { id: "i1", title: "King cake", status: "live", price_cents: 2500, subtype: "handmade", kind: "goods" };
vi.mock("@/lib/shops/items", async (orig) => ({
  ...(await orig<typeof import("@/lib/shops/items")>()),
  fetchShopItems: async () => [ITEM],
  fetchDailyOrderCap: async () => 5,
  readinessLabel: () => "Ready now",
}));
vi.mock("@/lib/shops/variants", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/variants")>()), fetchItemOptions: async () => new Map() }));
vi.mock("@/lib/shops/pickupAddress", async (orig) => ({
  ...(await orig<typeof import("@/lib/shops/pickupAddress")>()),
  fetchMyPickupAddress: async () => ({ line1: "1 Main St", line2: null, city: "Broussard", state: "LA", postal_code: "70518" }),
  fetchMyPickupAddressProblem: async () => null,
}));
vi.mock("@/lib/shops/permits", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/permits")>()), fetchMyPermits: async () => [] }));
vi.mock("@/lib/shops/faqs", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/faqs")>()), fetchShopFaqs: async () => [] }));
const strikes = vi.hoisted(() => ({ fetchMyShopStrikes: vi.fn(async () => [] as unknown[]) }));
vi.mock("@/lib/shops/strikes", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/strikes")>()), fetchMyShopStrikes: strikes.fetchMyShopStrikes }));

import ShopEditPage from "@/pages/shops/ShopEditPage";

const page = (over: Partial<ShopPageData> = {}): ShopPageData => ({
  id: "s1", owner_id: "u1", name: "Bayou Bakes", about: "Kolaches.", category: "bakery", parishes_served: ["Lafayette"],
  area_label: "Broussard", storefront: false, pin_lat: 30.15, pin_lng: -91.96, offers_selling: true, offers_quotes: false,
  paused: false, badges: {} as ShopPageData["badges"], rating: null, review_count: 0, follower_count: 0, following: false,
  mine: true, sos_number: null, hidden: null, hidden_reason: null, hours: [],
  photos: [{ id: "p1", kind: "gallery", storage_path: "u1/p1.webp" }] as ShopPageData["photos"], created_at: "2026-10-15", ...over,
});
const THREE = [3, 4, 5].map((n) => ({ id: `k${n}`, offender_side: "shop", reason: "shop_cancelled", given_at: "2026-11-01T12:00:00Z", expires_at: `2027-0${n}-04T12:00:00Z` }));

function renderAt(path = "/shops/mine") {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[path]}>
        <Routes><Route path="/shops/mine" element={<ShopEditPage />} /></Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}
const button = async (name: string) => (await screen.findByRole("button", { name }, { timeout: 8000 })) as HTMLButtonElement;
const PAUSED = enShopsBrowse["shb.edit.lockedPaused"];
const HIDDEN = enShopsBrowse["shb.edit.lockedHidden"];

beforeEach(() => {
  api.fetchShop.mockReset().mockResolvedValue(page());
  strikes.fetchMyShopStrikes.mockReset().mockResolvedValue([]);
});

describe("SHO-041: every save the server refuses is off before anything is typed", () => {
  it("SHO-041 at 3 strikes: permit, Add an item and Edit are off and say why; SHO-090: the pickup address and daily limit stay on", async () => {
    strikes.fetchMyShopStrikes.mockResolvedValue(THREE);
    renderAt();
    const add = await button("Add an item");
    await waitFor(() => expect(add.disabled).toBe(true));
    for (const id of ["shop-permit-locked", "shop-items-locked"]) {
      expect((await screen.findByTestId(id)).textContent, id).toBe(PAUSED);
    }
    expect((await button("Send for a check")).disabled).toBe(true);
    expect((await button("Edit")).disabled).toBe(true);
    // SHO-090: the server takes these at the strike limit, so they are on and carry no lock line.
    expect((await button("Save pickup address")).disabled).toBe(false);
    expect(screen.queryByTestId("shop-pickup-locked")).toBeNull();
    expect(screen.queryByTestId("shop-daily-cap-locked")).toBeNull();
    fireEvent.change(screen.getByLabelText(/Most orders due on one day/), { target: { value: "7" } });
    expect((await button("Save")).disabled).toBe(false);
    // Taking an item down needs no good standing on the server.
    expect((await button("Take down")).disabled).toBe(false);
    // SHO-050: at 3 strikes the owner is not in good standing (shop_owner_in_good_standing, newest 20261018164444), so
    // shop_photos_held (20261112100000) moves the photos to the private bucket: a Remove would delete from job-photos
    // and orphan the held object. Remove is off, and the photo is a tile.
    expect((await button("Remove")).disabled).toBe(true);
    expect(screen.getByTestId("shop-photos-locked").textContent).toBe(PAUSED);
  });

  it("SHO-041 a hidden shop: items and Remove are off; the address, permit and daily limit still save", async () => {
    api.fetchShop.mockResolvedValue(page({ hidden: true, hidden_reason: "Selling alcohol." }));
    renderAt();
    expect((await button("Add an item")).disabled).toBe(true);
    expect((await screen.findByTestId("shop-items-locked")).textContent).toBe(HIDDEN);
    expect((await button("Edit")).disabled).toBe(true);
    expect((await button("Remove")).disabled).toBe(true);
    expect((await button("Take down")).disabled).toBe(false);
    expect((await button("Save pickup address")).disabled).toBe(false);
    expect((await button("Send for a check")).disabled).toBe(false);
    expect(screen.queryByTestId("shop-daily-cap-locked")).toBeNull();
  });

  it("SHO-041 a showing shop with no strikes: everything is on", async () => {
    renderAt();
    expect((await button("Add an item")).disabled).toBe(false);
    for (const b of ["Edit", "Remove", "Save pickup address", "Send for a check"]) expect((await button(b)).disabled, b).toBe(false);
    expect(screen.queryByTestId("shop-items-locked")).toBeNull();
  });

  it("SHO-041 the add-item screen shows the notice instead of the editor", async () => {
    renderAt("/shops/mine#add-item");
    expect(await screen.findByText("Item editor", {}, { timeout: 8000 })).toBeTruthy();
    expect(screen.queryByTestId("shop-add-item-locked")).toBeNull();
  });

  it.each([
    ["3 strikes", PAUSED, /You can't order or sell in Shops until/],
    ["hidden", HIDDEN, /Louisiana Helpr has hidden your shop/],
  ])("SHO-041 the add-item screen while locked (%s)", async (which, note, title) => {
    if (which === "hidden") api.fetchShop.mockResolvedValue(page({ hidden: true, hidden_reason: "Selling alcohol." }));
    else strikes.fetchMyShopStrikes.mockResolvedValue(THREE);
    renderAt("/shops/mine#add-item");
    const locked = await screen.findByTestId("shop-add-item-locked", {}, { timeout: 8000 });
    expect(locked.textContent).toContain(note);
    expect(locked.textContent).toMatch(title);
    expect(screen.queryByText("Item editor")).toBeNull();
  });
});

describe("SHO-046: Add an item does not drop a section's typed edits", () => {
  it("SHO-046 a typed pickup address asks first; Keep editing keeps it; Leave opens the editor", async () => {
    renderAt();
    const add = await button("Add an item");
    fireEvent.change(await screen.findByLabelText("Street address"), { target: { value: "2 Oak St" } });
    fireEvent.click(add);
    expect((await screen.findByText(/Your changes aren't saved yet/)).textContent).toContain("Pickup address");
    fireEvent.click(await button("Keep editing"));
    expect(screen.queryByText("Leave without saving?")).toBeNull(); // closes in the same tick as the tap (it was on screen just before)
    expect((screen.getByLabelText("Street address") as HTMLInputElement).value).toBe("2 Oak St");
    fireEvent.click(await button("Add an item"));
    fireEvent.click(await button("Leave"));
    expect(await screen.findByText("Item editor")).toBeTruthy();
    expect(screen.queryByText("Leave without saving?")).toBeNull();
  });
});
