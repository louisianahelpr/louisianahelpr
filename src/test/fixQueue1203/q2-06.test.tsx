/**
 * Fix queue 12-03, packet Q2-06: Shops "Open a shop" / "Edit my shop" (/shops/mine, ShopEditView).
 *
 * SHO-041  3 Shops strikes, or a hidden shop: said at the top before anything is typed; the saves the server refuses
 *          are off and say why; hiding always tells the owner (20261206204013, PGlite shopsHideTellsOwner).
 * SHO-044  the storefront box no longer promises a map pin at the store's exact place.
 * SHO-045  "What buyers can do": the price list is for makers, services and rentals; unticking it warns about live items.
 * SHO-046  a filled "Open a shop" form asks before leaving; so does Back, a link and the phone dock (useLeaveGuard).
 * SHO-048  one save call for the shop, its hours and its custom-orders switch (20261206204014, PGlite
 *          shopsSaveMyShopAll); Save is off while nothing changed.
 *
 * @mutate src/components/shops/ShopEditView.tsx |   const lockedNote = hidden ? t("shb.edit.lockedHidden") : paused ? t("shb.edit.lockedPaused") : null; |   const lockedNote = null as string \| null;
 * @mutate src/components/shops/ShopEditView.tsx | disabled={save.isPending \|\| paused \|\| (!!myId.data && !mainDirty)} | disabled={save.isPending}
 * @mutate src/components/shops/ShopEditView.tsx |   const mainDirty = newShopDirty \|\| (loaded | const mainDirty = (loaded
 * @mutate src/components/shops/ShopEditView.tsx |   useLeaveGuard(anyUnsaved && !confirmLeave && !leaving, askToLeave, itemUnsaved); |   useLeaveGuard(false, askToLeave, itemUnsaved);
 * @mutate src/components/shops/ShopEditNotices.tsx |       <ShopMyStrikes /> |       {null}
 * @mutate src/components/shops/ShopOffersFields.tsx |   const sellingOff = savedSelling && !form.offersSelling && liveItems > 0; |   const sellingOff = false;
 * @mutate src/components/shops/ShopEditView.tsx |         </UnsavedSectionsProvider>\n        {leaveDialog}\n |         </UnsavedSectionsProvider>\n
 * @mutate src/components/shops/ShopEditView.tsx |         />\n        {leaveDialog}\n |         />\n
 * @mutate src/components/shops/ShopEditView.tsx |       if (!hidden) await saveLinksIfChanged( |       await saveLinksIfChanged(
 * @mutate src/components/shops/ShopSocialPagesFields.tsx |             disabled={!!lockedNote}\n | \n
 * @mutate src/hooks/useLeaveGuard.ts |       if (!onTop \|\| markedOnTop()) return; |       return;
 * @mutate src/lib/shops/api.ts |   const res = await supabase.rpc("shops_save_my_shop_all", { |   const res = await supabase.rpc("shops_save_my_shop_allx", {
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { Link, MemoryRouter, Route, Routes, useNavigate } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import type { ShopPage as ShopPageData } from "@/lib/shops/api";
import { enShopsBrowse } from "@/lib/i18n/enShopsBrowse";
import { esShopsBrowse } from "@/lib/i18n/esShopsBrowse";
import { effectiveDefs } from "../helpers/effectiveFunctionDefs";
import { blankSqlComments } from "../helpers/blankNonCode";

const ROOT = resolve(__dirname, "../../..");

const sb = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: sb }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => true, useFeatureStatus: () => ({ on: true, settled: true, lastAnswer: true }) }));
vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ user: { id: "u1" }, isReady: true }) }));
const account = { user: { id: "u1" }, profile: {}, isLoading: false };
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => account }));
vi.mock("sonner", async () => (await import("@/test/helpers/sonnerMock")).sonnerMock());
vi.mock("@/lib/toastPolicy", () => ({ confirmConsequential: vi.fn() }));
vi.mock("@/lib/addressLookup", () => ({ lookUpAddress: async () => ({ status: "approximate", lat: 30.15, lng: -91.96, precision: "town" }) }));
vi.mock("@/components/AppPage", () => ({
  default: ({ title, onBack, children }: { title: string; onBack?: () => void; children: ReactNode }) => (
    <main><button type="button" onClick={onBack}>Go back</button><h1>{title}</h1>{children}</main>
  ),
}));
vi.mock("@/components/shops/ShopPickupAddressSection", () => ({ default: () => null }));
vi.mock("@/components/shops/ShopPermitSection", () => ({ default: () => null }));
vi.mock("@/components/shops/ShopItemsSection", () => ({ default: () => null }));
vi.mock("@/components/shops/ShopNotificationsRow", () => ({ ShopNotificationsRow: () => null }));

const api = vi.hoisted(() => ({
  fetchShop: vi.fn(),
  fetchMyShopId: vi.fn(async () => "s1" as string | null),
  saveMyShopAll: vi.fn(async () => "s1"),
  saveMyShop: vi.fn(async () => "s1"),
  setMyShopLinks: vi.fn(async () => undefined),
  setShopHours: vi.fn(async () => 0),
}));
vi.mock("@/lib/shops/api", async (orig) => ({
  ...(await orig<typeof import("@/lib/shops/api")>()),
  ...api,
  fetchShopCategories: async () => [{ slug: "bakery", label: "Bakery", group_slug: "food", group_label: "Food" }],
  shopPhotoUrl: (p: string) => `https://cdn/${p}`,
}));
const orders = vi.hoisted(() => ({ mode: "off", setCustomOrders: vi.fn(async (m: string) => m) }));
vi.mock("@/lib/shops/orders", async (orig) => ({
  ...(await orig<typeof import("@/lib/shops/orders")>()),
  fetchCustomOrders: async () => orders.mode,
  setCustomOrders: orders.setCustomOrders,
}));
const items = vi.hoisted(() => ({ fetchShopItems: vi.fn(async () => [] as { id: string; status: string }[]) }));
vi.mock("@/lib/shops/items", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/items")>()), fetchShopItems: items.fetchShopItems }));
const strikes = vi.hoisted(() => ({ fetchMyShopStrikes: vi.fn(async () => [] as unknown[]) }));
vi.mock("@/lib/shops/strikes", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/strikes")>()), fetchMyShopStrikes: strikes.fetchMyShopStrikes }));
vi.mock("@/lib/shops/faqs", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/faqs")>()), fetchShopFaqs: async () => [] }));

import ShopEditPage from "@/pages/shops/ShopEditPage";
import { leaveIsGuarded } from "@/lib/leaveGuardRegistry";

const page = (over: Partial<ShopPageData> = {}): ShopPageData => ({
  id: "s1", owner_id: "u1", name: "Bayou Bakes", about: "Kolaches.", category: "bakery", parishes_served: ["Lafayette"],
  area_label: "Broussard", storefront: false, pin_lat: 30.15, pin_lng: -91.96, offers_selling: true, offers_quotes: false,
  paused: false, badges: {} as ShopPageData["badges"], rating: null, review_count: 0, follower_count: 0, following: false,
  mine: true, sos_number: null, hidden: null, hidden_reason: null, hours: [], photos: [], created_at: "2026-10-15", ...over,
});
const strike = (n: number) => ({ id: `k${n}`, offender_side: "shop", reason: "shop_cancelled", given_at: "2026-11-01T12:00:00Z", expires_at: `2027-0${n}-04T12:00:00Z` });

/** Goes to the add-item screen in code, as "Add an item" does (no link, so the link guard never sees it). */
function GoAddItem() {
  const navigate = useNavigate();
  return <button type="button" onClick={() => navigate("/shops/mine#add-item")}>Go add</button>;
}

function renderEdit() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={["/shops", "/shops/mine"]} initialIndex={1}>
        <Routes>
          <Route path="/shops/mine" element={<><Link to="/messages">Messages link</Link><GoAddItem /><ShopEditPage /></>} />
          <Route path="/shops/:id" element={<p>Shop page</p>} />
          <Route path="/shops" element={<p>Shops home</p>} />
          <Route path="/messages" element={<p>Messages page</p>} />
          <Route path="/support" element={<p>Support page</p>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return qc;
}

beforeEach(() => {
  vi.clearAllMocks();
  api.fetchMyShopId.mockResolvedValue("s1");
  api.fetchShop.mockResolvedValue(page());
  orders.mode = "off";
  items.fetchShopItems.mockResolvedValue([]);
  strikes.fetchMyShopStrikes.mockResolvedValue([]);
});

const ready = () => screen.findByRole("button", { name: "Save shop details" }, { timeout: 8000 });

describe("SHO-044: the storefront box", () => {
  it("SHO-044 promises no map pin, and says what the shop page shows", async () => {
    renderEdit();
    await ready();
    const box = screen.getByRole("checkbox", { name: /I have a storefront people can walk into/ });
    expect(box.closest("div")?.textContent).toContain(enShopsBrowse["shb.edit.storefrontHint"]);
    expect(document.body.textContent).not.toMatch(/exact place|the pin shows/);
    expect(esShopsBrowse["shb.edit.storefront"]).toBe("Tengo un local donde la gente puede entrar");
  });
});

describe("SHO-045: what buyers can do", () => {
  it("SHO-045 the boxes fit services and rentals, and the refusal copy matches them", async () => {
    renderEdit();
    await ready();
    expect(screen.getByText("What buyers can do")).toBeTruthy();
    expect(screen.queryByText(/Selling things I make or have/)).toBeNull();
    expect(screen.getByRole("checkbox", { name: /Buy from your price list/ })).toBeTruthy();
    expect(screen.getByText(enShopsBrowse["shb.edit.sellingHint"]).textContent).toMatch(/a service or rental at a set price/);
    expect(screen.getByRole("checkbox", { name: /Ask you for something custom/ })).toBeTruthy();
    // SHO-100: the hint says how buyers pay (in full) instead of pointing at a payment choice the Shop tab no longer has.
    expect(screen.getByText(enShopsBrowse["shb.edit.quotesServicesHint"]).textContent).toContain("pay in full when they accept");
    const { SHOPS_ERROR_COPY } = await import("@/lib/shops/errors");
    expect(Object.values(SHOPS_ERROR_COPY).length).toBeGreaterThan(200);
    expect(Object.values(SHOPS_ERROR_COPY).filter((m) => m.includes("What your shop offers"))).toEqual([]);
    expect(SHOPS_ERROR_COPY.shop_not_selling).toBe("Turn on 'Buy from your price list' for your shop first (Edit my shop, What buyers can do).");
    expect(SHOPS_ERROR_COPY.offers_required).toBe("Choose at least one: a price list, custom requests, or both.");
  });

  it("SHO-045 unticking the price list on a shop with live items says they come off the page", async () => {
    items.fetchShopItems.mockResolvedValue([{ id: "i1", status: "live" }, { id: "i2", status: "live" }, { id: "i3", status: "draft" }]);
    renderEdit();
    await ready();
    expect(screen.queryByTestId("shop-selling-off-warning")).toBeNull();
    fireEvent.click(screen.getByRole("checkbox", { name: /Buy from your price list/ }));
    expect((await screen.findByTestId("shop-selling-off-warning")).textContent).toBe("Your 2 live items come off your shop page until you turn this back on.");
    fireEvent.click(screen.getByRole("checkbox", { name: /Buy from your price list/ }));
    expect(screen.queryByTestId("shop-selling-off-warning")).toBeNull();
  });
});

describe("SHO-041: Shops strikes and a hidden shop", () => {
  it("SHO-041 at 3 strikes the owner sees it at the top and Save, photos and questions are off", async () => {
    strikes.fetchMyShopStrikes.mockResolvedValue([strike(3), strike(4), strike(5)]);
    renderEdit();
    const save = await ready();
    expect((await screen.findByTestId("shop-my-strikes")).textContent).toMatch(/You can't order or sell in Shops until/);
    await waitFor(() => expect((save as HTMLButtonElement).disabled).toBe(true));
    expect(screen.getByTestId("shop-save-paused").textContent).toBe(enShopsBrowse["shb.edit.pausedSave"]);
    expect(screen.getByTestId("shop-photos-locked").textContent).toBe(enShopsBrowse["shb.edit.lockedPaused"]);
    expect((await screen.findByTestId("shop-faqs-locked")).textContent).toBe(enShopsBrowse["shb.edit.lockedPaused"]);
    expect((screen.getByRole("button", { name: "Save questions" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("SHO-041 a member out of Shops is told before filling in the Open a shop form", async () => {
    api.fetchMyShopId.mockResolvedValue(null);
    strikes.fetchMyShopStrikes.mockResolvedValue([strike(3), strike(4), strike(5)]);
    renderEdit();
    const open = await screen.findByRole("button", { name: "Open my shop" }, { timeout: 8000 });
    expect((await screen.findByTestId("shop-my-strikes")).textContent).toMatch(/You can't order or sell in Shops until/);
    await waitFor(() => expect((open as HTMLButtonElement).disabled).toBe(true));
    expect(screen.getByTestId("shop-save-paused").textContent).toBe(enShopsBrowse["shb.edit.pausedOpen"]);
  });

  it("SHO-041 a hidden shop says so with the reason and a Contact support link; photos, questions and closing are off", async () => {
    api.fetchShop.mockResolvedValue(page({ hidden: true, hidden_reason: "Selling alcohol." }));
    renderEdit();
    await ready();
    const notice = screen.getByTestId("shop-hidden-notice");
    expect(notice.textContent).toContain("Louisiana Helpr has hidden your shop.");
    expect(notice.textContent).toContain("Why: Selling alcohol.");
    expect(screen.getByRole("link", { name: "Contact support" }).getAttribute("href")).toBe("/support");
    expect(screen.getByTestId("shop-photos-locked").textContent).toBe(enShopsBrowse["shb.edit.lockedHidden"]);
    expect((await screen.findByTestId("shop-faqs-locked")).textContent).toBe(enShopsBrowse["shb.edit.lockedHidden"]);
    expect((screen.getByRole("button", { name: "Close my shop" }) as HTMLButtonElement).disabled).toBe(true);
    // Name, About, town and hours still save (the server lets them).
    fireEvent.change(screen.getByLabelText("About (optional)"), { target: { value: "Kolaches and pies." } });
    await waitFor(() => expect((screen.getByRole("button", { name: "Save shop details" }) as HTMLButtonElement).disabled).toBe(false));
  });

  it("SHO-041 a hidden shop's link boxes are off and say why, and Save never sends them", async () => {
    api.fetchShop.mockResolvedValue(page({ hidden: true, hidden_reason: "Selling alcohol." }));
    renderEdit();
    await ready();
    expect(screen.getByTestId("shop-social-locked").textContent).toBe(enShopsBrowse["shb.edit.lockedHidden"]);
    for (const k of ["instagram", "facebook", "tiktok"]) expect((document.getElementById(`shop-${k}`) as HTMLInputElement).disabled, k).toBe(true);
    expect(screen.getByTestId("shop-hidden-notice").textContent).toContain("Photos, links, questions and items stay locked");
  });

  it("SHO-041 a hidden shop's Save saves the shop once and leaves the links alone", async () => {
    // A link typed before the shop was hidden (the boxes are off now): the saved copy still has none.
    const qc = renderEdit();
    await ready();
    expect(screen.queryByTestId("shop-social-locked")).toBeNull();
    fireEvent.change(document.getElementById("shop-instagram") as HTMLInputElement, { target: { value: "@bayoubakes" } });
    fireEvent.change(screen.getByLabelText("About (optional)"), { target: { value: "Kolaches and pies." } });
    api.fetchShop.mockResolvedValue(page({ hidden: true, hidden_reason: "Selling alcohol." }));
    await act(async () => { await qc.invalidateQueries({ queryKey: ["shops", "page"] }); });
    await screen.findByTestId("shop-social-locked");
    fireEvent.click(screen.getByRole("button", { name: "Save shop details" }));
    expect(await screen.findByText("Shop page")).toBeTruthy();
    expect(api.saveMyShopAll).toHaveBeenCalledTimes(1);
    expect(api.setMyShopLinks).not.toHaveBeenCalled();
  });

  it("SHO-041 a showing shop with no strikes shows neither notice", async () => {
    renderEdit();
    await ready();
    expect(screen.queryByTestId("shop-hidden-notice")).toBeNull();
    expect(screen.queryByTestId("shop-my-strikes")).toBeNull();
    expect(screen.queryByTestId("shop-photos-locked")).toBeNull();
  });

  it("SHO-041 hiding always tells the owner (newest shops_admin_set_hidden), and the admin toast says so", () => {
    const defs = effectiveDefs(resolve(ROOT, "supabase/migrations"));
    const def = defs.get("shops_admin_set_hidden");
    expect(def?.file).toBe("20261221210830_sho334_sho336_sho454_hide_counts_request_report.sql");
    const body = blankSqlComments(def?.stmt ?? "").replace(/\s+/g, " ");
    expect(body).toContain("IF p_hidden AND NOT v_was_hidden THEN PERFORM public.declutter_notify(v_owner, 'warning', 'Your shop is hidden',");
    expect(body).toContain("ELSIF NOT p_hidden AND v_was_hidden THEN PERFORM public.declutter_notify(v_owner, 'info', 'Your shop is showing again',");
    const panel = readFileSync(resolve(ROOT, "src/lib/shops/hideShopWords.ts"), "utf8");
    expect(panel).toContain('"Shop hidden. The owner was told why."');
    expect(panel).not.toContain("Its owner sees your reason");
  }, 120_000);
});

describe("SHO-046: a filled form asks before any way out", () => {
  it("SHO-046 a filled Open a shop form asks on the back arrow; an untouched one leaves", async () => {
    api.fetchMyShopId.mockResolvedValue(null);
    renderEdit();
    await screen.findByRole("button", { name: "Open my shop" }, { timeout: 8000 });
    fireEvent.change(screen.getByLabelText("Town or neighborhood"), { target: { value: "Broussard" } });
    fireEvent.change(screen.getByLabelText("Town or neighborhood"), { target: { value: "" } });
    // The town's parish pick alone is not an edit.
    fireEvent.click(screen.getByRole("button", { name: "Go back" }));
    expect(await screen.findByText("Shops home")).toBeTruthy();
  });

  it("SHO-046 a new shop with a name typed asks first; Leave goes", async () => {
    api.fetchMyShopId.mockResolvedValue(null);
    renderEdit();
    await screen.findByRole("button", { name: "Open my shop" }, { timeout: 8000 });
    fireEvent.change(screen.getByLabelText("Shop or business name"), { target: { value: "Bayou Bakes" } });
    fireEvent.click(screen.getByRole("button", { name: "Go back" }));
    expect(await screen.findByText("Leave without saving?")).toBeTruthy();
    expect(screen.queryByText("Shops home")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Leave" }));
    expect(await screen.findByText("Shops home")).toBeTruthy();
  });

  it("SHO-046 a link on the page and the phone dock ask first; Leave goes where the member tapped", async () => {
    renderEdit();
    await ready();
    expect(leaveIsGuarded("/home")).toBe(false);
    fireEvent.change(screen.getByLabelText("About (optional)"), { target: { value: "Kolaches and pies." } });
    fireEvent.click(screen.getByRole("link", { name: "Messages link" }));
    expect(await screen.findByText("Leave without saving?")).toBeTruthy();
    expect(screen.queryByText("Messages page")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Keep editing" }));
    expect(screen.queryByText("Leave without saving?")).toBeNull(); // closes in the same tick as the tap (it was on screen just before)
    let guarded = false;
    act(() => { guarded = leaveIsGuarded("/messages"); });
    expect(guarded).toBe(true);
    expect(await screen.findByText("Leave without saving?")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Leave" }));
    expect(await screen.findByText("Messages page")).toBeTruthy();
  });

  it("SHO-046 the add-item screen keeps the question for the edits behind it: a link asks, Keep editing stays, Leave goes", async () => {
    renderEdit();
    await ready();
    fireEvent.change(screen.getByLabelText("About (optional)"), { target: { value: "Kolaches and pies." } });
    fireEvent.click(screen.getByRole("button", { name: "Go add" }));
    expect(await screen.findByRole("heading", { name: "Add an item" })).toBeTruthy();
    fireEvent.click(screen.getByRole("link", { name: "Messages link" }));
    expect(await screen.findByText("Leave without saving?")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Keep editing" }));
    expect(screen.queryByText("Leave without saving?")).toBeNull(); // closes in the same tick as the tap (it was on screen just before)
    expect(screen.getByRole("heading", { name: "Add an item" })).toBeTruthy();
    fireEvent.click(screen.getByRole("link", { name: "Messages link" }));
    fireEvent.click(await screen.findByRole("button", { name: "Leave" }));
    expect(await screen.findByText("Messages page")).toBeTruthy();
  });

  it("SHO-046 the add-item screen asks on a dock tap too", async () => {
    renderEdit();
    await ready();
    fireEvent.change(screen.getByLabelText("About (optional)"), { target: { value: "Kolaches and pies." } });
    fireEvent.click(screen.getByRole("button", { name: "Go add" }));
    await screen.findByRole("heading", { name: "Add an item" });
    const tap = () => { let guarded = false; act(() => { guarded = leaveIsGuarded("/messages"); }); return guarded; };
    expect(tap()).toBe(true);
    fireEvent.click(await screen.findByRole("button", { name: "Keep editing" }));
    expect(screen.queryByText("Leave without saving?")).toBeNull(); // closes in the same tick as the tap (it was on screen just before)
    expect(tap()).toBe(true);
    fireEvent.click(await screen.findByRole("button", { name: "Leave" }));
    expect(await screen.findByText("Messages page")).toBeTruthy();
  });

  it("SHO-046 the couldn't-load screen asks too when a reload fails over unsaved edits", async () => {
    const qc = renderEdit();
    await ready();
    fireEvent.change(screen.getByLabelText("About (optional)"), { target: { value: "Kolaches and pies." } });
    api.fetchShop.mockRejectedValue(new Error("offline"));
    await act(async () => { await qc.invalidateQueries({ queryKey: ["shops", "page"] }); });
    expect(await screen.findByText("We couldn't load your shop.")).toBeTruthy();
    fireEvent.click(screen.getByRole("link", { name: "Messages link" }));
    expect(await screen.findByText("Leave without saving?")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Leave" }));
    expect(await screen.findByText("Messages page")).toBeTruthy();
  });

  it("SHO-046 Back (swipe-back, Android back) asks instead of leaving", async () => {
    // Earlier tests' guards took their history copies back off asynchronously: let that settle, then start from a
    // plain entry, as a real page load does.
    await new Promise((r) => setTimeout(r, 50));
    window.history.pushState({}, "");
    renderEdit();
    await ready();
    fireEvent.change(screen.getByLabelText("About (optional)"), { target: { value: "Kolaches and pies." } });
    await waitFor(() => expect((window.history.state as Record<string, unknown> | null)?.lhLeaveGuard).toBe(true));
    act(() => { window.history.back(); });
    expect(await screen.findByText("Leave without saving?")).toBeTruthy();
    expect(screen.getByLabelText("About (optional)")).toBeTruthy();
  });
});

describe("SHO-048: one save call, and no save of nothing", () => {
  it("SHO-048 Save is off until something changes", async () => {
    renderEdit();
    const save = await ready();
    expect((save as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("About (optional)"), { target: { value: "Kolaches and pies." } });
    expect((screen.getByRole("button", { name: "Save shop details" }) as HTMLButtonElement).disabled).toBe(false);
    fireEvent.change(screen.getByLabelText("About (optional)"), { target: { value: "Kolaches." } });
    expect((screen.getByRole("button", { name: "Save shop details" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("SHO-048 the shop, its hours and the custom-orders switch go in ONE call", async () => {
    renderEdit();
    await ready();
    fireEvent.click(screen.getByRole("checkbox", { name: /Ask you for something custom/ }));
    // V-464 (Q3-26): with no storefront the days fold to one line; Change shows the day rows.
    fireEvent.click(screen.getByRole("button", { name: "Change days and hours" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Monday" }));
    fireEvent.click(screen.getByRole("button", { name: "Save shop details" }));
    expect(await screen.findByText("Shop page")).toBeTruthy();
    expect(api.saveMyShopAll).toHaveBeenCalledTimes(1);
    const [fields, hours, custom] = api.saveMyShopAll.mock.calls[0] as unknown as [Record<string, unknown>, unknown[], string | null];
    expect(fields).toMatchObject({ name: "Bayou Bakes", offersQuotes: true, areaLabel: "Broussard" });
    expect(hours).toEqual([{ weekday: 1, opens: "09:00", closes: "17:00" }]);
    expect(custom).toBe("full_hold");
    expect(api.saveMyShop).not.toHaveBeenCalled();
    expect(api.setShopHours).not.toHaveBeenCalled();
    expect(orders.setCustomOrders).not.toHaveBeenCalled();
  });

  it("SHO-048 saveMyShopAll is one RPC; an unchanged switch is left out; an undeployed server gets the old calls", async () => {
    const real = await vi.importActual<typeof import("@/lib/shops/api")>("@/lib/shops/api");
    const f = { name: "Bayou Bakes", about: "", category: "bakery", parishesServed: ["Lafayette"], areaLabel: "Broussard", storefront: false,
      pinLat: 30.15, pinLng: -91.96, offersSelling: true, offersQuotes: false, sosNumber: "" };
    sb.rpc.mockResolvedValueOnce({ data: "s1", error: null });
    await expect(real.saveMyShopAll(f, [{ weekday: 2, opens: "08:00", closes: "12:00" }], null)).resolves.toBe("s1");
    expect(sb.rpc).toHaveBeenCalledTimes(1);
    expect(sb.rpc.mock.calls[0][0]).toBe("shops_save_my_shop_all");
    expect(sb.rpc.mock.calls[0][1]).toMatchObject({ p_name: "Bayou Bakes", p_hours: [{ weekday: 2, opens: "08:00", closes: "12:00" }] });
    expect(sb.rpc.mock.calls[0][1]).not.toHaveProperty("p_custom_orders");
    sb.rpc.mockReset();
    sb.rpc
      .mockResolvedValueOnce({ data: null, error: { code: "PGRST202", message: "Could not find the function public.shops_save_my_shop_all", hint: null } })
      .mockResolvedValueOnce({ data: "s1", error: null })
      .mockResolvedValueOnce({ data: 1, error: null });
    await expect(real.saveMyShopAll(f, [{ weekday: 2, opens: "08:00", closes: "12:00" }], "off")).resolves.toBe("s1");
    expect(sb.rpc.mock.calls.map((c) => c[0])).toEqual(["shops_save_my_shop_all", "shops_save_my_shop", "shops_set_hours"]);
    // setCustomOrders is the orders module's (mocked in this file): the fallback still sets the switch.
    expect(orders.setCustomOrders).toHaveBeenCalledWith("off");
  });

  it("SHO-048 the migration runs the three existing RPCs in one function, closed to anon", () => {
    const defs = effectiveDefs(resolve(ROOT, "supabase/migrations"));
    const body = blankSqlComments(defs.get("shops_save_my_shop_all")?.stmt ?? "").replace(/\s+/g, " ");
    expect(body).toContain("v_id := public.shops_save_my_shop(");
    expect(body).toContain("PERFORM public.shops_set_hours(p_hours);");
    expect(body).toContain("IF p_custom_orders IS NOT NULL THEN PERFORM public.shops_set_custom_orders(p_custom_orders);");
    const mig = readFileSync(resolve(ROOT, "supabase/migrations/20261206204014_shops_save_my_shop_in_one.sql"), "utf8");
    expect(mig).toContain("jsonb, text) FROM PUBLIC, anon;");
  }, 120_000);
});
