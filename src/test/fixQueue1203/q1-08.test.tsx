/**
 * Fix queue 12-03, packet Q1-08 (Shops: open a shop and edit the shop profile, /shops/mine). One test per finding,
 * each named by its id. SHO-038's server half on a real database (applied 3x, NEW_MIGRATION=skip RED):
 *   src/test/pglite/shopsGetShopTakesOrders.pglite.mjs (shops_get_shop says takes_orders)
 *   src/test/pglite/shopsCloseKeepsReviews.pglite.mjs (SHO-036 soft close; OWNER_FIX=skip RED: the owner as viewer;
 *   REASON_FIX=skip RED: a request the close withdrew reads as the buyer's own)
 * Here: the real sections and screens are mounted, with only the data calls stubbed.
 *
 * @mutate src/components/shops/ShopFaqsEditor.tsx |       setRows(sent);\n | \n
 * @mutate src/components/shops/ShopFaqsEditor.tsx |   useReportUnsaved(t("sed.faq.title"), loaded && !sameFaqs(cleanFaqs(rows), cleanFaqs(current.data ?? []))); |   useReportUnsaved(t("sed.faq.title"), loaded && JSON.stringify(rows) !== JSON.stringify(current.data ?? []));
 * @mutate src/components/shops/ShopFaqsEditor.tsx |       showSaved(n === 0 ? t("shb.faqs.removed") : t("shb.faqs.saved")); | void n;
 * @mutate src/components/shops/ShopPickupAddressSection.tsx |       const sent = { line1: line1.trim(), line2: line2.trim(), city: city.trim(), postal_code: zip.trim() }; |       const sent = { line1, line2, city, postal_code: zip.trim() };
 * @mutate src/components/shops/ShopPermitSection.tsx |   useReportUnsaved(tp("shb.unsaved.permit"), !!file \|\| expires !== ""); | void file;
 * @mutate src/components/shops/ShopEditView.tsx |     if (saved && area === saved.area_label.trim() && form.storefront === saved.storefront | if (false
 * @mutate src/components/shops/ShopEditView.tsx |     if (found.status === "unavailable") { |     if (false) {
 * @mutate src/components/shops/ShopSetupCard.tsx |   if (steps.every((s) => s.done)) return null; | void 0;
 * @mutate src/components/shops/ShopSetupCard.tsx | done: !!pickup.data }; | done: true };
 * @mutate src/components/shops/ShopView.tsx |   const canOrder = !s.mine && !s.paused && !ordersOff; |   const canOrder = !s.mine && !s.paused;
 * @mutate src/components/shops/ShopView.tsx |         {s.mine && <ShopSetupCard shopId={s.id} />}\n | \n
 * @mutate src/components/shops/ShopDashboardView.tsx |         {!paused && !hiddenShop && <ShopSetupCard shopId={myId.data} />}\n | \n
 * @mutate src/components/shops/ShopEditView.tsx |     document.getElementById(location.hash.slice(1))?.scrollIntoView({ block: "start" }); | void 0;
 * @mutate supabase/migrations/20261221210850_sho047_shop_owner_id_stays_private.sql |     'takes_orders', public.shop_takes_orders(v_s.id),\n |
 * @mutate supabase/migrations/20261209051000_shops_service_only_no_pickup_address.sql |   SELECT EXISTS (SELECT 1 FROM public.shop_pickup_addresses a WHERE a.shop_id = p_shop_id)\n |   SELECT true\n
 * @mutate supabase/migrations/20261228135430_shops_word_check_search_and_close.sql |   UPDATE public.shops SET closed_at = now(), paused = true, custom_orders = 'off', updated_at = now() WHERE id = v_shop.id; |   DELETE FROM public.shops WHERE id = v_shop.id;
 * @mutate supabase/migrations/20261207103734_shops_close_keeps_reviews.sql |        AND s.closed_at IS NULL\n       AND NOT (s.is_seed AND |        AND NOT (s.is_seed AND
 * @mutate supabase/migrations/20261207103734_shops_close_keeps_reviews.sql |     closed_at = NULL,\n | \n
 * @mutate supabase/migrations/20261207103734_shops_close_keeps_reviews.sql | WHERE owner_id = v_uid AND closed_at IS NULL); | WHERE owner_id = v_uid);
 * @mutate supabase/migrations/20261228135430_shops_word_check_search_and_close.sql |               WHERE o.shop_id = v_shop.id AND h.problem_at IS NOT NULL AND h.confirmed_at IS NULL | WHERE false
 * @mutate supabase/migrations/20261228135430_shops_word_check_search_and_close.sql | SET status = 'withdrawn', closed_reason = 'shop_closed', closed_at = now() | SET status = 'withdrawn', closed_at = now()
 * @mutate supabase/migrations/20261222070303_sho327_custom_request_photos.sql |                  'closed_reason', r.closed_reason, |                  'closed_at', r.closed_at,
 * @mutate supabase/migrations/20261228135430_shops_word_check_search_and_close.sql | SET status = 'withdrawn', live_at = NULL, updated_at = now() | SET status = 'withdrawn', updated_at = now()
 * @mutate src/components/shops/ShopCustomRequestsList.tsx | r.status === "withdrawn" && r.closed_reason === "shop_closed"; | false;
 * @mutate supabase/functions/declutter-ai-draft/index.ts |     .is("closed_at", null).maybeSingle(); |     .maybeSingle();
 * @mutate src/components/shops/ShopCloseCard.tsx |         description={t("shb.edit.closeBody")} |         description="Its page, photos and followers are removed. You can open a new shop later."
 * @mutate supabase/migrations/20261221210850_sho047_shop_owner_id_stays_private.sql | WHERE s.owner_id = (SELECT auth.uid()) AND s.closed_at IS NULL; | WHERE s.owner_id = (SELECT auth.uid());
 * @mutate supabase/migrations/20261228135430_shops_word_check_search_and_close.sql |      AND s.closed_at IS NULL\n     -- NEW (SHO-027 |      -- NEW (SHO-027
 * @mutate supabase/migrations/20261221210850_sho047_shop_owner_id_stays_private.sql |   IF v_s.closed_at IS NOT NULL THEN |   IF false THEN
 * @mutate src/pages/search/useShopHits.ts | m.browseShops({ lat, lng, query: q }) | m.searchShopsTable({ lat, lng, query: q })
 * @mutate supabase/functions/_shared/noticeEs.ts |   ["Custom order request closed", "Su pedido personalizado se cerró"],\n | \n
 * @mutate supabase/functions/_shared/noticeEs.ts |   ["{name} closed its shop, so your custom order request is closed. Nothing was charged.", | ["{name} closed its shop.",
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import type { ShopPage as ShopPageData } from "@/lib/shops/api";
import type { ShopItem } from "@/lib/shops/items";
import { effectiveDefs } from "../helpers/effectiveFunctionDefs";
import { blankSqlComments } from "../helpers/blankNonCode";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => true, useFeatureStatus: () => ({ on: true, settled: true, lastAnswer: true }) }));
vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ user: { id: "u1" }, isReady: true }) }));
const account = { user: { id: "u1" }, profile: {}, isLoading: false };
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => account }));
vi.mock("sonner", async () => (await import("@/test/helpers/sonnerMock")).sonnerMock());
vi.mock("@/lib/toastPolicy", () => ({ confirmConsequential: vi.fn() }));
vi.mock("@/components/AppPage", () => ({
  default: ({ title, children }: { title: string; children: ReactNode }) => <main><h1>{title}</h1>{children}</main>,
}));
vi.mock("@/components/shops/ShopItemsSection", () => ({ default: () => null }));

const geo = vi.hoisted(() => ({ geocodeAddress: vi.fn(async () => ({ latitude: 31, longitude: -92 })) }));
vi.mock("@/lib/geocode", () => geo);
const look = vi.hoisted(() => ({ lookUpAddress: vi.fn() }));
vi.mock("@/lib/addressLookup", () => look);

const api = vi.hoisted(() => ({
  fetchShop: vi.fn(), fetchMyShopId: vi.fn(async () => "s1" as string | null), saveMyShopAll: vi.fn(async () => "s1"), setShopHours: vi.fn(async () => undefined),
}));
vi.mock("@/lib/shops/api", async (orig) => ({
  ...(await orig<typeof import("@/lib/shops/api")>()),
  ...api,
  fetchShopCategories: async () => [{ slug: "bakery", label: "Bakery", group_slug: "food", group_label: "Food" }],
  shopPhotoUrl: (p: string) => `https://cdn/${p}`,
}));
vi.mock("@/lib/shops/orders", async (orig) => ({
  ...(await orig<typeof import("@/lib/shops/orders")>()),
  fetchCustomOrders: async () => "off",
  setCustomOrders: vi.fn(async (m: string) => m),
}));
const faqs = vi.hoisted(() => ({ fetchShopFaqs: vi.fn(), saveMyShopFaqs: vi.fn() }));
vi.mock("@/lib/shops/faqs", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/faqs")>()), ...faqs }));
const pick = vi.hoisted(() => ({
  fetchMyPickupAddress: vi.fn(), fetchMyPickupAddressProblem: vi.fn(async () => null), saveMyPickupAddress: vi.fn(async () => undefined),
}));
vi.mock("@/lib/shops/pickupAddress", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/pickupAddress")>()), ...pick }));
vi.mock("@/lib/shops/delivery", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/delivery")>()), savePickupPoint: vi.fn(async () => undefined) }));
vi.mock("@/lib/shops/permits", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/permits")>()), fetchMyPermits: vi.fn(async () => []) }));
// SHO-036 review: the custom-requests list reads canned rows when a case sets them; otherwise the real call.
const cr = vi.hoisted(() => ({ rows: null as unknown[] | null }));
vi.mock("@/lib/shops/customRequests", async (orig) => {
  const real = await orig<typeof import("@/lib/shops/customRequests")>();
  return { ...real, fetchMyCustomRequests: () => (cr.rows ? Promise.resolve(cr.rows) : real.fetchMyCustomRequests()) };
});
const items = vi.hoisted(() => ({ fetchShopItems: vi.fn(async () => [] as ShopItem[]) }));
vi.mock("@/lib/shops/items", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/items")>()), ...items }));

// The shop page's other cards are not what these findings are about.
vi.mock("@/components/shops/ShopItemsList", () => ({ default: ({ orderable }: { orderable: boolean }) => <p>Items list{orderable ? " (orderable)" : ""}</p> }));
vi.mock("@/components/shops/ShopFaqs", () => ({ default: () => null }));
vi.mock("@/components/shops/ShopPolicies", () => ({ default: () => null }));
vi.mock("@/components/shops/ShopReviews", () => ({ ShopReviewsCard: () => null }));
vi.mock("@/components/shops/ShopReport", () => ({ ShopReportShop: () => null, ShopReportRequest: () => null }));
vi.mock("@/components/shops/ShopTalk", () => ({ ShopMessageButton: () => null, ShopTalkFromLink: () => null, ShopTalksCard: () => null }));
vi.mock("@/components/shops/ShopOrderSheet", () => ({ default: () => <p>Order sheet</p> }));
vi.mock("@/components/shops/ShopReviewOrderBar", () => ({ default: () => <p>Review order bar</p> }));
vi.mock("@/components/shops/ShopDigitalBuy", () => ({ default: () => <p>Digital buy</p> }));
vi.mock("@/components/shops/ShopCustomRequestSheet", () => ({ default: () => null }));

import ShopCustomRequestsList from "@/components/shops/ShopCustomRequestsList";
import ShopFaqsEditor from "@/components/shops/ShopFaqsEditor";
import ShopPickupAddressSection from "@/components/shops/ShopPickupAddressSection";
import ShopPermitSection from "@/components/shops/ShopPermitSection";
import ShopSetupCard from "@/components/shops/ShopSetupCard";
import { UnsavedSectionsProvider } from "@/components/shops/unsavedSections";
import ShopEditPage from "@/pages/shops/ShopEditPage";
import ShopPage from "@/pages/shops/ShopPage";
import "@/components/shops/ShopView"; // ShopPage loads it on demand (SHO-156): warm, so the first case is not timing its import
import { enShopsBrowse } from "@/lib/i18n/enShopsBrowse";
import { esShopsBrowse } from "@/lib/i18n/esShopsBrowse";

const ROOT = resolve(__dirname, "../../..");

const page = (over: Partial<ShopPageData> = {}): ShopPageData => ({
  id: "s1", owner_id: "u1", name: "Bayou Bakes", about: "Kolaches.", category: "bakery", parishes_served: ["Lafayette"],
  area_label: "Broussard", storefront: false, pin_lat: 30.15, pin_lng: -91.96, offers_selling: true, offers_quotes: false,
  paused: false, badges: {} as ShopPageData["badges"], rating: null, review_count: 0, follower_count: 0, following: false,
  mine: true, sos_number: null, hidden: null, hidden_reason: null, hours: [], photos: [], created_at: "2026-10-15", ...over,
});

function Where() {
  const l = useLocation();
  return <p data-testid="where">{l.pathname + l.hash}</p>;
}

function mount(ui: ReactNode, path = "/") {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/shops/mine" element={<><ShopEditPage /><Where /></>} />
          <Route path="/shops/:id" element={<><ShopPage /><Where /></>} />
          <Route path="*" element={<>{ui}<Where /></>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

/** A section inside the unsaved-parts provider; `dirty` is what it last reported. */
function inProvider(ui: ReactNode) {
  const seen: string[][] = [];
  mount(<UnsavedSectionsProvider onChange={(d) => { seen.push(d); }}>{ui}</UnsavedSectionsProvider>);
  return { last: () => seen[seen.length - 1] ?? [] };
}

beforeEach(() => {
  vi.clearAllMocks();
  api.fetchShop.mockResolvedValue(page());
  api.fetchMyShopId.mockResolvedValue("s1");
  pick.fetchMyPickupAddress.mockResolvedValue(null);
  items.fetchShopItems.mockResolvedValue([]);
  look.lookUpAddress.mockResolvedValue({ status: "approximate", lat: 30.2, lng: -92.0, precision: "town" });
  Element.prototype.scrollIntoView = vi.fn();
});

describe("fix queue 12-03 Q1-08", () => {
  it("SHO-039 questions saved with a new row and a trailing space no longer read as unsaved, and the save says so", async () => {
    // The server's own shape: jsonb sends each row's keys as {answer, question}.
    faqs.fetchShopFaqs.mockResolvedValueOnce([{ answer: "A", question: "Q?" }]);
    faqs.saveMyShopFaqs.mockResolvedValueOnce(2);
    const s = inProvider(<ShopFaqsEditor shopId="s1" />);
    fireEvent.click(await screen.findByRole("button", { name: /Add a question/ }));
    fireEvent.change(screen.getByLabelText("Question 2"), { target: { value: "Do you deliver? " } });
    fireEvent.change(screen.getAllByLabelText("Answer")[1], { target: { value: "Pickup only." } });
    await waitFor(() => expect(s.last()).toEqual(["Questions buyers ask"]));
    faqs.fetchShopFaqs.mockResolvedValue([{ answer: "A", question: "Q?" }, { answer: "Pickup only.", question: "Do you deliver?" }]);
    fireEvent.click(screen.getByRole("button", { name: "Save questions" }));
    expect((await screen.findByTestId("shop-faqs-saved")).textContent).toBe("Questions saved.");
    expect(faqs.saveMyShopFaqs).toHaveBeenCalledWith([{ question: "Q?", answer: "A" }, { question: "Do you deliver?", answer: "Pickup only." }]);
    await waitFor(() => expect(faqs.fetchShopFaqs.mock.calls.length).toBeGreaterThan(1));
    await waitFor(() => expect(s.last()).toEqual([]));
    expect((screen.getByLabelText("Question 2") as HTMLInputElement).value).toBe("Do you deliver?");
  });

  it("SHO-039 a pickup address with trailing spaces is sent trimmed, reads as saved after, and the save says so", async () => {
    const s = inProvider(<ShopPickupAddressSection />);
    fireEvent.change(await screen.findByLabelText("Street address"), { target: { value: "12 Home St " } });
    fireEvent.change(screen.getByLabelText("City"), { target: { value: "Broussard " } });
    fireEvent.change(screen.getByLabelText("ZIP code"), { target: { value: "70518" } });
    await waitFor(() => expect(s.last()).toEqual(["Pickup address"]));
    pick.fetchMyPickupAddress.mockResolvedValue({ line1: "12 Home St", line2: null, city: "Broussard", state: "LA", postal_code: "70518" });
    fireEvent.click(screen.getByRole("button", { name: "Add pickup address" }));
    expect((await screen.findByTestId("shop-pickup-saved")).textContent).toBe("Pickup address saved.");
    expect(pick.saveMyPickupAddress).toHaveBeenCalledWith({ line1: "12 Home St", line2: "", city: "Broussard", postal_code: "70518" });
    await waitFor(() => expect(s.last()).toEqual([]));
  });

  it("SHO-039 a permit picked but not sent is named as unsaved, like the other parts", async () => {
    const s = inProvider(<ShopPermitSection userId="u1" />);
    fireEvent.change(await screen.findByLabelText("Expires on"), { target: { value: "2027-06-30" } });
    await waitFor(() => expect(s.last()).toEqual(["Permit"]));
  });

  it("SHO-040 a save that doesn't move the pin keeps the saved one and asks no map", async () => {
    mount(null, "/shops/mine");
    await screen.findByRole("button", { name: "Save shop details" }, { timeout: 8000 });
    fireEvent.change(screen.getByLabelText("About (optional)"), { target: { value: "Kolaches and boudin balls." } });
    fireEvent.click(screen.getByRole("button", { name: "Save shop details" }));
    await waitFor(() => expect(api.saveMyShopAll).toHaveBeenCalled());
    expect((api.saveMyShopAll.mock.calls[0] as unknown[])[0]).toMatchObject({ pinLat: 30.15, pinLng: -91.96, areaLabel: "Broussard" });
    expect(look.lookUpAddress).not.toHaveBeenCalled();
    expect(geo.geocodeAddress).not.toHaveBeenCalled();
  });

  it("SHO-040 a lookup that can't answer says so for the whole form and never blames the town", async () => {
    look.lookUpAddress.mockResolvedValue({ status: "unavailable" });
    mount(null, "/shops/mine");
    await screen.findByRole("button", { name: "Save shop details" }, { timeout: 8000 });
    const town = screen.getByLabelText("Town or neighborhood");
    fireEvent.change(town, { target: { value: "Youngsville" } });
    fireEvent.click(screen.getByRole("button", { name: "Save shop details" }));
    const alert = await screen.findByText(enShopsBrowse["shb.edit.areaLookupUnavailable"]);
    expect(alert.getAttribute("role")).toBe("alert");
    expect(look.lookUpAddress).toHaveBeenCalledWith("Youngsville, LA");
    expect(town.getAttribute("aria-invalid")).not.toBe("true");
    expect(api.saveMyShopAll).not.toHaveBeenCalled();
    expect(geo.geocodeAddress).not.toHaveBeenCalled();
  });

  it("SHO-040 a town that really isn't found is named under the town field; a found one saves its point", async () => {
    look.lookUpAddress.mockResolvedValueOnce({ status: "not_found" });
    mount(null, "/shops/mine");
    await screen.findByRole("button", { name: "Save shop details" }, { timeout: 8000 });
    const town = screen.getByLabelText("Town or neighborhood");
    fireEvent.change(town, { target: { value: "Nowhereville" } });
    fireEvent.click(screen.getByRole("button", { name: "Save shop details" }));
    expect(await screen.findByText(`We couldn't find "Nowhereville" in Louisiana. Try the town name, like Broussard or Lafayette.`)).toBeTruthy();
    await waitFor(() => expect(town.getAttribute("aria-invalid")).toBe("true"));
    fireEvent.change(town, { target: { value: "Youngsville" } });
    fireEvent.click(screen.getByRole("button", { name: "Save shop details" }));
    await waitFor(() => expect(api.saveMyShopAll).toHaveBeenCalled());
    expect((api.saveMyShopAll.mock.calls[0] as unknown[])[0]).toMatchObject({ pinLat: 30.2, pinLng: -92.0, areaLabel: "Youngsville" });
  });

  it("SHO-038 the owner's setup card asks for the pickup address first, links to it, and goes once every step is done", async () => {
    const view = mount(<ShopSetupCard shopId="s1" />);
    const card = await screen.findByTestId("shop-setup-card");
    const rows = card.querySelectorAll("li");
    expect(rows[0].getAttribute("data-testid")).toBe("shop-setup-pickup");
    expect(rows[0].getAttribute("data-done")).toBe("false");
    expect(rows[0].textContent).toContain("Buyers can't order until you do.");
    expect(card.querySelectorAll('[data-done="false"]').length).toBe(3);
    fireEvent.click(screen.getByRole("button", { name: /Add your pickup address/ }));
    expect(screen.getByTestId("where").textContent).toBe("/shops/mine#pickup");
    view.unmount();

    pick.fetchMyPickupAddress.mockResolvedValue({ line1: "12 Home St", line2: null, city: "Broussard", state: "LA", postal_code: "70518" });
    api.fetchShop.mockResolvedValue(page({ photos: [
      { id: "p1", kind: "logo", storage_path: "u1/shops/logo.jpg", position: 0 },
      { id: "p2", kind: "cover", storage_path: "u1/shops/cover.jpg", position: 0 },
    ] }));
    items.fetchShopItems.mockResolvedValue([{ id: "i1", status: "live", title: "Kolache" } as unknown as ShopItem]);
    // Every read the card waits on has answered (so a null card is the "all done" answer, not "still loading").
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={qc}><MemoryRouter><ShopSetupCard shopId="s1" /></MemoryRouter></QueryClientProvider>);
    await waitFor(() => {
      for (const k of [["shops", "page", "s1"], ["shops", "my-pickup-address"], ["shops", "items", "s1"]]) {
        expect(qc.getQueryState(k)?.status, k.join("/")).toBe("success");
      }
    });
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
    expect(screen.queryByTestId("shop-setup-card")).toBeNull();
  });

  it("SHO-038 the shop page shows the owner the card, and a buyer sees 'not taking orders yet' instead of the order sheet", async () => {
    const owner = mount(null, "/shops/s1");
    expect(await screen.findByTestId("shop-setup-card")).toBeTruthy();
    owner.unmount();

    api.fetchShop.mockResolvedValue(page({ mine: false, takes_orders: false }));
    const buyer = mount(null, "/shops/s1");
    expect(await screen.findByText("This shop isn't taking orders yet.")).toBeTruthy();
    expect(screen.queryByText("Order sheet")).toBeNull();
    expect(screen.queryByText("Review order bar")).toBeNull();
    expect(screen.queryByText("Digital buy")).toBeNull();
    expect(screen.getByText("Items list").textContent).toBe("Items list");
    expect(screen.queryByTestId("shop-setup-card")).toBeNull();
    buyer.unmount();

    api.fetchShop.mockResolvedValue(page({ mine: false, takes_orders: true }));
    mount(null, "/shops/s1");
    expect(await screen.findByText("Order sheet")).toBeTruthy();
    expect(screen.queryByText("This shop isn't taking orders yet.")).toBeNull();
  });

  it("SHO-038 the setup card's links open their part of Edit my shop", async () => {
    mount(null, "/shops/mine#pickup");
    await screen.findByTestId("shop-pickup-address");
    const target = document.getElementById("pickup");
    expect(target?.contains(screen.getByTestId("shop-pickup-address"))).toBe(true);
    await waitFor(() => expect(Element.prototype.scrollIntoView).toHaveBeenCalled());
    expect((Element.prototype.scrollIntoView as ReturnType<typeof vi.fn>).mock.instances[0]).toBe(target);
    expect(document.getElementById("photos")).not.toBeNull();
    expect(document.getElementById("questions")?.contains(screen.getByTestId("shop-faqs-editor"))).toBe(true);
  });

  it("SHO-038 the newest shops_get_shop returns takes_orders by the pickup-address rule, and the Shop tab mounts the card", () => {
    const defs = effectiveDefs(resolve(ROOT, "supabase/migrations"));
    const def = blankSqlComments(defs.get("shops_get_shop")?.stmt ?? "").replace(/\s+/g, " ");
    // 20261204072422: the pickup-address rule moved into the service-only helper (no public read touches the table).
    expect(def).toContain("'takes_orders', public.shop_takes_orders(v_s.id)");
    const helper = blankSqlComments(defs.get("shop_takes_orders")?.stmt ?? "").replace(/\s+/g, " ");
    expect(helper).toContain("SELECT EXISTS (SELECT 1 FROM public.shop_pickup_addresses a WHERE a.shop_id = p_shop_id)");
    const dash = readFileSync(resolve(ROOT, "src/components/shops/ShopDashboardView.tsx"), "utf8");
    expect(dash).toMatch(/\{!paused && !hiddenShop && <ShopSetupCard shopId=\{myId\.data\} \/>\}/);
  }, 120_000);

  it("SHO-036 the close confirm says the reviews and messages are kept and come back", async () => {
    mount(null, "/shops/mine");
    fireEvent.click(await screen.findByRole("button", { name: "Close my shop" }, { timeout: 8000 }));
    expect(await screen.findByText(enShopsBrowse["shb.edit.closeBody"])).toBeTruthy();
    expect(enShopsBrowse["shb.edit.closeBody"]).toContain("Your reviews and messages are kept, and come back if you open again.");
    expect(screen.queryByText(/You can open a new shop later/)).toBeNull();
  });

  it("SHO-036 closing is a soft close: the row, its reviews and chats stay, no one else sees it, and opening again reopens it", () => {
    const defs = effectiveDefs(resolve(ROOT, "supabase/migrations"));
    const flat = (fn: string) => blankSqlComments(defs.get(fn)?.stmt ?? "").replace(/\s+/g, " ");
    const close = flat("shops_close_my_shop");
    expect(close.length).toBeGreaterThan(1500);
    expect(close).not.toMatch(/DELETE FROM public\.shops\b/);
    expect(close).toContain("UPDATE public.shops SET closed_at = now(), paused = true");
    expect(close).toContain("SET status = 'withdrawn', closed_reason = 'shop_closed', closed_at = now(), updated_at = now() WHERE shop_id = v_shop.id AND status IN ('requested', 'quoted')");
    expect(close).toContain("'Custom order request closed'");
    expect(close).toContain("RAISE EXCEPTION 'shop_has_open_orders'");
    expect(close).toContain("WHERE o.shop_id = v_shop.id AND h.problem_at IS NOT NULL AND h.confirmed_at IS NULL");
    expect(close).toContain("p.status IN ('pending', 'failed')");
    for (const fn of ["shop_state_ok", "shop_state_ok_for", "shop_visible_to"]) expect(flat(fn), fn).toContain("s.closed_at IS NULL");
    expect(flat("shops_my_shop_id")).toContain("WHERE owner_id = v_uid AND closed_at IS NULL");
    expect(flat("shops_save_my_shop")).toContain("paused = CASE WHEN s.closed_at IS NOT NULL THEN false ELSE s.paused END, closed_at = NULL");
    expect(flat("shops_own_shop_id")).toContain("WHERE s.owner_id = (SELECT auth.uid()) AND s.closed_at IS NULL");
  }, 120_000);

  it("SHO-036 a request the shop's close withdrew says the shop closed, on both sides, never 'you withdrew it'", async () => {
    const defs = effectiveDefs(resolve(ROOT, "supabase/migrations"));
    const flat = (fn: string) => blankSqlComments(defs.get(fn)?.stmt ?? "").replace(/\s+/g, " ");
    expect(flat("shops_close_my_shop")).toContain("UPDATE public.shop_items SET status = 'withdrawn', live_at = NULL, updated_at = now()");
    const mine = flat("shops_my_custom_requests");
    expect(mine.length).toBeGreaterThan(800);
    expect(mine).toContain("'closed_reason', r.closed_reason");
    const edge = readFileSync(resolve(ROOT, "supabase/functions/declutter-ai-draft/index.ts"), "utf8");
    expect(edge).toMatch(/\.from\("shops"\)\.select\("id"\)\.eq\("owner_id", userId\)\s*(?:\/\/[^\n]*\n\s*)?\.is\("closed_at", null\)\.maybeSingle\(\)/);
    const row = (id: string, role: "buyer" | "shop", closed_reason: string | null) => ({
      id, shop_id: "s1", shop_name: "Bayou Bakes", role, description: `Ask ${id}`, wanted_date: null, payment_plan: "full_hold",
      status: "withdrawn", quote_cents: null, quote_note: null, quoted_at: null, expires_at: null, created_at: "2026-12-01T12:00:00Z", closed_reason,
    });
    cr.rows = [row("b1", "buyer", "shop_closed"), row("b2", "buyer", null), row("s1", "shop", "shop_closed"), row("s2", "shop", null)];
    try {
      const buyer = mount(<ShopCustomRequestsList side="buyer" />);
      const bCards = await screen.findAllByTestId("shop-custom-request", {}, { timeout: 8000 });
      expect(bCards).toHaveLength(2);
      expect(bCards[0].textContent).toContain(enShopsBrowse["shb.custom.shopClosedBuyer"]);
      expect(bCards[0].textContent).not.toContain("You withdrew it");
      expect(bCards[1].textContent).toContain("You withdrew it");
      buyer.unmount();
      mount(<ShopCustomRequestsList side="shop" />);
      const sCards = await screen.findAllByTestId("shop-custom-request", {}, { timeout: 8000 });
      expect(sCards).toHaveLength(2);
      expect(sCards[0].textContent).toContain(enShopsBrowse["shb.custom.shopClosedShop"]);
      expect(sCards[0].textContent).not.toContain("The buyer withdrew it");
      expect(sCards[1].textContent).toContain("The buyer withdrew it");
    } finally {
      cr.rows = null;
    }
    expect(enShopsBrowse["shb.custom.shopClosedBuyer"]).toBe("The shop closed");
    expect(enShopsBrowse["shb.custom.shopClosedShop"]).toBe("Closed when you closed your shop");
    for (const k of ["shb.custom.shopClosedBuyer", "shb.custom.shopClosedShop"] as const) {
      expect((esShopsBrowse as Record<string, string>)[k], k).toBeTruthy();
      expect((esShopsBrowse as Record<string, string>)[k]).not.toBe(enShopsBrowse[k]);
    }
  }, 120_000);

  it("SHO-036 the owner no longer finds their own closed shop: browse, the shop page and search leave it out", () => {
    const defs = effectiveDefs(resolve(ROOT, "supabase/migrations"));
    const flat = (fn: string) => blankSqlComments(defs.get(fn)?.stmt ?? "").replace(/\s+/g, " ");
    const browse = flat("shops_browse");
    expect(browse.length).toBeGreaterThan(1500);
    expect(browse).toContain("WHERE public.shop_visible_to(s.id, v_uid) AND s.closed_at IS NULL");
    const get = flat("shops_get_shop");
    expect(get.length).toBeGreaterThan(1500);
    expect(get).toContain("SELECT * INTO v_s FROM public.shops WHERE id = p_shop_id; IF v_s.closed_at IS NOT NULL THEN RAISE EXCEPTION 'shop_not_found' USING ERRCODE = 'PT404'; END IF;");
    // SHO-015 (Q2-09): /search no longer reads the shops table; it asks shops_browse (above, closed shops left out).
    const search = readFileSync(resolve(ROOT, "src/pages/search/SearchPage.tsx"), "utf8");
    expect(search).not.toMatch(/\.from\("shops"\)/);
    expect(readFileSync(resolve(ROOT, "src/pages/search/useShopHits.ts"), "utf8")).toContain("m.browseShops({ lat, lng, query: q })");
  }, 120_000);

  it("SHO-036 the buyer's closed-request notice and its title read in Spanish", async () => {
    const { noticeInSpanish } = await import("@/lib/i18n/noticeEs");
    expect(noticeInSpanish("Custom order request closed")).toBe("Su pedido personalizado se cerró");
    expect(noticeInSpanish("Bayou Bakes closed its shop, so your custom order request is closed. Nothing was charged."))
      .toBe("Bayou Bakes cerró su tienda, así que su pedido personalizado se cerró. No se cobró nada.");
    // The words the close really writes (its format string, with the shop name filled in).
    const close = blankSqlComments(effectiveDefs(resolve(ROOT, "supabase/migrations")).get("shops_close_my_shop")?.stmt ?? "");
    const fmt = close.match(/'(%s closed its shop[^']*)'/)?.[1] ?? "";
    expect(fmt).toContain("Nothing was charged.");
    expect(noticeInSpanish(fmt.replace("%s", "Bayou Bakes"))).toBe("Bayou Bakes cerró su tienda, así que su pedido personalizado se cerró. No se cobró nada.");
  }, 120_000);

  it("SHO-036 the new refusal has plain words in English and Spanish", async () => {
    const { SHOPS_ERROR_COPY } = await import("@/lib/shops/errors");
    const { SHOPS_RPC_ERROR_COPY } = await import("@/lib/shops/rpcErrorCopy");
    const { enShopWords } = await import("@/lib/i18n/enShopWords");
    const { esShopWords } = await import("@/lib/i18n/esShopWords");
    expect(SHOPS_ERROR_COPY.shop_has_unsettled_orders).toMatch(/^A buyer's problem report or a payout is still open\./);
    expect(Object.keys(SHOPS_RPC_ERROR_COPY.shops_close_my_shop)).toEqual(expect.arrayContaining(["shop_has_open_orders", "shop_has_unsettled_orders"]));
    for (const code of ["shop_has_open_orders", "shop_has_unsettled_orders"]) {
      expect((enShopWords as Record<string, string>)[`she.${code}`], code).toBe(SHOPS_ERROR_COPY[code]);
      expect((esShopWords as Record<string, string>)[`she.${code}`], code).toBeTruthy();
    }
  });

  it("SHO-036 SHO-038 SHO-039 SHO-040 every new string has Spanish", () => {
    const keys = Object.keys(enShopsBrowse).filter((k) => /^shb\.(setup\.|faqs\.|pickup\.saved$|unsaved\.|edit\.)/.test(k));
    expect(keys.length).toBeGreaterThan(14);
    for (const k of keys) expect((esShopsBrowse as Record<string, string>)[k], k).toBeTruthy();
  });
});
