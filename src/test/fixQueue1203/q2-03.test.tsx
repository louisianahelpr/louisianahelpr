/**
 * Fix queue 12-03, Q2-03: Shops Browse and the Shop tab's Share my shop (SHO-003, SHO-012, SHO-013, SHO-017, SHO-018,
 * SHO-043). Mounted on the real ShopsHomeView with the real SectionScreen (phone), the real browseShops on a fake rpc.
 *
 * @mutate src/components/shops/ShopsBrowseParts.tsx |           <HideSectionCreateFab />\n |
 * @mutate src/components/shops/ShopsBrowseParts.tsx |             <Link to="/shops/mine">{t("shb.openFreeShop")}</Link> |             <span>{t("shb.openFreeShop")}</span>
 * @mutate src/components/shops/ShopsHomeView.tsx |       <DeclutterMilesFrom ask={ask} useLocText={t("shb.mf.useLoc")} />\n |
 * @mutate src/components/shops/ShopsHomeView.tsx |       if (next.toString() !== params.toString()) setParams(next, { replace: true, preventScrollReset: true }); |       void next;
 * @mutate src/components/shops/ShopsBrowseParts.tsx |   if (groupLabel) {\n    return <BrowseEmptyState icon={Store} title={t("shb.noGroup", { group: groupLabel })} body={t("shb.noGroupBody")} action={showAll} />;\n  }\n |
 * @mutate src/components/shops/ShopsBrowseParts.tsx |     safeStorage.setItem(key, "1");\n |
 * @mutate src/components/shops/ShopsHomeView.tsx |       <SectionActionPill className="flex-1" onClick={share}> |       <SectionActionPill className="flex-1" onClick={() => void navigator.clipboard.writeText(shopId)}>
 * @mutate src/components/shops/ShopsHomeView.tsx |   const loading = (emptyHeld && shops.fetchStatus !== "paused") \|\| origin.status |   const loading = origin.status
 * @mutate src/components/shops/ShopsHomeView.tsx | phase === "offline-empty" \|\| emptyHeld ? | phase === "offline-empty" ?
 * @mutate src/components/shops/ShopsHomeView.tsx | searched={searched ? typed \|\| searched : ""} | searched={searched ? typed : ""}
 * @mutate src/components/shops/ShopsHomeView.tsx |   const noShop = myShop.isSuccess && !myShop.data; |   const noShop = !myShop.data;
 * @mutate src/lib/i18n/enShopsBrowse.ts | "Got it, hide how Shops works" | "Hide how Shops works"
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useNavigate } from "react-router-dom";
import { onlineManager, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

const state = vi.hoisted(() => ({
  rpc: [] as Array<Record<string, unknown>>,
  rows: [] as Array<{ id: string; name: string; category: string; area_label: string }>,
  total: 0,
  myShop: null as string | null,
  myShopRead: "ok" as "ok" | "hold" | "fail",
  origin: { status: "none", zipOnFile: false } as Record<string, unknown>,
  askDevice: vi.fn(),
}));
const toast = vi.hoisted(() => Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn(), message: vi.fn(), dismiss: vi.fn() }));

vi.mock("sonner", () => ({ toast }));
vi.mock("@/components/sections/useSectionPrefs", async (orig) => {
  const { SECTIONS } = await import("@/components/sections/sectionsConfig");
  return { ...(await orig<object>()), useSectionPrefs: () => ({ prefs: { order: SECTIONS.map((s) => s.key), hidden: [] }, visible: SECTIONS, setHidden: vi.fn(() => true), move: vi.fn(), putFirst: vi.fn() }) };
});
vi.mock("@/hooks/useIsWebDesktop", () => ({ useIsWebDesktop: () => false }));
vi.mock("@/components/NotificationPanel", () => ({ default: () => <button type="button" aria-label="Notifications" /> }));
vi.mock("@/components/notificationPanel/NotificationBell", () => ({ default: () => <button type="button" aria-label="Notifications" /> }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "u1" }, profile: { full_name: "Test Member" } }) }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => true, useFeatureStatus: () => ({ on: true, settled: true, lastAnswer: true }) }));
vi.mock("@/hooks/useAuthReady", async (orig) => ({ ...(await orig<object>()), useAuthReady: () => ({ user: { id: "u1" }, isReady: true }) }));
vi.mock("@/lib/needsYouStore", async (orig) => ({ ...(await orig<object>()), useNeedsYouCounts: () => ({ shops: 0 }) }));
vi.mock("@/components/declutter/useDeclutterOrigin", () => ({
  useDeclutterOrigin: () => ({ origin: state.origin, askDevice: state.askDevice, asked: false, asking: false, canAskAgain: false, deviceNote: null, zip: null }),
}));
vi.mock("@/lib/errorLogger", async (orig) => ({ ...(await orig<object>()), report: () => {} }));
vi.mock("@/components/shops/ShopBrowseCard", () => ({ ShopBrowseCard: ({ shop }: { shop: { name: string } }) => <p data-testid="shop-card">{shop.name}</p> }));
// The Shop tab's frame only (its orders and settings are guarded elsewhere): it draws the header row it is given.
vi.mock("@/components/shops/ShopDashboardView", () => ({ default: ({ header }: { header?: (id: string) => ReactNode }) => <div>{header?.("6f1c3a52-1d7e-4c1e-9d55-2f1f8f1b2a01")}</div> }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: async (name: string, args: Record<string, unknown>) => {
      if (name !== "shops_browse") return { data: null, error: { message: `unexpected ${name}` } };
      state.rpc.push(args);
      if (state.total > 0) {
        const from = Number(args.p_offset ?? 0);
        const n = Math.max(0, Math.min(Number(args.p_limit), state.total - from));
        return { data: Array.from({ length: n }, (_, i) => ({ id: `s${from + i}`, name: `Shop ${from + i}`, category: "bakery", area_label: "Broussard" })), error: null };
      }
      return { data: args.p_group || args.p_query ? [] : state.rows, error: null };
    },
  },
}));
vi.mock("@/lib/shops/api", async (orig) => ({
  ...(await orig<object>()),
  fetchMyShopId: () => (state.myShopRead === "hold" ? new Promise(() => {}) : state.myShopRead === "fail" ? Promise.reject(new Error("no")) : Promise.resolve(state.myShop)),
  fetchShopCategories: () => Promise.resolve([
    { slug: "bakery", group_slug: "food_to_order", group_label: "Food to order", label: "Bakery and cakes", position: 100 },
    { slug: "woodwork", group_slug: "crafts_gifts", group_label: "Crafts and gifts", label: "Woodwork", position: 200 },
  ]),
  fetchShopCardExtras: () => Promise.resolve(new Map()),
  fetchShop: () => Promise.resolve({ id: "6f1c3a52-1d7e-4c1e-9d55-2f1f8f1b2a01", name: "Sweet Spot", category: "bakery", area_label: "Broussard" }),
}));

import ShopsHomeView from "@/components/shops/ShopsHomeView";
import { enShopsBrowse } from "@/lib/i18n/enShopsBrowse";
import { howShopsWorksKey } from "@/components/shops/ShopsBrowseParts";

const BOARDS = { id: "a", name: "Bayou Boards", category: "woodwork", area_label: "Mid-City" };

function GoBack() {
  const navigate = useNavigate();
  return (
    <div>
      <p>Shop page</p>
      <button type="button" onClick={() => navigate(-1)}>Back</button>
    </div>
  );
}
function GoToShop() {
  const navigate = useNavigate();
  return <button type="button" data-testid="go-shop" onClick={() => navigate("/shops/x")}>open shop</button>;
}

function mount(at = "/shops") {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[at]}>
        <Routes>
          <Route path="/shops" element={<><ShopsHomeView /><GoToShop /></>} />
          <Route path="/shops/:id" element={<GoBack />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const field = () => screen.getByPlaceholderText("Search shops") as HTMLInputElement;
async function pickGroup(label: string) {
  fireEvent.click(screen.getByRole("button", { name: /^Filters/ }));
  fireEvent.click(await screen.findByText(label));
}

beforeEach(() => {
  localStorage.clear();
  state.rpc = [];
  state.rows = [];
  state.total = 0;
  state.myShop = null;
  state.myShopRead = "ok";
  state.origin = { status: "none", zipOnFile: false };
  state.askDevice.mockReset();
  toast.mockReset();
  toast.success.mockReset();
});
afterEach(() => { onlineManager.setOnline(true); cleanup(); });

describe("Q2-03 Shops Browse", () => {
  it("SHO-003: an empty Browse says what Shops is and its Open a free shop button goes to /shops/mine; the floating pill steps aside", async () => {
    mount();
    expect(await screen.findByText("No shops open yet")).toBeTruthy();
    expect(screen.getByText(/Louisiana makers and local businesses take orders here/)).toBeTruthy();
    expect(screen.queryByText("No shops near you yet.")).toBeNull();
    expect(screen.getByRole("link", { name: "Open a free shop" }).getAttribute("href")).toBe("/shops/mine");
    // The empty answer is on screen (findByText above), so the pill has already stepped aside: no wait needed.
    expect(screen.queryByTestId("section-create-fab")).toBeNull();
  });

  it("SHO-003: a member who already has a shop gets no Open a free shop over it", async () => {
    state.myShop = "s-mine";
    mount();
    expect(await screen.findByText("No shops open yet")).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Open a free shop" })).toBeNull();
  });

  it.each(["hold", "fail"] as const)("SHO-003: no Open a free shop when the member's own shop read is %s", async (read) => {
    state.myShopRead = read;
    const first = mount();
    expect(await screen.findByText("No shops open yet")).toBeTruthy();
    await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
    expect(screen.queryByRole("link", { name: "Open a free shop" })).toBeNull();
    first.unmount();
    state.rows = [BOARDS];
    mount();
    expect(await screen.findByTestId("how-shops-works")).toBeTruthy();
    expect(screen.queryByRole("link", { name: /Open a free shop/ })).toBeNull();
  });

  it("SHO-012: with a ZIP on file that could not be placed, no 'add your ZIP' line, and Use my location asks the device", async () => {
    state.origin = { status: "none", zipOnFile: true };
    state.rows = [{ id: "a", name: "Bayou Boards", category: "woodwork", area_label: "Mid-City" }];
    mount();
    await screen.findByText("Bayou Boards");
    expect(screen.queryByText(/Add your ZIP code in your profile/)).toBeNull();
    expect(screen.getByText("We couldn't place your ZIP code, so no miles yet")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Use my location" }));
    expect(state.askDevice).toHaveBeenCalledTimes(1);
  });

  it("SHO-012: with no position at all the line says shops, not items", async () => {
    mount();
    expect(await screen.findByText("Use your location to see how far shops are")).toBeTruthy();
    expect(screen.queryByText(/how far items are/)).toBeNull();
  });

  it("SHO-013: the search and category come back after opening a shop and going back", async () => {
    state.rows = [{ id: "a", name: "Bayou Boards", category: "woodwork", area_label: "Mid-City" }];
    mount();
    await screen.findByText("Bayou Boards");
    fireEvent.click(screen.getByRole("button", { name: "Search shops" }));
    fireEvent.change(field(), { target: { value: "King Cake" } });
    await pickGroup("Food to order");
    await waitFor(() => expect(state.rpc.some((a) => a.p_query === "king cake" && a.p_group === "food_to_order")).toBe(true));
    // Give the URL its short wait, then leave for a shop and come back.
    await act(async () => { await new Promise((r) => setTimeout(r, 450)); });
    fireEvent.click(screen.getByTestId("go-shop"));
    fireEvent.click(await screen.findByRole("button", { name: "Back" }));
    expect(field().value).toBe("King Cake");
    expect(screen.getByRole("button", { name: "Filters, Food to order" })).toBeTruthy();
  });

  it("SHO-013: the loaded Show more pages are still there after Back", async () => {
    state.total = 61;
    mount();
    await waitFor(() => expect(screen.getAllByTestId("shop-card")).toHaveLength(60));
    fireEvent.click(screen.getByRole("button", { name: "Show more shops" }));
    await waitFor(() => expect(screen.getAllByTestId("shop-card")).toHaveLength(61));
    fireEvent.click(screen.getByTestId("go-shop"));
    fireEvent.click(await screen.findByRole("button", { name: "Back" }));
    await waitFor(() => expect(screen.getAllByTestId("shop-card")).toHaveLength(61));
  });

  it("SHO-017: a category with nothing in it names the category, and Show all shops clears it", async () => {
    state.rows = [{ id: "a", name: "Bayou Boards", category: "woodwork", area_label: "Mid-City" }];
    mount();
    await screen.findByText("Bayou Boards");
    await pickGroup("Food to order");
    expect(await screen.findByText("No shops in Food to order yet.")).toBeTruthy();
    expect(screen.queryByText(/open a free shop/i)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Show all shops" }));
    expect(await screen.findByText("Bayou Boards")).toBeTruthy();
  });

  it("SHO-017: a search with nothing names the words and the category, and Show all shops clears both", async () => {
    state.rows = [{ id: "a", name: "Bayou Boards", category: "woodwork", area_label: "Mid-City" }];
    mount();
    await screen.findByText("Bayou Boards");
    await pickGroup("Food to order");
    fireEvent.click(screen.getByRole("button", { name: "Search shops" }));
    fireEvent.change(field(), { target: { value: "zzz" } });
    expect(await screen.findByText("No shops match “zzz” in Food to order")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Show all shops" }));
    expect(await screen.findByText("Bayou Boards")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Filters" })).toBeTruthy();
  });

  // The card's words must match the answer on screen, at once and on every paint until the shops are back.
  const WAYS = [
    { at: "/shops?group=food_to_order", card: "No shops in Food to order yet.", tap: "Show all shops" },
    { at: "/shops?q=Zzz", card: "No shops match “Zzz”", tap: "Show all shops" },
    { at: "/shops?q=Zzz", card: "No shops match “Zzz”", tap: "Close search" },
    { at: "/shops?q=Zzz&group=food_to_order", card: "No shops match “Zzz” in Food to order", tap: "Show all shops" },
  ];
  it.each(WAYS)("SHO-017: from $at, $tap never flashes 'No shops open yet' on the way back to the shops", async ({ at, card, tap }) => {
    state.rows = [BOARDS];
    mount(at);
    expect(await screen.findByText(card)).toBeTruthy();
    let flashed = false;
    const watch = new MutationObserver(() => { flashed ||= !!(screen.queryByText("No shops open yet") ?? screen.queryByText(enShopsBrowse["shb.offline"])); });
    watch.observe(document.body, { childList: true, subtree: true, characterData: true });
    fireEvent.click(screen.getByRole("button", { name: tap }));
    expect(screen.queryByText("No shops open yet")).toBeNull();
    expect(screen.queryByText(enShopsBrowse["shb.offline"])).toBeNull();
    expect(screen.queryByRole("link", { name: "Open a free shop" })).toBeNull();
    expect(await screen.findByText("Bayou Boards")).toBeTruthy();
    watch.disconnect();
    expect(flashed).toBe(false);
  });

  it("SHO-017: with the connection gone, Show all shops says offline, never 'No shops open yet' and never endless bones", async () => {
    state.rows = [BOARDS];
    mount("/shops?group=food_to_order");
    expect(await screen.findByText("No shops in Food to order yet.")).toBeTruthy();
    onlineManager.setOnline(false);
    fireEvent.click(screen.getByRole("button", { name: "Show all shops" }));
    expect(await screen.findByText(enShopsBrowse["shb.offline"])).toBeTruthy();
    expect(screen.queryByText("No shops open yet")).toBeNull();
  });

  it("SHO-018: How Shops works sits over the cards, links Open a free shop, and Got it hides it for this member for good", async () => {
    state.rows = [{ id: "a", name: "Bayou Boards", category: "woodwork", area_label: "Mid-City" }];
    const first = mount();
    const card = await screen.findByTestId("how-shops-works");
    expect(card.textContent).toContain("How Shops works");
    expect(card.textContent).toContain("Order ahead from Louisiana makers and local businesses.");
    expect(screen.getByRole("link", { name: "Have a business? Open a free shop" }).getAttribute("href")).toBe("/shops/mine");
    fireEvent.click(screen.getByRole("button", { name: /^Got it/ }));
    expect(screen.queryByTestId("how-shops-works")).toBeNull();
    expect(localStorage.getItem(howShopsWorksKey("u1"))).toBe("1");
    first.unmount();
    mount();
    await screen.findByText("Bayou Boards");
    expect(screen.queryByTestId("how-shops-works")).toBeNull();
  });
});

describe("Q2-03 Share my shop", () => {
  const realShare = Object.getOwnPropertyDescriptor(navigator, "share");
  const realClipboard = Object.getOwnPropertyDescriptor(navigator, "clipboard");
  afterEach(() => {
    if (realShare) Object.defineProperty(navigator, "share", realShare);
    else delete (navigator as { share?: unknown }).share;
    if (realClipboard) Object.defineProperty(navigator, "clipboard", realClipboard);
    else delete (navigator as { clipboard?: unknown }).clipboard;
  });

  it("SHO-043: without Web Share it copies the shop's link with its name and shows a visible Link copied", async () => {
    Object.defineProperty(navigator, "share", { value: undefined, configurable: true });
    const writeText = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    state.myShop = "6f1c3a52-1d7e-4c1e-9d55-2f1f8f1b2a01";
    mount("/shops?tab=shop");
    const button = await screen.findByRole("button", { name: /Share my shop/ });
    // The name comes from the shop's page read; wait for it so the copied text carries it.
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
    fireEvent.click(button);
    await waitFor(() => expect(toast).toHaveBeenCalled());
    // The bare toast() renders; toast.success is switched off by toastPolicy, which is the bug.
    expect(toast.mock.calls[0][0]).toBe("Link copied");
    expect(toast.success).not.toHaveBeenCalled();
    const copied = String((writeText.mock.calls[0] as unknown[])[0]);
    expect(copied).toContain("https://www.louisianahelpr.com/shops/6f1c3a52-1d7e-4c1e-9d55-2f1f8f1b2a01");
    expect(copied).toContain("Sweet Spot");
  });
});
