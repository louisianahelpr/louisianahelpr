/**
 * S-F2 (whole-app audit 1123, Declutter seller): finishing a saved draft (/declutter/sell?item=, "Finish listing", every
 * Relist and every Sell a bunch draft) asked "How can buyers get it?" (the ways, the pickup address and the pickup
 * times) again every time. Owner 2026-10-30 (saved-settings rule): setup is one-time, "not asked every time they post".
 * A seller with their address and times saved gets one line, "How buyers get it", whose Edit opens the fields; a seller
 * with nothing saved, or a draft with no address of its own, is asked.
 * FTU-0855: a saved draft opens on the SAME one screen as a new listing, filled in, with Save and finish later. It used
 * to open a second form of up to five steps with other words. Mounts the real screen over a stubbed flow state.
 *
 * @mutate src/components/declutter/SellOneScreen.tsx |   const draftAsksPickup = !!itemId && !( |   const draftAsksPickup = !!itemId && !!( 
 * @mutate src/components/declutter/SellOneScreen.tsx | !!form.pickupAddress.trim() && !!form.areaLabel.trim() | !!form.areaLabel.trim()
 * @mutate src/components/declutter/SellDraftSettings.tsx | onEdit={() => setOpened(true)} | onEdit={() => {}}
 * @mutate src/components/declutter/DeclutterSellView.tsx | itemId={params.get("item")} | itemId={null}
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
// FTU-1232: the sell screen records its steps; never sent from a unit test.
vi.mock("@/lib/analytics", async (orig) => ({ ...(await orig<object>()), track: () => {} }));
import { act, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const state = vi.hoisted(() => ({
  needs: { pickup: false, times: false, defaults: false } as { pickup: boolean; times: boolean; defaults: boolean } | null,
  address: "12 Oak St, Lafayette, LA",
  saveDetails: null as null | ReturnType<typeof vi.fn>,
  saveForLater: null as null | ReturnType<typeof vi.fn>,
}));

vi.mock("@/components/declutter/useSellFlowState", () => ({
  useSellFlowState: () => ({
    user: { id: "seller-1" }, underAge: false,
    item: { data: { status: "draft" }, isLoading: false, isSuccess: true }, priv: { data: {}, isLoading: false, isSuccess: true }, photos: { data: [] },
    form: { title: "SEED lamp", description: "", category: "home", conditionStars: 4, deliverySize: "small", price: "20", floor: "", drops: false, dropPct: 5, free: false, areaLabel: "Lafayette", pickupAddress: state.address },
    set: vi.fn(), saving: false, uploading: false, held: [], setHeld: vi.fn(), aiAsk: null, ai: { state: { status: "idle" }, run: vi.fn(), memory: { current: null } },
    keepUp: { on: true, set: vi.fn(), busy: false }, savedWays: ["porch"], windows: [{ weekday: 6, starts: "09:00", ends: "12:00" }],
    photoCount: 1, photoTotal: 1, priceCents: 2000, floorCents: null, hintAt: null,
    isGuest: false, newListing: false, underageBlocked: false, categoryKnown: true, conditionKnown: true, sizePicked: true, sizeKnown: true,
    setCategoryPicked: vi.fn(), setConditionPicked: vi.fn(), setSizePicked: vi.fn(), failedHeld: 0, photoFailure: null, freeChoice: null, answer: null,
    keptWork: { restored: false, nothingKept: false, note: null, finish: vi.fn(), saveNow: vi.fn() }, reorderUploaded: vi.fn(),
    saveDetails: state.saveDetails, saveForLater: state.saveForLater, draftUnsaved: false, onPublish: vi.fn(), publishing: false, setWindows: vi.fn(), tax: { askBox: false },
  }),
}));
vi.mock("@/components/declutter/FirstSalePickup", () => ({
  useFirstSale: () => ({ settled: true, failed: false, needs: state.needs, reload: vi.fn(), timesProblem: null, save: vi.fn() }),
}));
vi.mock("@/lib/declutter/porchPlaces", async (orig) => ({ ...(await orig<object>()), fetchMyPorchPlaces: async () => [] }));
vi.mock("@/components/declutter/DeclutterSellPhotos", () => ({ MAX_PHOTOS: 12, SellPhotos: () => null }));
vi.mock("@/components/declutter/SellerPayoutPrompt", () => ({ SellerPayoutPrompt: () => null }));
vi.mock("@/components/declutter/DeclutterPriceHint", () => ({ default: () => null }));
vi.mock("@/components/declutter/KeepUpRow", () => ({ KeepUpSwitch: () => null }));
vi.mock("@/components/declutter/AutoFreeRow", () => ({ AutoFreeRow: () => null }));
vi.mock("@/components/declutter/SellFormParts", async (orig) => ({
  ...(await orig<object>()),
  SellWaysFields: () => <div data-testid="ways-step">ways, address, times</div>,
}));

import SellFlow from "@/components/declutter/DeclutterSellView";

function mount() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, enabled: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={["/declutter/sell?item=draft-1"]}>
        <SellFlow />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}
const flush = () => act(async () => { await Promise.resolve(); });

describe("a saved draft opens on the one sell screen (FTU-0855) and does not re-ask saved pickup setup (S-F2)", () => {
  beforeEach(() => {
    state.needs = { pickup: false, times: false, defaults: false };
    state.address = "12 Oak St, Lafayette, LA";
    state.saveDetails = vi.fn(async () => "draft-1");
    state.saveForLater = vi.fn(async () => true);
  });

  it("is the one screen, filled in: the summary rows, Post it, Save and finish later; no steps", async () => {
    mount();
    await flush();
    expect(document.querySelector("[data-sell-one-screen]")).not.toBeNull();
    expect(document.querySelector('[data-summary-row="title"] [data-summary-value]')?.textContent).toContain("SEED lamp");
    expect(document.querySelector('[data-summary-row="price"] [data-summary-value]')?.textContent).toContain("$20");
    expect(screen.getByRole("button", { name: "Post it" })).toBeTruthy();
    expect(document.querySelector("[data-sell-progress]")).toBeNull();
    expect(screen.queryByRole("button", { name: /^(Continue|Save and continue)$/ })).toBeNull();
    fireEvent.click(document.querySelector("[data-sell-save-draft]")!);
    await flush();
    // DSE-08: it saves what is there, never the strict save that refuses a half-filled draft.
    expect(state.saveForLater).toHaveBeenCalledTimes(1);
    expect(state.saveDetails).not.toHaveBeenCalled();
  });

  it("setup saved: how buyers get it is one line, and its Edit opens the fields", async () => {
    mount();
    await flush();
    expect(screen.queryByTestId("ways-step")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Edit how buyers get it" }));
    expect(screen.getByTestId("ways-step")).toBeTruthy();
  });

  it("nothing saved yet (a first sale): the fields are open, as before", async () => {
    state.needs = { pickup: true, times: true, defaults: true };
    mount();
    await flush();
    expect(screen.getByTestId("ways-step")).toBeTruthy();
  });

  it("a draft with no pickup address of its own is asked too", async () => {
    state.address = "";
    mount();
    await flush();
    expect(screen.getByTestId("ways-step")).toBeTruthy();
  });
});
