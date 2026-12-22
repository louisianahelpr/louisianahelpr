/**
 * Audit AA9 (2026-10-29): the owner had to fill a listing in by hand. Claude
 * drafted only a NEW listing by itself; a resumed draft ("Finish listing",
 * /declutter/sell?item=<id>) only showed a "Write my listing" button. Now a
 * resumed draft with photos and an empty title or details is drafted by
 * itself too, filling ONLY the empty fields (never what the seller typed).
 * Also A1-B1: the tax sentence's label ticks the box (one id, not two).
 * DEC-313: a draft opens on the one screen, so these read its rows, not steps.
 * The API is stubbed: this checks what the screen does with the answers.
 *
 * @mutate src/components/declutter/useSellFlowState.ts | autoFillEmpty: resumedEmpty | autoFillEmpty: false
 * @mutate src/components/declutter/SellAiDraft.tsx |     title: current.title.trim() ? current.title : d.title, |     title: d.title,
 * @mutate src/components/declutter/SellAiDraft.tsx |     description: current.description.trim() ? current.description : d.description, |     description: current.description,
 * @mutate src/components/declutter/SellAiDraft.tsx |     category: current.category === "other" ? d.category : current.category, |     category: d.category,
 * @mutate src/components/declutter/useSellFlowState.ts | photoCount > 0 && (!form.title.trim() \|\| !form.description.trim()) | photoCount > 0
 * @mutate src/components/declutter/SellAiDraft.tsx |     price: !current.price.trim() && typeof d.priceDollars | price: typeof d.priceDollars
 * @mutate src/components/declutter/SellFormParts.tsx | <h3 id="sell-tax-head" | <h3 id="sell-tax"
 */
import { describe, expect, it, vi, beforeEach } from "vitest";
// TICK-1: a seller who never confirmed the statements, so the box is asked (once: src/test/fixQueue1203/tick-1.test.tsx).
vi.mock("@/lib/declutter/sellerAttested", () => ({ sellerAttestedKey: (u?: string) => ["declutter", "seller-attested", u], fetchSellerAttested: async () => false }));
// FTU-1232: the sell screen records its steps; never sent from a unit test.
vi.mock("@/lib/analytics", async (orig) => ({ ...(await orig<object>()), track: () => {} }));
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const ID = "0f0e0d0c-0b0a-4908-8706-0504030201aa";
const DRAFT = {
  title: "Mid-century walnut dresser", description: "Six drawers, solid walnut, light scratches on top.",
  category: "furniture", deliverySize: "large", conditionStars: 4, flagged: false,
  priceDollars: 45, priceReason: "Solid walnut.",
};
const setup: { needs: null | { pickup: boolean; times: boolean; defaults: boolean } } = { needs: null };
const saved = { title: "Oak rocking chair", description: "", category: "other" };

// The porch places reads (D-NEW14; proved in porchPlacesUi.test.tsx): none saved.
// Owner 11-11 ~3:25 PM: declutter_my_setup_fee not deployed in these specs (PGRST202): the client's own fee reading.
vi.mock("@/hooks/useMapKitJs", () => ({ useMapKitJs: () => "missing-token" }));
vi.mock("@/lib/declutter/porchPlaces", async (orig) => ({ ...(await orig<object>()), fetchMyPorchPlaces: async () => [], fetchSellerPorchPlaces: async () => [], fetchOrderPorchPlace: async () => null }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => true, useFeatureStatus: () => ({ on: true, settled: true }) }));
vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ user: { id: "u1" }, isReady: true }) }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "u1" }, profile: {}, isLoading: false }) }));
vi.mock("@/hooks/useAgeGate", () => ({ useAgeGate: () => ({ underAge: false, explain: () => {}, gatedProps: () => ({}) }) }));
vi.mock("@/components/declutter/SellerPayoutPrompt", () => ({ SellerPayoutPrompt: () => null }));
vi.mock("@/hooks/useUserLocation", () => ({
  useUserLocation: () => ({ status: "idle" }),
  getCachedUserLocation: () => null,
  deriveFallbackLocation: async () => null,
}));
vi.mock("@/lib/addressLookup", () => ({ lookUpAddress: async () => ({ status: "exact", lat: 30.45, lng: -91.15 }) }));
vi.mock("@/components/AppPage", () => ({
  default: ({ title, children }: { title: string; children: React.ReactNode }) => (<main><h1>{title}</h1>{children}</main>),
}));
vi.mock("./DeclutterPriceHint", () => ({ default: () => null }));
// DEC-313: a seller whose pickup and times are saved. Mocked so the read never reaches Supabase.
vi.mock("./FirstSalePickup", async (orig) => ({
  ...(await orig<object>()),
  useFirstSale: () => ({ settled: true, failed: false, needs: setup.needs, reload: () => {}, timesProblem: null, save: async () => true }),
}));
vi.mock("@/lib/declutter/sellerDefaults", async (orig) => ({ ...(await orig<object>()), fetchSellerDefaults: async () => null, saveSellerDefaults: async () => true }));
vi.mock("@/lib/declutter/lastSetup", async (orig) => ({ ...(await orig<object>()), fetchLastSetup: async () => null }));
vi.mock("@/lib/declutter/sellerDelivery", () => ({ fetchMySellerDelivery: async () => ({ enabled: false }) }));
// Porch weekday chips (20261029161347) read the seller's picked days; none picked here.
vi.mock("@/lib/declutter/porchDays", () => ({ fetchMyPorchDays: async () => null, saveMyPorchDays: async () => [], PORCH_DAYS_NOT_DEPLOYED: "not_deployed" }));
vi.mock("@/lib/declutter/api", () => ({
  fetchItem: async () => ({
    id: ID, status: "draft", title: saved.title, description: saved.description, category: saved.category,
    condition_stars: 3, delivery_size: "small", price_cents: 4000, area_label: "Mid-City", area_lat: 30.45, area_lng: -91.15, porch_ok: true,
  }),
  fetchMyItemPrivate: async () => ({ floor_price_cents: 4000, pickup_address: "100 Main Street, Baton Rouge, LA 70802", pickup_lat: 30.45, pickup_lng: -91.15 }),
  fetchMyPickupWindows: async () => [],
  fetchPhotos: async () => [{ id: "p1", item_id: ID, storage_path: "u1/a.jpg", position: 0 }],
  fetchHasAgreedSales: async () => false,
  photoPublicUrl: (p: string) => `https://cdn/${p}`, photoCardUrl: (p: string) => `https://cdn/${p}`, CARD_PHOTO_PX: 480,
  createDraft: async () => ID,
  setDropPct: async (_id: string, pct: number) => pct,
  fetchItemDropState: async () => null,
  updateDraft: async () => "ok",
  setHandovers: async (_id: string, ways: string[]) => ways,
  fetchItemHandovers: async () => null,
  addPhotoSteadily: async () => "p",
  removePhoto: async () => undefined,
  requestAiDraft: vi.fn(async () => DRAFT),
  requestAiDraftFromPhotos: async () => DRAFT,
  requestAiCheck: async () => ({ checked: true, flagged: false }),
  requestAiCheckWithRetry: async () => ({ checked: true, flagged: false }),
  setPickupWindows: async () => 1,
  attestItem: async () => undefined,
  publishItem: async () => "live",
  // Keep it up until it sells (KeepUpRow, 20261029154323): off on this draft.
  fetchKeepUp: async () => false,
  setKeepUp: async (_id: string, on: boolean) => on,
}));

import DeclutterSellPage from "@/pages/declutter/DeclutterSellPage";
import * as api from "@/lib/declutter/api";
import { TAX_TICK_LABEL } from "./declutterUi";
import { featureSwitchBatchKey } from "@/lib/featureSwitchQuery";

function open() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  qc.setQueryData(featureSwitchBatchKey("u1"), { declutter: true });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[`/declutter/sell?item=${ID}`]}>
        <Routes><Route path="/declutter/sell" element={<DeclutterSellPage />} /></Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("a resumed draft", () => {
  beforeEach(() => {
    vi.mocked(api.requestAiDraft).mockClear();
    setup.needs = null;
    Object.assign(saved, { title: "Oak rocking chair", description: "", category: "other" });
  });

  /** The row's words, then its editor. */
  const row = (field: string) => document.querySelector(`[data-sell-row="${field}"]`)?.textContent ?? "";

  it("with photos and empty details: Claude drafts it by itself and fills ONLY the empty fields", async () => {
    open();
    // The auto-draft fires only after the draft, its private row and its photos have all loaded and the form has
    // re-rendered (four renders, then the effect), so wait on the trigger itself, with room for a loaded CI runner.
    await waitFor(() => expect(api.requestAiDraft).toHaveBeenCalledTimes(1), { timeout: 5_000 });
    // The empty details and the "Other" category are Claude's; the seller's own title and price stay.
    await waitFor(() => expect(row("description")).toContain(DRAFT.description));
    expect(row("title")).toContain("Oak rocking chair");
    expect(row("category")).toContain("Furniture");
    expect(row("price")).toContain("$40");
    expect(api.requestAiDraft).toHaveBeenCalledTimes(1);
    expect(document.body.textContent).not.toContain(DRAFT.title);
  });

  it("a category the seller picked stays theirs while Claude fills the empty details", async () => {
    saved.category = "kitchen";
    open();
    await waitFor(() => expect(api.requestAiDraft).toHaveBeenCalledTimes(1), { timeout: 5_000 });
    await waitFor(() => expect(row("description")).toContain(DRAFT.description));
    expect(row("category")).toContain("Kitchen");
  });

  it("already filled in: nothing runs by itself", async () => {
    Object.assign(saved, { description: "My grandmother's chair.", category: "furniture" });
    open();
    expect(await screen.findByRole("button", { name: "Save draft" })).toBeInTheDocument();
    await waitFor(() => expect(row("description")).toContain("My grandmother's chair."));
    await new Promise((r) => setTimeout(r, 30));
    expect(api.requestAiDraft).not.toHaveBeenCalled();
  });

  // S-F2 (owner 2026-10-30, saved-settings rule: setup is "not asked every time they post"): a draft never asks again how
  // buyers get it once the seller's pickup is saved; a seller with nothing saved is still asked.
  it("S-F2: pickup saved: the draft opens with no pickup question", async () => {
    Object.assign(saved, { description: "My grandmother's chair.", category: "furniture" });
    open();
    await screen.findByRole("button", { name: "Save draft" });
    await waitFor(() => expect(document.querySelector('[data-selling-settings="draft"]')).not.toBeNull());
    expect(document.querySelector("[data-first-sale]")).toBeNull();
    expect(screen.queryByRole("heading", { name: "How can buyers get it?" })).toBeNull();
  });

  it("S-F2: nothing saved yet: the draft asks for pickup on the same screen", async () => {
    Object.assign(saved, { description: "My grandmother's chair.", category: "furniture" });
    setup.needs = { pickup: true, times: true, defaults: true };
    open();
    await waitFor(() => expect(document.querySelector("[data-first-sale]")).not.toBeNull());
  });

  it("the tax sentence names the box and tapping it ticks the box (one id, not two)", async () => {
    Object.assign(saved, { description: "My grandmother's chair.", category: "furniture" });
    open();
    const box = await screen.findByRole("checkbox", { name: TAX_TICK_LABEL });
    expect(box).toHaveAttribute("aria-checked", "false");
    fireEvent.click(screen.getByText(TAX_TICK_LABEL));
    expect(box).toHaveAttribute("aria-checked", "true");
    expect(document.querySelectorAll("#sell-tax")).toHaveLength(1);
  });
});
