/**
 * Fix queue 12-03, packet Q2-06, SHO-046: an item being typed counts as unsaved on Edit my shop, with the shop form
 * itself untouched. On "Add an item" (/shops/mine#add-item) and on the inline Edit, the back arrow, Back, a link and
 * the dock ask "Leave without saving?"; a saved, cancelled or put-back item does not.
 *
 * @mutate src/components/shops/ShopItemEditor.tsx |   useReportUnsaved(tr("shb.unsaved.items"), unsaved); |
 * @mutate src/components/shops/ShopEditView.tsx | onBack={itemUnsaved ? () => askToLeave("/shops/mine") : undefined} | onBack={undefined}
 * @mutate src/components/shops/ShopItemEditor.tsx |       else stockBase.reseed(sent); |       else stockBase.reseed();
 * @mutate src/hooks/useLeaveGuard.ts |   }, [active, rearm]); |   }, [active]);
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { Link, MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import type { ShopPage as ShopPageData } from "@/lib/shops/api";

vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: vi.fn(async () => ({ data: null, error: null })) } }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => true, useFeatureStatus: () => ({ on: true, settled: true, lastAnswer: true }) }));
vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ user: { id: "u1" }, isReady: true }) }));
const account = { user: { id: "u1" }, profile: {}, isLoading: false };
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => account }));
vi.mock("sonner", async () => (await import("@/test/helpers/sonnerMock")).sonnerMock());
vi.mock("@/components/AppPage", () => ({
  default: ({ title, onBack, children }: { title: string; onBack?: () => void; children: ReactNode }) => (
    <main><button type="button" onClick={onBack}>Go back</button><h1>{title}</h1>{children}</main>
  ),
}));
vi.mock("@/components/shops/ShopNotificationsRow", () => ({ ShopNotificationsRow: () => null }));

const api = vi.hoisted(() => ({ fetchShop: vi.fn(), fetchMyShopId: vi.fn(async () => "s1" as string | null), saveMyShopAll: vi.fn(async () => "s1") }));
vi.mock("@/lib/shops/api", async (orig) => ({
  ...(await orig<typeof import("@/lib/shops/api")>()),
  ...api,
  fetchShopCategories: async () => [{ slug: "bakery", label: "Bakery", group_slug: "food", group_label: "Food" }],
  shopPhotoUrl: (p: string) => `https://cdn/${p}`,
}));
vi.mock("@/lib/shops/orders", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/orders")>()), fetchCustomOrders: async () => "off" }));
const db = vi.hoisted(() => ({
  items: [] as Record<string, unknown>[],
  create: vi.fn(),
  update: vi.fn(),
}));
vi.mock("@/lib/shops/items", async (orig) => ({
  ...(await orig<typeof import("@/lib/shops/items")>()),
  fetchShopItems: async () => db.items.map((i) => ({ ...i })),
  fetchDailyOrderCap: async () => 5,
  createShopItem: db.create,
  updateShopItem: db.update,
  fetchMyItemReview: async () => null,
}));
vi.mock("@/components/shops/ShopItemOptionsEditor", () => ({ default: () => null }));
vi.mock("@/components/shops/ShopItemPreorderEditor", () => ({ default: () => null }));
vi.mock("@/lib/shops/variants", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/variants")>()), fetchItemOptions: async () => new Map() }));
vi.mock("@/lib/shops/pickupAddress", async (orig) => ({
  ...(await orig<typeof import("@/lib/shops/pickupAddress")>()),
  fetchMyPickupAddress: async () => ({ line1: "1 Main St", line2: null, city: "Broussard", state: "LA", postal_code: "70518" }),
  fetchMyPickupAddressProblem: async () => null,
}));
vi.mock("@/lib/shops/permits", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/permits")>()), fetchMyPermits: async () => [] }));
vi.mock("@/lib/shops/faqs", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/faqs")>()), fetchShopFaqs: async () => [] }));

import ShopEditPage from "@/pages/shops/ShopEditPage";
import { leaveIsGuarded } from "@/lib/leaveGuardRegistry";
import { useLeaveGuard } from "@/hooks/useLeaveGuard";

const page = (): ShopPageData => ({
  id: "s1", owner_id: "u1", name: "Bayou Bakes", about: "Kolaches.", category: "bakery", parishes_served: ["Lafayette"],
  area_label: "Broussard", storefront: false, pin_lat: 30.15, pin_lng: -91.96, offers_selling: true, offers_quotes: false,
  paused: false, badges: {} as ShopPageData["badges"], rating: null, review_count: 0, follower_count: 0, following: false,
  mine: true, sos_number: null, hidden: null, hidden_reason: null, hours: [],
  photos: [], created_at: "2026-10-15",
});

const item = (over: Record<string, unknown> = {}) => ({
  id: "i1", shop_id: "s1", title: "King cake", description: "Cinnamon.", status: "live", price_cents: 2500, kind: "made", subtype: "crafts",
  lead_time_days: 1, stock_count: null, photos: [], ...over,
});
const Where = () => { const l = useLocation(); return <p data-testid="where">{l.pathname + l.hash}</p>; };
const where = () => screen.getByTestId("where").textContent;

function renderAt(path: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[path]}>
        <Link to="/messages">Messages link</Link>
        <Where />
        <Routes>
          <Route path="/shops/mine" element={<ShopEditPage />} />
          <Route path="/shops/:id" element={<p>Shop page</p>} />
          <Route path="/messages" element={<p>Messages page</p>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}
const QUESTION = "Leave without saving?";
const button = (name: string) => screen.findByRole("button", { name }, { timeout: 8000 });
const title = () => screen.findByLabelText("Title", {}, { timeout: 8000 });
const typeTitle = async (value: string) => fireEvent.change(await title(), { target: { value } });
const tap = (to: string) => { let guarded = false; act(() => { guarded = leaveIsGuarded(to); }); return guarded; };
/** Read without asking (a tap that is guarded opens the question and turns the guard off): closing the tab warns. */
const unsaved = () => {
  const e = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(e);
  return e.defaultPrevented;
};
const clean = async () => {
  await waitFor(() => expect(unsaved()).toBe(false));
  expect(tap("/messages")).toBe(false);
};
const keepEditing = async () => {
  fireEvent.click(await button("Keep editing"));
  expect(screen.queryByText(QUESTION)).toBeNull(); // closes in the same tick as the tap (it was on screen just before)
};

beforeEach(async () => {
  // An earlier test's guard takes its history copy back off a tick later: start from a plain entry.
  await new Promise((r) => setTimeout(r, 50));
  window.history.pushState({}, "");
  api.fetchShop.mockReset().mockResolvedValue(page());
  api.saveMyShopAll.mockClear();
  db.items = [item()];
  db.create.mockReset().mockImplementation(async () => { db.items = [...db.items, item({ id: "i2", title: "Praline", status: "draft" })]; return "i2"; });
  db.update.mockReset().mockResolvedValue("live");
});

describe("SHO-046: an item being typed asks before any way out", () => {
  it("SHO-046 Add an item, shop form untouched: the back arrow, a link and the dock each ask; Leave goes", async () => {
    renderAt("/shops/mine#add-item");
    await title();
    expect(tap("/messages")).toBe(false);
    await typeTitle("Praline");
    fireEvent.click(await button("Go back"));
    expect(await screen.findByText(QUESTION)).toBeTruthy();
    await keepEditing();
    expect(((await title()) as HTMLInputElement).value).toBe("Praline");
    fireEvent.click(screen.getByRole("link", { name: "Messages link" }));
    expect(await screen.findByText(QUESTION)).toBeTruthy();
    await keepEditing();
    expect(tap("/messages")).toBe(true);
    expect(await screen.findByText(QUESTION)).toBeTruthy();
    expect(where()).toBe("/shops/mine#add-item");
    fireEvent.click(await button("Leave"));
    expect(await screen.findByText("Messages page")).toBeTruthy();
  });

  it("SHO-046 Add an item: Back (swipe-back) asks", async () => {
    renderAt("/shops/mine#add-item");
    await typeTitle("Praline");
    await waitFor(() => expect((window.history.state as Record<string, unknown> | null)?.lhLeaveGuard).toBe(true));
    act(() => { window.history.back(); });
    expect(await screen.findByText(QUESTION)).toBeTruthy();
    expect(where()).toBe("/shops/mine#add-item");
  });

  it("SHO-046 the back arrow's Leave goes to Edit my shop, which then asks nothing", async () => {
    renderAt("/shops/mine#add-item");
    await typeTitle("Praline");
    fireEvent.click(await button("Go back"));
    fireEvent.click(await button("Leave"));
    expect(await button("Add an item")).toBeTruthy();
    expect(where()).toBe("/shops/mine");
    expect(screen.queryByText(QUESTION)).toBeNull();
    expect(tap("/messages")).toBe(false);
  });

  it("SHO-046 a title put back as it was asks nothing", async () => {
    renderAt("/shops/mine#add-item");
    await typeTitle("Praline");
    await typeTitle("");
    expect(tap("/messages")).toBe(false);
  });

  it("SHO-046 the first save and Cancel clear it", async () => {
    renderAt("/shops/mine#add-item");
    await typeTitle("Praline");
    fireEvent.change(screen.getByLabelText("Price (dollars)"), { target: { value: "25" } });
    expect(tap("/messages")).toBe(true);
    await keepEditing();
    fireEvent.click(await button("Save and continue"));
    expect(await button("Save draft")).toBeTruthy();
    await clean();
    await typeTitle("Pralines");
    fireEvent.click(await button("Cancel"));
    fireEvent.click(await button("Leave"));
    // SHO-063: opened straight at #add-item (the shop page's "Add your first item", the "+"), it goes back to the shop.
    expect(await screen.findByText("Shop page")).toBeTruthy();
    expect(screen.queryByText(QUESTION)).toBeNull();
    expect(tap("/messages")).toBe(false);
  });

  it("SHO-046 the inline Edit asks; its Save clears it even when the server tidies the words", async () => {
    renderAt("/shops/mine");
    fireEvent.click(await button("Edit"));
    await title();
    expect(tap("/messages")).toBe(false);
    await typeTitle("Queen cake ");
    expect(tap("/messages")).toBe(true);
    expect((await screen.findByText(/Your changes aren't saved yet/)).textContent).toContain("Items");
    await keepEditing();
    db.update.mockImplementation(async () => { db.items = [item({ title: "Queen cake" })]; return "live"; });
    fireEvent.click(await button("Save changes"));
    await waitFor(async () => expect(((await title()) as HTMLInputElement).value).toBe("Queen cake"));
    await clean();
  });

  // Q4-75 SHO-127: Edit is its own screen (#edit-item=<id>), so the shop's main Save is no longer beside a half-typed
  // item. What this guarded (the item's edits never vanish without a question) is the back arrow asking there.
  it("SHO-046 an item being typed on its Edit screen asks before the back arrow leaves, with no shop Save beside it", async () => {
    renderAt("/shops/mine");
    fireEvent.click(await button("Edit"));
    await typeTitle("Queen cake");
    expect(where()).toBe("/shops/mine#edit-item=i1");
    expect(screen.queryByRole("button", { name: "Save shop details" })).toBeNull();
    fireEvent.click(await button("Go back"));
    expect(await screen.findByText(QUESTION)).toBeTruthy();
    expect(where()).toBe("/shops/mine#edit-item=i1");
  });
});

describe("SHO-046: useLeaveGuard on a page that moved on", () => {
  it("SHO-046 rearm puts the history copy on the current entry, so Back asks there", async () => {
    const ask = vi.fn();
    const h = renderHook(({ rearm }) => useLeaveGuard(true, ask, rearm), { initialProps: { rearm: false } });
    window.history.pushState({ idx: 9 }, ""); // the add-item screen, pushed over the copy
    h.rerender({ rearm: true });
    expect(window.history.state).toMatchObject({ idx: 9, lhLeaveGuard: true });
    act(() => { window.history.back(); });
    await waitFor(() => expect(ask).toHaveBeenCalledWith(null));
    h.unmount();
  });
});

// SHO-063: finishing (or cancelling) an item goes back where the item screen was opened: Edit my shop's own list comes
// back to the list; any other way in lands on the shop page, where the new item shows live.
// @mutate src/components/shops/ShopEditView.tsx | onLeave={() => navigate(itemBackTo, { replace: leaveGuardOnTop() })} /> | onLeave={() => navigate("/shops/mine", { replace: leaveGuardOnTop() })} />
// @mutate src/components/shops/ShopEditView.tsx | navigate(to, { state: FROM_EDIT }); } | navigate(to); }
describe("SHO-063: an item screen goes back where it was opened", () => {
  it("opened from Edit my shop's list (Edit), its Cancel comes back to the list", async () => {
    renderAt("/shops/mine");
    fireEvent.click(await button("Edit"));
    await title();
    expect(where()).toBe("/shops/mine#edit-item=i1");
    fireEvent.click(await button("Cancel"));
    await waitFor(() => expect(where()).toBe("/shops/mine"));
  });
  it("opened straight (the shop page's Add your first item), Cancel lands on the shop page", async () => {
    renderAt("/shops/mine#add-item");
    await title();
    fireEvent.click(await button("Cancel"));
    await waitFor(() => expect(where()).toBe("/shops/s1"));
  });
});

// SHO-065: shops_save_my_shop clears a checked Secretary of State number's badge when the number changes; the form
// says so before Save.
// @mutate src/components/shops/ShopEditView.tsx |         {shop.data?.sos_status === "registered" && form.sosNumber.trim() !== (shop.data?.sos_number ?? "") && ( |         {false && (
describe("SHO-065: editing a checked business number warns about the badge", () => {
  it("unchanged: no note; changed: the note", async () => {
    api.fetchShop.mockReset().mockResolvedValue({ ...page(), sos_number: "34567890K", sos_status: "registered" });
    renderAt("/shops/mine");
    const box = (await screen.findByLabelText(/Secretary of State number/)) as HTMLInputElement;
    await waitFor(() => expect(box.value).toBe("34567890K"));
    expect(document.querySelector("[data-sos-changed]")).toBeNull();
    fireEvent.change(box, { target: { value: "34567891K" } });
    expect(document.querySelector("[data-sos-changed]")?.textContent).toMatch(/takes your "Registered business" badge off/);
  });
});
